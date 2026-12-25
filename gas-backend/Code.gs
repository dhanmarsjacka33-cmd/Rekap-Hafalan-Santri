/**
 * ============================================================
 * SISTEM REKAP HAFALAN SANTRI - BACKEND
 * Versi 2.0 — Response standar (isOk), bulk mutation, riwayat setoran
 * ============================================================
 *
 * Sheets:
 *  - Database       : Aktivitas harian (setoran, kehadiran, mutasi, dll)
 *  - Master_Santri  : Master data santri
 *  - Master_Halaqah : Master data halaqah
 *
 * Perubahan v2.0:
 *  - Semua respons API standar: { isOk: bool, ... } (tidak campur isError)
 *  - Endpoint baru: mutateSantriBulk (atomik), getRiwayatSetoran
 *  - processBulkAttendance: bug loop dinamis diperbaiki
 *  - doGet: satu fungsi, support HTML fallback + API via ?action=
 */

// ============================================================
// KONSTANTA
// ============================================================
const SHEET_NAME = 'Database';
const HEADERS = ['ID','Nama Santri','Kelas','Halaqah','Tanggal','Juz','Surah','Ayat','Jumlah Baris','Status','Evaluasi','Tipe','Kehadiran'];

const SH_MASTER_SANTRI = 'Master_Santri';
const SH_MASTER_HALAQAH = 'Master_Halaqah';
const SH_MASTER_KELAS = 'Master_Kelas';
const H_MASTER_SANTRI = ['ID','Nama','Kelas','Halaqah','Foto','Status','Sumber','Catatan'];
const H_MASTER_KELAS = ['ID','Nama'];
const H_MASTER_HALAQAH = ['ID','Nama','Guru','Status','Sumber'];
const ACTIVITY_EXTRA_HEADERS = ['Santri ID','Halaqah ID','Jenis Program','Tahun Ajaran','Semester','Periode','Status Penilaian'];
const SH_USERS = 'Users';
const SH_AUDIT_LOG = 'Audit Log';
const SH_TEACHER_ACCESS = 'Teacher_Access';

// ============================================================
// WEB APP ENTRY
// ============================================================
function doGet(e) {
  // GET publik hanya menyediakan ping diagnostik. Login dan seluruh operasi
  // data harus memakai POST agar PIN/token tidak tersimpan di URL browser.
  if (e && e.parameter && e.parameter.action) {
    if (String(e.parameter.action) !== 'ping') {
      return jsonResponse(err('Endpoint data wajib dipanggil melalui POST dengan sesi autentikasi.', {
        code: 'METHOD_NOT_ALLOWED'
      }));
    }
    return jsonResponse(routeApi('ping', {}, ''));
  }

  // Frontend resmi berjalan di GitHub Pages. Web App GAS hanya menjadi API.
  return jsonResponse(ok({
    message: 'Rekap Hafalan Santri API',
    ts: new Date().toISOString(),
    hint: 'Gunakan POST JSON dengan action, payload, dan sessionToken.'
  }));
}

function doPost(e) {
  try {
    let req;
    if (e.parameter && e.parameter.action) {
      req = {
        action: e.parameter.action,
        payload: e.parameter.payload ? JSON.parse(e.parameter.payload) : {}
      };
    } else if (e.postData && e.postData.contents) {
      req = JSON.parse(e.postData.contents);
    } else {
      return jsonResponse(err('No payload received'));
    }

    const result = routeApi(req.action, req.payload, req.sessionToken);
    return jsonResponse(result);
  } catch (errObj) {
    return jsonResponse(err(errObj.toString()));
  }
}

function include(filename) {
  return HtmlService.createHtmlOutputFromFile(filename).getContent();
}

// ============================================================
// RESPONSE HELPERS — standarkan isOk di seluruh API
// ============================================================
function ok(data) {
  return Object.assign({ isOk: true }, data || {});
}

function err(message, extra) {
  return Object.assign(
    { isOk: false, isError: true, message: String(message || 'Error') },
    extra || {}
  );
}

/**
 * Normalisasi respons CRUD lama yang masih pakai {isError:true}.
 * Membuat semua respons API punya field isOk yang konsisten.
 */
function wrap(r) {
  if (!r) return err('Empty response');
  if (r.isOk) return r;
  return err(r.message || 'Operasi gagal');
}

// ============================================================
// SHEET INIT
// ============================================================
function ensureHeaders_(sheet, requiredHeaders) {
  if (!sheet) throw new Error('Sheet tidak tersedia untuk migrasi header.');
  const lastColumn = Math.max(sheet.getLastColumn(), 1);
  const headers = sheet.getRange(1, 1, 1, lastColumn).getValues()[0].map(v => String(v || '').trim());
  let changed = false;
  requiredHeaders.forEach(name => {
    const key = String(name || '').trim().toLocaleLowerCase('id');
    if (!key || headers.some(existing => String(existing || '').trim().toLocaleLowerCase('id') === key)) return;
    headers.push(name);
    changed = true;
  });
  if (changed) sheet.getRange(1, 1, 1, headers.length).setValues([headers]);
  if (sheet.getFrozenRows() < 1) sheet.setFrozenRows(1);
}

function headerIndex_(headers, name) {
  const target = String(name || '').trim().toLocaleLowerCase('id');
  return (headers || []).findIndex(value => String(value || '').trim().toLocaleLowerCase('id') === target);
}

function appendByHeaders_(sheet, valuesByHeader) {
  const headers = sheet.getRange(1, 1, 1, sheet.getLastColumn()).getValues()[0];
  const row = Array(headers.length).fill('');
  Object.keys(valuesByHeader || {}).forEach(key => {
    const idx = headerIndex_(headers, key);
    if (idx >= 0) row[idx] = valuesByHeader[key];
  });
  sheet.appendRow(row);
}

function setByHeader_(sheet, rowNumber, name, value) {
  const headers = sheet.getRange(1, 1, 1, sheet.getLastColumn()).getValues()[0];
  const idx = headerIndex_(headers, name);
  if (idx >= 0) sheet.getRange(rowNumber, idx + 1).setValue(value);
  return idx >= 0;
}

function resolveHalaqahByIdOrName_(data) {
  const sheet = SpreadsheetApp.getActiveSpreadsheet().getSheetByName(SH_MASTER_HALAQAH);
  if (!sheet || sheet.getLastRow() < 2) return null;
  const values = sheet.getDataRange().getValues();
  const headers = values[0];
  const idIdx = headerIndex_(headers, 'ID');
  const nameIdx = headerIndex_(headers, 'Nama');
  const programIdx = headerIndex_(headers, 'Jenis Program');
  const requestedId = String(data && data.halaqah_id || '').trim();
  const requestedName = String(data && data.halaqah || '').trim();
  let matches = values.slice(1).filter(row => {
    if (requestedId && idIdx >= 0) return String(row[idIdx] || '').trim() === requestedId;
    return requestedName && nameIdx >= 0 && String(row[nameIdx] || '').trim().toLocaleLowerCase('id') === requestedName.toLocaleLowerCase('id');
  });
  if (matches.length !== 1) return null;
  const row = matches[0];
  return {
    id: idIdx >= 0 ? String(row[idIdx] || '') : '',
    nama: nameIdx >= 0 ? String(row[nameIdx] || '') : '',
    jenis_program: programIdx >= 0 ? String(row[programIdx] || '') : ''
  };
}

function backupSheetBeforeSchemaChange_(sheet, label, requiredHeaders) {
  if (!sheet || sheet.getLastRow() <= 1) return null;
  const lastColumn = Math.max(sheet.getLastColumn(), 1);
  const headers = sheet.getRange(1, 1, 1, lastColumn).getValues()[0]
    .map(value => String(value || '').trim().toLocaleLowerCase('id'));
  const missing = (requiredHeaders || []).filter(name =>
    !headers.includes(String(name || '').trim().toLocaleLowerCase('id'))
  );
  if (!missing.length) return null;

  const ss = SpreadsheetApp.getActiveSpreadsheet();
  const timestamp = Utilities.formatDate(new Date(), Session.getScriptTimeZone(), 'yyyyMMdd_HHmmss');
  const baseName = ('Backup_Akademik_' + label + '_' + timestamp).slice(0, 95);
  let backupName = baseName;
  let suffix = 1;
  while (ss.getSheetByName(backupName)) {
    backupName = (baseName.slice(0, 90) + '_' + suffix++).slice(0, 99);
  }

  // Snapshot lengkap dibuat sebelum penambahan header apa pun.
  const backup = sheet.copyTo(ss);
  backup.setName(backupName);

  let report = ss.getSheetByName('Laporan_Migrasi_Akademik');
  if (!report) {
    report = ss.insertSheet('Laporan_Migrasi_Akademik');
    report.appendRow(['Waktu', 'Sheet Asal', 'Sheet Cadangan', 'Kolom Ditambahkan', 'Status']);
    report.setFrozenRows(1);
  }
  report.appendRow([new Date(), sheet.getName(), backupName, missing.join(', '), 'Cadangan dibuat sebelum migrasi skema']);
  return backupName;
}

function backfillUniqueSantriHalaqahIds_() {
  const properties = PropertiesService.getScriptProperties();
  if (properties.getProperty('RHS_ACADEMIC_HALL_ID_BACKFILL_V1') === '1') {
    return { mapped: 0, ambiguous: 0, unmatched: 0, skipped: true };
  }
  const ss = SpreadsheetApp.getActiveSpreadsheet();
  const studentSheet = ss.getSheetByName(SH_MASTER_SANTRI);
  const hallSheet = ss.getSheetByName(SH_MASTER_HALAQAH);
  if (!studentSheet || !hallSheet || studentSheet.getLastRow() < 2 || hallSheet.getLastRow() < 2) {
    return { mapped: 0, ambiguous: 0, unmatched: 0 };
  }

  const studentRows = studentSheet.getDataRange().getValues();
  const hallRows = hallSheet.getDataRange().getValues();
  const sHeaders = studentRows[0] || [];
  const hHeaders = hallRows[0] || [];
  const sHallIdIdx = headerIndex_(sHeaders, 'Halaqah ID');
  const sHallNameIdx = headerIndex_(sHeaders, 'Halaqah');
  const hIdIdx = headerIndex_(hHeaders, 'ID');
  const hNameIdx = headerIndex_(hHeaders, 'Nama');
  if ([sHallIdIdx, sHallNameIdx, hIdIdx, hNameIdx].some(index => index < 0)) {
    return { mapped: 0, ambiguous: 0, unmatched: 0 };
  }

  const byName = new Map();
  hallRows.slice(1).forEach(row => {
    const name = String(row[hNameIdx] || '').trim().toLocaleLowerCase('id');
    const id = String(row[hIdIdx] || '').trim();
    if (!name || !id) return;
    if (!byName.has(name)) byName.set(name, []);
    byName.get(name).push(id);
  });

  const ids = [];
  let mapped = 0;
  let ambiguous = 0;
  let unmatched = 0;
  studentRows.slice(1).forEach(row => {
    const existingId = String(row[sHallIdIdx] || '').trim();
    if (existingId) {
      ids.push([existingId]);
      return;
    }
    const name = String(row[sHallNameIdx] || '').trim().toLocaleLowerCase('id');
    const matches = byName.get(name) || [];
    if (matches.length === 1) {
      ids.push([matches[0]]);
      mapped++;
    } else {
      ids.push(['']);
      if (matches.length > 1) ambiguous++;
      else unmatched++;
    }
  });

  if (mapped) {
    studentSheet.getRange(2, sHallIdIdx + 1, ids.length, 1).setValues(ids);
  }
  if (mapped || ambiguous || unmatched) {
    let report = ss.getSheetByName('Laporan_Migrasi_Akademik');
    if (!report) {
      report = ss.insertSheet('Laporan_Migrasi_Akademik');
      report.appendRow(['Waktu', 'Sheet Asal', 'Sheet Cadangan', 'Kolom Ditambahkan', 'Status']);
      report.setFrozenRows(1);
    }
    const hasBackfillReport = report.getLastRow() > 1 &&
      report.getRange(2, 5, report.getLastRow() - 1, 1).getValues().some(row =>
        String(row[0] || '').indexOf('Backfill aman:') === 0
      );
    if (!hasBackfillReport) {
      report.appendRow([
        new Date(), 'Master_Santri', '-',
        'Halaqah ID',
        'Backfill aman: ' + mapped + ' ID terhubung berdasarkan nama Halaqah unik; ' +
          ambiguous + ' ambigu dan ' + unmatched + ' tidak cocok dibiarkan kosong.'
      ]);
    }
  }
  // Backfill ini hanya perlu dilakukan sekali setelah seluruh sheet berhasil dibaca.
  properties.setProperty('RHS_ACADEMIC_HALL_ID_BACKFILL_V1', '1');
  return { mapped: mapped, ambiguous: ambiguous, unmatched: unmatched };
}

function backfillUniqueActivityHalaqahIds_() {
  const properties = PropertiesService.getScriptProperties();
  const propertyKey = 'RHS_ACTIVITY_HALL_ID_BACKFILL_V1';
  if (properties.getProperty(propertyKey) === '1') {
    return { mapped: 0, ambiguous: 0, unmatched: 0, skipped: true };
  }

  const ss = SpreadsheetApp.getActiveSpreadsheet();
  const database = ss.getSheetByName(SHEET_NAME);
  const hallSheet = ss.getSheetByName(SH_MASTER_HALAQAH);
  if (!database || database.getLastRow() < 2 || !hallSheet || hallSheet.getLastRow() < 2) {
    properties.setProperty(propertyKey, '1');
    return { mapped: 0, ambiguous: 0, unmatched: 0 };
  }

  const activityRows = database.getDataRange().getValues();
  const hallRows = hallSheet.getDataRange().getValues();
  const activityHeaders = activityRows[0] || [];
  const hallHeaders = hallRows[0] || [];
  const activityHallNameIdx = headerIndex_(activityHeaders, 'Halaqah');
  const activityHallIdIdx = headerIndex_(activityHeaders, 'Halaqah ID');
  const masterHallIdIdx = headerIndex_(hallHeaders, 'ID');
  const masterHallNameIdx = headerIndex_(hallHeaders, 'Nama');
  if ([activityHallNameIdx, activityHallIdIdx, masterHallIdIdx, masterHallNameIdx].some(index => index < 0)) {
    return { mapped: 0, ambiguous: 0, unmatched: 0 };
  }

  const idsByName = new Map();
  hallRows.slice(1).forEach(row => {
    const name = normalizeIdentityMigrationValue_(row[masterHallNameIdx]);
    const id = String(row[masterHallIdIdx] || '').trim();
    if (!name || !id) return;
    if (!idsByName.has(name)) idsByName.set(name, []);
    idsByName.get(name).push(id);
  });

  const output = [];
  let mapped = 0;
  let ambiguous = 0;
  let unmatched = 0;
  activityRows.slice(1).forEach(row => {
    const currentId = String(row[activityHallIdIdx] || '').trim();
    if (currentId) {
      output.push([currentId]);
      return;
    }
    const name = normalizeIdentityMigrationValue_(row[activityHallNameIdx]);
    const matches = idsByName.get(name) || [];
    if (matches.length === 1) {
      output.push([matches[0]]);
      mapped++;
    } else {
      output.push(['']);
      if (matches.length > 1) ambiguous++;
      else unmatched++;
    }
  });

  if (mapped) {
    // Cadangan khusus dibuat sebelum mengisi relasi ID pada catatan historis.
    const stamp = Utilities.formatDate(new Date(), Session.getScriptTimeZone(), 'yyyyMMdd_HHmmss');
    const baseName = ('Backup_Akademik_Database_HalaqahID_' + stamp).slice(0, 95);
    let backupName = baseName;
    let suffix = 1;
    while (ss.getSheetByName(backupName)) {
      backupName = (baseName.slice(0, 90) + '_' + suffix++).slice(0, 99);
    }
    const backup = database.copyTo(ss);
    backup.setName(backupName);
    database.getRange(2, activityHallIdIdx + 1, output.length, 1).setValues(output);

    let report = ss.getSheetByName('Laporan_Migrasi_Akademik');
    if (!report) {
      report = ss.insertSheet('Laporan_Migrasi_Akademik');
      report.appendRow(['Waktu', 'Sheet Asal', 'Sheet Cadangan', 'Kolom Ditambahkan', 'Status']);
      report.setFrozenRows(1);
    }
    report.appendRow([
      new Date(), SHEET_NAME, backupName, 'Halaqah ID',
      'Backfill riwayat aman: ' + mapped + ' ID terhubung berdasarkan nama Halaqah unik; ' +
        ambiguous + ' ambigu dan ' + unmatched + ' tidak cocok dibiarkan kosong. Program historis tidak ditebak.'
    ]);
  } else if (ambiguous || unmatched) {
    let report = ss.getSheetByName('Laporan_Migrasi_Akademik');
    if (!report) {
      report = ss.insertSheet('Laporan_Migrasi_Akademik');
      report.appendRow(['Waktu', 'Sheet Asal', 'Sheet Cadangan', 'Kolom Ditambahkan', 'Status']);
      report.setFrozenRows(1);
    }
    report.appendRow([
      new Date(), SHEET_NAME, '-', 'Halaqah ID',
      'Backfill riwayat aman: 0 terhubung; ' + ambiguous + ' ambigu dan ' +
        unmatched + ' tidak cocok dibiarkan kosong. Program historis tidak ditebak.'
    ]);
  }

  properties.setProperty(propertyKey, '1');
  return { mapped: mapped, ambiguous: ambiguous, unmatched: unmatched };
}

function ensureAllSheets() {
  const ss = SpreadsheetApp.getActiveSpreadsheet();
  let db = ss.getSheetByName(SHEET_NAME);
  if (!db) { db = ss.insertSheet(SHEET_NAME); db.appendRow(HEADERS); db.setFrozenRows(1); }
  let ms = ss.getSheetByName(SH_MASTER_SANTRI);
  if (!ms) { ms = ss.insertSheet(SH_MASTER_SANTRI); ms.appendRow(H_MASTER_SANTRI); ms.setFrozenRows(1); }
  let mh = ss.getSheetByName(SH_MASTER_HALAQAH);
  if (!mh) { mh = ss.insertSheet(SH_MASTER_HALAQAH); mh.appendRow(H_MASTER_HALAQAH); mh.setFrozenRows(1); }
  let mk = ss.getSheetByName(SH_MASTER_KELAS);
  if (!mk) { mk = ss.insertSheet(SH_MASTER_KELAS); mk.appendRow(H_MASTER_KELAS); mk.setFrozenRows(1); }
  // Backup data aktif terlebih dahulu jika skema akan berubah.
  backupSheetBeforeSchemaChange_(db, 'Database', ACTIVITY_EXTRA_HEADERS);
  backupSheetBeforeSchemaChange_(ms, 'Master_Santri', ['Halaqah ID']);
  backupSheetBeforeSchemaChange_(mh, 'Master_Halaqah', ['Jenis Program']);

  // Migrasi skema bersifat aditif: kolom lama tidak dipindah atau dihapus.
  ensureHeaders_(db, ACTIVITY_EXTRA_HEADERS);
  ensureHeaders_(ms, ['Halaqah ID']);
  ensureHeaders_(mh, ['Jenis Program']);

  // Isi hanya relasi Halaqah yang dapat dibuktikan unik; nama duplikat dibiarkan kosong.
  backfillUniqueSantriHalaqahIds_();
  backfillUniqueActivityHalaqahIds_();
}

function getDbSheet() {
  return SpreadsheetApp.getActiveSpreadsheet().getSheetByName(SHEET_NAME);
}

// ============================================================
// MASTER DATA READ
// ============================================================
function getMasterData() {
  try {
    ensureAllSheets();
    const ss = SpreadsheetApp.getActiveSpreadsheet();
    const sRows = ss.getSheetByName(SH_MASTER_SANTRI).getDataRange().getValues();
    const hRows = ss.getSheetByName(SH_MASTER_HALAQAH).getDataRange().getValues();
    const kRows = ss.getSheetByName(SH_MASTER_KELAS).getDataRange().getValues();

    const hHeaders = hRows[0] || [];
    const sHeaders = sRows[0] || [];
    const hIdx = { id: headerIndex_(hHeaders, 'ID'), nama: headerIndex_(hHeaders, 'Nama'), guru: headerIndex_(hHeaders, 'Guru'), status: headerIndex_(hHeaders, 'Status'), sumber: headerIndex_(hHeaders, 'Sumber'), program: headerIndex_(hHeaders, 'Jenis Program') };
    const sIdx = { id: headerIndex_(sHeaders, 'ID'), nama: headerIndex_(sHeaders, 'Nama'), kelas: headerIndex_(sHeaders, 'Kelas'), halaqah: headerIndex_(sHeaders, 'Halaqah'), foto: headerIndex_(sHeaders, 'Foto'), status: headerIndex_(sHeaders, 'Status'), sumber: headerIndex_(sHeaders, 'Sumber'), catatan: headerIndex_(sHeaders, 'Catatan'), halaqahId: headerIndex_(sHeaders, 'Halaqah ID') };
    const halaqah = hRows.slice(1).filter(r => hIdx.id >= 0 && r[hIdx.id]).map(r => ({
      id: String(r[hIdx.id] || ''), nama: String(r[hIdx.nama] || ''), guru: String(r[hIdx.guru] || ''),
      status: String(r[hIdx.status] || 'Aktif'), sumber: String(r[hIdx.sumber] || ''),
      jenis_program: String(hIdx.program >= 0 ? r[hIdx.program] || '' : '')
    }));
    const hallById = new Map(halaqah.map(h => [String(h.id), h]));
    const hallByName = new Map();
    halaqah.forEach(h => {
      const key = String(h.nama || '').trim().toLocaleLowerCase('id');
      if (!hallByName.has(key)) hallByName.set(key, []);
      hallByName.get(key).push(h);
    });
    const santri = sRows.slice(1).filter(r => sIdx.id >= 0 && r[sIdx.id]).map(r => {
      const currentName = String(r[sIdx.halaqah] || '');
      const savedId = sIdx.halaqahId >= 0 ? String(r[sIdx.halaqahId] || '') : '';
      const matches = hallByName.get(currentName.trim().toLocaleLowerCase('id')) || [];
      const linkedHall = (savedId && hallById.get(savedId)) || (matches.length === 1 ? matches[0] : null);
      return {
        id: String(r[sIdx.id] || ''), nama: String(r[sIdx.nama] || ''), kelas: String(r[sIdx.kelas] || ''),
        halaqah: currentName, halaqah_id: linkedHall ? linkedHall.id : savedId,
        jenis_program: linkedHall ? linkedHall.jenis_program : '',
        foto: String(r[sIdx.foto] || ''), status: String(r[sIdx.status] || ''),
        sumber: String(r[sIdx.sumber] || ''), catatan: String(r[sIdx.catatan] || '')
      };
    });

    const kelas = kRows.slice(1).filter(r => r[0]).map(r => ({
      id: String(r[0] || ''), nama: String(r[1] || '')
    }));

    return ok({ santri: santri, halaqah: halaqah, kelas: kelas });
  } catch (e) {
    Logger.log('getMasterData: ' + e);
    return err(e.toString(), { santri: [], halaqah: [] });
  }
}

