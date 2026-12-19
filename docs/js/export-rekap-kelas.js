/* Export Rekap Hafalan & Nilai per Kelas
 * Data diambil dari Master Santri dan seluruh riwayat Database yang sudah dimuat.
 * Tidak mengubah backend maupun struktur spreadsheet.
 */
(() => {
  const $ = (id) => document.getElementById(id);
  const examTypes = [
    { key: "uts tahfidz" },
    { key: "uas tahfidz" },
    { key: "ujian tahsin/iqra" }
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

  function buildClassRows() {
    const halaqah = $("laporan-halaqah")?.value || "";
    const kelas = $("laporan-kelas")?.value || "";

    if (!kelas) {
      alert("Pilih Kelas terlebih dahulu pada filter Laporan/Rapor Santri.");
      return null;
    }
    if (!Array.isArray(window.masterSantri) || !Array.isArray(window.records)) {
      alert("Data santri belum selesai dimuat. Silakan muat ulang aplikasi.");
      return null;
    }

    const students = window.masterSantri
      .filter((student) => String(student.status || "Aktif") === "Aktif")
      .filter((student) => String(student.kelas || "") === kelas)
      .filter((student) => !halaqah || String(student.halaqah || "") === halaqah)
      .sort((a, b) => String(a.nama || "").localeCompare(String(b.nama || ""), "id"));

    if (!students.length) {
      alert("Tidak ada santri aktif pada pilihan kelas tersebut.");
      return null;
    }

    const records = window.records;
    const rows = students.map((student, index) => {
      // Selaras dengan rapor individu: batas awal/akhir memakai setoran Sabaq.
      const history = records
        .filter((record) =>
          record.tipe === "setoran_kehadiran" &&
          record.nama_santri === student.nama &&
          categoryOf(record.evaluasi) === "Sabaq"
        )
        .sort((a, b) => timestampOf(a.tanggal) - timestampOf(b.tanggal));

      const first = history[0] || null;
      const last = history[history.length - 1] || null;
      const totalLines = history.reduce(
        (sum, record) => sum + (Number(record.jumlah_baris) || 0), 0
      );

      // Satu nilai terbaru untuk tiap jenis ujian; nilai akhir tersimpan di kolom ayat.
      const latestExams = new Map();
      records.forEach((record) => {
        if (record.tipe !== "ujian_semester" || record.nama_santri !== student.nama) return;
        const type = String(record.surah || "").trim().toLocaleLowerCase("id");
        if (!examTypes.some((exam) => exam.key === type)) return;
        const previous = latestExams.get(type);
        if (!previous || timestampOf(record.tanggal) >= timestampOf(previous.tanggal)) {
          latestExams.set(type, record);
        }
      });

      const exams = {};
      examTypes.forEach((exam) => {
        const record = latestExams.get(exam.key) || null;
        exams[exam.key] = {
          date: record ? dateLabel(record.tanggal) : "-",
          score: record ? displayValue(record.ayat) : "-",
          predicate: record ? displayValue(record.status) : "-"
        };
      });

      return {
        no: index + 1,
        nama: student.nama || "-",
        kelas: student.kelas || "-",
        halaqah: student.halaqah || "-",
        firstDate: first ? dateLabel(first.tanggal) : "-",
        first: locationOf(first),
        lastDate: last ? dateLabel(last.tanggal) : "-",
        last: locationOf(last),
        totalLines,
        totalPages: (totalLines / 15).toFixed(2),
        exams
      };
    });

    return {
      rows,
      kelas,
      halaqah,
      title: "Kelas " + kelas + (halaqah ? " · " + halaqah : " · Semua Halaqah")
    };
  }

  const csvEscape = (value) =>
    '"' + String(value ?? "").replace(/"/g, '""') + '"';

  function exportCsv() {
    const result = buildClassRows();
    if (!result) return;

    const headings = [
      "No", "Nama Santri", "Kelas", "Halaqah",
      "Tanggal Hafalan Awal", "Hafalan Awal - Juz/Jilid", "Hafalan Awal - Surat/Halaman", "Hafalan Awal - Ayat",
      "Tanggal Hafalan Terakhir", "Hafalan Terakhir - Juz/Jilid", "Hafalan Terakhir - Surat/Halaman", "Hafalan Terakhir - Ayat",
      "Total Baris Hafalan Baru", "Jumlah Halaman (15 baris = 1 halaman)",
      "Tanggal UTS Tahfidz", "Nilai UTS Tahfidz", "Predikat UTS Tahfidz",
      "Tanggal UAS Tahfidz", "Nilai UAS Tahfidz", "Predikat UAS Tahfidz",
      "Tanggal Ujian Tahsin/Iqra", "Nilai Ujian Tahsin/Iqra", "Predikat Ujian Tahsin/Iqra"
    ];

    const rows = result.rows.map((row) => [
      row.no, row.nama, row.kelas, row.halaqah,
      row.firstDate, row.first.juz, row.first.surah, row.first.ayat,
      row.lastDate, row.last.juz, row.last.surah, row.last.ayat,
      row.totalLines, row.totalPages,
      row.exams["uts tahfidz"].date, row.exams["uts tahfidz"].score, row.exams["uts tahfidz"].predicate,
      row.exams["uas tahfidz"].date, row.exams["uas tahfidz"].score, row.exams["uas tahfidz"].predicate,
      row.exams["ujian tahsin/iqra"].date, row.exams["ujian tahsin/iqra"].score, row.exams["ujian tahsin/iqra"].predicate
    ]);

    const csv = [headings, ...rows]
      .map((row) => row.map(csvEscape).join(","))
      .join("\r\n");
    const blob = new Blob(["\uFEFF", csv], { type: "text/csv;charset=utf-8;" });
    const url = URL.createObjectURL(blob);
    const link = document.createElement("a");
    const safeClass = result.kelas.replace(/[^a-z0-9._-]+/gi, "_");
    link.href = url;
    link.download = "rekap_hafalan_nilai_kelas_" + safeClass + "_" +
      new Date().toLocaleDateString("en-CA") + ".csv";
    document.body.appendChild(link);
    link.click();
    link.remove();
    setTimeout(() => URL.revokeObjectURL(url), 1500);
    if (typeof window.showToast === "function") window.showToast("Ekspor kelas berhasil dibuat.");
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
      return value.score === "-" ? "-" : value.score + " (" + value.predicate + ")";
    };

    const body = result.rows.map((row) =>
      "<tr>" +
        "<td>" + row.no + "</td>" +
        "<td class='name'>" + htmlEscape(row.nama) + "</td>" +
        "<td>" + htmlEscape(locationLabel(row.first)) + "</td>" +
        "<td>" + htmlEscape(locationLabel(row.last)) + "</td>" +
        "<td>" + row.totalLines + "</td>" +
        "<td>" + row.totalPages + "</td>" +
        "<td>" + htmlEscape(examLabel(row, "uts tahfidz")) + "</td>" +
        "<td>" + htmlEscape(examLabel(row, "uas tahfidz")) + "</td>" +
        "<td>" + htmlEscape(examLabel(row, "ujian tahsin/iqra")) + "</td>" +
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
      "<th style='width:3%'>No</th><th style='width:16%'>Nama Santri</th>" +
      "<th>Hafalan Awal<br>(Juz/Surat/Ayat)</th><th>Hafalan Terakhir<br>(Juz/Surat/Ayat)</th>" +
      "<th style='width:6%'>Baris</th><th style='width:7%'>Halaman</th>" +
      "<th style='width:9%'>UTS</th><th style='width:9%'>UAS</th><th style='width:10%'>Tahsin/Iqra</th>" +
      "</tr></thead><tbody>" + body + "</tbody></table>" +
      "<p class='note'>Jumlah halaman dihitung dari total baris hafalan baru (Sabaq): 15 baris = 1 halaman. Nilai ujian menggunakan nilai rata-rata terbaru dari setiap jenis ujian.</p>" +
      "<script>window.onload=function(){setTimeout(function(){window.print();},300)};<\/script>" +
      "</body></html>"
    );
    popup.document.close();
  }

  const csvButton = $("export-rekap-kelas-csv-btn");
  const printButton = $("print-rekap-kelas-btn");
  if (csvButton) csvButton.addEventListener("click", exportCsv);
  if (printButton) printButton.addEventListener("click", printClassReport);
})();
