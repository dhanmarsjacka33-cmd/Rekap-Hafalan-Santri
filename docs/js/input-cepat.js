let filterMode = 'semua';
let searchQuery = '';
let isFastMode = true;
let visibleInputCount = 50;

function quickRecordKey(record) {
  const id = String(record && record.santri_id || '').trim();
  if (id) return 'id:' + id;
  return 'name:' + normalizeStudentKey(record && record.nama_santri);
}

function buildQuickActivityIndex(records, targetDate) {
  const index = new Map();
  (records || []).forEach(record => {
    if (!record || !['setoran_kehadiran', 'kehadiran'].includes(String(record.tipe || ''))) return;
    const key = quickRecordKey(record);
    if (!key || key === 'name:') return;
    let state = index.get(key);
    if (!state) {
      state = { hasSetoranToday: false, attendanceToday: null, lastSetoran: null };
      index.set(key, state);
    }
    if (dateKey(record.tanggal) === targetDate) {
      if (record.tipe === 'setoran_kehadiran') state.hasSetoranToday = true;
      if (record.tipe === 'kehadiran') state.attendanceToday = record;
    }
    if (record.tipe === 'setoran_kehadiran') {
      if (!state.lastSetoran ||
          new Date(record.tanggal).getTime() > new Date(state.lastSetoran.tanggal).getTime()) {
        state.lastSetoran = record;
      }
    }
  });
  return index;
}

let quickActivityCache = { records: null, length: -1, date: "", index: null };
let quickNameCountCache = { master: null, counts: null };

function getCachedQuickActivityIndex(records, targetDate) {
  if (quickActivityCache.records === records &&
      quickActivityCache.length === records.length &&
      quickActivityCache.date === targetDate &&
      quickActivityCache.index) {
    return quickActivityCache.index;
  }
  const index = buildQuickActivityIndex(records, targetDate);
  quickActivityCache = {
    records: records, length: records.length, date: targetDate, index: index
  };
  return index;
}

function getCachedActiveNameCounts() {
  const master = window.masterSantri || [];
  if (quickNameCountCache.master === master && quickNameCountCache.counts) {
    return quickNameCountCache.counts;
  }
  const counts = new Map();
  studentList().forEach(student => {
    const key = normalizeStudentKey(student.nama);
    counts.set(key, (counts.get(key) || 0) + 1);
  });
  quickNameCountCache = { master: master, counts: counts };
  return counts;
}

function quickStateForStudent(student, index, activeNameCounts) {
  const idKey = student && student.id ? 'id:' + String(student.id).trim() : '';
  const normalizedName = normalizeStudentKey(student && student.nama);
  const nameKey = 'name:' + normalizedName;
  const nameIsUnique = activeNameCounts
    ? activeNameCounts.get(normalizedName) === 1
    : studentList().filter(item => normalizeStudentKey(item.nama) === normalizedName).length === 1;
  const states = [idKey ? index.get(idKey) : null, nameIsUnique ? index.get(nameKey) : null].filter(Boolean);
  const state = { hasSetoranToday: false, attendanceToday: null, lastSetoran: null };
  states.forEach(item => {
    state.hasSetoranToday = state.hasSetoranToday || item.hasSetoranToday;
    if (item.attendanceToday) {
      if (!state.attendanceToday ||
          new Date(item.attendanceToday.tanggal).getTime() >= new Date(state.attendanceToday.tanggal).getTime()) {
        state.attendanceToday = item.attendanceToday;
      }
    }
    if (item.lastSetoran && (!state.lastSetoran ||
        new Date(item.lastSetoran.tanggal).getTime() > new Date(state.lastSetoran.tanggal).getTime())) {
      state.lastSetoran = item.lastSetoran;
    }
  });
  return state;
}