// ============================================================
// SANTRI CRUD
// ============================================================
function createSantri(data) {
  const lock = LockService.getScriptLock();
  try {
    lock.waitLock(10000);
    ensureAllSheets();
    const sheet = SpreadsheetApp.getActiveSpreadsheet().getSheetByName(SH_MASTER_SANTRI);
    const id = data.id || Utilities.getUuid();
    const hall = resolveHalaqahByIdOrName_({ halaqah_id: data.halaqah_id, halaqah: data.halaqah });
    appendByHeaders_(sheet, { ID: id, Nama: data.nama || '', Kelas: data.kelas || '', Halaqah: data.halaqah || '',
      Foto: data.foto || '', Status: data.status || 'Aktif', Sumber: data.sumber || 'custom', Catatan: data.catatan || '',
      'Halaqah ID': hall ? hall.id : '' });
    return ok({ id: id });
  } catch (e) { return err(e.toString()); }
  finally { lock.releaseLock(); }
}

function bulkCreateSantri(items) {
  const lock = LockService.getScriptLock();
  try {
    lock.waitLock(30000);
    ensureAllSheets();
    if (!Array.isArray(items) || items.length === 0) return err('Daftar impor kosong.');
    if (items.length > 1000) return err('Impor dibatasi maksimal 1.000 santri per proses.');

    const sheet = SpreadsheetApp.getActiveSpreadsheet().getSheetByName(SH_MASTER_SANTRI);
    const current = sheet.getDataRange().getValues().slice(1);
    const existingKeys = new Set(current.filter(r => String(r[5] || 'Aktif') !== 'Nonaktif').map(r =>
      normalizeIdentityMigrationValue_(r[1]) + '||' +
      normalizeIdentityMigrationValue_(r[2]) + '||' +
      normalizeIdentityMigrationValue_(r[3])
    ));
    const prepared = [];
    const errors = [];

    items.forEach((item, index) => {
      const nama = String(item && item.nama || '').trim();
      const kelas = String(item && item.kelas || '').trim();
      const halaqah = String(item && item.halaqah || '').trim();
      if (!nama || !kelas || !halaqah) {
        errors.push('Baris ' + (index + 2) + ': Nama, Kelas, dan Halaqah wajib diisi.');
        return;
      }
      const key = normalizeIdentityMigrationValue_(nama) + '||' +
        normalizeIdentityMigrationValue_(kelas) + '||' +
        normalizeIdentityMigrationValue_(halaqah);
      if (existingKeys.has(key)) {
        errors.push('Baris ' + (index + 2) + ': duplikat ' + nama + ' / ' + kelas + ' / ' + halaqah);
        return;
      }
      existingKeys.add(key);
      const hall = resolveHalaqahByIdOrName_({ halaqah: halaqah });
      prepared.push([
        Utilities.getUuid(), nama, kelas, halaqah, '',
        'Aktif', 'import', '', hall ? hall.id : ''
      ]);
    });

    if (errors.length) return err('Impor dibatalkan. Perbaiki duplikasi atau baris kosong terlebih dahulu.', { errors: errors });
    if (prepared.length) {
      const width = sheet.getLastColumn();
      sheet.getRange(sheet.getLastRow() + 1, 1, prepared.length, width)
        .setValues(prepared.map(row => { while (row.length < width) row.push(''); return row.slice(0, width); }));
    }
    return ok({ created: prepared.length, message: prepared.length + ' santri berhasil diimpor.' });
  } catch (e) {
    Logger.log('bulkCreateSantri: ' + e);
    return err(e.toString());
  } finally {
    lock.releaseLock();
  }
}

function updateSantri(data) {
  const lock = LockService.getScriptLock();
  try {
    lock.waitLock(10000);
    const sheet = SpreadsheetApp.getActiveSpreadsheet().getSheetByName(SH_MASTER_SANTRI);
    const rows = sheet.getDataRange().getValues();

    for (let i = 1; i < rows.length; i++) {
      if (String(rows[i][0]) === String(data.id)) {
        const oldName = String(rows[i][1]);
        const newName = data.nama || oldName;

        sheet.getRange(i + 1, 1).setValue(data.id);
        sheet.getRange(i + 1, 2).setValue(newName);
        sheet.getRange(i + 1, 3).setValue(data.kelas || '');
        sheet.getRange(i + 1, 4).setValue(data.halaqah || '');
        const linkedHall = resolveHalaqahByIdOrName_({ halaqah_id: data.halaqah_id, halaqah: data.halaqah });
        setByHeader_(sheet, i + 1, 'Halaqah ID', linkedHall ? linkedHall.id : '');

        if (data.foto !== undefined) sheet.getRange(i + 1, 5).setValue(data.foto);
        sheet.getRange(i + 1, 6).setValue(data.status || 'Aktif');
        sheet.getRange(i + 1, 7).setValue(data.sumber || rows[i][6] || 'custom');
        sheet.getRange(i + 1, 8).setValue(data.catatan !== undefined ? data.catatan : (rows[i][7] || ''));

        if (oldName !== newName) {
          const dbSheetForIdentity = getDbSheet();
          // Setelah Santri ID tersedia, nama lama di Database adalah jejak historis.
          if (!getSantriIdColumn_(dbSheetForIdentity)) syncSantriNameInDb(oldName, newName);
        }
        return ok({});
      }
    }
    return err('Santri tidak ditemukan');
  } catch (e) { return err(e.toString()); }
  finally { lock.releaseLock(); }
}

function deleteSantri(data) {
  const lock = LockService.getScriptLock();
  try {
    lock.waitLock(10000);
    const sheet = SpreadsheetApp.getActiveSpreadsheet().getSheetByName(SH_MASTER_SANTRI);
    const rows = sheet.getDataRange().getValues();
    for (let i = 1; i < rows.length; i++) {
      if (String(rows[i][0]) === String(data.id)) {
        sheet.getRange(i + 1, 6).setValue('Nonaktif');
        return ok({});
      }
    }
    return err('Santri tidak ditemukan');
  } catch (e) { return err(e.toString()); }
  finally { lock.releaseLock(); }
}

function syncSantriNameInDb(oldName, newName) {
  try {
    const sheet = getDbSheet(); if (!sheet) return;
    const rows = sheet.getDataRange().getValues();
    for (let i = 1; i < rows.length; i++) {
      if (String(rows[i][1]) === oldName) sheet.getRange(i + 1, 2).setValue(newName);
    }
  } catch (e) { Logger.log('syncSantriName: ' + e); }
}

// ============================================================
// MUTASI MASSAL SANTRI (untuk fitur Pecah Halaqah)
// Payload: { items: [{ santriId, halaqahBaru }, ...] }
// Atomik: validasi semua dulu, baru apply. Kalau ada yang invalid,
//         tidak ada satu pun yang berubah.
// ============================================================
function mutateSantriBulk(data) {
  const lock = LockService.getScriptLock();
  try {
    lock.waitLock(30000);
    const items = (data && data.items) || [];
    if (!Array.isArray(items) || items.length === 0) {
      return err('items kosong atau bukan array');
    }

    const sheet = SpreadsheetApp.getActiveSpreadsheet().getSheetByName(SH_MASTER_SANTRI);
    if (!sheet) return err('Sheet Master_Santri tidak ditemukan');

    const rows = sheet.getDataRange().getValues();
    const rowNumById = new Map();
    for (let i = 1; i < rows.length; i++) {
      if (rows[i][0]) rowNumById.set(String(rows[i][0]), i + 1);
    }

    // ---- VALIDASI (all-or-nothing) ----
    const errors = [];
    const planned = [];
    for (const it of items) {
      const id = String(it.santriId || '');
      if (!id) { errors.push('santriId kosong'); continue; }
      const rowNum = rowNumById.get(id);
      if (!rowNum) { errors.push('Santri ' + id + ' tidak ditemukan'); continue; }
      if (!it.halaqahBaru) { errors.push('Santri ' + id + ': halaqahBaru kosong'); continue; }
      planned.push({ rowNum, santriId: id, halaqahBaru: String(it.halaqahBaru) });
    }
    if (errors.length > 0) {
      return err('Validasi gagal, tidak ada yang diubah', { errors: errors });
    }

    // ---- APPLY ----
    planned.forEach(p => {
      sheet.getRange(p.rowNum, 4).setValue(p.halaqahBaru);
      const linkedHall = resolveHalaqahByIdOrName_({ halaqah: p.halaqahBaru });
      setByHeader_(sheet, p.rowNum, 'Halaqah ID', linkedHall ? linkedHall.id : '');
    });

    return ok({
      updated: planned.length,
      results: planned.map(p => ({ santriId: p.santriId, halaqahBaru: p.halaqahBaru, ok: true }))
    });
  } catch (e) {
    Logger.log('mutateSantriBulk: ' + e);
    return err(e.toString());
  } finally {
    lock.releaseLock();
  }
}

// ============================================================
// HALAQAH CRUD
// ============================================================
function createHalaqah(data) {
  const lock = LockService.getScriptLock();
  try {
    lock.waitLock(10000);
    ensureAllSheets();
    const sheet = SpreadsheetApp.getActiveSpreadsheet().getSheetByName(SH_MASTER_HALAQAH);
    const id = data.id || Utilities.getUuid();
    const jenisProgram = String(data.jenis_program || 'Belum ditentukan');
    if (!['Tahfidz', 'Tahsin', 'Belum ditentukan'].includes(jenisProgram)) return err('Jenis Program harus Tahfidz atau Tahsin.');
    appendByHeaders_(sheet, { ID: id, Nama: data.nama || '', Guru: data.guru || '', Status: data.status || 'Aktif', Sumber: data.sumber || 'custom', 'Jenis Program': jenisProgram });
    return ok({ id: id });
  } catch (e) { return err(e.toString()); }
  finally { lock.releaseLock(); }
}

function updateHalaqah(data) {
  const lock = LockService.getScriptLock();
  try {
    lock.waitLock(10000);
    ensureAllSheets();
    const sheet = SpreadsheetApp.getActiveSpreadsheet().getSheetByName(SH_MASTER_HALAQAH);
    const rows = sheet.getDataRange().getValues();
    const headers = rows[0] || [];
    const ix = { id: headerIndex_(headers, 'ID'), nama: headerIndex_(headers, 'Nama'), guru: headerIndex_(headers, 'Guru'), status: headerIndex_(headers, 'Status'), sumber: headerIndex_(headers, 'Sumber'), program: headerIndex_(headers, 'Jenis Program') };
    for (let i = 1; i < rows.length; i++) {
      if (String(rows[i][ix.id]) === String(data.id)) {
        const oldName = String(rows[i][ix.nama]);
        const newName = data.nama || oldName;
        sheet.getRange(i + 1, ix.nama + 1).setValue(newName);
        sheet.getRange(i + 1, ix.guru + 1).setValue(data.guru !== undefined ? data.guru : rows[i][ix.guru]);
        sheet.getRange(i + 1, ix.status + 1).setValue(data.status || rows[i][ix.status] || 'Aktif');
        sheet.getRange(i + 1, ix.sumber + 1).setValue(data.sumber || rows[i][ix.sumber] || 'custom');
        if (data.jenis_program !== undefined) {
          const jenisProgram = String(data.jenis_program || '').trim();
          if (!['Tahfidz', 'Tahsin', 'Belum ditentukan'].includes(jenisProgram)) return err('Jenis Program tidak valid.');
          sheet.getRange(i + 1, ix.program + 1).setValue(jenisProgram);
        }
        if (oldName !== newName) syncHalaqahName(oldName, newName);
        return ok({});
      }
    }
    return err('Halaqah tidak ditemukan');
  } catch (e) { return err(e.toString()); }
  finally { lock.releaseLock(); }
}

function deleteHalaqah(data) {
  const lock = LockService.getScriptLock();
  try {
    lock.waitLock(10000);
    const sheet = SpreadsheetApp.getActiveSpreadsheet().getSheetByName(SH_MASTER_HALAQAH);
    const rows = sheet.getDataRange().getValues();
    for (let i = 1; i < rows.length; i++) {
      if (String(rows[i][0]) === String(data.id)) {
        sheet.getRange(i + 1, 4).setValue('Nonaktif');
        return ok({});
      }
    }
    return err('Halaqah tidak ditemukan');
  } catch (e) { return err(e.toString()); }
  finally { lock.releaseLock(); }
}

function syncHalaqahName(oldName, newName) {
  try {
    const ss = SpreadsheetApp.getActiveSpreadsheet();
    const sSheet = ss.getSheetByName(SH_MASTER_SANTRI);
    const sRows = sSheet.getDataRange().getValues();
    for (let i = 1; i < sRows.length; i++) {
      if (String(sRows[i][3]) === oldName) sSheet.getRange(i + 1, 4).setValue(newName);
    }
    const dbSheet = getDbSheet();
    // Jika Database sudah memakai Santri ID, jangan ubah Halaqah historis.
    if (dbSheet && !getSantriIdColumn_(dbSheet)) {
      const dRows = dbSheet.getDataRange().getValues();
      for (let i = 1; i < dRows.length; i++) {
        if (String(dRows[i][3]) === oldName) dbSheet.getRange(i + 1, 4).setValue(newName);
      }
    }
  } catch (e) { Logger.log('syncHalaqahName: ' + e); }
}

// ============================================================
// ACTIVITY RECORDS
// ============================================================
function getData() {
  try {
    ensureAllSheets();
    const sheet = getDbSheet();
    if (!sheet) return [];
    const data = sheet.getDataRange().getValues();
    if (data.length <= 1) return [];
    const headers = data[0];
    const idx = {
      santriId: headerIndex_(headers, 'Santri ID'), halaqahId: headerIndex_(headers, 'Halaqah ID'),
      program: headerIndex_(headers, 'Jenis Program'), year: headerIndex_(headers, 'Tahun Ajaran'),
      semester: headerIndex_(headers, 'Semester'), period: headerIndex_(headers, 'Periode'),
      gradeStatus: headerIndex_(headers, 'Status Penilaian')
    };
    const val = (row, key) => idx[key] >= 0 ? row[idx[key]] : '';
    return data.slice(1).map(row => ({
      __backendId: String(row[0] || ''), santri_id: String(val(row, 'santriId') || ''),
      halaqah_id: String(val(row, 'halaqahId') || ''), jenis_program: String(val(row, 'program') || ''),
      tahun_ajaran: String(val(row, 'year') || ''), semester: String(val(row, 'semester') || ''),
      periode: String(val(row, 'period') || ''), status_penilaian: String(val(row, 'gradeStatus') || ''),
      nama_santri: String(row[1] || ''), kelas: String(row[2] || ''), halaqah: String(row[3] || ''),
      tanggal: row[4] instanceof Date ? row[4].toISOString() : String(row[4] || ''),
      juz: String(row[5] || ''), surah: String(row[6] || ''), ayat: String(row[7] || ''),
      jumlah_baris: row[8] === '' || row[8] == null ? '' : (Number(row[8]) || 0), status: String(row[9] || ''),
      evaluasi: String(row[10] || ''), tipe: String(row[11] || ''), kehadiran: String(row[12] || '')
    }));
  } catch (e) { Logger.log('getData: ' + e); return []; }
}

function getMasterSantriById_(studentId) {
  const id = String(studentId || '').trim();
  if (!id) return null;
  const sheet = SpreadsheetApp.getActiveSpreadsheet().getSheetByName(SH_MASTER_SANTRI);
  if (!sheet || sheet.getLastRow() < 2) return null;
  const values = sheet.getDataRange().getValues();
  const headers = values[0] || [];
  const idIdx = headerIndex_(headers, 'ID');
  const nameIdx = headerIndex_(headers, 'Nama');
  const classIdx = headerIndex_(headers, 'Kelas');
  const hallIdx = headerIndex_(headers, 'Halaqah');
  const hallIdIdx = headerIndex_(headers, 'Halaqah ID');
  const matches = values.slice(1).filter(row =>
    idIdx >= 0 && String(row[idIdx] || '').trim() === id
  );
  if (matches.length !== 1) return null;
  const row = matches[0];
  return {
    id: id,
    nama: String(nameIdx >= 0 ? row[nameIdx] || '' : ''),
    kelas: String(classIdx >= 0 ? row[classIdx] || '' : ''),
    halaqah: String(hallIdx >= 0 ? row[hallIdx] || '' : ''),
    halaqah_id: String(hallIdIdx >= 0 ? row[hallIdIdx] || '' : '')
  };
}

function resolveHalaqahForSantri_(studentId, payload) {
  const student = getMasterSantriById_(studentId);
  if (student) {
    let linked = student.halaqah_id
      ? resolveHalaqahByIdOrName_({ halaqah_id: student.halaqah_id })
      : null;
    if (!linked && student.halaqah) {
      linked = resolveHalaqahByIdOrName_({ halaqah: student.halaqah });
    }
    if (linked) return linked;
  }
  return resolveHalaqahByIdOrName_(payload || {});
}

function createRecord(data) {
  const lock = LockService.getScriptLock();
  try {
    lock.waitLock(10000);
    ensureAllSheets();
    const sheet = getDbSheet();
    const headers = sheet.getRange(1, 1, 1, sheet.getLastColumn()).getValues()[0];
    const id = Utilities.getUuid();
    const row = Array(headers.length).fill('');
    [id, data.nama_santri || '', data.kelas || '', data.halaqah || '',
      data.tanggal || new Date().toISOString(), data.juz || '', data.surah || '',
      data.ayat || '', data.jumlah_baris === '' || data.jumlah_baris == null ? '' : (Number(data.jumlah_baris) || 0), data.status || '',
      data.evaluasi || '', data.tipe || '', data.kehadiran || ''].forEach((value, index) => { row[index] = value; });
    const idIdx = headerIndex_(headers, 'Santri ID');
    const hallIdIdx = headerIndex_(headers, 'Halaqah ID');
    const programIdx = headerIndex_(headers, 'Jenis Program');
    const yearIdx = headerIndex_(headers, 'Tahun Ajaran');
    const semesterIdx = headerIndex_(headers, 'Semester');
    const periodIdx = headerIndex_(headers, 'Periode');
    const gradeStatusIdx = headerIndex_(headers, 'Status Penilaian');
    const suppliedSantriId = String(data.santri_id || '').trim();
    let resolvedStudentId = '';
    if (suppliedSantriId) {
      resolvedStudentId = validateMasterSantriId_(suppliedSantriId);
      if (!resolvedStudentId) return err('Santri ID tidak ditemukan atau tidak unik di Master_Santri.');
    } else {
      resolvedStudentId = resolveMasterSantriIdByName_(data.nama_santri);
    }
    // Catatan mutasi menyimpan Halaqah asal sebagai snapshot peristiwa,
    // sedangkan setoran/ujian/presensi memakai Halaqah aktif milik santri.
    const isHalaqahMove = String(data.tipe || '').trim() === 'mutasi_tahfidz';
    const hall = isHalaqahMove
      ? resolveHalaqahByIdOrName_({ halaqah_id: data.halaqah_id, halaqah: data.halaqah })
      : resolveHalaqahForSantri_(resolvedStudentId, { halaqah_id: data.halaqah_id, halaqah: data.halaqah });

    if (String(data.tipe || '').trim() === 'ujian_semester') {
      const examType = String(data.surah || '').trim();
      const expectedProgram = examType.includes('Tahsin/Iqra') ? 'Tahsin' :
        examType.includes('Tahfidz') ? 'Tahfidz' : '';
      const allowedTypes = ['UTS Tahfidz', 'UAS Tahfidz', 'UTS Tahsin/Iqra', 'UAS Tahsin/Iqra'];
      if (!hall || !['Tahfidz', 'Tahsin'].includes(String(hall.jenis_program || ''))) {
        return err('Program Halaqah belum ditentukan. Admin harus mengatur Jenis Program terlebih dahulu.');
      }
      if (!allowedTypes.includes(examType) || expectedProgram !== hall.jenis_program) {
        return err('Jenis ujian tidak sesuai dengan program Halaqah santri.');
      }
      const academicYear = String(data.tahun_ajaran || '').trim();
      const semester = String(data.semester || '').trim();
      const gradeStatus = String(data.status_penilaian || '').trim();
      const allowedGradeStatuses = ['Sudah Dinilai', 'Belum Dinilai', 'Tidak Mengikuti', 'Dikecualikan'];
      if (!academicYear || academicYear.length > 30 || !['Ganjil', 'Genap'].includes(semester)) {
        return err('Tahun Ajaran dan Semester yang valid wajib diisi untuk nilai ujian.');
      }
      if (!allowedGradeStatuses.includes(gradeStatus)) {
        return err('Status Penilaian harus Sudah Dinilai, Belum Dinilai, Tidak Mengikuti, atau Dikecualikan.');
      }
      if (gradeStatus === 'Sudah Dinilai') {
        const scores = [
          Number(data.juz),
          Number(data.jumlah_baris),
          Number((String(data.evaluasi || '').match(/Fashahah:\s*([0-9]+(?:[.,][0-9]+)?)/i) || [])[1])
        ];
        if (scores.some(value => !Number.isFinite(value) || value < 10 || value > 100)) {
          return err('Nilai Kelancaran, Tajwid, dan Fashahah harus berada pada rentang 10 sampai 100.');
        }
      } else {
        // Catatan non-penilaian tidak boleh terlihat sebagai nilai nol/angka.
        row[5] = '';
        row[7] = '';
        row[8] = '';
      }
      if (gradeStatusIdx >= 0) row[gradeStatusIdx] = gradeStatus;
      if (yearIdx >= 0) row[yearIdx] = academicYear;
      if (semesterIdx >= 0) row[semesterIdx] = semester;
      if (periodIdx >= 0) row[periodIdx] = examType.startsWith('UTS') ? 'UTS' : 'UAS';
    }

    if (hall) row[3] = hall.nama || data.halaqah || '';
    if (idIdx >= 0) row[idIdx] = resolvedStudentId;
    if (hallIdIdx >= 0) row[hallIdIdx] = hall ? hall.id : '';
    if (programIdx >= 0) row[programIdx] = hall ? hall.jenis_program : '';
    if (gradeStatusIdx >= 0 && String(data.tipe || '').trim() !== 'ujian_semester') row[gradeStatusIdx] = data.status_penilaian || '';
    sheet.appendRow(row);
    return ok({ id: id, santri_id: resolvedStudentId, halaqah_id: hall ? hall.id : '', jenis_program: hall ? hall.jenis_program : '' });
  } catch (e) { return err(e.toString()); }
  finally { lock.releaseLock(); }
}

