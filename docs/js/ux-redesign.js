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
    "view-agenda": { kicker:"JADWAL LEMBAGA", title:"Kalender & Agenda", subtitle:"Pantau jadwal kegiatan, ujian, dan agenda pembelajaran." },
    "view-guru": { kicker:"PENGELOLAAN LEMBAGA", title:"Administrasi", subtitle:"Kelola data santri, Halaqah, akun, dan pemeriksaan sistem." }
  };
  const textNode = (button, text) => {
    if (!button) return;
    const nodes = Array.from(button.childNodes).filter(n => n.nodeType === Node.TEXT_NODE && n.textContent.trim());
    if (nodes.length) nodes[nodes.length - 1].textContent = " " + text;
    button.setAttribute("aria-label", text);
  };
  function updateNavigationLabels() {
    textNode($("nav-dashboard"), "Beranda");
    textNode($("nav-input"), "Kegiatan");
    textNode($("nav-laporan"), "Laporan");
    textNode($("nav-agenda"), "Agenda");
    textNode($("nav-guru"), "Pengaturan");
    const labels = {
      "nav-bottom-input":"Input",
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
      return String(record.surah || "").toLowerCase().includes("iqra")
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
  function improveEmptyAndLoadingStates() {
    document.querySelectorAll("button").forEach(button => {
      if (!button.getAttribute("aria-label") && button.title) button.setAttribute("aria-label", button.title);
    });
    const search = $("search-input-cepat");
    if (search) search.setAttribute("aria-label", "Cari santri berdasarkan nama");
    const rosterSearch = $("global-student-search");
    if (rosterSearch) rosterSearch.setAttribute("aria-label", "Cari santri berdasarkan nama");
  }
  function wrapRender() {
    if (typeof window.render === "function" && !window.__rhsUxRenderWrapped) {
      const original = window.render;
      window.__rhsUxRenderWrapped = true;
      window.render = function () {
        const result = original.apply(this, arguments);
        renderRecentActivity();
        if (window.lucide) window.lucide.createIcons();
        return result;
      };
    }
  }
  function initialize() {
    document.documentElement.dataset.rhsDesign = "professional-v1";
    updateNavigationLabels();
    insertPageHeadings();
    addRecentActivityRegion();
    improveEmptyAndLoadingStates();
    wrapRender();
    window.addEventListener("rhs:data-loaded", renderRecentActivity);
    window.addEventListener("pageshow", () => { updateTodayLabels(); renderRecentActivity(); });
    window.addEventListener("online", () => {
      const badge = $("dash-connection-label");
      if (badge) badge.textContent = "Online";
    });
    window.addEventListener("offline", () => {
      const badge = $("dash-connection-label");
      if (badge) badge.textContent = "Offline";
    });
    renderRecentActivity();
    if (window.lucide) window.lucide.createIcons();
  }
  if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", initialize);
  else initialize();
})();