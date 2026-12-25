# Blueprint Redesign UI/UX — Rekap Hafalan Santri

Tanggal pelaksanaan: 25 Desember 2026
Pendekatan: mobile-first progressive redesign, tanpa memindahkan hosting GitHub Pages atau backend Google Apps Script.

## Tujuan produk
Menjadikan aplikasi sebagai workspace pengelolaan pembelajaran Tahfidz dan Tahsin/Iqra. Guru menyelesaikan kegiatan harian dengan langkah sesedikit mungkin; admin mengelola data dan mutu akademik; laporan mengambil sumber dari catatan yang sama.

## Acuan produk
- Hifz Classroom — https://hifzprogress.com/features
  Acuan manajemen kelas tahfidz, setoran, perkembangan, dan pemantauan guru.
- Hifz Tracker — https://hifztracker.com/for-teachers-school/
  Acuan pengelolaan guru, kelas, penilaian, dan laporan hafalan.
- QuranTrack — https://hamzas.world/apps/quran-track/index.html
  Acuan catatan bacaan, kesalahan, perbaikan, dan histori belajar.
- Google Classroom Gradebook — https://support.google.com/edu/classroom/answer/9199710?hl=en
  Acuan buku nilai, status penilaian, dan konsistensi evaluasi.
- ClassDojo for Teachers — https://www.classdojo.com/teachers/
  Acuan ringkasan kelas dan kemudahan menemukan aktivitas.

Produk pembanding digunakan sebagai inspirasi pola interaksi, bukan sebagai klaim bahwa semua fiturnya identik dengan kebutuhan lembaga.

## Prinsip desain
1. Action-first: tindakan harian lebih menonjol daripada statistik.
2. Mobile-first: tombol dan konten utama nyaman dipakai satu tangan.
3. Program-aware: Tahfidz dan Tahsin/Iqra memiliki alur dan parameter yang sesuai.
4. One source of truth: catatan yang sama dipakai di riwayat, Gradebook, rapor, dan rekap.
5. Safe by default: data lama, nilai, dan identitas tidak ditebak atau dihapus.
6. Accessible: status tidak hanya dibedakan dengan warna; target sentuh nyaman, fokus keyboard terlihat, label input jelas.

## Arsitektur informasi
- Beranda: ringkasan hari ini, progres, tindak lanjut, aktivitas terbaru.
- Kegiatan: Input Cepat, Mode Roster, presensi, setoran, ujian.
- Santri: direktori, filter, profil, dan timeline belajar.
- Laporan: rapor, rekap kelas/Halaqah, Gradebook, nilai, riwayat, ekspor.
- Lainnya: Agenda, Administrasi, audit, dan panduan.
- Administrasi: master santri, Halaqah/program, kelas, akun, hak akses, audit.

## Pemetaan kebutuhan dan implementasi pada iterasi ini

### Fondasi / design system
- Palet Forest/Emerald, Warm Neutral, dan status lembut.
- Sistem kartu, field, tombol, radius, elevasi, spacing, focus state.
- Tipografi Work Sans yang konsisten pada header dan konten aplikasi.
- Reduced motion dan safe-area untuk perangkat mobile.

### Navigasi
- Label navigasi desktop diperjelas.
- Halaman Santri ditambahkan sebagai workspace tingkat utama.
- Navigasi HP diringkas menjadi Beranda, Kegiatan, Santri, Laporan, dan Lainnya.
- Agenda/Administrasi/Presensi diakses dari Lainnya; pilihan Administrasi hanya ditampilkan untuk pengguna non-Guru.
- Keadaan aktif navigasi dan aria-current diselaraskan.

### Beranda
- Hero dipadatkan dan hierarchy statistik diperjelas.
- Panel Aktivitas Terbaru ditambahkan; sumbernya adalah catatan yang sudah ada.
- Indikator membedakan jaringan offline, backend sedang dihubungi, data berhasil dimuat, dan backend gagal diakses.
- Tautan ke Riwayat tersedia.
- Panel Perlu Ditindaklanjuti dan Akses Cepat yang sudah ada dipertahankan.

### Kegiatan
- Mode Roster dan Mode Cepat dipertahankan.
- Kontrol input, draft presensi, sticky search, dan ukuran tombol ditata ulang melalui design system.
- Filter dan formulir lama dipertahankan supaya tidak memutus alur backend.

### Direktori dan profil Santri
- Halaman Direktori Santri ditambahkan.
- Pencarian nama, filter program/Halaqah/kelas/status.
- Kartu ringkas menunjukkan identitas, program, status, jumlah catatan, dan aktivitas terakhir.
- Profil menunjukkan ringkasan catatan, setoran terakhir, ujian terakhir, dan timeline.
- Admin mendapat shortcut edit identitas; tombol rapor mengarah ke rapor santri.
- Data Guru tetap dibatasi oleh data yang dikirim backend untuk akun tersebut.
- Santri nonaktif dapat ditampilkan melalui filter dan histori tetap tersedia.

### Laporan dan Gradebook
- Navigasi laporan lebih konsisten.
- Gradebook tetap memisahkan UTS/UAS Tahfidz dan Tahsin/Iqra.
- Gradebook desktop memakai tabel; pada HP setiap santri menjadi kartu dengan label tiap kolom.
- Nilai kosong dan status penilaian tetap mengikuti model data yang ada.

### Administrasi
- Panel administrasi yang ada dipertahankan; tampilan kartu, tombol, tabel, fokus, dan responsivitas diselaraskan.
- Menu admin tidak dimasukkan ke navigasi utama Guru.
- Tidak ada perubahan skema data atau migrasi Spreadsheet dalam redesign visual ini.

## Keputusan teknis
- Tidak mengganti GitHub Pages, domain, URL GAS, maupun pola autentikasi.
- docs/css/redesign.css dan docs/js/ux-redesign.js bekerja sebagai lapisan progresif; ID dan handler lama dipertahankan.
- Tidak mengubah rumus nilai, ambang penilaian, target hafalan, atau definisi kehadiran.
- Tidak melakukan operasi tulis ke Spreadsheet.
- Tidak memindahkan/menghapus data lama.

## Checklist uji sebelum rilis operasional
1. Login sebagai Guru dan Admin.
2. Pastikan Guru hanya melihat data Halaqah yang berhak diakses.
3. Navigasi desktop: Beranda, Kegiatan, Santri, Laporan, Agenda (admin), Administrasi (admin).
4. Navigasi HP: lima tombol utama, menu Lainnya, mode Roster, mode Cepat, agenda/admin sesuai role.
5. Cari santri dengan nama sebagian; filter program, Halaqah, kelas, aktif/nonaktif.
6. Buka profil santri, cek ringkasan, timeline, shortcut rapor, dan edit Admin.
7. Catat setoran Tahfidz dan Tahsin/Iqra; pastikan field tetap sesuai program.
8. Buat draft presensi, simpan, refresh, dan pastikan status sinkron.
9. Periksa Gradebook desktop dan HP; pastikan empat kategori nilai tidak bercampur.
10. Periksa rapor, rekap kelas/Halaqah, riwayat, ekspor, kalender, dan audit.
11. Uji jaringan lambat/terputus, refresh PWA, dan pesan error.
12. Pastikan tidak ada error JavaScript di console.

## Batas verifikasi
GitHub Actions menjalankan pemeriksaan sintaks JavaScript dan deployment GitHub Pages. Pemeriksaan tersebut tidak menggantikan uji browser langsung, integrasi GAS aktif, atau uji data riil. Uji role dan transaksi harus dilakukan setelah deployment dengan akun Guru/Admin dan koneksi backend aktif.