function updateRecord(data) {
  const lock = LockService.getScriptLock();
  try {
    lock.waitLock(10000);
    ensureAllSheets();
    const sheet = getDbSheet();
    const rows = sheet.getDataRange().getValues();
    for (let i = 1; i < rows.length; i++) {
      if (String(rows[i][0]) === String(data.__backendId)) {
        sheet.getRange(i + 1, 1, 1, 13).setValues([[
          data.__backendId, data.nama_santri, data.kelas, data.halaqah,
          data.tanggal, data.juz, data.surah, data.ayat,
          data.jumlah_baris, data.status, data.evaluasi, data.tipe, data.kehadiran
        ]]);
        const idCol = getSantriIdColumn_(sheet);
        if (idCol && data.santri_id !== undefined) sheet.getRange(i + 1, idCol).setValue(data.santri_id || '');
        ['Halaqah ID','Jenis Program','Tahun Ajaran','Semester','Periode','Status Penilaian'].forEach(name => {
          const idx = headerIndex_(rows[0], name);
          const key = ({'Halaqah ID':'halaqah_id','Jenis Program':'jenis_program','Tahun Ajaran':'tahun_ajaran','Semester':'semester','Periode':'periode','Status Penilaian':'status_penilaian'})[name];
          if (idx >= 0 && Object.prototype.hasOwnProperty.call(data, key)) sheet.getRange(i + 1, idx + 1).setValue(data[key] || '');
        });
        return ok({});
      }
    }
    return err('Record tidak ditemukan');
  } catch (e) { return err(e.toString()); }
  finally { lock.releaseLock(); }
}

function deleteRecord(data) {
  const lock = LockService.getScriptLock();
  try {
    lock.waitLock(10000);
    const sheet = getDbSheet();
    const rows = sheet.getDataRange().getValues();
    for (let i = 1; i < rows.length; i++) {
      if (String(rows[i][0]) === String(data.__backendId)) {
        sheet.deleteRow(i + 1);
        return ok({});
      }
    }
    return err('Record tidak ditemukan');
  } catch (e) { return err(e.toString()); }
  finally { lock.releaseLock(); }
}

// ============================================================
// BULK ATTENDANCE
// Logika: skip Alfa jika santri sudah setoran (setoran_kehadiran) di tanggal sama
// ============================================================
function attendanceDateKey_(value) {
  if (value instanceof Date) {
    return Utilities.formatDate(value, Session.getScriptTimeZone(), 'yyyy-MM-dd');
  }
  return String(value == null ? '' : value).trim().split('T')[0];
}

function buildAttendanceMasterIndex_() {
  ensureAllSheets();
  const sheet = SpreadsheetApp.getActiveSpreadsheet().getSheetByName(SH_MASTER_SANTRI);
  if (!sheet || sheet.getLastRow() < 2) {
    return { isOk: false, message: 'Master Santri belum tersedia.' };
  }

  const allValues = sheet.getDataRange().getValues();
  const headers = allValues[0] || [];
  const hallIdIdx = headerIndex_(headers, 'Halaqah ID');
  const hallSheet = SpreadsheetApp.getActiveSpreadsheet().getSheetByName(SH_MASTER_HALAQAH);
  const hallValues = hallSheet && hallSheet.getLastRow() > 1 ? hallSheet.getDataRange().getValues() : [];
  const hallHeaders = hallValues[0] || [];
  const hallIdMasterIdx = headerIndex_(hallHeaders, 'ID');
  const hallProgramIdx = headerIndex_(hallHeaders, 'Jenis Program');
  const hallProgramById = new Map();
  hallValues.slice(1).forEach(row => {
    if (hallIdMasterIdx >= 0) hallProgramById.set(String(row[hallIdMasterIdx] || '').trim(), String(hallProgramIdx >= 0 ? row[hallProgramIdx] || '' : ''));
  });
  const values = allValues.slice(1);
  const byId = new Map();
  const byName = new Map();
  values.forEach(row => {
    const hallId = hallIdIdx >= 0 ? String(row[hallIdIdx] || '').trim() : '';
    const student = {
      id: String(row[0] || '').trim(),
      nama: String(row[1] || '').trim(),
      kelas: String(row[2] || '').trim(),
      halaqah: String(row[3] || '').trim(),
      halaqah_id: hallId,
      jenis_program: hallProgramById.get(hallId) || '',
      status: String(row[5] || 'Aktif').trim()
    };
    const idKey = student.id;
    const nameKey = authNorm_(student.nama);
    if (idKey) {
      if (!byId.has(idKey)) byId.set(idKey, []);
      byId.get(idKey).push(student);
    }
    if (nameKey) {
      if (!byName.has(nameKey)) byName.set(nameKey, []);
      byName.get(nameKey).push(student);
    }
  });

  const uniqueActiveByName = new Map();
  byName.forEach((matches, key) => {
    const active = matches.filter(item => authNorm_(item.status || 'Aktif') === 'aktif');
    if (active.length === 1) uniqueActiveByName.set(key, active[0]);
  });

  return { isOk: true, byId, byName, uniqueActiveByName };
}

function authorizeAttendanceBatch_(attendances, profile) {
  if (!Array.isArray(attendances)) return err('Format daftar presensi tidak valid.');
  const masterIndex = buildAttendanceMasterIndex_();
  if (!masterIndex.isOk) return err(masterIndex.message || 'Gagal membaca Master Santri.');

  const isAdmin = isAdminUser_(profile);
  const allowedHalls = isAdmin ? null : getAuthorizedHalaqahs_(profile);
  if (!isAdmin && !allowedHalls.size) {
    return err('Akun Guru belum memiliki penugasan Halaqah aktif.', { code: 'FORBIDDEN' });
  }

  const normalized = [];
  for (let i = 0; i < attendances.length; i++) {
    const input = attendances[i] || {};
    const suppliedId = String(input.santri_id || input.santriId || '').trim();
    const idMatches = suppliedId ? (masterIndex.byId.get(suppliedId) || []) : [];
    let student = null;

    if (suppliedId) {
      // A supplied stable ID must resolve exactly once. Do not silently
      // redirect a bad ID to a different santri merely because the name matches.
      if (idMatches.length === 1) student = idMatches[0];
    } else {
      const nameKey = authNorm_(input.nama_santri);
      student = nameKey ? masterIndex.uniqueActiveByName.get(nameKey) || null : null;
    }

    if (!student || authNorm_(student.status || 'Aktif') !== 'aktif') {
      return err('Presensi baris ' + (i + 1) +
        ': identitas santri tidak ditemukan secara unik atau santri tidak aktif. Tidak ada perubahan yang diterapkan.', {
          code: 'INVALID_STUDENT'
        });
    }
    if (!isAdmin && !allowedHalls.has(authNorm_(student.halaqah))) {
      return err('Presensi baris ' + (i + 1) +
        ': santri berada di luar Halaqah yang diizinkan. Tidak ada perubahan yang diterapkan.', {
          code: 'FORBIDDEN'
        });
    }

    const dateKey = attendanceDateKey_(input.tanggal);
    const status = String(input.kehadiran || '').trim();
    const parsedDate = dateKey ? new Date(dateKey + 'T12:00:00') : null;
    const dateIsValid = !!parsedDate && Number.isFinite(parsedDate.getTime()) &&
      Utilities.formatDate(parsedDate, Session.getScriptTimeZone(), 'yyyy-MM-dd') === dateKey;
    if (!dateIsValid || !/^\\d{4}-\\d{2}-\\d{2}$/.test(dateKey)) {
      return err('Presensi baris ' + (i + 1) + ': tanggal tidak valid.');
    }
    if (!['Hadir', 'Izin', 'Sakit', 'Alfa'].includes(status)) {
      return err('Presensi baris ' + (i + 1) + ': status harus Hadir, Izin, Sakit, atau Alfa.');
    }

    normalized.push(Object.assign({}, input, {
      santri_id: student.id,
      nama_santri: student.nama,
      kelas: student.kelas,
      halaqah: student.halaqah,
      halaqah_id: student.halaqah_id || '',
      jenis_program: student.jenis_program || '',
      tanggal: input.tanggal || dateKey,
      kehadiran: status
    }));
  }

  return { isOk: true, attendances: normalized, masterIndex: masterIndex };
}

function processBulkAttendance(attendances, masterIndex) {
  const lock = LockService.getScriptLock();
  try {
    lock.waitLock(15000);
    const sheet = getDbSheet();
    const rows = sheet.getDataRange().getValues();
    const idCol = getSantriIdColumn_(sheet);
    const index = masterIndex && masterIndex.isOk ? masterIndex : buildAttendanceMasterIndex_();
    if (!index.isOk) return err(index.message || 'Gagal membaca Master Santri.');

    const rowIndex = new Map();
    const hallIdIdx = headerIndex_(rows[0] || [], 'Halaqah ID');
    const programIdx = headerIndex_(rows[0] || [], 'Jenis Program');
    const activeUniqueNames = index.uniqueActiveByName;
    const makeKey = (id, name) => id
      ? 'id:' + String(id).trim()
      : 'name:' + authNorm_(name);

    // Index the Database once for the entire batch instead of rescanning it
    // for each student. Legacy rows without Santri ID are resolved by unique name.
    for (let i = 1; i < rows.length; i++) {
      const row = rows[i];
      const id = idCol ? String(row[idCol - 1] || '').trim() : '';
      const name = String(row[1] || '').trim();
      const resolved = id || (activeUniqueNames.get(authNorm_(name)) || {}).id || '';
      const key = makeKey(resolved, name);
      const date = attendanceDateKey_(row[4]);
      if (!date || key === 'name:') continue;
      const compound = key + '|' + date;
      let state = rowIndex.get(compound);
      if (!state) {
        state = { hasSetoran: false, attendanceIndex: -1 };
        rowIndex.set(compound, state);
      }
      if (String(row[11] || '').trim() === 'setoran_kehadiran') state.hasSetoran = true;
      if (String(row[11] || '').trim() === 'kehadiran' && state.attendanceIndex < 0) {
        state.attendanceIndex = i;
      }
    }

    const updates = [];
    const pendingRows = [];
    const seen = new Set();
    let skippedCount = 0;

    for (const att of attendances || []) {
      const studentId = String(att.santri_id || '').trim();
      const name = String(att.nama_santri || '').trim();
      const date = attendanceDateKey_(att.tanggal);
      const key = makeKey(studentId, name);
      const compound = key + '|' + date;
      if (!date || key === 'name:') return err('Tanggal atau identitas santri tidak valid pada batch presensi.');
      if (seen.has(compound)) return err('Ada santri yang tercantum lebih dari satu kali dalam batch. Tidak ada perubahan yang diterapkan.');
      seen.add(compound);

      let state = rowIndex.get(compound);
      if (!state) {
        state = { hasSetoran: false, attendanceIndex: -1 };
        rowIndex.set(compound, state);
      }

      // A setoran already marks the student Hadir. It takes precedence over any
      // manual presence status and must never be overwritten by Alfa/Izin/Sakit.
      if (state.hasSetoran) {
        skippedCount++;
        continue;
      }

      if (state.attendanceIndex >= 0) {
        updates.push({ rowIndex: state.attendanceIndex, status: att.kehadiran });
        rows[state.attendanceIndex][12] = att.kehadiran;
        state.attendanceIndex = state.attendanceIndex;
      } else {
        const newRow = Array(Math.max(rows[0] ? rows[0].length : 13, idCol || 0, 13)).fill('');
        newRow[0] = Utilities.getUuid();
        newRow[1] = name;
        newRow[2] = att.kelas || '';
        newRow[3] = att.halaqah || '';
        newRow[4] = att.tanggal;
        newRow[8] = 0;
        newRow[11] = 'kehadiran';
        newRow[12] = att.kehadiran;
        if (idCol) newRow[idCol - 1] = studentId;
        if (hallIdIdx >= 0) newRow[hallIdIdx] = att.halaqah_id || '';
        if (programIdx >= 0) newRow[programIdx] = att.jenis_program || '';
        const virtualIndex = rows.length + pendingRows.length;
        pendingRows.push(newRow);
        state.attendanceIndex = virtualIndex;
      }
    }

    // Group existing attendance cell updates by status and issue one
    // RangeList write per status instead of one Spreadsheet call per student.
    const updatesByStatus = new Map();
    updates.forEach(item => {
      const sheetRow = item.rowIndex + 1;
      if (!updatesByStatus.has(item.status)) updatesByStatus.set(item.status, []);
      updatesByStatus.get(item.status).push('M' + sheetRow);
    });
    updatesByStatus.forEach((a1Ranges, status) => {
      sheet.getRangeList(a1Ranges).setValue(status);
    });

    if (pendingRows.length) {
      const firstRow = sheet.getLastRow() + 1;
      sheet.getRange(firstRow, 1, pendingRows.length, pendingRows[0].length).setValues(pendingRows);
    }

    return ok({
      message: 'Diperbarui: ' + updates.length + ', ditambahkan: ' +
        pendingRows.length + ', dilewati karena sudah setor: ' + skippedCount,
      updatedCount: updates.length,
      addedCount: pendingRows.length,
      skippedCount: skippedCount
    });
  } catch (e) { return err(e.toString()); }
  finally { lock.releaseLock(); }
}

// ============================================================
// RIWAYAT SETORAN TERAKHIR (untuk panel input setoran)
// Payload: { santriNama, limit?, sebelumTanggal? }
// Catatan: Database menyimpan nama_santri, bukan santriId.
// ============================================================
function getRiwayatSetoran(data) {
  try {
    const santriNama = String((data && data.santriNama) || '').trim();
    const santriId = String((data && (data.santriId || data.santri_id)) || '').trim();
    const limit = Math.min(Number((data && data.limit) || 5), 50);
    const sebelumTanggal = data && data.sebelumTanggal ? new Date(data.sebelumTanggal) : null;

    if (!santriNama && !santriId) return err('santriNama atau santriId wajib diisi');

    const sheet = getDbSheet();
    if (!sheet) return ok({ records: [], total: 0 });

    const rows = sheet.getDataRange().getValues();
    const idCol = getSantriIdColumn_(sheet);
    const matches = [];

    for (let i = 1; i < rows.length; i++) {
      const row = rows[i];
      const sameStudent = santriId && idCol
        ? String(row[idCol - 1] || '') === santriId
        : String(row[1] || '') === santriNama;
      if (!sameStudent) continue;

      const tipe = String(row[11] || '');
      if (tipe !== 'setoran' && tipe !== 'setoran_kehadiran') continue;

      const tgl = row[4] instanceof Date ? row[4] : new Date(row[4]);
      if (sebelumTanggal && tgl >= sebelumTanggal) continue;

      matches.push({
        tanggal: tgl.toISOString(),
        juz: String(row[5] || ''),
        surah: String(row[6] || ''),
        ayat: String(row[7] || ''),
        jumlahBaris: Number(row[8]) || 0,
        status: String(row[9] || ''),
        evaluasi: String(row[10] || ''),
        tipe: tipe,
        kehadiran: String(row[12] || '')
      });
    }

    matches.sort((a, b) => new Date(b.tanggal) - new Date(a.tanggal));
    return ok({ records: matches.slice(0, limit), total: matches.length });
  } catch (e) {
    Logger.log('getRiwayatSetoran: ' + e);
    return err(e.toString());
  }
}

// ============================================================
// SERVER-SIDE AUTHENTICATION & AUTHORIZATION
// ============================================================
const RHS_SESSION_TTL_SECONDS = 21600; // 6 jam

function authNorm_(value) {
  return normalizeIdentityMigrationValue_(value);
}

function userSheetInfo_() {
  const sheet = SpreadsheetApp.getActiveSpreadsheet().getSheetByName(SH_USERS);
  if (!sheet || sheet.getLastRow() < 2) return null;

  const range = sheet.getDataRange();
  const values = range.getValues();
  const displayValues = range.getDisplayValues();
  const headers = values[0].map(authNorm_);
  const findColumn = aliases => {
    for (const alias of aliases) {
      const index = headers.indexOf(authNorm_(alias));
      if (index >= 0) return index;
    }
    return -1;
  };

  // Sheet Users lama dapat memakai nama kolom Password/Kata Sandi
  // dan Halaqah, sedangkan format baru memakai PIN dan Referensi.
  const columns = {
    username: findColumn(['Username', 'Nama Pengguna', 'User']),
    pin: findColumn(['PIN', 'Password', 'Kata Sandi', 'Sandi']),
    role: findColumn(['Role', 'Peran', 'Hak Akses']),
    reference: findColumn(['Referensi', 'Halaqah', 'Akses Halaqah', 'Penugasan'])
  };
  if (Object.values(columns).some(i => i < 0)) {
    throw new Error(
      'Format sheet Users tidak dikenali. Kolom yang didukung: Username, PIN/Password, Role, Referensi/Halaqah.'
    );
  }
  return { sheet: sheet, values: values, displayValues: displayValues, columns: columns };
}

function canonicalUserRole_(value) {
  const role = authNorm_(value);
  if (role === 'admin' || role === 'administrator') return 'Admin';
  if (role === 'guru' || role === 'teacher') return 'Guru';
  return '';
}

function findUserByUsername_(username) {
  const info = userSheetInfo_();
  if (!info) return null;
  const key = authNorm_(username);
  const matches = [];
  for (let i = 1; i < info.values.length; i++) {
    if (authNorm_(info.values[i][info.columns.username]) === key) {
      matches.push({ rowIndex: i + 1, row: info.values[i], info: info });
    }
  }
  return matches.length === 1 ? matches[0] : null;
}

function profileFromUserRow_(entry) {
  const c = entry.info.columns;
  const role = canonicalUserRole_(entry.row[c.role]);
  const reference = String(entry.row[c.reference] || '').trim();
  return {
    username: String(entry.row[c.username] || '').trim(),
    role: role,
    halaqah: role === 'Guru' ? reference : ''
  };
}

function rhsSessionIndexKey_(username) {
  const digest = Utilities.computeDigest(
    Utilities.DigestAlgorithm.SHA_256,
    authNorm_(username),
    Utilities.Charset.UTF_8
  );
  return 'rhs_user_sessions_' + Utilities.base64EncodeWebSafe(digest).replace(/=+$/g, '').slice(0, 40);
}

function createRhsSession_(profile) {
  const cache = CacheService.getScriptCache();
  const token = Utilities.getUuid().replace(/-/g, '') +
    Utilities.getUuid().replace(/-/g, '');
  cache.put(
    'rhs_session_' + token,
    JSON.stringify(profile),
    RHS_SESSION_TTL_SECONDS
  );
  const indexKey = rhsSessionIndexKey_(profile.username);
  let tokens = [];
  try {
    tokens = JSON.parse(cache.get(indexKey) || '[]');
    if (!Array.isArray(tokens)) tokens = [];
  } catch (e) {
    tokens = [];
  }
  tokens = tokens.filter(Boolean).slice(-99);
  tokens.push(token);
  cache.put(indexKey, JSON.stringify(tokens), RHS_SESSION_TTL_SECONDS);
  return token;
}

function invalidateRhsSessionsForUsername_(username) {
  const cache = CacheService.getScriptCache();
  const indexKey = rhsSessionIndexKey_(username);
  let tokens = [];
  try {
    tokens = JSON.parse(cache.get(indexKey) || '[]');
    if (!Array.isArray(tokens)) tokens = [];
  } catch (e) {
    tokens = [];
  }
  tokens.forEach(token => {
    if (token) cache.remove('rhs_session_' + String(token));
  });
  cache.remove(indexKey);
}

function getRhsSession_(payload) {
  const token = String(payload && payload.sessionToken || '').trim();
  if (!token || token.length > 128) return null;
  const raw = CacheService.getScriptCache().get('rhs_session_' + token);
  if (!raw) return null;
  try {
    const cachedProfile = JSON.parse(raw);
    if (!cachedProfile || !cachedProfile.username ||
        !['Admin', 'Guru'].includes(cachedProfile.role)) return null;
    // Recheck the current Users sheet on every request. Account deletion,
    // role changes, and assignment changes take effect immediately.
    const entry = findUserByUsername_(cachedProfile.username);
    if (!entry) {
      CacheService.getScriptCache().remove('rhs_session_' + token);
      return null;
    }
    const currentProfile = profileFromUserRow_(entry);
    if (currentProfile.role !== cachedProfile.role ||
        currentProfile.halaqah !== cachedProfile.halaqah) {
      CacheService.getScriptCache().remove('rhs_session_' + token);
      return null;
    }
    return currentProfile;
  } catch (e) {
    return null;
  }
}

function teacherAccessSheet_(createIfMissing) {
  const ss = SpreadsheetApp.getActiveSpreadsheet();
  let sheet = ss.getSheetByName(SH_TEACHER_ACCESS);
  if (!sheet && createIfMissing) {
    sheet = ss.insertSheet(SH_TEACHER_ACCESS);
    sheet.appendRow(['ID', 'Username', 'Halaqah', 'Expires At', 'Granted By', 'Status']);
    sheet.setFrozenRows(1);
  }
  return sheet;
}

