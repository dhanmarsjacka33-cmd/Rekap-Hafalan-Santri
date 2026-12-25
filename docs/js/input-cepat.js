let filterMode = 'semua';

let isFastMode = true;
let visibleInputCount = 50;
let expandedQuickStudentId = '';
let quickDefaultJuz = '';
let quickRecentExamCache = { records: null, length: -1, date: '', value: null };

function getCachedRecentExamMap(days = 14) {
  const records = window.records || [];
  const today = todayKey();
  if (quickRecentExamCache.records === records &&
      quickRecentExamCache.length === records.length &&
      quickRecentExamCache.date === today &&
      quickRecentExamCache.value) return quickRecentExamCache.value;
  const value = buildRecentExamMap(days);
  quickRecentExamCache = { records, length: records.length, date: today, value };
  return value;
}

function quickStudentKey(student) {
  const id = String(student && student.id || '').trim();
  return id ? 'id:' + id : 'name:' + normalizeStudentKey(student && student.nama);
}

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
  if (!tipeSel || !katSel || !juzSel || !surahSel || !ayatInp || !barisInp || !statusSel) return;
  const isIqra = String(lastSetoran.juz || '').startsWith('Iqra');

  tipeSel.value = isIqra ? 'Iqra' : 'Al-Quran';
  tipeSel.dispatchEvent(new Event('change'));
  if (isIqra) {
    juzSel.value = lastSetoran.juz;
    juzSel.dispatchEvent(new Event('change'));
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
  const recentExamData = getCachedRecentExamMap(14);
  const records = window.records || [];
  const activityIndex = getCachedQuickActivityIndex(records, targetDate);
  const activeNameCounts = getCachedActiveNameCounts();
  const students = [];
  filteredStudents().forEach(student => {
    const state = quickStateForStudent(student, activityIndex, activeNameCounts);
    const attendance = state.attendanceToday ? state.attendanceToday.kehadiran : '';
    const excused = ['Alfa', 'Izin', 'Sakit'].includes(attendance);
    if (filterMode === 'belum' && (state.hasSetoranToday || excused)) return;
    if (filterMode === 'sudah' && !state.hasSetoranToday) return;
    if (filterMode === 'alfa' && attendance !== 'Alfa') return;
    students.push({ student, state });
  });

  if (expandedQuickStudentId &&
      !students.some(item => quickStudentKey(item.student) === expandedQuickStudentId)) {
    expandedQuickStudentId = '';
  }

  container.innerHTML = '';
  const fragment = document.createDocumentFragment();
  const pageStudents = students.slice(0, visibleInputCount);
  if (!pageStudents.length) {
    container.innerHTML = '<p class="text-center text-stone-500 py-10">Tidak ada santri yang cocok dengan filter.</p>';
    return;
  }

  pageStudents.forEach(({ student, state }, index) => {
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
    card.className = 'roster-card bg-white border border-stone-200 rounded-xl p-3 sm:p-4 shadow-sm' +
      (hasSetoran ? ' sudah-setor' : '');
    card.dataset.studentId = String(student.id || '');
    card.dataset.nama = student.nama || '';
    card.dataset.kelas = student.kelas || '';
    card.dataset.halaqah = student.halaqah || '';

    card.innerHTML = `
      <div class="flex items-start justify-between gap-3">
        <div class="min-w-0 flex-1">
          <div class="flex flex-wrap items-center gap-2">
            <h3 class="font-bold text-stone-800 text-sm sm:text-base leading-tight">${esc(student.nama)}</h3>
            <span class="quick-status-badge rounded-full px-2 py-1 text-xs font-semibold ${statusClass}">${esc(statusText)}</span>
          </div>
          <p class="text-sm text-stone-500 mt-1">${esc(student.kelas || '-')} · ${esc(student.halaqah || '-')}</p>
          <p class="text-sm text-stone-600 mt-1"><span class="font-semibold">Posisi terakhir:</span> ${esc(quickPositionLabel(lastSetoran))}</p>
          <span class="inline-flex mt-2 rounded-full px-2 py-1 text-xs font-semibold ${examBadgeClass}">${esc(examBadgeText)}</span>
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
      <div class="quick-form-host"></div>
    `;

    const formHost = card.querySelector('.quick-form-host');
    const studentKey = quickStudentKey(student);
    const isExpanded = expandedQuickStudentId === studentKey;
    if (isExpanded) {
      const formTemplate = document.getElementById('quick-form-template');
      if (formTemplate) formHost.appendChild(formTemplate.content.cloneNode(true));
      else {
        expandedQuickStudentId = '';
        showToast('Formulir input belum termuat. Muat ulang aplikasi.', true);
      }
    }

    const openFormButton = card.querySelector('.btn-open-form');
    openFormButton.setAttribute('aria-expanded', isExpanded ? 'true' : 'false');
    card.querySelector('.btn-open-form').addEventListener('click', () => {
      expandedQuickStudentId = isExpanded ? '' : studentKey;
      renderInputCepat();
    });
    card.querySelector('.btn-salin').addEventListener('click', () => {
      if (!lastSetoran) return;
      expandedQuickStudentId = studentKey;
      renderInputCepat();
      showToast('Posisi hafalan terakhir disalin. Silakan periksa kembali sebelum menyimpan.');
    });

    let formInitStage = 'memeriksa formulir';
    try {
    const form = card.querySelector('.quick-form');
    if (form) {
formInitStage = 'memasang tombol tutup';
const cancelButton = form.querySelector('.btn-cancel-form');
if (!cancelButton) throw new Error('Tombol Tutup tidak ditemukan pada template formulir.');
cancelButton.addEventListener('click', () => {
  expandedQuickStudentId = '';
  renderInputCepat();
});
formInitStage = 'memeriksa kolom formulir';
const juzSel = card.querySelector('.fm-juz');
const surahSel = card.querySelector('.fm-surah');
const tipeSel = card.querySelector('.fm-tipe');
const ayatInp = card.querySelector('.fm-ayat');
if (!juzSel || !surahSel || !tipeSel || !ayatInp) throw new Error('Kolom utama formulir tidak lengkap.');

function updateQuickFormType_() {
  // Ambil elemen di dalam fungsi agar tidak ada closure yang membaca const
  // sebelum initialization pada lifecycle render kartu yang berulang.
  const categoryWrap = form.querySelector('.fm-kat-wrap');
  const ayatWrap = form.querySelector('.fm-ayat-wrap');
  const juzLabel = form.querySelector('.fm-juz-label');
  const surahLabel = form.querySelector('.fm-surah-label');
  const isIqra = tipeSel.value === 'Iqra';
  if (categoryWrap) categoryWrap.classList.toggle('hidden', isIqra);
  if (ayatWrap) ayatWrap.classList.toggle('hidden', isIqra);
  if (juzLabel) juzLabel.textContent = isIqra ? 'Jilid Iqra' : 'Juz';
  if (surahLabel) surahLabel.textContent = isIqra ? 'Halaman' : 'Surah';

  if (isIqra) {
    juzSel.innerHTML =
      '<option value="">Pilih Jilid</option>' +
      [1,2,3,4,5,6].map(n => '<option value="Iqra Jilid ' + n + '">Jilid ' + n + '</option>').join('');
    const maxPages = IQRA_PAGES['Iqra Jilid 1'] || 32;
    surahSel.innerHTML = '<option value="">Pilih Halaman</option>' +
      Array.from({length:maxPages}, (_, i) => '<option value="' + (i + 1) + '">Halaman ' + (i + 1) + '</option>').join('');
    ayatInp.value = '1';
    ayatInp.disabled = true;
    ayatInp.required = false;
    ayatInp.placeholder = 'Tidak diperlukan untuk Iqra';
  } else {
    populateJuzSelect();
    surahSel.innerHTML = '<option value="">Pilih Surah</option>';
    ayatInp.disabled = false;
    ayatInp.required = true;
    ayatInp.value = '';
    ayatInp.min = '1';
    ayatInp.max = '';
    ayatInp.placeholder = 'Nomor ayat';
  }
}

function populateJuzSelect() {
  juzSel.innerHTML = '<option value="">Pilih Juz</option>';
  for (let j = 30; j >= 1; j--) juzSel.innerHTML += `<option value="${j}">Juz ${j}</option>`;
}
formInitStage = 'menyiapkan pilihan Juz/Jilid';
populateJuzSelect();
updateQuickFormType_();

juzSel.addEventListener('change', () => {
  const juz = juzSel.value;
  if (tipeSel.value === 'Iqra') {
    const maxPages = (typeof IQRA_PAGES !== 'undefined' && IQRA_PAGES[juz]) || 32;
    surahSel.innerHTML = '<option value="">Pilih Halaman</option>' +
      Array.from({length: maxPages}, (_, i) => '<option value="' + (i + 1) + '">Halaman ' + (i + 1) + '</option>').join('');
    return;
  }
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


tipeSel.addEventListener('change', updateQuickFormType_);

formInitStage = 'mengisi posisi hafalan terakhir';
if (lastSetoran) {
  prefillQuickCard(card, lastSetoran);
} else if (quickDefaultJuz) {
  juzSel.value = quickDefaultJuz;
  juzSel.dispatchEvent(new Event('change'));
}

formInitStage = 'menyesuaikan jenis program Halaqah';
// Program Halaqah menjadi acuan modul input cepat.
const studentProgram = typeof window.getHalaqahProgram === 'function'
  ? window.getHalaqahProgram(student)
  : String(student.jenis_program || '');
if (studentProgram === 'Tahsin' || studentProgram === 'Tahfidz') {
  const requiredType = studentProgram === 'Tahsin' ? 'Iqra' : 'Al-Quran';
  if (tipeSel.value !== requiredType) {
    tipeSel.value = requiredType;
    tipeSel.dispatchEvent(new Event('change'));
  }
  // Hindari salah input ke modul lain pada Halaqah yang programnya telah ditetapkan.
  tipeSel.disabled = true;
} else {
  tipeSel.disabled = false;
}

formInitStage = 'mengaktifkan tombol Simpan';
const saveButton = card.querySelector('.btn-simpan');
if (!saveButton) throw new Error('Tombol Simpan tidak ditemukan pada template formulir.');
saveButton.addEventListener('click', async event => {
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
    halaqah_id: student.halaqah_id || '',
    jenis_program: studentProgram || '',
    nama_santri: student.nama,
    kelas: student.kelas,
    halaqah: student.halaqah,
    tanggal: getIsoForDate(targetDate),
    juz: juz,
    surah: surah,
    ayat: tipe === 'Iqra' ? '1' : ayat,
    jumlah_baris: Number(baris),
    status: status,
    evaluasi: `[${tipe === 'Iqra' ? 'Sabaq' : category}] ${note}`,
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
      halaqah_id: result.halaqah_id || payload.halaqah_id,
      jenis_program: result.jenis_program || payload.jenis_program,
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
    expandedQuickStudentId = '';
    renderInputCepat();
    button.textContent = 'Tersimpan ✓';
    showToast('Setoran tersimpan.', false, result.id);

    const nextButton = container.querySelector('.roster-card:not(.sudah-setor) .btn-open-form');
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


    }


    } catch (formError) {
      const errorMessage = String(formError && formError.message || formError || 'Kesalahan tidak diketahui').slice(0, 180);
      console.error('[Input Cepat] Formulir santri gagal pada tahap:', formInitStage, student.nama, formError);
      const openButton = card.querySelector('.btn-open-form');
      if (openButton) {
        const retryButton = openButton.cloneNode(true);
        retryButton.disabled = false;
        retryButton.textContent = 'Tutup & Coba Ulang';
        retryButton.setAttribute('aria-expanded', 'true');
        retryButton.addEventListener('click', () => {
          expandedQuickStudentId = '';
          renderInputCepat();
          window.requestAnimationFrame(() => {
            expandedQuickStudentId = studentKey;
            renderInputCepat();
          });
        });
        openButton.replaceWith(retryButton);
      }
      const quickHost = card.querySelector('.quick-form-host');
      if (quickHost) {
        quickHost.innerHTML = '<p class="rounded-lg border border-rose-200 bg-rose-50 p-3 text-xs text-rose-800">Formulir belum dapat dibuka. Tombol santri lain tetap tersedia.</p>';
        const detail = document.createElement('p');
        detail.className = 'mt-2 text-xs text-rose-700';
        detail.textContent = 'Tahap: ' + formInitStage + '. Detail: ' + errorMessage;
        quickHost.appendChild(detail);
      }
      if (typeof showToast === 'function') showToast('Formulir ' + (student.nama || 'santri') + ' gagal disiapkan. Detail teknis ditampilkan pada kartu santri.', true);
    }

    fragment.appendChild(card);
  });

  container.appendChild(fragment);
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

window.openQuickInputForStudent = function(student) {
  if (!student) return;
  const showForm = () => {
    toggleMode('cepat');
    filterMode = 'semua';
    document.querySelectorAll('.chip').forEach(chip => {
      chip.classList.toggle('active', chip.dataset.filter === 'semua');
    });
    const matches = filteredStudents();
    const index = matches.findIndex(item => quickStudentKey(item) === quickStudentKey(student));
    if (index >= 0) visibleInputCount = Math.max(visibleInputCount, index + 1);
    expandedQuickStudentId = quickStudentKey(student);
    renderInputCepat();
    const card = Array.from(containerForQuickInput_().querySelectorAll('.roster-card'))
      .find(item => item.dataset.studentKey === expandedQuickStudentId);
    if (card) setTimeout(() => {
      card.scrollIntoView({behavior:'smooth', block:'center'});
      card.querySelector('.fm-catatan')?.focus({preventScroll:true});
    }, 60);
  };
  if (document.getElementById('view-input')?.classList.contains('hidden')) {
    document.getElementById('nav-input')?.click();
    setTimeout(showForm, 100);
  } else {
    showForm();
  }
};

function toggleMode(mode) {
  const rosterContainer = document.getElementById('roster-mode-container');
  const fastContainer = document.getElementById('fast-mode-container');
  const btnRoster = document.getElementById('mode-roster-btn');
  const btnCepat = document.getElementById('mode-cepat-btn');

  if (!rosterContainer || !fastContainer) return;

  window.currentInputMode = mode === 'roster' ? 'roster' : 'cepat';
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
  if (typeof syncNav === 'function' &&
      document.getElementById('view-input') &&
      !document.getElementById('view-input').classList.contains('hidden')) {
    syncNav('view-input');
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
  if (searchInput) {
    searchInput.addEventListener('input', event => {
      const sharedSearch = document.getElementById('f-search');
      visibleInputCount = 50;
      expandedQuickStudentId = '';
      if (sharedSearch && sharedSearch.value !== event.target.value) {
        sharedSearch.value = event.target.value;
        sharedSearch.dispatchEvent(new Event('input'));
      } else {
        renderInputCepat();
      }
    });
  }

  document.addEventListener('rhs:filters-reset', () => {
    filterMode = 'semua';
    visibleInputCount = 50;
    expandedQuickStudentId = '';
    document.querySelectorAll('.chip').forEach(chip => {
      chip.classList.toggle('active', chip.dataset.filter === 'semua');
    });
  });

  document.querySelectorAll('.chip').forEach(chip => {
    chip.addEventListener('click', event => {
      const clicked = event.currentTarget;
      document.querySelectorAll('.chip').forEach(item => item.classList.remove('active'));
      clicked.classList.add('active');
      filterMode = clicked.dataset.filter || 'semua';
      visibleInputCount = 50;
      expandedQuickStudentId = '';
      renderInputCepat();
    });
  });

  const massalButton = document.getElementById('btn-isi-massal');
  if (massalButton) massalButton.addEventListener('click', () => {
    const value = prompt('Atur Juz default (1-30). Juz ini akan otomatis dipilih pada formulir santri berikutnya yang belum memiliki posisi hafalan:');
    if (value === null || value.trim() === '') return;
    const juz = Number(value);
    if (!Number.isInteger(juz) || juz < 1 || juz > 30) {
      showToast('Masukkan angka Juz antara 1 sampai 30.', true);
      return;
    }
    quickDefaultJuz = String(juz);
    if (expandedQuickStudentId) renderInputCepat();
    showToast('Juz ' + juz + ' menjadi pilihan otomatis untuk formulir berikutnya.');
  });
});
