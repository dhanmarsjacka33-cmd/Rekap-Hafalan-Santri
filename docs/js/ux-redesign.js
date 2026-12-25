/* =========================================================
   RHS UX REDESIGN — progressive enhancement layer
   Keeps existing application actions and data model intact.
   ========================================================= */
(function () {
  "use strict";
  const $ = id => document.getElementById(id);
  const esc = value => String(value == null ? "" : value).replace(/[&<>"']/g, c =>
    ({ "&":"&amp;", "<":"&lt;", ">":"&gt;", '"':"&quot;", "'":"&#39;" }[c]));
  const pageInfo = {
    "view-input": { kicker:"KEGIATAN HARIAN", title:"Kegiatan Pembelajaran", subtitle:"Catat setoran, pembelajaran Iqra, dan presensi dari satu alur kerja." },
    "view-laporan": { kicker:"EVALUASI AKADEMIK", title:"Laporan & Evaluasi", subtitle:"Telusuri perkembangan santri, nilai, rapor, dan rekap pembelajaran." },
  };
  const textNode = (button, text) => {
    if (!button) return;
    const nodes = Array.from(button.childNodes).filter(n => n.nodeType === Node.TEXT_NODE && n.textContent.trim());
    if (nodes.length) nodes[nodes.length - 1].textContent = " " + text;
    button.setAttribute("aria-label", text);
  };
  function syncAppShellVisibility() {
    const app = $("main-ui");
    if (!app) return;
    document.body.classList.toggle("rhs-authenticated", !app.classList.contains("hidden"));
  }
  function watchAppShellVisibility() {
    const app = $("main-ui");
    if (!app) return;
    syncAppShellVisibility();
    if (typeof MutationObserver !== "undefined") {
      const observer = new MutationObserver(syncAppShellVisibility);
      observer.observe(app, { attributes:true, attributeFilter:["class"] });
    }
  }
  function updateNavigationLabels() {
    textNode($("nav-dashboard"), "Beranda");
    textNode($("nav-input"), "Kegiatan");
    textNode($("nav-santri"), "Santri");
    textNode($("nav-laporan"), "Laporan");
    textNode($("nav-agenda"), "Agenda");
    textNode($("nav-guru"), "Pengaturan");
    const labels = {
      "nav-bottom-input":"Kegiatan",
      "nav-bottom-santri":"Santri",
      "nav-bottom-presensi":"Presensi",
      "nav-bottom-agenda":"Agenda",
      "nav-bottom-admin":"Admin"
    };
    Object.keys(labels).forEach(id => {
      const button = $(id);
      if (button) {
        const span = button.querySelector("span");
        if (span) span.textContent = labels[id];
      }
    });
    const home = document.querySelector('.mobile-nav button[data-target="view-dashboard"] span');
    if (home) home.textContent = "Beranda";
  }
  function insertPageHeadings() {
    Object.keys(pageInfo).forEach(id => {
      const view = $(id);
      if (!view || view.querySelector(":scope > .rhs-page-heading")) return;
      const info = pageInfo[id];
      const heading = document.createElement("div");
      heading.className = "rhs-page-heading";
      heading.innerHTML =
        '<div><div class="rhs-page-kicker">' + esc(info.kicker) + '</div>' +
        '<h2>' + esc(info.title) + '</h2><p>' + esc(info.subtitle) + '</p></div>' +
        '<span class="rhs-page-meta"><i data-lucide="calendar-days" style="width:14px;height:14px"></i><span class="rhs-today-label">Hari ini</span></span>';
      view.insertBefore(heading, view.firstChild);
    });
    updateTodayLabels();
  }
  function updateTodayLabels() {
    const now = new Date();
    const label = new Intl.DateTimeFormat("id-ID", { weekday:"short", day:"numeric", month:"short" }).format(now);
    document.querySelectorAll(".rhs-today-label").forEach(el => el.textContent = label);
  }
  function addRecentActivityRegion() {
    const stats = document.querySelector("#view-dashboard #dash-ringkasan > section:nth-child(2)");
    if (!stats || $("rhs-recent-activity")) return;
    const section = document.createElement("section");
    section.id = "rhs-recent-activity";
    section.className = "canva-card rhs-recent-activity rounded-2xl p-5";
    section.innerHTML =
      '<div class="flex items-start justify-between gap-3 mb-2"><div><p class="rhs-page-kicker">JEJAK PEMBELAJARAN</p>' +
      '<h3 class="text-base font-bold text-stone-800">Aktivitas terbaru</h3>' +
      '<p class="text-xs text-stone-500 mt-1">Catatan pembelajaran yang paling baru tersimpan.</p></div>' +
      '<button type="button" id="rhs-open-history" class="btn-outline text-xs px-3">Buka riwayat</button></div>' +
      '<div id="rhs-recent-activity-list" aria-live="polite"></div>';
    stats.insertAdjacentElement("afterend", section);
    $("rhs-open-history").addEventListener("click", () => {
      const nav = $("nav-laporan");
      if (nav) nav.click();
      setTimeout(() => {
        if (typeof window.switchRaporTab === "function") window.switchRaporTab("lap-2");
        const target = $("lap-2");
        if (target) target.scrollIntoView({ behavior:"smooth", block:"start" });
      }, 100);
    });
  }
  function formatDate(value) {
    if (!value) return "Tanggal tidak tersedia";
    const d = new Date(value);
    return Number.isNaN(d.getTime()) ? String(value) : new Intl.DateTimeFormat("id-ID",{day:"numeric",month:"short"}).format(d);
  }
  function activityKind(record) {
    const type = String(record.tipe || "").toLowerCase();
    if (type === "ujian_semester") return { icon:"clipboard-check", label:"Penilaian ujian" };
    if (type === "setoran_kehadiran") {
      const location = String(record.juz || "") + " " + String(record.surah || "");
      return location.toLowerCase().includes("iqra")
        ? { icon:"book-open", label:"Pembelajaran Iqra" }
        : { icon:"book-check", label:"Setoran Al-Qur'an" };
    }
    if (type.includes("kehadiran")) return { icon:"calendar-check", label:"Presensi" };
    return { icon:"notebook-text", label:"Aktivitas pembelajaran" };
  }
  function renderRecentActivity() {
    const list = $("rhs-recent-activity-list");
    if (!list) return;
    const records = Array.isArray(window.records) ? window.records.slice() : [];
    const activity = records.filter(r => r && r.tipe && r.tanggal)
      .sort((a,b) => new Date(b.tanggal).getTime() - new Date(a.tanggal).getTime())
      .slice(0,5);
    if (!activity.length) {
      list.innerHTML = '<p class="text-xs text-stone-500 py-4">Belum ada aktivitas yang dapat ditampilkan.</p>';
      return;
    }
    list.innerHTML = activity.map(r => {
      const meta = activityKind(r);
      const name = r.nama_santri || r.nama || "Santri";
      const detail = [r.halaqah || "", r.kelas ? "Kelas " + r.kelas : "", r.surah || r.status || ""].filter(Boolean).join(" · ");
      return '<div class="rhs-activity-item"><span class="rhs-activity-icon"><i data-lucide="' + esc(meta.icon) + '" style="width:16px;height:16px"></i></span>' +
        '<div class="rhs-activity-copy"><strong>' + esc(name) + '</strong><span>' + esc(meta.label) + (detail ? " · " + esc(detail) : "") + '</span></div>' +
        '<time class="rhs-activity-date">' + esc(formatDate(r.tanggal)) + '</time></div>';
    }).join("");
    if (window.lucide) window.lucide.createIcons();
  }
  function ensureStudentView() {
    if ($("view-santri")) return;
    const anchor = $("view-laporan");
    if (!anchor || !anchor.parentElement) return;
    const view = document.createElement("div");
    view.id = "view-santri";
    view.className = "space-y-5 hidden soft-enter pb-24";
    view.innerHTML =
      '<div class="rhs-page-heading"><div><div class="rhs-page-kicker">DATA & PERKEMBANGAN</div><h2>Direktori Santri</h2><p>Cari santri, lihat program, aktivitas terakhir, dan perjalanan belajarnya.</p></div><span class="rhs-page-meta" id="rhs-santri-total">0 santri</span></div>' +
      '<section class="canva-card rounded-2xl p-4 sm:p-5">' +
      '<div class="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">' +
      '<div class="sm:col-span-2"><label class="block text-xs font-semibold mb-1" for="rhs-santri-search">Cari santri</label><input id="rhs-santri-search" class="field-input" type="search" placeholder="Nama santri..." autocomplete="off"></div>' +
      '<div><label class="block text-xs font-semibold mb-1" for="rhs-santri-program">Program</label><select id="rhs-santri-program" class="field-input"><option value="">Semua Program</option><option value="Tahfidz">Tahfidz</option><option value="Tahsin">Tahsin/Iqra</option><option value="none">Belum ditentukan</option></select></div>' +
      '<div><label class="block text-xs font-semibold mb-1" for="rhs-santri-hall">Halaqah</label><select id="rhs-santri-hall" class="field-input"><option value="">Semua Halaqah</option></select></div>' +
      '<div><label class="block text-xs font-semibold mb-1" for="rhs-santri-class">Kelas</label><select id="rhs-santri-class" class="field-input"><option value="">Semua Kelas</option></select></div>' +
      '<div class="sm:col-span-2 flex items-end gap-2"><div class="flex gap-2 flex-wrap" id="rhs-santri-status-filter"><button type="button" data-status="Aktif" class="chip active">Aktif</button><button type="button" data-status="Nonaktif" class="chip">Nonaktif</button><button type="button" data-status="" class="chip">Semua Status</button></div><button type="button" id="rhs-santri-reset" class="btn-outline text-xs px-3 ml-auto">Reset</button></div>' +
      '</div></section>' +
      '<div class="flex items-center justify-between gap-3"><p id="rhs-santri-count" class="text-xs text-stone-500">Memuat daftar...</p><div class="flex items-center gap-2"><p class="text-[11px] text-stone-400 hidden sm:block">Pilih kartu untuk membuka profil.</p><button type="button" id="rhs-add-student" class="canva-button hidden px-3 text-xs">Tambah Santri</button></div></div>' +
      '<div id="rhs-student-directory" class="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-3 gap-3"></div>' +
      '<section id="rhs-student-detail" class="hidden canva-card rounded-2xl p-4 sm:p-6"></section>';
    anchor.parentElement.insertBefore(view, anchor);
    const inputIds = ["rhs-santri-search","rhs-santri-program","rhs-santri-hall","rhs-santri-class"];
    inputIds.forEach(id => $(id)?.addEventListener("input", renderStudentDirectory));
    $("rhs-add-student")?.addEventListener("click", () => {
      if (window.currentUser && window.currentUser.role === "Admin" && typeof window.openProfileModal === "function") {
        window.openProfileModal("student");
      }
    });
    updateDirectoryPermissions();
    $("rhs-santri-reset")?.addEventListener("click", () => {
      $("rhs-santri-search").value = "";
      $("rhs-santri-program").value = "";
      $("rhs-santri-hall").value = "";
      $("rhs-santri-class").value = "";
      setStudentStatusFilter("Aktif");
      renderStudentDirectory();
    });
    $("rhs-santri-status-filter")?.querySelectorAll("button").forEach(button => {
      button.addEventListener("click", () => {
        setStudentStatusFilter(button.dataset.status || "");
        renderStudentDirectory();
      });
    });
  }
  let activeStudentStatus = "Aktif";
  function updateDirectoryPermissions() {
    const addButton = $("rhs-add-student");
    if (addButton) addButton.classList.toggle("hidden", !(window.currentUser && window.currentUser.role === "Admin"));
  }
  function setStudentStatusFilter(status) {
    activeStudentStatus = status;
    $("rhs-santri-status-filter")?.querySelectorAll("button").forEach(button => {
      button.classList.toggle("active", (button.dataset.status || "") === status);
    });
  }
  function buildStudentActivityIndex() {
    const byId = new Map();
    const byLegacy = new Map();
    (Array.isArray(window.records) ? window.records : []).forEach(record => {
      if (!record) return;
      const id = String(record.santri_id || "").trim();
      const name = String(record.nama_santri || record.nama || "").trim().toLocaleLowerCase("id");
      const hall = String(record.halaqah || "").trim().toLocaleLowerCase("id");
      const klass = String(record.kelas || "").trim().toLocaleLowerCase("id");
      const key = [name, hall, klass].join("|");
      const target = id ? byId : byLegacy;
      const mapKey = id || key;
      if (!mapKey || mapKey === "||") return;
      if (!target.has(mapKey)) target.set(mapKey, []);
      target.get(mapKey).push(record);
    });
    const sortGroups = map => map.forEach(rows =>
      rows.sort((a,b) => new Date(b.tanggal || 0).getTime() - new Date(a.tanggal || 0).getTime())
    );
    sortGroups(byId);
    sortGroups(byLegacy);
    return { byId, byLegacy };
  }
  function studentRecords(student, index) {
    const activityIndex = index || buildStudentActivityIndex();
    const id = String(student.id || "").trim();
    if (id && activityIndex.byId.has(id)) return activityIndex.byId.get(id);
    const legacyKey = [
      String(student.nama || "").trim().toLocaleLowerCase("id"),
      String(student.halaqah || "").trim().toLocaleLowerCase("id"),
      String(student.kelas || "").trim().toLocaleLowerCase("id")
    ].join("|");
    return activityIndex.byLegacy.get(legacyKey) || [];
  }
  function studentProgram(student) {
    if (typeof window.getHalaqahProgram === "function") return window.getHalaqahProgram(student) || "";
    return student.jenis_program || "";
  }
  function studentActivityDescription(record) {
    const type = String(record.tipe || "").toLowerCase();
    if (type === "ujian_semester") {
      const score = record.ayat === "" || record.ayat == null ? "Belum ada nilai" : "Nilai " + record.ayat;
      return "Ujian · " + (record.surah || "Kategori belum ditentukan") + " · " + score +
        " · " + (record.status_penilaian || "Status belum dicatat");
    }
    if (type === "setoran_kehadiran") {
      const location = [record.juz, record.surah].filter(Boolean).join(" · ");
      const moduleText = (String(record.juz || "") + " " + String(record.surah || "")).toLowerCase().includes("iqra")
        ? "Iqra" : "Al-Qur'an";
      return "Pembelajaran " + moduleText + (location ? " · " + location : "") +
        (record.ayat ? " · Ayat " + record.ayat : "");
    }
    if (record.kehadiran) return "Presensi · " + record.kehadiran;
    return record.tipe || "Aktivitas pembelajaran";
  }
  function renderStudentDirectory() {
    ensureStudentView();
    const list = $("rhs-student-directory");
    if (!list) return;
    const students = Array.isArray(window.masterSantri) ? window.masterSantri : [];
    const hallSelect = $("rhs-santri-hall");
    const classSelect = $("rhs-santri-class");
    const fillOptions = (select, values, first) => {
      if (!select) return;
      const current = select.value;
      const unique = Array.from(new Set(values.filter(Boolean))).sort((a,b)=>String(a).localeCompare(String(b),"id",{numeric:true}));
      select.innerHTML = '<option value="">' + first + '</option>' + unique.map(v=>'<option value="' + esc(v) + '">' + esc(v) + '</option>').join("");
      if (unique.includes(current)) select.value = current;
    };
    fillOptions(hallSelect, students.map(s=>s.halaqah), "Semua Halaqah");
    fillOptions(classSelect, students.map(s=>s.kelas), "Semua Kelas");
    const query = String($("rhs-santri-search")?.value || "").trim().toLocaleLowerCase("id");
    const programFilter = $("rhs-santri-program")?.value || "";
    const hallFilter = hallSelect?.value || "";
    const classFilter = classSelect?.value || "";
    const activityIndex = buildStudentActivityIndex();
    const filtered = students.filter(student => {
      const status = String(student.status || "Aktif").trim().toLocaleLowerCase("id");
      if (activeStudentStatus && status !== activeStudentStatus.toLocaleLowerCase("id")) return false;
      if (query && !String(student.nama || "").toLocaleLowerCase("id").includes(query)) return false;
      const program = studentProgram(student);
      if (programFilter === "none" ? !!program : (programFilter && program !== programFilter)) return false;
      if (hallFilter && String(student.halaqah || "") !== hallFilter) return false;
      if (classFilter && String(student.kelas || "") !== classFilter) return false;
      return true;
    }).sort((a,b)=>String(a.nama||"").localeCompare(String(b.nama||""),"id"));
    $("rhs-santri-total").textContent = students.length + " santri";
    $("rhs-santri-count").textContent = filtered.length + " dari " + students.length + " santri";
    if (!filtered.length) {
      list.innerHTML = '<div class="canva-card rounded-xl p-6 text-center text-sm text-stone-500 sm:col-span-2 xl:col-span-3">Tidak ada santri yang sesuai dengan filter.</div>';
      return;
    }
    list.innerHTML = filtered.map(student => {
      const activity = studentRecords(student, activityIndex);
      const latest = activity[0];
      const program = studentProgram(student);
      const latestType = latest ? studentActivityDescription(latest) : "Belum ada catatan aktivitas";
      const active = String(student.status || "Aktif").toLowerCase() === "aktif";
      return '<button type="button" class="rhs-student-card canva-card rounded-2xl p-4 text-left" data-student-id="' + esc(student.id) + '">' +
        '<div class="flex items-start justify-between gap-3"><div class="min-w-0"><p class="font-bold text-sm text-stone-900 truncate">' + esc(student.nama || "Tanpa nama") + '</p>' +
        '<p class="text-xs text-stone-500 mt-1">Kelas ' + esc(student.kelas || "—") + ' · ' + esc(student.halaqah || "Belum ada Halaqah") + '</p></div>' +
        '<span class="rhs-student-status ' + (active ? "is-active" : "is-inactive") + '">' + (active ? "Aktif" : "Nonaktif") + '</span></div>' +
        '<div class="flex items-center gap-2 mt-4"><span class="rhs-program-pill">' + esc(program || "Program belum ditentukan") + '</span><span class="text-[11px] text-stone-400">' + activity.length + ' catatan</span></div>' +
        '<div class="mt-3 pt-3 border-t border-stone-100"><p class="text-[10px] uppercase tracking-wider font-bold text-stone-400">Aktivitas terakhir · ' + (latest ? esc(formatDate(latest.tanggal)) : "—") + '</p>' +
        '<p class="text-xs text-stone-600 mt-1 line-clamp-2">' + esc(latestType) + '</p></div></button>';
    }).join("");
    list.querySelectorAll(".rhs-student-card").forEach(button => {
      button.addEventListener("click", () => {
        const student = filtered.find(s => String(s.id) === String(button.dataset.studentId));
        if (student) renderStudentDetail(student);
      });
    });
    if (window.lucide) window.lucide.createIcons();
  }
  function renderStudentDetail(student) {
    const detail = $("rhs-student-detail");
    if (!detail) return;
    const rows = studentRecords(student, buildStudentActivityIndex());
    const program = studentProgram(student);
    const latestSetoran = rows.find(r => r.tipe === "setoran_kehadiran");
    const latestExam = rows.find(r => r.tipe === "ujian_semester");
    const active = String(student.status || "Aktif").toLowerCase() === "aktif";
    const timeline = rows.slice(0,10).map(record =>
      '<div class="rhs-timeline-item"><span class="rhs-timeline-dot"></span><div class="min-w-0 flex-1"><p class="text-xs font-semibold text-stone-800">' + esc(studentActivityDescription(record)) + '</p>' +
      '<p class="text-[10px] text-stone-500 mt-1">' + esc(formatDate(record.tanggal)) + ' · ' + esc(record.halaqah || student.halaqah || "Halaqah tidak tercatat") + '</p></div></div>'
    ).join("");
    detail.innerHTML =
      '<div class="flex items-start justify-between gap-3"><div><p class="rhs-page-kicker">PROFIL SANTRI</p><h3 class="text-xl font-bold text-stone-900">' + esc(student.nama || "Tanpa nama") + '</h3>' +
      '<p class="text-xs text-stone-500 mt-1">Kelas ' + esc(student.kelas || "—") + ' · ' + esc(student.halaqah || "Halaqah belum ditentukan") + '</p></div>' +
      '<button type="button" id="rhs-close-student-detail" class="btn-outline px-3 text-xs">Tutup</button></div>' +
      '<div class="flex flex-wrap gap-2 mt-3"><span class="rhs-program-pill">' + esc(program || "Program belum ditentukan") + '</span><span class="rhs-student-status ' + (active ? "is-active" : "is-inactive") + '">' + (active ? "Aktif" : "Nonaktif") + '</span></div>' +
      '<div class="grid grid-cols-1 sm:grid-cols-3 gap-3 mt-5">' +
      '<div class="rhs-profile-stat"><span>Total catatan</span><strong>' + rows.length + '</strong></div>' +
      '<div class="rhs-profile-stat"><span>Setoran terakhir</span><strong>' + (latestSetoran ? esc(formatDate(latestSetoran.tanggal)) : "—") + '</strong></div>' +
      '<div class="rhs-profile-stat"><span>Ujian terakhir</span><strong>' + (latestExam ? esc(formatDate(latestExam.tanggal)) : "—") + '</strong></div></div>' +
      '<div class="flex flex-wrap gap-2 mt-5">' + (active ? '<button type="button" id="rhs-student-open-report" class="canva-button px-4 text-xs">Buka rapor santri</button>' : '<span class="text-xs text-stone-500 py-2">Rapor untuk santri nonaktif tersedia melalui arsip/laporan historis.</span>') +
      (window.currentUser && window.currentUser.role === "Admin" ? '<button type="button" id="rhs-student-edit" class="btn-outline px-4 text-xs">Edit identitas</button>' : '') + '</div>' +
      '<div class="border-t border-stone-100 mt-5 pt-4"><h4 class="font-bold text-sm text-stone-800 mb-3">Riwayat pembelajaran terbaru</h4>' +
      (timeline || '<p class="text-xs text-stone-500 py-4">Belum ada riwayat pembelajaran.</p>') + '</div>';
    detail.classList.remove("hidden");
    detail.scrollIntoView({behavior:"smooth",block:"start"});
    $("rhs-close-student-detail")?.addEventListener("click",()=>detail.classList.add("hidden"));
    $("rhs-student-open-report")?.addEventListener("click",()=>{
      const nav=$("nav-laporan"); if(nav) nav.click();
      setTimeout(()=>{
        const select=$("laporan-siswa");
        if(select && student.id && Array.from(select.options).some(o=>o.value===String(student.id))){
          select.value=String(student.id);select.dispatchEvent(new Event("change",{bubbles:true}));
        }
        if(typeof window.goReportSection==="function") window.goReportSection("section-rapor-santri","lap-1");
      },120);
    });
    $("rhs-student-edit")?.addEventListener("click",()=>{
      if(typeof window.openProfileModal==="function") window.openProfileModal("student",student);
    });
  }
  function buildMobileMoreMenu() {
    const panel=$("rhs-mobile-more-panel");
    const trigger=$("nav-bottom-more");
    if(!panel||!trigger) return;
    const roleTag = window.currentUser ? String(window.currentUser.role || "User") : "Unknown";
    if(panel.dataset.role === roleTag) return;
    panel.dataset.role = roleTag;
    const isAdmin=!!(window.currentUser&&window.currentUser.role==="Admin");
    const options=[
      {label:"Presensi roster",icon:"calendar-check",action:()=>{ $("nav-input")?.click();setTimeout(()=>$("mode-roster-btn")?.click(),80); }},
      ...(isAdmin?[
        {label:"Kalender & agenda",icon:"calendar",action:()=>$("nav-agenda")?.click()},
        {label:"Administrasi",icon:"settings",action:()=>$("nav-guru")?.click()}
      ]:[]),
      {label:"Panduan",icon:"circle-help",action:()=>($("admin-help-btn")||$("input-help-btn")||$("laporan-help-btn"))?.click()}
    ];
    panel.innerHTML=options.map((item,index)=>
      '<button type="button" role="menuitem" class="rhs-more-item" data-index="' + index + '"><i data-lucide="' + item.icon + '" style="width:17px;height:17px"></i><span>' + item.label + '</span></button>'
    ).join("");
    panel.querySelectorAll("button").forEach(button=>{
      button.addEventListener("click",()=>{
        panel.classList.add("hidden");trigger.setAttribute("aria-expanded","false");
        options[Number(button.dataset.index)]?.action();
      });
    });
    if(trigger.dataset.bound !== "1") {
      trigger.dataset.bound = "1";
      trigger.addEventListener("click",()=>{
        const open=panel.classList.toggle("hidden");
        trigger.setAttribute("aria-expanded",String(!open));
        trigger.classList.toggle("is-open",!open);
      });
      document.addEventListener("click",event=>{
        if(!panel.contains(event.target)&&!trigger.contains(event.target)){
          panel.classList.add("hidden");trigger.setAttribute("aria-expanded","false");trigger.classList.remove("is-open");
        }
      });
    }
    if(window.lucide)window.lucide.createIcons();
  }
    function improveEmptyAndLoadingStates() {
    document.querySelectorAll("button").forEach(button => {
      if (!button.getAttribute("aria-label") && button.title) button.setAttribute("aria-label", button.title);
    });
    const search = $("search-input-cepat");
    if (search) search.setAttribute("aria-label", "Cari santri berdasarkan nama");
    const rosterSearch = $("global-student-search");
    if (rosterSearch) rosterSearch.setAttribute("aria-label", "Cari santri berdasarkan nama");
  }
  function renderConnectionState() {
    const online = typeof navigator === "undefined" ? true : !!navigator.onLine;
    const loadState = String(window.RHS_DATA_LOAD_STATE || "");
    let label = "Belum diperiksa";
    let state = "pending";
    if (!online) { label = "Internet offline"; state = "offline"; }
    else if (loadState === "loading") { label = "Menghubungkan backend"; state = "loading"; }
    else if (loadState === "loaded") { label = "Data tersambung"; state = "success"; }
    else if (loadState === "error") { label = "Backend tidak dapat diakses"; state = "error"; }
    else if (online) { label = "Menunggu koneksi data"; state = "pending"; }

    const badge = $("dash-connection-status");
    const dot = $("dash-connection-dot");
    const labelNode = $("dash-connection-label");
    if (badge && dot && labelNode) {
      labelNode.textContent = label;
      badge.className = state === "success"
        ? "inline-flex items-center gap-2 bg-[#26372d] rounded-full px-3 py-2 text-xs font-semibold text-emerald-200"
        : state === "error" || state === "offline"
          ? "inline-flex items-center gap-2 bg-rose-950/70 rounded-full px-3 py-2 text-xs font-semibold text-rose-200"
          : "inline-flex items-center gap-2 bg-[#26372d] rounded-full px-3 py-2 text-xs font-semibold text-amber-100";
      dot.className = state === "success" ? "w-2 h-2 rounded-full bg-emerald-400" :
        state === "error" || state === "offline" ? "w-2 h-2 rounded-full bg-rose-400" :
          "w-2 h-2 rounded-full bg-amber-300";
    }
    const inputBadge = $("input-connection-status");
    if (inputBadge) {
      inputBadge.className = state === "success"
        ? "inline-flex items-center gap-1.5 rounded-full bg-emerald-50 text-emerald-800 px-2.5 py-1 text-xs font-semibold"
        : state === "error" || state === "offline"
          ? "inline-flex items-center gap-1.5 rounded-full bg-rose-50 text-rose-800 px-2.5 py-1 text-xs font-semibold"
          : "inline-flex items-center gap-1.5 rounded-full bg-amber-50 text-amber-900 px-2.5 py-1 text-xs font-semibold";
      const dotNode = inputBadge.querySelector("span:first-child");
      const textNode = inputBadge.querySelector(".connection-label");
      if (dotNode) dotNode.className = state === "success" ? "w-2 h-2 rounded-full bg-emerald-500" :
        state === "error" || state === "offline" ? "w-2 h-2 rounded-full bg-rose-500" :
          "w-2 h-2 rounded-full bg-amber-500";
      if (textNode) textNode.textContent = label;
      inputBadge.setAttribute("role", "status");
      inputBadge.setAttribute("aria-live", "polite");
    }
  }
  function wrapRender() {
    if (typeof window.render === "function" && !window.__rhsUxRenderWrapped) {
      const original = window.render;
      window.__rhsUxRenderWrapped = true;
      window.render = function () {
        const result = original.apply(this, arguments);
        renderRecentActivity();
        const studentView = $("view-santri");
        if (studentView && !studentView.classList.contains("hidden")) renderStudentDirectory();
        if (window.lucide) window.lucide.createIcons();
        return result;
      };
    }
  }
  function initialize() {
    document.documentElement.dataset.rhsDesign = "professional-v1";
    watchAppShellVisibility();
    updateNavigationLabels();
    ensureStudentView();
    $("nav-santri")?.addEventListener("click", renderStudentDirectory);
    insertPageHeadings();
    addRecentActivityRegion();
    improveEmptyAndLoadingStates();
    buildMobileMoreMenu();
    wrapRender();
    if (typeof window.applyRole === "function" && !window.__rhsUxApplyRoleWrapped) {
      const originalApplyRole = window.applyRole;
      window.__rhsUxApplyRoleWrapped = true;
      window.applyRole = function () {
        const result = originalApplyRole.apply(this, arguments);
        syncAppShellVisibility();
        buildMobileMoreMenu();
        updateDirectoryPermissions();
        return result;
      };
    }
    window.addEventListener("rhs:data-loading", renderConnectionState);
    window.addEventListener("rhs:data-loaded", renderConnectionState);
    window.addEventListener("rhs:data-load-failed", renderConnectionState);
    window.addEventListener("online", renderConnectionState);
    window.addEventListener("offline", renderConnectionState);
    window.addEventListener("rhs:data-loaded", renderRecentActivity);
    window.addEventListener("rhs:data-loaded", () => {
      const studentView = $("view-santri");
      if (studentView && !studentView.classList.contains("hidden")) renderStudentDirectory();
    });
    window.addEventListener("pageshow", () => {
      updateTodayLabels();
      renderRecentActivity();
      renderConnectionState();
    });
    renderRecentActivity();
    renderConnectionState();
    if (window.lucide) window.lucide.createIcons();
  }
  if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", initialize);
  else initialize();
})();