function getAuthorizedHalaqahs_(profile) {
  if (!profile || profile.role !== 'Guru') return new Set();
  const allowed = new Set();
  const primary = String(profile.halaqah || '').trim();
  if (primary) allowed.add(authNorm_(primary));

  const sheet = teacherAccessSheet_(false);
  if (!sheet || sheet.getLastRow() < 2) return allowed;
  const rows = sheet.getDataRange().getValues();
  const now = new Date();
  rows.slice(1).forEach(row => {
    const username = String(row[1] || '').trim();
    const halaqah = String(row[2] || '').trim();
    const expiry = row[3] instanceof Date ? row[3] : new Date(row[3]);
    const status = authNorm_(row[5]);
    if (authNorm_(username) === authNorm_(profile.username) &&
        halaqah && status === 'aktif' && Number.isFinite(expiry.getTime()) && expiry > now) {
      allowed.add(authNorm_(halaqah));
    }
  });
  return allowed;
}

function isHalaqahAuthorized_(profile, halaqah) {
  if (isAdminUser_(profile)) return true;
  const allowed = getAuthorizedHalaqahs_(profile);
  return allowed.has(authNorm_(halaqah));
}

function getTeacherAccessForAdmin_() {
  const sheet = teacherAccessSheet_(false);
  if (!sheet || sheet.getLastRow() < 2) return ok({ grants: [] });
  const now = new Date();
  const grants = sheet.getDataRange().getValues().slice(1).map(row => {
    const expiry = row[3] instanceof Date ? row[3] : new Date(row[3]);
    const storedStatus = String(row[5] || 'Aktif');
    const status = authNorm_(storedStatus) === 'dicabut'
      ? 'Dicabut'
      : (Number.isFinite(expiry.getTime()) && expiry <= now ? 'Kedaluwarsa' : 'Aktif');
    return {
      id: String(row[0] || ''), username: String(row[1] || ''),
      halaqah: String(row[2] || ''),
      expiresAt: Number.isFinite(expiry.getTime()) ? expiry.toISOString() : '',
      grantedBy: String(row[4] || ''), status: status
    };
  }).sort((a, b) => new Date(b.expiresAt || 0) - new Date(a.expiresAt || 0));
  return ok({ grants: grants });
}

function grantTeacherAccessForAdmin_(payload, profile) {
  const username = String(payload.username || '').trim();
  const halaqah = String(payload.halaqah || '').trim();
  const expiresAt = new Date(payload.expiresAt || '');
  if (!username || !halaqah || !Number.isFinite(expiresAt.getTime())) {
    return err('Pilih akun Guru, Halaqah, dan waktu kedaluwarsa.');
  }
  const entry = findUserByUsername_(username);
  if (!entry || String(entry.row[entry.info.columns.role] || '').trim() !== 'Guru') {
    return err('Akun tujuan tidak ditemukan atau bukan akun Guru.');
  }
  const primaryHalaqah = String(entry.row[entry.info.columns.reference] || '').trim();
  if (authNorm_(primaryHalaqah) === authNorm_(halaqah)) {
    return err('Halaqah tersebut sudah menjadi penugasan utama Guru.');
  }
  const master = getMasterData();
  if (!master.isOk || !(master.halaqah || []).some(h =>
    authNorm_(h.nama) === authNorm_(halaqah) && authNorm_(h.status || 'Aktif') === 'aktif'
  )) return err('Halaqah tujuan tidak ditemukan atau tidak aktif.');

  const now = new Date();
  const maxExpiry = new Date(now.getTime() + 30 * 24 * 60 * 60 * 1000);
  if (expiresAt <= now || expiresAt > maxExpiry) {
    return err('Masa akses harus berakhir setelah sekarang dan maksimal 30 hari.');
  }

  const sheet = teacherAccessSheet_(true);
  const rows = sheet.getDataRange().getValues();
  const alreadyActive = rows.slice(1).some(row => {
    const expiry = row[3] instanceof Date ? row[3] : new Date(row[3]);
    return authNorm_(row[1]) === authNorm_(username) &&
      authNorm_(row[2]) === authNorm_(halaqah) &&
      authNorm_(row[5]) === 'aktif' &&
      Number.isFinite(expiry.getTime()) && expiry > now;
  });
  if (alreadyActive) return err('Akses sementara untuk Halaqah ini masih aktif.');

  const id = Utilities.getUuid();
  sheet.appendRow([id, username, halaqah, expiresAt, profile.username, 'Aktif']);
  logAuditAction_(profile.username, 'Akses Guru Pengganti', username + ' · ' + halaqah + ' · sampai ' + expiresAt.toISOString());
  return ok({ id: id, expiresAt: expiresAt.toISOString() });
}

function revokeTeacherAccessForAdmin_(payload, profile) {
  const id = String(payload.id || '').trim();
  if (!id) return err('ID akses sementara wajib diisi.');
  const sheet = teacherAccessSheet_(false);
  if (!sheet || sheet.getLastRow() < 2) return err('Data akses sementara tidak ditemukan.');
  const rows = sheet.getDataRange().getValues();
  const matches = [];
  for (let i = 1; i < rows.length; i++) {
    if (String(rows[i][0] || '') === id) matches.push(i + 1);
  }
  if (matches.length !== 1) return err('Akses tidak ditemukan atau duplikat.');
  sheet.getRange(matches[0], 6).setValue('Dicabut');
  logAuditAction_(profile.username, 'Cabut Akses Guru Pengganti', id);
  return ok({});
}

function loginRhsUser_(payload) {
  const username = String(payload && payload.username || '').trim();
  const pin = String(payload && payload.pin || '').trim();
  if (!username || !pin) return err('Username dan PIN wajib diisi.');

  const cache = CacheService.getScriptCache();
  const attemptKey = 'rhs_login_attempt_' + authNorm_(username);
  const attempts = Number(cache.get(attemptKey) || 0);
  if (attempts >= 8) return err('Terlalu banyak percobaan login. Coba kembali 15 menit lagi.');

  let entry;
  try {
    entry = findUserByUsername_(username);
  } catch (e) {
    Logger.log('loginRhsUser_: ' + e);
    return err('Data akun belum dapat dibaca. Hubungi Admin.');
  }

  if (!entry) {
    cache.put(attemptKey, String(attempts + 1), 900);
    return err('Akun tidak ditemukan atau username terdaftar lebih dari satu. Periksa sheet Users.', {
      code: 'ACCOUNT_NOT_UNIQUE'
    });
  }

  const c = entry.info.columns;
  const rawPin = String(entry.row[c.pin] == null ? '' : entry.row[c.pin]).trim();
  const shownPin = String(entry.info.displayValues[entry.rowIndex - 1][c.pin] || '').trim();
  // getValues menjaga nilai numerik PIN; getDisplayValues menjaga PIN
  // yang memiliki format tampilan khusus (misalnya nol di depan).
  const pinMatches = pin === rawPin || pin === shownPin;
  const role = canonicalUserRole_(entry.row[c.role]);

  if (!pinMatches) {
    cache.put(attemptKey, String(attempts + 1), 900);
    return err('PIN tidak cocok dengan data akun pada sheet Users.', { code: 'PIN_MISMATCH' });
  }
  if (!role) {
    cache.put(attemptKey, String(attempts + 1), 900);
    return err('Role akun harus Admin atau Guru. Periksa kolom Role pada sheet Users.', {
      code: 'INVALID_ACCOUNT_ROLE'
    });
  }

  cache.remove(attemptKey);
  const profile = profileFromUserRow_(entry);
  const sessionToken = createRhsSession_(profile);
  return ok({
    username: profile.username,
    role: profile.role,
    halaqah: profile.halaqah,
    sessionToken: sessionToken,
    expiresIn: RHS_SESSION_TTL_SECONDS
  });
}

function validateRhsSession_(payload) {
  const profile = getRhsSession_(payload);
  if (!profile) return err('Sesi login berakhir. Silakan masuk kembali.', { code: 'AUTH_REQUIRED' });
  return ok(profile);
}

function logoutRhsUser_(payload) {
  const token = String(payload && payload.sessionToken || '').trim();
  if (token) CacheService.getScriptCache().remove('rhs_session_' + token);
  return ok({});
}

function isAdminUser_(profile) {
  return !!profile && canonicalUserRole_(profile.role) === 'Admin';
}

function ensureAdminUser_(profile) {
  if (!isAdminUser_(profile)) return err('Akses hanya untuk Admin.', { code: 'FORBIDDEN' });
  return null;
}

function isSameHalaqah_(a, b) {
  return authNorm_(a) !== '' && authNorm_(a) === authNorm_(b);
}

function getMasterSantriById_(id) {
  const key = String(id || '').trim();
  if (!key) return null;
  const sheet = SpreadsheetApp.getActiveSpreadsheet().getSheetByName(SH_MASTER_SANTRI);
  if (!sheet || sheet.getLastRow() < 2) return null;
  const rows = sheet.getDataRange().getValues().slice(1)
    .filter(r => String(r[0] || '').trim() === key);
  if (rows.length !== 1) return null;
  return {
    id: String(rows[0][0] || ''),
    nama: String(rows[0][1] || ''),
    kelas: String(rows[0][2] || ''),
    halaqah: String(rows[0][3] || ''),
    status: String(rows[0][5] || '')
  };
}

function authorizeStudentPayload_(payload, profile) {
  if (isAdminUser_(profile)) return { isOk: true, student: null };
  if (!getAuthorizedHalaqahs_(profile).size) {
    return err('Akun Guru belum memiliki penugasan Halaqah aktif.', { code: 'FORBIDDEN' });
  }

  let student = getMasterSantriById_(payload && (payload.santri_id || payload.santriId));
  if (!student) {
    const nameKey = authNorm_(payload && payload.nama_santri);
    const sheet = SpreadsheetApp.getActiveSpreadsheet().getSheetByName(SH_MASTER_SANTRI);
    if (sheet && sheet.getLastRow() > 1) {
      const matches = sheet.getDataRange().getValues().slice(1).filter(r =>
        authNorm_(r[1]) === nameKey && authNorm_(r[5] || 'Aktif') === 'aktif'
      );
      if (matches.length === 1) {
        student = {
          id: String(matches[0][0] || ''), nama: String(matches[0][1] || ''),
          kelas: String(matches[0][2] || ''), halaqah: String(matches[0][3] || ''),
          status: String(matches[0][5] || '')
        };
      }
    }
  }
  if (!student || authNorm_(student.status || 'Aktif') !== 'aktif' ||
      !isHalaqahAuthorized_(profile, student.halaqah)) {
    return err('Santri berada di luar Halaqah yang menjadi hak akses aktif akun ini.', { code: 'FORBIDDEN' });
  }
  return { isOk: true, student: student };
}

function authorizeExistingRecord_(recordRow, idColumn, profile) {
  if (isAdminUser_(profile)) return true;
  if (isHalaqahAuthorized_(profile, recordRow[3])) return true;
  if (idColumn) {
    const student = getMasterSantriById_(recordRow[idColumn - 1]);
    return !!student && isHalaqahAuthorized_(profile, student.halaqah);
  }
  return false;
}

function getDataForProfile_(profile, masterData, allowedHalls) {
  const records = getData();
  if (isAdminUser_(profile)) return records;
  const authorizedHalls = allowedHalls || getAuthorizedHalaqahs_(profile);
  if (!authorizedHalls.size) return [];
  const md = masterData && masterData.isOk ? masterData : getMasterData();
  if (!md.isOk) return [];
  const allowedIds = new Set((md.santri || [])
    .filter(s => authorizedHalls.has(authNorm_(s.halaqah)))
    .map(s => String(s.id)));
  const allowedHallIds = new Set((md.halaqah || [])
    .map(h => String(h.id || '').trim()).filter(Boolean));

  // Prefer the Halaqah snapshot on each historical transaction. A student
  // who has moved must not have the origin-Halaqah activity hidden from a
  // teacher who is still authorized for that origin Halaqah.
  return records.filter(r => {
    const snapshotHallId = String(r.halaqah_id || '').trim();
    const snapshotHallName = authNorm_(r.halaqah);
    if (snapshotHallId && allowedHallIds.has(snapshotHallId)) return true;
    if (snapshotHallName && authorizedHalls.has(snapshotHallName)) return true;

    // Old rows without a Hall snapshot fall back to the student's current
    // authorized assignment. Rows with an explicit but unauthorized Hall
    // snapshot are never opened merely through the current student assignment.
    return !snapshotHallId && !snapshotHallName &&
      !!r.santri_id && allowedIds.has(String(r.santri_id));
  });
}

function getMasterDataForProfile_(profile, allowedHalls) {
  const result = getMasterData();
  if (!result.isOk || isAdminUser_(profile)) return result;
  const authorizedHalls = allowedHalls || getAuthorizedHalaqahs_(profile);
  const teacherSantri = (result.santri || []).filter(s => authorizedHalls.has(authNorm_(s.halaqah)));
  const teacherClasses = new Set(teacherSantri.map(s => authNorm_(s.kelas)));
  return ok({
    santri: teacherSantri,
    halaqah: (result.halaqah || []).filter(h => authorizedHalls.has(authNorm_(h.nama))),
    kelas: (result.kelas || []).filter(k => teacherClasses.has(authNorm_(k.nama)))
  });
}

function getUsersForAdmin_() {
  const info = userSheetInfo_();
  if (!info) return ok({ users: [] });
  const c = info.columns;
  const users = info.values.slice(1).filter(r => String(r[c.username] || '').trim()).map(r => ({
    username: String(r[c.username] || ''),
    role: String(r[c.role] || ''),
    halaqah: String(r[c.reference] || '')
  }));
  return ok({ users: users });
}

function createUserForAdmin_(payload, profile) {
  const username = String(payload.username || '').trim();
  const pin = String(payload.pin || '').trim();
  const role = String(payload.role || '').trim();
  const halaqah = role === 'Guru' ? String(payload.halaqah || '').trim() : 'Semua';
  if (!username || !pin || !['Admin', 'Guru'].includes(role)) return err('Username, PIN, dan Role wajib diisi.');
  if (role === 'Guru' && !halaqah) return err('Pilih Halaqah untuk akun Guru.');
  const info = userSheetInfo_();
  if (!info) return err('Sheet Users tidak ditemukan atau belum berisi akun.');
  if (findUserByUsername_(username)) return err('Username sudah digunakan.');
  const row = Array(info.values[0].length).fill('');
  row[info.columns.username] = username;
  row[info.columns.pin] = pin;
  row[info.columns.role] = role;
  row[info.columns.reference] = halaqah;
  info.sheet.appendRow(row);
  return ok({ username: username });
}

function updateUserForAdmin_(payload, profile) {
  const oldUsername = String(payload.oldUsername || '').trim();
  const username = String(payload.username || '').trim();
  const pin = String(payload.pin || '').trim();
  const role = String(payload.role || '').trim();
  const halaqah = role === 'Guru' ? String(payload.halaqah || '').trim() : 'Semua';
  if (!oldUsername || !username || !['Admin', 'Guru'].includes(role)) return err('Data akun tidak lengkap.');
  if (role === 'Guru' && !halaqah) return err('Pilih Halaqah untuk akun Guru.');
  const entry = findUserByUsername_(oldUsername);
  if (!entry) return err('Akun yang akan diubah tidak ditemukan atau duplikat.');
  const duplicate = findUserByUsername_(username);
  if (duplicate && duplicate.rowIndex !== entry.rowIndex) return err('Username sudah digunakan.');
  const c = entry.info.columns;
  const previousUsername = String(entry.row[c.username] || oldUsername);
  const previousRole = String(entry.row[c.role] || '');
  const previousReference = String(entry.row[c.reference] || '');
  entry.info.sheet.getRange(entry.rowIndex, c.username + 1).setValue(username);
  if (pin) entry.info.sheet.getRange(entry.rowIndex, c.pin + 1).setValue(pin);
  entry.info.sheet.getRange(entry.rowIndex, c.role + 1).setValue(role);
  entry.info.sheet.getRange(entry.rowIndex, c.reference + 1).setValue(halaqah);
  // A PIN, username, role, or assignment change revokes every existing token.
  invalidateRhsSessionsForUsername_(previousUsername);
  if (authNorm_(username) !== authNorm_(previousUsername)) {
    invalidateRhsSessionsForUsername_(username);
  }
  logAuditAction_(profile.username, 'Edit Akun',
    previousUsername + ' (' + previousRole + ' · ' + previousReference + ') → ' +
    username + ' (' + role + ' · ' + halaqah + ')');
  return ok({ username: username });
}

function deleteUserForAdmin_(payload, profile) {
  const username = String(payload.username || '').trim();
  if (!username) return err('Username wajib diisi.');
  if (authNorm_(username) === authNorm_(profile.username)) return err('Akun yang sedang digunakan tidak dapat dihapus.');
  const entry = findUserByUsername_(username);
  if (!entry) return err('Akun tidak ditemukan atau username duplikat.');
  const c = entry.info.columns;
  const isAdmin = String(entry.row[c.role] || '') === 'Admin';
  if (isAdmin) {
    const admins = entry.info.values.slice(1).filter(r => String(r[c.role] || '') === 'Admin');
    if (admins.length <= 1) return err('Akun Admin terakhir tidak dapat dihapus.');
  }
  entry.info.sheet.deleteRow(entry.rowIndex);
  invalidateRhsSessionsForUsername_(username);
  logAuditAction_(profile.username, 'Hapus Akun', username + ' · ' + String(entry.row[c.role] || ''));
  return ok({});
}

function logAuditAction_(username, action, details) {
  try {
    const ss = SpreadsheetApp.getActiveSpreadsheet();
    let sheet = ss.getSheetByName(SH_AUDIT_LOG);
    if (!sheet) {
      sheet = ss.insertSheet(SH_AUDIT_LOG);
      sheet.appendRow(['ID', 'Timestamp', 'User', 'Action', 'Details']);
      sheet.setFrozenRows(1);
    }
    const headers = sheet.getRange(1, 1, 1, Math.max(1, sheet.getLastColumn()))
      .getValues()[0].map(authNorm_);
    const idCol = headers.indexOf('id');
    const timeCol = headers.indexOf('timestamp');
    const userCol = headers.indexOf('user');
    const actionCol = headers.indexOf('action');
    const detailCol = headers.indexOf('details');
    const row = Array(headers.length).fill('');
    if (idCol >= 0) row[idCol] = Utilities.getUuid();
    if (timeCol >= 0) row[timeCol] = new Date();
    if (userCol >= 0) row[userCol] = String(username || 'Unknown');
    if (actionCol >= 0) row[actionCol] = String(action || '');
    if (detailCol >= 0) row[detailCol] = String(details || '').slice(0, 1000);
    if ([idCol, timeCol, userCol, actionCol, detailCol].every(i => i < 0)) return;
    sheet.appendRow(row);
  } catch (e) {
    Logger.log('logAuditAction_: ' + e);
  }
}

function getAuditLogsForAdmin_() {
  const sheet = SpreadsheetApp.getActiveSpreadsheet().getSheetByName(SH_AUDIT_LOG);
  if (!sheet || sheet.getLastRow() < 2) return ok({ logs: [] });
  const values = sheet.getDataRange().getValues();
  const headers = values[0].map(authNorm_);
  const find = (...names) => {
    for (let i = 0; i < names.length; i++) {
      const idx = headers.indexOf(authNorm_(names[i]));
      if (idx >= 0) return idx;
    }
    return -1;
  };
  const iTimestamp = find('Timestamp', 'Tanggal', 'Waktu');
  const iUser = find('User', 'Username', 'Pengguna');
  const iAction = find('Action', 'Aksi');
  const iDetails = find('Details', 'Detail', 'Keterangan');
  const logs = values.slice(1).map(r => ({
    timestamp: iTimestamp >= 0 ? r[iTimestamp] : '',
    user: iUser >= 0 ? String(r[iUser] || '') : '',
    action: iAction >= 0 ? String(r[iAction] || '') : '',
    details: iDetails >= 0 ? String(r[iDetails] || '') : ''
  })).filter(r => r.timestamp || r.user || r.action || r.details).reverse().slice(0, 500);
  return ok({ logs: logs });
}

// ============================================================
// MASTER KELAS CRUD
// ============================================================
function createKelas(data) {
  const name = String(data && data.nama || '').trim();
  if (!name) return err('Nama kelas wajib diisi.');
  ensureAllSheets();
  const sheet = SpreadsheetApp.getActiveSpreadsheet().getSheetByName(SH_MASTER_KELAS);
  const rows = sheet.getDataRange().getValues();
  if (rows.slice(1).some(r => normalizeIdentityMigrationValue_(r[1]) === normalizeIdentityMigrationValue_(name))) {
    return err('Kelas sudah terdaftar.');
  }
  const id = Utilities.getUuid();
  sheet.appendRow([id, name]);
  return ok({ id: id, nama: name });
}

function updateKelas(data) {
  const oldName = String(data && data.oldNama || '').trim();
  const newName = String(data && data.nama || '').trim();
  if (!oldName || !newName) return err('Nama kelas lama dan baru wajib diisi.');
  const ss = SpreadsheetApp.getActiveSpreadsheet();
  const sheet = ss.getSheetByName(SH_MASTER_KELAS);
  if (!sheet || sheet.getLastRow() < 2) return err('Data kelas belum tersedia.');
  const rows = sheet.getDataRange().getValues();
  const matches = [];
  for (let i = 1; i < rows.length; i++) {
    if (normalizeIdentityMigrationValue_(rows[i][1]) === normalizeIdentityMigrationValue_(oldName)) matches.push(i + 1);
  }
  if (matches.length !== 1) return err('Kelas tidak ditemukan atau memiliki duplikasi.');
  const duplicate = rows.slice(1).some((r, i) =>
    i + 2 !== matches[0] &&
    normalizeIdentityMigrationValue_(r[1]) === normalizeIdentityMigrationValue_(newName)
  );
  if (duplicate) return err('Nama kelas baru sudah digunakan.');

  sheet.getRange(matches[0], 2).setValue(newName);
  const studentSheet = ss.getSheetByName(SH_MASTER_SANTRI);
  if (studentSheet && studentSheet.getLastRow() > 1) {
    const students = studentSheet.getDataRange().getValues();
    for (let i = 1; i < students.length; i++) {
      if (normalizeIdentityMigrationValue_(students[i][2]) === normalizeIdentityMigrationValue_(oldName)) {
        studentSheet.getRange(i + 1, 3).setValue(newName);
      }
    }
  }
  return ok({ nama: newName });
}