function quickPositionLabel(record) {
  if (!record) return 'Belum ada posisi hafalan';
  if (String(record.juz || '').startsWith('Iqra')) {
    return String(record.juz) + ' · Halaman ' + (record.surah || '-');
  }
  return 'Juz ' + (record.juz || '-') + ' · ' + (record.surah || '-') +
    (record.ayat ? ' : ' + record.ayat : '');
}

function prefillQuickCard(card, lastSetoran) {
  if (!lastSetoran) return;
  const tipeSel = card.querySelector('.fm-tipe');
  const katSel = card.querySelector('.fm-kat');
  const juzSel = card.querySelector('.fm-juz');
  const surahSel = card.querySelector('.fm-surah');
  const ayatInp = card.querySelector('.fm-ayat');
  const barisInp = card.querySelector('.fm-baris');
  const statusSel = card.querySelector('.fm-status');
  const isIqra = String(lastSetoran.juz || '').startsWith('Iqra');

  tipeSel.value = isIqra ? 'Iqra' : 'Al-Quran';
  tipeSel.dispatchEvent(new Event('change'));
  if (isIqra) {
    juzSel.value = lastSetoran.juz;
    surahSel.value = String(lastSetoran.surah || '');
    ayatInp.value = '1';
  } else {
    juzSel.value = String(lastSetoran.juz || '');
    juzSel.dispatchEvent(new Event('change'));
    surahSel.value = String(lastSetoran.surah || '');
    surahSel.dispatchEvent(new Event('change'));
    ayatInp.value = String(lastSetoran.ayat || '');
  }
  katSel.value = typeof parseCat === 'function' ? parseCat(lastSetoran.evaluasi) : 'Sabaq';
  barisInp.value = lastSetoran.jumlah_baris || '';
  statusSel.value = lastSetoran.status || 'Lancar';
}

