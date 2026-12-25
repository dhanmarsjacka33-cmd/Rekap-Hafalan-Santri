// === LAZY LOADER ===
function loadScript(src) { return new Promise((resolve, reject) => { if (document.querySelector(`script[src="${src}"]`)) return resolve(); const s = document.createElement('script'); s.src = src; s.onload = resolve; s.onerror = reject; document.head.appendChild(s); }); }
async function ensureChartLoaded() { if (typeof Chart === 'undefined') await loadScript('https://cdn.jsdelivr.net/npm/chart.js'); }
async function ensureCalendarLoaded() {
  if (typeof FullCalendar === 'undefined') {
    await loadScript('https://cdn.jsdelivr.net/npm/fullcalendar@6.1.10/index.global.min.js');
  }
}

let selectedStudent = null;
let modalState = null;
let attendanceChart = null, setoranChart = null, ujianChart = null, progressionChart = null;
let cropper = null, fullCalendarInstance = null;
let activeLeaderboardTab = "quran", currentLeaderboardData = [];
window.currentUser = null;

const byId = id => document.getElementById(id);
function esc(s) { return String(s ?? "").replace(/[&<>"']/g, c => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c])); }
function showToast(message, isError = false, undoId = null) { 
  const container = byId("toast-container"); if (!container) return; 
  const toast = document.createElement("div"); 
  toast.className = "toast"; 
  if (isError) toast.style.backgroundColor = "#dc2626"; 
  toast.innerHTML = `<i data-lucide="${isError ? 'alert-circle' : 'check-circle'}" style="width:18px;height:18px"></i><span>${esc(message)}</span>`; 
  
  if (undoId) {
    const btn = document.createElement('button');
    btn.className = "ml-auto bg-white text-stone-800 px-2 py-1 rounded text-xs font-bold";
    btn.textContent = 'Undo';
    btn.onclick = async () => {
      btn.disabled = true; btn.textContent = '...';
      await window.dataSdk.delete({__backendId: undoId, user: window.currentUser.username});
      toast.remove();
      showToast("Data dibatalkan");
    };
    toast.appendChild(btn);
  }

  container.appendChild(toast); 
  if (window.lucide) lucide.createIcons(); 
  setTimeout(() => { 
    if(toast.parentNode) {
      toast.style.opacity = '0'; 
      toast.style.transform = 'translateX(100%)'; 
      setTimeout(() => toast.remove(), 300); 
    }
  }, undoId ? 6000 : 3000); 
}

const todayKey = () => new Date().toLocaleDateString("en-CA");
const dateKey = v => v ? new Date(v).toLocaleDateString("en-CA") : "";
let activeInputDate_ = todayKey();
const attendanceDrafts_ = new Map();

function restoreAttendanceDrafts_() {
  try {
    const saved = JSON.parse(sessionStorage.getItem('rhs_attendance_drafts') || '[]');
    if (Array.isArray(saved)) saved.forEach(item => {
      if (item && typeof item.key === 'string' && item.payload && typeof item.payload === 'object') {
        attendanceDrafts_.set(item.key, item.payload);
      }
    });
  } catch (error) {
    try { sessionStorage.removeItem('rhs_attendance_drafts'); } catch (_) {}
  }
}

function persistAttendanceDrafts_() {
  try {
    sessionStorage.setItem('rhs_attendance_drafts',
      JSON.stringify([...attendanceDrafts_.entries()].map(([key, payload]) => ({key, payload}))));
  } catch (error) {
    // Draft tetap ada di memori untuk sesi aktif jika penyimpanan sesi tidak tersedia.
  }
}

const getActiveDate = () => activeInputDate_ || todayKey();

function setActiveInputDate_(value, rerender = true) {
  const next = /^\d{4}-\d{2}-\d{2}$/.test(String(value || '')) ? String(value) : todayKey();
  const previous = activeInputDate_ || todayKey();
  if (rerender && next !== previous) {
    const pending = attendanceDraftsForDate_(previous).length;
    if (pending && !confirm(
      'Ada ' + pending + ' draft presensi yang belum disimpan untuk ' + previous +
      '. Draft akan tetap disimpan sementara dan bisa dilanjutkan saat tanggal itu dipilih kembali. Pindah tanggal?'
    )) {
      ['global-input-date', 'global-input-date-roster'].forEach(id => {
        const control = byId(id);
        if (control) control.value = previous;
      });
      return previous;
    }
  }
  activeInputDate_ = next;
  ['global-input-date', 'global-input-date-roster'].forEach(id => {
    const control = byId(id);
    if (control && control.value !== next) control.value = next;
  });
  if (rerender) {
    if (byId('view-dashboard') && !byId('view-dashboard').classList.contains('hidden') &&
        typeof renderStats === 'function') renderStats();
    if (byId('view-input') && !byId('view-input').classList.contains('hidden')) {
      if (window.currentInputMode === 'roster' && typeof renderRoster === 'function') renderRoster();
      else if (typeof window.renderInputCepat === 'function') window.renderInputCepat();
    }
    updateAttendanceDraftUI_();
  }
  return next;
}

function attendanceDraftKey_(student, date) {
  const identity = student && student.id
    ? 'id:' + String(student.id)
    : 'name:' + normalizeStudentKey(student && student.nama);
  return String(date || getActiveDate()) + '|' + identity;
}

function attendanceDraftsForDate_(date = getActiveDate()) {
  return [...attendanceDrafts_.entries()]
    .filter(([key]) => key.startsWith(String(date) + '|'))
    .map(([key, payload]) => ({key, payload}));
}

function updateAttendanceDraftUI_() {
  const bar = byId('attendance-draft-bar');
  const countEl = byId('attendance-draft-count');
  const saveButton = byId('attendance-draft-save');
  if (!bar || !countEl || !saveButton) return;

  const current = attendanceDraftsForDate_();
  const allDates = [...new Set([...attendanceDrafts_.keys()].map(key => key.split('|')[0]))].sort();
  const otherDates = allDates.filter(date => date !== getActiveDate());

  if (!attendanceDrafts_.size) {
    bar.classList.add('hidden');
    saveButton.disabled = true;
    saveButton.textContent = 'Simpan Presensi';
    return;
  }

  bar.classList.remove('hidden');
  if (current.length) {
    countEl.textContent = current.length + ' perubahan belum disimpan untuk ' + getActiveDate() +
      (otherDates.length ? ' · Ada draft lain di ' + otherDates.join(', ') : '');
    saveButton.disabled = false;
    saveButton.textContent = 'Simpan ' + current.length + ' Presensi';
  } else {
    const nextDate = otherDates[0];
    countEl.textContent = 'Ada ' + attendanceDrafts_.size +
      ' draft presensi belum disimpan untuk tanggal ' + otherDates.join(', ') +
      '. Kembali ke tanggal tersebut untuk melanjutkan.';
    saveButton.disabled = !nextDate;
    saveButton.textContent = nextDate ? 'Kembali ke ' + nextDate : 'Simpan Presensi';
  }
}

function stageAttendanceDraft_(student, status, date = getActiveDate(), savedStatusOverride) {
  const key = attendanceDraftKey_(student, date);
  const savedStatus = savedStatusOverride === undefined
    ? attendanceFor(student, buildDailyActivityIndex_(activityRecords(), date))
    : savedStatusOverride;
  if (!status) {
    attendanceDrafts_.delete(key);
  } else if (status === savedStatus) {
    attendanceDrafts_.delete(key);
  } else {
    attendanceDrafts_.set(key, {
      __date: date,
      santri_id: student.id || '',
      nama_santri: student.nama,
      kelas: student.kelas || '',
      halaqah: getHalaqahName(student),
      halaqah_id: student.halaqah_id || '',
      jenis_program: getStudentProgram_(student),
      tanggal: getIsoForDate(date),
      tipe: 'kehadiran',
      kehadiran: status
    });
  }
  persistAttendanceDrafts_();
  updateAttendanceDraftUI_();
}

window.addEventListener('beforeunload', event => {
  if (!attendanceDrafts_.size) return;
  event.preventDefault();
  event.returnValue = 'Ada draft presensi yang belum disimpan.';
});

function handleAttendanceDraftAction_() {
  if (attendanceDraftsForDate_().length) return saveAttendanceDrafts_();
  const otherDates = [...new Set([...attendanceDrafts_.keys()].map(key => key.split('|')[0]))].sort();
  if (!otherDates.length) return;
  setActiveInputDate_(otherDates[0]);
  showToast('Tanggal draft dipulihkan. Periksa daftar lalu tekan Simpan Presensi.');
}

async function saveAttendanceDrafts_() {
  const current = attendanceDraftsForDate_();
  if (!current.length) return;
  const payloads = current.map(item => item.payload);
  const button = byId('attendance-draft-save');
  const original = button ? button.textContent : '';
  if (button) { button.disabled = true; button.textContent = 'Menyimpan...'; }
  try {
    const result = await window.dataSdk.bulkAttendance(payloads, true);
    if (!result || !result.isOk) throw new Error(result && result.message || 'Presensi gagal disimpan.');
    current.forEach(item => attendanceDrafts_.delete(item.key));
    persistAttendanceDrafts_();
    showToast(result.message || payloads.length + ' perubahan presensi berhasil disimpan.');
    await refreshData();
    updateAttendanceDraftUI_();
  } catch (error) {
    showToast(error.message || 'Koneksi gagal saat menyimpan presensi.', true);
    if (button) { button.disabled = false; button.textContent = original || 'Simpan Presensi'; }
  }
}

const getIsoForDate = (dateStr) => { const d = new Date(dateStr); d.setHours(12, 0, 0, 0); return d.toISOString(); };

function buildRecentExamMap(days = 14) {
  const endDate = todayKey();
  const [year, month, day] = endDate.split("-").map(Number);
  const safeDays = Math.max(1, Number(days) || 14);
  const startDate = new Date(year, month - 1, day - (safeDays - 1), 12, 0, 0);
  const startKey = [
    startDate.getFullYear(),
    String(startDate.getMonth() + 1).padStart(2, "0"),
    String(startDate.getDate()).padStart(2, "0")
  ].join("-");
  const latestByStudent = new Map();
  (window.records || []).forEach(record => {
    if (String(record.tipe || "").trim() !== "ujian_semester") return;
    const examDate = dateKey(record.tanggal);
    if (!examDate || examDate < startKey || examDate > endDate) return;
    const key = record.santri_id
      ? "id:" + String(record.santri_id).trim()
      : "name:" + normalizeStudentKey(record.nama_santri);
    if (key === "name:") return;
    const previousDate = latestByStudent.get(key);
    if (!previousDate || examDate > previousDate) latestByStudent.set(key, examDate);
  });
  return { latestByStudent, startDate: startKey, endDate };
}
function getRecentExamDate(student, recentExamData) {
  const key = studentIdentityKey(student);
  if (!recentExamData || !recentExamData.latestByStudent) return "";
  const byId = recentExamData.latestByStudent.get(key);
  const byName = recentExamData.latestByStudent.get("name:" + normalizeStudentKey(student && student.nama));
  return byId || byName || "";
}
function formatRecentExamDate(value) {
  if (!value) return "";
  return new Date(value + "T12:00:00").toLocaleDateString("id-ID", { day: "2-digit", month: "short" });
}


const getJenjang = (kelasStr) => { if (!kelasStr) return ""; const k = parseInt(kelasStr); if (k >= 7 && k <= 9) return "SMP"; if (k >= 10 && k <= 12) return "SMA"; return ""; };
const getPredikatUjian = (nilai) => { if (nilai >= 91) return "Mumtaaz"; if (nilai >= 81) return "Jayyid Jiddan"; if (nilai >= 71) return "Jayyid"; if (nilai >= 61) return "Maqbuul"; return "Roosib"; };
const isProfile = r => ["profil_santri","profil_guru","hapus_santri","hapus_guru","snapshot","mutasi_tahfidz","ujian_semester","kandidat_tes","agenda_tahfidz"].includes(r.tipe);
let activityRecordsCache_ = { source: null, length: -1, value: null };
const activityRecords = () => {
  const source = window.records || [];
  if (activityRecordsCache_.source === source &&
      activityRecordsCache_.length === source.length &&
      activityRecordsCache_.value) return activityRecordsCache_.value;
  const value = source.filter(r => !isProfile(r));
  activityRecordsCache_ = { source, length: source.length, value };
  return value;
};

const parseCat = ev => {
    if (!ev) return "Sabaq";
    if (ev.includes("[Sabqi]") || ev.includes("[Murojaah]")) return "Sabqi";
    if (ev.includes("[Manzil]")) return "Manzil";
    return "Sabaq";
};
const cleanEv = ev => ev ? ev.replace(/\[(Sabaq|Sabqi|Manzil|Ziyadah|Murojaah)\]\s*/, "") : "";
const option = (sel, val, lbl) => { const o = document.createElement("option"); o.value = val; o.textContent = lbl; sel.appendChild(o); };
const clearSelect = (sel, txt) => { if (!sel) return; sel.innerHTML = ""; option(sel, "", txt); };
function normalizeStudentKey(value) {
  return String(value || "").normalize("NFKC").replace(/[\u200B-\u200D\uFEFF]/g, "")
    .replace(/\s+/g, " ").trim().toLocaleLowerCase("id");
}
let masterStudentIndexCache_ = { source: null, byId: null, byName: null };
function getMasterStudentIndexes_() {
  const source = Array.isArray(window.masterSantri) ? window.masterSantri : [];
  if (masterStudentIndexCache_.source === source &&
      masterStudentIndexCache_.byId && masterStudentIndexCache_.byName) {
    return masterStudentIndexCache_;
  }
  const byId = new Map();
  const byName = new Map();
  source.forEach(student => {
    const id = String(student.id || "").trim();
    const name = normalizeStudentKey(student.nama);
    if (id) {
      if (!byId.has(id)) byId.set(id, []);
      byId.get(id).push(student);
    }
    if (name) {
      if (!byName.has(name)) byName.set(name, []);
      byName.get(name).push(student);
    }
  });
  masterStudentIndexCache_ = { source, byId, byName };
  return masterStudentIndexCache_;
}
function findMasterStudentByName(name) {
  const key = normalizeStudentKey(name);
  if (!key) return null;
  const matches = getMasterStudentIndexes_().byName.get(key) || [];
  // Keep the existing identity rule: prefer one unique active row; never
  // guess when multiple active students share the same normalized name.
  const activeMatches = matches.filter(s => normalizeStudentKey(s.status) === "aktif");
  if (activeMatches.length === 1) return activeMatches[0];
  if (activeMatches.length > 1) return null;
  return matches.length === 1 ? matches[0] : null;
}
function findMasterStudentById(id) {
  const key = String(id || "").trim();
  if (!key) return null;
  const matches = getMasterStudentIndexes_().byId.get(key) || [];
  return matches.length === 1 ? matches[0] : null;
}
function findMasterStudentForRecord(record) {
  const id = String(record && record.santri_id || "").trim();
  return id ? findMasterStudentById(id) : findMasterStudentByName(record && record.nama_santri);
}
function findActiveStudentForRecord(record) {
  const student = findMasterStudentForRecord(record);
  if (String(record && record.santri_id || "").trim()) {
    return student && normalizeStudentKey(student.status) === "aktif" ? student : null;
  }
  return student && normalizeStudentKey(student.status || "Aktif") === "aktif" ? student : null;
}
function studentIdentityKey(student) {
  const id = String(student && student.id || "").trim();
  return id ? "id:" + id : "name:" + normalizeStudentKey(student && student.nama);
}
function recordBelongsToStudent(record, student) {
  const recordId = String(record && record.santri_id || "").trim();
  const studentId = String(student && student.id || "").trim();
  if (recordId) return !!studentId && recordId === studentId;
  return normalizeStudentKey(record && record.nama_santri) === normalizeStudentKey(student && student.nama);
}

function buildDailyActivityIndex_(records, targetDate) {
  const index = new Map();
  (records || []).forEach(record => {
    if (dateKey(record.tanggal) !== targetDate ||
        !["setoran_kehadiran", "kehadiran"].includes(String(record.tipe || ""))) return;
    const id = String(record.santri_id || "").trim();
    const nameKey = normalizeStudentKey(record.nama_santri);
    const key = id ? "id:" + id : (nameKey ? "legacy:" + nameKey : "");
    if (!key) return;
    if (!index.has(key)) index.set(key, []);
    index.get(key).push(record);
  });
  return index;
}

const dailyIndexUniqueNamesCache_ = new WeakMap();
function dailyRecordsForStudent_(index, student) {
  const id = String(student && student.id || "").trim();
  const nameKey = normalizeStudentKey(student && student.nama);
  if (!id) return index.get("legacy:" + nameKey) || [];
  const records = [...(index.get("id:" + id) || [])];
  if (nameKey) {
    let uniqueNames = dailyIndexUniqueNamesCache_.get(index);
    if (!uniqueNames) {
      const counts = new Map();
      (window.masterSantri || []).forEach(item => {
        if (normalizeStudentKey(item.status || "Aktif") !== "aktif") return;
        const key = normalizeStudentKey(item.nama);
        if (key) counts.set(key, (counts.get(key) || 0) + 1);
      });
      uniqueNames = new Set([...counts.entries()].filter(entry => entry[1] === 1).map(entry => entry[0]));
      dailyIndexUniqueNamesCache_.set(index, uniqueNames);
    }
    if (uniqueNames.has(nameKey)) records.push(...(index.get("legacy:" + nameKey) || []));
  }
  return records;
}
function recordBelongsToStudentInCurrentHalaqah(record, student) {
  const recordId = String(record && record.santri_id || "").trim();
  const studentId = String(student && student.id || "").trim();
  if (recordId && studentId) return recordId === studentId;
  return recordBelongsToStudent(record, student) &&
    String(record && record.halaqah || "") === String(getHalaqahName(student) || "");
}
function findActiveStudentByName(name) {
  const key = normalizeStudentKey(name);
  if (!key) return null;
  const matches = studentList().filter(s => normalizeStudentKey(s.nama) === key);
  return matches.length === 1 ? matches[0] : null;
}
let activeStudentListCache_ = { source: null, value: null };
function studentList() {
  const source = Array.isArray(window.masterSantri) ? window.masterSantri : [];
  if (activeStudentListCache_.source === source && activeStudentListCache_.value) {
    return activeStudentListCache_.value;
  }
  const value = source.filter(s => s.status === 'Aktif')
    .sort((a, b) => a.nama.localeCompare(b.nama, "id"));
  activeStudentListCache_ = { source, value };
  return value;
}
function halaqahList() {
  if (!Array.isArray(window.masterHalaqah)) return [];
  return window.masterHalaqah
    .filter(h => String(h.status || 'Aktif').trim().toLocaleLowerCase('id') === 'aktif')
    .sort((a, b) => String(a.nama || '').localeCompare(String(b.nama || ''), "id", {numeric: true}));
}
function kelasList() { if (!window.masterKelas) return []; return window.masterKelas.sort((a, b) => a.nama.localeCompare(b.nama, "id", {numeric: true})); }
function getHalaqahName(s) { return s.halaqah || ''; }
function populateSantriDatalist() { const dl = byId("santri-datalist"); if (!dl) return; dl.innerHTML = ""; studentList().forEach(s => { const opt = document.createElement("option"); opt.value = s.nama; dl.appendChild(opt); }); }

// LOGIN & INIT
if (byId('toggle-login-pin')) {
  byId('toggle-login-pin').addEventListener('click', () => {
    const pin = byId('login-pin');
    const reveal = pin.type === 'password';
    pin.type = reveal ? 'text' : 'password';
    byId('toggle-login-pin').textContent = reveal ? 'Sembunyikan' : 'Lihat';
    byId('toggle-login-pin').setAttribute('aria-pressed', reveal ? 'true' : 'false');
  });
}

if (byId("login-form")) {
  byId("login-form").addEventListener("submit", async (e) => {
    e.preventDefault();
    const u = byId("login-user").value.trim();
    const p = byId("login-pin").value.trim();
    const btn = byId("login-submit");
    const err = byId("login-error");
    
    btn.disabled = true; btn.textContent = "Memeriksa...";
    err.classList.add("hidden");

    try {
      const res = await window.dataSdk.login(u, p);
      if (res.isOk && res.sessionToken) {
        const profile = { username: res.username, role: res.role, halaqah: res.halaqah || "" };
        sessionStorage.setItem("rhs_session", res.sessionToken);
        sessionStorage.setItem("rhs_user", JSON.stringify(profile));
        localStorage.removeItem("rhs_user");
        window.currentUser = profile;
        attendanceDrafts_.clear();
        try { sessionStorage.removeItem('rhs_attendance_drafts'); } catch (_) {}
        applyRole();
        byId("login-ui").classList.add("hidden");
        byId("main-ui").classList.remove("hidden");
        initAppData();
      } else {
        err.textContent = res.message || "Gagal login";
        err.classList.remove("hidden");
      }
    } catch (ex) {
      err.textContent = "Koneksi error";
      err.classList.remove("hidden");
    } finally {
      btn.disabled = false; btn.textContent = "Masuk";
    }
  });
}

function openHelpModal_() {
  byId('help-modal')?.classList.remove('hidden');
  byId('close-help-btn')?.focus();
}
function closeHelpModal_() {
  byId('help-modal')?.classList.add('hidden');
}
['open-help-btn', 'input-help-btn', 'laporan-help-btn', 'admin-help-btn'].forEach(id => {
  if (byId(id)) byId(id).addEventListener('click', openHelpModal_);
});
if (byId('close-help-btn')) byId('close-help-btn').addEventListener('click', closeHelpModal_);
if (byId('help-modal')) byId('help-modal').addEventListener('click', event => {
  if (event.target === byId('help-modal')) closeHelpModal_();
});
document.addEventListener('keydown', event => {
  if (event.key === 'Escape') {
    if (byId('help-modal') && !byId('help-modal').classList.contains('hidden')) closeHelpModal_();
    if (byId('agenda-detail-modal') && !byId('agenda-detail-modal').classList.contains('hidden')) closeAgendaDetail_();
  }
});
if (byId('help-go-input')) byId('help-go-input').addEventListener('click', () => {
  byId('help-modal')?.classList.add('hidden');
  byId('nav-input')?.click();
  setTimeout(() => byId('mode-cepat-btn')?.click(), 60);
});
if (byId('help-go-presensi')) byId('help-go-presensi').addEventListener('click', () => {
  byId('help-modal')?.classList.add('hidden');
  byId('nav-input')?.click();
  setTimeout(() => byId('mode-roster-btn')?.click(), 60);
});
if (byId('help-go-laporan')) byId('help-go-laporan').addEventListener('click', () => {
  byId('help-modal')?.classList.add('hidden');
  byId('nav-laporan')?.click();
  setTimeout(() => window.goReportSection('section-rapor-santri', 'lap-1'), 60);
});

if (byId("logout-btn")) {
  byId("logout-btn").addEventListener("click", async () => {
    try { await window.dataSdk.logout(); } catch (e) { /* token tetap dihapus lokal */ }
    sessionStorage.removeItem("rhs_session");
    sessionStorage.removeItem("rhs_user");
    sessionStorage.removeItem("rhs_attendance_drafts");
    attendanceDrafts_.clear();
    localStorage.removeItem("rhs_user");
    window.currentUser = null;
    window.records = [];
    window.masterSantri = [];
    window.masterHalaqah = [];
    location.reload();
  });
}

function clearLocalSession_(showLogin = true) {
  sessionStorage.removeItem("rhs_session");
  sessionStorage.removeItem("rhs_user");
  sessionStorage.removeItem("rhs_attendance_drafts");
  attendanceDrafts_.clear();
  localStorage.removeItem("rhs_user");
  window.currentUser = null;
  window.records = [];
  window.masterSantri = [];
  window.masterHalaqah = [];
  if (byId("main-ui")) byId("main-ui").classList.add("hidden");
  if (showLogin && byId("login-ui")) byId("login-ui").classList.remove("hidden");
}

window.addEventListener("rhs:auth-expired", () => {
  clearLocalSession_(true);
  if (typeof showToast === "function") showToast("Sesi berakhir. Silakan login kembali.", true);
});

async function checkAuth() {
  const saved = sessionStorage.getItem("rhs_user");
  const token = sessionStorage.getItem("rhs_session");
  localStorage.removeItem("rhs_user"); // identitas di localStorage bukan bukti autentikasi
  if (!saved || !token) {
    clearLocalSession_(true);
    return;
  }
  try {
    const profile = JSON.parse(saved);
    const validated = await window.dataSdk.validateSession();
    if (!validated.isOk) {
      clearLocalSession_(true);
      return;
    }
    window.currentUser = {
      username: validated.username || profile.username,
      role: validated.role || profile.role,
      halaqah: validated.halaqah || profile.halaqah || ""
    };
    restoreAttendanceDrafts_();
    updateAttendanceDraftUI_();
    sessionStorage.setItem("rhs_user", JSON.stringify(window.currentUser));
    applyRole();
    byId("login-ui").classList.add("hidden");
    byId("main-ui").classList.remove("hidden");
    initAppData();
  } catch (e) {
    clearLocalSession_(true);
    if (byId("login-error")) {
      byId("login-error").textContent = "Sesi login tidak valid. Silakan masuk kembali.";
      byId("login-error").classList.remove("hidden");
    }
  }
}

function applyRole() {
  if (!window.currentUser) return;
  if (byId("user-name-display")) byId("user-name-display").textContent = window.currentUser.username;
  if (byId("user-role-display")) byId("user-role-display").textContent = window.currentUser.role;
  const isTeacher = window.currentUser.role === 'Guru';
  if (byId("nav-laporan")) byId("nav-laporan").style.display = "";
  if (byId("nav-agenda")) byId("nav-agenda").style.display = isTeacher ? 'none' : '';
  if (byId("nav-guru")) byId("nav-guru").style.display = isTeacher ? 'none' : '';
  if (byId("nav-bottom-presensi")) byId("nav-bottom-presensi").classList.toggle('hidden', !isTeacher);
  if (byId("nav-bottom-agenda")) byId("nav-bottom-agenda").classList.toggle('hidden', isTeacher);
  if (byId("nav-bottom-admin")) byId("nav-bottom-admin").classList.toggle('hidden', isTeacher);
  if (byId("tab-lap-3")) byId("tab-lap-3").style.display = "none";
  if (byId("tab-lap-4")) byId("tab-lap-4").style.display = "none";

  if (isTeacher) {
    byId("nav-dashboard").click();
    
    setTimeout(() => {
      const selH = byId("f-halaqah");
      if (selH) {
        selH.disabled = false;
        if ([...selH.options].some(option => option.value === window.currentUser.halaqah)) {
          selH.value = window.currentUser.halaqah;
        }
      }
      if (!halaqahList().length && typeof showToast === "function") {
        showToast("Akun Guru belum memiliki penugasan Halaqah aktif. Hubungi Admin.", true);
      }
      populateReportHalaqahFilter();
      populateClassFilters();
      renderAll();
    }, 500);
  }
}

function initAppData() {
  if (!window.APP_CONFIG || !window.APP_CONFIG.gasUrl) return;
  window.dataSdk.init({ onDataChanged(data) { renderAll(); } });
}

// NAVIGATION
const navBtns = document.querySelectorAll('.nav-btn');
const bottomNavBtns = document.querySelectorAll('.nav-bottom-btn');
const views = ['view-dashboard', 'view-input', 'view-santri', 'view-laporan', 'view-agenda', 'view-guru'];

function updateStudentSearchVisibility_() {
  const inputActive = !!byId('view-input') && !byId('view-input').classList.contains('hidden');
  const quickActive = inputActive && byId('fast-mode-container') &&
    !byId('fast-mode-container').classList.contains('hidden');
  const globalSearch = byId('global-student-search-wrap');
  const quickSearch = byId('quick-student-search-wrap');
  if (globalSearch) globalSearch.classList.toggle('hidden', quickActive);
  if (quickSearch) quickSearch.classList.toggle('hidden', !quickActive);
}

function syncNav(targetView) {
  navBtns.forEach(b => {
    const isActive = b.id === 'nav-' + targetView.split('-')[1];
    b.classList.remove('bg-white', 'shadow-sm', 'text-[#1f6f54]', 'font-bold');
    b.classList.add('text-stone-300', 'font-semibold');
    if (isActive) {
      b.classList.add('bg-white', 'shadow-sm', 'text-[#1f6f54]', 'font-bold');
      b.classList.remove('text-stone-300', 'font-semibold');
    }
  });
  bottomNavBtns.forEach(b => {
    const modeMatches = !b.dataset.mode ||
      (b.dataset.mode === 'roster' ? window.currentInputMode === 'roster' : window.currentInputMode !== 'roster');
    const isActive = b.dataset.target === targetView && modeMatches;
    b.classList.toggle('text-emerald-600', isActive);
    b.classList.toggle('text-stone-400', !isActive);
    b.setAttribute('aria-current', isActive ? 'page' : 'false');
  });
  const moreNav = byId('nav-bottom-more');
  if (moreNav) {
    const moreActive = targetView === 'view-agenda' || targetView === 'view-guru';
    moreNav.classList.toggle('text-emerald-600', moreActive);
    moreNav.classList.toggle('text-stone-400', !moreActive);
    moreNav.setAttribute('aria-current', moreActive ? 'page' : 'false');
  }
  updateStudentSearchVisibility_();
}

navBtns.forEach(btn => {
  btn.addEventListener('click', () => {
    const targetView = 'view-' + btn.id.split('-')[1];
    views.forEach(v => { if(byId(v)) byId(v).classList.add('hidden'); });
    if(byId(targetView)) byId(targetView).classList.remove('hidden');
    syncNav(targetView);
    
    if (targetView === 'view-agenda' && fullCalendarInstance) setTimeout(() => fullCalendarInstance.render(), 150);
    if (targetView === 'view-input') {
      setTimeout(() => {
        if (byId("fast-mode-container") && !byId("fast-mode-container").classList.contains("hidden")) {
          if (typeof window.renderInputCepat === "function") window.renderInputCepat();
        } else {
          renderRoster();
        }
      }, 100);
    }
    if (targetView === 'view-laporan') switchRaporTab('lap-1');
    if (targetView === 'view-dashboard') renderAll();
    if (targetView === 'view-guru') {
      renderTeacherActivity();
      if (window.currentUser && window.currentUser.role !== 'Guru') switchRaporTab('lap-3');
    }
    window.scrollTo(0, 0);
  });
});

function switchDashTab(tab) {
  const tabs = ['ringkasan', 'analitik'];
  tabs.forEach(t => {
    const el = byId('dash-' + t);
    const btn = byId('tab-dash-' + t);
    if (el) el.classList.toggle('hidden', t !== tab);
    if (btn) {
      if (t === tab) btn.className = "px-6 py-2 rounded-lg text-sm font-bold bg-white text-emerald-700 shadow-sm transition-all";
      else btn.className = "px-6 py-2 rounded-lg text-sm font-bold text-stone-500 hover:text-stone-700 transition-all";
    }
  });
  if (tab === 'analitik') {
    renderProgressionChart();
    renderLeaderboard();
    const stats = window.dashboardStats;
    if (stats) renderCharts(stats.hadir, stats.sakit, stats.izin, stats.alfa,
      stats.belumDiisi, stats.lancar, stats.perbaikan, stats.diulang, stats.ujian);
  } else {
    renderStats();
  }
}

function switchRaporTab(tab) {
  const tabs = ['lap-1', 'lap-2', 'lap-3', 'lap-4'];
  tabs.forEach(t => {
    const el = byId(t);
    const btn = byId('tab-' + t);
    if (el) el.classList.toggle('hidden', t !== tab);
    if (btn) {
      if (t === tab) btn.className = "px-4 py-2 rounded-lg text-xs md:text-sm font-bold bg-white text-emerald-700 shadow-sm transition-all";
      else btn.className = "px-4 py-2 rounded-lg text-xs md:text-sm font-bold text-stone-500 hover:text-stone-700 transition-all";
    }
  });
  if (tab === 'lap-1') { renderRekapBulanan(); renderRekapUjianGlobal(); renderMonitorInputHalaqah(); }
  if (tab === 'lap-2') { renderHistory(); renderMutasi(); }
  if (tab === 'lap-3') {
    // Render Manajemen Halaqah setiap kali tab Admin dibuka.
    renderTeachers();
    populateAdminFilters();
    renderAdminStudents();
    renderAdminClasses();
    renderAdminUsers();
    renderTeacherAccess();
  }
  if (tab === 'lap-4') { renderAuditLog(); }
}

window.goReportSection = function(targetId, tab, expandTarget) {
  const targetTab = tab || "lap-1";
  switchRaporTab(targetTab);
  const prepareAndScroll = () => {
    const target = byId(targetId);
    if (!target) return;
    if (expandTarget) target.classList.remove("hidden");
    if (targetId === "monitor-halaqah-panel") renderMonitorInputHalaqah();
    target.scrollIntoView({ behavior: "smooth", block: "start" });
  };
  setTimeout(prepareAndScroll, 80);
};

window.goAdminArea = function(tab, targetId) {
  if (byId('nav-guru')) byId('nav-guru').click();
  switchRaporTab(tab || 'lap-3');
  setTimeout(() => {
    const target = byId(targetId);
    if (target) target.scrollIntoView({behavior:'smooth', block:'start'});
  }, 100);
};

// FILTER GLOBAL
if (byId('toggle-filter-btn')) {
  byId('toggle-filter-btn').addEventListener('click', () => {
    const body = byId('filter-body'), chev = byId('filter-chevron');
    if(body) body.classList.toggle('hidden');
    if(chev) chev.style.transform = body.classList.contains('hidden') ? 'rotate(180deg)' : 'rotate(0deg)';
  });
}

function populateAllFilters() { 
  const mH = byId("f-halaqah").value, lH = byId("leaderboard-halaqah").value, hH = byId("riwayat-filter-halaqah").value; const gH = byId("rekap-halaqah").value, uH = byId("rekap-ujian-halaqah").value, pH = byId("prog-halaqah").value; 
  populateHalaqahSelect(byId("f-halaqah"), "-- Semua Halaqah --", mH); 
  populateHalaqahSelect(byId("leaderboard-halaqah"), "Semua halaqah", lH); 
  populateHalaqahSelect(byId("riwayat-filter-halaqah"), "Semua halaqah", hH); 
  populateHalaqahSelect(byId("rekap-halaqah"), "Semua halaqah", gH); 
  populateUjianHalaqahFilter(uH); 
  populateReportHalaqahFilter(); 
  populateHalaqahSelect(byId("prog-halaqah"), "Semua halaqah", pH); 
  populateClassFilters(); populateHistoryNames(); 
}
function populateHalaqahSelect(sel, placeholder, cur) { clearSelect(sel, placeholder); halaqahList().forEach(h => option(sel, h.nama, `${h.nama} · ${h.guru}`)); if ([...sel.options].some(o => o.value === cur)) sel.value = cur; if (sel.id === "f-halaqah") { const dl = byId("halaqah-datalist"); if (dl) { dl.innerHTML = ""; halaqahList().forEach(h => option(dl, h.nama, h.nama)); } const tH = byId("mutasi-tujuan-halaqah"); if (tH) { clearSelect(tH, "-- Pilih Halaqah Tujuan --"); halaqahList().forEach(h => option(tH, h.nama, h.nama)); } } }

function assignedReportHalaqah() {
  if (!window.currentUser || window.currentUser.role !== "Guru") return "";
  return String(window.currentUser.halaqah || "").trim();
}
function populateUjianHalaqahFilter(current) {
  const sel = byId("rekap-ujian-halaqah");
  if (!sel) return;
  const isGuru = !!(window.currentUser && window.currentUser.role === "Guru");
  populateHalaqahSelect(
    sel,
    isGuru ? "Semua Halaqah yang Diizinkan" : "Semua halaqah",
    current || (isGuru ? assignedReportHalaqah() : "")
  );
  sel.disabled = false;
}
function populateReportHalaqahFilter() {
  const sel = byId("laporan-halaqah");
  if (!sel) return;
  const isGuru = !!(window.currentUser && window.currentUser.role === "Guru");
  const current = sel.value;
  populateHalaqahSelect(
    sel,
    isGuru ? "Semua Halaqah yang Diizinkan" : "-- Semua Halaqah --",
    current || (isGuru ? assignedReportHalaqah() : "")
  );
  sel.disabled = false;
}

function classesFor(h) { return [...new Set(studentList().filter(s => !h || getHalaqahName(s) === h).map(s => s.kelas).filter(Boolean))].sort((a, b) => a.localeCompare(b, "id", {numeric: true})); }
function populateClassSelect(sel, h, cur, ph) { clearSelect(sel, ph); classesFor(h).forEach(k => option(sel, k, `Kelas ${k}`)); if ([...sel.options].some(o => o.value === cur)) sel.value = cur; }
function populateClassFilters() {
  populateClassSelect(byId("f-kelas"), byId("f-halaqah").value, byId("f-kelas").value, "Semua kelas");
  populateClassSelect(byId("leaderboard-kelas"), byId("leaderboard-halaqah").value, byId("leaderboard-kelas").value, "Semua kelas");
  populateClassSelect(byId("riwayat-filter-kelas"), byId("riwayat-filter-halaqah").value, byId("riwayat-filter-kelas").value, "Semua kelas");
  populateClassSelect(byId("rekap-kelas"), byId("rekap-halaqah").value, byId("rekap-kelas").value, "Semua kelas");
  populateClassSelect(byId("rekap-ujian-kelas"), byId("rekap-ujian-halaqah").value, byId("rekap-ujian-kelas").value, "Semua kelas");
  const reportHalaqah = byId("laporan-halaqah").value;
  populateClassSelect(byId("laporan-kelas"), reportHalaqah, byId("laporan-kelas").value, "Semua kelas");
  populateClassSelect(byId("prog-kelas"), byId("prog-halaqah").value, byId("prog-kelas").value, "Semua kelas");
  populateLaporanSiswa();
}
function populateHistoryNames() {
  const selR = byId("riwayat-filter-nama"), curR = selR.value;
  const hR = byId("riwayat-filter-halaqah").value, kR = byId("riwayat-filter-kelas").value;
  const selP = byId("prog-nama"), curP = selP.value;
  const hP = byId("prog-halaqah").value, kP = byId("prog-kelas").value;
  const allLogs = window.records ? window.records.filter(r =>
    r.tipe === "setoran_kehadiran" || r.tipe === "kehadiran" || r.tipe === "ujian_semester"
  ) : [];
  const namesR = [...new Set(allLogs
    .filter(r => (!hR || r.halaqah === hR) && (!kR || r.kelas === kR))
    .map(r => r.nama_santri).filter(Boolean))]
    .sort((a, b) => a.localeCompare(b, "id"));
  clearSelect(selR, "Semua nama");
  namesR.forEach(n => option(selR, n, n));
  if ([...selR.options].some(o => o.value === curR)) selR.value = curR;

  const progressOptions = new Map();
  allLogs.forEach(record => {
    const currentStudent = findActiveStudentForRecord(record);
    const currentHall = currentStudent ? getHalaqahName(currentStudent) : record.halaqah;
    const currentClass = currentStudent ? currentStudent.kelas : record.kelas;
    if ((hP && currentHall !== hP) || (kP && currentClass !== kP)) return;
    const key = currentStudent
      ? studentIdentityKey(currentStudent)
      : "name:" + normalizeStudentKey(record.nama_santri);
    if (!key || key === "name:") return;
    if (!progressOptions.has(key)) {
      progressOptions.set(key, currentStudent ? currentStudent.nama : record.nama_santri);
    }
  });
  const namesP = [...progressOptions.entries()].sort((a, b) => a[1].localeCompare(b[1], "id"));
  clearSelect(selP, "Semua nama");
  namesP.forEach(([key, label]) => option(selP, key, label));
  if ([...selP.options].some(o => o.value === curP)) selP.value = curP;
}
function populateLaporanSiswa() {
  const sel = byId("laporan-siswa");
  if (!sel) return;
  const currentStudentId = String(sel.value || "");
  const h = byId("laporan-halaqah").value;
  const k = byId("laporan-kelas").value;
  const students = studentList()
    .filter(s => !h || normalizeStudentKey(getHalaqahName(s)) === normalizeStudentKey(h))
    .filter(s => !k || s.kelas === k)
    .filter(s => String(s.id || "").trim())
    .sort((a, b) =>
      a.nama.localeCompare(b.nama, "id") ||
      getHalaqahName(a).localeCompare(getHalaqahName(b), "id") ||
      String(a.kelas || "").localeCompare(String(b.kelas || ""), "id")
    );
  clearSelect(sel, "-- Pilih Siswa --");
  students.forEach(student => {
    const hall = getHalaqahName(student);
    const label = student.nama + " · " + hall + " · Kelas " + student.kelas;
    option(sel, String(student.id), label);
  });
  if ([...sel.options].some(optionEl => optionEl.value === currentStudentId)) {
    sel.value = currentStudentId;
  }
}
function resetStudentFilters_() {
  if (byId('f-search')) byId('f-search').value = '';
  if (byId('search-input-cepat')) byId('search-input-cepat').value = '';
  if (byId('f-program')) byId('f-program').value = '';
  if (byId('f-halaqah')) byId('f-halaqah').value = '';
  if (byId('f-kelas')) byId('f-kelas').value = '';
  window.dispatchEvent(new Event('rhs:filters-reset'));
  populateClassFilters();
  if (!byId('view-dashboard').classList.contains('hidden')) renderStats();
  if (!byId('view-input').classList.contains('hidden')) {
    if (window.currentInputMode === 'roster') renderRoster();
    else if (window.renderInputCepat) window.renderInputCepat();
  }
}
if (byId('reset-student-filters')) byId('reset-student-filters').addEventListener('click', resetStudentFilters_);
if (byId('reset-student-filters-mobile')) byId('reset-student-filters-mobile').addEventListener('click', resetStudentFilters_);

function getStudentProgram_(student) {
  return typeof window.getHalaqahProgram === "function"
    ? window.getHalaqahProgram(student)
    : String(student && student.jenis_program || "");
}
function getRecordProgram_(record) {
  const saved = String(record && record.jenis_program || "").trim();
  if (saved) return saved;
  const examLabel = String(record && (record.surah || record.jenis_ujian || record.exam_type) || "");
  if (examLabel.includes("Tahsin") || examLabel.includes("Iqra") ||
      String(record && record.juz || "").startsWith("Iqra")) return "Tahsin";
  if (examLabel.includes("Tahfidz")) return "Tahfidz";
  return "";
}
function matchesProgramSelection_(program, selection) {
  if (!selection) return true;
  return selection === "Belum ditentukan" ? !program : program === selection;
}

function filteredStudents() { 
  const h = byId("f-halaqah").value; 
  const k = byId("f-kelas").value; 
  const p = byId("f-program") ? byId("f-program").value : "";
  const q = byId("f-search").value.toLowerCase().trim(); 
  let list = studentList().filter(s =>
    matchesProgramSelection_(getStudentProgram_(s), p) &&
    (!h || getHalaqahName(s) === h) &&
    (!k || s.kelas === k) &&
    (!q || s.nama.toLowerCase().includes(q))
  );
  if (window.currentUser && window.currentUser.role === 'Guru') {
      const allowedHalls = new Set(halaqahList().map(h => normalizeStudentKey(h.nama)));
      list = list.filter(s => allowedHalls.has(normalizeStudentKey(s.halaqah)));
  }
  return list.sort((a, b) => a.nama.localeCompare(b.nama, "id")); 
}

// ROSTER & STATS
function attendanceFor(student, dailyIndex) {
  const records = dailyIndex
    ? dailyRecordsForStudent_(dailyIndex, student)
    : activityRecords().filter(r =>
        dateKey(r.tanggal) === getActiveDate() &&
        recordBelongsToStudentInCurrentHalaqah(r, student)
      );
  if (records.some(r => r.tipe === "setoran_kehadiran")) return "Hadir";
  const attendance = records.filter(r => r.tipe === "kehadiran").slice(-1)[0];
  return attendance ? String(attendance.kehadiran || "") : "";
}
function renderRoster() {
  const students = filteredStudents();
  const list = byId("roster-list");
  if (!list) return;
  const targetDate = getActiveDate();
  const recentExamData = buildRecentExamMap(14);
  const dailyIndex = buildDailyActivityIndex_(activityRecords(), targetDate);
  list.innerHTML = "";
  byId("roster-wrap").classList.toggle("hidden", students.length === 0);
  byId("roster-empty").classList.toggle("hidden", students.length > 0);
  byId("roster-empty").textContent = students.length === 0 ? "Tidak ada santri pada filter ini." : "";
  
  students.forEach((student, i) => {
    const node = byId("roster-row-template").content.cloneNode(true);
    const rowElement = node.querySelector('tr');
    if (rowElement) rowElement.dataset.studentId = String(student.id || '');
    node.querySelector(".row-no").textContent = i + 1;
    node.querySelector(".row-name").textContent = student.nama;
    const todayRecords = dailyRecordsForStudent_(dailyIndex, student);
    const hasSetoran = todayRecords.some(r => r.tipe === "setoran_kehadiran");
    if (hasSetoran && attendanceDrafts_.has(attendanceDraftKey_(student, targetDate))) {
      attendanceDrafts_.delete(attendanceDraftKey_(student, targetDate));
      persistAttendanceDrafts_();
    }
    if (hasSetoran) node.querySelector(".row-setoran-badge").classList.remove("hidden");
    const recentExamDate = getRecentExamDate(student, recentExamData);
    const examBadge = node.querySelector(".row-ujian-badge");
    examBadge.classList.remove("hidden", "bg-amber-100", "text-amber-800", "bg-emerald-100", "text-emerald-800", "bg-rose-100", "text-rose-800");
    if (recentExamDate) {
      examBadge.classList.add("bg-emerald-100", "text-emerald-800");
      examBadge.textContent = "✓ Sudah Ujian · " + formatRecentExamDate(recentExamDate);
    } else {
      examBadge.classList.add("bg-rose-100", "text-rose-800");
      examBadge.textContent = "Belum Ujian · 14 hari";
    }
    node.querySelector(".row-class").textContent = `Kelas ${student.kelas}`;
    const att = node.querySelector(".row-attendance");
    const draftKey = attendanceDraftKey_(student, targetDate);
    const savedStatus = attendanceFor(student, dailyIndex);
    att.value = attendanceDrafts_.has(draftKey)
      ? attendanceDrafts_.get(draftKey).kehadiran
      : savedStatus;
    if (hasSetoran && !attendanceDrafts_.has(draftKey)) att.disabled = true;
    const draftLabel = node.querySelector(".attendance-row-draft");
    const markDraft = () => {
      if (!att.value && savedStatus) {
        showToast('Status yang sudah tersimpan tidak dapat dikosongkan. Pilih Hadir, Izin, Sakit, atau Alfa.', true);
        att.value = savedStatus;
        return;
      }
      stageAttendanceDraft_(student, att.value, targetDate, savedStatus);
      const isDirty = attendanceDrafts_.has(draftKey);
      if (draftLabel) {
        draftLabel.textContent = isDirty ? 'Draft' : (hasSetoran ? 'Hadir · Setoran' : (savedStatus ? 'Tersimpan' : 'Belum diisi'));
        draftLabel.className = isDirty
          ? 'attendance-row-draft inline-flex rounded-full bg-amber-100 text-amber-800 px-2 py-1 text-xs font-bold'
          : 'attendance-row-draft inline-flex rounded-full bg-stone-100 text-stone-500 px-2 py-1 text-xs font-semibold';
      }
      if (rowElement) rowElement.classList.toggle('attendance-row-dirty', isDirty);
    };
    att.addEventListener('change', markDraft);
    if (draftLabel) {
      const dirty = attendanceDrafts_.has(draftKey);
      draftLabel.textContent = dirty ? 'Draft' : (hasSetoran ? 'Hadir · Setoran' : (savedStatus ? 'Tersimpan' : 'Belum diisi'));
      draftLabel.className = dirty
        ? 'attendance-row-draft inline-flex rounded-full bg-amber-100 text-amber-800 px-2 py-1 text-xs font-bold'
        : 'attendance-row-draft inline-flex rounded-full bg-stone-100 text-stone-500 px-2 py-1 text-xs font-semibold';
    }
    if (rowElement) rowElement.classList.toggle('attendance-row-dirty', attendanceDrafts_.has(draftKey));
    node.querySelector(".open-setoran").addEventListener("click", () => window.openSetoran(student));
    node.querySelector(".open-ujian").addEventListener("click", () => openUjian(student));
    node.querySelector(".edit-student").addEventListener("click", () => openProfileModal("student", student));
    node.querySelector(".delete-student").addEventListener("click", e => deleteStudent(student, e.currentTarget));
    list.appendChild(node);
  });
}
async function saveAttendance(student, input) {
  if (!input.value) {
    showToast("Pilih status kehadiran terlebih dahulu. Belum Diisi bukan status yang disimpan.", true);
    input.focus();
    return;
  }
  const row = input.closest("tr");
  const button = row ? row.querySelector(".save-attendance") : null;
  const oldLabel = button ? button.textContent : "";
  const payload = {
    santri_id: student.id, nama_santri: student.nama, kelas: student.kelas,
    halaqah: getHalaqahName(student), tanggal: getIsoForDate(getActiveDate()),
    tipe: "kehadiran", kehadiran: input.value
  };
  input.disabled = true;
  if (button) { button.disabled = true; button.textContent = "Menyimpan..."; }
  try {
    const result = await window.dataSdk.bulkAttendance([payload]);
    if (result.isOk) showToast("Presensi " + input.value + " tersimpan.");
    else showToast(result.message || "Presensi gagal disimpan.", true);
  } catch (error) {
    showToast("Koneksi gagal saat menyimpan presensi.", true);
  } finally {
    input.disabled = false;
    if (button) { button.disabled = false; button.textContent = oldLabel || "Presensi"; }
  }
}

window.openSetoran = function(student) {
  selectedStudent = student; byId("selected-student").textContent = student.nama; byId("selected-meta").textContent = `${getHalaqahName(student)} · Kelas ${student.kelas}`; byId("f-tanggal-setoran").value = getActiveDate(); byId("ujian-panel").classList.add("hidden"); byId("setoran-panel").classList.remove("hidden"); const sel = byId("f-tipe-setoran"); if (sel) { sel.value = "Al-Quran"; sel.dispatchEvent(new Event("change")); } byId("setoran-panel").scrollIntoView({behavior: "smooth", block: "start"}); if (typeof window.renderPanelRiwayat === 'function') window.renderPanelRiwayat(student);
};
function openUjian(student) { selectedStudent = student; byId("ujian-selected-student").textContent = student.nama; byId("ujian-selected-meta").textContent = `${getHalaqahName(student)} · Kelas ${student.kelas}`; byId("u-tanggal").value = getActiveDate(); byId("setoran-panel").classList.add("hidden"); byId("ujian-panel").classList.remove("hidden"); byId("ujian-panel").scrollIntoView({behavior: "smooth", block: "start"}); }

// JUZ & SURAH
const JUZ_MAPPING = {1:[["Al-Fatihah",1,7],["Al-Baqarah",1,141]],2:[["Al-Baqarah",142,252]],3:[["Al-Baqarah",253,286],["Ali Imran",1,92]],4:[["Ali Imran",93,200],["An-Nisa",1,23]],5:[["An-Nisa",24,147]],6:[["An-Nisa",148,176],["Al-Ma'idah",1,81]],7:[["Al-Ma'idah",82,120],["Al-An'am",1,110]],8:[["Al-An'am",111,165],["Al-A'raf",1,87]],9:[["Al-A'raf",88,206],["Al-Anfal",1,40]],10:[["Al-Anfal",41,75],["At-Taubah",1,92]],11:[["At-Taubah",93,129],["Yunus",1,109],["Hud",1,5]],12:[["Hud",6,123],["Yusuf",1,52]],13:[["Yusuf",53,111],["Ar-Ra'd",1,43],["Ibrahim",1,52]],14:[["Al-Hijr",1,99],["An-Nahl",1,128]],15:[["Al-Isra",1,111],["Al-Kahf",1,74]],16:[["Al-Kahf",75,110],["Maryam",1,98],["Taha",1,135]],17:[["Al-Anbiya",1,112],["Al-Hajj",1,78]],18:[["Al-Mu'minun",1,118],["An-Nur",1,64],["Al-Furqan",1,20]],19:[["Al-Furqan",21,77],["Asy-Syu'ara",1,227],["An-Naml",1,55]],20:[["An-Naml",56,93],["Al-Qasas",1,88],["Al-Ankabut",1,45]],21:[["Al-Ankabut",46,69],["Ar-Rum",1,60],["Luqman",1,34],["As-Sajdah",1,30],["Al-Ahzab",1,30]],22:[["Al-Ahzab",31,73],["Saba'",1,54],["Fatir",1,45],["Yasin",1,27]],23:[["Yasin",28,83],["As-Saffat",1,182],["Sad",1,88],["Az-Zumar",1,31]],24:[["Az-Zumar",32,75],["Ghafir",1,85],["Fussilat",1,46]],25:[["Fussilat",47,54],["Asy-Syura",1,53],["Az-Zukhruf",1,89],["Ad-Dukhan",1,59],["Al-Jasiyah",1,37]],26:[["Al-Ahqaf",1,35],["Muhammad",1,38],["Al-Fath",1,29],["Al-Hujurat",1,18],["Qaf",1,45],["Adz-Dzariyat",1,30]],27:[["Adz-Dzariyat",31,60],["At-Tur",1,49],["An-Najm",1,62],["Al-Qamar",1,55],["Ar-Rahman",1,78],["Al-Waqi'ah",1,96],["Al-Hadid",1,29]],28:[["Al-Mujadilah",1,22],["Al-Hasyr",1,24],["Al-Mumtahanah",1,13],["As-Saff",1,14],["Al-Jumu'ah",1,11],["Al-Munafiqun",1,11],["At-Taghabun",1,18],["At-Talaq",1,12],["At-Tahrim",1,12]],29:[["Al-Mulk",1,30],["Al-Qalam",1,52],["Al-Haqqah",1,52],["Al-Ma'arij",1,44],["Nuh",1,28],["Al-Jinn",1,28],["Al-Muzzammil",1,20],["Al-Mudassir",1,56],["Al-Qiyamah",1,40],["Al-Insan",1,31],["Al-Mursalat",1,50]],30:[["An-Naba",1,40],["An-Nazi'at",1,46],["'Abasa",1,42],["At-Takwir",1,29],["Al-Infitar",1,19],["Al-Mutaffifin",1,36],["Al-Insyigaq",1,25],["Al-Buruj",1,22],["At-Tariq",1,17],["Al-A'la",1,19],["Al-Ghasyiyah",1,26],["Al-Fajr",1,30],["Al-Balad",1,20],["Asy-Syams",1,15],["Al-Lail",1,21],["Ad-Duha",1,11],["Asy-Syarh",1,8],["At-Tin",1,8],["Al-'Alaq",1,19],["Al-Qadr",1,5],["Al-Bayyinah",1,8],["Al-Zalzalah",1,8],["Al-'Adiyat",1,11],["Al-Qari'ah",1,11],["At-Takasur",1,8],["Al-'Asr",1,3],["Al-Humazah",1,9],["Al-Fil",1,5],["Quraisy",1,4],["Al-Ma'un",1,7],["Al-Kausar",1,3],["Al-Kafirun",1,6],["An-Nasr",1,3],["Al-Lahab",1,5],["Al-Ikhlas",1,4],["Al-Falaq",1,5],["An-Nas",1,6]]};
const IQRA_PAGES = {"Iqra Jilid 1":32,"Iqra Jilid 2":32,"Iqra Jilid 3":34,"Iqra Jilid 4":32,"Iqra Jilid 5":32,"Iqra Jilid 6":32};

function populateJuz() { clearSelect(byId("f-juz"), "-- Pilih Juz --"); for (let j = 30; j >= 1; j--) option(byId("f-juz"), String(j), `Juz ${j}`); }
function populateSurah() { const j = Number(byId("f-juz").value); const sel = byId("f-surah"); clearSelect(sel, "-- Pilih Surah --"); (JUZ_MAPPING[j] || []).forEach(item => option(sel, item[0], `${item[0]} (Ayat ${item[1]}-${item[2]})`)); sel.disabled = !j; clearSelect(byId("f-ayat"), "-- Pilih Ayat --"); byId("f-ayat").disabled = true; }
function populateAyat() { const j = Number(byId("f-juz").value); const s = byId("f-surah").value; const sel = byId("f-ayat"); clearSelect(sel, "-- Pilih Ayat --"); const f = (JUZ_MAPPING[j] || []).find(i => i[0] === s); if (!f) { sel.disabled = true; return; } for (let a = f[1]; a <= f[2]; a++) option(sel, String(a), `Ayat ${a}`); sel.disabled = false; }
function populateBaris() { clearSelect(byId("f-baris"), "-- Pilih --"); for (let i = 1; i <= 15; i++) option(byId("f-baris"), String(i), `${i} baris`); option(byId("f-baris"), "custom", "Custom"); }
function populateIqraHalaman() { const j = byId("f-iqra").value; const sel = byId("f-halaman-iqra"); clearSelect(sel, "-- Pilih Halaman --"); if (!j) { sel.disabled = true; return; } const max = IQRA_PAGES[j] || 32; for (let p = 1; p <= max; p++) option(sel, String(p), `Halaman ${p}`); sel.disabled = false; }
function setupTipeSetoranToggle() { const sel = byId("f-tipe-setoran"); if (!sel) return; sel.addEventListener("change", () => { const isIqra = sel.value === "Iqra"; byId("kat-quran-wrapper").classList.toggle("hidden", isIqra); byId("juz-wrapper").classList.toggle("hidden", isIqra); byId("quran-location-fields").classList.toggle("hidden", isIqra); byId("f-juz").required = !isIqra; byId("f-surah").required = !isIqra; byId("f-ayat").required = !isIqra; byId("iqra-wrapper").classList.toggle("hidden", !isIqra); byId("iqra-location-fields").classList.toggle("hidden", !isIqra); byId("f-iqra").required = isIqra; byId("f-halaman-iqra").required = isIqra; if (isIqra) populateIqraHalaman(); }); if (byId("f-iqra")) byId("f-iqra").addEventListener("change", populateIqraHalaman); }

const isDuplicate = row => activityRecords().some(r => {
  const sameStudent = row.santri_id && r.santri_id
    ? String(row.santri_id) === String(r.santri_id)
    : normalizeStudentKey(r.nama_santri) === normalizeStudentKey(row.nama_santri) &&
      r.halaqah === row.halaqah && r.kelas === row.kelas;
  return sameStudent && r.tipe === row.tipe && dateKey(r.tanggal) === dateKey(row.tanggal) &&
    r.juz === row.juz && r.surah === row.surah && r.ayat === row.ayat &&
    r.kehadiran === row.kehadiran && r.jumlah_baris === row.jumlah_baris;
});

async function renderCharts(hadir, sakit, izin, alfa, belumDiisi, lancar, perbaikan, diulang, dataUjian) {
  await ensureChartLoaded();
  if (typeof Chart === 'undefined') return;
  const ctxAtt = byId('attendanceChart');
  if (ctxAtt) {
    if (attendanceChart) attendanceChart.destroy();
    attendanceChart = new Chart(ctxAtt, {
      type: 'doughnut',
      data: {
        labels: ['Hadir', 'Izin', 'Sakit', 'Alfa', 'Belum Diisi'],
        datasets: [{ data: [hadir, izin, sakit, alfa, belumDiisi],
          backgroundColor: ['#20744e', '#d97706', '#eab308', '#a24c38', '#a8a29e'] }]
      },
      options: { responsive: true, maintainAspectRatio: false,
        plugins: { legend: { position: 'right', labels: { boxWidth: 12, font: { size: 11 } } } },
        cutout: '70%' }
    });
  }
  const ctxSet = byId('setoranChart');
  if (ctxSet) {
    if (setoranChart) setoranChart.destroy();
    setoranChart = new Chart(ctxSet, {
      type: 'bar',
      data: { labels: ['Lancar', 'Perbaikan', 'Diulang'],
        datasets: [{ label: 'Jumlah', data: [lancar, perbaikan, diulang],
          backgroundColor: ['#1f6f54', '#f59e0b', '#ef4444'], borderRadius: 4 }] },
      options: { responsive: true, maintainAspectRatio: false,
        plugins: { legend: { display: false } },
        scales: { x: { grid: { display: false } }, y: { beginAtZero: true, ticks: { stepSize: 1 } } } }
    });
  }
  const ctxUjian = byId('ujianChart');
  if (ctxUjian) {
    if (ujianChart) ujianChart.destroy();
    let uM = 0, uJJ = 0, uJ = 0, uMq = 0, uR = 0;
    (dataUjian || []).forEach(r => {
      if (r.status === "Mumtaaz") uM++;
      else if (r.status === "Jayyid Jiddan") uJJ++;
      else if (r.status === "Jayyid") uJ++;
      else if (r.status === "Maqbuul") uMq++;
      else if (r.status === "Roosib") uR++;
    });
    ujianChart = new Chart(ctxUjian, {
      type: 'doughnut',
      data: { labels: ['Mumtaaz', 'Jayyid Jiddan', 'Jayyid', 'Maqbuul', 'Roosib'],
        datasets: [{ data: [uM, uJJ, uJ, uMq, uR],
          backgroundColor: ['#047857', '#059669', '#34d399', '#fbbf24', '#ef4444'] }] },
      options: { responsive: true, maintainAspectRatio: false,
        plugins: { legend: { position: 'right', labels: { boxWidth: 12, font: { size: 11 } } } },
        cutout: '60%' }
    });
  }
}

function updateDashboardConnectionStatus() {
  const online = typeof navigator === "undefined" ? true : !!navigator.onLine;
  const badge = byId("dash-connection-status");
  const dot = byId("dash-connection-dot");
  const label = byId("dash-connection-label");
  if (badge && dot && label) {
    label.textContent = online ? "Online" : "Offline";
    badge.className = online
      ? "inline-flex items-center gap-2 bg-[#26372d] rounded-full px-3 py-2 text-xs font-semibold text-emerald-200"
      : "inline-flex items-center gap-2 bg-rose-950/70 rounded-full px-3 py-2 text-xs font-semibold text-rose-200";
    dot.className = online ? "w-2 h-2 rounded-full bg-emerald-400" : "w-2 h-2 rounded-full bg-rose-400";
  }
  const inputBadge = byId("input-connection-status");
  if (inputBadge) {
    inputBadge.className = online
      ? "inline-flex items-center gap-1.5 rounded-full bg-emerald-50 text-emerald-800 px-2.5 py-1 text-xs font-semibold"
      : "inline-flex items-center gap-1.5 rounded-full bg-rose-50 text-rose-800 px-2.5 py-1 text-xs font-semibold";
    const dotEl = inputBadge.querySelector("span:first-child");
    const labelEl = inputBadge.querySelector(".connection-label");
    if (dotEl) dotEl.className = online ? "w-2 h-2 rounded-full bg-emerald-500" : "w-2 h-2 rounded-full bg-rose-500";
    if (labelEl) labelEl.textContent = online ? "Online" : "Offline";
  }
}
window.addEventListener("online", updateDashboardConnectionStatus);
window.addEventListener("offline", updateDashboardConnectionStatus);

function renderDashboardFollowups(items) {
  const list = byId("dash-followup-list");
  const count = byId("dash-followup-count");
  if (!list) return;
  list.innerHTML = "";
  if (count) count.textContent = items.length + " santri";
  if (!items.length) {
    list.innerHTML = '<p class="text-sm text-emerald-700 py-3">Semua santri pada filter ini sudah memiliki catatan hari ini.</p>';
    return;
  }
  const showAll = !!window.dashboardFollowupsShowAll;
  const visibleItems = showAll ? items : items.slice(0, 6);
  visibleItems.forEach(item => {
    const row = document.createElement("div");
    row.className = "flex items-center justify-between gap-3 border-b border-stone-100 py-3 last:border-0";
    const detail = document.createElement("div");
    detail.className = "min-w-0";
    const name = document.createElement("p");
    name.className = "font-semibold text-sm text-stone-800 truncate";
    name.textContent = item.nama;
    const meta = document.createElement("p");
    meta.className = "text-xs text-stone-500 mt-0.5";
    meta.textContent = (item.kelas || "-") + " · " + (item.halaqah || "-") +
      (item.attendance ? " · Presensi " + item.attendance : " · Belum diisi");
    detail.append(name, meta);
    const action = document.createElement("button");
    action.type = "button";
    action.className = "btn-outline text-xs px-3 shrink-0";
    action.textContent = "Input";
    action.addEventListener("click", () => {
      byId("nav-input")?.click();
      setTimeout(() => {
        if (typeof window.openQuickInputForStudent === 'function') {
          window.openQuickInputForStudent(item.student);
        } else if (window.openSetoran) {
          window.openSetoran(item.student);
        }
      }, 140);
    });
    row.append(detail, action);
    list.appendChild(row);
  });
  if (items.length > 6) {
    const toggle = document.createElement("button");
    toggle.type = "button";
    toggle.className = "btn-outline w-full text-sm mt-2";
    toggle.textContent = showAll ? "Tampilkan lebih sedikit" : "Lihat semua " + items.length + " santri";
    toggle.addEventListener("click", () => {
      window.dashboardFollowupsShowAll = !showAll;
      renderDashboardFollowups(items);
    });
    list.appendChild(toggle);
  }
}

function renderStats() {
  const students = filteredStudents();
  const targetDate = getActiveDate();
  const dailyIndex = buildDailyActivityIndex_(activityRecords(), targetDate);
  const stats = {
    hadir: 0, sakit: 0, izin: 0, alfa: 0, belumDiisi: 0,
    sudahSetor: 0, lancar: 0, perbaikan: 0, diulang: 0, totalBaris: 0
  };
  const followups = [];

  students.forEach(student => {
    const records = dailyRecordsForStudent_(dailyIndex, student);
    const setoranList = records.filter(r => r.tipe === "setoran_kehadiran");
    const attendanceList = records.filter(r => r.tipe === "kehadiran");
    const attendance = setoranList.length
      ? "Hadir"
      : String(attendanceList.length ? attendanceList[attendanceList.length - 1].kehadiran || "" : "");

    if (setoranList.length) {
      stats.hadir++;
      stats.sudahSetor++;
      setoranList.forEach(record => {
        if (record.status === "Lancar") stats.lancar++;
        else if (record.status === "Perlu Perbaikan") stats.perbaikan++;
        else if (record.status === "Diulang") stats.diulang++;
        if (parseCat(record.evaluasi) === "Sabaq") {
          stats.totalBaris += Number(record.jumlah_baris) || 0;
        }
      });
    } else if (attendance === "Sakit") stats.sakit++;
    else if (attendance === "Izin") stats.izin++;
    else if (attendance === "Alfa") stats.alfa++;
    else if (attendance === "Hadir") stats.hadir++;
    else stats.belumDiisi++;

    if (!setoranList.length && !["Alfa", "Izin", "Sakit"].includes(attendance)) {
      followups.push({ student, nama: student.nama, kelas: student.kelas,
        halaqah: getHalaqahName(student), attendance: attendance });
    }
  });

  const selectedStudentIds = new Set(students.map(s => String(s.id || "")).filter(Boolean));
  const allUjian = (window.records || []).filter(r => {
    if (r.tipe !== "ujian_semester") return false;
    if (r.santri_id) return selectedStudentIds.has(String(r.santri_id));
    return students.some(s => recordBelongsToStudent(r, s));
  });
  stats.alfaIzinSakit = stats.alfa + stats.izin + stats.sakit;
  const progress = students.length ? Math.round(stats.sudahSetor / students.length * 100) : 0;
  window.dashboardStats = Object.assign({}, stats, { ujian: allUjian });

  if (byId("stat-santri")) byId("stat-santri").textContent = students.length;
  if (byId("stat-hadir")) byId("stat-hadir").textContent = stats.sudahSetor;
  if (byId("stat-belum-setor")) byId("stat-belum-setor").textContent = Math.max(0, students.length - stats.sudahSetor);
  if (byId("stat-alfa-izin-sakit")) byId("stat-alfa-izin-sakit").textContent = stats.alfaIzinSakit;
  if (byId("stat-alfa-izin-sakit-detail")) byId("stat-alfa-izin-sakit-detail").textContent =
    'Alfa ' + stats.alfa + ' · Izin ' + stats.izin + ' · Sakit ' + stats.sakit;
  if (byId("stat-progres")) byId("stat-progres").textContent = progress + "%";
  if (byId("stat-baris")) byId("stat-baris").textContent = stats.totalBaris;
  if (byId("dash-date")) byId("dash-date").textContent = new Date(targetDate + "T12:00:00").toLocaleDateString("id-ID", {
    weekday: "long", day: "numeric", month: "long", year: "numeric"
  });
  updateDashboardConnectionStatus();
  if (byId("dash-greeting-user")) {
    byId("dash-greeting-user").textContent =
      (window.currentUser && window.currentUser.role === "Guru" ? "Assalamu'alaikum, " : "Assalamu'alaikum, Admin ") +
      (window.currentUser && window.currentUser.username || "");
  }
  renderDashboardFollowups(followups);
  if (byId("dash-analitik") && !byId("dash-analitik").classList.contains("hidden")) {
    renderCharts(stats.hadir, stats.sakit, stats.izin, stats.alfa, stats.belumDiisi,
      stats.lancar, stats.perbaikan, stats.diulang, allUjian);
  }
}

function renderProgressionChart() {
  if (typeof Chart === 'undefined') return; const h = byId("prog-halaqah").value, k = byId("prog-kelas").value, n = byId("prog-nama").value; const start = byId("prog-start").value, end = byId("prog-end").value; const programFilter = byId("f-program") ? byId("f-program").value : ""; const acts = activityRecords().filter(r => r.tipe === "setoran_kehadiran");
  const filteredActs = acts.filter(r => {
    const d = dateKey(r.tanggal);
    const currentStudent = findActiveStudentForRecord(r);
    const recordKey = currentStudent
      ? studentIdentityKey(currentStudent)
      : "name:" + normalizeStudentKey(r.nama_santri);
    const currentHall = currentStudent ? getHalaqahName(currentStudent) : r.halaqah;
    const currentClass = currentStudent ? currentStudent.kelas : r.kelas;
    return matchesProgramSelection_(getRecordProgram_(r), programFilter) &&
      (!h || currentHall === h) && (!k || currentClass === k) &&
      (!n || recordKey === n) && (!start || d >= start) && (!end || d <= end);
  }).sort((a, b) => new Date(a.tanggal) - new Date(b.tanggal));
  if (filteredActs.length === 0) { byId("progressionChart").classList.add("hidden"); byId("prog-empty").classList.remove("hidden"); return; }
  byId("progressionChart").classList.remove("hidden"); byId("prog-empty").classList.add("hidden"); const dateMap = new Map();
  filteredActs.forEach(r => { const d = dateKey(r.tanggal); const cat = parseCat(r.evaluasi); const baris = Number(r.jumlah_baris) || 0; if (!dateMap.has(d)) dateMap.set(d, { sabaq: 0, sabqi: 0, manzil: 0 }); const obj = dateMap.get(d); if (cat === "Sabaq") obj.sabaq += baris; else if(cat === "Sabqi") obj.sabqi += baris; else obj.manzil += baris; });
  const labels = Array.from(dateMap.keys()).map(d => new Date(d).toLocaleDateString("id-ID", {day: '2-digit', month: 'short'})); 
  const sabaqData = Array.from(dateMap.values()).map(v => v.sabaq); 
  const sabqiData = Array.from(dateMap.values()).map(v => v.sabqi);
  const manzilData = Array.from(dateMap.values()).map(v => v.manzil);
  const ctx = byId('progressionChart'); if (progressionChart) progressionChart.destroy();
  progressionChart = new Chart(ctx, { 
    type: 'line', 
    data: { 
      labels, 
      datasets: [ 
        { label: 'Sabaq (Baru)', data: sabaqData, borderColor: '#1f6f54', backgroundColor: 'rgba(31,111,84,0.1)', fill: true, tension: 0.3 },
        { label: 'Sabqi (Mengulang)', data: sabqiData, borderColor: '#eab308', backgroundColor: 'rgba(234,179,8,0.1)', fill: true, tension: 0.3 },
        { label: 'Manzil (Lama)', data: manzilData, borderColor: '#4f46e5', backgroundColor: 'rgba(79,70,229,0.1)', fill: true, tension: 0.3 }
      ] 
    }, 
    options: { responsive: true, maintainAspectRatio: false, plugins: { legend: { position: 'top' } }, scales: { y: { beginAtZero: true } } } 
  });
}

function renderLeaderboard() {
  const jenjangFilter = byId("leaderboard-jenjang").value; const programFilter = byId("f-program") ? byId("f-program").value : ""; const h = byId("leaderboard-halaqah").value, k = byId("leaderboard-kelas").value; const start = byId("leaderboard-start").value, end = byId("leaderboard-end").value; const list = byId("leaderboard-list"); list.innerHTML = ""; currentLeaderboardData = []; const activeStudentNames = new Set(studentList().map(s => normalizeStudentKey(s.nama)));
  const mutatedStudents = new Set((window.records || []).filter(r => r.tipe === "mutasi_tahfidz").map(r => r.santri_id ? "id:" + r.santri_id : "name:" + normalizeStudentKey(r.nama_santri)));
  if (activeLeaderboardTab === "kandidat") {
    byId("add-kandidat-btn").classList.remove("hidden"); byId("filter-start-wrap").classList.add("hidden"); byId("filter-end-wrap").classList.add("hidden"); byId("filter-jenjang-wrap").classList.add("hidden");
    const kDatas = (window.records || []).filter(r => r.tipe === "kandidat_tes" && (!h || r.halaqah === h) && (!k || r.kelas === k)).sort((a, b) => new Date(b.tanggal) - new Date(a.tanggal)); byId("leaderboard-empty").classList.toggle("hidden", kDatas.length > 0);
    kDatas.forEach(item => { const node = byId("kandidat-item-template").content.cloneNode(true); node.querySelector(".kandidat-name").textContent = item.nama_santri; node.querySelector(".kandidat-meta").textContent = `${item.halaqah} · Kelas ${item.kelas}`; node.querySelector(".kandidat-note").textContent = item.evaluasi || ""; node.querySelector(".delete-kandidat").addEventListener("click", e => deleteActivity(item, e.currentTarget)); list.appendChild(node); });
  } else {
    byId("add-kandidat-btn").classList.add("hidden"); byId("filter-start-wrap").classList.remove("hidden"); byId("filter-end-wrap").classList.remove("hidden"); byId("filter-jenjang-wrap").classList.remove("hidden");
    if (activeLeaderboardTab === "quran") { const map = new Map(); activityRecords().filter(r => !!findActiveStudentForRecord(r) && r.tipe === "setoran_kehadiran" && matchesProgramSelection_(getRecordProgram_(r), programFilter) && parseCat(r.evaluasi) === "Sabaq" && r.surah && !r.juz?.startsWith("Iqra") && (!start || dateKey(r.tanggal) >= start) && (!end || dateKey(r.tanggal) <= end)).forEach(r => { const student = findActiveStudentForRecord(r); if (!student) return; const curH = getHalaqahName(student); const curK = student.kelas; if (h && curH !== h) return; if (k && curK !== k) return; if (jenjangFilter && getJenjang(curK) !== jenjangFilter) return; const key = studentIdentityKey(student); const c = map.get(key) || {nama: student.nama, halaqah: curH, kelas: curK, baris: 0, setoran: 0}; c.baris += Number(r.jumlah_baris) || 0; c.setoran += 1; map.set(key, c); }); const ranking = [...map.values()].sort((a, b) => b.baris - a.baris || b.setoran - a.setoran).slice(0, 12); byId("leaderboard-empty").classList.toggle("hidden", ranking.length > 0); ranking.forEach((item, i) => { const node = byId("leaderboard-item-template").content.cloneNode(true); const rank = node.querySelector(".rank-number"); rank.textContent = i + 1; rank.style.cssText = i === 0 ? "background:#f7df91;color:#785211" : i === 1 ? "background:#e7e7e7;color:#555" : i === 2 ? "background:#f0d4b9;color:#83451b" : "background:#e7f0ea;color:#1f6f54"; node.querySelector(".leader-name").textContent = item.nama; node.querySelector(".leader-meta").textContent = `${item.halaqah} · Kls ${item.kelas}`; node.querySelector(".leader-lines").textContent = item.baris; node.querySelector(".leader-sub").textContent = "baris"; list.appendChild(node); currentLeaderboardData.push({...item, rank: i + 1, type: 'quran'}); });
    } else if (activeLeaderboardTab === "iqra") { const map = new Map(); activityRecords().filter(r => !!findActiveStudentForRecord(r) && matchesProgramSelection_(getRecordProgram_(r), programFilter) && !mutatedStudents.has(r.santri_id ? "id:" + r.santri_id : "name:" + normalizeStudentKey(r.nama_santri)) && r.tipe === "setoran_kehadiran" && r.juz && r.juz.startsWith("Iqra") && (!start || dateKey(r.tanggal) >= start) && (!end || dateKey(r.tanggal) <= end)).forEach(r => { const student = findActiveStudentForRecord(r); if (!student) return; const curH = getHalaqahName(student); const curK = student.kelas; if (h && curH !== h) return; if (k && curK !== k) return; if (jenjangFilter && getJenjang(curK) !== jenjangFilter) return; const key = studentIdentityKey(student); const jn = parseInt(r.juz.replace("Iqra Jilid ", "")) || 1; const hn = parseInt(r.surah) || 1; const c = map.get(key) || {nama: student.nama, halaqah: curH, kelas: curK, maxJilid: 0, maxHalaman: 0}; if (jn > c.maxJilid) { c.maxJilid = jn; c.maxHalaman = hn; } else if (jn === c.maxJilid && hn > c.maxHalaman) { c.maxHalaman = hn; } map.set(key, c); }); const ranking = [...map.values()].sort((a, b) => b.maxJilid - a.maxJilid || b.maxHalaman - a.maxHalaman).slice(0, 12); byId("leaderboard-empty").classList.toggle("hidden", ranking.length > 0); ranking.forEach((item, i) => { const node = byId("leaderboard-item-template").content.cloneNode(true); const rank = node.querySelector(".rank-number"); rank.textContent = i + 1; rank.style.cssText = i === 0 ? "background:#f7df91;color:#785211" : i === 1 ? "background:#e7e7e7;color:#555" : i === 2 ? "background:#f0d4b9;color:#83451b" : "background:#e7f0ea;color:#1f6f54"; node.querySelector(".leader-name").textContent = item.nama; node.querySelector(".leader-meta").textContent = `${item.halaqah} · Kls ${item.kelas}`; node.querySelector(".leader-lines").textContent = `Jld ${item.maxJilid}`; node.querySelector(".leader-sub").textContent = `Hal ${item.maxHalaman}`; list.appendChild(node); currentLeaderboardData.push({...item, rank: i + 1, type: 'iqra'}); });
    } else if (activeLeaderboardTab === "ujian") { const map = new Map(); (window.records || []).filter(r => !!findActiveStudentForRecord(r) && r.tipe === "ujian_semester" && matchesProgramSelection_(getRecordProgram_(r), programFilter) && (!start || dateKey(r.tanggal) >= start) && (!end || dateKey(r.tanggal) <= end)).forEach(r => { const student = findActiveStudentForRecord(r); if (!student) return; const curH = getHalaqahName(student); const curK = student.kelas; if (h && curH !== h) return; if (k && curK !== k) return; if (jenjangFilter && getJenjang(curK) !== jenjangFilter) return; const key = studentIdentityKey(student); const score = parseInt(r.ayat) || 0; const c = map.get(key) || {nama: student.nama, halaqah: curH, kelas: curK, maxScore: 0, predicate: "", tipeUjian: ""}; if (score > c.maxScore) { c.maxScore = score; c.predicate = r.status; c.tipeUjian = r.surah; } map.set(key, c); }); const ranking = [...map.values()].sort((a, b) => b.maxScore - a.maxScore).slice(0, 12); byId("leaderboard-empty").classList.toggle("hidden", ranking.length > 0); ranking.forEach((item, i) => { const node = byId("leaderboard-item-template").content.cloneNode(true); const rank = node.querySelector(".rank-number"); rank.textContent = i + 1; rank.style.cssText = i === 0 ? "background:#f7df91;color:#785211" : i === 1 ? "background:#e7e7e7;color:#555" : i === 2 ? "background:#f0d4b9;color:#83451b" : "background:#e7f0ea;color:#1f6f54"; node.querySelector(".leader-name").textContent = item.nama; node.querySelector(".leader-meta").textContent = `${item.halaqah} · Kls ${item.kelas}`; node.querySelector(".leader-lines").textContent = item.maxScore; node.querySelector(".leader-sub").textContent = `${item.predicate} · ${item.tipeUjian}`; list.appendChild(node); currentLeaderboardData.push({...item, rank: i + 1, type: 'ujian'}); });
    } else if (activeLeaderboardTab === "wanted") {
      const targetDateStr = getActiveDate(); const targetDateObj = new Date(targetDateStr + "T12:00:00"); let earliestRecordDate = new Date(); if ((window.records || []).length > 0) { const times = (window.records || []).map(r => new Date(dateKey(r.tanggal) + "T12:00:00").getTime()).filter(t => !isNaN(t)); if (times.length > 0) earliestRecordDate = new Date(Math.min(...times)); } const map = new Map();
      activityRecords().filter(r => !!findActiveStudentForRecord(r) && r.tipe === "setoran_kehadiran").forEach(r => { const rDateStr = dateKey(r.tanggal); const student = findActiveStudentForRecord(r); const key = studentIdentityKey(student); if (rDateStr <= targetDateStr) { const curr = map.get(key); if (!curr || rDateStr > curr.lastDateStr) map.set(key, {lastDateStr: rDateStr, halaqah: r.halaqah, kelas: r.kelas}); } });
      const students = studentList().filter(s => { const hName = getHalaqahName(s); const program = typeof window.getHalaqahProgram === "function" ? window.getHalaqahProgram(s) : ""; if (program !== "Tahfidz") return false; return (!h || hName === h) && (!k || s.kelas === k) && (!jenjangFilter || getJenjang(s.kelas) === jenjangFilter); }); let wantedList = [];
      students.forEach(s => { const record = map.get(studentIdentityKey(s)); let diffDays = 0; if (record) { const lastD = new Date(record.lastDateStr + "T12:00:00"); diffDays = Math.floor((targetDateObj - lastD) / (1000 * 60 * 60 * 24)); } else { diffDays = Math.floor((targetDateObj - earliestRecordDate) / (1000 * 60 * 60 * 24)); if (diffDays < 0) diffDays = 0; } if (diffDays >= 5) wantedList.push({nama: s.nama, halaqah: getHalaqahName(s), kelas: s.kelas, daysMissed: diffDays}); });
      wantedList.sort((a, b) => b.daysMissed - a.daysMissed); byId("leaderboard-empty").classList.toggle("hidden", wantedList.length > 0);
      wantedList.slice(0, 16).forEach(item => { const node = byId("leaderboard-wanted-template").content.cloneNode(true); node.querySelector(".wanted-name").textContent = item.nama; node.querySelector(".wanted-meta").textContent = `${item.halaqah} · Kls ${item.kelas}`; const s = students.find(x => x.nama === item.nama); if (s && s.foto && s.foto.length > 100) { const img = node.querySelector(".wanted-photo"); img.src = s.foto; img.classList.remove("hidden"); node.querySelector(".wanted-placeholder").classList.add("hidden"); } node.querySelector(".wanted-days").textContent = `${item.daysMissed} HARI`; list.appendChild(node); currentLeaderboardData.push({...item, rank: "-", type: 'wanted'}); });
    }
  }

  // Render Hall of Fame (Top 3)
  const hofContainer = byId("hall-of-fame");
  if (hofContainer) {
    if (currentLeaderboardData.length > 0 && activeLeaderboardTab !== "kandidat") {
      hofContainer.classList.remove("hidden");
      const top3 = currentLeaderboardData.slice(0, 3);
      let hofHtml = "";
      top3.forEach((item, i) => {
        const rankClass = i === 0 ? "bg-yellow-50 border-yellow-400" : i === 1 ? "bg-slate-50 border-slate-400" : "bg-orange-50 border-orange-400";
        const medal = i === 0 ? "🥇" : i === 1 ? "🥈" : "🥉";
        let scoreText = "";
        if (item.type === "quran") scoreText = `${item.baris} baris`;
        else if (item.type === "iqra") scoreText = `Jilid ${item.maxJilid} Hal ${item.maxHalaman}`;
        else if (item.type === "ujian") scoreText = `Nilai ${item.maxScore}`;
        else if (item.type === "wanted") scoreText = `${item.daysMissed} Hari`;
        
        hofHtml += `
          <div class="canva-card rounded-xl p-4 flex flex-col items-center justify-center text-center border-t-4 ${rankClass} shadow-md transform hover:scale-105 transition-transform">
            <span class="text-4xl mb-2">${medal}</span>
            <p class="font-bold text-lg leading-tight text-stone-800">${esc(item.nama)}</p>
            <p class="text-xs text-stone-500 mt-1">${esc(item.halaqah)} · Kls ${esc(item.kelas)}</p>
            <p class="mt-3 text-sm font-bold text-[#1f6f54]">${esc(scoreText)}</p>
          </div>
        `;
      });
      hofContainer.innerHTML = hofHtml;
    } else {
      hofContainer.classList.add("hidden");
      hofContainer.innerHTML = "";
    }
  }

  if (window.lucide) lucide.createIcons();
}

let historyVisibleCount_ = 40;
function renderHistory() {
  const h = byId("riwayat-filter-halaqah").value, k = byId("riwayat-filter-kelas").value, n = byId("riwayat-filter-nama").value; const allLogs = (window.records || []).filter(r => r.tipe === "setoran_kehadiran" || r.tipe === "kehadiran" || r.tipe === "ujian_semester"); const filtered = allLogs.filter(r => (!h || r.halaqah === h) && (!k || r.kelas === k) && (!n || r.nama_santri === n)).sort((a, b) => new Date(b.tanggal) - new Date(a.tanggal)); const list = byId("riwayat-list"); list.innerHTML = ""; byId("riwayat-empty").classList.toggle("hidden", filtered.length > 0);
  filtered.slice(0, historyVisibleCount_).forEach(record => { const node = byId("history-row-template").content.cloneNode(true); node.querySelector(".history-name").textContent = record.nama_santri; const badge = node.querySelector(".history-badge"); const evNode = node.querySelector(".history-evaluation"); if (record.tipe === "setoran_kehadiran") { const cat = parseCat(record.evaluasi); const note = cleanEv(record.evaluasi); node.querySelector(".history-detail").textContent = `${record.halaqah} · Kls ${record.kelas} · Juz ${record.juz} · ${record.surah} : ${record.ayat} · ${record.jumlah_baris} baris`; if (note) { evNode.textContent = `Catatan: ${note}`; evNode.classList.remove("hidden"); } badge.textContent = cat; badge.style.cssText = cat === "Sabaq" ? "background:#dcefe3;color:#17633e" : cat === "Sabqi" ? "background:#fef3c7;color:#b45309" : "background:#e0e7ff;color:#3730a3"; } else if (record.tipe === "ujian_semester") { node.querySelector(".history-detail").textContent = `${record.halaqah} · Kls ${record.kelas} · ${record.surah}`; evNode.textContent = `${record.evaluasi} · Avg: ${record.ayat}`; evNode.classList.remove("hidden"); badge.textContent = record.status; badge.style.cssText = record.status.includes("Jayyid") || record.status === "Mumtaaz" ? "background:#fef3c7;color:#b45309" : "background:#fee2e2;color:#991b1b"; } else { node.querySelector(".history-detail").textContent = `${record.halaqah} · Kls ${record.kelas} · Presensi Harian`; badge.textContent = record.kehadiran; badge.style.cssText = record.kehadiran === "Hadir" ? "background:#dcefe3;color:#17633e" : record.kehadiran === "Izin" ? "background:#fff0cb;color:#8a6310" : "background:#f9ddda;color:#9c352a"; } node.querySelector(".history-date").textContent = new Date(record.tanggal).toLocaleDateString("id-ID", {day: "numeric", month: "short", year: "numeric"}); node.querySelector(".delete-record").addEventListener("click", e => deleteActivity(record, e.currentTarget)); list.appendChild(node); });

  const counter = byId("riwayat-count");
  if (counter) {
    counter.textContent = filtered.length
      ? "Menampilkan " + Math.min(historyVisibleCount_, filtered.length) + " dari " + filtered.length + " catatan."
      : "";
    counter.classList.toggle("hidden", filtered.length === 0);
  }
  if (filtered.length > historyVisibleCount_) {
    const more = document.createElement("button");
    more.type = "button";
    more.className = "btn-outline w-full text-sm mt-3";
    more.textContent = "Muat 40 Catatan Berikutnya";
    more.addEventListener("click", () => {
      historyVisibleCount_ += 40;
      renderHistory();
    });
    list.appendChild(more);
  }
}
function renderMutasi() {
  const list = byId("mutasi-list"); list.innerHTML = ""; 
  const activeStudentNames = new Set(studentList().map(s => s.nama)); 
  const mutasiData = (window.records || []).filter(r => r.tipe === "mutasi_tahfidz" && !!findActiveStudentForRecord(r)).sort((a, b) => new Date(b.tanggal) - new Date(a.tanggal)); 
  byId("mutasi-empty").classList.toggle("hidden", mutasiData.length > 0); 

  mutasiData.forEach(m => { 
    const node = byId("mutasi-item-template").content.cloneNode(true); 
    const nameEl = node.querySelector(".mutasi-name");
    const isSudahFoto = m.status === 'Sudah Foto';
    
    nameEl.innerHTML = esc(m.nama_santri) + `
      <button type="button" class="btn-toggle-foto ml-1.5 inline-flex items-center justify-center p-1 rounded hover:bg-stone-200 transition-colors" title="${isSudahFoto ? 'Klik untuk ubah ke Belum Foto' : 'Klik untuk ubah ke Sudah Foto'}">
        <i data-lucide="${isSudahFoto ? 'camera' : 'camera-off'}" class="${isSudahFoto ? 'text-emerald-600' : 'text-stone-400'}" style="width:14px;height:14px"></i>
      </button>
    `;

    node.querySelector(".mutasi-class").textContent = `Kelas ${m.kelas}`; 
    node.querySelector(".mutasi-date").textContent = new Date(m.tanggal).toLocaleDateString("id-ID", {day: "numeric", month: "short", year: "numeric"}); 
    node.querySelector(".mutasi-asal").textContent = `${m.halaqah} (${m.evaluasi})`; 
    node.querySelector(".mutasi-tujuan").textContent = `${m.juz} (${m.surah})`; 
    
    // Event listener untuk Toggle Foto
    node.querySelector(".btn-toggle-foto").addEventListener("click", async (e) => {
      e.preventDefault();
      const btn = e.currentTarget;
      btn.disabled = true;
      const newStatus = isSudahFoto ? 'Belum Foto' : 'Sudah Foto';
      
      const payload = {
        __backendId: m.__backendId,
        nama_santri: m.nama_santri,
        kelas: m.kelas,
        halaqah: m.halaqah,
        tanggal: m.tanggal,
        juz: m.juz,
        surah: m.surah,
        ayat: m.ayat,
        jumlah_baris: m.jumlah_baris,
        status: newStatus, // Mengubah status di sini
        evaluasi: m.evaluasi,
        tipe: m.tipe,
        kehadiran: m.kehadiran,
        user: window.currentUser.username
      };

      try {
        // Memanggil API updateRecord (pastikan ada di api.js)
        const fn = window.dataSdk.updateRecord || window.dataSdk.update;
        if (!fn) throw new Error("Fungsi update tidak ditemukan di api.js");
        
        const res = await fn(payload);
        if (res.isOk) {
          showToast(`Status diubah menjadi: ${newStatus}`);
          m.status = newStatus; // Update data lokal agar langsung berubah
          renderMutasi(); // Render ulang daftar
        } else {
          showToast(res.message || "Gagal mengubah status", true);
        }
      } catch(err) {
        showToast(err.message || "Koneksi gagal", true);
      } finally {
        btn.disabled = false;
      }
    });

    node.querySelector(".delete-mutasi").addEventListener("click", e => deleteActivity(m, e.currentTarget)); 
    list.appendChild(node); 
  }); 
}
function renderTeachers() {
  const list = byId("teacher-list");
  if (!list) return;
  list.innerHTML = "";
  const halls = halaqahList();

  if (!halls.length) {
    const state = String(window.RHS_DATA_LOAD_STATE || "idle");
    const error = String(window.RHS_DATA_LOAD_ERROR || "");
    const wrap = document.createElement("div");
    wrap.className = "col-span-full rounded-xl border border-amber-200 bg-amber-50 p-4 text-sm text-amber-900";
    const title = document.createElement("p");
    title.className = "font-bold";
    const message = document.createElement("p");
    message.className = "mt-1 text-xs leading-relaxed";

    if (state === "loading") {
      title.textContent = "Sedang memuat data Halaqah…";
      message.textContent = "Daftar Halaqah belum ditampilkan sampai data dari Google Sheets selesai dimuat.";
    } else if (state === "error") {
      title.textContent = "Data Halaqah gagal dimuat.";
      message.textContent = "Data di Google Sheets tidak dihapus. Periksa koneksi Google Apps Script, lalu coba muat ulang. " + error;
    } else if (state === "loaded") {
      title.textContent = "Belum ditemukan Halaqah aktif.";
      message.textContent = "Data berhasil dibaca, tetapi tidak ada baris Halaqah berstatus Aktif pada Master_Halaqah. Periksa kolom Status; Halaqah Nonaktif tidak ditampilkan di daftar ini.";
    } else {
      title.textContent = "Data Halaqah belum dimuat.";
      message.textContent = "Muat ulang data dari backend sebelum menambah atau mengubah Halaqah.";
    }

    wrap.appendChild(title);
    wrap.appendChild(message);

    if (state !== "loading" && window.dataSdk && typeof window.dataSdk.init === "function") {
      const retry = document.createElement("button");
      retry.type = "button";
      retry.className = "mt-3 rounded-lg bg-emerald-700 px-3 py-2 text-xs font-bold text-white disabled:opacity-60";
      retry.textContent = "Muat ulang data";
      retry.addEventListener("click", async () => {
        retry.disabled = true;
        retry.textContent = "Memuat…";
        const result = await window.dataSdk.init({
          onDataChanged() {
            if (typeof renderAll === "function") renderAll();
          }
        });
        if (!result || !result.isOk) {
          retry.disabled = false;
          retry.textContent = "Coba lagi";
        }
        renderTeachers();
      });
      wrap.appendChild(retry);
    }
    list.appendChild(wrap);
    return;
  }

  halls.forEach(h => {
    const node = byId("teacher-item-template").content.cloneNode(true);
    node.querySelector(".teacher-halaqah").textContent = h.nama;
    node.querySelector(".teacher-name").textContent = h.guru;
    node.querySelector(".edit-teacher").addEventListener("click", () => openProfileModal("teacher", h));
    node.querySelector(".delete-teacher").addEventListener("click", e => deleteTeacher(h, e.currentTarget));
    list.appendChild(node);
  });
}
function renderMonitorInputHalaqah() {
  const panel = byId("monitor-halaqah-panel");
  const body = byId("monitor-halaqah-body");
  const empty = byId("monitor-halaqah-empty");
  const periodLabel = byId("monitor-halaqah-period");
  const startInput = byId("monitor-halaqah-start");
  const endInput = byId("monitor-halaqah-end");
  if (!panel || !body || !empty) return;

  const halls = halaqahList();
  if (!halls.length) {
    panel.classList.add("hidden");
    return;
  }
  panel.classList.remove("hidden");

  if (startInput && !startInput.dataset.bound) {
    startInput.dataset.bound = "1";
    startInput.addEventListener("change", renderMonitorInputHalaqah);
  }
  if (endInput && !endInput.dataset.bound) {
    endInput.dataset.bound = "1";
    endInput.addEventListener("change", renderMonitorInputHalaqah);
  }
  const resetButton = byId("monitor-halaqah-reset");
  if (resetButton && !resetButton.dataset.bound) {
    resetButton.dataset.bound = "1";
    resetButton.addEventListener("click", () => {
      if (startInput) startInput.value = "";
      if (endInput) endInput.value = "";
      renderMonitorInputHalaqah();
    });
  }

  const start = startInput ? startInput.value : "";
  const end = endInput ? endInput.value : "";
  if (start && end && start > end) {
    empty.textContent = "Tanggal awal tidak boleh melewati tanggal akhir.";
    empty.classList.remove("hidden");
    body.innerHTML = "";
    if (periodLabel) periodLabel.textContent = "Rentang tanggal tidak valid";
    return;
  }

  if (periodLabel) {
    periodLabel.textContent = start || end
      ? (start || "Awal") + " — " + (end || "Sekarang")
      : "Seluruh riwayat";
  }

  const allowed = new Map(halls.map(hall => [normalizeStudentKey(hall.nama), hall]));
  const summary = new Map(halls.map(hall => [normalizeStudentKey(hall.nama), {
    nama: hall.nama, days: new Set(), count: 0, lastDate: ""
  }]));
  const allowedTypes = new Set(["setoran", "setoran_kehadiran", "ujian_semester"]);

  (window.records || []).forEach(record => {
    const type = String(record.tipe || "").trim().toLowerCase();
    if (!allowedTypes.has(type)) return;
    const date = dateKey(record.tanggal);
    if (!date || (start && date < start) || (end && date > end)) return;

    let hallName = String(record.halaqah || "").trim();
    if (!hallName && record.santri_id) {
      const student = findMasterStudentById(record.santri_id);
      if (student) hallName = getHalaqahName(student);
    }
    const key = normalizeStudentKey(hallName);
    const item = summary.get(key);
    if (!item || !allowed.has(key)) return;
    item.count++;
    item.days.add(date);
    if (!item.lastDate || date > item.lastDate) item.lastDate = date;
  });

  body.innerHTML = "";
  let totalCount = 0;
  summary.forEach(item => {
    totalCount += item.count;
    const tr = document.createElement("tr");
    tr.className = "border-b border-amber-100";
    const values = [
      item.nama,
      item.days.size,
      item.count,
      item.lastDate
        ? new Date(item.lastDate + "T12:00:00").toLocaleDateString("id-ID", {
            day: "2-digit", month: "short", year: "numeric"
          })
        : "Belum ada catatan"
    ];
    values.forEach((value, index) => {
      const td = document.createElement("td");
      td.className = "px-3 py-2 " + (index === 0 ? "font-semibold text-stone-800" : "text-center text-stone-600");
      td.textContent = String(value);
      tr.appendChild(td);
    });
    body.appendChild(tr);
  });
  empty.classList.toggle("hidden", totalCount > 0);
  if (totalCount === 0) empty.textContent = "Belum ada setoran atau ujian pada rentang tanggal ini.";
}

function renderRekapBulanan() {
  const list = byId("rekap-grid-list");
  const empty = byId("rekap-grid-empty");
  if (!list || !empty) return;

  list.innerHTML = "";
  const month = byId("rekap-bulan-input") ? byId("rekap-bulan-input").value : "";
  const hallFilter = byId("rekap-halaqah") ? byId("rekap-halaqah").value : "";
  const classFilter = byId("rekap-kelas") ? byId("rekap-kelas").value : "";
  const programFilter = byId("f-program") ? byId("f-program").value : "";
  if (!month) {
    empty.textContent = "Pilih bulan.";
    empty.classList.remove("hidden");
    return;
  }

  const students = studentList()
    .filter(student =>
      matchesProgramSelection_(getStudentProgram_(student), programFilter) &&
      (!hallFilter || getHalaqahName(student) === hallFilter) &&
      (!classFilter || student.kelas === classFilter)
    )
    .sort((a, b) => a.nama.localeCompare(b.nama, "id"));

  if (!students.length) {
    empty.textContent = "Tidak ada santri pada filter ini.";
    empty.classList.remove("hidden");
    return;
  }

  const sabaqHeader = byId("rekap-grid-sabaq-header");
  if (sabaqHeader) {
    sabaqHeader.textContent = programFilter === "Tahsin"
      ? "Catatan Iqra"
      : programFilter === "Tahfidz"
        ? "Sabaq (Baris)"
        : "Sabaq / Catatan Iqra";
  }
  document.querySelectorAll(".rekap-program-tahfidz-only").forEach(node => {
    node.classList.toggle("hidden", programFilter === "Tahsin");
  });

  const activities = activityRecords().filter(record =>
    record.tanggal && dateKey(record.tanggal).startsWith(month)
  );
  const activeNameCounts = new Map();
  (window.masterSantri || []).filter(student =>
    String(student.status || "Aktif") === "Aktif"
  ).forEach(student => {
    const key = normalizeStudentKey(student.nama);
    if (key) activeNameCounts.set(key, (activeNameCounts.get(key) || 0) + 1);
  });

  empty.classList.add("hidden");
  students.forEach((student, index) => {
    const program = getStudentProgram_(student);
    const studentId = String(student.id || "").trim();
    const studentNameKey = normalizeStudentKey(student.nama);
    const studentActivities = activities.filter(record => {
      const recordId = String(record.santri_id || "").trim();
      if (recordId) return !!studentId && recordId === studentId;

      const recordNameKey = normalizeStudentKey(record.nama_santri);
      if (!recordNameKey || recordNameKey !== studentNameKey) return false;
      // Legacy name-only records are matched only when the name is unique.
      if (activeNameCounts.get(recordNameKey) !== 1) return false;
      return !record.halaqah ||
        normalizeStudentKey(record.halaqah) === normalizeStudentKey(student.halaqah);
    });

    const daysMap = new Map();
    studentActivities.forEach(record => {
      const day = dateKey(record.tanggal);
      if (!daysMap.has(day)) daysMap.set(day, {
        status: "Alfa", sabaq: 0, sabqi: 0, manzil: 0, iqra: 0
      });
      const entry = daysMap.get(day);

      if (record.tipe === "setoran_kehadiran") {
        const snapshotProgram = getRecordProgram_(record);
        const isIqraRecord = String(record.juz || "").startsWith("Iqra");
        const belongsToProgram = snapshotProgram
          ? snapshotProgram === program
          : program === "Tahsin"
            ? isIqraRecord
            : program === "Tahfidz"
              ? !isIqraRecord
              : false;
        if (!belongsToProgram) return;

        entry.status = "Hadir";
        if (program === "Tahsin") {
          // Iqra is counted as learning records, not as Sabaq rows.
          entry.iqra += 1;
        } else if (program === "Tahfidz") {
          const category = parseCat(record.evaluasi);
          if (category === "Sabaq") entry.sabaq += Number(record.jumlah_baris) || 0;
          else if (category === "Sabqi") entry.sabqi += Number(record.jumlah_baris) || 0;
          else entry.manzil += Number(record.jumlah_baris) || 0;
        }
      } else if (record.tipe === "kehadiran" && entry.status !== "Hadir") {
        entry.status = record.kehadiran;
      }
    });

    let hadir = 0, sakit = 0, izin = 0, alfa = 0;
    let bSabaq = 0, bSabqi = 0, bManzil = 0, iqraCount = 0;
    daysMap.forEach(entry => {
      if (entry.status === "Hadir") hadir++;
      else if (entry.status === "Sakit") sakit++;
      else if (entry.status === "Izin") izin++;
      else if (entry.status === "Alfa") alfa++;
      bSabaq += entry.sabaq;
      bSabqi += entry.sabqi;
      bManzil += entry.manzil;
      iqraCount += entry.iqra;
    });

    const firstProgramMetric = program === "Tahsin"
      ? iqraCount
      : program === "Tahfidz"
        ? bSabaq
        : "";
    const secondProgramMetric = program === "Tahfidz" ? bSabqi : "";
    const thirdProgramMetric = program === "Tahfidz" ? bManzil : "";
    const tr = document.createElement("tr");
    tr.className = "border-b border-[#e4dccb] hover:bg-[#fcfaf5]";
    tr.innerHTML = `
      <td class="text-center px-3 py-2 border-r border-[#e4dccb] text-stone-500">${index + 1}</td>
      <td class="px-4 py-2 border-r border-[#e4dccb] font-semibold">${esc(student.nama)}</td>
      <td class="text-center px-3 py-2 border-r border-[#e4dccb] text-xs font-semibold">${esc(program || "Belum ditentukan")}</td>
      <td class="text-center px-2 py-2 border-r border-[#e4dccb] font-bold text-emerald-700">${hadir || "—"}</td>
      <td class="text-center px-2 py-2 border-r border-[#e4dccb] font-bold text-amber-600">${izin || "—"}</td>
      <td class="text-center px-2 py-2 border-r border-[#e4dccb] font-bold text-rose-600">${sakit || "—"}</td>
      <td class="text-center px-2 py-2 border-r border-[#e4dccb] font-bold text-pink-700">${alfa || "—"}</td>
      <td class="text-center px-4 py-2 border-r border-[#e4dccb] font-bold text-[#1f6f54]">${firstProgramMetric === "" ? "—" : firstProgramMetric || "—"}</td>
      <td class="rekap-program-tahfidz-only text-center px-4 py-2 border-r border-[#e4dccb] font-bold text-amber-600">${secondProgramMetric || "—"}</td>
      <td class="rekap-program-tahfidz-only text-center px-4 py-2 font-bold text-indigo-700">${thirdProgramMetric || "—"}</td>`;
    if (programFilter === "Tahsin") {
      const cells = tr.querySelectorAll(".rekap-program-tahfidz-only");
      cells.forEach(cell => cell.classList.add("hidden"));
    }
    list.appendChild(tr);
  });
}
function updateTipeUjianAdmin(record, tipeBaru, selectEl) {
  const tipeLama = String(record.surah || "");
  const pilihanTipe = ["UTS Tahfidz", "UAS Tahfidz", "UTS Tahsin/Iqra", "UAS Tahsin/Iqra"];

  if (!window.currentUser || window.currentUser.role !== "Admin") {
    selectEl.value = tipeLama;
    showToast("Hanya admin yang dapat mengubah tipe ujian.", true);
    return;
  }
  if (!record.__backendId || !pilihanTipe.includes(tipeLama) || !pilihanTipe.includes(tipeBaru)) {
    selectEl.value = tipeLama;
    showToast("Data atau tipe ujian tidak valid.", true);
    return;
  }
  if (tipeBaru === tipeLama) return;
  if (!confirm(`Ubah tipe ujian ${record.nama_santri} dari ${tipeLama} menjadi ${tipeBaru}?\n\nNilai, tanggal, dan catatan tidak akan diubah.`)) {
    selectEl.value = tipeLama;
    return;
  }

  selectEl.disabled = true;
  const jenisProgram = tipeBaru.includes("Tahsin/Iqra") ? "Tahsin" : "Tahfidz";
  const periode = tipeBaru.startsWith("UTS") ? "UTS" : "UAS";
  window.dataSdk.update({ ...record, surah: tipeBaru, jenis_program: jenisProgram, periode }, true)
    .then(async result => {
      if (!result || !result.isOk) throw new Error((result && result.message) || "Gagal menyimpan perubahan.");
      record.surah = tipeBaru;
      if (typeof refreshData === "function") await refreshData();
      renderRekapUjianGlobal();
      showToast(`Tipe ujian ${record.nama_santri} berhasil diubah menjadi ${tipeBaru}.`);
    })
    .catch(error => {
      selectEl.value = tipeLama;
      showToast(error.message || "Gagal mengubah tipe ujian.", true);
    })
    .finally(() => {
      if (selectEl.isConnected) selectEl.disabled = false;
    });
}

function renderRekapUjianGlobal() {
  const isGuru = !!(window.currentUser && window.currentUser.role === "Guru");
  const selectedHall = byId("rekap-ujian-halaqah") ? byId("rekap-ujian-halaqah").value : "";
  const h = selectedHall;
  const k = byId("rekap-ujian-kelas") ? byId("rekap-ujian-kelas").value : "";
  const programFilter = byId("f-program") ? byId("f-program").value : "";
  const allUjian = (window.records || []).filter(r =>
    String(r.tipe || "").trim().toLowerCase() === "ujian_semester"
  );

  const filtered = allUjian.map(record => {
    const student = findMasterStudentForRecord(record);
    return {
      record,
      student,
      halaqah: String(student?.halaqah || record.halaqah || "").trim(),
      kelas: String(student?.kelas || record.kelas || "").trim(),
      nama: student?.nama || record.nama_santri || "-"
    };
  }).filter(item =>
    (!isGuru || halaqahList().length > 0) &&
    matchesProgramSelection_(getRecordProgram_(item.record), programFilter) &&
    (!h || normalizeStudentKey(item.halaqah) === normalizeStudentKey(h)) &&
    (!k || normalizeStudentKey(item.kelas) === normalizeStudentKey(k))
  ).sort((a, b) =>
    new Date(b.record.tanggal) - new Date(a.record.tanggal) ||
    String(a.nama).localeCompare(String(b.nama), "id")
  );

  const list = byId("rekap-ujian-list");
  const empty = byId("rekap-ujian-empty");
  const count = byId("rekap-ujian-count");
  if (!list) return;

  list.innerHTML = "";
  if (empty) empty.classList.toggle("hidden", filtered.length > 0);
  if (count) {
    count.textContent = isGuru && halaqahList().length === 0
      ? "Akun Guru belum memiliki penugasan Halaqah."
      : "Menampilkan " + filtered.length + " catatan ujian" +
        (h || k ? " sesuai filter." : " dari seluruh Halaqah dan kelas.");
  }

  const isAdmin = !!(window.currentUser && window.currentUser.role === "Admin");

  filtered.forEach((item, i) => {
    const u = item.record;
    const programUjian = getRecordProgram_(u);
    const pilihanTipe = programUjian === "Tahsin"
      ? ["UTS Tahsin/Iqra", "UAS Tahsin/Iqra"]
      : ["UTS Tahfidz", "UAS Tahfidz"];
    const tr = document.createElement("tr");
    tr.className = "border-b border-amber-200/50 hover:bg-amber-50/20";
    let predClass = "text-indigo-700 bg-indigo-50";
    if (u.status === "Roosib" || u.status === "Maqbuul") predClass = "text-rose-700 bg-rose-50";
    else if (String(u.status || "").includes("Jayyid")) predClass = "text-emerald-700 bg-emerald-50";
    const parts = String(u.evaluasi || "").split("| Fashahah:");
    const fash = parts.length > 1 ? parts[1].trim() : "-";
    const tipeUjian = String(u.surah || u.jenis_ujian || u.tipe_ujian || u.exam_type || "-");

    tr.innerHTML = `
      <td class="text-center px-3 py-2 border-r border-amber-200/50 text-stone-500">${i + 1}</td>
      <td class="px-4 py-2 border-r border-amber-200/50 font-semibold">${esc(item.nama)}</td>
      <td class="text-center px-3 py-2 border-r border-amber-200/50 text-xs">${esc(item.halaqah || "-")}</td>
      <td class="text-center px-3 py-2 border-r border-amber-200/50 text-xs">${esc(u.jenis_program || "—")}</td>
      <td class="text-center px-3 py-2 border-r border-amber-200/50 text-xs">${esc(item.kelas || "-")}</td>
      <td class="text-center px-4 py-2 border-r border-amber-200/50 font-bold text-[#1f6f54] text-xs" data-column="tipe">${esc(tipeUjian)}</td>
      <td class="text-center px-3 py-2 border-r border-amber-200/50 text-xs text-stone-500">${u.tanggal ? new Date(u.tanggal).toLocaleDateString("id-ID", { day: "2-digit", month: "short", year: "numeric" }) : "-"}</td>
      <td class="text-center px-2 py-2 border-r border-amber-200/50 font-bold">${esc(u.juz || "—")}</td>
      <td class="text-center px-2 py-2 border-r border-amber-200/50 font-bold">${esc(u.jumlah_baris === "" || u.jumlah_baris == null ? "—" : u.jumlah_baris)}</td>
      <td class="text-center px-2 py-2 border-r border-amber-200/50 font-bold">${esc(fash || "—")}</td>
      <td class="text-center px-2 py-2 border-r border-amber-200/50 font-black text-lg">${esc(u.ayat || u.nilai || "—")}</td>
      <td class="text-center px-4 py-2 border-r border-amber-200/50 text-xs font-semibold">${esc(u.status_penilaian || (u.ayat === "" || u.ayat == null ? "Belum Dinilai" : "Sudah Dinilai"))}</td>
      <td class="text-center px-4 py-2"><span class="px-2 py-1 rounded text-[11px] font-bold uppercase tracking-wider ${predClass}">${esc(u.status || "—")}</span></td>`;

    if (isAdmin && pilihanTipe.includes(tipeUjian)) {
      const cell = tr.querySelector('[data-column="tipe"]');
      const select = document.createElement("select");
      select.className = "field-input !py-1 !px-2 text-xs font-bold min-w-[132px]";
      select.setAttribute("aria-label", `Ubah tipe ujian ${item.nama}`);
      pilihanTipe.forEach(tipe => {
        const optionEl = document.createElement("option");
        optionEl.value = tipe;
        optionEl.textContent = tipe;
        select.appendChild(optionEl);
      });
      select.value = tipeUjian;
      select.addEventListener("change", () => updateTipeUjianAdmin(u, select.value, select));
      cell.replaceChildren(select);
    }
    list.appendChild(tr);
  });
}

function populateAdminFilters() {
    const selH = byId("admin-filter-halaqah"); const selK = byId("admin-filter-kelas");
    if (!selH || !selK) return;
    const curH = selH.value; const curK = selK.value;
    clearSelect(selH, "Semua Halaqah"); halaqahList().forEach(h => option(selH, h.nama, h.nama)); if ([...selH.options].some(o => o.value === curH)) selH.value = curH;
    clearSelect(selK, "Semua Kelas"); let classes = []; if (window.masterKelas && window.masterKelas.length > 0) classes = window.masterKelas.map(k => k.nama); else classes = [...new Set(studentList().map(s => s.kelas).filter(Boolean))];
    classes.sort((a,b) => a.localeCompare(b, "id", {numeric: true})).forEach(c => option(selK, c, c)); if ([...selK.options].some(o => o.value === curK)) selK.value = curK;
}
function renderAdminStudents() {
    const list = byId("admin-student-list"); if (!list) return;
    const q = byId("admin-search-student") ? byId("admin-search-student").value.toLowerCase().trim() : "";
    const h = byId("admin-filter-halaqah") ? byId("admin-filter-halaqah").value : "";
    const k = byId("admin-filter-kelas") ? byId("admin-filter-kelas").value : "";
    const filtered = studentList().filter(s => (!q || s.nama.toLowerCase().includes(q)) && (!h || s.halaqah === h) && (!k || s.kelas === k));
    list.innerHTML = filtered.map((s, i) => `
        <tr class="border-b border-[#e4dccb] hover:bg-[#fcfaf5]">
            <td class="px-3 py-2 text-center border-r border-[#e4dccb]">${i+1}</td>
            <td class="px-4 py-2 border-r border-[#e4dccb] font-semibold">${esc(s.nama)}</td>
            <td class="px-3 py-2 text-center border-r border-[#e4dccb]">${esc(s.kelas)}</td>
            <td class="px-3 py-2 text-center border-r border-[#e4dccb]">${esc(s.halaqah)}</td>
            <td class="px-4 py-2 text-right">
                <button class="text-emerald-600 hover:text-emerald-800 font-bold text-xs" onclick="openProfileModal('student', masterSantri.find(x => x.id === '${s.id}'))">Edit</button>
                <button class="text-rose-600 hover:text-rose-800 font-bold text-xs ml-2" onclick="deleteStudent(masterSantri.find(x => x.id === '${s.id}'), this)">Hapus</button>
            </td>
        </tr>
    `).join('');
}
function renderAdminClasses() {
    const list = byId("admin-class-list"); if (!list) return;
    let classes = []; if (window.masterKelas && window.masterKelas.length > 0) classes = window.masterKelas.map(k => k.nama); else classes = [...new Set(studentList().map(s => s.kelas).filter(Boolean))];
    const studentCount = {}; studentList().forEach(s => { if (s.kelas) studentCount[s.kelas] = (studentCount[s.kelas] || 0) + 1; });
    list.innerHTML = classes.sort((a,b) => a.localeCompare(b, "id", {numeric: true})).map(c => `
        <div class="canva-card p-3 rounded-xl border border-stone-200 bg-white flex flex-col justify-between shadow-sm">
            <div class="text-center mb-2">
                <p class="font-bold text-xl text-emerald-700">${esc(c)}</p>
                <p class="text-xs text-stone-500 font-semibold">${studentCount[c] || 0} Santri</p>
            </div>
            <div class="flex justify-center gap-2 mt-2 pt-2 border-t border-stone-100">
                <button class="text-emerald-600 hover:text-emerald-800 text-xs font-bold" onclick="openKelasModal('${esc(c)}')">Edit</button>
                <button class="text-rose-600 hover:text-rose-800 text-xs font-bold" onclick="deleteKelasAdmin('${esc(c)}', ${studentCount[c] || 0})">Hapus</button>
            </div>
        </div>
    `).join('');
}
function renderAdminUsers() {
    const list = byId("admin-user-list"); if (!list) return;
    list.innerHTML = '<tr><td colspan="6" class="text-center py-4">Memuat data user...</td></tr>';
    window.dataSdk.getUsers().then(res => {
        if (res.isOk) {
            list.innerHTML = res.users.map((u, i) => `
                <tr class="border-b border-[#e4dccb] hover:bg-[#fcfaf5]">
                    <td class="px-3 py-2 text-center border-r border-[#e4dccb]">${i+1}</td>
                    <td class="px-4 py-2 border-r border-[#e4dccb] font-semibold">${esc(u.username)}</td>
                    <td class="px-3 py-2 text-center border-r border-[#e4dccb]">****</td>
                    <td class="px-3 py-2 text-center border-r border-[#e4dccb]">${esc(u.role)}</td>
                    <td class="px-3 py-2 text-center border-r border-[#e4dccb]">${esc(u.halaqah)}</td>
                    <td class="px-4 py-2 text-right">
                        <button class="text-emerald-600 hover:text-emerald-800 font-bold text-xs" onclick="openUserModal('${esc(u.username)}', '${esc(u.role)}', '${esc(u.halaqah)}')">Edit</button>
                        <button class="text-rose-600 hover:text-rose-800 font-bold text-xs ml-2" onclick="deleteUserAdmin('${esc(u.username)}', this)">Hapus</button>
                    </td>
                </tr>
            `).join('');
            if (res.users.length === 0) list.innerHTML = '<tr><td colspan="6" class="text-center py-4">Belum ada akun.</td></tr>';
        }
    }).catch(e => { list.innerHTML = '<tr><td colspan="6" class="text-center text-rose-500 py-4">Gagal memuat data.</td></tr>'; });
}

async function renderTeacherAccess() {
  const list = byId("teacher-access-list");
  const userSelect = byId("teacher-access-user");
  const hallSelect = byId("teacher-access-halaqah");
  const expiryInput = byId("teacher-access-expiry");
  if (!list || !userSelect || !hallSelect) return;

  try {
    const [userResult, accessResult] = await Promise.all([
      window.dataSdk.getUsers(),
      window.dataSdk.getTeacherAccess()
    ]);
    if (!userResult.isOk || !accessResult.isOk) {
      throw new Error((userResult && userResult.message) || (accessResult && accessResult.message) || "Gagal memuat akses.");
    }

    const currentUser = userSelect.value;
    clearSelect(userSelect, "Pilih Guru");
    (userResult.users || []).filter(user => user.role === "Guru")
      .sort((a, b) => a.username.localeCompare(b.username, "id"))
      .forEach(user => option(userSelect, user.username, user.username + " · " + (user.halaqah || "Belum ditugaskan")));
    if ([...userSelect.options].some(opt => opt.value === currentUser)) userSelect.value = currentUser;

    const currentHall = hallSelect.value;
    clearSelect(hallSelect, "Pilih Halaqah Tujuan");
    halaqahList().forEach(hall => option(hallSelect, hall.nama, hall.nama + " · " + hall.guru));
    if ([...hallSelect.options].some(opt => opt.value === currentHall)) hallSelect.value = currentHall;

    if (expiryInput && !expiryInput.value) {
      const defaultExpiry = new Date();
      defaultExpiry.setDate(defaultExpiry.getDate() + 7);
      expiryInput.value = [
        defaultExpiry.getFullYear(),
        String(defaultExpiry.getMonth() + 1).padStart(2, "0"),
        String(defaultExpiry.getDate()).padStart(2, "0")
      ].join("-");
      expiryInput.min = todayKey();
    }

    list.innerHTML = "";
    const grants = accessResult.grants || [];
    if (!grants.length) {
      list.innerHTML = '<tr><td colspan="5" class="text-center py-4 text-stone-500">Belum ada akses pengganti yang dicatat.</td></tr>';
      return;
    }
    grants.forEach(grant => {
      const tr = document.createElement("tr");
      tr.className = "border-b border-stone-100";
      const cells = [
        grant.username,
        grant.halaqah,
        grant.expiresAt ? new Date(grant.expiresAt).toLocaleString("id-ID") : "-",
        grant.status
      ];
      cells.forEach((value, index) => {
        const td = document.createElement("td");
        td.className = "px-3 py-2 text-sm " + (index === 3
          ? (grant.status === "Aktif" ? "font-semibold text-emerald-700" : "text-stone-500")
          : "text-stone-700");
        td.textContent = value || "-";
        tr.appendChild(td);
      });
      const actionCell = document.createElement("td");
      actionCell.className = "px-3 py-2 text-right";
      if (grant.status === "Aktif") {
        const revoke = document.createElement("button");
        revoke.type = "button";
        revoke.className = "btn-outline text-xs px-3 py-2 text-rose-700 border-rose-200";
        revoke.textContent = "Cabut Akses";
        revoke.addEventListener("click", async () => {
          if (!confirm("Cabut akses sementara " + grant.username + " ke " + grant.halaqah + "?")) return;
          revoke.disabled = true;
          const result = await window.dataSdk.revokeTeacherAccess({ id: grant.id });
          if (result.isOk) showToast("Akses sementara berhasil dicabut.");
          else showToast(result.message || "Gagal mencabut akses.", true);
          await renderTeacherAccess();
        });
        actionCell.appendChild(revoke);
      } else {
        actionCell.textContent = "-";
      }
      tr.appendChild(actionCell);
      list.appendChild(tr);
    });
  } catch (error) {
    list.innerHTML = '<tr><td colspan="5" class="text-center py-4 text-rose-600">Gagal memuat akses sementara: ' +
      esc(error.message || error) + '</td></tr>';
  }
}

let auditLogCache_ = null;
let auditLogVisibleCount_ = 50;

async function renderAuditLog(forceRefresh = false) {
  const list = byId("audit-log-list");
  if (!list) return;
  const moreWrap = byId("audit-log-more");
  list.innerHTML = '<tr><td colspan="4" class="text-center py-4">Memuat data...</td></tr>';
  try {
    if (forceRefresh || !Array.isArray(auditLogCache_)) {
      const result = await window.dataSdk.getAuditLogs();
      if (!result || !result.isOk) throw new Error(result && result.message || 'Gagal memuat audit log.');
      auditLogCache_ = Array.isArray(result.logs) ? result.logs : [];
      auditLogVisibleCount_ = 50;
    }

    const visible = auditLogCache_.slice(0, auditLogVisibleCount_);
    list.innerHTML = visible.map(log => `
      <tr class="border-b border-stone-100 hover:bg-stone-50">
        <td class="px-4 py-2 text-xs text-stone-500">${new Date(log.timestamp).toLocaleString("id-ID")}</td>
        <td class="px-4 py-2 font-semibold text-xs">${esc(log.user)}</td>
        <td class="px-4 py-2 text-xs"><span class="bg-blue-100 text-blue-700 px-2 py-1 rounded">${esc(log.action)}</span></td>
        <td class="px-4 py-2 text-xs text-stone-600">${esc(log.details)}</td>
      </tr>
    `).join('');

    if (!auditLogCache_.length) {
      list.innerHTML = '<tr><td colspan="4" class="text-center py-4">Belum ada log.</td></tr>';
      if (moreWrap) moreWrap.innerHTML = '';
      return;
    }

    if (moreWrap) {
      moreWrap.innerHTML = '';
      const info = document.createElement('p');
      info.className = 'text-xs text-stone-500';
      info.textContent = 'Menampilkan ' + visible.length + ' dari ' + auditLogCache_.length + ' catatan audit.';
      moreWrap.appendChild(info);
      if (visible.length < auditLogCache_.length) {
        const more = document.createElement('button');
        more.type = 'button';
        more.className = 'btn-outline w-full text-sm mt-2';
        more.textContent = 'Muat 50 Catatan Berikutnya';
        more.addEventListener('click', () => {
          auditLogVisibleCount_ += 50;
          renderAuditLog(false);
        });
        moreWrap.appendChild(more);
      }
    }
  } catch (error) {
    list.innerHTML = '<tr><td colspan="4" class="text-center text-rose-500 py-4">' +
      esc(error.message || 'Gagal memuat log.') + '</td></tr>';
    if (moreWrap) moreWrap.innerHTML = '';
  }
}

if (byId('refresh-audit-btn')) {
  byId('refresh-audit-btn').addEventListener('click', () => renderAuditLog(true));
}

let editingAgendaRecord_ = null;
let selectedAgendaRecord_ = null;

function showAgendaDetail_(record) {
  selectedAgendaRecord_ = record;
  if (!record || !byId('agenda-detail-modal')) return;
  byId('agenda-detail-title').textContent = record.nama_santri || 'Agenda Tahfidz';
  const date = dateKey(record.tanggal);
  byId('agenda-detail-date').textContent = date
    ? new Date(date + 'T12:00:00').toLocaleDateString('id-ID', {weekday:'long', day:'numeric', month:'long', year:'numeric'})
    : 'Tanggal tidak tersedia';
  byId('agenda-detail-description').textContent = record.evaluasi || 'Tidak ada keterangan tambahan.';
  byId('agenda-detail-modal').classList.remove('hidden');
}

function closeAgendaDetail_() {
  if (byId('agenda-detail-modal')) byId('agenda-detail-modal').classList.add('hidden');
  selectedAgendaRecord_ = null;
}

function editSelectedAgenda_() {
  const record = selectedAgendaRecord_;
  if (!record) return;
  editingAgendaRecord_ = record;
  byId('agenda-title').value = record.nama_santri || '';
  byId('agenda-start').value = dateKey(record.tanggal);
  byId('agenda-color').value = record.status || '#1f6f54';
  byId('agenda-desc').value = record.evaluasi || '';
  byId('agenda-form-title').textContent = 'Edit Agenda';
  byId('agenda-submit').textContent = 'Simpan Perubahan';
  closeAgendaDetail_();
  byId('agenda-modal').classList.remove('hidden');
}

async function deleteSelectedAgenda_() {
  const record = selectedAgendaRecord_;
  if (!record) return;
  if (!confirm('Hapus agenda "' + String(record.nama_santri || '') + '" pada ' + dateKey(record.tanggal) + '?')) return;
  const button = byId('agenda-detail-delete');
  if (button) { button.disabled = true; button.textContent = 'Menghapus...'; }
  try {
    const result = await window.dataSdk.delete(record, true);
    if (!result || !result.isOk) throw new Error(result && result.message || 'Agenda gagal dihapus.');
    await refreshData();
    closeAgendaDetail_();
    showToast('Agenda berhasil dihapus.');
  } catch (error) {
    showToast(error.message || 'Agenda gagal dihapus.', true);
  } finally {
    if (button) { button.disabled = false; button.textContent = 'Hapus Agenda'; }
  }
}

async function initCalendar() {
  await ensureCalendarLoaded();
  if (typeof FullCalendar === 'undefined') return;
  const calendarEl = byId('agenda-calendar-container');
  if (!calendarEl) return;
  const agendaRecords = (window.records || []).filter(r => r.tipe === 'agenda_tahfidz');
  const events = agendaRecords.map(record => ({
    id: record.__backendId,
    title: record.nama_santri,
    start: record.tanggal,
    color: record.status,
    extendedProps: { description: record.evaluasi }
  }));
  if (fullCalendarInstance) fullCalendarInstance.destroy();
  const mobile = window.matchMedia && window.matchMedia('(max-width: 768px)').matches;
  fullCalendarInstance = new FullCalendar.Calendar(calendarEl, {
    initialView: mobile ? 'listWeek' : 'dayGridMonth',
    locale: 'id',
    height: 'auto',
    headerToolbar: { left: 'prev,next today', center: 'title', right: 'dayGridMonth,listWeek,listMonth' },
    buttonText: { today: 'Hari ini', month: 'Bulan', week: 'Minggu', list: 'Daftar' },
    noEventsContent: 'Belum ada agenda pada periode ini',
    events,
    eventClick: function(info) {
      const record = agendaRecords.find(item => String(item.__backendId) === String(info.event.id));
      if (record) showAgendaDetail_(record);
    }
  });
  fullCalendarInstance.render();
}


function teacherActivityRows() {
  const halls = halaqahList();
  const activeStudents = studentList();
  const studentHall = new Map(activeStudents.map(s => [normalizeStudentKey(s.nama), s.halaqah]));
  const studentHallById = new Map(activeStudents.map(s => [String(s.id || ''), s.halaqah]).filter(([id]) => id));
  const aktivitasMutabaah = (window.records || []).filter(r => ['setoran', 'setoran_kehadiran', 'ujian_semester'].includes(String(r.tipe || '').trim().toLowerCase()));
  const dayKey = r => dateKey(r.tanggal);
  const validRows = aktivitasMutabaah.filter(r => dayKey(r));
  const operationDates = [...new Set(validRows.map(dayKey))].sort();
  const today = todayKey();
  const hasGlobalToday = operationDates.includes(today);
  const rows = halls.map(h => {
    const hallName = String(h.nama || '').trim();
    const hallRecords = validRows.filter(r => {
      const recordedHall = String(r.halaqah || '').trim();
      const mappedHall = (r.santri_id && studentHallById.get(String(r.santri_id))) ||
        studentHall.get(normalizeStudentKey(r.nama_santri)) || '';
      return recordedHall === hallName || (!recordedHall && mappedHall === hallName);
    });
    const submittedDates = new Set(hallRecords.map(dayKey));
    const ownDates = [...submittedDates].sort();
    const lastDate = ownDates.length ? ownDates[ownDates.length - 1] : '';
    let streak = 0;
    for (let i = operationDates.length - 1; i >= 0; i--) {
      const d = operationDates[i];
      if (d > today) continue;
      if (submittedDates.has(d)) break;
      streak++;
    }
    const hasToday = submittedDates.has(today);
    return {
      nama: hallName,
      guru: String(h.guru || 'Belum ditentukan').trim(),
      streak,
      hasToday,
      lastDate,
      todayPending: hasGlobalToday && !hasToday
    };
  });
  return { rows, operationDates, hasGlobalToday };
}

function formatTeacherDate(value) {
  if (!value) return 'Belum ada riwayat';
  const d = new Date(value + 'T12:00:00');
  return d.toLocaleDateString('id-ID', { day: '2-digit', month: 'short', year: 'numeric' });
}

function openTeacherWhatsApp(guru, halaqah, streak, hasToday) {
  const greeting = 'Assalamu’alaikum ' + guru + '.';
  const detail = streak > 0
    ? 'Berdasarkan rekap mutabaah, halaqah ' + halaqah + ' belum tercatat mengisi setoran atau ujian selama ' + streak + ' hari kegiatan berturut-turut.'
    : 'Kami belum menemukan pengisian mutabaah (setoran atau ujian) halaqah ' + halaqah + ' untuk hari ini.';
  const message = greeting + '\n\n' + detail + '\nMohon konfirmasi dan lengkapi rekap hafalan apabila kegiatan sudah dilaksanakan. Terima kasih.';
  window.open('https://wa.me/?text=' + encodeURIComponent(message), '_blank', 'noopener');
}

function renderTeacherActivity() {
  const list = byId('teacher-activity-list');
  if (!list) return;
  const data = teacherActivityRows();
  const rows = data.rows.sort((a, b) => b.streak - a.streak || a.nama.localeCompare(b.nama, 'id', { numeric: true }));
  const total = rows.length;
  const sudah = rows.filter(r => r.hasToday).length;
  const belum = total - sudah;
  if (byId('teacher-activity-total')) byId('teacher-activity-total').textContent = total;
  if (byId('teacher-activity-done')) byId('teacher-activity-done').textContent = sudah;
  if (byId('teacher-activity-pending')) byId('teacher-activity-pending').textContent = belum;
  const note = byId('teacher-activity-note');
  if (note) note.textContent = data.hasGlobalToday
    ? 'Hari ini sudah ada pengisian dari halaqah lain. Halaqah yang belum tercatat ditampilkan sebagai perlu ditindaklanjuti.'
    : 'Belum ada aktivitas mutabaah (setoran atau ujian) yang tercatat hari ini. Status hari ini masih menunggu data pertama masuk.';
  if (!rows.length) {
    list.innerHTML = '<tr><td colspan="5" class="px-4 py-8 text-center text-stone-500">Belum ada data halaqah aktif.</td></tr>';
    return;
  }
  list.innerHTML = rows.map(r => {
    const status = r.hasToday
      ? '<span class="inline-flex rounded-full bg-emerald-100 text-emerald-800 px-2.5 py-1 text-xs font-bold">Sudah mengisi</span>'
      : (r.todayPending
        ? '<span class="inline-flex rounded-full bg-rose-100 text-rose-700 px-2.5 py-1 text-xs font-bold">Belum mengisi hari ini</span>'
        : '<span class="inline-flex rounded-full bg-amber-100 text-amber-800 px-2.5 py-1 text-xs font-bold">Menunggu data hari ini</span>');
    const streakLabel = r.streak > 0
      ? '<span class="font-bold text-rose-700">' + r.streak + ' hari</span>'
      : '<span class="text-stone-400">0 hari</span>';
    return '<tr class="border-b border-stone-100 hover:bg-stone-50">' +
      '<td class="px-4 py-3"><div class="font-bold text-stone-800">' + esc(r.nama) + '</div><div class="text-xs text-stone-500 mt-0.5">' + esc(r.guru) + '</div></td>' +
      '<td class="px-4 py-3">' + status + '</td>' +
      '<td class="px-4 py-3 text-center">' + streakLabel + '</td>' +
      '<td class="px-4 py-3 text-sm text-stone-600">' + esc(formatTeacherDate(r.lastDate)) + '</td>' +
      '<td class="px-4 py-3 text-right"><button type="button" onclick="openTeacherWhatsApp(&quot;' + esc(r.guru) + '&quot;,&quot;' + esc(r.nama) + '&quot;,' + r.streak + ',' + r.hasToday + ')" class="inline-flex items-center gap-1.5 rounded-lg bg-emerald-600 hover:bg-emerald-700 text-white px-3 py-2 text-xs font-bold whitespace-nowrap"><i data-lucide="message-circle" style="width:14px;height:14px"></i> Ingatkan WA</button></td>' +
      '</tr>';
  }).join('');
  if (window.lucide) lucide.createIcons();
}

function renderAll() {
  populateAllFilters();
  const visible = id => !!byId(id) && !byId(id).classList.contains("hidden");

  if (visible("view-dashboard")) {
    renderStats();
    if (visible("dash-analitik")) {
      renderProgressionChart();
      renderLeaderboard();
    }
  }

  if (visible("view-input")) {
    if (visible("fast-mode-container")) {
      if (typeof window.renderInputCepat === "function") window.renderInputCepat();
    } else if (visible("roster-mode-container")) {
      renderRoster();
    }
  }

  if (visible("view-laporan")) {
    if (visible("lap-1")) {
      renderRekapBulanan();
      renderRekapUjianGlobal();
      renderMonitorInputHalaqah();
    } else if (visible("lap-2")) {
      renderHistory();
      renderMutasi();
    } else if (visible("lap-3")) {
      renderTeachers();
      populateAdminFilters();
      renderAdminStudents();
      renderAdminClasses();
      renderAdminUsers();
      renderTeacherAccess();
    } else if (visible("lap-4")) {
      renderAuditLog();
    }
  }

  if (visible("view-agenda")) initCalendar();
  if (visible("view-guru")) {
    renderTeacherActivity();
    if (window.currentUser && window.currentUser.role !== "Guru") {
      if (visible("lap-3")) {
        renderTeachers();
        populateAdminFilters();
        renderAdminStudents();
        renderAdminClasses();
        renderAdminUsers();
        renderTeacherAccess();
      } else if (visible("lap-4")) {
        renderAuditLog();
      }
    }
  }
  if (window.lucide) lucide.createIcons();
}
window.render = renderAll;

function openProfileModal(type, data = null) {
  modalState = {type, data}; const isStudent = type === "student"; byId("profile-modal").classList.remove("hidden"); byId("modal-kicker").textContent = isStudent ? "Data Santri" : "Manajemen Halaqah"; byId("modal-title").textContent = data ? (isStudent ? "Edit Santri" : "Edit Halaqah") : (isStudent ? "Tambah Santri" : "Tambah Halaqah"); byId("lbl-profile-name").textContent = isStudent ? "Nama Lengkap Santri" : "Nama Guru / Pengampu"; byId("modal-class-wrap").classList.toggle("hidden", !isStudent); byId("modal-foto-wrap").classList.toggle("hidden", !isStudent); byId("profile-name").value = isStudent ? (data?.nama || "") : (data?.guru || ""); byId("profile-class").value = isStudent ? (data?.kelas || "") : ""; byId("profile-foto-file").value = ""; byId("crop-container").classList.add("hidden"); if (cropper) { cropper.destroy(); cropper = null; } const foto = isStudent ? (data?.foto || "") : ""; byId("profile-foto").value = foto; if (foto && foto.length > 100) { byId("profile-foto-preview").src = foto; byId("profile-foto-preview").classList.remove("hidden"); byId("btn-hapus-foto").classList.remove("hidden"); } else { byId("profile-foto-preview").classList.add("hidden"); byId("btn-hapus-foto").classList.add("hidden"); } const hlqInput = byId("profile-halaqah"); if (isStudent) { hlqInput.value = data ? getHalaqahName(data) : (byId("f-halaqah").value.includes("Semua") ? "" : byId("f-halaqah").value); } else { hlqInput.value = data?.nama || ""; } byId("profile-error").classList.add("hidden"); byId("profile-name").focus();
}
function closeProfileModal() { byId("profile-modal").classList.add("hidden"); modalState = null; if (cropper) { cropper.destroy(); cropper = null; } }
async function deleteActivity(record, button) { if (confirm("Yakin batalkan/hapus catatan ini permanen?")) { button.disabled = true; button.textContent = "Proses..."; await window.dataSdk.delete(record); } }
async function deleteStudent(student, button) { if (confirm(`Yakin hapus santri ${student.nama}? (Riwayat tetap aman)`)) { button.disabled = true; button.textContent = "Proses..."; await window.dataSdk.deleteSantri({ id: student.id, user: window.currentUser.username }); } }
async function deleteTeacher(halaqah, button) { if (confirm(`Yakin hapus halaqah [${halaqah.nama}]?`)) { button.disabled = true; button.textContent = "Proses..."; await window.dataSdk.deleteHalaqah({ id: halaqah.id, user: window.currentUser.username }); } }

window.openKelasModal = function(namaLama = null) {
    byId("kelas-modal").classList.remove("hidden");
    byId("kelas-modal-title").textContent = namaLama ? "Edit Kelas" : "Tambah Kelas";
    byId("kelas-old-name").value = namaLama || "";
    byId("kelas-name").value = namaLama || "";
    byId("kelas-error").classList.add("hidden");
    byId("kelas-name").focus();
};

window.deleteKelasAdmin = async function(nama, count) {
    if (count > 0) { alert(`Kelas "${nama}" masih memiliki ${count} santri. Pindahkan atau hapus santri terlebih dahulu sebelum menghapus kelas.`); return; }
    if (!confirm(`Yakin ingin menghapus kelas "${nama}"?`)) return;
    try {
        const res = await window.dataSdk.deleteKelas({ nama, user: window.currentUser.username });
        if (res.isOk) showToast("Kelas dihapus"); else alert(res.message || "Gagal menghapus");
    } catch(e) { alert("Gagal menghapus"); }
};

if (byId("add-kelas-admin")) byId("add-kelas-admin").addEventListener("click", () => window.openKelasModal());
if (byId("close-kelas-modal")) byId("close-kelas-modal").addEventListener("click", () => { byId("kelas-modal").classList.add("hidden"); byId("kelas-form").reset(); });

if (byId("kelas-form")) byId("kelas-form").addEventListener("submit", async e => {
    e.preventDefault();
    const oldName = byId("kelas-old-name").value;
    const newName = byId("kelas-name").value.trim();
    const btn = byId("kelas-submit");
    const err = byId("kelas-error");
    if (!newName) return;
    btn.disabled = true; err.classList.add("hidden");
    let result;
    if (oldName) result = await window.dataSdk.updateKelas({ oldName, newName, user: window.currentUser.username });
    else result = await window.dataSdk.createKelas({ nama: newName, user: window.currentUser.username });
    btn.disabled = false;
    if (result.isOk) { byId("kelas-modal").classList.add("hidden"); e.target.reset(); showToast("Data kelas disimpan"); } 
    else { err.textContent = result.message || "Gagal menyimpan"; err.classList.remove("hidden"); }
});

window.openUserModal = function(userLama = null, role = 'Guru', halaqah = '') {
    byId("user-modal").classList.remove("hidden");
    byId("user-modal-title").textContent = userLama ? "Edit Akun" : "Tambah Akun";
    byId("user-old-username").value = userLama || "";
    byId("user-username").value = userLama || "";
    byId("user-pin").value = "";
    byId("user-role").value = role;
    const selH = byId("user-halaqah");
    clearSelect(selH, "Semua Halaqah");
    halaqahList().forEach(h => option(selH, h.nama, h.nama));
    option(selH, "Semua", "Semua");
    if ([...selH.options].some(o => o.value === halaqah)) selH.value = halaqah;
    byId("user-error").classList.add("hidden");
    byId("user-username").focus();
};

window.deleteUserAdmin = async function(username, btn) {
    if (!confirm(`Yakin ingin menghapus akun "${username}"?`)) return;
    btn.disabled = true;
    try {
        const res = await window.dataSdk.deleteUser({ username, user: window.currentUser.username });
        if (res.isOk) showToast("Akun dihapus"); else alert(res.message || "Gagal menghapus");
    } catch(e) { alert("Gagal menghapus"); }
    finally { btn.disabled = false; }
};

if (byId("add-user-admin")) byId("add-user-admin").addEventListener("click", () => window.openUserModal());
if (byId("teacher-access-grant")) byId("teacher-access-grant").addEventListener("click", async () => {
  const username = byId("teacher-access-user").value;
  const halaqah = byId("teacher-access-halaqah").value;
  const expiryDate = byId("teacher-access-expiry").value;
  const message = byId("teacher-access-message");
  const button = byId("teacher-access-grant");
  if (!username || !halaqah || !expiryDate) {
    if (message) message.textContent = "Pilih akun Guru, Halaqah, dan tanggal berakhir.";
    showToast("Lengkapi akun, Halaqah, dan tanggal berakhir.", true);
    return;
  }
  const expiresAt = new Date(expiryDate + "T23:59:59");
  if (!Number.isFinite(expiresAt.getTime()) || expiresAt <= new Date()) {
    showToast("Tanggal berakhir harus lebih dari hari ini.", true);
    return;
  }
  if (!confirm("Berikan akses sementara kepada " + username + " untuk " + halaqah +
      " sampai " + expiresAt.toLocaleDateString("id-ID") + "?")) return;
  button.disabled = true;
  button.textContent = "Menyimpan...";
  try {
    const result = await window.dataSdk.grantTeacherAccess({
      username: username, halaqah: halaqah, expiresAt: expiresAt.toISOString()
    });
    if (result.isOk) {
      showToast("Akses pengganti berhasil diberikan.");
      if (message) message.textContent = "Akses berlaku sampai " + expiresAt.toLocaleString("id-ID") + ".";
      await renderTeacherAccess();
    } else {
      showToast(result.message || "Gagal memberikan akses.", true);
    }
  } catch (error) {
    showToast(error.message || "Koneksi gagal.", true);
  } finally {
    button.disabled = false;
    button.textContent = "Berikan Akses";
  }
});
if (byId("close-user-modal")) byId("close-user-modal").addEventListener("click", () => { byId("user-modal").classList.add("hidden"); byId("user-form").reset(); });

if (byId("user-form")) byId("user-form").addEventListener("submit", async e => {
    e.preventDefault();
    const oldUsername = byId("user-old-username").value;
    const username = byId("user-username").value.trim();
    const pin = byId("user-pin").value.trim();
    const role = byId("user-role").value;
    const halaqah = byId("user-halaqah").value;
    const btn = byId("user-submit");
    const err = byId("user-error");
    if (!username || !pin) { err.textContent = "Username dan PIN wajib diisi."; err.classList.remove("hidden"); return; }
    btn.disabled = true; err.classList.add("hidden");
    let result;
    if (oldUsername) result = await window.dataSdk.updateUser({ oldUsername, username, pin, role, halaqah, user: window.currentUser.username });
    else result = await window.dataSdk.createUser({ username, pin, role, halaqah, user: window.currentUser.username });
    btn.disabled = false;
    if (result.isOk) { byId("user-modal").classList.add("hidden"); e.target.reset(); showToast("Akun disimpan"); } 
    else { err.textContent = result.message || "Gagal menyimpan"; err.classList.remove("hidden"); }
});

if (byId("import-csv-btn")) byId("import-csv-btn").addEventListener("click", () => byId("import-modal").classList.remove("hidden"));
if (byId("close-import-modal")) byId("close-import-modal").addEventListener("click", () => { byId("import-modal").classList.add("hidden"); byId("import-form").reset(); });

if (byId("import-form")) byId("import-form").addEventListener("submit", async e => {
    e.preventDefault();
    const file = byId("csv-file").files[0];
    const btn = byId("import-submit");
    const err = byId("import-error");
    if (!file) return;
    btn.disabled = true; btn.textContent = "Memproses..."; err.classList.add("hidden");
    const reader = new FileReader();
    reader.onload = async (ev) => {
        try {
            const text = ev.target.result;
            const lines = text.split(/\r?\n/).filter(l => l.trim() !== "");
            const dataArr = [];
            for (let i = 1; i < lines.length; i++) {
                const cols = lines[i].split(",");
                if (cols.length >= 3) {
                    dataArr.push({
                        nama: cols[0].trim(),
                        kelas: cols[1].trim(),
                        halaqah: cols[2].trim(),
                        user: window.currentUser.username
                    });
                }
            }
            if (dataArr.length === 0) throw new Error("Format tidak valid / tidak ada data.");
            const res = await window.dataSdk.bulkCreateSantri(dataArr);
            if (res.isOk) { byId("import-modal").classList.add("hidden"); e.target.reset(); showToast(`Berhasil import ${res.count} santri`); } 
            else throw new Error(res.message);
        } catch(ex) {
            err.textContent = ex.message; err.classList.remove("hidden");
        } finally {
            btn.disabled = false; btn.textContent = "Mulai Import";
        }
    };
    reader.readAsText(file);
});

function applyBulkAttendanceStatus_(status, button) {
  const students = filteredStudents();
  if (!students.length) {
    showToast("Tidak ada santri pada filter yang dipilih.", true);
    return;
  }
  const date = getActiveDate();
  const hallLabel = byId("f-halaqah").value || "semua Halaqah yang diizinkan";
  if (!confirm("Buat draft status " + status + " untuk " + students.length +
      " santri pada " + hallLabel + " tanggal " + date + "? Perubahan belum dikirim ke server sampai tombol Simpan Presensi ditekan.")) return;

  const dailyIndex = buildDailyActivityIndex_(activityRecords(), date);
  let skippedSetoran = 0;
  students.forEach(student => {
    const todaysRecords = dailyRecordsForStudent_(dailyIndex, student);
    if (status === 'Alfa' && todaysRecords.some(record => record.tipe === 'setoran_kehadiran')) {
      skippedSetoran++;
      return;
    }
    const current = attendanceFor(student, dailyIndex);
    if (current === status) return;
    stageAttendanceDraft_(student, status, date, current);
    const row = Array.from(document.querySelectorAll('#roster-list tr')).find(item =>
      student.id
        ? item.dataset.studentId === String(student.id)
        : item.querySelector('.row-name')?.textContent === student.nama
    );
    if (row) {
      const select = row.querySelector('.row-attendance');
      if (select) select.value = status;
      const label = row.querySelector('.attendance-row-draft');
      if (label) {
        label.textContent = 'Draft';
        label.className = 'attendance-row-draft inline-flex rounded-full bg-amber-100 text-amber-800 px-2 py-1 text-xs font-bold';
      }
      row.classList.add('attendance-row-dirty');
    }
  });
  updateAttendanceDraftUI_();
  showToast('Draft ' + status + ' dibuat. ' +
    (skippedSetoran ? skippedSetoran + ' santri sudah setor dan tidak ditandai Alfa. ' : '') +
    'Tekan Simpan Presensi untuk menyimpan.');
}
if (byId("btn-hadir-semua")) byId("btn-hadir-semua").addEventListener("click", function() {
  applyBulkAttendanceStatus_("Hadir", this);
});
if (byId("btn-alfa-semua")) byId("btn-alfa-semua").addEventListener("click", function() {
  applyBulkAttendanceStatus_("Alfa", this);
});
if (byId("add-student-btn")) byId("add-student-btn").addEventListener("click", () => openProfileModal("student"));
if (byId("add-student-btn-mobile")) byId("add-student-btn-mobile").addEventListener("click", () => openProfileModal("student"));
if (byId("add-teacher-btn")) byId("add-teacher-btn").addEventListener("click", () => openProfileModal("teacher"));
if (byId("close-modal")) byId("close-modal").addEventListener("click", closeProfileModal);
if (byId("add-student-admin")) byId("add-student-admin").addEventListener("click", () => openProfileModal("student"));

if (byId("admin-search-student")) byId("admin-search-student").addEventListener("input", renderAdminStudents);
if (byId("admin-filter-halaqah")) byId("admin-filter-halaqah").addEventListener("change", renderAdminStudents);
if (byId("admin-filter-kelas")) byId("admin-filter-kelas").addEventListener("change", renderAdminStudents);

if (byId("setoran-form")) byId("setoran-form").addEventListener("submit", async e => {
  e.preventDefault(); const error = byId("setoran-error"); error.classList.add("hidden"); const tipe = byId("f-tipe-setoran").value; const isIqra = tipe === "Iqra"; const katQuran = byId("f-kategori-quran").value; const baris = byId("f-baris").value === "custom" ? Number(byId("f-baris-custom").value) : Number(byId("f-baris").value); let juzVal, surahVal, ayatVal;
  if (isIqra) { juzVal = byId("f-iqra").value; surahVal = byId("f-halaman-iqra").value; ayatVal = "1"; if (!juzVal || !surahVal || !baris || baris < 1) { error.textContent = "Lengkapi Jilid, Halaman, dan baris."; error.classList.remove("hidden"); return; } } else { juzVal = byId("f-juz").value; surahVal = byId("f-surah").value; ayatVal = byId("f-ayat").value; if (!selectedStudent || !baris || baris < 1 || !ayatVal) { error.textContent = "Lengkapi pilihan ayat dan baris."; error.classList.remove("hidden"); return; } }
  const rawEv = byId("f-evaluasi").value.trim(); const fixCat = isIqra ? "Sabaq" : katQuran; const finalEv = `[${fixCat}] ${rawEv}`; const isoDate = getIsoForDate(byId("f-tanggal-setoran").value); const row = { santri_id: selectedStudent.id, nama_santri: selectedStudent.nama, kelas: selectedStudent.kelas, halaqah: getHalaqahName(selectedStudent), tanggal: isoDate, juz: juzVal, surah: surahVal, ayat: ayatVal, jumlah_baris: baris, status: byId("f-status").value, evaluasi: finalEv, tipe: "setoran_kehadiran", kehadiran: "Hadir", user: window.currentUser.username };
  if (isDuplicate(row)) { error.textContent = "Setoran persis sama sudah tercatat di tanggal ini."; error.classList.remove("hidden"); return; }
  const btn = byId("submit-btn"); btn.disabled = true; const result = await window.dataSdk.create(row); btn.disabled = false;
  if (result.isOk) { e.target.reset(); populateJuz(); populateBaris(); byId("setoran-panel").classList.add("hidden"); showToast("Setoran tersimpan", false, result.id); } else { error.textContent = "Gagal menyimpan."; error.classList.remove("hidden"); }
});

window.syncExamScoreFields = function() {
  const scored = byId("u-status-penilaian").value === "Sudah Dinilai";
  byId("u-score-fields").classList.toggle("hidden", !scored);
  byId("u-score-hint").classList.toggle("hidden", !scored);
  ["u-kelancaran", "u-tajwid", "u-fashahah"].forEach(id => {
    byId(id).required = scored;
    if (!scored) byId(id).value = "";
  });
};
if (byId("u-status-penilaian")) byId("u-status-penilaian").addEventListener("change", window.syncExamScoreFields);
if (byId("ujian-form")) byId("ujian-form").addEventListener("submit", async e => {
  e.preventDefault();
  const error = byId("ujian-error"); error.classList.add("hidden");
  const tipeUjian = byId("u-tipe").value;
  const gradeStatus = byId("u-status-penilaian").value;
  const catatan = byId("u-catatan").value.trim();
  const scored = gradeStatus === "Sudah Dinilai";
  const nK = scored ? Number(byId("u-kelancaran").value) : "";
  const nT = scored ? Number(byId("u-tajwid").value) : "";
  const nF = scored ? Number(byId("u-fashahah").value) : "";
  if (scored && [nK,nT,nF].some(v => !Number.isFinite(v) || v < 10 || v > 100)) {
    error.textContent = "Nilai harus berada pada rentang 10–100."; error.classList.remove("hidden"); return;
  }
  const avg = scored ? Math.round((nK + nT + nF) / 3) : "";
  const predikat = scored ? getPredikatUjian(avg) : "";
  const isoDate = getIsoForDate(byId("u-tanggal").value);
  const row = {
    santri_id: selectedStudent.id, halaqah_id: selectedStudent.halaqah_id || "",
    jenis_program: selectedStudent.jenis_program || "", nama_santri: selectedStudent.nama,
    kelas: selectedStudent.kelas, halaqah: getHalaqahName(selectedStudent), tanggal: isoDate,
    juz: scored ? String(nK) : "", surah: tipeUjian, ayat: scored ? String(avg) : "",
    jumlah_baris: scored ? nT : "", status: predikat,
    evaluasi: scored ? catatan + ` | Fashahah: ${nF}` : catatan,
    tipe: "ujian_semester", kehadiran: "Hadir",
    tahun_ajaran: byId("u-tahun-ajaran").value.trim(),
    semester: byId("u-semester").value, status_penilaian: gradeStatus,
    user: window.currentUser.username
  };
  const btn = byId("submit-ujian-btn"); btn.disabled = true;
  let result;
  try { result = await window.dataSdk.create(row); }
  catch (err) { result = {isOk:false, message:err.message}; }
  btn.disabled = false;
  if (result.isOk) { e.target.reset(); byId("ujian-panel").classList.add("hidden"); showToast("Nilai ujian tersimpan", false, result.id); }
  else { error.textContent = result.message || "Gagal menyimpan nilai ujian."; error.classList.remove("hidden"); }
});

if (byId("add-mutasi-btn")) byId("add-mutasi-btn").addEventListener("click", () => { byId("mutasi-modal").classList.remove("hidden"); if(byId("mutasi-search")) byId("mutasi-search").value = ""; let sList = filteredStudents(); if (sList.length === 0) sList = studentList(); sList.sort((a, b) => a.nama.localeCompare(b.nama, "id")); clearSelect(byId("mutasi-siswa"), "-- Pilih Santri --"); sList.forEach(s => option(byId("mutasi-siswa"), s.nama, s.nama)); clearSelect(byId("mutasi-tujuan-halaqah"), "-- Pilih Halaqah Tujuan --"); halaqahList().forEach(h => option(byId("mutasi-tujuan-halaqah"), h.nama, h.nama)); });
if (byId("close-mutasi-modal")) byId("close-mutasi-modal").addEventListener("click", () => { byId("mutasi-modal").classList.add("hidden"); byId("mutasi-form").reset(); if(byId("mutasi-sudah-foto")) byId("mutasi-sudah-foto").checked = false; });
if (byId("mutasi-search")) byId("mutasi-search").addEventListener("input", (e) => {
  const q = e.target.value.toLowerCase().trim();
  const sel = byId("mutasi-siswa");
  const curVal = sel.value;
  sel.innerHTML = '<option value="">-- Pilih Santri --</option>';
  let sList = filteredStudents();
  if (sList.length === 0) sList = studentList();
  sList.sort((a, b) => a.nama.localeCompare(b.nama, "id"));
  sList.filter(s => !q || s.nama.toLowerCase().includes(q)).forEach(s => option(sel, s.nama, s.nama));
  if ([...sel.options].some(o => o.value === curVal)) sel.value = curVal;
});
if (byId("mutasi-siswa")) byId("mutasi-siswa").addEventListener("change", (e) => { const student = studentList().find(s => s.nama === e.target.value); if (student) { byId("mutasi-kelas").value = student.kelas; byId("mutasi-asal-halaqah").value = getHalaqahName(student); } });
if (byId("mutasi-tujuan-halaqah")) byId("mutasi-tujuan-halaqah").addEventListener("change", (e) => { const hData = halaqahList().find(h => h.nama === e.target.value); byId("mutasi-tujuan-guru").value = hData ? hData.guru : "-"; });
if (byId("mutasi-form")) byId("mutasi-form").addEventListener("submit", async e => {
  e.preventDefault(); const btn = byId("mutasi-submit"); btn.disabled = true; const error = byId("mutasi-error"); error.classList.add("hidden"); const namaSantri = byId("mutasi-siswa").value; const student = studentList().find(s => s.nama === namaSantri); if (!student) { error.textContent = "Santri tidak ditemukan."; error.classList.remove("hidden"); btn.disabled = false; return; }
  const originHalaqah = student.halaqah;
  const originGuru = halaqahList().find(h => h.nama === originHalaqah)?.guru || "-";
  const targetHalaqah = byId("mutasi-tujuan-halaqah").value;
  const targetGuru = byId("mutasi-tujuan-guru").value;
  const targetMatches = halaqahList().filter(h => normalizeStudentKey(h.nama) === normalizeStudentKey(targetHalaqah));
  if (targetMatches.length !== 1) {
    error.textContent = "Halaqah tujuan tidak unik atau tidak ditemukan. Periksa master Halaqah terlebih dahulu.";
    error.classList.remove("hidden"); btn.disabled = false; return;
  }
  const targetHallId = targetMatches[0].id;
  const updRes = await window.dataSdk.updateSantri({ id: student.id, nama: student.nama, kelas: student.kelas, halaqah: targetHalaqah, halaqah_id: targetHallId, foto: student.foto, status: 'Aktif', user: window.currentUser.username });
  const isFotoChecked = byId("mutasi-sudah-foto") ? byId("mutasi-sudah-foto").checked : false;
  await window.dataSdk.create({ santri_id: student.id, nama_santri: student.nama, kelas: student.kelas, halaqah: originHalaqah, evaluasi: originGuru, juz: targetHalaqah, surah: targetGuru, tanggal: getIsoForDate(byId("mutasi-tanggal").value), ayat: "", jumlah_baris: 0, status: isFotoChecked ? "Sudah Foto" : "Belum Foto", tipe: "mutasi_tahfidz", kehadiran: "", user: window.currentUser.username }); btn.disabled = false;
  if (updRes.isOk) { const kandidatRec = (window.records || []).find(r => r.tipe === "kandidat_tes" && r.nama_santri === student.nama); if (kandidatRec) await window.dataSdk.delete(kandidatRec); byId("mutasi-modal").classList.add("hidden"); e.target.reset(); if(byId("mutasi-search")) byId("mutasi-search").value = ""; showToast("Mutasi berhasil & kandidat dibersihkan"); renderAll(); } else { error.textContent = "Gagal memproses."; error.classList.remove("hidden"); }
});

if (byId("profile-form")) byId("profile-form").addEventListener("submit", async e => {
  e.preventDefault(); const error = byId("profile-error"); error.classList.add("hidden"); const name = byId("profile-name").value.trim(); const halaqah = byId("profile-halaqah").value.trim(); const kelas = byId("profile-class").value.trim(); if (cropper) byId("btn-crop").click(); const foto = byId("profile-foto").value.trim(); const isStudent = modalState?.type === "student"; if (!name || !halaqah || (isStudent && !kelas)) { error.textContent = "Lengkapi semua kolom."; error.classList.remove("hidden"); return; } const submit = byId("profile-submit"); submit.disabled = true; let result;
  if (isStudent) { const ex = modalState.data; if (ex && ex.id) { result = await window.dataSdk.updateSantri({ id: ex.id, nama: name, kelas, halaqah, foto, status: 'Aktif', user: window.currentUser.username }); } else { result = await window.dataSdk.createSantri({ nama: name, kelas, halaqah, foto, status: 'Aktif', user: window.currentUser.username }); } } else { const ex = modalState.data; if (ex && ex.id) { result = await window.dataSdk.updateHalaqah({ id: ex.id, nama: halaqah, guru: name, status: 'Aktif', user: window.currentUser.username }); } else { result = await window.dataSdk.createHalaqah({ nama: halaqah, guru: name, status: 'Aktif', user: window.currentUser.username }); } }
  submit.disabled = false; if (result.isOk) { closeProfileModal(); showToast("Tersimpan"); } else { error.textContent = "Gagal menyimpan."; error.classList.remove("hidden"); }
});

if (byId("export-csv-btn")) byId("export-csv-btn").addEventListener("click", () => {
  const h = byId("riwayat-filter-halaqah").value, k = byId("riwayat-filter-kelas").value, n = byId("riwayat-filter-nama").value; const allLogs = (window.records || []).filter(r => r.tipe === "setoran_kehadiran" || r.tipe === "kehadiran" || r.tipe === "ujian_semester"); const filtered = allLogs.filter(r => (!h || r.halaqah === h) && (!k || r.kelas === k) && (!n || r.nama_santri === n)).sort((a, b) => new Date(b.tanggal) - new Date(a.tanggal));
  const headers = ["Tanggal","Nama","Halaqah","Kelas","Program","Tipe","Kategori","Kehadiran","Juz/Kelancaran","Surah/Tipe_Ujian","Ayat/Rata2","Baris/Tajwid","Status/Predikat","Status Penilaian","Tahun Ajaran","Semester","Periode","Evaluasi"];
  const rows = filtered.length ? filtered.map(r => [ dateKey(r.tanggal), r.nama_santri, r.halaqah, r.kelas, r.jenis_program || "", r.tipe, r.tipe === "setoran_kehadiran" ? parseCat(r.evaluasi) : "", r.kehadiran, r.juz, r.surah, r.ayat, r.jumlah_baris, r.status, r.status_penilaian || "", r.tahun_ajaran || "", r.semester || "", r.periode || "", cleanEv(r.evaluasi) ]) : [["Tidak ada data","","","","","","","","","","","","","","","","",""]];
  const escapeCsv = val => `"${String(val ?? "").replace(/"/g, '""')}"`; const csv = [headers, ...rows].map(row => row.map(escapeCsv).join(",")).join("\r\n"); const blob = new Blob(["\uFEFF" + csv], {type: "text/csv;charset=utf-8"}); const url = URL.createObjectURL(blob); const link = document.createElement("a"); link.href = url; link.download = `rekap_santri_${todayKey()}.csv`; link.click(); setTimeout(() => URL.revokeObjectURL(url), 1000);
});

if (byId("generate-report-btn")) byId("generate-report-btn").addEventListener("click", () => {
  try {
  const studentId = String(byId("laporan-siswa").value || "").trim();
  if (!studentId) { byId("report-poster-wrapper").classList.add("hidden"); byId("print-rapor-btn").classList.add("hidden"); return; } 
  
  const targetZiyadah = Number(byId("laporan-target").value) || 1; 
  const targetMurojaah = Number(byId("laporan-hafalan-saat-ini").value) || 1; 
  const start = byId("laporan-start").value, end = byId("laporan-end").value; 
  const student = studentList().find(s => String(s.id || "").trim() === studentId);
  if (!student) {
    alert("❌ ID santri tidak ditemukan pada Master Santri. Muat ulang data lalu pilih kembali santri.");
    return;
  }
  const nama = student.nama;
  if (window.currentUser && window.currentUser.role === "Guru" &&
      !halaqahList().some(hall => normalizeStudentKey(hall.nama) === normalizeStudentKey(student.halaqah))) {
    alert("Santri berada di luar Halaqah yang diizinkan untuk akun ini.");
    return;
  }
  const all = (window.records || []).filter(r => recordBelongsToStudent(r, student) && (!start || dateKey(r.tanggal) >= start) && (!end || dateKey(r.tanggal) <= end));

  const hadir = all.filter(r => (r.kehadiran === "Hadir" || r.tipe === "setoran_kehadiran") && r.tipe !== "ujian_semester").length; 
  const sakit = all.filter(r => r.kehadiran === "Sakit").length; 
  const izin = all.filter(r => r.kehadiran === "Izin").length; 
  const alfa = all.filter(r => r.kehadiran === "Alfa").length; 
  const total = hadir + sakit + izin + alfa; 
  const pct = total ? Math.round(hadir / total * 100) : 0;
  
  byId("rpt-attendance-percent").textContent = pct + "%"; 
  byId("rpt-hadir").textContent = hadir; 
  byId("rpt-sakit").textContent = sakit; 
  byId("rpt-izin").textContent = izin; 
  byId("rpt-alfa").textContent = alfa; 
  
  const studentProgram = typeof window.getHalaqahProgram === "function" ? window.getHalaqahProgram(student) : "";
  const isTahsinReport = studentProgram === "Tahsin";
  const reportMeta = `${getHalaqahName(student)} · Kelas ${student?.kelas || ""} · ${studentProgram || "Program belum ditentukan"}`;
  byId("report-student-name").textContent = nama; 
  byId("report-student-meta").textContent = reportMeta; 
  byId("report-period-text").textContent = `${start || "Awal"} — ${end || "Sekarang"}`;
  
  if (byId("report-student-name-p2")) byId("report-student-name-p2").textContent = nama;
  if (byId("report-student-meta-p2")) byId("report-student-meta-p2").textContent = reportMeta;
  byId("rpt-print-date").textContent = new Date().toLocaleDateString("id-ID", {day: 'numeric', month: 'long', year: 'numeric'});
  
  // Susunan rapor mengikuti program. Tahsin/Iqra tidak memakai target baris Sabaq/Sabqi.
  const reportAncestor = (node, levels) => {
    let current = node;
    for (let i = 0; i < levels && current; i++) current = current.parentElement;
    return current;
  };
  const progressCard = reportAncestor(byId("rpt-progress-text"), 3);
  const progressRow = progressCard && progressCard.parentElement;
  if (progressCard) progressCard.style.display = isTahsinReport ? "none" : "";
  if (progressRow) progressRow.style.gridTemplateColumns = isTahsinReport ? "1fr" : "1fr 1fr";
  const summaryCard = reportAncestor(byId("rpt-total-baris"), 3);
  const qualityCard = reportAncestor(byId("rpt-hafalan-kuat"), 3);
  if (summaryCard && summaryCard.querySelector("h3")) {
    summaryCard.querySelector("h3").textContent = isTahsinReport ? "Ringkasan Tahsin / Iqra" : "Capaian Hafalan Baru";
  }
  if (qualityCard && qualityCard.querySelector("h3")) {
    qualityCard.querySelector("h3").textContent = isTahsinReport ? "Evaluasi Tahsin / Iqra" : "Peta Kualitas Hafalan";
    const qualityLabels = qualityCard.querySelectorAll("p");
    if (qualityLabels[0]) qualityLabels[0].textContent = isTahsinReport ? "Sudah Lancar" : "Hafalan Kuat";
  }
  const boundLabels = byId("rpt-batas-awal").parentElement.querySelectorAll("p");
  if (boundLabels[0]) boundLabels[0].textContent = isTahsinReport ? "Posisi Awal Iqra" : "Batas Awal";
  if (boundLabels[2]) boundLabels[2].textContent = isTahsinReport ? "Posisi Terakhir Iqra" : "Batas Akhir";
  const totalCaption = byId("rpt-total-baris").parentElement.querySelector("p:last-child");
  if (totalCaption) totalCaption.textContent = isTahsinReport ? "Catatan Iqra" : "Baris";
  const historyTable = byId("rpt-history-body").closest("table");
  if (historyTable) {
    const headings = historyTable.querySelectorAll("thead th");
    if (headings[1]) headings[1].textContent = isTahsinReport ? "Program" : "Kategori";
    if (headings[3]) headings[3].textContent = isTahsinReport ? "Jilid" : "Juz";
    if (headings[5]) headings[5].textContent = isTahsinReport ? "Jumlah" : "Baris";
    const historyWrapper = historyTable.parentElement && historyTable.parentElement.parentElement;
    const historyTitle = historyWrapper && historyWrapper.querySelector("h3");
    if (historyTitle) historyTitle.textContent = isTahsinReport ? "Jurnal Pembelajaran Iqra (10 Terakhir)" : "Jurnal Setoran Hafalan (10 Terakhir)";
  }

  const allSetor = all.filter(r => r.tipe === "setoran_kehadiran" &&
    (!["Tahfidz", "Tahsin"].includes(studentProgram) ||
      (isTahsinReport ? String(r.juz || "").startsWith("Iqra") : !String(r.juz || "").startsWith("Iqra"))))
    .sort((a, b) => new Date(b.tanggal) - new Date(a.tanggal)); 

  // Batas hafalan adalah riwayat menyeluruh sejak input pertama di aplikasi,
  // tidak ikut terpotong oleh filter tanggal rapor.
  const allSetoranForBounds = (window.records || [])
    .filter(r =>
      recordBelongsToStudent(r, student) &&
      ["setoran_kehadiran", "setoran"].includes(String(r.tipe || "").trim().toLowerCase()) &&
      !!dateKey(r.tanggal) &&
      (!["Tahfidz", "Tahsin"].includes(studentProgram) ||
        (isTahsinReport ? String(r.juz || "").startsWith("Iqra") : !String(r.juz || "").startsWith("Iqra")))
    )
    .sort((a, b) =>
      dateKey(a.tanggal).localeCompare(dateKey(b.tanggal)) ||
      new Date(a.tanggal).getTime() - new Date(b.tanggal).getTime()
    );
  const ziyadahAsc = [...allSetor].filter(r => parseCat(r.evaluasi) === "Sabaq").sort((a, b) => new Date(a.tanggal) - new Date(b.tanggal)); 
  const murojaah = allSetor.filter(r => parseCat(r.evaluasi) === "Sabqi"); 
  const firstZ = allSetoranForBounds[0], lastZ = allSetoranForBounds[allSetoranForBounds.length - 1];
  
  const formatLoc = z => !z ? "—" : z.juz?.startsWith("Iqra") ? `${z.juz} Hal ${z.surah}` : `Juz ${z.juz} - ${z.surah} (${z.ayat})`; 
  byId("rpt-batas-awal").textContent = formatLoc(firstZ); 
  byId("rpt-batas-akhir").textContent = formatLoc(lastZ);
  
  const totalZ = isTahsinReport ? allSetor.length : ziyadahAsc.reduce((s, r) => s + (Number(r.jumlah_baris) || 0), 0);
  const targetZ = isTahsinReport ? 0 : targetZiyadah * 300;
  let pctZ = targetZ ? Math.round((totalZ / targetZ) * 100) : 0; if (pctZ > 100) pctZ = 100; 
  byId("rpt-progress-text").textContent = `${pctZ}%`; 
  byId("rpt-progress-bar").style.width = `${pctZ}%`; 
  byId("rpt-progress-baris").textContent = totalZ; 
  byId("rpt-target-baris").textContent = targetZ; 
  byId("rpt-total-baris").textContent = totalZ;
  
  const totalM = isTahsinReport ? 0 : murojaah.reduce((s, r) => s + (Number(r.jumlah_baris) || 0), 0);
  const targetM = isTahsinReport ? 0 : targetMurojaah * 300; 
  let pctM = Math.round((totalM / targetM) * 100); if (pctM > 100) pctM = 100; 
  byId("rpt-murojaah-progress-text").textContent = `${pctM}%`; 
  byId("rpt-murojaah-bar").style.width = `${pctM}%`; 
  byId("rpt-murojaah-baris").textContent = totalM; 
  byId("rpt-murojaah-target-baris").textContent = targetM;

  const mapHafalan = new Map(); 
  [...allSetor].reverse().forEach(r => { 
    const isIqra = r.juz?.startsWith("Iqra"); 
    const loc = `${isIqra ? r.juz : 'Juz ' + (r.juz || '')} - ${r.surah} ${r.ayat ? `(Ayat ${r.ayat})` : ''}`; 
    mapHafalan.set(loc, r.status); 
  });
  
  const lstK = byId("rpt-hafalan-kuat"); 
  lstK.innerHTML = ""; 
  const lstL = byId("rpt-hafalan-lemah"); 
  lstL.innerHTML = ""; 
  let hasK = false, hasL = false; 
  
  mapHafalan.forEach((status, loc) => { 
    if (status === "Lancar") { hasK = true; lstK.innerHTML += `<li>${esc(loc)}</li>`; } 
    else { hasL = true; lstL.innerHTML += `<li>${esc(loc)}</li>`; } 
  }); 
  
  if (!hasK) lstK.innerHTML = `<li class="list-none opacity-50 italic">Belum ada data</li>`; 
  if (!hasL) lstL.innerHTML = `<li class="list-none opacity-50 italic">Aman / Tidak ada</li>`;

  const allUjian = all.filter(r => r.tipe === "ujian_semester").sort((a, b) => new Date(b.tanggal) - new Date(a.tanggal)); 
  const examContainer = byId("rpt-exam-container"); 
  examContainer.innerHTML = "";
  
  if (allUjian.length > 0) { 
    byId("rpt-exam-section").classList.remove("hidden"); 
    allUjian.forEach(u => { 
      const node = byId("rpt-exam-card-template").content.cloneNode(true); 
      node.querySelector(".exam-title").textContent = `${u.surah || "Ujian"} · ${u.status_penilaian || "Status lama"}`; 
      const examDateLabel = new Date(u.tanggal).toLocaleDateString("id-ID", {day: '2-digit', month: 'short', year: 'numeric'}); node.querySelector(".exam-date").textContent = [examDateLabel, u.tahun_ajaran, u.semester].filter(Boolean).join(" · "); 
      node.querySelector(".exam-score").textContent = u.ayat === "" || u.ayat == null ? "—" : u.ayat; 
      const pred = node.querySelector(".exam-predicate"); 
      pred.textContent = u.status_penilaian && u.status_penilaian !== "Sudah Dinilai" ? u.status_penilaian : (u.status || "—"); 
      if (u.status === "Roosib" || u.status === "Maqbuul") { pred.className = "exam-predicate"; pred.style.cssText = "margin:0;font-size:9px;font-weight:700;padding:2px 5px;border-radius:4px;background:#fef2f2;color:#b91c1c;text-transform:uppercase;"; }
      else if (String(u.status || "").includes("Jayyid")) { pred.className = "exam-predicate"; pred.style.cssText = "margin:0;font-size:9px;font-weight:700;padding:2px 5px;border-radius:4px;background:#ecfdf5;color:#047857;text-transform:uppercase;"; }
      else { pred.className = "exam-predicate"; pred.style.cssText = "margin:0;font-size:9px;font-weight:700;padding:2px 5px;border-radius:4px;background:#eef2ff;color:#4338ca;text-transform:uppercase;"; }
      
      node.querySelector(".exam-kel").textContent = u.juz; 
      node.querySelector(".exam-taj").textContent = u.jumlah_baris; 
      const parts = (u.evaluasi || "").split("| Fashahah:"); 
      node.querySelector(".exam-fas").textContent = parts.length > 1 ? parts[1].trim() : "-"; 
      examContainer.appendChild(node); 
    }); 
  } else { 
    byId("rpt-exam-section").classList.add("hidden"); 
  }

  const body = byId("rpt-history-body"); 
  body.innerHTML = ""; 
  allSetor.slice(0, 10).forEach(r => { 
    const tr = document.createElement("tr"); 
    const cat = isTahsinReport ? "Iqra" : parseCat(r.evaluasi); 
    tr.innerHTML = `
      <td style="padding:6px 8px;font-size:10px;text-align:center;border-bottom:1px solid #f5f5f4;">${new Date(r.tanggal).toLocaleDateString("id-ID", {day: "2-digit", month: "short"})}</td>
      <td style="padding:6px 8px;font-size:9px;text-transform:uppercase;text-align:center;border-bottom:1px solid #f5f5f4;font-weight:700;color:${cat === "Sabaq" ? "#047857" : cat === "Sabqi" ? "#b45309" : "#4f46e5"};">${cat}</td>
      <td style="padding:6px 8px;font-size:10px;text-align:center;border-bottom:1px solid #f5f5f4;font-weight:600;color:${r.status === "Lancar" ? "#047857" : "#b91c1c"};">${esc(r.status || "-")}</td>
      <td style="padding:6px 8px;font-size:10px;text-align:center;border-bottom:1px solid #f5f5f4;">${esc(r.juz || "-")}</td>
      <td style="padding:6px 8px;font-size:10px;border-bottom:1px solid #f5f5f4;">${esc(r.surah || "-")} : ${esc(r.ayat || "-")}</td>
      <td style="padding:6px 8px;font-size:10px;font-weight:700;text-align:right;border-bottom:1px solid #f5f5f4;">${esc(r.jumlah_baris || "-")}</td>
    `; 
    body.appendChild(tr); 
  });
  
  if (allSetor.length === 0) {
      body.innerHTML = `<tr><td colspan="6" class="text-center py-8 text-stone-500">Belum ada data setoran.</td></tr>`;
  }

  byId("report-poster-wrapper").classList.remove("hidden"); 
  byId("print-rapor-btn").classList.remove("hidden"); 
  setTimeout(() => {
    byId("report-poster-wrapper").scrollIntoView({behavior: "auto", block: "start"});
  }, 100);
  showToast("Rapor berhasil dibuat. Periksa pratinjau di bawah sebelum mencetak.");
  } catch (err) {
    console.error(err);
    alert("❌ ERROR:\n" + err.message + "\n\n" + (err.stack || ""));
  }
});
if (byId("print-rapor-btn")) byId("print-rapor-btn").addEventListener("click", () => {
  const printArea = byId("print-area");
  if (!printArea || !printArea.innerHTML.trim()) return alert("Rapor belum di-generate. Klik 'Tampilkan Rapor' dulu.");
  const content = printArea.outerHTML;
  const printWin = window.open('', '_blank', 'width=1000,height=900');
  if (!printWin) return alert("Popup diblokir. Izinkan popup untuk aplikasi ini di pengaturan browser Anda.");
  printWin.document.open();
  printWin.document.write(`<!DOCTYPE html>
<html lang="id">
<head>
  <meta charset="UTF-8">
  <title>Rapor Perkembangan Santri</title>
  <script src="https://cdn.tailwindcss.com/3.4.17"><\/script>
  <script src="https://cdn.jsdelivr.net/npm/lucide@0.263.0/dist/umd/lucide.min.js"><\/script>
  <link href="https://fonts.googleapis.com/css2?family=Fraunces:wght@500;600;700&family=Work+Sans:wght@400;500;600;700&display=swap" rel="stylesheet">
  <style>
    :root { --forest:#1f6f54; --paper:#fffdf8; --ink:#2e2a20; }
    * { box-sizing: border-box; -webkit-print-color-adjust: exact !important; print-color-adjust: exact !important; color-adjust: exact !important; }
    html, body { margin: 0; padding: 0; }
    body { font-family: 'Work Sans', sans-serif; color: var(--ink); background: #e5e5e5; padding: 20px; }
    @page { size: A4 portrait; margin: 0; }
    #print-area { margin: 0 auto; box-shadow: 0 4px 20px rgba(0,0,0,0.15); }
    .hidden { display: none !important; }
    ul { list-style-position: outside; }
    li { margin: 0; }
    @media print { body { background: white; padding: 0; } #print-area { margin: 0; box-shadow: none; } }
  </style>
</head>
<body>
${content}
<script>
  window.onload = function() {
    if (window.lucide) try { lucide.createIcons(); } catch(e) {}
    setTimeout(function() { window.focus(); window.print(); }, 1200);
  };
<\/script>
</body>
</html>`);
  printWin.document.close();
});

// Cetak rapor massal berdasarkan Halaqah/Kelas.
// Memanfaatkan template rapor individual yang sama agar format dan rumus tidak berbeda.
if (byId("print-rapor-massal-btn")) {
  byId("print-rapor-massal-btn").addEventListener("click", () => {
    const button = byId("print-rapor-massal-btn");
    const isGuru = !!(window.currentUser && window.currentUser.role === "Guru");
    let halaqah = byId("laporan-halaqah") ? byId("laporan-halaqah").value : "";
    const kelas = byId("laporan-kelas") ? byId("laporan-kelas").value : "";

    if (isGuru) {
      halaqah = assignedReportHalaqah() || "";
      if (!halaqah) {
        alert("Akun Guru belum memiliki penugasan Halaqah.");
        return;
      }
    }
    if (!halaqah && !kelas) {
      alert("Pilih minimal satu filter: Halaqah atau Kelas sebelum mencetak rapor massal.");
      return;
    }

    const students = studentList()
      .filter(student =>
        (!halaqah || normalizeStudentKey(student.halaqah) === normalizeStudentKey(halaqah)) &&
        (!kelas || normalizeStudentKey(student.kelas) === normalizeStudentKey(kelas))
      )
      .sort((a, b) => String(a.nama || "").localeCompare(String(b.nama || ""), "id"));

    if (!students.length) {
      alert("Tidak ada santri aktif pada filter Halaqah/Kelas tersebut.");
      return;
    }

    const start = byId("laporan-start") ? byId("laporan-start").value : "";
    const end = byId("laporan-end") ? byId("laporan-end").value : "";
    const withinPeriod = record => {
      const key = dateKey(record.tanggal);
      return (!start || key >= start) && (!end || key <= end);
    };
    const noExamMatch = students.filter(student =>
      !(window.records || []).some(record =>
        recordBelongsToStudent(record, student) &&
        record.tipe === "ujian_semester" &&
        withinPeriod(record)
      )
    );
    if (noExamMatch.length) {
      const names = noExamMatch.slice(0, 10).map(student => student.nama).join(", ");
      const more = noExamMatch.length > 10 ? " dan " + (noExamMatch.length - 10) + " santri lainnya" : "";
      const warning = noExamMatch.length + " dari " + students.length +
        " santri tidak memiliki catatan ujian yang cocok berdasarkan ID santri pada rentang tanggal tersebut. Catatan lama tanpa ID atau yang belum berhasil dipetakan mungkin belum terhubung.\n\n" +
        names + more + "\n\nTetap lanjutkan cetak rapor massal?";
      if (!confirm(warning)) return;
    }

    const printWin = window.open("", "_blank", "width=1000,height=900");
    if (!printWin) {
      alert("Popup diblokir. Izinkan popup untuk aplikasi ini, lalu coba kembali.");
      return;
    }

    const studentSelect = byId("laporan-siswa");
    const previousStudent = studentSelect ? studentSelect.value : "";
    const previousAlert = window.alert;
    const pages = [];
    button.disabled = true;
    button.textContent = "Menyiapkan rapor...";

    try {
      // Generator individual menampilkan alert setelah membuat rapor.
      // Untuk batch, alert internal ditahan; hasil setiap santri langsung disalin.
      window.alert = () => {};
      students.forEach(student => {
        if (studentSelect && ![...studentSelect.options].some(optionEl => optionEl.value === String(student.id))) {
          const label = student.nama + " · " + getHalaqahName(student) + " · Kelas " + student.kelas;
          option(studentSelect, String(student.id), label);
        }
        if (studentSelect) {
          studentSelect.value = String(student.id);
          studentSelect.dispatchEvent(new Event("change"));
        }

        byId("generate-report-btn").click();
        const printArea = byId("print-area");
        const renderedName = byId("report-student-name") ? byId("report-student-name").textContent.trim() : "";
        if (!printArea || !printArea.innerHTML.trim() || renderedName !== student.nama) {
          throw new Error("Rapor " + student.nama + " tidak berhasil dicocokkan dengan data Master Santri. Periksa nama/penugasan sebelum mencetak.");
        }
        pages.push(printArea.outerHTML.replace('id="print-area"', 'class="batch-report-page"'));
      });

      const selectedLabel = [halaqah, kelas ? "Kelas " + kelas : ""].filter(Boolean).join(" · ");
      const pageHtml = '<!DOCTYPE html><html lang="id"><head>' +
        '<meta charset="UTF-8"><meta name="viewport" content="width=device-width, initial-scale=1">' +
        '<title>Rapor Massal - ' + esc(selectedLabel) + '</title>' +
        '<script src="https://cdn.tailwindcss.com/3.4.17"></script>' +
        '<script src="https://cdn.jsdelivr.net/npm/lucide@0.263.0/dist/umd/lucide.min.js"></script>' +
        '<link href="https://fonts.googleapis.com/css2?family=Fraunces:wght@500;600;700&family=Work+Sans:wght@400;500;600;700&display=swap" rel="stylesheet">' +
        '<style>' +
        ':root{--forest:#1f6f54;--paper:#fffdf8;--ink:#2e2a20}' +
        '*{box-sizing:border-box;-webkit-print-color-adjust:exact!important;print-color-adjust:exact!important;color-adjust:exact!important}' +
        'html,body{margin:0;padding:0}body{font-family:"Work Sans",sans-serif;color:var(--ink);background:#e5e5e5;padding:16px}' +
        '@page{size:A4 portrait;margin:0}' +
        '.batch-report-page{width:210mm;height:297mm;margin:0 auto 12px;box-shadow:0 4px 20px rgba(0,0,0,.15);page-break-after:always;break-after:page}' +
        '.batch-report-page:last-child{page-break-after:auto;break-after:auto}.hidden{display:none!important}ul{list-style-position:outside}li{margin:0}' +
        '@media print{body{background:white;padding:0}.batch-report-page{margin:0;box-shadow:none}}' +
        '</style></head><body>' + pages.join("\n") +
        '<script>window.onload=function(){if(window.lucide)try{lucide.createIcons()}catch(e){}setTimeout(function(){window.focus();window.print()},1200)};</script>' +
        '</body></html>';

      printWin.document.open();
      printWin.document.write(pageHtml);
      printWin.document.close();
    } catch (error) {
      printWin.close();
      previousAlert.call(window, "Gagal menyiapkan rapor massal: " + (error.message || error));
    } finally {
      window.alert = previousAlert;
      if (studentSelect) {
        studentSelect.value = previousStudent;
        populateLaporanSiswa();
      }
      button.disabled = false;
      button.innerHTML = '<i data-lucide="printer" style="width:16px;height:16px"></i> Cetak Rapor Massal';
      if (window.lucide) lucide.createIcons();
    }
  });
}


if (byId("print-rekap-btn")) byId("print-rekap-btn").addEventListener("click", () => {
  const sourceList = byId("rekap-grid-list");
  if (!sourceList || sourceList.children.length === 0) return alert("Tabel kosong.");
  const programFilter = byId("f-program") ? byId("f-program").value : "";
  const printList = sourceList.cloneNode(true);
  if (programFilter === "Tahsin") {
    printList.querySelectorAll(".rekap-program-tahfidz-only").forEach(cell => cell.remove());
  }
  const listHtml = printList.innerHTML;
  const bln = byId("rekap-bulan-input").value;
  const h = byId("rekap-halaqah").value || "Semua Halaqah";
  const k = byId("rekap-kelas").value || "Semua Kelas";
  const firstMetric = programFilter === "Tahsin" ? "Catatan Iqra" :
    programFilter === "Tahfidz" ? "Sabaq" : "Sabaq / Catatan Iqra";
  const extraMetrics = programFilter === "Tahsin" ? "" : "<th>Sabqi</th><th>Manzil</th>";
  const printWin = window.open('', '_blank');
  if (!printWin) return alert("Jendela cetak diblokir browser. Izinkan pop-up lalu coba lagi.");
  printWin.document.write(`<!DOCTYPE html><html><head><title>Rekap Bulanan</title><style>@page{size:A4 landscape;margin:12mm}body{font-family:Arial,sans-serif;color:#333;margin:0;padding:0}.header{text-align:center;border-bottom:2px solid #1f6f54;padding-bottom:10px;margin-bottom:20px}.header h1{font-size:20px;margin:0;color:#1f6f54;text-transform:uppercase}.header p{font-size:12px;margin:5px 0 0 0;color:#555}table{width:100%;border-collapse:collapse;font-size:10px}th,td{border:1px solid #ddd;padding:6px 5px;text-align:center}th{background-color:#f7f5f0;color:#1f6f54;font-weight:bold;-webkit-print-color-adjust:exact;print-color-adjust:exact}td:nth-child(2){text-align:left;font-weight:bold}tr:nth-child(even){background-color:#fcfaf5;-webkit-print-color-adjust:exact;print-color-adjust:exact}</style></head><body><div class="header"><h1>Rekap Kehadiran & Hafalan Bulanan</h1><p>Periode: <strong>${bln}</strong> | Halaqah: <strong>${h}</strong> | Kelas: <strong>${k}</strong></p></div><table><thead><tr><th>No</th><th>Nama Santri</th><th>Program</th><th>Hadir</th><th>Izin</th><th>Sakit</th><th>Alfa</th><th>${firstMetric}</th>${extraMetrics}</tr></thead><tbody>${listHtml}</tbody></table><script>window.onload=function(){setTimeout(()=>{window.print()},400)}<\\/script></body></html>`);
  printWin.document.close();
});
if (byId("print-leaderboard-btn")) byId("print-leaderboard-btn").addEventListener("click", () => { 
  if (currentLeaderboardData.length === 0) return alert("Tidak ada data."); 
  if (activeLeaderboardTab === "wanted") {
    let rowsHtml = "";
    currentLeaderboardData.forEach((item, i) => {
      rowsHtml += `<tr><td>${i+1}</td><td style="text-align:left;padding-left:12px;font-weight:600;">${esc(item.nama)}</td><td>${esc(item.kelas)}</td><td>${esc(item.halaqah)}</td><td style="font-weight:bold;color:#be123c;">${item.daysMissed} Hari</td></tr>`;
    });
    const printWin = window.open('', '_blank'); 
    printWin.document.write(`<!DOCTYPE html><html><head><title>Perlu Pendampingan</title><style>@page{size:A4 portrait;margin:20mm}body{font-family:Arial,sans-serif;color:#333;margin:0;padding:0}.header{text-align:center;border-bottom:2px solid #1f6f54;padding-bottom:15px;margin-bottom:25px}.header h1{font-size:22px;margin:0;color:#1f6f54;letter-spacing:1px}.header p{font-size:13px;margin:6px 0 0 0;color:#555;font-weight:bold}table{width:100%;border-collapse:collapse;font-size:13px}th,td{border-bottom:1px solid #ddd;padding:10px 6px;text-align:center}th{background-color:#f7f5f0;color:#1f6f54;font-weight:bold;text-transform:uppercase;font-size:11px;-webkit-print-color-adjust:exact;print-color-adjust:exact}tr:nth-child(even){background-color:#fcfaf5;-webkit-print-color-adjust:exact;print-color-adjust:exact}</style></head><body><div class="header"><h1>PERLU PENDAMPINGAN</h1><p>Pendampingan hafalan berdasarkan catatan aktivitas</p></div><table><thead><tr><th>No</th><th style="text-align:left;padding-left:12px;">Nama Santri</th><th>Kelas</th><th>Halaqah</th><th>Belum Ada Setoran Selama</th></tr></thead><tbody>${rowsHtml}</tbody></table><script>window.onload=function(){setTimeout(()=>{window.print()},400)}<\/script></body></html>`); 
    printWin.document.close();
    return;
  }
  if (activeLeaderboardTab === "kandidat") return alert("Mode kandidat: gunakan CSV."); const start = byId("leaderboard-start").value, end = byId("leaderboard-end").value; const catText = activeLeaderboardTab === "quran" ? "AL-QURAN" : activeLeaderboardTab === "iqra" ? "IQRA" : "NILAI UJIAN"; const periodText = (start || end) ? `Periode: ${start || 'Awal'} s/d ${end || 'Sekarang'}` : 'Semua Waktu'; let rowsHtml = ""; currentLeaderboardData.forEach((item, i) => { let scoreText = ""; if (item.type === "quran") scoreText = `${item.baris} baris`; else if (item.type === "iqra") scoreText = `Jilid ${item.maxJilid} - Hal ${item.maxHalaman}`; else scoreText = `Nilai: ${item.maxScore} (${item.predicate})`; const rankCol = item.rank === "-" ? i + 1 : item.rank; rowsHtml += `<tr><td style="font-weight:bold;font-size:14px;">${rankCol}</td><td style="text-align:left;padding-left:12px;font-weight:600;">${esc(item.nama)}</td><td>${esc(item.kelas)}</td><td>${esc(item.halaqah)}</td><td style="font-weight:bold;color:#1f6f54;">${scoreText}</td></tr>`; }); const printWin = window.open('', '_blank'); printWin.document.write(`<!DOCTYPE html><html><head><title>Leaderboard ${catText}</title><style>@page{size:A4 portrait;margin:20mm}body{font-family:Arial,sans-serif;color:#333;margin:0;padding:0}.header{text-align:center;border-bottom:2px solid #1f6f54;padding-bottom:15px;margin-bottom:25px}.header h1{font-size:22px;margin:0;color:#1f6f54;letter-spacing:1px}.header p{font-size:13px;margin:6px 0 0 0;color:#555;font-weight:bold}table{width:100%;border-collapse:collapse;font-size:13px}th,td{border-bottom:1px solid #ddd;padding:10px 6px;text-align:center}th{background-color:#f7f5f0;color:#1f6f54;font-weight:bold;text-transform:uppercase;font-size:11px;-webkit-print-color-adjust:exact;print-color-adjust:exact}tr:nth-child(even){background-color:#fcfaf5;-webkit-print-color-adjust:exact;print-color-adjust:exact}</style></head><body><div class="header"><h1>${catText}</h1><p>${periodText}</p></div><table><thead><tr><th>No</th><th style="text-align:left;padding-left:12px;">Nama Santri</th><th>Kelas</th><th>Halaqah</th><th>Pencapaian</th></tr></thead><tbody>${rowsHtml}</tbody></table><script>window.onload=function(){setTimeout(()=>{window.print()},400)}<\/script></body></html>`); printWin.document.close(); });
if (byId("print-blanko-btn")) byId("print-blanko-btn").addEventListener("click", () => { const students = filteredStudents(); if (students.length === 0) return alert("Tidak ada santri pada filter ini."); const halaqahName = byId("f-halaqah").value || "Semua Halaqah"; let guruName = "-"; if (halaqahName !== "Semua Halaqah") { const hData = halaqahList().find(h => h.nama === halaqahName); if (hData) guruName = hData.guru; } let rowsHtml = ""; students.forEach((s, i) => { rowsHtml += `<tr><td>${i+1}</td><td style="text-align:left;padding-left:8px;">${esc(s.nama)}</td><td>${esc(s.kelas)}</td><td></td><td></td><td></td><td></td><td></td><td></td><td></td><td></td><td></td><td></td></tr>`; }); const printWin = window.open('', '_blank'); printWin.document.write(`<!DOCTYPE html><html><head><title>Mutaba'ah - ${halaqahName}</title><style>@page{size:A4 landscape;margin:15mm}body{font-family:Arial,sans-serif;color:#000;margin:0;padding:0;background:white}.header{text-align:center;margin-bottom:20px}.header h1{font-size:18px;margin:0;letter-spacing:1px;text-transform:uppercase}.header p{font-size:13px;margin:5px 0 0 0;color:#333}table{width:100%;border-collapse:collapse;font-size:13px}th,td{border:1.5px solid #333;padding:8px 4px;text-align:center;vertical-align:middle}th{background-color:#f1f5f9;font-weight:bold;-webkit-print-color-adjust:exact;print-color-adjust:exact}.footer{margin-top:40px;text-align:right;padding-right:50px;font-size:13px}.footer-sig{margin-top:60px;font-weight:bold;text-decoration:underline}</style></head><body><div class="header"><h1>LEMBAR MUTABA'AH MINGGUAN (OFFLINE)</h1><p>Halaqah: <strong>${halaqahName}</strong> | Kelas: <strong>${byId("f-kelas").value || 'Semua'}</strong> | Tanggal: ..... s/d .....</p></div><table><thead><tr><th rowspan="2" style="width:4%;">No</th><th rowspan="2" style="width:20%;">Nama Santri</th><th rowspan="2" style="width:6%;">Kls</th><th colspan="2">Senin</th><th colspan="2">Selasa</th><th colspan="2">Rabu</th><th colspan="2">Kamis</th><th colspan="2">Jum'at</th></tr><tr><th>H</th><th>Hafalan</th><th>H</th><th>Hafalan</th><th>H</th><th>Hafalan</th><th>H</th><th>Hafalan</th><th>H</th><th>Hafalan</th></tr></thead><tbody>${rowsHtml}</tbody></table><div class="footer"><p>Guru Pengampu,</p><p class="footer-sig">${esc(guruName)}</p></div><script>window.onload=function(){setTimeout(()=>{window.print()},400)}<\/script></body></html>`); printWin.document.close(); });

// GLOBAL EVENT LISTENERS
if (byId("global-input-date")) byId("global-input-date").addEventListener("change", event => setActiveInputDate_(event.target.value));
if (byId("global-input-date-roster")) byId("global-input-date-roster").addEventListener("change", event => setActiveInputDate_(event.target.value));
if (byId("attendance-draft-save")) byId("attendance-draft-save").addEventListener("click", handleAttendanceDraftAction_);
if (byId("f-search")) {
  let studentSearchTimer_ = null;
  byId("f-search").addEventListener("input", () => {
    if (byId("search-input-cepat") && byId("search-input-cepat").value !== byId("f-search").value) {
      byId("search-input-cepat").value = byId("f-search").value;
    }
    clearTimeout(studentSearchTimer_);
    studentSearchTimer_ = setTimeout(() => {
      if (!byId("view-dashboard").classList.contains("hidden")) renderStats();
      if (!byId("view-input").classList.contains("hidden")) {
        if (window.currentInputMode === 'roster') renderRoster();
        else if (window.renderInputCepat) window.renderInputCepat();
      }
    }, 100);
  });
}
if (byId("f-program")) byId("f-program").addEventListener("change", () => { renderRoster(); renderStats(); renderLeaderboard(); renderProgressionChart(); renderRekapBulanan(); renderRekapUjianGlobal(); if(window.renderInputCepat) renderInputCepat(); });
if (byId("f-halaqah")) byId("f-halaqah").addEventListener("change", () => { populateClassFilters(); renderRoster(); renderStats(); if(window.renderInputCepat) renderInputCepat(); });
if (byId("f-kelas")) byId("f-kelas").addEventListener("change", () => { renderRoster(); renderStats(); if(window.renderInputCepat) renderInputCepat(); });

['prog-start','prog-end','prog-halaqah','prog-kelas','prog-nama'].forEach(id => { if (byId(id)) byId(id).addEventListener('change', renderProgressionChart); });
if (byId("leaderboard-jenjang")) byId("leaderboard-jenjang").addEventListener("change", renderLeaderboard);
if (byId("leaderboard-halaqah")) byId("leaderboard-halaqah").addEventListener("change", () => { populateClassFilters(); renderLeaderboard(); });
if (byId("leaderboard-kelas")) byId("leaderboard-kelas").addEventListener("change", renderLeaderboard);
if (byId("leaderboard-start")) byId("leaderboard-start").addEventListener("change", renderLeaderboard);
if (byId("leaderboard-end")) byId("leaderboard-end").addEventListener("change", renderLeaderboard);
if (byId("rekap-bulan-input")) byId("rekap-bulan-input").addEventListener("change", renderRekapBulanan);
if (byId("rekap-halaqah")) byId("rekap-halaqah").addEventListener("change", () => { populateClassFilters(); renderRekapBulanan(); });
if (byId("rekap-kelas")) byId("rekap-kelas").addEventListener("change", renderRekapBulanan);
if (byId("rekap-ujian-halaqah")) byId("rekap-ujian-halaqah").addEventListener("change", () => { populateClassFilters(); renderRekapUjianGlobal(); });
if (byId("rekap-ujian-kelas")) byId("rekap-ujian-kelas").addEventListener("change", renderRekapUjianGlobal);
if (byId("rekap-ujian-reset")) byId("rekap-ujian-reset").addEventListener("click", () => {
  if (window.currentUser?.role !== "Guru" && byId("rekap-ujian-halaqah")) {
    byId("rekap-ujian-halaqah").value = "";
  }
  if (byId("rekap-ujian-kelas")) byId("rekap-ujian-kelas").value = "";
  populateClassFilters();
  renderRekapUjianGlobal();
});
function resetHistoryPageAndRender_() {
  historyVisibleCount_ = 40;
  renderHistory();
}
if (byId("riwayat-filter-halaqah")) byId("riwayat-filter-halaqah").addEventListener("change", () => { populateClassFilters(); populateHistoryNames(); resetHistoryPageAndRender_(); });
if (byId("riwayat-filter-kelas")) byId("riwayat-filter-kelas").addEventListener("change", () => { populateHistoryNames(); resetHistoryPageAndRender_(); });
if (byId("riwayat-filter-nama")) byId("riwayat-filter-nama").addEventListener("change", resetHistoryPageAndRender_);

if (byId("f-juz")) byId("f-juz").addEventListener("change", populateSurah);
if (byId("f-surah")) byId("f-surah").addEventListener("change", populateAyat);
if (byId("f-baris")) byId("f-baris").addEventListener("change", () => byId("f-baris-custom").classList.toggle("hidden", byId("f-baris").value !== "custom"));
if (byId("close-setoran")) byId("close-setoran").addEventListener("click", () => byId("setoran-panel").classList.add("hidden"));
if (byId("close-ujian")) byId("close-ujian").addEventListener("click", () => byId("ujian-panel").classList.add("hidden"));
if (byId("laporan-halaqah")) byId("laporan-halaqah").addEventListener("change", () => {
  if (window.currentUser && window.currentUser.role === "Guru") {
    populateReportHalaqahFilter();
    populateClassFilters();
    return;
  }
  populateClassFilters();
});
if (byId("laporan-kelas")) byId("laporan-kelas").addEventListener("change", populateLaporanSiswa);

const setTabStyle = (activeId) => { ["tab-leaderboard-quran","tab-leaderboard-iqra","tab-leaderboard-ujian","tab-leaderboard-wanted","tab-leaderboard-kandidat"].forEach(id => { const el = byId(id); if (!el) return; if (id === activeId) { if (id === "tab-leaderboard-wanted") el.className = "px-4 py-1.5 text-xs font-semibold rounded-full bg-rose-700 text-white shadow-sm transition-all"; else if (id === "tab-leaderboard-kandidat") el.className = "px-4 py-1.5 text-xs font-semibold rounded-full bg-indigo-600 text-white shadow-sm transition-all"; else el.className = "px-4 py-1.5 text-xs font-semibold rounded-full bg-[#1f6f54] text-white transition-all"; } else { if (id === "tab-leaderboard-wanted") el.className = "px-4 py-1.5 text-xs font-semibold rounded-full bg-rose-50 text-rose-800 border border-rose-200 transition-all hover:bg-rose-100 flex items-center gap-1"; else if (id === "tab-leaderboard-kandidat") el.className = "px-4 py-1.5 text-xs font-semibold rounded-full bg-indigo-50 text-indigo-700 border border-indigo-200 transition-all hover:bg-indigo-100 flex items-center gap-1"; else el.className = "px-4 py-1.5 text-xs font-semibold rounded-full bg-[#f3eee2] text-[#4a4436] transition-all"; } }); };
if (byId("tab-leaderboard-quran")) byId("tab-leaderboard-quran").addEventListener("click", () => { activeLeaderboardTab = "quran"; setTabStyle("tab-leaderboard-quran"); renderLeaderboard(); });
if (byId("tab-leaderboard-iqra")) byId("tab-leaderboard-iqra").addEventListener("click", () => { activeLeaderboardTab = "iqra"; setTabStyle("tab-leaderboard-iqra"); renderLeaderboard(); });
if (byId("tab-leaderboard-ujian")) byId("tab-leaderboard-ujian").addEventListener("click", () => { activeLeaderboardTab = "ujian"; setTabStyle("tab-leaderboard-ujian"); renderLeaderboard(); });
if (byId("tab-leaderboard-wanted")) byId("tab-leaderboard-wanted").addEventListener("click", () => { activeLeaderboardTab = "wanted"; setTabStyle("tab-leaderboard-wanted"); renderLeaderboard(); });
if (byId("tab-leaderboard-kandidat")) byId("tab-leaderboard-kandidat").addEventListener("click", () => { activeLeaderboardTab = "kandidat"; setTabStyle("tab-leaderboard-kandidat"); renderLeaderboard(); });

if (byId("add-kandidat-btn")) byId("add-kandidat-btn").addEventListener("click", () => { populateSantriDatalist(); byId("kandidat-nama").value = ""; byId("kandidat-halaqah").value = ""; byId("kandidat-kelas").value = ""; byId("kandidat-modal").classList.remove("hidden"); });
if (byId("kandidat-nama")) byId("kandidat-nama").addEventListener("input", (e) => { const st = studentList().find(s => s.nama === e.target.value); if (st) { byId("kandidat-halaqah").value = getHalaqahName(st); byId("kandidat-kelas").value = st.kelas; } else { byId("kandidat-halaqah").value = ""; byId("kandidat-kelas").value = ""; } });
if (byId("close-kandidat-modal")) byId("close-kandidat-modal").addEventListener("click", () => { byId("kandidat-modal").classList.add("hidden"); byId("kandidat-form").reset(); });
if (byId("kandidat-form")) byId("kandidat-form").addEventListener("submit", async e => { e.preventDefault(); const btn = byId("kandidat-submit"); btn.disabled = true; const error = byId("kandidat-error"); error.classList.add("hidden"); const row = { nama_santri: byId("kandidat-nama").value.trim(), halaqah: byId("kandidat-halaqah").value.trim(), kelas: byId("kandidat-kelas").value.trim(), tanggal: new Date().toISOString(), evaluasi: byId("kandidat-evaluasi").value.trim(), tipe: "kandidat_tes", kehadiran: "", user: window.currentUser.username }; const result = await window.dataSdk.create(row); btn.disabled = false; if (result.isOk) { byId("kandidat-modal").classList.add("hidden"); e.target.reset(); showToast("Kandidat tersimpan"); } else { error.textContent = "Gagal."; error.classList.remove("hidden"); } });
if (byId("add-agenda-btn")) byId("add-agenda-btn").addEventListener("click", () => {
  editingAgendaRecord_ = null;
  byId("agenda-form").reset();
  byId("agenda-form-title").textContent = "Tambah Jadwal Baru";
  byId("agenda-submit").textContent = "Simpan Jadwal";
  byId("agenda-modal").classList.remove("hidden");
});
if (byId("close-agenda-modal")) byId("close-agenda-modal").addEventListener("click", () => {
  byId("agenda-modal").classList.add("hidden");
  byId("agenda-form").reset();
  editingAgendaRecord_ = null;
  byId("agenda-form-title").textContent = "Tambah Jadwal Baru";
  byId("agenda-submit").textContent = "Simpan Jadwal";
});
if (byId("agenda-detail-close")) byId("agenda-detail-close").addEventListener("click", closeAgendaDetail_);
if (byId("agenda-detail-edit")) byId("agenda-detail-edit").addEventListener("click", editSelectedAgenda_);
if (byId("agenda-detail-delete")) byId("agenda-detail-delete").addEventListener("click", deleteSelectedAgenda_);
if (byId("agenda-form")) byId("agenda-form").addEventListener("submit", async e => {
  e.preventDefault();
  const btn = byId("agenda-submit");
  const error = byId("agenda-error");
  btn.disabled = true;
  error.classList.add("hidden");
  const base = editingAgendaRecord_ ? {...editingAgendaRecord_} : {};
  const row = Object.assign(base, {
    nama_santri: byId("agenda-title").value.trim(),
    tanggal: getIsoForDate(byId("agenda-start").value),
    status: byId("agenda-color").value,
    evaluasi: byId("agenda-desc").value.trim(),
    tipe: "agenda_tahfidz",
    kehadiran: "",
    user: window.currentUser.username
  });
  try {
    const result = editingAgendaRecord_
      ? await window.dataSdk.update(row, true)
      : await window.dataSdk.create(row, true);
    if (!result || !result.isOk) throw new Error(result && result.message || 'Agenda gagal disimpan.');
    const wasEditing = !!editingAgendaRecord_;
    await refreshData();
    editingAgendaRecord_ = null;
    byId("agenda-modal").classList.add("hidden");
    e.target.reset();
    byId("agenda-form-title").textContent = "Tambah Jadwal Baru";
    btn.textContent = "Simpan Jadwal";
    showToast(wasEditing ? "Agenda berhasil diperbarui." : "Agenda tersimpan.");
  } catch (ex) {
    error.textContent = ex.message || "Agenda gagal disimpan.";
    error.classList.remove("hidden");
  } finally {
    btn.disabled = false;
  }
});

// INIT PWA
if ('serviceWorker' in navigator) {
  window.addEventListener('load', () => {
    navigator.serviceWorker.register('./sw.js').catch(err => console.log('SW registration failed:', err));
  });
}

// INIT APP
window.addEventListener("DOMContentLoaded", () => {
  setActiveInputDate_(todayKey(), false);
  updateAttendanceDraftUI_();
  if (byId("rekap-bulan-input")) byId("rekap-bulan-input").value = new Date().toISOString().slice(0, 7);
  populateJuz(); populateBaris(); setupTipeSetoranToggle();
  checkAuth();
});