function deleteKelas(data) {
  const name = String(data && data.nama || '').trim();
  if (!name) return err('Nama kelas wajib diisi.');
  const ss = SpreadsheetApp.getActiveSpreadsheet();
  const studentSheet = ss.getSheetByName(SH_MASTER_SANTRI);
  if (studentSheet && studentSheet.getLastRow() > 1) {
    const inUse = studentSheet.getDataRange().getValues().slice(1).filter(r =>
      normalizeIdentityMigrationValue_(r[2]) === normalizeIdentityMigrationValue_(name)
    );
    if (inUse.length) return err('Kelas masih digunakan oleh ' + inUse.length + ' data santri. Ubah kelas santri terlebih dahulu.');
  }
  const sheet = ss.getSheetByName(SH_MASTER_KELAS);
  if (!sheet || sheet.getLastRow() < 2) return err('Data kelas belum tersedia.');
  const rows = sheet.getDataRange().getValues();
  const matches = [];
  for (let i = 1; i < rows.length; i++) {
    if (normalizeIdentityMigrationValue_(rows[i][1]) === normalizeIdentityMigrationValue_(name)) matches.push(i + 1);
  }
  if (matches.length !== 1) return err('Kelas tidak ditemukan atau memiliki duplikasi.');
  sheet.deleteRow(matches[0]);
  return ok({});
}

// ============================================================
// API ROUTER
// ============================================================

// ============================================================
// KLASIFIKASI OTOMATIS UJIAN LAMA BERDASARKAN TANGGAL TERDEKAT
// - UTS: rentang acuan 15 Sep s.d. 7 Okt
// - UAS: rentang acuan 25 Nov s.d. 15 Des (termasuk 9 Des)
// - Kandidat hanya semester ganjil (1 Agu s.d. 31 Des), maksimum
//   45 hari dari rentang acuan terdekat.
// - Program memakai snapshot transaksi bila valid; jika kosong,
//   memakai program Master_Halaqah yang terhubung secara unik.
// - Backup penuh Database dibuat sebelum satu pun klasifikasi diubah.
// ============================================================

function parseLegacyExamDateParts_(value) {
  if (value instanceof Date && !isNaN(value.getTime())) {
    return { year: value.getFullYear(), month: value.getMonth() + 1, day: value.getDate() };
  }
  const text = String(value == null ? '' : value).trim();
  if (!text) return null;

  let match = text.match(/^(\d{4})-(\d{1,2})-(\d{1,2})/);
  if (match) return { year: Number(match[1]), month: Number(match[2]), day: Number(match[3]) };

  // Format tanggal Indonesia: DD/MM/YYYY, DD-MM-YYYY, atau DD.MM.YYYY.
  match = text.match(/^(\d{1,2})[\/.-](\d{1,2})[\/.-](\d{4})/);
  if (match) return { year: Number(match[3]), month: Number(match[2]), day: Number(match[1]) };

  const parsed = new Date(text);
  if (!isNaN(parsed.getTime())) {
    return { year: parsed.getFullYear(), month: parsed.getMonth() + 1, day: parsed.getDate() };
  }
  return null;
}

function classifyLegacyExamPeriodByNearestDate_(parts) {
  if (!parts || parts.year < 2000 || parts.month < 1 || parts.month > 12 ||
      parts.day < 1 || parts.day > 31) return { period: '', reason: 'Tanggal tidak valid atau kosong.' };

  // Pembatas semester ganjil mencegah tanggal semester genap ikut dipaksa.
  if (parts.month < 8 || parts.month > 12) {
    return { period: '', reason: 'Tanggal berada di luar rentang semester ganjil (Agustus–Desember).' };
  }

  const dayNumber = Math.floor(Date.UTC(parts.year, parts.month - 1, parts.day) / 86400000);
  const dayInMonth = new Date(Date.UTC(parts.year, parts.month - 1, parts.day));
  if (dayInMonth.getUTCFullYear() !== parts.year ||
      dayInMonth.getUTCMonth() + 1 !== parts.month ||
      dayInMonth.getUTCDate() !== parts.day) {
    return { period: '', reason: 'Tanggal kalender tidak valid.' };
  }

  const utsStart = Math.floor(Date.UTC(parts.year, 8, 15) / 86400000);
  const utsEnd = Math.floor(Date.UTC(parts.year, 9, 7) / 86400000);
  const uasStart = Math.floor(Date.UTC(parts.year, 10, 25) / 86400000);
  const uasEnd = Math.floor(Date.UTC(parts.year, 11, 15) / 86400000);

  const distanceToRange = function(start, end) {
    if (dayNumber < start) return start - dayNumber;
    if (dayNumber > end) return dayNumber - end;
    return 0;
  };
  const utsDistance = distanceToRange(utsStart, utsEnd);
  const uasDistance = distanceToRange(uasStart, uasEnd);
  const nearestDistance = Math.min(utsDistance, uasDistance);
  if (nearestDistance > 45) {
    return { period: '', reason: 'Tanggal terlalu jauh dari periode acuan UTS maupun UAS.' };
  }
  if (utsDistance === uasDistance) {
    return { period: '', reason: 'Jarak ke periode UTS dan UAS sama; perlu pemeriksaan.' };
  }
  return {
    period: utsDistance < uasDistance ? 'UTS' : 'UAS',
    academicYear: parts.year + '/' + (parts.year + 1),
    semester: 'Ganjil',
    distanceDays: nearestDistance
  };
}

function setLegacyExamColumnUpdates_(sheet, columnIndex, updates) {
  if (columnIndex < 0 || !updates.length) return;
  updates.sort(function(a, b) { return a.row - b.row; });
  let start = 0;
  while (start < updates.length) {
    let end = start;
    while (end + 1 < updates.length && updates[end + 1].row === updates[end].row + 1) end++;
    const values = updates.slice(start, end + 1).map(function(item) { return [item.value]; });
    sheet.getRange(updates[start].row, columnIndex + 1, values.length, 1).setValues(values);
    start = end + 1;
  }
}

function autoClassifyLegacyExamsByDate_(username) {
  const lock = LockService.getScriptLock();
  try {
    lock.waitLock(30000);
    ensureAllSheets();

    const ss = SpreadsheetApp.getActiveSpreadsheet();
    const db = ss.getSheetByName(SHEET_NAME);
    const hallSheet = ss.getSheetByName(SH_MASTER_HALAQAH);
    if (!db || db.getLastRow() < 2) return err('Database belum memiliki catatan ujian.');

    const data = db.getDataRange().getValues();
    const headers = data[0] || [];
    const ix = {
      id: headerIndex_(headers, 'ID'),
      name: headerIndex_(headers, 'Nama Santri'),
      hallName: headerIndex_(headers, 'Halaqah'),
      date: headerIndex_(headers, 'Tanggal'),
      examType: headerIndex_(headers, 'Surah'),
      activityType: headerIndex_(headers, 'Tipe'),
      hallId: headerIndex_(headers, 'Halaqah ID'),
      program: headerIndex_(headers, 'Jenis Program'),
      academicYear: headerIndex_(headers, 'Tahun Ajaran'),
      semester: headerIndex_(headers, 'Semester'),
      period: headerIndex_(headers, 'Periode')
    };
    const required = ['id', 'name', 'hallName', 'date', 'examType', 'activityType', 'hallId', 'program', 'academicYear', 'semester', 'period'];
    const missing = required.filter(function(key) { return ix[key] < 0; });
    if (missing.length) return err('Kolom Database belum lengkap: ' + missing.join(', ') + '. Perbarui backend dan jalankan migrasi akademik terlebih dahulu.');

    const hallRows = hallSheet && hallSheet.getLastRow() > 1 ? hallSheet.getDataRange().getValues() : [];
    const hallHeaders = hallRows[0] || [];
    const hId = headerIndex_(hallHeaders, 'ID');
    const hName = headerIndex_(hallHeaders, 'Nama');
    const hProgram = headerIndex_(hallHeaders, 'Jenis Program');
    const hallsById = new Map();
    const hallsByName = new Map();
    hallRows.slice(1).forEach(function(row) {
      const id = String(hId >= 0 ? row[hId] || '' : '').trim();
      const name = normalizeIdentityMigrationValue_(hName >= 0 ? row[hName] || '' : '');
      const hall = {
        id: id,
        nama: String(hName >= 0 ? row[hName] || '' : ''),
        program: String(hProgram >= 0 ? row[hProgram] || '' : '').trim()
      };
      if (id) hallsById.set(id, hall);
      if (name) {
        if (!hallsByName.has(name)) hallsByName.set(name, []);
        hallsByName.get(name).push(hall);
      }
    });

    const allowedTypes = ['UTS Tahfidz', 'UAS Tahfidz', 'UTS Tahsin/Iqra', 'UAS Tahsin/Iqra'];
    const classified = [];
    const excluded = [];
    let legacyCount = 0;
    let alreadyClassified = 0;

    for (let i = 1; i < data.length; i++) {
      const row = data[i];
      if (String(row[ix.activityType] || '').trim() !== 'ujian_semester') continue;
      const oldType = String(row[ix.examType] || '').trim();
      if (allowedTypes.indexOf(oldType) >= 0) {
        alreadyClassified++;
        continue;
      }
      legacyCount++;

      const parts = parseLegacyExamDateParts_(row[ix.date]);
      const periodResult = classifyLegacyExamPeriodByNearestDate_(parts);
      if (!periodResult.period) {
        excluded.push({ row: i + 1, record: row, oldType: oldType, reason: periodResult.reason });
        continue;
      }

      const existingSemester = String(row[ix.semester] || '').trim();
      const normalizedSemester = normalizeIdentityMigrationValue_(existingSemester);
      if (normalizedSemester && normalizedSemester !== 'ganjil') {
        excluded.push({ row: i + 1, record: row, oldType: oldType, reason: 'Kolom Semester sudah berisi "' + existingSemester + '", bukan Ganjil.' });
        continue;
      }

      const hallId = String(row[ix.hallId] || '').trim();
      const hallName = normalizeIdentityMigrationValue_(row[ix.hallName]);
      let hall = null;
      if (hallId) {
        hall = hallsById.get(hallId) || null;
        if (!hall) {
          excluded.push({ row: i + 1, record: row, oldType: oldType, reason: 'Halaqah ID pada catatan tidak ditemukan di Master_Halaqah.' });
          continue;
        }
      } else {
        const matches = hallsByName.get(hallName) || [];
        if (matches.length !== 1) {
          excluded.push({
            row: i + 1, record: row, oldType: oldType,
            reason: matches.length > 1 ? 'Nama Halaqah cocok dengan lebih dari satu data; tidak ditebak.' : 'Halaqah tidak tercatat atau tidak ditemukan.'
          });
          continue;
        }
        hall = matches[0];
      }

      const canonicalProgram = function(value) {
        const normalized = normalizeIdentityMigrationValue_(value);
        if (normalized === 'tahfidz') return 'Tahfidz';
        if (normalized === 'tahsin' || normalized === 'tahsin/iqra' || normalized === 'iqra') return 'Tahsin';
        return '';
      };
      const snapshotProgram = canonicalProgram(row[ix.program]);
      const hallProgram = canonicalProgram(hall.program);
      const program = snapshotProgram || hallProgram;
      if (!program) {
        excluded.push({ row: i + 1, record: row, oldType: oldType, reason: 'Jenis Program Halaqah belum ditentukan atau tidak dikenali.' });
        continue;
      }

      const newType = periodResult.period + ' ' + (program === 'Tahfidz' ? 'Tahfidz' : 'Tahsin/Iqra');
      classified.push({
        row: i + 1,
        id: String(row[ix.id] || ''),
        name: String(row[ix.name] || ''),
        date: row[ix.date],
        hallName: String(row[ix.hallName] || hall.nama || ''),
        oldType: oldType,
        newType: newType,
        program: program,
        academicYear: String(row[ix.academicYear] || '').trim() || periodResult.academicYear,
        semester: existingSemester || 'Ganjil',
        period: periodResult.period,
        distanceDays: periodResult.distanceDays
      });
    }

    if (!classified.length) {
      let reportSheetName = '';
      if (excluded.length) {
        reportSheetName = 'Laporan_Klasifikasi_Ujian';
        let report = ss.getSheetByName(reportSheetName);
        const reportHeaders = ['Waktu Proses', 'ID Proses', 'ID Catatan', 'Nama Santri', 'Tanggal Ujian', 'Halaqah', 'Kategori Lama', 'Jenis Program', 'Kategori Baru', 'Status', 'Keterangan'];
        if (!report) {
          report = ss.insertSheet(reportSheetName);
          report.getRange(1, 1, 1, reportHeaders.length).setValues([reportHeaders]);
          report.setFrozenRows(1);
        } else {
          ensureHeaders_(report, reportHeaders);
        }
        const currentHeaders = report.getRange(1, 1, 1, report.getLastColumn()).getValues()[0];
        const runId = Utilities.formatDate(new Date(), Session.getScriptTimeZone(), 'yyyyMMdd_HHmmss') + '_' + Utilities.getUuid().slice(0, 8);
        const processedAt = new Date();
        const reportRows = excluded.map(function(item) {
          const row = item.record;
          const values = [processedAt, runId, String(row[ix.id] || ''), String(row[ix.name] || ''),
            row[ix.date], String(row[ix.hallName] || ''), item.oldType, String(row[ix.program] || ''),
            '', 'Perlu pemeriksaan', item.reason];
          const mapped = Array(currentHeaders.length).fill('');
          reportHeaders.forEach(function(header, index) {
            const targetIndex = headerIndex_(currentHeaders, header);
            if (targetIndex >= 0) mapped[targetIndex] = values[index];
          });
          return mapped;
        });
        report.getRange(report.getLastRow() + 1, 1, reportRows.length, currentHeaders.length).setValues(reportRows);
      }
      const reasons = excluded.reduce(function(acc, item) {
        const key = item.reason;
        acc[key] = (acc[key] || 0) + 1;
        return acc;
      }, {});
      return ok({
        classified: 0, excluded: excluded.length, legacyCount: legacyCount,
        alreadyClassified: alreadyClassified, backupSheet: '',
        reportSheet: reportSheetName, reasons: reasons
      });
    }

    const stamp = Utilities.formatDate(new Date(), Session.getScriptTimeZone(), 'yyyyMMdd_HHmmss');
    const baseName = ('Backup_Klasifikasi_Ujian_' + stamp).slice(0, 95);
    let backupName = baseName;
    let suffix = 1;
    while (ss.getSheetByName(backupName)) {
      backupName = (baseName.slice(0, 90) + '_' + suffix++).slice(0, 99);
    }
    const backup = db.copyTo(ss);
    backup.setName(backupName);

    setLegacyExamColumnUpdates_(db, ix.examType, classified.map(function(item) { return { row: item.row, value: item.newType }; }));
    setLegacyExamColumnUpdates_(db, ix.program, classified.map(function(item) { return { row: item.row, value: item.program }; }));
    setLegacyExamColumnUpdates_(db, ix.academicYear, classified.map(function(item) { return { row: item.row, value: item.academicYear }; }));
    setLegacyExamColumnUpdates_(db, ix.semester, classified.map(function(item) { return { row: item.row, value: item.semester }; }));
    setLegacyExamColumnUpdates_(db, ix.period, classified.map(function(item) { return { row: item.row, value: item.period }; }));
    SpreadsheetApp.flush();

    const logName = 'Laporan_Klasifikasi_Ujian';
    let logSheet = ss.getSheetByName(logName);
    const logHeaders = ['Waktu Proses', 'ID Proses', 'ID Catatan', 'Nama Santri', 'Tanggal Ujian', 'Halaqah', 'Kategori Lama', 'Jenis Program', 'Kategori Baru', 'Status', 'Keterangan'];
    if (!logSheet) {
      logSheet = ss.insertSheet(logName);
      logSheet.getRange(1, 1, 1, logHeaders.length).setValues([logHeaders]);
      logSheet.setFrozenRows(1);
    } else {
      ensureHeaders_(logSheet, logHeaders);
    }
    const logValues = [];
    const runId = stamp + '_' + Utilities.getUuid().slice(0, 8);
    const processedAt = new Date();
    classified.forEach(function(item) {
      logValues.push([processedAt, runId, item.id, item.name, item.date, item.hallName, item.oldType,
        item.program, item.newType, 'Otomatis diklasifikasikan',
        'Periode ditentukan dari rentang tanggal terdekat; jarak ' + item.distanceDays + ' hari. Tahun ajaran/semester diisi hanya jika sebelumnya kosong.']);
    });
    excluded.forEach(function(item) {
      const row = item.record;
      logValues.push([processedAt, runId, String(row[ix.id] || ''), String(row[ix.name] || ''),
        row[ix.date], String(row[ix.hallName] || ''), item.oldType, String(row[ix.program] || ''),
        '', 'Perlu pemeriksaan', item.reason]);
    });
    const logCurrentHeaders = logSheet.getRange(1, 1, 1, logSheet.getLastColumn()).getValues()[0];
    const logRows = logValues.map(function(values) {
      const mapped = Array(logCurrentHeaders.length).fill('');
      logHeaders.forEach(function(header, index) {
        const targetIndex = headerIndex_(logCurrentHeaders, header);
        if (targetIndex >= 0) mapped[targetIndex] = values[index];
      });
      return mapped;
    });
    if (logRows.length) {
      logSheet.getRange(logSheet.getLastRow() + 1, 1, logRows.length, logCurrentHeaders.length).setValues(logRows);
    }

    const reasons = excluded.reduce(function(acc, item) {
      const key = item.reason;
      acc[key] = (acc[key] || 0) + 1;
      return acc;
    }, {});
    if (username) {
      logAuditAction_(username, 'Klasifikasi Ujian Otomatis',
        classified.length + ' catatan diklasifikasikan; ' + excluded.length + ' perlu pemeriksaan; backup ' + backupName);
    }

    return ok({
      classified: classified.length,
      excluded: excluded.length,
      legacyCount: legacyCount,
      alreadyClassified: alreadyClassified,
      backupSheet: backupName,
      reportSheet: logName,
      runId: runId,
      reasons: reasons
    });
  } catch (e) {
    Logger.log('autoClassifyLegacyExamsByDate_: ' + e);
    return err('Klasifikasi otomatis gagal: ' + String(e));
  } finally {
    try { lock.releaseLock(); } catch (ignored) {}
  }
}