function renderInputCepat() {
  const container = document.getElementById('list-input-cepat');
  if (!container) return;

  const targetDate = getActiveDate();
  const recentExamData = buildRecentExamMap(14);
  const records = window.records || [];
  const activityIndex = getCachedQuickActivityIndex(records, targetDate);
  const activeNameCounts = getCachedActiveNameCounts();
  const students = filteredStudents().filter(student => {
    const name = String(student.nama || '').toLocaleLowerCase('id');
    if (searchQuery && !name.includes(searchQuery)) return false;
    const state = quickStateForStudent(student, activityIndex, activeNameCounts);
    const attendance = state.attendanceToday ? state.attendanceToday.kehadiran : '';
    const excused = ['Alfa', 'Izin', 'Sakit'].includes(attendance);
    if (filterMode === 'belum') return !state.hasSetoranToday && !excused;
    if (filterMode === 'sudah') return state.hasSetoranToday;
    if (filterMode === 'alfa') return attendance === 'Alfa';
    return true;
  });

  container.innerHTML = '';
  const pageStudents = students.slice(0, visibleInputCount);
  if (!pageStudents.length) {
    container.innerHTML = '<p class="text-center text-stone-500 py-10">Tidak ada santri yang cocok dengan filter.</p>';
    return;
  }

  pageStudents.forEach((student, index) => {
    const state = quickStateForStudent(student, activityIndex, activeNameCounts);
    const hasSetoran = state.hasSetoranToday;
    let lastSetoran = state.lastSetoran;
    const attendance = hasSetoran ? 'Hadir' : (state.attendanceToday ? state.attendanceToday.kehadiran : '');
    const statusText = hasSetoran ? 'Sudah setor' :
      attendance === 'Alfa' ? 'Alfa' :
      attendance === 'Izin' ? 'Izin' :
      attendance === 'Sakit' ? 'Sakit' : 'Belum setor';
    const statusClass = hasSetoran
      ? 'bg-emerald-100 text-emerald-800'
      : attendance === 'Alfa' ? 'bg-rose-100 text-rose-800'
      : attendance === 'Izin' || attendance === 'Sakit' ? 'bg-amber-100 text-amber-800'
      : 'bg-stone-100 text-stone-700';
    const recentExamDate = getRecentExamDate(student, recentExamData);
    const examBadgeText = recentExamDate
      ? 'Sudah ujian · ' + formatRecentExamDate(recentExamDate)
      : 'Belum ujian · 14 hari';
    const examBadgeClass = recentExamDate
      ? 'bg-emerald-50 text-emerald-700'
      : 'bg-stone-100 text-stone-600';

    const card = document.createElement('article');
    card.className = 'roster-card bg-white border border-stone-200 rounded-xl p-3 sm:p-4 shadow-sm';
    card.dataset.studentId = String(student.id || '');
    card.dataset.nama = student.nama || '';
    card.dataset.kelas = student.kelas || '';
    card.dataset.halaqah = student.halaqah || '';

    card.innerHTML = `
      <div class="flex items-start justify-between gap-3">
        <div class="min-w-0 flex-1">
          <div class="flex flex-wrap items-center gap-2">
            <h3 class="font-bold text-stone-800 text-sm sm:text-base leading-tight">${esc(student.nama)}</h3>
            <span class="quick-status-badge rounded-full px-2 py-1 text-[11px] font-semibold ${statusClass}">${esc(statusText)}</span>
          </div>
          <p class="text-xs text-stone-500 mt-1">${esc(student.kelas || '-')} · ${esc(student.halaqah || '-')}</p>
          <p class="text-xs text-stone-600 mt-1"><span class="font-semibold">Posisi terakhir:</span> ${esc(quickPositionLabel(lastSetoran))}</p>
          <span class="inline-flex mt-2 rounded-full px-2 py-1 text-[11px] font-semibold ${examBadgeClass}">${esc(examBadgeText)}</span>
        </div>
        <div class="flex flex-col items-end gap-1 shrink-0">
          ${hasSetoran ? '<span class="text-emerald-700 text-xs font-bold inline-flex items-center gap-1"><i data-lucide="check-circle" style="width:16px;height:16px"></i> Tersimpan</span>' : ''}
        </div>
      </div>
      <div class="mt-3 flex gap-2">
        <button type="button" class="btn-main flex-1 text-sm btn-open-form">
          ${hasSetoran ? 'Tambah Setoran' : 'Input Hafalan'}
        </button>
        <button type="button" class="btn-outline px-3 text-xs btn-salin" title="Salin posisi setoran terakhir" ${!lastSetoran ? 'disabled' : ''}>
          <i data-lucide="clipboard-copy" style="width:15px;height:15px"></i><span class="hidden sm:inline ml-1">Salin</span>
        </button>
      </div>
      <div class="quick-form hidden mt-3 border-t border-stone-100 pt-3 space-y-2">
        <div class="grid grid-cols-2 gap-2">
          <select class="input-base fm-tipe"><option value="Al-Quran">Al-Qur'an</option><option value="Iqra">Iqra</option></select>
          <select class="input-base fm-kat">
            <option value="Sabaq">Sabaq (Baru)</option>
            <option value="Sabqi">Sabqi (Ulang)</option>
            <option value="Manzil">Manzil (Lama)</option>
          </select>
        </div>
        <div class="grid grid-cols-2 gap-2">
          <select class="input-base fm-juz"></select>
          <select class="input-base fm-surah"></select>
        </div>
        <div class="grid grid-cols-2 gap-2">
          <input type="number" class="input-base fm-ayat" placeholder="Ayat" min="1">
          <input type="number" class="input-base fm-baris" placeholder="Jumlah baris" min="1">
        </div>
        <div class="grid grid-cols-1 sm:grid-cols-2 gap-2">
          <select class="input-base fm-status">
            <option value="Lancar">Lancar</option>
            <option value="Perlu Perbaikan">Perlu Perbaikan</option>
            <option value="Diulang">Diulang</option>
          </select>
          <input type="text" class="input-base fm-catatan" placeholder="Catatan (opsional)">
        </div>
        <div class="flex gap-2">
          <button type="button" class="btn-outline px-3 text-sm btn-cancel-form">Tutup</button>
          <button type="button" class="btn-main flex-1 text-sm btn-simpan">Simpan Setoran</button>
        </div>
      </div>
    `;

    const form = card.querySelector('.quick-form');
    const juzSel = card.querySelector('.fm-juz');
    const surahSel = card.querySelector('.fm-surah');
    const tipeSel = card.querySelector('.fm-tipe');
    const ayatInp = card.querySelector('.fm-ayat');

    function populateJuzSelect() {
      juzSel.innerHTML = '<option value="">Pilih Juz</option>';
      for (let j = 30; j >= 1; j--) juzSel.innerHTML += `<option value="${j}">Juz ${j}</option>`;
    }
    populateJuzSelect();

    juzSel.addEventListener('change', () => {
      const juz = juzSel.value;
      if (tipeSel.value === 'Iqra') return;
      surahSel.innerHTML = '<option value="">Pilih Surah</option>';
      if (JUZ_MAPPING[juz]) {
        JUZ_MAPPING[juz].forEach(item => {
          surahSel.innerHTML += `<option value="${item[0]}">${item[0]}</option>`;
        });
      }
      ayatInp.value = '';
      ayatInp.max = '';
    });

    surahSel.addEventListener('change', () => {
      const selectedJuzData = (JUZ_MAPPING[juzSel.value] || []).find(item => item[0] === surahSel.value);
      const minimumAyat = selectedJuzData ? selectedJuzData[1] : 1;
      const maximumAyat = selectedJuzData ? selectedJuzData[2] : '';
      ayatInp.min = String(minimumAyat);
      ayatInp.max = maximumAyat ? String(maximumAyat) : '';
      ayatInp.placeholder = maximumAyat ? `Ayat (${minimumAyat}-${maximumAyat})` : 'Ayat';
    });

    tipeSel.addEventListener('change', () => {
      if (tipeSel.value === 'Iqra') {
        juzSel.innerHTML =
          '<option value="">Pilih Jilid</option>' +
          [1,2,3,4,5,6].map(n => `<option value="Iqra Jilid ${n}">Iqra Jilid ${n}</option>`).join('');
        const maxPages = (typeof IQRA_PAGES !== 'undefined' && IQRA_PAGES[juzSel.value]) || 32;
        surahSel.innerHTML =
          '<option value="">Pilih Halaman</option>' +
          Array.from({length: maxPages}, (_, i) => `<option value="${i + 1}">Hal ${i + 1}</option>`).join('');
        ayatInp.value = '1';
        ayatInp.disabled = true;
        ayatInp.placeholder = 'Ayat otomatis';
      } else {
        populateJuzSelect();
        surahSel.innerHTML = '<option value="">Pilih Surah</option>';
        ayatInp.disabled = false;
        ayatInp.value = '';
        ayatInp.placeholder = 'Ayat';
        ayatInp.max = '';
      }
    });

    card.querySelector('.btn-open-form').addEventListener('click', () => {
      form.classList.toggle('hidden');
      if (!form.classList.contains('hidden')) {
        prefillQuickCard(card, lastSetoran);
        card.querySelector('.fm-catatan').focus();
      }
    });
    card.querySelector('.btn-cancel-form').addEventListener('click', () => form.classList.add('hidden'));

    card.querySelector('.btn-salin').addEventListener('click', () => {
      if (!lastSetoran) return;
      prefillQuickCard(card, lastSetoran);
      form.classList.remove('hidden');
      showToast('Posisi hafalan terakhir disalin. Silakan koreksi ayat/halaman dan kategori.');
    });

    card.querySelector('.btn-simpan').addEventListener('click', async event => {
      const button = event.currentTarget;
      const tipe = tipeSel.value;
      const juz = juzSel.value;
      const surah = surahSel.value;
      const ayat = ayatInp.value;
      const baris = card.querySelector('.fm-baris').value;
      const status = card.querySelector('.fm-status').value;
      const category = card.querySelector('.fm-kat').value;
      const note = card.querySelector('.fm-catatan').value.trim();

      [juzSel, surahSel, ayatInp, card.querySelector('.fm-baris')].forEach(el => el.classList.remove('input-error'));
      if (!juz) { juzSel.classList.add('input-error'); juzSel.focus(); return; }
      if (!surah) { surahSel.classList.add('input-error'); surahSel.focus(); return; }
      if (!baris || Number(baris) < 1) {
        card.querySelector('.fm-baris').classList.add('input-error');
        card.querySelector('.fm-baris').focus();
        return;
      }
      if (tipe === 'Al-Quran') {
        const selectedRange = (JUZ_MAPPING[juz] || []).find(item => item[0] === surah);
        const minAyat = selectedRange ? Number(selectedRange[1]) : 1;
        const maxAyat = selectedRange ? Number(selectedRange[2]) : 0;
        if (!ayat || Number(ayat) < minAyat || (maxAyat > 0 && Number(ayat) > maxAyat)) {
          ayatInp.classList.add('input-error');
          ayatInp.focus();
          showToast(maxAyat > 0
            ? 'Ayat harus berada pada rentang ' + minAyat + '–' + maxAyat + '.'
            : 'Masukkan nomor ayat yang valid.', true);
          return;
        }
      }

      const payload = {
        santri_id: student.id,
        nama_santri: student.nama,
        kelas: student.kelas,
        halaqah: student.halaqah,
        tanggal: getIsoForDate(targetDate),
        juz: juz,
        surah: surah,
        ayat: tipe === 'Iqra' ? '1' : ayat,
        jumlah_baris: Number(baris),
        status: status,
        evaluasi: `[${category}] ${note}`,
        tipe: 'setoran_kehadiran',
        kehadiran: 'Hadir'
      };

      button.disabled = true;
      button.textContent = 'Menyimpan...';
      try {
        const result = await window.dataSdk.create(payload, true);
        if (!result.isOk) throw new Error(result.message || 'Setoran gagal disimpan.');
        const savedRecord = {
          ...payload,
          santri_id: result.santri_id || student.id,
          __backendId: result.id,
          tanggal: getIsoForDate(targetDate)
        };
        window.records.push(savedRecord);
        lastSetoran = savedRecord;
        card.classList.add('sudah-setor');
        const statusBadge = card.querySelector('.quick-status-badge');
        if (statusBadge) {
          statusBadge.textContent = 'Sudah setor';
          statusBadge.className = 'quick-status-badge rounded-full px-2 py-1 text-[11px] font-semibold bg-emerald-100 text-emerald-800';
        }
        card.querySelector('.btn-open-form').textContent = 'Tambah Setoran';
        card.querySelector('.btn-open-form').disabled = false;
        card.querySelector('.btn-salin').disabled = false;
        card.querySelector('.quick-form').classList.add('hidden');
        button.textContent = 'Tersimpan ✓';
        showToast('Setoran tersimpan.', false, result.id);

        const nextButton = container.querySelector('.btn-open-form:not(:disabled)');
        if (nextButton) {
          setTimeout(() => {
            nextButton.scrollIntoView({ behavior: 'smooth', block: 'center' });
            nextButton.focus({ preventScroll: true });
          }, 250);
        }
      } catch (error) {
        showToast(error.message || 'Koneksi gagal saat menyimpan.', true);
        button.disabled = false;
        button.textContent = 'Simpan Setoran';
      }
    });

    container.appendChild(card);
  });

  if (students.length > visibleInputCount) {
    const moreWrap = document.createElement('div');
    moreWrap.className = 'text-center py-3';
    const moreButton = document.createElement('button');
    moreButton.type = 'button';
    moreButton.className = 'btn-outline w-full sm:w-auto px-6 text-sm';
    moreButton.textContent = 'Muat Berikutnya (' + (students.length - visibleInputCount) + ' tersisa)';
    moreButton.addEventListener('click', () => {
      visibleInputCount += 50;
      renderInputCepat();
    });
    moreWrap.appendChild(moreButton);
    container.appendChild(moreWrap);
  }
  if (window.lucide) lucide.createIcons();
}

