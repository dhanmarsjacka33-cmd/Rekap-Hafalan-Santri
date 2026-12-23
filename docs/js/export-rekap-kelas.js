/* Export Rekap Hafalan & Nilai per Kelas
 * Data diambil dari Master Santri dan seluruh riwayat Database yang sudah dimuat.
 * Tidak mengubah backend maupun struktur spreadsheet.
 */
(() => {
  const $ = (id) => document.getElementById(id);
  const examTypes = [
    { key: "uts tahfidz" },
    { key: "uas tahfidz" },
    { key: "uts tahsin/iqra" },
    { key: "uas tahsin/iqra" }
  ];

  const categoryOf = (evaluation) => {
    const value = String(evaluation || "");
    if (value.includes("[Sabqi]") || value.includes("[Murojaah]")) return "Sabqi";
    if (value.includes("[Manzil]")) return "Manzil";
    return "Sabaq";
  };

  const timestampOf = (value) => {
    const time = new Date(value || "").getTime();
    return Number.isFinite(time) ? time : 0;
  };

  const dateLabel = (value) => {
    if (!value) return "-";
    const date = new Date(value);
    if (!Number.isFinite(date.getTime())) return "-";
    return date.toLocaleDateString("id-ID", {
      day: "2-digit", month: "short", year: "numeric"
    });
  };

  const displayValue = (value) =>
    value === undefined || value === null || value === "" ? "-" : String(value);

  const normalizeName = (value) => String(value || "")
    .normalize("NFKC")
    .replace(/\s+/g, " ")
    .trim()
    .toLocaleLowerCase("id");

  const normalizeLabel = (value) => String(value || "")
    .normalize("NFKC")
    .toLocaleLowerCase("id")
    .replace(/[^a-z0-9]+/g, " ")
    .trim()
    .replace(/\s+/g, " ");

  const recordMatchesStudent = (record, student) => {
    const recordId = String(record?.santri_id || "").trim();
    const studentId = String(student?.id || "").trim();
    if (recordId) return !!studentId && recordId === studentId;
    return normalizeName(record?.nama_santri) === normalizeName(student?.nama);
  };

  function examTypeOf(record) {
    // Klasifikasi membutuhkan label eksplisit; data generik Tahsin/Iqra tetap ambigu.
    const labels = [
      record?.surah, record?.jenis_ujian, record?.tipe_ujian,
      record?.exam_type, record?.examType, record?.jenis, record?.nama_ujian
    ].map(normalizeLabel).filter(Boolean);
    const prefix = String(record?.evaluasi || "").split("|")[0].trim();
    if (prefix && /^(?:\[?(?:uts|pts|uas|pas)\b|ujian |penilaian )/i.test(prefix)) {
      labels.push(normalizeLabel(prefix));
    }
    const hasTahsin = labels.some(label => label.includes("tahsin") || label.includes("iqra"));
    const hasUTS = labels.some(label =>
      /\b(uts|pts|midterm)\b/.test(label) ||
      label.includes("ujian tengah semester") ||
      label.includes("penilaian tengah semester")
    );
    const hasUAS = labels.some(label =>
      /\b(uas|pas|final)\b/.test(label) ||
      label.includes("ujian akhir semester") ||
      label.includes("penilaian akhir semester")
    );
    if (hasTahsin && hasUTS) return "uts tahsin/iqra";
    if (hasTahsin && hasUAS) return "uas tahsin/iqra";
    if (hasTahsin) return "ujian tahsin/iqra";
    if (hasUTS) return "uts tahfidz";
    if (hasUAS) return "uas tahfidz";
    return "";
  }

  function examRecordLabel(record) {
    const fields = [
      record?.surah, record?.jenis_ujian, record?.tipe_ujian,
      record?.exam_type, record?.examType, record?.jenis, record?.nama_ujian
    ].map((value) => String(value || "").trim()).filter(Boolean);
    const evaluationPrefix = String(record?.evaluasi || "").split("|")[0].trim();
    if (evaluationPrefix && /^(?:\[?(?:uts|pts|uas|pas)\b|ujian |penilaian )/i.test(evaluationPrefix)) {
      fields.push(evaluationPrefix);
    }
    return [...new Set(fields)].join(" / ") || "(label ujian kosong)";
  }

  function numericScore(value) {
    if (value === undefined || value === null || String(value).trim() === "") return NaN;
    const normalized = String(value).trim().replace(",", ".");
    const number = Number(normalized);
    return Number.isFinite(number) ? number : NaN;
  }

  function examScoreOf(record) {
    const stored = [
      record?.ayat, record?.nilai, record?.score, record?.rata_rata,
      record?.nilai_akhir, record?.nilai_rata_rata
    ].map(numericScore).find(Number.isFinite);
    if (stored !== undefined) return String(stored);

    const evaluation = String(record?.evaluasi || "");
    const averageMatch = evaluation.match(/(?:rata[- ]?rata|nilai(?: akhir)?|skor)\s*[:=]\s*([0-9]+(?:[.,][0-9]+)?)/i);
    if (averageMatch) return String(numericScore(averageMatch[1]));

    const fashahahMatch = evaluation.match(/Fashahah:\s*([0-9]+(?:[.,][0-9]+)?)/i);
    const kelancaran = numericScore(record?.juz);
    const tajwid = numericScore(record?.jumlah_baris);
    const fashahah = fashahahMatch ? numericScore(fashahahMatch[1]) : NaN;
    if ([kelancaran, tajwid, fashahah].every(Number.isFinite)) {
      return String(Math.round((kelancaran + tajwid + fashahah) / 3));
    }
    return "-";
  }

  function dateKeyOf(value) {
    const raw = String(value || "");
    const exactDate = raw.match(/^(\d{4}-\d{2}-\d{2})/);
    if (exactDate) return exactDate[1];
    const date = new Date(value || "");
    if (!Number.isFinite(date.getTime())) return "";
    return [
      date.getFullYear(),
      String(date.getMonth() + 1).padStart(2, "0"),
      String(date.getDate()).padStart(2, "0")
    ].join("-");
  }

  function locationOf(record) {
    if (!record) return { juz: "-", surah: "-", ayat: "-" };
    const juz = String(record.juz || "");
    const isIqra = /^Iqra\s/i.test(juz);
    return {
      juz: displayValue(juz),
      surah: isIqra
        ? (record.surah ? "Halaman " + record.surah : "-")
        : displayValue(record.surah),
      ayat: isIqra ? "-" : displayValue(record.ayat)
    };
  }


  // Semester ganjil dimulai 1 Juli; semester genap dimulai 1 Januari.
  function semesterStartKey(dateValue) {
    const key = dateKeyOf(dateValue);
    if (!key) return "";
    const year = Number(key.slice(0, 4));
    const month = Number(key.slice(5, 7));
    return month >= 7 ? year + "-07-01" : year + "-01-01";
  }

  function emptyAssessmentRange() {
    const emptyLocation = { juz: "", surah: "", ayat: "" };
    return {
      first: { ...emptyLocation },
      last: { ...emptyLocation },
      totalLines: "",
      totalPages: "",
      periodStart: "",
      periodEnd: ""
    };
  }

  const isSetoranRecord = (record) =>
    ["setoran_kehadiran", "setoran"].includes(
      String(record?.tipe || "").trim().toLowerCase()
    );

  // Batas lokasi mengikuti setoran pertama/terakhir, tanpa mensyaratkan
  // kategori Sabaq. Total halaman tetap hanya menghitung Sabaq.
  // Rentang riwayat keseluruhan: dari setoran pertama sampai terakhir
  // yang benar-benar tercatat sejak aplikasi mulai digunakan.
  function allTimeRange(allHistory, sabaqHistory) {
    if (!allHistory.length) return emptyAssessmentRange();
    const first = allHistory[0];
    const last = allHistory[allHistory.length - 1];
    const totalLines = sabaqHistory.reduce(
      (sum, record) => sum + (Number(record.jumlah_baris) || 0), 0
    );
    return {
      first: locationOf(first),
      last: locationOf(last),
      totalLines,
      totalPages: Math.ceil(totalLines / 15),
      periodStart: dateKeyOf(first.tanggal),
      periodEnd: dateKeyOf(last.tanggal)
    };
  }

  function assessmentRange(allHistory, sabaqHistory, examRecord) {
    // Jika nilai ujian belum ada, tetap tampilkan rentang hafalan dari
    // seluruh riwayat; kolom nilai ujian tetap kosong/tidak tersedia.
    if (!examRecord || !dateKeyOf(examRecord.tanggal)) {
      return allTimeRange(allHistory, sabaqHistory);
    }

    const startKey = semesterStartKey(examRecord.tanggal);
    const cutoffKey = dateKeyOf(examRecord.tanggal);
    const periodItems = allHistory.filter((record) => {
      const key = dateKeyOf(record.tanggal);
      return key && key >= startKey && key <= cutoffKey;
    });
    const countedItems = sabaqHistory.filter((record) => {
      const key = dateKeyOf(record.tanggal);
      return key && key >= startKey && key <= cutoffKey;
    });
    if (!periodItems.length) return allTimeRange(allHistory, sabaqHistory);

    const first = periodItems[0];
    const last = periodItems[periodItems.length - 1];
    const totalLines = countedItems.reduce(
      (sum, record) => sum + (Number(record.jumlah_baris) || 0), 0
    );
    return {
      first: locationOf(first),
      last: locationOf(last),
      totalLines,
      totalPages: Math.ceil(totalLines / 15),
      periodStart: startKey,
      periodEnd: cutoffKey
    };
  }

  // PTS: utamakan setoran pertama pada semester berjalan dan setoran
  // terakhir di Oktober. Jika tidak ada setoran Oktober, gunakan setoran
  // terakhir yang tersedia pada semester tersebut agar batas tidak kosong.
  // Jika belum ada UTS atau tidak ada catatan pada periode, gunakan
  // rentang seluruh riwayat aplikasi untuk mengisi lokasi hafalan.
  function ptsRange(allHistory, sabaqHistory, utsRecord) {
    if (!utsRecord || !dateKeyOf(utsRecord.tanggal)) {
      return allTimeRange(allHistory, sabaqHistory);
    }

    const startKey = semesterStartKey(utsRecord.tanggal);
    const semesterYear = Number(startKey.slice(0, 4));
    const octoberStartKey = semesterYear + "-10-01";
    const octoberEndKey = semesterYear + "-10-31";

    const periodItems = allHistory.filter((record) => {
      const key = dateKeyOf(record.tanggal);
      return key && key >= startKey && key <= octoberEndKey;
    });
    if (!periodItems.length) return allTimeRange(allHistory, sabaqHistory);

    const octoberItems = periodItems.filter((record) => {
      const key = dateKeyOf(record.tanggal);
      return key >= octoberStartKey && key <= octoberEndKey;
    });
    const countedItems = sabaqHistory.filter((record) => {
      const key = dateKeyOf(record.tanggal);
      return key && key >= startKey && key <= octoberEndKey;
    });

    const first = periodItems[0];
    const last = octoberItems[octoberItems.length - 1] || periodItems[periodItems.length - 1];
    const totalLines = countedItems.reduce(
      (sum, record) => sum + (Number(record.jumlah_baris) || 0), 0
    );
    return {
      first: locationOf(first),
      last: locationOf(last),
      totalLines,
      totalPages: Math.ceil(totalLines / 15),
      periodStart: startKey,
      periodEnd: octoberEndKey
    };
  }

  function buildClassRows() {
    let halaqah = $("laporan-halaqah")?.value || "";
    const kelas = $("laporan-kelas")?.value || "";
    if (window.currentUser && window.currentUser.role === "Guru") {
      const allowedHalls = (window.masterHalaqah || []).map(item => normalizeName(item.nama));
      if (!allowedHalls.length) {
        alert("Akun Guru belum memiliki Halaqah yang diizinkan. Hubungi Admin.");
        return null;
      }
      if (halaqah && !allowedHalls.includes(normalizeName(halaqah))) {
        alert("Halaqah ini tidak termasuk akses yang diberikan kepada akun Anda.");
        return null;
      }
    }

    if (!kelas && !halaqah) {
      alert("Pilih minimal satu filter: Halaqah atau Kelas pada bagian Laporan/Rapor Santri.");
      return null;
    }
    if (!Array.isArray(window.masterSantri) || !Array.isArray(window.records)) {
      alert("Data santri belum selesai dimuat. Silakan muat ulang aplikasi.");
      return null;
    }

    const students = window.masterSantri
      .filter((student) => normalizeLabel(student.status) === "aktif")
      .filter((student) => !kelas || String(student.kelas || "").trim() === kelas)
      .filter((student) => !halaqah || normalizeName(student.halaqah) === normalizeName(halaqah))
      .sort((a, b) => String(a.nama || "").localeCompare(String(b.nama || ""), "id"));

    if (!students.length) {
      alert("Tidak ada santri aktif pada kombinasi Halaqah dan Kelas yang dipilih.");
      return null;
    }

    const records = window.records;
    const rows = students.map((student, index) => {
      // Batas awal/akhir memakai semua jenis setoran, karena kategori
      // Sabaq baru diterapkan di tengah periode. Halaman tetap menghitung Sabaq.
      const studentProgram = student.jenis_program ||
        (typeof window.getHalaqahProgram === "function" ? window.getHalaqahProgram(student) : "");
      const isTahsinProgram = studentProgram === "Tahsin";
      const programOfRecord = record => record.jenis_program ||
        (String(record.juz || "").startsWith("Iqra") ? "Tahsin" : "Tahfidz");
      const allHistory = records
        .filter((record) =>
          isSetoranRecord(record) &&
          !!dateKeyOf(record.tanggal) &&
          recordMatchesStudent(record, student) &&
          (!studentProgram || programOfRecord(record) === studentProgram)
        )
        .sort((a, b) =>
          timestampOf(a.tanggal) - timestampOf(b.tanggal)
        );
      const history = isTahsinProgram ? [] : allHistory.filter((record) =>
        categoryOf(record.evaluasi) === "Sabaq" &&
        !String(record.juz || "").startsWith("Iqra")
      );

      const first = allHistory[0] || null;
      const last = allHistory[allHistory.length - 1] || null;
      const totalLines = isTahsinProgram ? "" : history.reduce(
        (sum, record) => sum + (Number(record.jumlah_baris) || 0), 0
      );

      // Pakai catatan ujian terbaru; baca beberapa kolom label untuk
      // mengakomodasi catatan lama yang menaruh tipe ujian di kolom berbeda.
      const matchingExamRecords = records.filter((record) =>
        String(record.tipe || "").trim().toLowerCase() === "ujian_semester" &&
        recordMatchesStudent(record, student)
      );
      // Gunakan catatan terbaru untuk setiap jenis ujian, termasuk status belum dinilai.
      const latestExams = new Map();
      matchingExamRecords.forEach((record) => {
        const type = examTypeOf(record);
        if (!examTypes.some((exam) => exam.key === type)) return;
        const previous = latestExams.get(type);
        if (!previous || timestampOf(record.tanggal) >= timestampOf(previous.tanggal)) {
          latestExams.set(type, record);
        }
      });

      const pts = isTahsinProgram
        ? emptyAssessmentRange()
        : ptsRange(allHistory, history, latestExams.get("uts tahfidz"));
      const pas = isTahsinProgram
        ? emptyAssessmentRange()
        : assessmentRange(allHistory, history, latestExams.get("uas tahfidz"));

      const legacyExams = matchingExamRecords
        .filter(record => examTypeOf(record) === "ujian tahsin/iqra")
        .map(record => ({
          label: examRecordLabel(record),
          date: dateLabel(record.tanggal),
          score: examScoreOf(record),
          predicate: displayValue(record.status),
          notes: String(record.evaluasi || ""),
          gradeStatus: displayValue(record.status_penilaian || (examScoreOf(record) === "-" ? "Belum Dinilai" : "Sudah Dinilai")),
          year: displayValue(record.tahun_ajaran),
          semester: displayValue(record.semester)
        }));

      const exams = {};
      examTypes.forEach((exam) => {
        const record = latestExams.get(exam.key) || null;
        const evaluation = String(record?.evaluasi || "");
        const fashahahMatch = evaluation.match(/Fashahah:\s*([0-9]+(?:[.,][0-9]+)?)/i);
        exams[exam.key] = {
          date: record ? dateLabel(record.tanggal) : "-",
          score: record ? examScoreOf(record) : "-",
          predicate: record ? displayValue(record.status) : "-",
          gradeStatus: record ? displayValue(record.status_penilaian || (examScoreOf(record) === "-" ? "Belum Dinilai" : "Sudah Dinilai")) : "-",
          year: record ? displayValue(record.tahun_ajaran) : "-",
          semester: record ? displayValue(record.semester) : "-",
          kelancaran: record ? displayValue(record.juz) : "-",
          tajwid: record ? displayValue(record.jumlah_baris) : "-",
          fashahah: record && fashahahMatch ? fashahahMatch[1].replace(",", ".") : "-",
          notes: record ? evaluation.replace(/\s*\|\s*Fashahah:.*$/i, "").trim() : "-"
        };
      });

      return {
        no: index + 1,
        nama: student.nama || "-",
        kelas: student.kelas || "-",
        halaqah: student.halaqah || "-",
        program: studentProgram || "Belum ditentukan",
        firstDate: first ? dateLabel(first.tanggal) : "-",
        first: locationOf(first),
        lastDate: last ? dateLabel(last.tanggal) : "-",
        last: locationOf(last),
        totalLines,
        totalPages: isTahsinProgram ? "" : Math.ceil(totalLines / 15),
        pts,
        pas,
        exams,
        examRecordCount: matchingExamRecords.length,
        examLabels: [...new Set(matchingExamRecords.map(examRecordLabel))].join(" | "),
        legacyExams
      };
    });

    return {
      rows,
      kelas,
      halaqah,
      title: [
        kelas ? "Kelas " + kelas : "Semua Kelas",
        halaqah || "Semua Halaqah"
      ].join(" · ")
    };
  }

  const csvEscape = (value) =>
    '"' + String(value ?? "").replace(/"/g, '""') + '"';

  function ensureExcelJS() {
    if (window.ExcelJS) return Promise.resolve(window.ExcelJS);
    if (window.__rhsExcelJSPromise) return window.__rhsExcelJSPromise;

    window.__rhsExcelJSPromise = new Promise((resolve, reject) => {
      const script = document.createElement("script");
      script.src = "https://cdn.jsdelivr.net/npm/exceljs@4.4.0/dist/exceljs.min.js";
      script.onload = () => {
        if (window.ExcelJS) resolve(window.ExcelJS);
        else reject(new Error("Pustaka Excel gagal dimuat."));
      };
      script.onerror = () => reject(new Error("Pustaka Excel tidak dapat diunduh. Periksa koneksi internet."));
      document.head.appendChild(script);
    });
    return window.__rhsExcelJSPromise;
  }

  const excelValue = (value) => {
    if (value === undefined || value === null || value === "") return "";
    const numeric = Number(value);
    return Number.isFinite(numeric) && String(value).trim() !== "" ? numeric : String(value);
  };

  async function exportXlsx() {
    const result = buildClassRows();
    if (!result) return;

    try {
      const ExcelJS = await ensureExcelJS();
      const workbook = new ExcelJS.Workbook();
      workbook.creator = "Rekap Hafalan Santri";
      workbook.subject = "Rekap nilai hafalan per kelas";
      workbook.title = "Rekap Nilai Hafalan " + result.title;
      workbook.created = new Date();
      workbook.modified = new Date();

      const sheet = workbook.addWorksheet("Rekap Nilai", {
        views: [{ state: "frozen", xSplit: 2, ySplit: 3 }]
      });

      const topHeader = Array(19).fill(null);
      topHeader[0] = "No";
      topHeader[1] = "Nama Santri";
      topHeader[2] = "PTS Tahfidz";
      topHeader[10] = "PAS Tahfidz";
      topHeader[18] = "Nilai Sikap";

      const middleHeader = Array(19).fill(null);
      middleHeader[2] = "Batas Terendah";
      middleHeader[5] = "Batas Tertinggi";
      middleHeader[8] = "Jml Hlm";
      middleHeader[9] = "Nilai";
      middleHeader[10] = "Batas Terendah";
      middleHeader[13] = "Batas Tertinggi";
      middleHeader[16] = "Jml Hlm";
      middleHeader[17] = "Nilai";

      const bottomHeader = Array(19).fill(null);
      [
        [2, "Juz"], [3, "Surat"], [4, "Ayat"],
        [5, "Juz"], [6, "Surat"], [7, "Ayat"],
        [10, "Juz"], [11, "Surat"], [12, "Ayat"],
        [13, "Juz"], [14, "Surat"], [15, "Ayat"]
      ].forEach(([index, label]) => { bottomHeader[index] = label; });

      sheet.addRow(topHeader);
      sheet.addRow(middleHeader);
      sheet.addRow(bottomHeader);

      [
        "A1:A3", "B1:B3", "C1:J1", "K1:R1", "S1:S3",
        "C2:E2", "F2:H2", "I2:I3", "J2:J3",
        "K2:M2", "N2:P2", "Q2:Q3", "R2:R3"
      ].forEach((range) => sheet.mergeCells(range));

      const widths = [6, 28, 9, 18, 8, 9, 18, 8, 10, 10, 9, 18, 8, 9, 18, 8, 10, 10, 13];
      widths.forEach((width, index) => { sheet.getColumn(index + 1).width = width; });

      const border = {
        top: { style: "thin", color: { argb: "FFD1D5DB" } },
        left: { style: "thin", color: { argb: "FFD1D5DB" } },
        bottom: { style: "thin", color: { argb: "FFD1D5DB" } },
        right: { style: "thin", color: { argb: "FFD1D5DB" } }
      };

      for (let rowNumber = 1; rowNumber <= 3; rowNumber++) {
        const headerRow = sheet.getRow(rowNumber);
        headerRow.height = rowNumber === 1 ? 27 : 25;
        headerRow.eachCell({ includeEmpty: true }, (cell) => {
          cell.border = border;
          cell.alignment = { horizontal: "center", vertical: "middle", wrapText: true };
          if (rowNumber === 1) {
            cell.fill = { type: "pattern", pattern: "solid", fgColor: { argb: "FF1F6F54" } };
            cell.font = { bold: true, color: { argb: "FFFFFFFF" }, size: 11 };
          } else if (rowNumber === 2) {
            cell.fill = { type: "pattern", pattern: "solid", fgColor: { argb: "FFE3F0E9" } };
            cell.font = { bold: true, color: { argb: "FF174D3B" }, size: 10 };
          } else {
            cell.fill = { type: "pattern", pattern: "solid", fgColor: { argb: "FFF2F7F4" } };
            cell.font = { bold: true, color: { argb: "FF174D3B" }, size: 10 };
          }
        });
      }

      result.rows.forEach((row, index) => {
        const ptsScore = row.exams["uts tahfidz"].score;
        const pasScore = row.exams["uas tahfidz"].score;
        const values = [
          row.no, row.nama,
          row.pts.first.juz, row.pts.first.surah, row.pts.first.ayat,
          row.pts.last.juz, row.pts.last.surah, row.pts.last.ayat,
          row.pts.totalPages, excelValue(ptsScore),
          row.pas.first.juz, row.pas.first.surah, row.pas.first.ayat,
          row.pas.last.juz, row.pas.last.surah, row.pas.last.ayat,
          row.pas.totalPages, excelValue(pasScore),
          null
        ];
        const dataRow = sheet.addRow(values);
        dataRow.height = 22;
        dataRow.eachCell({ includeEmpty: true }, (cell, columnNumber) => {
          cell.border = border;
          cell.alignment = {
            horizontal: columnNumber === 2 ? "left" : "center",
            vertical: "middle",
            wrapText: true
          };
          if (index % 2 === 1) {
            cell.fill = { type: "pattern", pattern: "solid", fgColor: { argb: "FFF7FAF8" } };
          }
        });
        [9, 17].forEach((columnNumber) => {
          dataRow.getCell(columnNumber).numFmt = "0";
        });
        [10, 18].forEach((columnNumber) => {
          if (typeof dataRow.getCell(columnNumber).value === "number") {
            dataRow.getCell(columnNumber).numFmt = "0";
          }
          dataRow.getCell(columnNumber).font = { bold: true, color: { argb: "FF174D3B" } };
        });
      });

      sheet.pageSetup = {
        paperSize: sheet.PAPER_SIZE_A4,
        orientation: "landscape",
        fitToPage: true,
        fitToWidth: 1,
        fitToHeight: 0,
        margins: { left: 0.25, right: 0.25, top: 0.5, bottom: 0.5, header: 0.2, footer: 0.2 }
      };

      // Sheet terpisah untuk nilai UTS dan UAS Tahsin/Iqra.
      const createTahsinSheet = (sheetName, examKey) => {
        const examSheet = workbook.addWorksheet(sheetName, {
          views: [{ state: "frozen", ySplit: 1 }]
        });
        const headers = [
          "No", "Nama Santri", "Kelas", "Halaqah", "Tanggal Ujian",
          "Tahun Ajaran", "Semester", "Nilai", "Predikat", "Status Penilaian",
          "Kelancaran", "Tajwid", "Fashahah", "Catatan"
        ];
        const header = examSheet.addRow(headers);
        header.height = 30;
        header.eachCell((cell) => {
          cell.font = { bold: true, color: { argb: "FFFFFFFF" }, size: 10 };
          cell.fill = { type: "pattern", pattern: "solid", fgColor: { argb: "FF1F6F54" } };
          cell.alignment = { horizontal: "center", vertical: "middle", wrapText: true };
          cell.border = border;
        });
        [6, 28, 12, 20, 16, 15, 12, 10, 18, 18, 13, 10, 11, 34].forEach((width, index) => {
          examSheet.getColumn(index + 1).width = width;
        });
        let count = 0;
        result.rows.forEach(row => {
          const exam = row.exams[examKey];
          if (!exam) return;
          count++;
          const dataRow = examSheet.addRow([
            count, row.nama, row.kelas, row.halaqah, exam.date,
            exam.year, exam.semester, excelValue(exam.score), exam.predicate,
            exam.gradeStatus, excelValue(exam.kelancaran), excelValue(exam.tajwid),
            excelValue(exam.fashahah), exam.notes
          ]);
          dataRow.height = 24;
          dataRow.eachCell({ includeEmpty: true }, (cell, columnNumber) => {
            cell.border = border;
            cell.alignment = {
              horizontal: [2, 14].includes(columnNumber) ? "left" : "center",
              vertical: "middle", wrapText: true
            };
            if (count % 2 === 0) {
              cell.fill = { type: "pattern", pattern: "solid", fgColor: { argb: "FFF7FAF8" } };
            }
          });
        });
        if (!count) {
          const emptyRow = examSheet.addRow(["Belum ada nilai pada filter ini."]);
          examSheet.mergeCells("A2:N2");
          emptyRow.getCell(1).alignment = { horizontal: "center", vertical: "middle" };
        }
        examSheet.pageSetup = {
          paperSize: examSheet.PAPER_SIZE_A4,
          orientation: "landscape",
          fitToPage: true,
          fitToWidth: 1,
          fitToHeight: 0
        };
      };
      createTahsinSheet("UTS Tahsin-Iqra", "uts tahsin/iqra");
      createTahsinSheet("UAS Tahsin-Iqra", "uas tahsin/iqra");

      // Arsip generik tetap disajikan tanpa menebak periode ujian.
      const legacySheet = workbook.addWorksheet("Verifikasi Ujian Lama", {
        views: [{ state: "frozen", ySplit: 1 }]
      });
      const legacyHeader = legacySheet.addRow([
        "No", "Nama Santri", "Kelas", "Halaqah", "Label Ujian Lama",
        "Tanggal", "Nilai", "Predikat", "Status Penilaian", "Tahun Ajaran", "Semester", "Catatan"
      ]);
      legacyHeader.height = 30;
      legacyHeader.eachCell(cell => {
        cell.font = { bold: true, color: { argb: "FFFFFFFF" }, size: 10 };
        cell.fill = { type: "pattern", pattern: "solid", fgColor: { argb: "FF92400E" } };
        cell.alignment = { horizontal: "center", vertical: "middle", wrapText: true };
        cell.border = border;
      });
      [6, 28, 12, 20, 30, 16, 10, 18, 18, 15, 12, 40].forEach((width, index) => {
        legacySheet.getColumn(index + 1).width = width;
      });
      let legacyCount = 0;
      result.rows.forEach(row => (row.legacyExams || []).forEach(exam => {
        legacyCount++;
        const dataRow = legacySheet.addRow([
          legacyCount, row.nama, row.kelas, row.halaqah, exam.label, exam.date,
          excelValue(exam.score), exam.predicate, exam.gradeStatus,
          exam.year, exam.semester, exam.notes
        ]);
        dataRow.height = 24;
        dataRow.eachCell({ includeEmpty: true }, (cell, columnNumber) => {
          cell.border = border;
          cell.alignment = { horizontal: [2, 5, 12].includes(columnNumber) ? "left" : "center", vertical: "middle", wrapText: true };
          if (legacyCount % 2 === 0) {
            cell.fill = { type: "pattern", pattern: "solid", fgColor: { argb: "FFFFF9ED" } };
          }
        });
      }));
      if (!legacyCount) {
        const emptyRow = legacySheet.addRow(["Tidak ada ujian generik yang perlu diverifikasi."]);
        legacySheet.mergeCells("A2:L2");
        emptyRow.getCell(1).alignment = { horizontal: "center", vertical: "middle" };
      }
      legacySheet.pageSetup = {
        paperSize: legacySheet.PAPER_SIZE_A4,
        orientation: "landscape",
        fitToPage: true,
        fitToWidth: 1,
        fitToHeight: 0
      };

      // Batas Hafalan menampilkan seluruh riwayat sejak input pertama
      // hingga setoran terakhir yang tersedia, tanpa dibatasi periode ujian.
      const boundsSheet = workbook.addWorksheet("Batas Hafalan", {
        views: [{ state: "frozen", ySplit: 2 }]
      });
      boundsSheet.mergeCells("A1:J1");
      boundsSheet.getCell("A1").value =
        "BATAS HAFALAN SELURUH RIWAYAT · " + result.title;
      boundsSheet.getCell("A1").font = {
        bold: true, color: { argb: "FFFFFFFF" }, size: 12
      };
      boundsSheet.getCell("A1").fill = {
        type: "pattern", pattern: "solid", fgColor: { argb: "FF1F6F54" }
      };
      boundsSheet.getCell("A1").alignment = {
        horizontal: "center", vertical: "middle"
      };
      boundsSheet.getRow(1).height = 28;
      boundsSheet.mergeCells("A2:J2");
      boundsSheet.getCell("A2").value =
        "Batas bawah = setoran pertama sejak awal pencatatan aplikasi; batas atas = setoran terakhir yang tercatat. Semua kategori setoran diperhitungkan untuk lokasi hafalan.";
      boundsSheet.getCell("A2").font = {
        italic: true, color: { argb: "FF57534E" }, size: 9
      };
      boundsSheet.getCell("A2").alignment = {
        wrapText: true, vertical: "middle"
      };
      boundsSheet.getRow(2).height = 30;

      const boundsHeaders = [
        "No", "Nama Santri", "Kelas", "Halaqah",
        "Tanggal Batas Bawah", "Hafalan Awal (Juz/Surat/Ayat)",
        "Tanggal Batas Atas", "Hafalan Terakhir (Juz/Surat/Ayat)",
        "Total Baris Sabaq", "Total Halaman Sabaq"
      ];
      const boundsHeader = boundsSheet.addRow(boundsHeaders);
      boundsHeader.height = 32;
      boundsHeader.eachCell((cell) => {
        cell.font = { bold: true, color: { argb: "FFFFFFFF" }, size: 9 };
        cell.fill = {
          type: "pattern", pattern: "solid", fgColor: { argb: "FF397D62" }
        };
        cell.alignment = {
          horizontal: "center", vertical: "middle", wrapText: true
        };
        cell.border = border;
      });
      [6, 28, 10, 16, 17, 26, 17, 26, 16, 17].forEach((width, index) => {
        boundsSheet.getColumn(index + 1).width = width;
      });

      const boundsLocation = (location) => {
        if (!location) return "-";
        const parts = [location.juz, location.surah];
        if (location.ayat && location.ayat !== "-") parts.push("Ayat " + location.ayat);
        return parts.filter((value) => value && value !== "-").join(" · ") || "-";
      };
      result.rows.forEach((row, index) => {
        const dataRow = boundsSheet.addRow([
          index + 1, row.nama, row.kelas, row.halaqah,
          row.firstDate, boundsLocation(row.first),
          row.lastDate, boundsLocation(row.last),
          row.totalLines, row.totalPages
        ]);
        dataRow.height = 24;
        dataRow.eachCell({ includeEmpty: true }, (cell, columnNumber) => {
          cell.border = border;
          cell.alignment = {
            horizontal: [2, 6, 8].includes(columnNumber) ? "left" : "center",
            vertical: "middle", wrapText: true
          };
          if (index % 2 === 1) {
            cell.fill = {
              type: "pattern", pattern: "solid", fgColor: { argb: "FFF7FAF8" }
            };
          }
        });
        [9, 10].forEach((columnNumber) => {
          dataRow.getCell(columnNumber).numFmt = "0";
        });
      });
      boundsSheet.autoFilter = {
        from: "A3", to: "J" + (result.rows.length + 3)
      };
      boundsSheet.pageSetup = {
        paperSize: boundsSheet.PAPER_SIZE_A4,
        orientation: "landscape",
        fitToPage: true,
        fitToWidth: 1,
        fitToHeight: 0,
        margins: { left: 0.25, right: 0.25, top: 0.5, bottom: 0.5, header: 0.2, footer: 0.2 }
      };

      // Lembar daftar nama santri selalu mengikuti filter ekspor yang sama.
      const rosterSheet = workbook.addWorksheet("Daftar Santri", {
        views: [{ state: "frozen", ySplit: 1 }]
      });
      const rosterHeader = rosterSheet.addRow(["No", "Halaqah", "Kelas", "Nama Santri", "Status"]);
      rosterHeader.height = 28;
      rosterHeader.eachCell((cell) => {
        cell.font = { bold: true, color: { argb: "FFFFFFFF" }, size: 10 };
        cell.fill = { type: "pattern", pattern: "solid", fgColor: { argb: "FF1F6F54" } };
        cell.alignment = { horizontal: "center", vertical: "middle", wrapText: true };
        cell.border = border;
      });
      [6, 24, 12, 30, 14].forEach((width, index) => {
        rosterSheet.getColumn(index + 1).width = width;
      });
      const rosterRows = [...result.rows].sort((a, b) =>
        String(a.halaqah).localeCompare(String(b.halaqah), "id", { numeric: true }) ||
        String(a.kelas).localeCompare(String(b.kelas), "id", { numeric: true }) ||
        String(a.nama).localeCompare(String(b.nama), "id")
      );
      rosterRows.forEach((row, index) => {
        const dataRow = rosterSheet.addRow([index + 1, row.halaqah, row.kelas, row.nama, "Aktif"]);
        dataRow.height = 21;
        dataRow.eachCell({ includeEmpty: true }, (cell, columnNumber) => {
          cell.border = border;
          cell.alignment = { horizontal: columnNumber === 4 ? "left" : "center", vertical: "middle" };
          if (index % 2 === 1) {
            cell.fill = { type: "pattern", pattern: "solid", fgColor: { argb: "FFF7FAF8" } };
          }
        });
      });
      rosterSheet.autoFilter = { from: "A1", to: "E1" };
      rosterSheet.pageSetup = {
        paperSize: rosterSheet.PAPER_SIZE_A4,
        orientation: "portrait",
        fitToPage: true,
        fitToWidth: 1,
        fitToHeight: 0
      };

      // Audit ringkas menunjukkan alasan nilai UTS/UAS yang belum terisi.
      const auditRows = result.rows.filter((row) =>
        row.exams["uts tahfidz"].score === "-" ||
        row.exams["uas tahfidz"].score === "-"
      );
      const auditSheet = workbook.addWorksheet("Audit Ujian", {
        views: [{ state: "frozen", ySplit: 1 }]
      });
      const auditHeader = auditSheet.addRow([
        "No", "Nama Santri", "Catatan Ujian Cocok", "Label yang Tersimpan",
        "Status UTS", "Status UAS", "Keterangan"
      ]);
      auditHeader.height = 30;
      auditHeader.eachCell((cell) => {
        cell.font = { bold: true, color: { argb: "FFFFFFFF" }, size: 10 };
        cell.fill = { type: "pattern", pattern: "solid", fgColor: { argb: "FF1F6F54" } };
        cell.alignment = { horizontal: "center", vertical: "middle", wrapText: true };
        cell.border = border;
      });
      [6, 28, 16, 48, 15, 15, 58].forEach((width, index) => {
        auditSheet.getColumn(index + 1).width = width;
      });
      auditRows.forEach((row, index) => {
        const uts = row.exams["uts tahfidz"];
        const uas = row.exams["uas tahfidz"];
        const reasons = [];
        if (uts.score === "-") {
          reasons.push(row.examRecordCount
            ? "Catatan ujian ada, tetapi UTS belum terdeteksi atau nilai tidak terbaca."
            : "Tidak ditemukan catatan ujian dengan nama santri yang cocok.");
        }
        if (uas.score === "-") {
          reasons.push(row.examRecordCount
            ? "Catatan ujian ada, tetapi UAS belum terdeteksi atau nilai tidak terbaca."
            : "Tidak ditemukan catatan ujian dengan nama santri yang cocok.");
        }
        const auditRow = auditSheet.addRow([
          index + 1, row.nama, row.examRecordCount, row.examLabels || "-",
          uts.score === "-" ? "Kosong" : "Terisi",
          uas.score === "-" ? "Kosong" : "Terisi",
          reasons.join(" ")
        ]);
        auditRow.height = 34;
        auditRow.eachCell({ includeEmpty: true }, (cell, columnNumber) => {
          cell.border = border;
          cell.alignment = {
            horizontal: columnNumber === 2 || columnNumber === 4 || columnNumber === 7 ? "left" : "center",
            vertical: "middle",
            wrapText: true
          };
          if (index % 2 === 1) {
            cell.fill = { type: "pattern", pattern: "solid", fgColor: { argb: "FFFFF9ED" } };
          }
        });
      });
      if (!auditRows.length) {
        auditSheet.addRow(["Semua santri pada filter ini sudah memiliki nilai UTS dan UAS."]);
        auditSheet.mergeCells("A2:G2");
        auditSheet.getCell("A2").alignment = { horizontal: "center", vertical: "middle" };
      }
      auditSheet.autoFilter = { from: "A1", to: "G1" };
      auditSheet.pageSetup = {
        paperSize: auditSheet.PAPER_SIZE_A4,
        orientation: "landscape",
        fitToPage: true,
        fitToWidth: 1,
        fitToHeight: 0
      };

      const buffer = await workbook.xlsx.writeBuffer();
      const blob = new Blob([buffer], {
        type: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet"
      });
      const url = URL.createObjectURL(blob);
      const link = document.createElement("a");
      const safeScope = [
        result.kelas ? "kelas_" + result.kelas : "semua_kelas",
        result.halaqah ? "halaqah_" + result.halaqah : "semua_halaqah"
      ].join("_").replace(/[^a-z0-9._-]+/gi, "_");
      link.href = url;
      link.download = "rekap_nilai_" + safeScope + "_" +
        new Date().toLocaleDateString("en-CA") + ".xlsx";
      document.body.appendChild(link);
      link.click();
      link.remove();
      setTimeout(() => URL.revokeObjectURL(url), 1500);
      if (typeof window.showToast === "function") window.showToast("Ekspor Excel berhasil dibuat.");
    } catch (error) {
      console.error("[export-rekap-kelas]", error);
      const message = error && error.message ? error.message : "Terjadi kesalahan saat membuat Excel.";
      if (typeof window.showToast === "function") window.showToast(message, true);
      else alert(message);
    }
  }

  async function exportHalaqahDirectoryXlsx() {
    if (!Array.isArray(window.masterHalaqah) || !Array.isArray(window.masterSantri)) {
      alert("Data Halaqah dan santri belum selesai dimuat. Silakan muat ulang aplikasi.");
      return;
    }

    const role = window.currentUser && window.currentUser.role;
    const assignedHall = role === "Guru"
      ? String(window.currentUser.halaqah || "").trim()
      : "";
    if (role === "Guru" && !assignedHall) {
      alert("Akun Guru belum memiliki penugasan Halaqah. Hubungi Admin.");
      return;
    }
    const sourceHalaqah = (window.masterHalaqah || []).filter((hall) =>
      !assignedHall || normalizeName(hall.nama) === normalizeName(assignedHall)
    );
    const sourceSantri = (window.masterSantri || []).filter((student) =>
      !assignedHall || normalizeName(student.halaqah) === normalizeName(assignedHall)
    );

    try {
      const ExcelJS = await ensureExcelJS();
      const workbook = new ExcelJS.Workbook();
      workbook.creator = "Rekap Hafalan Santri";
      workbook.subject = "Daftar Halaqah dan Santri";
      workbook.title = "Daftar Halaqah dan Santri";
      workbook.created = new Date();
      workbook.modified = new Date();

      const groups = new Map();
      const hallsByName = new Map();
      sourceHalaqah.forEach((hall, index) => {
        const name = String(hall.nama || "").trim();
        if (!name) return;
        const id = String(hall.id || "").trim();
        const key = id ? "id:" + id : "missing-id:" + index;
        groups.set(key, {
          id: id,
          nama: name,
          guru: String(hall.guru || hall.nama_guru || "").trim(),
          status: String(hall.status || "Aktif").trim(),
          jenis_program: String(hall.jenis_program || "Belum ditentukan"),
          students: []
        });
        const nameKey = normalizeName(name);
        if (!hallsByName.has(nameKey)) hallsByName.set(nameKey, []);
        hallsByName.get(nameKey).push({ id: id, key: key, hall: hall });
      });

      sourceSantri.forEach((student) => {
        const hallName = String(student.halaqah || "").trim();
        const savedHallId = String(student.halaqah_id || "").trim();
        let groupKey = savedHallId ? "id:" + savedHallId : "";
        if (!groupKey || !groups.has(groupKey)) {
          const candidates = hallsByName.get(normalizeName(hallName)) || [];
          if (candidates.length === 1) groupKey = candidates[0].key;
          else {
            // Jangan menempelkan santri ke Halaqah tertentu jika nama ganda/tidak dikenal.
            groupKey = "unlinked:" + (normalizeName(hallName) || "__tanpa_halaqah__");
            if (!groups.has(groupKey)) {
              groups.set(groupKey, {
                id: "",
                nama: hallName ? "Belum tertaut: " + hallName : "Halaqah belum ditentukan",
                guru: "",
                status: candidates.length > 1
                  ? "Nama Halaqah ambigu — perlu pemeriksaan"
                  : "Tidak terdaftar di Master Halaqah",
                jenis_program: "Belum ditentukan",
                students: []
              });
            }
          }
        }
        groups.get(groupKey).students.push(student);
      });

      const groupRows = [...groups.values()].sort((a, b) =>
        a.nama.localeCompare(b.nama, "id", { numeric: true })
      );
      const border = {
        top: { style: "thin", color: { argb: "FFD1D5DB" } },
        left: { style: "thin", color: { argb: "FFD1D5DB" } },
        bottom: { style: "thin", color: { argb: "FFD1D5DB" } },
        right: { style: "thin", color: { argb: "FFD1D5DB" } }
      };
      const styleHeader = (row) => {
        row.height = 28;
        row.eachCell((cell) => {
          cell.font = { bold: true, color: { argb: "FFFFFFFF" }, size: 10 };
          cell.fill = { type: "pattern", pattern: "solid", fgColor: { argb: "FF1F6F54" } };
          cell.alignment = { horizontal: "center", vertical: "middle", wrapText: true };
          cell.border = border;
        });
      };

      const hallSheet = workbook.addWorksheet("Daftar Halaqah", {
        views: [{ state: "frozen", ySplit: 1 }]
      });
      const hallHeader = hallSheet.addRow([
        "No", "Nama Halaqah", "Guru Pengampu", "Jenis Program", "Status Halaqah",
        "Santri Aktif", "Santri Nonaktif", "Total Santri"
      ]);
      styleHeader(hallHeader);
      [6, 25, 25, 17, 22, 14, 17, 13].forEach((width, index) => {
        hallSheet.getColumn(index + 1).width = width;
      });
      groupRows.forEach((group, index) => {
        const activeCount = group.students.filter((s) =>
          normalizeLabel(s.status || "Aktif") === "aktif"
        ).length;
        const inactiveCount = group.students.length - activeCount;
        const row = hallSheet.addRow([
          index + 1, group.nama, group.guru || "-", group.jenis_program || "Belum ditentukan", group.status || "-",
          activeCount, inactiveCount, group.students.length
        ]);
        row.eachCell({ includeEmpty: true }, (cell, columnNumber) => {
          cell.border = border;
          cell.alignment = { horizontal: columnNumber === 2 || columnNumber === 3 ? "left" : "center", vertical: "middle" };
          if (index % 2 === 1) cell.fill = { type: "pattern", pattern: "solid", fgColor: { argb: "FFF7FAF8" } };
        });
      });
      hallSheet.autoFilter = { from: "A1", to: "H1" };
      hallSheet.pageSetup = { paperSize: hallSheet.PAPER_SIZE_A4, orientation: "landscape", fitToPage: true, fitToWidth: 1, fitToHeight: 0 };

      const studentSheet = workbook.addWorksheet("Daftar Santri", {
        views: [{ state: "frozen", ySplit: 1 }]
      });
      const studentHeader = studentSheet.addRow(["No", "Halaqah", "Program", "Nama Santri", "Kelas", "Status"]);
      styleHeader(studentHeader);
      [6, 25, 17, 30, 12, 16].forEach((width, index) => {
        studentSheet.getColumn(index + 1).width = width;
      });
      let studentIndex = 0;
      groupRows.forEach((group) => {
        const students = [...group.students].sort((a, b) =>
          String(a.nama || "").localeCompare(String(b.nama || ""), "id")
        );
        students.forEach((student) => {
          studentIndex++;
          const row = studentSheet.addRow([
            studentIndex, group.nama, group.jenis_program || "Belum ditentukan", student.nama || "-", student.kelas || "-",
            String(student.status || "Aktif")
          ]);
          row.eachCell({ includeEmpty: true }, (cell, columnNumber) => {
            cell.border = border;
            cell.alignment = { horizontal: [2, 4].includes(columnNumber) ? "left" : "center", vertical: "middle" };
            if (studentIndex % 2 === 0) cell.fill = { type: "pattern", pattern: "solid", fgColor: { argb: "FFF7FAF8" } };
          });
        });
      });
      if (!studentIndex) {
        const empty = studentSheet.addRow(["Belum ada data santri."]);
        studentSheet.mergeCells("A2:F2");
        empty.getCell(1).alignment = { horizontal: "center" };
      }
      studentSheet.autoFilter = { from: "A1", to: "F1" };
      studentSheet.pageSetup = { paperSize: studentSheet.PAPER_SIZE_A4, orientation: "portrait", fitToPage: true, fitToWidth: 1, fitToHeight: 0 };

      const buffer = await workbook.xlsx.writeBuffer();
      const blob = new Blob([buffer], { type: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet" });
      const url = URL.createObjectURL(blob);
      const link = document.createElement("a");
      link.href = url;
      link.download = "daftar_halaqah_dan_santri_" + new Date().toLocaleDateString("en-CA") + ".xlsx";
      document.body.appendChild(link);
      link.click();
      link.remove();
      setTimeout(() => URL.revokeObjectURL(url), 1500);
      if (typeof window.showToast === "function") window.showToast("Daftar Halaqah dan Santri berhasil diekspor.");
    } catch (error) {
      console.error("[export-daftar-halaqah]", error);
      const message = error && error.message ? error.message : "Terjadi kesalahan saat membuat daftar Halaqah.";
      if (typeof window.showToast === "function") window.showToast(message, true);
      else alert(message);
    }
  }

  function htmlEscape(value) {
    return String(value ?? "").replace(/[&<>"']/g, (char) => ({
      "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;"
    })[char]);
  }

  function locationLabel(location) {
    if (!location || location.juz === "-") return "-";
    return location.juz + " · " + location.surah +
      (location.ayat !== "-" ? " · Ayat " + location.ayat : "");
  }

  function printClassReport() {
    const result = buildClassRows();
    if (!result) return;

    const examLabel = (row, key) => {
      const value = row.exams[key];
      if (!value) return "—";
      if (value.gradeStatus && value.gradeStatus !== "Sudah Dinilai") return value.gradeStatus;
      return value.score === "-" ? "—" : value.score + " (" + value.predicate + ")";
    };

    const body = result.rows.map((row) =>
      "<tr>" +
        "<td>" + row.no + "</td>" +
        "<td class='name'>" + htmlEscape(row.nama) + "</td>" +
        "<td>" + htmlEscape(row.program || "Belum ditentukan") + "</td>" +
        "<td>" + htmlEscape(locationLabel(row.first)) + "</td>" +
        "<td>" + htmlEscape(locationLabel(row.last)) + "</td>" +
        "<td>" + row.totalLines + "</td>" +
        "<td>" + row.totalPages + "</td>" +
        "<td>" + htmlEscape(examLabel(row, "uts tahfidz")) + "</td>" +
        "<td>" + htmlEscape(examLabel(row, "uas tahfidz")) + "</td>" +
        "<td>" + htmlEscape(examLabel(row, "uts tahsin/iqra")) + "</td>" +
        "<td>" + htmlEscape(examLabel(row, "uas tahsin/iqra")) + "</td>" +
        "<td>" + String((row.legacyExams || []).length) + "</td>" +
      "</tr>"
    ).join("");

    const popup = window.open("", "_blank");
    if (!popup) {
      alert("Jendela cetak diblokir browser. Izinkan pop-up lalu coba lagi.");
      return;
    }

    popup.document.open();
    popup.document.write(
      "<!doctype html><html lang='id'><head><meta charset='utf-8'><title>Rekap " +
      htmlEscape(result.title) +
      "</title><style>" +
      "@page{size:A4 landscape;margin:10mm}" +
      "body{font-family:Arial,sans-serif;color:#222;font-size:9px}" +
      "h1{font-size:17px;margin:0 0 4px;text-align:center;color:#1f6f54}" +
      ".meta{text-align:center;margin:0 0 12px;color:#555;font-size:10px}" +
      "table{width:100%;border-collapse:collapse;table-layout:fixed}" +
      "th,td{border:1px solid #999;padding:5px 3px;text-align:center;vertical-align:middle;overflow-wrap:anywhere}" +
      "th{background:#e8f3ef;color:#174d3b;font-size:8px}" +
      "td.name{text-align:left;font-weight:600;width:16%}" +
      "tr:nth-child(even){background:#f8faf9}" +
      ".note{margin-top:8px;font-size:8px;color:#555}" +
      "</style></head><body>" +
      "<h1>REKAP HAFALAN DAN NILAI SANTRI</h1>" +
      "<p class='meta'>" + htmlEscape(result.title) + " · Seluruh riwayat data · Dicetak " +
      htmlEscape(new Date().toLocaleDateString("id-ID", {
        day: "2-digit", month: "long", year: "numeric"
      })) +
      "</p><table><thead><tr>" +
      "<th style='width:3%'>No</th><th style='width:16%'>Nama Santri</th><th style='width:8%'>Program</th>" +
      "<th>Hafalan Awal<br>(Juz/Jilid/Surat/Halaman)</th><th>Hafalan Terakhir<br>(Juz/Jilid/Surat/Halaman)</th>" +
      "<th style='width:6%'>Baris</th><th style='width:7%'>Halaman</th>" +
      "<th style='width:8%'>UTS Tahfidz</th><th style='width:8%'>UAS Tahfidz</th>" +
      "<th style='width:9%'>UTS Tahsin/Iqra</th><th style='width:9%'>UAS Tahsin/Iqra</th>" +
      "<th style='width:6%'>Ujian lama perlu verifikasi</th>" +
      "</tr></thead><tbody>" + body + "</tbody></table>" +
      "<p class='note'>Total baris dan halaman Sabaq dihitung untuk program Tahfidz; kolom tersebut dibiarkan kosong pada Tahsin/Iqra. Nilai ditampilkan terpisah menurut UTS/UAS dan program. Catatan ujian Tahsin/Iqra yang belum terverifikasi tetap dilaporkan terpisah di Excel.</p>" +
      "<script>window.onload=function(){setTimeout(function(){window.print();},300)};<\/script>" +
      "</body></html>"
    );
    popup.document.close();
  }


  function localDateKey(value) {
    const raw = String(value || "");
    const exactDate = raw.match(/^(\d{4}-\d{2}-\d{2})/);
    if (exactDate) return exactDate[1];
    const date = new Date(value || "");
    if (!Number.isFinite(date.getTime())) return "";
    return [
      date.getFullYear(),
      String(date.getMonth() + 1).padStart(2, "0"),
      String(date.getDate()).padStart(2, "0")
    ].join("-");
  }

  function localDateLabel(value) {
    if (!value) return "Belum ada catatan";
    const date = new Date(value + "T12:00:00");
    if (!Number.isFinite(date.getTime())) return "Belum ada catatan";
    return date.toLocaleDateString("id-ID", {
      day: "2-digit", month: "short", year: "numeric"
    });
  }

  function renderMonitorInputHalaqah() {
    const panel = $("monitor-halaqah-panel");
    const body = $("monitor-halaqah-body");
    const empty = $("monitor-halaqah-empty");
    const period = $("monitor-halaqah-period");
    const startInput = $("monitor-halaqah-start");
    const endInput = $("monitor-halaqah-end");
    if (!panel || !body) return;

    const role = window.currentUser && window.currentUser.role;
    if (role !== "Admin") {
      panel.classList.add("hidden");
      return;
    }
    panel.classList.remove("hidden");

    if (!Array.isArray(window.masterHalaqah) || !Array.isArray(window.records)) {
      body.innerHTML = "";
      if (empty) {
        empty.textContent = "Data belum selesai dimuat.";
        empty.classList.remove("hidden");
      }
      return;
    }

    const startKey = startInput ? String(startInput.value || "").trim() : "";
    const endKey = endInput ? String(endInput.value || "").trim() : "";
    if (startKey && endKey && startKey > endKey) {
      body.innerHTML = "";
      if (empty) {
        empty.textContent = "Tanggal awal tidak boleh melewati tanggal akhir.";
        empty.classList.remove("hidden");
      }
      if (period) period.textContent = "Rentang tanggal tidak valid";
      return;
    }

    if (period) {
      if (!startKey && !endKey) period.textContent = "Seluruh riwayat";
      else if (startKey && endKey) period.textContent = localDateLabel(startKey) + " – " + localDateLabel(endKey);
      else if (startKey) period.textContent = "Mulai " + localDateLabel(startKey);
      else period.textContent = "Sampai " + localDateLabel(endKey);
    }

    const allowedTypes = new Set(["setoran", "setoran_kehadiran", "ujian_semester"]);
    const studentHall = new Map();
    const studentHallById = new Map();
    (window.masterSantri || []).forEach((student) => {
      const nameKey = normalizeName(student.nama);
      const id = String(student.id || "").trim();
      if (nameKey) studentHall.set(nameKey, String(student.halaqah || "").trim());
      if (id) studentHallById.set(id, String(student.halaqah || "").trim());
    });

    const grouped = new Map();
    window.masterHalaqah
      .filter((item) => String(item.status || "Aktif") === "Aktif")
      .forEach((item) => grouped.set(String(item.nama || "").trim(), {
        nama: String(item.nama || "").trim(),
        recentCount: 0,
        recentDays: new Set(),
        lastKey: ""
      }));

    window.records.forEach((record) => {
      if (!allowedTypes.has(String(record.tipe || "").trim().toLowerCase())) return;
      const key = localDateKey(record.tanggal);
      if (!key || (startKey && key < startKey) || (endKey && key > endKey)) return;

      const recordedHall = String(record.halaqah || "").trim();
      const groupName = recordedHall ||
        (record.santri_id && studentHallById.get(String(record.santri_id))) ||
        studentHall.get(normalizeName(record.nama_santri)) || "";
      if (!groupName || !grouped.has(groupName)) return;

      const group = grouped.get(groupName);
      group.recentCount++;
      group.recentDays.add(key);
      if (!group.lastKey || key > group.lastKey) group.lastKey = key;
    });

    const rows = [...grouped.values()].sort((a, b) =>
      a.recentDays.size - b.recentDays.size ||
      a.recentCount - b.recentCount ||
      (a.lastKey || "0000-00-00").localeCompare(b.lastKey || "0000-00-00") ||
      a.nama.localeCompare(b.nama, "id", { numeric: true })
    );

    body.innerHTML = "";
    rows.forEach((item) => {
      const tr = document.createElement("tr");
      tr.className = "border-t border-amber-100 hover:bg-amber-50/40";
      [
        { value: item.nama, align: "left", bold: true },
        { value: String(item.recentDays.size), align: "center" },
        { value: String(item.recentCount), align: "center" },
        { value: localDateLabel(item.lastKey), align: "center" }
      ].forEach((cell) => {
        const td = document.createElement("td");
        td.className = "px-3 py-2 text-stone-700";
        td.style.textAlign = cell.align;
        if (cell.bold) td.style.fontWeight = "600";
        td.textContent = cell.value;
        tr.appendChild(td);
      });
      body.appendChild(tr);
    });

    if (empty) {
      empty.textContent = rows.length ? "" : "Belum ada catatan pada rentang tanggal ini.";
      empty.classList.toggle("hidden", rows.length > 0);
    }
  }

  window.renderMonitorInputHalaqah = renderMonitorInputHalaqah;
  window.addEventListener("rhs:data-loaded", renderMonitorInputHalaqah);
  ["monitor-halaqah-start", "monitor-halaqah-end"].forEach((id) => {
    const input = $(id);
    if (input) input.addEventListener("change", renderMonitorInputHalaqah);
  });
  const resetMonitorFilter = $("monitor-halaqah-reset");
  if (resetMonitorFilter) resetMonitorFilter.addEventListener("click", () => {
    if ($("monitor-halaqah-start")) $("monitor-halaqah-start").value = "";
    if ($("monitor-halaqah-end")) $("monitor-halaqah-end").value = "";
    renderMonitorInputHalaqah();
  });
  renderMonitorInputHalaqah();

  const csvButton = $("export-rekap-kelas-csv-btn");
  const printButton = $("print-rekap-kelas-btn");
  const directoryButton = $("export-daftar-halaqah-btn");
  if (csvButton) csvButton.addEventListener("click", exportXlsx);
  if (printButton) printButton.addEventListener("click", printClassReport);
  if (directoryButton) directoryButton.addEventListener("click", exportHalaqahDirectoryXlsx);
})();