function routeApi(action, payload, sessionToken) {
  try {
    payload = payload || {};
    if (action === 'ping') return ok({ message: 'pong', ts: new Date().toISOString() });
    if (action === 'login') return loginRhsUser_(payload);
    if (action === 'validateSession') return validateRhsSession_({ sessionToken: sessionToken || payload.sessionToken });
    if (action === 'logout') return logoutRhsUser_({ sessionToken: sessionToken || payload.sessionToken });

    const profile = getRhsSession_({ sessionToken: sessionToken || payload.sessionToken });
    if (!profile) return err('Sesi login berakhir. Silakan masuk kembali.', { code: 'AUTH_REQUIRED' });

    switch (action) {
      case 'getAll': {
        const authorizedHalls = isAdminUser_(profile) ? null : getAuthorizedHalaqahs_(profile);
        const md = getMasterDataForProfile_(profile, authorizedHalls);
        if (!md.isOk) return err(md.message || 'Gagal baca master');
        return ok({
          records: getDataForProfile_(profile, md, authorizedHalls),
          masterSantri: md.santri || [],
          masterHalaqah: md.halaqah || [],
          masterKelas: md.kelas || []
        });
      }

      case 'getData':
        return ok({ records: getDataForProfile_(profile) });
      case 'getMasterData':
        return getMasterDataForProfile_(profile);

      case 'createRecord': {
        const allowed = authorizeStudentPayload_(payload, profile);
        if (!allowed.isOk) return allowed;
        if (allowed.student) payload = Object.assign({}, payload, {
          santri_id: allowed.student.id, nama_santri: allowed.student.nama,
          kelas: allowed.student.kelas, halaqah: allowed.student.halaqah
        });
        const result = wrap(createRecord(payload));
        if (result.isOk) logAuditAction_(profile.username, 'Tambah Data', String(payload.tipe || '') + ' - ' + String(payload.nama_santri || ''));
        return result;
      }
      case 'updateRecord': {
        const sheet = getDbSheet();
        const rows = sheet.getDataRange().getValues();
        const idColumn = getSantriIdColumn_(sheet);
        const existing = rows.slice(1).find(r => String(r[0]) === String(payload.__backendId));
        if (!existing || !authorizeExistingRecord_(existing, idColumn, profile)) {
          return err('Catatan tidak ditemukan atau tidak dapat diakses.', { code: 'FORBIDDEN' });
        }
        const isChangingExamCategory = String(existing[11] || '') === 'ujian_semester' &&
          String(payload.surah || '') !== String(existing[6] || '');
        if (isChangingExamCategory && !isAdminUser_(profile)) {
          return err('Hanya Admin yang dapat mengklasifikasikan ulang kategori ujian lama.', { code: 'FORBIDDEN' });
        }
        if (isChangingExamCategory) {
          const allowedTypes = ['UTS Tahfidz', 'UAS Tahfidz', 'UTS Tahsin/Iqra', 'UAS Tahsin/Iqra'];
          const newType = String(payload.surah || '').trim();
          const program = newType.includes('Tahsin/Iqra') ? 'Tahsin' :
            newType.includes('Tahfidz') ? 'Tahfidz' : '';
          if (!allowedTypes.includes(newType) || String(payload.jenis_program || '') !== program ||
              String(payload.periode || '') !== (newType.startsWith('UTS') ? 'UTS' : 'UAS')) {
            return err('Kategori, program, dan periode ujian tidak konsisten.');
          }
        }
        if (!isAdminUser_(profile)) {
          const allowed = authorizeStudentPayload_(payload, profile);
          if (!allowed.isOk) return allowed;
          payload = Object.assign({}, payload, {
            santri_id: allowed.student.id, nama_santri: allowed.student.nama,
            kelas: allowed.student.kelas, halaqah: allowed.student.halaqah
          });
        }
        const result = wrap(updateRecord(payload));
        if (result.isOk) logAuditAction_(profile.username, 'Edit Data', String(payload.tipe || '') + ' - ' + String(payload.nama_santri || ''));
        return result;
      }
      case 'deleteRecord': {
        const sheet = getDbSheet();
        const rows = sheet.getDataRange().getValues();
        const idColumn = getSantriIdColumn_(sheet);
        const existing = rows.slice(1).find(r => String(r[0]) === String(payload.__backendId));
        if (!existing || !authorizeExistingRecord_(existing, idColumn, profile)) {
          return err('Catatan tidak ditemukan atau tidak dapat diakses.', { code: 'FORBIDDEN' });
        }
        const result = wrap(deleteRecord(payload));
        if (result.isOk) logAuditAction_(profile.username, 'Hapus Data', String(existing[1] || '') + ' - ' + String(existing[11] || ''));
        return result;
      }
      case 'processBulkAttendance': {
        const prepared = authorizeAttendanceBatch_(Array.isArray(payload) ? payload : [], profile);
        if (!prepared.isOk) return prepared;
        const result = wrap(processBulkAttendance(prepared.attendances, prepared.masterIndex));
        if (result.isOk && prepared.attendances.length) {
          logAuditAction_(profile.username, 'Presensi Massal',
            result.message || ('Jumlah: ' + prepared.attendances.length));
        }
        return result;
      }

      case 'createSantri':
      case 'bulkCreateSantri':
      case 'updateSantri':
      case 'deleteSantri':
      case 'createHalaqah':
      case 'updateHalaqah':
      case 'deleteHalaqah':
      case 'createKelas':
      case 'updateKelas':
      case 'deleteKelas':
      case 'mutateSantriBulk': {
        const denied = ensureAdminUser_(profile);
        if (denied) return denied;
        let result;
        if (action === 'createSantri') result = wrap(createSantri(payload));
        else if (action === 'bulkCreateSantri') result = wrap(bulkCreateSantri(payload));
        else if (action === 'updateSantri') result = wrap(updateSantri(payload));
        else if (action === 'deleteSantri') result = wrap(deleteSantri(payload));
        else if (action === 'createHalaqah') result = wrap(createHalaqah(payload));
        else if (action === 'updateHalaqah') result = wrap(updateHalaqah(payload));
        else if (action === 'deleteHalaqah') result = wrap(deleteHalaqah(payload));
        else if (action === 'createKelas') result = wrap(createKelas(payload));
        else if (action === 'updateKelas') result = wrap(updateKelas(payload));
        else if (action === 'deleteKelas') result = wrap(deleteKelas(payload));
        else result = mutateSantriBulk(payload);
        if (result && result.isOk) {
          let details = '';
          if (action === 'createSantri' || action === 'updateSantri') {
            details = String(payload.nama || '') + ' · kelas ' + String(payload.kelas || '') +
              ' · ' + String(payload.halaqah || '');
          } else if (action === 'deleteSantri') {
            details = 'Santri ID ' + String(payload.id || '');
          } else if (action === 'bulkCreateSantri') {
            details = 'Jumlah impor: ' + (Array.isArray(payload) ? payload.length : 0);
          } else if (action === 'mutateSantriBulk') {
            details = 'Jumlah mutasi: ' + ((payload && payload.items) || []).length;
          } else if (action === 'createHalaqah' || action === 'updateHalaqah') {
            details = String(payload.nama || payload.oldNama || '') +
              (payload.guru ? ' · pengampu ' + String(payload.guru) : '') +
              ' · program ' + String(payload.jenis_program || 'Belum ditentukan');
          } else {
            details = String(payload.nama || payload.oldNama || '') +
              (payload.guru ? ' · ' + String(payload.guru) : '');
          }
          logAuditAction_(profile.username, action, details);
        }
        return result;
      }

      case 'classifyLegacyExamsAuto': {
        const denied = ensureAdminUser_(profile);
        if (denied) return denied;
        return autoClassifyLegacyExamsByDate_(profile.username);
      }
      case 'getUsers': {
        const denied = ensureAdminUser_(profile);
        return denied || getUsersForAdmin_();
      }
      case 'createUser': {
        const denied = ensureAdminUser_(profile);
        if (denied) return denied;
        const result = createUserForAdmin_(payload, profile);
        if (result.isOk) logAuditAction_(profile.username, 'Tambah Akun',
          String(payload.username || '') + ' · ' + String(payload.role || '') +
          ' · ' + String(payload.halaqah || ''));
        return result;
      }
      case 'updateUser': {
        const denied = ensureAdminUser_(profile);
        return denied || updateUserForAdmin_(payload, profile);
      }
      case 'deleteUser': {
        const denied = ensureAdminUser_(profile);
        return denied || deleteUserForAdmin_(payload, profile);
      }
      case 'getTeacherAccess': {
        const denied = ensureAdminUser_(profile);
        return denied || getTeacherAccessForAdmin_();
      }
      case 'grantTeacherAccess': {
        const denied = ensureAdminUser_(profile);
        return denied || grantTeacherAccessForAdmin_(payload, profile);
      }
      case 'revokeTeacherAccess': {
        const denied = ensureAdminUser_(profile);
        return denied || revokeTeacherAccessForAdmin_(payload, profile);
      }
      case 'getAuditLogs': {
        const denied = ensureAdminUser_(profile);
        return denied || getAuditLogsForAdmin_();
      }
      case 'getRiwayatSetoran': {
        if (!isAdminUser_(profile)) {
          const allowed = authorizeStudentPayload_({
            santri_id: payload.santriId || payload.santri_id,
            nama_santri: payload.santriNama
          }, profile);
          if (!allowed.isOk) return allowed;
        }
        return getRiwayatSetoran(payload);
      }

      default:
        return err('Unknown action: ' + action);
    }
  } catch (e) {
    Logger.log('routeApi error [' + action + ']: ' + e);
    return err(e.toString());
  }
}

function jsonResponse(obj) {
  // ContentService.TextOutput tidak mendukung setHeaders().
  // Biarkan Apps Script mengirim respons JSON standar; request frontend
  // menggunakan URLSearchParams (simple form POST, tanpa preflight OPTIONS).
  return ContentService
    .createTextOutput(JSON.stringify(obj))
    .setMimeType(ContentService.MimeType.JSON);
}

// ============================================================
// ONE-TIME MIGRATION (jalankan sekali dari editor, hapus setelah sukses)
// ============================================================
const SEED_HALAQAH = [
  {id:1,nama:"Halaqah 1",guru:"Ust. Muhammad Ainul Fikri"},
  {id:2,nama:"Halaqah 2",guru:"Ust. Ibrahim Abdurrahman"},
  {id:3,nama:"Halaqah 3",guru:"Ust. Zarkasyi & Ust. Refa"},
  {id:4,nama:"Halaqah 4",guru:"Ust. Fawwaz & Ust. Fahmi"},
  {id:5,nama:"Halaqah 5",guru:"Ust. Rizky"},
  {id:6,nama:"Halaqah 6",guru:"Ust. Isyaka Aditya"},
  {id:7,nama:"Halaqah 7",guru:"Ust. Ilham Firmansyah"},
  {id:8,nama:"Halaqah 8",guru:"Ust. Muhammad Harun"},
  {id:9,nama:"Halaqah 9",guru:"Ustz. Alifia Dewi"},
  {id:10,nama:"Halaqah 10",guru:"Ustz. Nadhifah"},
  {id:11,nama:"Halaqah 11",guru:"Ustz. Khofa Maqoma"},
  {id:12,nama:"Halaqah 12",guru:"Ustz. Nada Nabila"},
  {id:13,nama:"Halaqah 13",guru:"Ustz. Safira Fitatunnida"},
  {id:14,nama:"Halaqah 14",guru:"Ust. Warsa"},
  {id:15,nama:"Halaqah 15",guru:"Ustz. Geby"}
];

const SEED_SANTRI = [
  ["Azka Chairul Akbar",1,"7.1"],["M. Zaki hasanudin",1,"7.1"],["Muhammad Adzfar Rafi",1,"8.1"],["Azka Nur Maulana",1,"8.1"],["Muhammad Nabil Arrasyid",1,"8.1"],["Muhammad Abdul Barri",1,"8.1"],["Azzam Fu'adi",1,"8.1"],["Ahmad Nurridho",1,"8.1"],["Sayid M. Rizky Assegaf",1,"8.1"],["Alpasah Srirama Nanda Maharaz",1,"8.1"],["Muhammad Althaf Zidna Kamal",1,"8.1"],["Husain Al Ashari",1,"8.1"],["Ichsan Gunawan Putra",1,"8.1"],["Akio Zain Kanz",1,"8.1"],["Muhammad Syamil Khourulloh R",1,"9.1"],["Muhammad Salman Alfarisri R",1,"9.1"],["Althaf Zahir Syaubil Haq",1,"7.1"],
  ["Muhamad Virgiawan",2,"8.1"],["Hasan Al Ashari",2,"8.1"],["Muhamad Rekha Hannaby",2,"8.1"],["Mohamad Fajrul Falah",2,"8.1"],["Firmasyah",2,"8.2"],["Muhammad Daffa Alfarizi",2,"8.2"],["Satria Giza",2,"8.2"],["Mohammad Abror Husnan Nadar",2,"9.1"],["Muhammad Fairuz Ridho",2,"9.1"],["afghani Rauf",2,"9.1"],["Gavin Muhammad fairuz",2,"9.2"],["Muhammad Revan sugiatro",2,"9.2"],["Mahesa",2,"9.2"],["Miftahul rafi",2,"9.2"],
  ["Reyhan Anugrah",3,"9.1"],["Askara Buana Putra",3,"9.1"],["Raka Wahyu Saputra",3,"9.1"],["Azka Wildan Perdana",3,"9.1"],["Vian bintana",3,"9.1"],["Sayid arif rahman",3,"9.1"],["Rofi maulana sidqi",3,"9.1"],["Kaisan Alzam Bazli",3,"9.1"],["Muhamad Akhas PRAYATA",3,"9.1"],["Rizki alifansyah",3,"9.1"],["Muhammad Rizqy Harun",3,"9.1"],["Kenan Satriaji",3,"9.1"],["Muhamad Ridwan",3,"9.1"],["Muhammad Rafa Al-Faiz",3,"9.1"],["Muhamad Zaky Nur Hidayat",3,"9.1"],["Raja Gavin shirazi",3,"9.2"],["Razka irwandi",3,"9.2"],["Rafi udin",3,"9.2"],["Muhammad Raihan Rizki",3,"9.2"],["Muhammad Alfin azis",3,"9.2"],["Muhammad rifati",3,"9.2"],["Muhammad ajizi Mubarok berutu",3,"9.2"],["Raihan Aditya ramadhan",3,"9.2"],["Muhammad Arfan firdaus",3,"9.2"],["Reza Maulana",3,"9.2"],
  ["Ahmad Syatibi Mukhtar",4,"7.1"],["Alby Luthfy",4,"7.1"],["Alfahmi assiddiq",4,"7.1"],["Alfarq Fathan Azzamy",4,"7.1"],["Amar Firdan",4,"7.1"],["Aqilah Zein Burvy Wibisono",4,"7.1"],["Arjuna Ahza Ardhani",4,"7.1"],["Caturangga Syawal Luqman",4,"7.1"],["Egi Erlanga",4,"7.1"],["Fahri",4,"7.1"],["Fauzan Adli Azhim",4,"7.1"],["Fikri Permana",4,"7.1"],["Ghozi Muhammad Zarkasyi",4,"7.1"],["Gibran Aidan syham hairuman",4,"7.1"],["Ikhsan",4,"7.1"],["M. Raditya saputra",4,"7.1"],["M. Rafka",4,"7.1"],["M. Surya pratama",4,"7.1"],["M. Widiadana",4,"7.1"],["Mikael AL fatih",4,"7.1"],["Muhammad Bintang Al Malik",4,"7.1"],["Naufal luqmansyah",4,"7.1"],["Nawar attaya risdullah",4,"7.1"],["Habibi Maulana Yusuf",4,"7.1"],["Radi ardiansyah",4,"7.1"],
  ["Muhammad Dzaky Alfajri",5,"8.1"],["Sayid M. Rizky Assegaf",5,"8.1"],["Arifin Nurrochman",5,"8.1"],["Zahid Uli Nuha",5,"8.1"],["Muhammad Zaedan Zain",5,"8.1"],["Yusup Maulana",5,"8.1"],["M. Brilian Al-Fadli",5,"8.1"],["Arkan Said Maulidan",5,"8.1"],["Akmal Rizki Wardana",5,"8.1"],["Amrizal Kamil",5,"8.1"],["Akhmad Zidni Mubarok",5,"8.1"],["Dafiq Nurali",5,"8.1"],["Darwis Nuruddin",5,"8.1"],["Demy Syah Reza",5,"8.2"],["Faris Raffa Nazkhan",5,"8.2"],["M Taufiq Ilham",5,"8.2"],["M Taofiq",5,"8.2"],["Malik Abdul Azis",5,"8.2"],["Muhammad Aditya Saputra",5,"8.2"],["Muhammad Bimantara",5,"8.2"],["Muhammad Farhan Rizky",5,"8.2"],["Muhammad Nuh Al Malik",5,"8.2"],["Rakha Putra Setiawan",5,"8.2"],["Veri Sanjaya",5,"8.2"],["Riyadh Arrachman",5,"8.1"],["Muhammad Fawwaz El Walad",5,"8.1"],
  ["Dhelisa amalliana",9,"7.2"],["Fakhma nuha",9,"7.2"],["Najwa khaira",9,"7.2"],["Amira Nadia Hasanah",9,"8.3"],["Nuhria khairi Azzahra",9,"7.2"],["Nur Iaila",9,"7.2"],["Prita Zakiya Syakhi",9,"7.2"],["Salwa Irfania Putri Adoria",9,"7.2"],["Annisa Dwi Azzahra",9,"8.3"],["Azzahra Shaqilla Putri Ramadhina",9,"8.3"],["Bilqis Aninda Fatkhu",9,"8.3"],["Denita Kumayirah",9,"8.3"],["Faezea Khairunnisa",9,"8.3"],["Jihan Nur Afifah",9,"8.3"],["Nida Inthifadhah",9,"8.3"],["Octavia Putri Andini",9,"8.3"],["Shintya Rahindramaya Baridz",9,"8.3"],["Siti Nafisa Fauziah",9,"8.3"],["Nazwa halim",9,"9.3"],["Deta",9,"9.3"],
  ["Annis Kusuma Dewi",10,"8.3"],["Asma Izatunisa",10,"8.3"],["Hanifa Rasyida",10,"8.3"],["Naurah Zahra Irviyani",10,"8.3"],["Pillar Andra Mecca",10,"9.3"],["Kitiyyah Nurmadanisa",10,"9.3"],["Tsabita Maulidya",10,"9.3"],["Nadinda Sugiana",10,"9.3"],["Meisha Tri W",10,"9.3"],["Sri Oktaviani",10,"9.3"],["Niyzilla",10,"9.3"],["Nayyara Adrena",10,"9.3"],["Salsabila Aulia",10,"9.3"],["Silvia Nuril Malla",10,"9.3"],["Adinda Olivia",10,"9.3"],["Aisyah Nur Maulida",10,"9.3"],["Almira Azalia Sikumbang",10,"9.3"],["Asyifa Cahaya Pratiwi",10,"9.3"],["Dea Nafaqotus Safira",10,"9.3"],
  ["Aida",11,"7.2"],["Alifa nailatul rahmah",11,"7.2"],["Darra Iiyana",11,"7.2"],["Jihan ayu syifa",11,"7.2"],["Kirana nafisa",11,"7.2"],["Mutmainnah",11,"7.2"],["Natasya suherman",11,"7.2"],["Siti elfira",11,"7.2"],["Nurul Kayla Kurota'ayun",11,"7.2"],["Sarfah Nur Azizah",11,"7.2"],["Adsila Roses Aura Risky",11,"8.3"],["Anisa Al Zatna",11,"6.3"],["Asila Fitriyani",11,"8.3"],["Aulia Najwa Al Farotunisa",11,"8.3"],["Aziza Qurrotul'aini Rahmatin",11,"8.3"],["Delvira Nindytia Attaya",11,"8.3"],["Denisa Wahyu Denovianti",11,"8.3"],["Arisa Kania Salsabila",11,"8.3"],["Eliana Hafizatun Zahra",11,"8.3"],["Ghina Alfatunisa",11,"8.3"],["Intan Septiani Apendi",11,"8.3"],["Linda Putri Alawiyah",11,"8.3"],
  ["Nafisa Yumna Attalah",12,"8.3"],["Rifda Maharani",12,"8.3"],["Risa Safitri",12,"8.3"],["Shalma Amelia Putri",12,"8.3"],["Siti Fadilah",12,"8.3"],["Yuan Saekyla",12,"8.3"],["Zahra Ramadhanie",12,"8.3"],["Amel",12,"8.3"],["Tazlah Afrilia",12,"9.3"],["Silviyana Adelia",12,"9.3"],["Kalila Putri",12,"9.3"],["Salsabila Efda",12,"9.3"],["Salsabila Gyna",12,"9.3"],["Halifa Umarama",12,"9.3"],["Miftahul Bilqis",12,"9.3"],["Silvia Lusinda",12,"9.3"],["Refi Aprilia",12,"9.3"],["Alya Sukma Dewi",12,"9.3"],["Aska Winda Maulana",12,"9.3"],["Azzahra Suryani",12,"9.3"],["Dewi Nurul Wulan",12,"9.3"],["Qunayta",12,"9.3"],["Nihla",12,"9.3"],
  ["Fahmi Fadilah Rahman",6,"10"],["M Jidan Akbar",6,"10"],["Miqdad Al Faruq",6,"10"],["Nabil Fahreza",6,"10"],["Nurkholis Majid",6,"10"],["Wiksa Gyasi Pratama",6,"10"],["Ahmad ainun najib",6,"10"],["Andika rifai putra",6,"10"],["Fatih ahzami",6,"10"],["Muhamad Fazar",6,"10"],["Muhammad Zubair C",6,"10"],["Nhauval Poetra Anshori",6,"10"],["Noval Ibnu Sina",6,"10"],["Rio Naufal",6,"10"],["Shafy Hanan M",6,"10"],["Arifin Ilham",6,"10"],["Daffa Ulhaq",6,"10"],["Hafitz Alfauzan",6,"10"],["Muhammad Amrri Mardani",6,"10"],["Muhammad Reza Saputra",6,"10"],["Rivaldo Alif Lamro",6,"10"],["Taufik Ramadani",6,"10"],["Yusuf Arhab Tsaqib",6,"10"],["Zaki Musyaffa",6,"10"],
  ["Adit Saputra",7,"11"],["Rais Musthafa Humayun",7,"11"],["Muhammad Malika Yusnadi",7,"11"],["Hanif Maulana Irawan",7,"11"],["Ardito Sadewo",7,"11"],["M Rafiko Maulana",7,"11"],["Fauzi Nuryafi Asyandhanu",7,"11"],["Muhammad Rizky Herdiyanto",7,"11"],["Febrika erwansyah",7,"11"],["Al-ghifari aqsa",7,"11"],["Ahmad balya",7,"11"],["Ibrahim alhafizh",7,"11"],["Asep jaelani",7,"11"],["Athalla muzaffar",7,"11"],
  ["Akbar maulana",8,"12"],["Radithya Ibrahim Kiandra",8,"12"],["Muhammad Ripal Adiansyah",8,"12"],["Ahmad Pyrmansyah",8,"12"],["Muhammad Sadik Ernandes",8,"12"],["Arjuna Said Maulana",8,"12"],["Ridho Syuraih Khoerudin",8,"12"],["Radya Yusuf Kiandra",8,"12"],["Adam Dae",8,"12"],["Nuril Anam Fadli",8,"12"],["Sebastian Bima",8,"12"],["Ahmad Fahri",8,"12"],["M Raja Malfiana Pasah",8,"12"],
  ["Afifah Khoirunnisa",13,"10"],["Asyifa Qurotu Aini",13,"10"],["Azza Fitriya Alfi",13,"10"],["Hilwa Abida",13,"10"],["Nurul Azkia",13,"10"],["Zivilia Hasna",13,"10"],["Kamaelani Nur Fikriyah",13,"10"],["Kayla Salwa",13,"10"],["Marsha Nur Widianty",13,"10"],["Nasifa Aulia Putri",13,"10"],["Nur Aisia",13,"10"],["Qoulani Latifa Hakim",13,"10"],["Sahla nur athifa",13,"10"],["Sella Nur Fadilah",13,"10"],["Siti maenubah",13,"10"],["Wafa fadhilah",13,"10"],["Siti Marwah",13,"10"],["Andini",13,"10"],
  ["Nafisa Nurrohma",14,"11.2"],["Medina Azzahra",14,"11.2"],["Maylani Wennariyani",14,"11.2"],["Malca Orlin Alfishara",14,"11.2"],["Kamila Maratul Halwa",14,"11.2"],["Azzahra Adelia",14,"11.2"],["Aulia Qurrita'ayun",14,"11.2"],["Salsa nabila",14,"11.2"],["Zahrotul hayati",14,"11.2"],["Kesa awaliya",14,"11.2"],["Hasna afifah",14,"11.2"],["Syiffa nurrahmah",14,"11.2"],["Priscilla dela",14,"11.2"],["Nadia cahya putri",14,"11.2"],["Putty salisa",14,"11.2"],["Siti wahyuni",14,"11.2"],["Qaila safira",14,"11.2"],
  ["Kurnia Nur Azzahra",15,"12.2"],["Zaira Nadeesta",15,"12.2"],["Ismi Nur Rahmawati",15,"12.2"],["Istiana",15,"12.2"],["Fatimah Zahro",15,"12.2"],["Aini Nur Safira",15,"12.2"],["Mira Andriyani",15,"12.2"],["Syafa nuraida",15,"12.2"],["Savira Meliyana",15,"12.2"],["Nindia Arini",15,"12.2"],["Aisyah Ayu",15,"12.2"],["Nadia Arlita",15,"12.2"],["Mirna Amelia Sari",15,"12.2"],["Ika Silvia",15,"12.2"],["Rani",15,"12.2"],["Dwi novita raudhatul jannah",15,"12.2"],["Rayi sri rahmawati",15,"12.2"],["Rizky amelia",15,"12.2"],["Mutiara suci",15,"12.2"],["Faza amelia fahrurazi",15,"12.2"],["Maryam filia",15,"12.2"],["Dwi novita raudhotul jannah",15,"12.2"]
];

