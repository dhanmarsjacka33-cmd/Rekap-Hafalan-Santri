/* ============================================================
 * PROGRAM HALAQAH & GRADEBOOK AKADEMIK
 * - Jenis program master: Tahfidz / Tahsin
 * - Snapshot ID Halaqah/program/periode saat transaksi dibuat
 * - UTS/UAS Tahfidz dan Tahsin/Iqra dipisahkan
 * - Data ujian lama yang ambigu ditampilkan untuk verifikasi manual
 * ============================================================ */
(function () {
  "use strict";

  const PROGRAMS = ["Tahfidz", "Tahsin"];
  const EXAM_TYPES = [
    "UTS Tahfidz",
    "UAS Tahfidz",
    "UTS Tahsin/Iqra",
    "UAS Tahsin/Iqra"
  ];
  const GRADE_STATUSES = ["Sudah Dinilai", "Belum Dinilai", "Tidak Mengikuti", "Dikecualikan"];
  const $ = id => document.getElementById(id);
  const escText = value => String(value == null ? "" : value)
    .replace(/[&<>"']/g, c => ({ "&":"&amp;", "<":"&lt;", ">":"&gt;", '"':"&quot;", "'":"&#39;" }[c]));
  const norm = value => String(value || "").normalize("NFKC").replace(/\s+/g, " ").trim().toLocaleLowerCase("id");

  function findHall(studentOrName) {
    const halls = Array.isArray(window.masterHalaqah) ? window.masterHalaqah : [];
    const id = studentOrName && typeof studentOrName === "object" ? String(studentOrName.halaqah_id || "") : "";
    if (id) {
      const byId = halls.find(h => String(h.id || "") === id);
      if (byId) return byId;
    }
    const name = studentOrName && typeof studentOrName === "object" ? studentOrName.halaqah : studentOrName;
    const matches = halls.filter(h => norm(h.nama) === norm(name));
    return matches.length === 1 ? matches[0] : null;
  }

  window.getHalaqahProgram = function (studentOrName) {
    if (studentOrName && typeof studentOrName === "object" &&
        PROGRAMS.includes(String(studentOrName.jenis_program || ""))) {
      return String(studentOrName.jenis_program);
    }
    const hall = findHall(studentOrName);
    return hall && PROGRAMS.includes(String(hall.jenis_program || "")) ? hall.jenis_program : "";
  };

  function getHalaqahId(studentOrName) {
    const hall = findHall(studentOrName);
    return hall ? String(hall.id || "") : "";
  }

  function setError(id, message) {
    const node = $(id);
    if (!node) return;
    node.textContent = message;
    node.classList.remove("hidden");
  }

  function ensureProfileProgramField() {
    const anchor = $("modal-halaqah-wrap");
    const form = $("profile-form");
    if (!anchor || !form || $("profile-program-wrap")) return;
    const wrapper = document.createElement("div");
    wrapper.id = "profile-program-wrap";
    wrapper.innerHTML =
      '<label for="profile-program" class="block text-sm font-semibold mb-1">Jenis Program Halaqah</label>' +
      '<select id="profile-program" class="field-input" required>' +
      '<option value="">Pilih program</option>' +
      '<option value="Tahfidz">Tahfidz</option>' +
      '<option value="Tahsin">Tahsin / Iqra</option>' +
      '</select>' +
      '<p class="text-xs text-stone-500 mt-1">Jenis program menjadi acuan input, rekap ujian, dan laporan.</p>';
    anchor.insertAdjacentElement("afterend", wrapper);
  }

  function setProgramFieldForModal(type, data) {
    ensureProfileProgramField();
    const wrapper = $("profile-program-wrap");
    const select = $("profile-program");
    if (!wrapper || !select) return;
    const isStudent = type === "student";
    wrapper.classList.toggle("hidden", isStudent);
    select.required = !isStudent;
    if (isStudent) {
      select.value = "";
    } else {
      select.value = PROGRAMS.includes(String(data && data.jenis_program || ""))
        ? String(data.jenis_program) : "";
    }
  }

  const originalOpenSetoran = window.openSetoran;
  if (typeof originalOpenSetoran === "function") {
    window.openSetoran = function (student) {
      const result = originalOpenSetoran.apply(this, arguments);
      const program = window.getHalaqahProgram(student);
      const typeSelect = $("f-tipe-setoran");
      if (typeSelect) {
        // Jenis program Halaqah menentukan modul yang boleh digunakan.
        if (program === "Tahsin" || program === "Tahfidz") {
          typeSelect.value = program === "Tahsin" ? "Iqra" : "Al-Quran";
          typeSelect.disabled = true;
        } else {
          typeSelect.disabled = false;
        }
        typeSelect.dispatchEvent(new Event("change"));
      }
      const meta = $("selected-meta");
      if (meta) meta.textContent = String(student.halaqah || "") + " · " +
        (program || "Program belum ditentukan") + " · Kelas " + String(student.kelas || "");
      return result;
    };
  }

  const originalOpenProfileModal = window.openProfileModal;
  if (typeof originalOpenProfileModal === "function") {
    window.openProfileModal = function (type, data) {
      window.__rhsProgramModalState = { type: type, data: data || null };
      const result = originalOpenProfileModal.apply(this, arguments);
      setProgramFieldForModal(type, data || null);
      return result;
    };
  }

  function bindProfileSubmit() {
    const form = $("profile-form");
    if (!form || form.dataset.programBound === "1") return;
    form.dataset.programBound = "1";
    form.addEventListener("submit", async function (event) {
      event.preventDefault();
      event.stopImmediatePropagation();
      const state = window.__rhsProgramModalState || {};
      const isStudent = state.type === "student";
      const name = $("profile-name") ? $("profile-name").value.trim() : "";
      const hallName = $("profile-halaqah") ? $("profile-halaqah").value.trim() : "";
      const className = $("profile-class") ? $("profile-class").value.trim() : "";
      const program = $("profile-program") ? $("profile-program").value : "";
      const error = $("profile-error");
      if (error) error.classList.add("hidden");
      if (!name || !hallName || (isStudent && !className)) {
        setError("profile-error", "Nama, Halaqah, dan Kelas (untuk santri) wajib diisi.");
        return;
      }
      const sameOriginalHall = !!(state.data &&
        norm(hallName) === norm(state.data.halaqah || ""));
      const linkedHall = isStudent
        ? findHall(sameOriginalHall && state.data.halaqah_id
          ? { halaqah_id: state.data.halaqah_id, halaqah: hallName }
          : hallName)
        : null;
      if (isStudent && !linkedHall) {
        setError("profile-error", "Pilih Halaqah yang sudah terdaftar pada Master Halaqah.");
        return;
      }
      if (!isStudent && !PROGRAMS.includes(program)) {
        setError("profile-error", "Tentukan Jenis Program Halaqah terlebih dahulu.");
        return;
      }
      if (typeof cropper !== "undefined" && cropper && $("btn-crop")) $("btn-crop").click();
      const photo = $("profile-foto") ? $("profile-foto").value.trim() : "";
      const submit = $("profile-submit");
      if (submit) submit.disabled = true;
      try {
        let result;
        if (isStudent) {
          const payload = {
            id: state.data && state.data.id,
            nama: name,
            kelas: className,
            halaqah: linkedHall.nama,
            halaqah_id: linkedHall.id,
            foto: photo,
            status: "Aktif",
            user: window.currentUser && window.currentUser.username
          };
          result = payload.id
            ? await window.dataSdk.updateSantri(payload)
            : await window.dataSdk.createSantri(payload);
        } else {
          const payload = {
            id: state.data && state.data.id,
            nama: hallName,
            guru: name,
            status: "Aktif",
            sumber: state.data && state.data.sumber || "custom",
            jenis_program: program,
            user: window.currentUser && window.currentUser.username
          };
          result = payload.id
            ? await window.dataSdk.updateHalaqah(payload)
            : await window.dataSdk.createHalaqah(payload);
        }
        if (!result || !result.isOk) throw new Error(result && result.message || "Gagal menyimpan data.");
        if (typeof closeProfileModal === "function") closeProfileModal();
        if (typeof refreshData === "function") await refreshData();
        if (typeof showToast === "function") showToast(isStudent ? "Data santri tersimpan." : "Halaqah dan jenis program tersimpan.");
      } catch (errorObject) {
        setError("profile-error", errorObject && errorObject.message || "Terjadi kesalahan saat menyimpan.");
      } finally {
        if (submit) submit.disabled = false;
      }
    }, true);
  }

  function labelHallPrograms() {
    const list = $("teacher-list");
    if (!list) return;
    const halls = (window.masterHalaqah || []).filter(h => h.status === "Aktif")
      .sort((a, b) => String(a.nama || "").localeCompare(String(b.nama || ""), "id", { numeric: true }));
    Array.from(list.children).forEach((card, index) => {
      const target = card.querySelector(".teacher-halaqah");
      const hall = halls[index];
      if (!target || !hall) return;
      target.textContent = String(hall.nama || "") + " · " +
        (PROGRAMS.includes(hall.jenis_program) ? hall.jenis_program : "Program belum ditentukan");
    });
  }

  const originalRenderTeachers = window.renderTeachers;
  if (typeof originalRenderTeachers === "function") {
    window.renderTeachers = function () {
      const result = originalRenderTeachers.apply(this, arguments);
      labelHallPrograms();
      return result;
    };
  }

  function ensureExamMetadataFields() {
    const form = $("ujian-form");
    if (!form) return;
    if (!$("u-tahun-ajaran")) {
      const firstGrid = form.querySelector(".grid");
      if (!firstGrid) return;
      const metadata = document.createElement("div");
      metadata.id = "ujian-academic-metadata";
      metadata.className = "grid grid-cols-1 sm:grid-cols-3 gap-3";
      metadata.innerHTML =
        '<div><label class="block text-sm font-semibold mb-1" for="u-tahun-ajaran">Tahun Ajaran</label>' +
        '<input id="u-tahun-ajaran" type="text" class="field-input" placeholder="Contoh: 2026/2027" maxlength="30" required></div>' +
        '<div><label class="block text-sm font-semibold mb-1" for="u-semester">Semester</label>' +
        '<select id="u-semester" class="field-input" required><option value="">Pilih semester</option><option value="Ganjil">Ganjil</option><option value="Genap">Genap</option></select></div>' +
        '<div><label class="block text-sm font-semibold mb-1" for="u-status-penilaian">Status Penilaian</label>' +
        '<select id="u-status-penilaian" class="field-input">' +
        GRADE_STATUSES.map(v => '<option value="' + escText(v) + '">' + escText(v) + '</option>').join("") +
        '</select></div>';
      firstGrid.insertAdjacentElement("afterend", metadata);
    }

    // Elemen keterangan program tetap dibuat, termasuk pada halaman yang
    // sudah mempunyai field tahun ajaran/semester statis di HTML.
    if (!$("u-program-status")) {
      const anchor = $("u-score-fields") || $("u-score-hint") || $("u-catatan")?.parentElement;
      if (anchor) {
        const programInfo = document.createElement("p");
        programInfo.id = "u-program-status";
        programInfo.className = "text-xs rounded-lg bg-white border border-amber-200 px-3 py-2 text-amber-900";
        anchor.insertAdjacentElement("beforebegin", programInfo);
      }
    }
  }

  function setExamTypeOptions(student) {
    ensureExamMetadataFields();
    const select = $("u-tipe");
    const status = $("u-program-status");
    if (!select) return;
    const program = window.getHalaqahProgram(student);
    const choices = program === "Tahfidz"
      ? ["UTS Tahfidz", "UAS Tahfidz"]
      : program === "Tahsin"
        ? ["UTS Tahsin/Iqra", "UAS Tahsin/Iqra"]
        : [];
    select.innerHTML = "";
    if (!choices.length) {
      const option = document.createElement("option");
      option.value = "";
      option.textContent = "Program Halaqah belum ditentukan";
      select.appendChild(option);
      select.disabled = true;
      if (status) status.textContent = "Jenis Program Halaqah belum ditentukan. Admin perlu mengatur program pada Manajemen Halaqah sebelum ujian dapat dicatat.";
      const submit = $("submit-ujian-btn");
      if (submit) submit.disabled = true;
      return;
    }
    choices.forEach(value => {
      const option = document.createElement("option");
      option.value = value;
      option.textContent = value;
      select.appendChild(option);
    });
    select.disabled = false;
    if (status) status.textContent = "Program: " + program + ". Komponen nilai yang tampil mengikuti struktur penilaian saat ini; data periode disimpan terpisah untuk rekap.";
    const submit = $("submit-ujian-btn");
    if (submit) submit.disabled = false;
  }

  const originalOpenUjian = window.openUjian;
  if (typeof originalOpenUjian === "function") {
    window.openUjian = function (student) {
      window.__rhsActiveExamStudent = student;
      const result = originalOpenUjian.apply(this, arguments);
      setExamTypeOptions(student);
      ensureExamMetadataFields();
      const program = window.getHalaqahProgram(student);
      const meta = $("ujian-selected-meta");
      if (meta) meta.textContent = String(student.halaqah || "") + " · " +
        (program || "Program belum ditentukan") + " · Kelas " + String(student.kelas || "");
      const status = $("u-status-penilaian");
      if (status) {
        status.value = "Sudah Dinilai";
        status.dispatchEvent(new Event("change"));
      }
      return result;
    };
  }

  function bindExamSubmit() {
    const form = $("ujian-form");
    if (!form || form.dataset.programBound === "1") return;
    form.dataset.programBound = "1";
    form.addEventListener("submit", async function (event) {
      event.preventDefault();
      event.stopImmediatePropagation();
      const student = window.__rhsActiveExamStudent;
      const error = $("ujian-error");
      if (error) error.classList.add("hidden");
      if (!student) {
        setError("ujian-error", "Pilih santri sebelum mengisi nilai ujian.");
        return;
      }
      const program = window.getHalaqahProgram(student);
      const examType = $("u-tipe").value;
      if (!program || !EXAM_TYPES.includes(examType) ||
          (program === "Tahfidz" && !examType.endsWith("Tahfidz")) ||
          (program === "Tahsin" && !examType.endsWith("Tahsin/Iqra"))) {
        setError("ujian-error", "Jenis ujian tidak sesuai dengan program Halaqah. Periksa Master Halaqah.");
        return;
      }
      const gradeStatus = $("u-status-penilaian").value;
      const academicYear = $("u-tahun-ajaran").value.trim();
      const semester = $("u-semester").value;
      if (!academicYear || !semester) {
        setError("ujian-error", "Tahun Ajaran dan Semester wajib diisi agar nilai masuk ke periode akademik yang benar.");
        return;
      }
      const isScored = gradeStatus === "Sudah Dinilai";
      const scores = isScored ? ["u-kelancaran", "u-tajwid", "u-fashahah"].map(id => Number($(id).value)) : [];
      if (isScored && scores.some(value => !Number.isFinite(value) || value < 10 || value > 100)) {
        setError("ujian-error", "Isi ketiga komponen nilai dengan angka 10 sampai 100.");
        return;
      }
      const average = isScored ? Math.round(scores.reduce((a, b) => a + b, 0) / 3) : "";
      const predicate = isScored && typeof getPredikatUjian === "function" ? getPredikatUjian(average) : "";
      const note = $("u-catatan").value.trim();
      const examDate = $("u-tanggal").value;
      if (!examDate) {
        setError("ujian-error", "Tanggal ujian wajib diisi.");
        return;
      }
      const parts = examType.split(" ");
      const period = parts[0] || "";
      const hall = findHall(student);
      const row = {
        santri_id: student.id,
        halaqah_id: hall ? hall.id : "",
        jenis_program: program,
        nama_santri: student.nama,
        kelas: student.kelas,
        halaqah: student.halaqah,
        tanggal: typeof getIsoForDate === "function" ? getIsoForDate(examDate) : examDate,
        juz: isScored ? String(scores[0]) : "",
        surah: examType,
        ayat: isScored ? String(average) : "",
        jumlah_baris: isScored ? scores[1] : "",
        status: predicate,
        evaluasi: isScored ? note + " | Fashahah: " + scores[2] : note,
        tipe: "ujian_semester",
        kehadiran: gradeStatus === "Tidak Mengikuti" ? "Tidak Mengikuti" : "Hadir",
        tahun_ajaran: academicYear,
        semester: semester,
        periode: period,
        status_penilaian: gradeStatus,
        user: window.currentUser && window.currentUser.username
      };
      const button = $("submit-ujian-btn");
      if (button) button.disabled = true;
      try {
        const result = await window.dataSdk.create(row);
        if (!result || !result.isOk) throw new Error(result && result.message || "Gagal menyimpan nilai ujian.");
        form.reset();
        const panel = $("ujian-panel");
        if (panel) panel.classList.add("hidden");
        if (typeof refreshData === "function") await refreshData();
        if (typeof showToast === "function") showToast("Data ujian tersimpan.");
      } catch (errorObject) {
        setError("ujian-error", errorObject && errorObject.message || "Gagal menyimpan nilai ujian.");
      } finally {
        if (button) button.disabled = false;
      }
    }, true);
  }

  function examTypeOf(record) {
    return String(record && (record.surah || record.jenis_ujian || record.tipe_ujian || record.exam_type) || "").trim();
  }

  function programFromExamType(type) {
    return String(type).includes("Tahsin/Iqra") ? "Tahsin" :
      String(type).includes("Tahfidz") ? "Tahfidz" : "";
  }

  function ensureGradebookUI() {
    if ($("rhs-gradebook")) return;
    const parent = $("lap-1");
    if (!parent) return;
    const section = document.createElement("section");
    section.id = "rhs-gradebook";
    section.className = "canva-card rounded-2xl p-5 shadow-sm mt-6";
    section.innerHTML =
      '<div class="flex flex-wrap items-start justify-between gap-3 mb-4"><div>' +
      '<p class="text-xs font-bold uppercase tracking-wider text-emerald-700">GRADEBOOK AKADEMIK</p>' +
      '<h2 class="text-xl font-bold mt-1">Rekap UTS dan UAS</h2>' +
      '<p class="text-sm text-stone-500 mt-1">Rekap terpisah menurut program, tahun ajaran, dan semester.</p></div>' +
      '<span id="rhs-gradebook-count" class="text-xs font-semibold text-stone-500"></span></div>' +
      '<div class="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-3 mb-4">' +
      '<div><label class="block text-xs font-semibold mb-1" for="rhs-filter-program">Program</label><select id="rhs-filter-program" class="field-input"><option value="">Semua Program</option></select></div>' +
      '<div><label class="block text-xs font-semibold mb-1" for="rhs-filter-halaqah">Halaqah</label><select id="rhs-filter-halaqah" class="field-input"><option value="">Semua Halaqah</option></select></div>' +
      '<div><label class="block text-xs font-semibold mb-1" for="rhs-filter-class">Kelas</label><select id="rhs-filter-class" class="field-input"><option value="">Semua Kelas</option></select></div>' +
      '<div><label class="block text-xs font-semibold mb-1" for="rhs-filter-year">Tahun Ajaran</label><select id="rhs-filter-year" class="field-input"><option value="">Semua Tahun Ajaran</option></select></div>' +
      '<div><label class="block text-xs font-semibold mb-1" for="rhs-filter-semester">Semester</label><select id="rhs-filter-semester" class="field-input"><option value="">Semua Semester</option></select></div></div>' +
      '<div class="overflow-x-auto rounded-xl border border-stone-200"><table class="rhs-gradebook-table w-full text-sm"><thead class="bg-emerald-50 text-emerald-950"><tr>' +
      '<th class="px-3 py-2 text-left">Santri</th><th class="px-3 py-2">Halaqah</th><th class="px-3 py-2">Kelas</th><th class="px-3 py-2">Program</th><th class="px-3 py-2">Tahun Ajaran</th><th class="px-3 py-2">Semester</th>' +
      '<th class="px-3 py-2">UTS Tahfidz</th><th class="px-3 py-2">UAS Tahfidz</th><th class="px-3 py-2">UTS Tahsin/Iqra</th><th class="px-3 py-2">UAS Tahsin/Iqra</th>' +
      '</tr></thead><tbody id="rhs-gradebook-body"></tbody></table></div>' +
      '<p id="rhs-gradebook-empty" class="hidden text-center text-sm text-stone-500 py-6">Belum ada nilai ujian yang terklasifikasi untuk filter ini.</p>' +
      '<div id="rhs-academic-migration-note" class="mt-4 rounded-xl border border-amber-200 bg-amber-50 p-3 text-sm text-amber-950"></div>' +
      '<div id="rhs-legacy-exams" class="mt-5"></div>';
    parent.appendChild(section);
    ["rhs-filter-program", "rhs-filter-halaqah", "rhs-filter-class", "rhs-filter-year", "rhs-filter-semester"].forEach(id => {
      $(id).addEventListener("change", renderGradebook);
    });
  }

  function fillFilter(select, values, firstLabel) {
    if (!select) return;
    const current = select.value;
    const unique = Array.from(new Set(values.filter(Boolean))).sort((a, b) =>
      String(a).localeCompare(String(b), "id", { numeric: true }));
    select.innerHTML = '<option value="">' + escText(firstLabel) + '</option>' +
      unique.map(value => '<option value="' + escText(value) + '">' + escText(value) + '</option>').join("");
    if (unique.includes(current)) select.value = current;
  }

  function recordStudentLabel(record) {
    return String(record.nama_santri || record.nama || "Santri tanpa nama");
  }

  function renderLegacyExams(records) {
    const target = $("rhs-legacy-exams");
    if (!target) return;
    const unknown = records.filter(r => r.tipe === "ujian_semester" && !EXAM_TYPES.includes(examTypeOf(r)));
    if (!unknown.length) {
      target.innerHTML = "";
      return;
    }
    const isAdmin = !!(window.currentUser && window.currentUser.role === "Admin");
    const batchPanel = isAdmin
      ? '<div class="rounded-xl border border-emerald-200 bg-emerald-50/60 p-3 mb-3">' +
        '<p class="text-xs text-emerald-950 mb-2"><b>Klasifikasi massal berdasarkan tanggal terdekat.</b> Acuan UTS: 15 September–7 Oktober. Acuan UAS: 25 November–15 Desember. Tanggal di antara/sekitar rentang mengikuti periode yang paling dekat; contoh 9 Desember masuk UAS. Program mengikuti snapshot Halaqah jika tersedia, atau Master Halaqah jika snapshot kosong.</p>' +
        '<p class="text-[11px] text-emerald-900 mb-2">Pemeriksaan dibatasi pada semester ganjil (Agustus–Desember) dan maksimal 45 hari dari rentang acuan. Data dengan tanggal, Halaqah, atau program yang tidak dapat dipastikan tetap dibiarkan untuk pemeriksaan manual. Backup Database dibuat sebelum perubahan.</p>' +
        '<button type="button" id="rhs-auto-classify-legacy" class="canva-button rounded-lg px-4 py-2 text-xs font-bold">Klasifikasikan otomatis semua ujian lama</button>' +
        '</div>'
      : '<p class="text-xs text-stone-600 mt-1 mb-3">Admin dapat mengklasifikasikan ujian lama secara massal berdasarkan tanggal terdekat dan program Halaqah.</p>';
    target.innerHTML =
      '<div class="border-t border-amber-200 pt-4"><div class="font-bold text-amber-900">Ujian lama yang belum terklasifikasi (' + unknown.length + ')</div>' +
      batchPanel +
      '<p class="text-xs text-stone-600 mt-1 mb-3">Baris yang tidak dapat dipastikan tetap ditampilkan di bawah ini. Klasifikasi manual hanya diperlukan untuk pengecualian tersebut.</p>' +
      '<div class="space-y-2">' + unknown.map((r) => {
        const typeOptions = '<option value="">Pilih kategori setelah verifikasi</option>' +
          EXAM_TYPES.map(type => '<option value="' + escText(type) + '">' + escText(type) + '</option>').join("");
        return '<div class="grid grid-cols-1 md:grid-cols-[1fr_260px_auto] gap-2 items-center rounded-lg border border-amber-100 bg-white p-3">' +
          '<div><div class="font-semibold text-sm">' + escText(recordStudentLabel(r)) + '</div>' +
          '<div class="text-xs text-stone-500">' + escText(r.halaqah || "Halaqah tidak tercatat") + ' · ' + escText(r.tanggal || "Tanggal tidak tercatat") +
          ' · Kategori lama: ' + escText(examTypeOf(r) || "Tidak diketahui") + '</div></div>' +
          (isAdmin
            ? '<select class="field-input legacy-exam-type" data-record-id="' + escText(r.__backendId) + '">' + typeOptions + '</select><button type="button" class="canva-button rounded-lg px-3 py-2 text-xs font-semibold save-legacy-exam" data-record-id="' + escText(r.__backendId) + '">Simpan klasifikasi</button>'
            : '<div class="text-xs text-amber-800 md:col-span-2">Menunggu klasifikasi Admin.</div>') +
          '</div>';
      }).join("") + '</div></div>';

    const autoButton = $("rhs-auto-classify-legacy");
    if (autoButton) {
      autoButton.addEventListener("click", async () => {
        const message = "Sistem akan mengklasifikasikan semua ujian lama yang dapat dicocokkan.\n\nUTS: paling dekat dengan 15 September–7 Oktober.\nUAS: paling dekat dengan 25 November–15 Desember.\nTanggal 9 Desember termasuk UAS.\n\nProgram diambil dari snapshot Halaqah, atau Master Halaqah jika snapshot kosong. Data yang tidak jelas tidak diubah. Backup Database akan dibuat.\n\nLanjutkan?";
        if (!confirm(message)) return;
        autoButton.disabled = true;
        autoButton.textContent = "Memproses klasifikasi...";
        try {
          if (!window.dataSdk || typeof window.dataSdk.classifyLegacyExamsAuto !== "function") {
            throw new Error("Fitur klasifikasi massal belum tersedia. Pastikan api.js dan Code.gs terbaru sudah dipasang.");
          }
          const result = await window.dataSdk.classifyLegacyExamsAuto();
          if (!result || !result.isOk) throw new Error(result && result.message || "Klasifikasi otomatis gagal.");
          const reasonText = Object.keys(result.reasons || {}).map(key =>
            key + ": " + result.reasons[key]
          ).join("; ");
          const summary = "Klasifikasi selesai. Berhasil: " + (result.classified || 0) +
            "; perlu pemeriksaan: " + (result.excluded || 0) +
            "; sudah terklasifikasi sebelumnya: " + (result.alreadyClassified || 0) +
            (result.backupSheet ? "; backup: " + result.backupSheet : "") +
            (reasonText ? ". Pengecualian: " + reasonText : "");
          if (typeof refreshData === "function") await refreshData();
          if (typeof showToast === "function") showToast(summary, !!(result.excluded && !result.classified));
          else alert(summary);
        } catch (errorObject) {
          autoButton.disabled = false;
          autoButton.textContent = "Coba klasifikasi otomatis lagi";
          if (typeof showToast === "function") showToast(errorObject && errorObject.message || "Klasifikasi gagal.", true);
          else alert(errorObject && errorObject.message || "Klasifikasi gagal.");
        }
      });
    }

    target.querySelectorAll(".save-legacy-exam").forEach(button => {
      button.addEventListener("click", async () => {
        const id = button.dataset.recordId;
        const select = target.querySelector('.legacy-exam-type[data-record-id="' + CSS.escape(id) + '"]');
        const newType = select && select.value;
        const record = unknown.find(r => String(r.__backendId) === String(id));
        if (!record || !EXAM_TYPES.includes(newType)) {
          if (typeof showToast === "function") showToast("Pilih kategori ujian yang sudah diverifikasi.", true);
          return;
        }
        if (!confirm("Klasifikasikan catatan " + recordStudentLabel(record) + " sebagai " + newType + "?\n\nNilai dan tanggal tidak diubah.")) return;
        button.disabled = true;
        try {
          const updated = Object.assign({}, record, {
            surah: newType,
            jenis_program: programFromExamType(newType),
            periode: newType.startsWith("UTS") ? "UTS" : "UAS"
          });
          const result = await window.dataSdk.update(updated, true);
          if (!result || !result.isOk) throw new Error(result && result.message || "Klasifikasi gagal disimpan.");
          if (typeof refreshData === "function") await refreshData();
          if (typeof showToast === "function") showToast("Kategori ujian berhasil diperbarui.");
        } catch (errorObject) {
          button.disabled = false;
          if (typeof showToast === "function") showToast(errorObject && errorObject.message || "Gagal memperbarui klasifikasi.", true);
        }
      });
    });
  }

  function gradeCell(record) {
    if (!record) return '<div class="text-stone-400">—</div><div class="text-[10px] text-indigo-700">Belum Dinilai</div>';
    const status = String(record.status_penilaian || (record.ayat !== "" && record.ayat != null ? "Sudah Dinilai" : "Belum Dinilai"));
    const score = record.ayat === "" || record.ayat == null ? "—" : escText(record.ayat);
    const statusClass = status === "Sudah Dinilai" ? "text-emerald-700" :
      status === "Tidak Mengikuti" ? "text-amber-700" :
      status === "Dikecualikan" ? "text-stone-500" : "text-indigo-700";
    return '<div class="font-bold">' + score + '</div><div class="text-[10px] ' + statusClass + '">' + escText(status) + '</div>';
  }

  function renderGradebook() {
    ensureGradebookUI();
    const rows = (window.records || []).filter(r => String(r.tipe || "") === "ujian_semester");
    const programSelect = $("rhs-filter-program");
    const hallSelect = $("rhs-filter-halaqah");
    const classSelect = $("rhs-filter-class");
    const yearSelect = $("rhs-filter-year");
    const semesterSelect = $("rhs-filter-semester");
    if (![programSelect, hallSelect, classSelect, yearSelect, semesterSelect].every(Boolean)) return;

    fillFilter(programSelect, [
      ...rows.map(r => r.jenis_program || programFromExamType(examTypeOf(r))),
      ...(window.masterHalaqah || []).filter(h => String(h.status || "Aktif") === "Aktif")
        .map(h => PROGRAMS.includes(String(h.jenis_program || "")) ? h.jenis_program : "Belum ditentukan"),
      ...(window.masterSantri || []).filter(student => String(student.status || "Aktif") === "Aktif")
        .map(student => window.getHalaqahProgram(student) || "Belum ditentukan")
    ], "Semua Program");
    fillFilter(hallSelect, [
      ...rows.map(r => r.halaqah),
      ...(window.masterHalaqah || []).filter(h => String(h.status || "Aktif") === "Aktif").map(h => h.nama)
    ], "Semua Halaqah");
    fillFilter(classSelect, [
      ...rows.map(r => r.kelas),
      ...(window.masterSantri || []).filter(st => String(st.status || "Aktif") === "Aktif").map(st => st.kelas)
    ], "Semua Kelas");
    fillFilter(yearSelect, rows.map(r => r.tahun_ajaran), "Semua Tahun Ajaran");
    fillFilter(semesterSelect, rows.map(r => r.semester), "Semua Semester");

    const programFilter = programSelect.value;
    const hallFilter = hallSelect.value;
    const classFilter = classSelect.value;
    const yearFilter = yearSelect.value;
    const semesterFilter = semesterSelect.value;
    const classified = rows.filter(r => EXAM_TYPES.includes(examTypeOf(r)) &&
      (!programFilter || (r.jenis_program || programFromExamType(examTypeOf(r))) === programFilter) &&
      (!hallFilter || norm(r.halaqah) === norm(hallFilter)) &&
      (!classFilter || norm(r.kelas) === norm(classFilter)) &&
      (!yearFilter || String(r.tahun_ajaran || "") === yearFilter) &&
      (!semesterFilter || String(r.semester || "") === semesterFilter));

    const groups = new Map();
    const matchedStudentKeys = new Set();
    const studentKeyForRecord = record => record.santri_id
      ? "id:" + String(record.santri_id)
      : "legacy:" + norm(record.nama_santri) + "|" + norm(record.halaqah) + "|" + norm(record.kelas);

    classified.forEach(record => {
      const program = record.jenis_program || programFromExamType(examTypeOf(record));
      const studentKey = studentKeyForRecord(record);
      matchedStudentKeys.add(studentKey);
      const key = [studentKey, record.halaqah_id || norm(record.halaqah), program,
        record.tahun_ajaran || "", record.semester || ""].join("::");
      if (!groups.has(key)) groups.set(key, {
        nama: recordStudentLabel(record), halaqah: record.halaqah || "—", kelas: record.kelas || "—",
        program: program || "Belum ditentukan", tahun: record.tahun_ajaran || "—",
        semester: record.semester || "—", exams: {}
      });
      const group = groups.get(key);
      const type = examTypeOf(record);
      const existing = group.exams[type];
      if (!existing || String(record.tanggal || "") >= String(existing.tanggal || "")) group.exams[type] = record;
    });

    // Roster aktif tetap tampil walau belum memiliki catatan ujian pada periode terpilih.
    (window.masterSantri || [])
      .filter(student => String(student.status || "Aktif") === "Aktif")
      .filter(student => !programFilter ||
        (programFilter === "Belum ditentukan"
          ? !window.getHalaqahProgram(student)
          : window.getHalaqahProgram(student) === programFilter))
      .filter(student => !hallFilter || norm(student.halaqah) === norm(hallFilter))
      .filter(student => !classFilter || norm(student.kelas) === norm(classFilter))
      .forEach(student => {
        const studentKey = student.id
          ? "id:" + String(student.id)
          : "legacy:" + norm(student.nama) + "|" + norm(student.halaqah) + "|" + norm(student.kelas);
        if (matchedStudentKeys.has(studentKey)) return;
        const hall = findHall(student);
        const program = window.getHalaqahProgram(student);
        const key = [
          studentKey,
          student.halaqah_id || (hall && hall.id) || norm(student.halaqah),
          program,
          yearFilter || "",
          semesterFilter || ""
        ].join("::");
        if (!groups.has(key)) groups.set(key, {
          nama: student.nama || "Santri tanpa nama",
          halaqah: student.halaqah || "—",
          kelas: student.kelas || "—",
          program: program || "Belum ditentukan",
          tahun: yearFilter || "—",
          semester: semesterFilter || "—",
          exams: {}
        });
      });

    const body = $("rhs-gradebook-body");
    const empty = $("rhs-gradebook-empty");
    const groupedRows = Array.from(groups.values()).sort((a, b) =>
      String(a.nama).localeCompare(String(b.nama), "id") ||
      String(a.halaqah).localeCompare(String(b.halaqah), "id", { numeric: true }));
    if (body) body.innerHTML = groupedRows.map(group =>
      '<tr class="border-b border-stone-100 hover:bg-stone-50/70">' +
      '<td data-label="Santri" class="px-3 py-2 font-semibold">' + escText(group.nama) + '</td>' +
      '<td data-label="Halaqah" class="px-3 py-2 text-center text-xs">' + escText(group.halaqah) + '</td>' +
      '<td data-label="Kelas" class="px-3 py-2 text-center">' + escText(group.kelas) + '</td>' +
      '<td data-label="Program" class="px-3 py-2 text-center text-xs font-semibold">' + escText(group.program) + '</td>' +
      '<td data-label="Tahun Ajaran" class="px-3 py-2 text-center text-xs">' + escText(group.tahun) + '</td>' +
      '<td data-label="Semester" class="px-3 py-2 text-center text-xs">' + escText(group.semester) + '</td>' +
      EXAM_TYPES.map(type => {
        const expectedProgram = type.includes("Tahsin/Iqra") ? "Tahsin" : "Tahfidz";
        const cell = group.program === expectedProgram
          ? gradeCell(group.exams[type])
          : '<span class="text-stone-400">—</span>';
        return '<td data-label="' + escText(type) + '" class="px-3 py-2 text-center">' + cell + '</td>';
      }).join("") +
      '</tr>'
    ).join("");
    if (empty) empty.classList.toggle("hidden", groupedRows.length > 0);
    const count = $("rhs-gradebook-count");
    if (count) count.textContent = groupedRows.length + " baris rekap";

    const hallsMissingProgram = (window.masterHalaqah || []).filter(h =>
      String(h.status || "Aktif") === "Aktif" && !PROGRAMS.includes(String(h.jenis_program || "")));
    const studentsMissingHallId = (window.masterSantri || []).filter(student =>
      String(student.status || "Aktif") === "Aktif" && !String(student.halaqah_id || "").trim());
    const oldUnknown = rows.filter(r => !EXAM_TYPES.includes(examTypeOf(r)));
    const withoutSnapshot = rows.filter(r => !r.halaqah_id || !r.jenis_program);
    const note = $("rhs-academic-migration-note");
    if (note) {
      note.innerHTML =
        '<div class="font-bold mb-1">Pemeriksaan kelengkapan data akademik</div>' +
        '<div class="text-xs leading-relaxed">Halaqah aktif tanpa program: <b>' + hallsMissingProgram.length +
        '</b> · Santri aktif tanpa ID Halaqah yang terhubung: <b>' + studentsMissingHallId.length +
        '</b> · Ujian lama belum terklasifikasi: <b>' + oldUnknown.length +
        '</b> · Ujian tanpa snapshot Halaqah/program: <b>' + withoutSnapshot.length + '</b>.</div>' +
        (hallsMissingProgram.length
          ? '<div class="text-xs mt-2">Halaqah yang perlu ditentukan: ' + hallsMissingProgram.map(h => escText(h.nama)).join(", ") +
            '. Buka Manajemen Halaqah untuk mengatur Tahfidz atau Tahsin.</div>' : '') +
        (studentsMissingHallId.length
          ? '<div class="text-xs mt-1">Santri yang perlu pemeriksaan relasi Halaqah: ' +
            studentsMissingHallId.slice(0, 12).map(student => escText(student.nama) + ' (' + escText(student.halaqah || 'tanpa Halaqah') + ')').join(", ") +
            (studentsMissingHallId.length > 12 ? ' dan ' + (studentsMissingHallId.length - 12) + ' lainnya' : '') +
            '. Periksa duplikasi atau nama Halaqah yang belum terdaftar.</div>' : '') +
        (oldUnknown.length
          ? '<div class="text-xs mt-1">Ujian lama tidak otomatis dipetakan. Periksa bagian verifikasi di bawah dan pilih kategori berdasarkan arsip lembaga.</div>' : '') +
        (withoutSnapshot.length
          ? '<div class="text-xs mt-1">Catatan historis tanpa snapshot dibiarkan apa adanya; metadata baru tidak ditambahkan dengan menebak Halaqah lama.</div>' : '');
    }
    renderLegacyExams(rows);
  }

  function syncReportProgramFields() {
    const studentSelect = $("laporan-siswa");
    const targetWrap = $("laporan-target-wrap");
    const currentWrap = $("laporan-hafalan-wrap");
    if (!studentSelect || !targetWrap || !currentWrap) return;

    const selectedStudentId = String(studentSelect.value || "").trim();
    const matches = (window.masterSantri || []).filter(student =>
      String(student.id || "").trim() === selectedStudentId &&
      String(student.status || "Aktif") === "Aktif"
    );
    const student = matches.length === 1 ? matches[0] : null;
    const program = student ? window.getHalaqahProgram(student) : "";
    const isTahsin = program === "Tahsin";

    targetWrap.classList.toggle("hidden", isTahsin);
    currentWrap.classList.toggle("hidden", isTahsin);

    let note = $("laporan-program-note");
    if (!note) {
      note = document.createElement("p");
      note.id = "laporan-program-note";
      note.className = "text-xs text-stone-500 mt-1";
      const anchor = studentSelect.parentElement;
      if (anchor) anchor.appendChild(note);
    }
    if (note) {
      note.textContent = !selectedStudentId
        ? "Pilih santri untuk menyesuaikan parameter rapor dengan program Halaqah."
        : !student
          ? "Nama santri belum dapat dicocokkan secara unik. Periksa Master Santri."
          : program === "Tahsin"
            ? "Program Tahsin/Iqra: target Sabaq dan target Juz tidak digunakan pada rapor ini."
            : program === "Tahfidz"
              ? "Program Tahfidz: target Sabaq dan posisi hafalan digunakan pada rapor."
              : "Jenis program Halaqah belum ditentukan. Atur program pada Manajemen Halaqah.";
    }
  }

  function initialize() {
    ensureProfileProgramField();
    ensureExamMetadataFields();
    bindProfileSubmit();
    bindExamSubmit();

    const reportStudent = $("laporan-siswa");
    if (reportStudent) {
      reportStudent.addEventListener("change", syncReportProgramFields);
      syncReportProgramFields();
    }
    window.addEventListener("rhs:data-loaded", syncReportProgramFields);

    const originalRender = window.render;
    if (typeof originalRender === "function" && !window.__rhsAcademicRenderWrapped) {
      window.__rhsAcademicRenderWrapped = true;
      window.render = function () {
        const result = originalRender.apply(this, arguments);
        renderGradebook();
        labelHallPrograms();
        return result;
      };
    }
    window.addEventListener("rhs:data-loaded", renderGradebook);
    const resetExam = $("close-ujian");
    if (resetExam) resetExam.addEventListener("click", () => {
      window.__rhsActiveExamStudent = null;
    });
    renderGradebook();
  }

  initialize();
})();