function toggleMode(mode) {
  const rosterContainer = document.getElementById('roster-mode-container');
  const fastContainer = document.getElementById('fast-mode-container');
  const btnRoster = document.getElementById('mode-roster-btn');
  const btnCepat = document.getElementById('mode-cepat-btn');

  if (!rosterContainer || !fastContainer) return;

  if (mode === 'roster') {
    isFastMode = false;
    rosterContainer.classList.remove('hidden');
    fastContainer.classList.add('hidden');
    btnRoster.className = 'btn-main px-4 py-2 text-sm flex items-center gap-2';
    btnCepat.className = 'btn-outline px-4 py-2 text-sm flex items-center gap-2 border-stone-300 text-stone-600 bg-white';
    renderRoster();
  } else {
    isFastMode = true;
    rosterContainer.classList.add('hidden');
    fastContainer.classList.remove('hidden');
    btnRoster.className = 'btn-outline px-4 py-2 text-sm flex items-center gap-2 border-stone-300 text-stone-600 bg-white';
    btnCepat.className = 'btn-main px-4 py-2 text-sm flex items-center gap-2';
    renderInputCepat();
  }
}

document.addEventListener('DOMContentLoaded', () => {
  const isMobile = window.innerWidth < 768;
  toggleMode(isMobile ? 'cepat' : 'roster');

  if (document.getElementById('mode-roster-btn')) {
    document.getElementById('mode-roster-btn').addEventListener('click', () => toggleMode('roster'));
  }
  if (document.getElementById('mode-cepat-btn')) {
    document.getElementById('mode-cepat-btn').addEventListener('click', () => toggleMode('cepat'));
  }

  const searchInput = document.getElementById('search-input-cepat');
  if (searchInput) searchInput.addEventListener('input', event => {
    searchQuery = event.target.value.toLocaleLowerCase('id').trim();
    visibleInputCount = 50;
    renderInputCepat();
  });

  document.querySelectorAll('.chip').forEach(chip => {
    chip.addEventListener('click', event => {
      const clicked = event.currentTarget;
      document.querySelectorAll('.chip').forEach(item => item.classList.remove('active'));
      clicked.classList.add('active');
      filterMode = clicked.dataset.filter || 'semua';
      visibleInputCount = 50;
      renderInputCepat();
    });
  });

  const massalButton = document.getElementById('btn-isi-massal');
  if (massalButton) massalButton.addEventListener('click', () => {
    const value = prompt('Masukkan angka Juz (1-30) untuk mengisi kolom Juz yang masih kosong:');
    if (value === null || value.trim() === '') return;
    const juz = Number(value);
    if (!Number.isInteger(juz) || juz < 1 || juz > 30) {
      showToast('Masukkan angka Juz antara 1 sampai 30.', true);
      return;
    }
    const emptyFields = Array.from(document.querySelectorAll('#list-input-cepat .fm-juz'))
      .filter(select => !select.value && !select.disabled &&
        Array.from(select.options).some(option => option.value === String(juz)));
    if (!emptyFields.length) {
      showToast('Tidak ada kolom Juz kosong pada daftar yang sedang ditampilkan.');
      return;
    }
    if (!confirm('Isi Juz ' + juz + ' pada ' + emptyFields.length + ' formulir yang masih kosong?')) return;
    emptyFields.forEach(select => {
      select.value = String(juz);
      select.dispatchEvent(new Event('change'));
    });
    showToast('Juz ' + juz + ' diisi pada ' + emptyFields.length + ' formulir.');
  });
});