function runMigrationOnce() {
  ensureAllSheets();
  const ss = SpreadsheetApp.getActiveSpreadsheet();
  const sSheet = ss.getSheetByName(SH_MASTER_SANTRI);
  const hSheet = ss.getSheetByName(SH_MASTER_HALAQAH);

  if (sSheet.getLastRow() > 1 || hSheet.getLastRow() > 1) {
    const msg = '⚠️ Master sheet sudah berisi data. Migrasi dibatalkan.';
    Logger.log(msg);
    return msg;
  }

  const dbSheet = getDbSheet();
  const dbData = dbSheet ? dbSheet.getDataRange().getValues().slice(1) : [];
  const records = dbData.map(row => ({
    tipe: String(row[11] || ''),
    nama_santri: String(row[1] || ''),
    kelas: String(row[2] || ''),
    halaqah: String(row[3] || ''),
    juz: String(row[5] || ''),
    surah: String(row[6] || ''),
    status: String(row[9] || ''),
    evaluasi: String(row[10] || ''),
    tanggal: row[4]
  }));

  const halaqahMap = new Map();
  SEED_HALAQAH.forEach(h => {
    halaqahMap.set(h.nama.toLowerCase().trim(), {
      id: Utilities.getUuid(), nama: h.nama, guru: h.guru,
      status: 'Aktif', sumber: 'base'
    });
  });
  records.filter(r => r.tipe === 'profil_guru').forEach(r => {
    const key = String(r.halaqah).toLowerCase().trim();
    if (halaqahMap.has(key)) halaqahMap.get(key).guru = r.nama_santri;
    else halaqahMap.set(key, { id: Utilities.getUuid(), nama: r.halaqah, guru: r.nama_santri, status: 'Aktif', sumber: 'custom' });
  });
  records.filter(r => r.tipe === 'hapus_guru').forEach(r => {
    const key = String(r.evaluasi).toLowerCase().trim();
    if (halaqahMap.has(key)) halaqahMap.get(key).status = 'Nonaktif';
  });

  const santriMap = new Map();
  SEED_SANTRI.forEach(s => {
    const nama = String(s[0]).trim();
    const hData = SEED_HALAQAH.find(h => h.id === s[1]);
    santriMap.set(nama.toLowerCase(), {
      id: Utilities.getUuid(), nama: nama, kelas: String(s[2]).trim(),
      halaqah: hData ? hData.nama : '', foto: '', status: 'Aktif', sumber: 'base', catatan: ''
    });
  });
  records.filter(r => r.tipe === 'profil_santri').forEach(r => {
    if (r.evaluasi && r.evaluasi.startsWith('edit:')) {
      const oldKey = String(r.evaluasi.replace('edit:', '')).trim().toLowerCase();
      if (santriMap.has(oldKey)) {
        const s = santriMap.get(oldKey);
        const newName = r.nama_santri;
        s.nama = newName; s.kelas = r.kelas; s.halaqah = r.halaqah;
        if (r.surah) s.foto = r.surah;
        if (r.status) s.catatan = r.status;
        if (oldKey !== newName.toLowerCase()) { santriMap.delete(oldKey); santriMap.set(newName.toLowerCase(), s); }
      }
    } else if (r.nama_santri && !santriMap.has(r.nama_santri.toLowerCase())) {
      santriMap.set(r.nama_santri.toLowerCase(), {
        id: Utilities.getUuid(), nama: r.nama_santri, kelas: r.kelas, halaqah: r.halaqah,
        foto: r.surah || '', status: 'Aktif', sumber: 'custom', catatan: r.status || ''
      });
    }
  });
  records.filter(r => r.tipe === 'hapus_santri').forEach(r => {
    const key = String(r.evaluasi).trim().toLowerCase();
    if (santriMap.has(key)) santriMap.get(key).status = 'Nonaktif';
  });
  records.filter(r => r.tipe === 'mutasi_tahfidz')
    .sort((a, b) => new Date(a.tanggal) - new Date(b.tanggal))
    .forEach(m => {
      const key = String(m.nama_santri).trim().toLowerCase();
      if (santriMap.has(key) && m.juz) santriMap.get(key).halaqah = m.juz;
    });

  const hRows = [...halaqahMap.values()].map(h => [h.id, h.nama, h.guru, h.status, h.sumber]);
  if (hRows.length > 0) hSheet.getRange(2, 1, hRows.length, H_MASTER_HALAQAH.length).setValues(hRows);

  const sRows = [...santriMap.values()].map(s => [s.id, s.nama, s.kelas, s.halaqah, s.foto, s.status, s.sumber, s.catatan]);
  if (sRows.length > 0) sSheet.getRange(2, 1, sRows.length, H_MASTER_SANTRI.length).setValues(sRows);

  const msg = '✅ Migrasi selesai: ' + sRows.length + ' santri, ' + hRows.length + ' halaqah';
  Logger.log(msg);
  return msg;
}

// ============================================================
// DIAGNOSTIK & UTIL
// ============================================================
function diagnosticMasterSheets() {
  const ss = SpreadsheetApp.getActiveSpreadsheet();
  const report = [];

  ['Master_Santri', 'Master_Halaqah'].forEach(name => {
    const sh = ss.getSheetByName(name);
    if (!sh) {
      report.push('❌ ' + name + ': TIDAK ADA');
      return;
    }
    const lastRow = sh.getLastRow();
    const lastCol = sh.getLastColumn();
    const headers = lastRow >= 1 ? sh.getRange(1, 1, 1, lastCol).getValues()[0] : [];
    report.push('✅ ' + name + ': ' + (lastRow - 1) + ' baris data, ' + lastCol + ' kolom');
    report.push('   Header: [' + headers.join(' | ') + ']');
  });

  const msg = report.join('\n');
  Logger.log(msg);
  return msg;
}

function emergencyResetMasterSheets() {
  const ss = SpreadsheetApp.getActiveSpreadsheet();
  const ui = SpreadsheetApp.getUi();

  const resp = ui.alert(
    '⚠️ HAPUS & BUAT ULANG SHEET MASTER',
    'Ini akan MENGHAPUS TOTAL sheet "Master_Santri" dan "Master_Halaqah".\n\n' +
    '✅ Sheet "Database" TIDAK akan dihapus — semua riwayat aman.\n' +
    '✅ Sheet "Master_Akun" TIDAK akan dihapus.\n\n' +
    'Lanjutkan?',
    ui.ButtonSet.YES_NO
  );

  if (resp !== ui.Button.YES) return 'Dibatalkan';

  if (ss.getSheetByName('Master_Santri')) ss.deleteSheet(ss.getSheetByName('Master_Santri'));
  if (ss.getSheetByName('Master_Halaqah')) ss.deleteSheet(ss.getSheetByName('Master_Halaqah'));

  const msg = '✅ Sheet Master dihapus. Siap jalankan runMigrationOnce.';
  Logger.log(msg);
  return msg;
}

function fixMasterHeaders() {
  const ss = SpreadsheetApp.getActiveSpreadsheet();
  const s = ss.getSheetByName('Master_Santri');
  const h = ss.getSheetByName('Master_Halaqah');

  if (s) {
    s.getRange(1, 1, 1, 8).setValues([['ID','Nama','Kelas','Halaqah','Foto','Status','Sumber','Catatan']]);
    s.setFrozenRows(1);
    s.getRange(1, 1, 1, 8).setFontWeight('bold').setBackground('#e8f3ef');
  }
  if (h) {
    h.getRange(1, 1, 1, 5).setValues([['ID','Nama','Guru','Status','Sumber']]);
    h.setFrozenRows(1);
    h.getRange(1, 1, 1, 5).setFontWeight('bold').setBackground('#e8f3ef');
  }

  Logger.log('✅ Header diperbaiki');
  return '✅ Header Master_Santri & Master_Halaqah diperbaiki';
}

function TEST_ALL() {
  Logger.log('=== TES GET MASTER DATA ===');
  try {
    const md = getMasterData();
    Logger.log('isOk: ' + md.isOk);
    Logger.log('Jumlah santri: ' + (md.santri ? md.santri.length : 'NULL'));
    Logger.log('Jumlah halaqah: ' + (md.halaqah ? md.halaqah.length : 'NULL'));
    if (md.santri && md.santri.length > 0) Logger.log('Contoh santri[0]: ' + JSON.stringify(md.santri[0]));
    if (md.halaqah && md.halaqah.length > 0) Logger.log('Contoh halaqah[0]: ' + JSON.stringify(md.halaqah[0]));
    if (md.message) Logger.log('Message: ' + md.message);
  } catch (e) {
    Logger.log('ERROR getMasterData: ' + e.toString());
  }

  Logger.log(' ');
  Logger.log('=== TES GET DATA (Database) ===');
  try {
    const d = getData();
    Logger.log('Jumlah records: ' + (d ? d.length : 'NULL'));
    if (d && d.length > 0) Logger.log('Contoh record[0]: ' + JSON.stringify(d[0]));
  } catch (e) {
    Logger.log('ERROR getData: ' + e.toString());
  }

  Logger.log(' ');
  Logger.log('=== TES SHEET INFO ===');
  const ss = SpreadsheetApp.getActiveSpreadsheet();
  ['Master_Santri', 'Master_Halaqah', 'Database'].forEach(name => {
    const sh = ss.getSheetByName(name);
    if (sh) {
      Logger.log(name + ': LastRow=' + sh.getLastRow() + ', LastCol=' + sh.getLastColumn());
      if (sh.getLastRow() >= 1) {
        const hdr = sh.getRange(1, 1, 1, sh.getLastColumn()).getValues()[0];
        Logger.log('  Header: [' + hdr.join(' | ') + ']');
      }
    } else {
      Logger.log(name + ': TIDAK ADA');
    }
  });
}

function debugSantriNames() {
  const ss = SpreadsheetApp.getActiveSpreadsheet();
  const sh = ss.getSheetByName('Master_Santri');
  const data = sh.getDataRange().getValues().slice(1).filter(r => r[0]);

  Logger.log('=== MASTER_SANTRI ===');
  Logger.log('Total baris: ' + data.length);

  const nameMap = {};
  data.forEach((r, i) => {
    const key = String(r[1]).trim().toLowerCase();
    if (!nameMap[key]) nameMap[key] = [];
    nameMap[key].push({ row: i + 2, id: r[0], nama: r[1], halaqah: r[3], sumber: r[6], status: r[5] });
  });

  let dupCount = 0;
  Logger.log(' ');
  Logger.log('=== DUPLIKAT (nama sama, case-insensitive) ===');
  Object.keys(nameMap).forEach(key => {
    if (nameMap[key].length > 1) {
      dupCount++;
      Logger.log('⚠️ "' + key + '" (' + nameMap[key].length + 'x):');
      nameMap[key].forEach(x => Logger.log('   Row ' + x.row + ': "' + x.nama + '" | ' + x.halaqah + ' | sumber=' + x.sumber + ' | status=' + x.status));
    }
  });
  if (dupCount === 0) Logger.log('✅ Tidak ada duplikat');

  Logger.log(' ');
  Logger.log('=== CARI NAMA SPESIFIK ===');
  ['nawaf', 'rofi', 'maulana'].forEach(term => {
    Logger.log('--- "' + term + '" ---');
    data.forEach((r, i) => {
      if (String(r[1]).toLowerCase().indexOf(term) !== -1) {
        Logger.log('Row ' + (i + 2) + ': "' + r[1] + '" | ' + r[3] + ' | sumber=' + r[6] + ' | status=' + r[5]);
      }
    });
  });

  Logger.log(' ');
  Logger.log('=== RECORD PROFIL_SANTRI DI DATABASE ===');
  const db = ss.getSheetByName('Database');
  const dbData = db.getDataRange().getValues().slice(1);
  const profilRecs = dbData.filter(r => String(r[11]) === 'profil_santri');
  Logger.log('Total profil_santri records: ' + profilRecs.length);
  profilRecs.slice(0, 20).forEach(r => {
    Logger.log('"' + r[1] + '" | kelas=' + r[2] + ' | halaqah=' + r[3] + ' | evaluasi="' + r[10] + '"');
  });
  if (profilRecs.length > 20) Logger.log('... dan ' + (profilRecs.length - 20) + ' record lainnya');
}

// ============================================================
// PERBAIKAN DATA MIGRASI
// ============================================================
function previewPerbaikan() {
  if (typeof SEED_SANTRI === 'undefined' || !SEED_SANTRI || SEED_SANTRI.length === 0) {
    Logger.log('❌ SEED_SANTRI tidak ditemukan di Code.gs');
    return;
  }

  const ss = SpreadsheetApp.getActiveSpreadsheet();
  const sh = ss.getSheetByName('Master_Santri');
  const db = ss.getSheetByName('Database');

  const dbData = db.getDataRange().getValues().slice(1);

  const baseNameMap = {};
  SEED_SANTRI.forEach((s, idx) => { baseNameMap['base-' + idx] = String(s[0]).trim(); });

  const edits = {};
  const deletes = new Set();
  const unknownKeys = new Set();

  dbData.forEach(row => {
    const tipe = String(row[11] || '');
    const namaSantri = String(row[1] || '');
    const kelas = String(row[2] || '');
    const halaqah = String(row[3] || '');
    const evaluasi = String(row[10] || '');
    const tanggal = row[4];

    if (tipe === 'profil_santri' && evaluasi.indexOf('edit:') === 0) {
      const key = evaluasi.replace('edit:', '').trim();
      if (key.indexOf('base-') === 0) {
        const asli = baseNameMap[key];
        if (asli) {
          const k = asli.toLowerCase();
          if (!edits[k] || new Date(tanggal) > new Date(edits[k].tanggal)) {
            edits[k] = { nama_baru: namaSantri, kelas: kelas, halaqah: halaqah, tanggal: tanggal };
          }
        } else {
          unknownKeys.add(key);
        }
      }
    }

    if (tipe === 'hapus_santri') {
      const key = evaluasi.trim();
      if (key.indexOf('base-') === 0) {
        const asli = baseNameMap[key];
        if (asli) deletes.add(asli.toLowerCase());
        else unknownKeys.add(key);
      } else {
        deletes.add(key.toLowerCase());
      }
    }
  });

  Logger.log('╔══════════════════════════════════════════════════════════╗');
  Logger.log('║            PREVIEW PERBAIKAN DATA MIGRASI                ║');
  Logger.log('╚══════════════════════════════════════════════════════════╝');
  Logger.log('');
  Logger.log('📊 Master_Santri saat ini: ' + sh.getDataRange().getValues().slice(1).filter(r => r[0]).length + ' baris');
  Logger.log('📊 Total profil_santri records: ' + dbData.filter(r => String(r[11]) === 'profil_santri').length);
  Logger.log('📊 Total hapus_santri records: ' + dbData.filter(r => String(r[11]) === 'hapus_santri').length);
  Logger.log('');
  Logger.log('✏️  RENAMES akan diterapkan: ' + Object.keys(edits).length);
  Logger.log('─────────────────────────────────────────────────────────');
  let c = 0;
  Object.keys(edits).forEach(k => {
    if (c++ < 40) Logger.log('  "' + k + '" → "' + edits[k].nama_baru + '" | ' + edits[k].halaqah + ' | Kls ' + edits[k].kelas);
  });
  if (Object.keys(edits).length > 40) Logger.log('  ... dan ' + (Object.keys(edits).length - 40) + ' edit lainnya');
  Logger.log('');

  Logger.log('🗑️  DEACTIVATIONS akan diterapkan: ' + deletes.size);
  Logger.log('─────────────────────────────────────────────────────────');
  deletes.forEach(k => Logger.log('  "' + k + '"'));
  Logger.log('');

  if (unknownKeys.size > 0) {
    Logger.log('⚠️  Unknown base keys (tidak match SEED_SANTRI): ' + unknownKeys.size);
    Logger.log('─────────────────────────────────────────────────────────');
    let uk = 0;
    unknownKeys.forEach(k => { if (uk++ < 20) Logger.log('  "' + k + '"'); });
    if (unknownKeys.size > 20) Logger.log('  ... dan ' + (unknownKeys.size - 20) + ' lainnya');
    Logger.log('');
  }

  const freshSData = sh.getDataRange().getValues();
  const nameGroups = {};
  freshSData.slice(1).forEach((row, i) => {
    if (!row[0]) return;
    const key = String(row[1]).trim().toLowerCase();
    if (!nameGroups[key]) nameGroups[key] = [];
    nameGroups[key].push({ rowNum: i + 2, nama: row[1], sumber: String(row[6] || '') });
  });

  let dupGroups = 0;
  let dupRows = 0;
  Object.keys(nameGroups).forEach(key => {
    if (nameGroups[key].length > 1) {
      dupGroups++;
      dupRows += nameGroups[key].length - 1;
    }
  });

  Logger.log('🔁 DUPLIKAT ditemukan: ' + dupGroups + ' grup, ' + dupRows + ' baris akan dihapus');
  Logger.log('─────────────────────────────────────────────────────────');
  let dc = 0;
  Object.keys(nameGroups).forEach(key => {
    if (nameGroups[key].length > 1 && dc++ < 30) {
      Logger.log('  "' + nameGroups[key][0].nama + '" x' + nameGroups[key].length);
    }
  });
  if (dupGroups > 30) Logger.log('  ... dan ' + (dupGroups - 30) + ' grup lainnya');
  Logger.log('');
  Logger.log('╔══════════════════════════════════════════════════════════╗');
  Logger.log('║  Untuk APPLY: jalankan fungsi applyPerbaikan()           ║');
  Logger.log('║  ⚠️  Backup dulu sebelum apply!                          ║');
  Logger.log('╚══════════════════════════════════════════════════════════╝');
}

function applyPerbaikan() {
  if (typeof SEED_SANTRI === 'undefined' || !SEED_SANTRI || SEED_SANTRI.length === 0) {
    Logger.log('❌ SEED_SANTRI tidak ditemukan. Batal.');
    return;
  }

  Logger.log('🚀 Memulai apply perbaikan...');
  const startTime = new Date();

  const ss = SpreadsheetApp.getActiveSpreadsheet();
  const sh = ss.getSheetByName('Master_Santri');
  const db = ss.getSheetByName('Database');

  const dbData = db.getDataRange().getValues().slice(1);

  const baseNameMap = {};
  SEED_SANTRI.forEach((s, idx) => { baseNameMap['base-' + idx] = String(s[0]).trim(); });

  // 1. RENAMES
  const edits = {};
  dbData.forEach(row => {
    const tipe = String(row[11] || '');
    const evaluasi = String(row[10] || '');
    const tanggal = row[4];
    if (tipe !== 'profil_santri' || evaluasi.indexOf('edit:') !== 0) return;
    const key = evaluasi.replace('edit:', '').trim();
    if (key.indexOf('base-') !== 0) return;
    const asli = baseNameMap[key];
    if (!asli) return;
    const k = asli.toLowerCase();
    if (!edits[k] || new Date(tanggal) > new Date(edits[k].tanggal)) {
      edits[k] = {
        nama_baru: String(row[1] || ''),
        kelas: String(row[2] || ''),
        halaqah: String(row[3] || ''),
        tanggal: tanggal
      };
    }
  });

  let renamedCount = 0;
  let sData = sh.getDataRange().getValues();
  for (let i = 1; i < sData.length; i++) {
    if (!sData[i][0]) continue;
    const nama = String(sData[i][1]).trim();
    const key = nama.toLowerCase();
    if (edits[key]) {
      const e = edits[key];
      sh.getRange(i + 1, 2).setValue(e.nama_baru);
      sh.getRange(i + 1, 3).setValue(e.kelas);
      sh.getRange(i + 1, 4).setValue(e.halaqah);
      Logger.log('✏️  Renamed: "' + nama + '" → "' + e.nama_baru + '"');
      renamedCount++;
    }
  }
  Logger.log('✅ ' + renamedCount + ' santri di-rename');

  // 2. DELETES
  const deletes = new Set();
  dbData.forEach(row => {
    const tipe = String(row[11] || '');
    if (tipe !== 'hapus_santri') return;
    const key = String(row[10] || '').trim();
    if (key.indexOf('base-') === 0) {
      const asli = baseNameMap[key];
      if (asli) deletes.add(asli.toLowerCase());
    } else if (key) {
      deletes.add(key.toLowerCase());
    }
  });

  let deactCount = 0;
  sData = sh.getDataRange().getValues();
  for (let i = 1; i < sData.length; i++) {
    if (!sData[i][0]) continue;
    const nama = String(sData[i][1]).trim();
    if (deletes.has(nama.toLowerCase()) && sData[i][5] !== 'Nonaktif') {
      sh.getRange(i + 1, 6).setValue('Nonaktif');
      Logger.log('🗑️  Deactivated: "' + nama + '"');
      deactCount++;
    }
  }
  Logger.log('✅ ' + deactCount + ' santri dinonaktifkan');

  // 3. CLEANUP DUPLIKAT
  const sData2 = sh.getDataRange().getValues();
  const nameGroups = {};
  sData2.slice(1).forEach((row, i) => {
    if (!row[0]) return;
    const key = String(row[1]).trim().toLowerCase();
    if (!nameGroups[key]) nameGroups[key] = [];
    nameGroups[key].push({
      rowNum: i + 2, nama: row[1], sumber: String(row[6] || ''),
      status: String(row[5] || ''), id: String(row[0])
    });
  });

  const rowsToDelete = [];
  Object.keys(nameGroups).forEach(key => {
    const group = nameGroups[key];
    if (group.length <= 1) return;

    const baseEntries = group.filter(x => x.sumber === 'base');
    const aktifBase = baseEntries.filter(x => x.status === 'Aktif');

    if (aktifBase.length > 0) {
      let kept = false;
      group.forEach(x => {
        if (!kept && x.id === aktifBase[0].id) { kept = true; return; }
        rowsToDelete.push(x);
      });
    } else if (baseEntries.length > 0) {
      let kept = false;
      group.forEach(x => {
        if (!kept && x.id === baseEntries[0].id) { kept = true; return; }
        rowsToDelete.push(x);
      });
    } else {
      group.slice(1).forEach(x => rowsToDelete.push(x));
    }
  });

  rowsToDelete.sort((a, b) => b.rowNum - a.rowNum);
  rowsToDelete.forEach(x => {
    Logger.log('🔁 Delete dup: "' + x.nama + '" (row ' + x.rowNum + ', sumber=' + x.sumber + ')');
    sh.deleteRow(x.rowNum);
  });
  Logger.log('✅ ' + rowsToDelete.length + ' baris duplikat dihapus');

  // 4. REPORT
  const finalCount = sh.getDataRange().getValues().slice(1).filter(r => r[0]).length;
  const aktifCount = sh.getDataRange().getValues().slice(1).filter(r => r[0] && r[5] === 'Aktif').length;
  const dur = ((new Date() - startTime) / 1000).toFixed(2);

  Logger.log('');
  Logger.log('╔══════════════════════════════════════════════════════════╗');
  Logger.log('║                    SELESAI                               ║');
  Logger.log('╚══════════════════════════════════════════════════════════╝');
  Logger.log('  Renames:        ' + renamedCount);
  Logger.log('  Deactivated:    ' + deactCount);
  Logger.log('  Duplikat hapus: ' + rowsToDelete.length);
  Logger.log('  Total baris:    ' + finalCount);
  Logger.log('  Aktif:          ' + aktifCount);
  Logger.log('  Nonaktif:       ' + (finalCount - aktifCount));
  Logger.log('  Waktu:          ' + dur + 's');
  Logger.log('');
  Logger.log('✅ Fix selesai. Refresh aplikasi web untuk lihat hasilnya.');
}
function doOptions(e) {
  // Apps Script Web App tidak menyediakan handler OPTIONS kustom.
  // api.js memakai application/x-www-form-urlencoded melalui URLSearchParams
  // sehingga browser mengirim simple POST tanpa preflight OPTIONS.
  return ContentService.createTextOutput('OPTIONS tidak diperlukan')
    .setMimeType(ContentService.MimeType.TEXT);
}

