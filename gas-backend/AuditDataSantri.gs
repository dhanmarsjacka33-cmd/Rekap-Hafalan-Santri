/**
 * Audit read-only Database Rekap Hafalan Santri.
 * Fungsi ini hanya membaca sheet Database dan Master_Santri.
 * Tidak menambah, mengubah, atau menghapus data.
 *
 * Cara pakai:
 * 1. Buat file baru di Google Apps Script: AuditDataSantri.gs
 * 2. Tempel seluruh kode ini.
 * 3. Jalankan auditSetoranDanUTSKelas71().
 */
function auditSetoranDanUTSKelas71() {
  const ss = SpreadsheetApp.getActiveSpreadsheet();
  const db = ss.getSheetByName('Database');
  const master = ss.getSheetByName('Master_Santri');

  if (!db || !master) {
    Logger.log('GAGAL: sheet Database atau Master_Santri tidak ditemukan.');
    return { isOk: false, message: 'Sheet Database atau Master_Santri tidak ditemukan.' };
  }
  if (db.getLastRow() < 2 || master.getLastRow() < 2) {
    Logger.log('GAGAL: Database atau Master_Santri belum memiliki data.');
    return { isOk: false, message: 'Data kosong.' };
  }

  const norm = value => String(value == null ? '' : value)
    .normalize('NFKC').trim().toLowerCase().replace(/\\s+/g, ' ');
  const headerIndex = (headers, label, fallback) => {
    const i = headers.findIndex(h => norm(h) === norm(label));
    return i >= 0 ? i : fallback;
  };
  const asText = value => String(value == null ? '' : value).trim();
  const dateMs = value => {
    const d = value instanceof Date ? value : new Date(value);
    return Number.isFinite(d.getTime()) ? d.getTime() : 0;
  };
  const dateLabel = value => {
    const ms = dateMs(value);
    return ms ? Utilities.formatDate(new Date(ms), Session.getScriptTimeZone(), 'yyyy-MM-dd') : '-';
  };

  const dbValues = db.getDataRange().getValues();
  const dbHeaders = dbValues[0];
  const dc = {
    id: headerIndex(dbHeaders, 'ID', 0),
    nama: headerIndex(dbHeaders, 'Nama Santri', 1),
    kelas: headerIndex(dbHeaders, 'Kelas', 2),
    halaqah: headerIndex(dbHeaders, 'Halaqah', 3),
    tanggal: headerIndex(dbHeaders, 'Tanggal', 4),
    juz: headerIndex(dbHeaders, 'Juz', 5),
    surah: headerIndex(dbHeaders, 'Surah', 6),
    ayat: headerIndex(dbHeaders, 'Ayat', 7),
    baris: headerIndex(dbHeaders, 'Jumlah Baris', 8),
    status: headerIndex(dbHeaders, 'Status', 9),
    evaluasi: headerIndex(dbHeaders, 'Evaluasi', 10),
    tipe: headerIndex(dbHeaders, 'Tipe', 11),
    kehadiran: headerIndex(dbHeaders, 'Kehadiran', 12),
    santriId: headerIndex(dbHeaders, 'Santri ID', -1)
  };

  const masterValues = master.getDataRange().getValues();
  const masterHeaders = masterValues[0];
  const mc = {
    id: headerIndex(masterHeaders, 'ID', 0),
    nama: headerIndex(masterHeaders, 'Nama', 1),
    kelas: headerIndex(masterHeaders, 'Kelas', 2),
    halaqah: headerIndex(masterHeaders, 'Halaqah', 3),
    status: headerIndex(masterHeaders, 'Status', 5)
  };

  if (dc.santriId < 0) {
    Logger.log('PERINGATAN: kolom Santri ID belum ditemukan di Database.');
  }

  const dbRows = dbValues.slice(1).map((r, index) => ({
    rowNumber: index + 2,
    id: asText(r[dc.id]),
    nama: asText(r[dc.nama]),
    kelas: asText(r[dc.kelas]),
    halaqah: asText(r[dc.halaqah]),
    tanggal: r[dc.tanggal],
    juz: asText(r[dc.juz]),
    surah: asText(r[dc.surah]),
    ayat: asText(r[dc.ayat]),
    status: asText(r[dc.status]),
    evaluasi: asText(r[dc.evaluasi]),
    tipe: norm(r[dc.tipe]),
    santriId: dc.santriId >= 0 ? asText(r[dc.santriId]) : ''
  }));

  const masterRows = masterValues.slice(1)
    .filter(r => asText(r[mc.id]))
    .map(r => ({
      id: asText(r[mc.id]),
      nama: asText(r[mc.nama]),
      kelas: asText(r[mc.kelas]),
      halaqah: asText(r[mc.halaqah]),
      status: asText(r[mc.status])
    }));

  const active71 = masterRows.filter(s =>
    norm(s.status) === 'aktif' && norm(s.kelas) === '7.1'
  );
  const masterById = new Map(masterRows.map(s => [s.id, s]));

  // Audit kategori setoran. Ini mencerminkan aturan kategori di frontend:
  // [Sabqi]/[Murojaah] => Sabqi; [Manzil] => Manzil; selain itu => Sabaq.
  const setoranRows = dbRows.filter(r =>
    r.tipe === 'setoran_kehadiran' || r.tipe === 'setoran'
  );
  const categoryCounts = {
    'Sabaq eksplisit': 0,
    'Sabqi eksplisit': 0,
    'Manzil eksplisit': 0,
    'Ziyadah lama (fallback Sabaq)': 0,
    'Murojaah lama (dipetakan Sabqi)': 0,
    'Evaluasi kosong (fallback Sabaq)': 0,
    'Label lain/tidak standar (fallback Sabaq)': 0
  };
  const blankCategoryExamples = [];
  setoranRows.forEach(r => {
    const ev = r.evaluasi;
    if (/\\[sabqi\\]/i.test(ev)) categoryCounts['Sabqi eksplisit']++;
    else if (/\\[manzil\\]/i.test(ev)) categoryCounts['Manzil eksplisit']++;
    else if (/\\[sabaq\\]/i.test(ev)) categoryCounts['Sabaq eksplisit']++;
    else if (/\\[murojaah\\]/i.test(ev)) categoryCounts['Murojaah lama (dipetakan Sabqi)']++;
    else if (/\\[ziyadah\\]/i.test(ev)) categoryCounts['Ziyadah lama (fallback Sabaq)']++;
    else if (!ev) {
      categoryCounts['Evaluasi kosong (fallback Sabaq)']++;
      if (blankCategoryExamples.length < 30) blankCategoryExamples.push(r);
    } else {
      categoryCounts['Label lain/tidak standar (fallback Sabaq)']++;
      if (blankCategoryExamples.length < 30) blankCategoryExamples.push(r);
    }
  });

  const examRows = dbRows.filter(r => r.tipe === 'ujian_semester');
  const utsRows = examRows.filter(r => {
    const label = [r.surah, r.evaluasi].join(' ').toLowerCase();
    return /\\b(uts|pts)\\b/.test(label) ||
      label.includes('ujian tengah semester') ||
      label.includes('penilaian tengah semester');
  });

  const matchesStudent = (record, student) => {
    // Konsisten dengan frontend: bila ID ada, ID menjadi kunci utama.
    if (record.santriId) return record.santriId === student.id;
    return norm(record.nama) === norm(student.nama);
  };

  const active71Report = active71.map(student => {
    const matched = utsRows.filter(r => matchesStudent(r, student));
    const scored = matched.filter(r => r.ayat !== '' && Number.isFinite(Number(String(r.ayat).replace(',', '.'))));
    scored.sort((a, b) => dateMs(b.tanggal) - dateMs(a.tanggal) || b.rowNumber - a.rowNumber);
    const latest = scored[0] || null;
    return {
      nama: student.nama,
      halaqah: student.halaqah,
      utsCount: matched.length,
      latestDate: latest ? dateLabel(latest.tanggal) : '-',
      latestScore: latest ? latest.ayat : '-',
      latestPredicate: latest ? latest.status : '-'
    };
  }).sort((a, b) => a.nama.localeCompare(b.nama, 'id'));

  const missingUts = active71Report.filter(s => s.utsCount === 0);
  const historicalClass71Uts = utsRows.filter(r => norm(r.kelas) === '7.1');
  const utsNoId = utsRows.filter(r => !r.santriId);
  const utsIdUnknown = utsRows.filter(r => r.santriId && !masterById.has(r.santriId));

  const stats = {
    totalDatabaseRows: dbRows.length,
    totalSetoranRows: setoranRows.length,
    categoryCounts: categoryCounts,
    totalExamRows: examRows.length,
    totalUtsRowsAllClasses: utsRows.length,
    totalUtsRowsHistoricalClass71: historicalClass71Uts.length,
    activeMasterClass71: active71.length,
    activeClass71WithUts: active71Report.filter(s => s.utsCount > 0).length,
    activeClass71WithoutUts: missingUts.length,
    utsRowsWithoutSantriId: utsNoId.length,
    utsRowsWithUnknownSantriId: utsIdUnknown.length
  };

  Logger.log('=== AUDIT READ-ONLY SETORAN & UTS KELAS 7.1 ===');
  Logger.log(JSON.stringify(stats));
  Logger.log('--- DAFTAR NILAI UTS SANTRI AKTIF KELAS 7.1 ---');
  active71Report.forEach(s => Logger.log(
    s.nama + ' | ' + s.halaqah + ' | UTS=' + s.utsCount +
    ' | tanggal terbaru=' + s.latestDate + ' | nilai=' + s.latestScore +
    ' | predikat=' + s.latestPredicate
  ));
  Logger.log('--- SANTRI AKTIF TANPA CATATAN UTS ---');
  missingUts.forEach(s => Logger.log(s.nama + ' | ' + s.halaqah));
  Logger.log('--- CATATAN UTS HISTORIS KELAS 7.1 YANG TIDAK TERTAUT KE ROSTER AKTIF ---');
  const activeIds = new Set(active71.map(s => s.id));
  historicalClass71Uts.filter(r => !r.santriId || !activeIds.has(r.santriId))
    .slice(0, 50).forEach(r => Logger.log(
      'Baris ' + r.rowNumber + ' | ' + r.nama + ' | ID=' + (r.santriId || '(kosong)') +
      ' | tanggal=' + dateLabel(r.tanggal) + ' | nilai=' + (r.ayat || '-')
    ));
  if (blankCategoryExamples.length) {
    Logger.log('--- SETORAN DENGAN EVALUASI KOSONG / LABEL TIDAK STANDAR ---');
    blankCategoryExamples.forEach(r => Logger.log(
      'Baris ' + r.rowNumber + ' | ' + r.nama + ' | ' + r.kelas + ' | ' +
      r.halaqah + ' | ' + dateLabel(r.tanggal) + ' | evaluasi=' + (r.evaluasi || '(kosong)')
    ));
  }

  return {
    isOk: true,
    stats: stats,
    activeClass71: active71Report,
    missingUts: missingUts,
    blankCategoryExamples: blankCategoryExamples
  };
}