// ============================================================
// MIGRASI IDENTITAS SANTRI — SANTRI ID PERMANEN
// Sumber: audit Database + Audit Log + Master Santri dan keputusan verifikasi pengguna.
// Fungsi previewSantriIdMigration() hanya membaca.
// Fungsi applySantriIdMigration() membuat backup Database lalu mengisi kolom Santri ID.
// Nama/kelas/halaqah/tanggal/nilai historis TIDAK ditimpa.
// ============================================================

const VERIFIED_SANTRI_ID_ALIASES_ = [
  ["Muhamad Rizal Gunawan","8.1","Halaqah 5","22601152-376b-4cfb-bc50-f260b011d3ef"],
  ["Muhammad Rifa'i","9.2","Halaqah 2","186e7159-2dc5-46a1-b96e-bcfba5d31dbd"],
  ["Muhammad rifati","9.2","Halaqah 3","186e7159-2dc5-46a1-b96e-bcfba5d31dbd"],
  ["Wafa fadhilah","11.2","Halaqah 13","ede94ebd-e35e-4b65-8852-ec231ac9f8c0"],
  ["Ika Silvia","12.2","Halaqah 15","062c1dbe-8a94-41f1-b5f6-6750fc881487"],
  ["Sahla nur athifa","10","Halaqah 13","6629e498-8542-423a-96e3-39e7ab733a70"],
  ["Fatimah Zahro","12.2","Halaqah 15","ea9c4239-1bdc-4848-beab-ab6de2b4415d"],
  ["Muhamad rizal gunawan","8.2","Halaqah 5","22601152-376b-4cfb-bc50-f260b011d3ef"],
  ["Asma Izatunisa","8.3","Halaqah 10","3468d463-4a83-4b22-a3bd-179af0d5472b"],
  ["Assyifa Tri Rahmadani","10","Halaqah 13","98fd9c7f-3523-4f40-93f6-b1380c950141"],
  ["Azzahra Adelia","11.2","Halaqah 14","aa89da78-8360-47b1-a596-df06bb583796"],
  ["M fatir syatibi","10","Halaqah 7","8f4c0941-7f41-4c98-a404-fa63584d0a3a"],
  ["Putty salisa","11.2","Halaqah 14","35ab32e3-3523-4083-85f5-d41e81d3f268"],
  ["Qaila safira","11.2","Halaqah 14","54fb4ac2-d3fa-4217-821f-4b89183edd5f"],
  ["Syiffa nurrahmah","11.2","Halaqah 14","d1208ba9-7237-488d-bb1d-b4afc17b7487"],
  ["Wafa Fadhwa Syuhada Asshiyamah","11.2","Halaqah 13","ede94ebd-e35e-4b65-8852-ec231ac9f8c0"],
  ["Muhamad zaidan zaen","8.1","Halaqah 5","ef3e69f8-af00-41b7-9b00-98b7245eb23a"],
  ["Andini","11.2","Halaqah 13","2855a528-9f68-457b-8fc6-43d23db18650"],
  ["Fatimah Zahro","10","Halaqah 15","ea9c4239-1bdc-4848-beab-ab6de2b4415d"],
  ["Ika Silvia","11.2","Halaqah 15","062c1dbe-8a94-41f1-b5f6-6750fc881487"],
  ["Sahla Nur Athifa","11.2","Halaqah 13","6629e498-8542-423a-96e3-39e7ab733a70"],
  ["Adam Dae","12.1","Halaqah 8","8cc52f72-53a1-44d5-887b-55e642265059"],
  ["afghani Rauf","9.1","Halaqah 2","a61c8d08-f8d2-46f6-91b7-a5764f710dfd"],
  ["Alfarq Fathan Azzamy","7.1","Halaqah 4","3802af24-8075-47db-b036-74223bec77ab"],
  ["Anisa Al Zatna","8.3","Halaqah 11","fa3c23a7-ef91-4cae-9481-4ed80debe304"],
  ["Aulia Qurrita'ayun","11.2","Halaqah 14","54db638e-6a16-469a-9596-1086e2acc35a"],
  ["Firmasyah","8.2","Halaqah 2","d9d22a8f-192b-4979-9b72-4725297a15b1"],
  ["Gavin Muhammad fairuz","9.2","Halaqah 2","1ceadf38-4d0a-4171-80d8-b59f6547b800"],
  ["Kayla Salwa","11.2","Halaqah 13","0e144bff-a6ed-462a-bbd5-7f9c54e66981"],
  ["Miftahul rafi","9.2","Halaqah 2","b9740999-5b5a-40bf-b9bf-76ecd77211e7"],
  ["Priscilla dela","11.2","Halaqah 14","af4f74fa-4d7d-4b86-b09a-00c292e31d93"],
  ["Rani","12.2","Halaqah 15","24362855-f945-49d2-b14c-052119209fed"],
  ["Ardito Sadewo","10","Halaqah 7","aa44be1b-b554-4bf8-992b-f9427d48737e"],
  ["Fatih ahzami","11.1","Halaqah 6","b34beb3a-2b89-45a4-ace9-fdc72405a056"],
  ["Rizki alifansyah","9.1","Halaqah 3","cd1aaf79-f32c-46bb-8cef-3418fc3f0325"],
  ["Wafa Fadhwa Syuhada Ash-Shiyamah","11.2","Halaqah 13","ede94ebd-e35e-4b65-8852-ec231ac9f8c0"],
  ["Ikhsan","7.1","Halaqah 4","978b2718-d253-49b8-ad12-260a1557b4cb"],
  ["Arjuna Said","12","Halaqah 6","a2789557-50ba-46da-8a99-f18b1c1f6ea0"],
  ["Ahmad rafiq nurmasyah","7.1","Halaqah 4","29f3dbbc-8b7f-4b99-98d1-688dc77b1da4"],
  ["Al-ghifari aqsa","11","Halaqah 7","b74b05d4-7b7a-457d-82a0-d91ffa7faecf"],
  ["Ahmad ainun najib","10","Halaqah 6","81b9c4c4-b6a7-452d-aaf5-0e40504cb1d6"],
  ["Ahmad ainun najib","11.1","Halaqah 6","81b9c4c4-b6a7-452d-aaf5-0e40504cb1d6"],
  ["Mahesa","9.2","Halaqah 2","c89fa8fb-0e63-4dbe-8cad-9eb0fe7b904f"],
  ["Ahmad Nur Ridho","8.2","Halaqah 1","5ea0a6e1-130d-488d-910d-ebc738cd1676"],
  ["Aisyah Ayu","12.2","Halaqah 15","f531bc02-f4d7-4d80-b5a6-10cd7181060e"],
  ["Syafa nuraida","12.2","Halaqah 15","c435f207-a107-48ea-a15c-5f7a10e75990"]
];

// Identitas yang secara eksplisit diputuskan pengguna sebagai BERBEDA.
// Riwayatnya dipertahankan tanpa Santri ID; ini bukan kesalahan migrasi.
const VERIFIED_NO_MATCH_SANTRI_ROWS_ = [
  ["M. Surya saputra", "7.1", "Halaqah 4"]
];

function normalizeIdentityMigrationValue_(value) {
  return String(value == null ? '' : value).trim().toLowerCase().replace(/\s+/g, ' ');
}

function identityMigrationKey_(name, kelas, halaqah) {
  return [
    normalizeIdentityMigrationValue_(name),
    normalizeIdentityMigrationValue_(kelas),
    normalizeIdentityMigrationValue_(halaqah)
  ].join('||');
}

function getSantriIdColumn_(sheet) {
  if (!sheet || sheet.getLastColumn() < 1) return 0;
  const headers = sheet.getRange(1, 1, 1, sheet.getLastColumn()).getValues()[0];
  const idx = headers.map(normalizeIdentityMigrationValue_).indexOf('santri id');
  return idx >= 0 ? idx + 1 : 0;
}

function validateMasterSantriId_(id) {
  const key = String(id || '').trim();
  if (!key) return '';
  const master = SpreadsheetApp.getActiveSpreadsheet().getSheetByName(SH_MASTER_SANTRI);
  if (!master || master.getLastRow() < 2) return '';
  const matches = master.getDataRange().getValues().slice(1)
    .filter(r => String(r[0] || '').trim() === key);
  return matches.length === 1 ? key : '';
}

function resolveMasterSantriIdByName_(nama) {
  const key = normalizeIdentityMigrationValue_(nama);
  if (!key) return '';
  const master = SpreadsheetApp.getActiveSpreadsheet().getSheetByName(SH_MASTER_SANTRI);
  if (!master || master.getLastRow() < 2) return '';
  const rows = master.getDataRange().getValues().slice(1).filter(r => r[0]);
  const matches = rows.filter(r => normalizeIdentityMigrationValue_(r[1]) === key);
  const active = matches.filter(r => normalizeIdentityMigrationValue_(r[5]) === 'aktif');
  if (active.length === 1) return String(active[0][0]);
  if (active.length > 1) return '';
  return matches.length === 1 ? String(matches[0][0]) : '';
}

function buildSantriIdMigrationPlan_() {
  const ss = SpreadsheetApp.getActiveSpreadsheet();
  const db = ss.getSheetByName(SHEET_NAME);
  const master = ss.getSheetByName(SH_MASTER_SANTRI);
  if (!db) return { isOk: false, message: 'Sheet Database tidak ditemukan.' };
  if (!master) return { isOk: false, message: 'Sheet Master_Santri tidak ditemukan.' };

  const data = db.getDataRange().getValues();
  const masterData = master.getDataRange().getValues().slice(1).filter(r => r[0]);
  if (!data.length || data.length < 2) return { isOk: false, message: 'Database kosong.' };

  const idIdx = data[0].map(normalizeIdentityMigrationValue_).indexOf('santri id');
  const idColumn = idIdx >= 0 ? idIdx + 1 : data[0].length + 1;
  const masterIds = new Set(masterData.map(r => String(r[0])));
  const byName = new Map();
  masterData.forEach(r => {
    const key = normalizeIdentityMigrationValue_(r[1]);
    if (!key) return;
    if (!byName.has(key)) byName.set(key, []);
    byName.get(key).push(r);
  });

  const aliases = new Map();
  const aliasesByNameHalaqah = new Map();
  let invalidAliasTargets = 0;
  VERIFIED_SANTRI_ID_ALIASES_.forEach(a => {
    if (!masterIds.has(String(a[3]))) { invalidAliasTargets++; return; }
    const id = String(a[3]);
    aliases.set(identityMigrationKey_(a[0], a[1], a[2]), id);

    // Fallback terkontrol untuk riwayat yang kelasnya sudah berubah.
    // Hanya dipakai jika nama lama + halaqah selalu menunjuk satu ID yang sama.
    const fallbackKey = [
      normalizeIdentityMigrationValue_(a[0]),
      normalizeIdentityMigrationValue_(a[2])
    ].join('||');
    const existing = aliasesByNameHalaqah.get(fallbackKey);
    if (!existing) aliasesByNameHalaqah.set(fallbackKey, { id: id, ambiguous: false });
    else if (existing.id !== id) aliasesByNameHalaqah.set(fallbackKey, { id: '', ambiguous: true });
  });

  const latestMasterTargets = [];
  const targetIds = new Set(VERIFIED_SANTRI_ID_ALIASES_.map(a => String(a[3])));
  masterData.forEach(r => {
    const id = String(r[0] || '');
    if (targetIds.has(id)) {
      latestMasterTargets.push({
        id: id, nama: String(r[1] || ''), kelas: String(r[2] || ''),
        halaqah: String(r[3] || ''), status: String(r[5] || '')
      });
    }
  });

  const outputIds = [];
  const stats = { aliasMapped: 0, aliasMappedByNameHalaqah: 0,
    exactNameMapped: 0, existingIdPreserved: 0,
    unresolved: 0, deletionLogsSkipped: 0, nonStudentRowsSkipped: 0,
    explicitlyUnlinkedByDecision: 0,
    invalidExistingIds: 0, invalidAliasTargets: invalidAliasTargets };
  const unresolvedExamples = [];
  const unresolvedGroupsMap = new Map();

  for (let i = 1; i < data.length; i++) {
    const row = data[i];
    const tipe = normalizeIdentityMigrationValue_(row[11]);
    const existingId = idIdx >= 0 ? String(row[idIdx] || '').trim() : '';
    if (tipe === 'hapus_santri') {
      outputIds.push([existingId]);
      stats.deletionLogsSkipped++;
      continue;
    }

    const explicitlyDifferent = VERIFIED_NO_MATCH_SANTRI_ROWS_.some(a =>
      identityMigrationKey_(a[0], a[1], a[2]) === identityMigrationKey_(row[1], row[2], row[3])
    );
    if (explicitlyDifferent) {
      outputIds.push(['']);
      stats.explicitlyUnlinkedByDecision++;
      continue;
    }

    // Baris non-santri tidak boleh dianggap identitas yang belum tertaut.
    // Tetap sisakan ID yang sudah ada (jika ada), tetapi jangan membuat ID santri baru.
    const nonStudentTypes = ['profil_guru', 'hapus_guru', 'kehadiran_guru', 'agenda_tahfidz'];
    if (!tipe || nonStudentTypes.indexOf(tipe) >= 0) {
      outputIds.push([existingId]);
      stats.nonStudentRowsSkipped++;
      continue;
    }

    if (existingId) {
      outputIds.push([existingId]);
      stats.existingIdPreserved++;
      if (!masterIds.has(existingId)) stats.invalidExistingIds++;
      continue;
    }

    const aliasId = aliases.get(identityMigrationKey_(row[1], row[2], row[3]));
    if (aliasId) {
      outputIds.push([aliasId]);
      stats.aliasMapped++;
      continue;
    }

    const fallbackKey = [
      normalizeIdentityMigrationValue_(row[1]),
      normalizeIdentityMigrationValue_(row[3])
    ].join('||');
    const fallbackAlias = aliasesByNameHalaqah.get(fallbackKey);
    if (fallbackAlias && !fallbackAlias.ambiguous && fallbackAlias.id) {
      outputIds.push([fallbackAlias.id]);
      stats.aliasMappedByNameHalaqah++;
      continue;
    }

    const nameKey = normalizeIdentityMigrationValue_(row[1]);
    const matches = byName.get(nameKey) || [];
    const active = matches.filter(r => normalizeIdentityMigrationValue_(r[5]) === 'aktif');
    let matchedId = '';
    if (active.length === 1) matchedId = String(active[0][0]);
    else if (active.length === 0 && matches.length === 1) matchedId = String(matches[0][0]);

    if (matchedId) {
      outputIds.push([matchedId]);
      stats.exactNameMapped++;
    } else {
      outputIds.push(['']);
      stats.unresolved++;
      const unresolvedItem = {
        row: i + 1, nama: String(row[1] || ''),
        kelas: String(row[2] || ''), halaqah: String(row[3] || ''),
        tipe: String(row[11] || '')
      };
      if (unresolvedExamples.length < 100) unresolvedExamples.push(unresolvedItem);

      const groupKey = [
        normalizeIdentityMigrationValue_(unresolvedItem.nama),
        normalizeIdentityMigrationValue_(unresolvedItem.kelas),
        normalizeIdentityMigrationValue_(unresolvedItem.halaqah),
        normalizeIdentityMigrationValue_(unresolvedItem.tipe)
      ].join('||');
      let group = unresolvedGroupsMap.get(groupKey);
      if (!group) {
        group = {
          nama: unresolvedItem.nama, kelas: unresolvedItem.kelas,
          halaqah: unresolvedItem.halaqah, tipe: unresolvedItem.tipe,
          jumlahBaris: 0, contohBaris: unresolvedItem.row
        };
        unresolvedGroupsMap.set(groupKey, group);
      }
      group.jumlahBaris++;
    }
  }

  const unresolvedGroups = Array.from(unresolvedGroupsMap.values())
    .sort((a, b) => b.jumlahBaris - a.jumlahBaris);

  return {
    isOk: true, db: db, idColumn: idColumn, hasIdColumn: idIdx >= 0,
    outputIds: outputIds, stats: stats, unresolvedExamples: unresolvedExamples,
    unresolvedGroups: unresolvedGroups, latestMasterTargets: latestMasterTargets,
    totalRecords: data.length - 1
  };
}

function previewSantriIdMigration() {
  const plan = buildSantriIdMigrationPlan_();
  if (!plan.isOk) {
    Logger.log(plan.message);
    return plan;
  }
  Logger.log('=== PREVIEW MIGRASI SANTRI ID ===');
  Logger.log('Total baris Database: ' + plan.totalRecords);
  Logger.log('Kolom Santri ID: ' + (plan.hasIdColumn ? plan.idColumn : 'akan ditambahkan pada kolom ' + plan.idColumn));
  Logger.log(JSON.stringify(plan.stats));
  Logger.log('Nama dan kelas tujuan terkini dari Master_Santri:');
  plan.latestMasterTargets.forEach(x => Logger.log(
    x.nama + ' | kelas ' + x.kelas + ' | ' + x.halaqah +
    ' | status ' + x.status + ' | ID ' + x.id
  ));
  if (plan.unresolvedGroups.length) {
    Logger.log('Kelompok santri yang belum tertaut:');
    plan.unresolvedGroups.forEach(x => Logger.log(
      x.jumlahBaris + ' baris | ' + x.nama + ' | kelas ' + x.kelas +
      ' | ' + x.halaqah + ' | tipe ' + x.tipe + ' | contoh baris ' + x.contohBaris
    ));
  }
  if (plan.unresolvedExamples.length) {
    Logger.log('Contoh baris belum tertaut (maks. 100):');
    plan.unresolvedExamples.forEach(x => Logger.log(
      'Baris ' + x.row + ' | ' + x.nama + ' | kelas ' + x.kelas +
      ' | ' + x.halaqah + ' | tipe ' + x.tipe
    ));
  }
  return { isOk: true, totalRecords: plan.totalRecords, idColumn: plan.idColumn,
    hasIdColumn: plan.hasIdColumn, stats: plan.stats,
    unresolvedExamples: plan.unresolvedExamples, unresolvedGroups: plan.unresolvedGroups,
    latestMasterTargets: plan.latestMasterTargets };
}

function applySantriIdMigration() {
  const lock = LockService.getScriptLock();
  try {
    lock.waitLock(30000);
    const plan = buildSantriIdMigrationPlan_();
    if (!plan.isOk) return plan;

    const ss = SpreadsheetApp.getActiveSpreadsheet();
    const db = plan.db;
    const timestamp = Utilities.formatDate(new Date(), Session.getScriptTimeZone(), 'yyyyMMdd_HHmmss');
    let backupName = 'Backup_IDSantri_' + timestamp;
    let suffix = 1;
    while (ss.getSheetByName(backupName)) {
      suffix++;
      backupName = 'Backup_IDSantri_' + timestamp + '_' + suffix;
    }

    // Backup dibuat sebelum menambah kolom atau mengisi ID.
    const backup = db.copyTo(ss);
    backup.setName(backupName);

    if (!plan.hasIdColumn) db.getRange(1, plan.idColumn).setValue('Santri ID');
    if (plan.outputIds.length) {
      db.getRange(2, plan.idColumn, plan.outputIds.length, 1).setValues(plan.outputIds);
    }
    SpreadsheetApp.flush();

    Logger.log('=== MIGRASI SANTRI ID SELESAI ===');
    Logger.log('Backup: ' + backupName);
    Logger.log('Total baris: ' + plan.totalRecords);
    Logger.log(JSON.stringify(plan.stats));
    return { isOk: true, backupSheet: backupName, totalRecords: plan.totalRecords,
      idColumn: plan.idColumn, stats: plan.stats };
  } catch (e) {
    Logger.log('applySantriIdMigration: ' + e);
    return { isOk: false, message: String(e) };
  } finally {
    lock.releaseLock();
  }
}
