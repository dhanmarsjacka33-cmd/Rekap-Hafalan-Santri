# Aktivasi Modul Program Halaqah dan Penilaian Akademik

Frontend GitHub Pages sudah disiapkan. Backend Google Apps Script harus diperbarui pada project GAS yang terhubung ke spreadsheet agar kolom baru, backup, dan validasi server aktif.

## 1. Perbarui sumber backend

1. Buka project Google Apps Script yang saat ini dipakai aplikasi Rekap Hafalan Santri.
2. Buat versi/backup project terlebih dahulu melalui fitur Version History atau salin project.
3. Buka file `Code.gs` di project tersebut.
4. Ganti isi file `Code.gs` dengan isi terbaru dari [gas-backend/Code.gs](./Code.gs).
5. Jangan menghapus file GAS lain yang sudah ada, seperti `AuditDataSantri.gs` atau `DiagnosaLoginJacka.gs`.
6. Simpan project dan selesaikan permintaan otorisasi Google jika muncul.

## 2. Terbitkan versi Web App baru

1. Pilih **Deploy → Manage deployments**.
2. Edit deployment Web App yang saat ini digunakan aplikasi.
3. Pilih **New version**, lalu deploy.
4. Pertahankan pengaturan akses dan eksekusi yang sama dengan deployment aktif sebelumnya. Jangan membuat deployment baru dengan URL berbeda kecuali memang diperlukan.
5. Pastikan frontend tetap menggunakan URL GAS `/exec` yang aktif.

## 3. Migrasi otomatis yang aman

Migrasi berjalan ketika backend versi baru pertama kali dipanggil. Sebelum menambahkan header baru, backend akan menyalin sheet aktif yang terdampak ke sheet bernama `Backup_Akademik_...`.

Backend akan menambahkan kolom berikut tanpa memindahkan atau menghapus kolom lama:

- `Master_Halaqah`: `Jenis Program`
- `Master_Santri`: `Halaqah ID`
- `Database`: `Santri ID`, `Halaqah ID`, `Jenis Program`, `Tahun Ajaran`, `Semester`, `Periode`, `Status Penilaian` (kolom yang sudah ada tidak digandakan).

Hasil backup dan catatan migrasi muncul pada sheet `Laporan_Migrasi_Akademik`. Relasi santri ke Halaqah lama hanya diisi otomatis bila nama Halaqah cocok tepat dan hanya ada satu kandidat. ID Halaqah pada catatan Database lama juga diisi satu kali dengan aturan yang sama berdasarkan nama Halaqah yang tersimpan pada transaksi tersebut. Nama yang tidak cocok atau ganda dibiarkan kosong dan dicatat; tidak ditebak.

Program historis pada transaksi lama tidak diisi hanya berdasarkan program Halaqah saat ini, karena program Halaqah bisa saja berubah. Periode UTS/UAS pada catatan lama juga tidak ditambahkan secara spekulatif. Arsip lama tetap dipertahankan; catatan generik `Ujian Tahsin/Iqra` harus diverifikasi Admin terhadap arsip lembaga.

## 4. Konfigurasi yang perlu dilakukan Admin

1. Buka **Manajemen Halaqah**.
2. Edit setiap Halaqah aktif dan tetapkan jenis program **Tahfidz** atau **Tahsin / Iqra**. Halaqah lama yang belum memiliki program akan ditandai sebagai belum ditentukan.
3. Buka bagian **Rekap UTS dan UAS**, lalu pilih **Klasifikasikan otomatis semua ujian lama**. Sistem mengklasifikasikan massal semua catatan `ujian_semester` yang kategorinya belum dikenal dan dapat dicocokkan. Acuan UTS adalah 15 September–7 Oktober; acuan UAS adalah 25 November–15 Desember. Tanggal di antara/sekitar rentang mengikuti jarak terdekat, sehingga 9 Desember otomatis menjadi UAS. Untuk tanggal semester ganjil (Agustus–Desember), jarak maksimum dari rentang acuan adalah 45 hari. Program diambil dari snapshot Halaqah jika valid; jika kosong, program diambil dari `Master_Halaqah` berdasarkan ID atau nama unik. Tahun ajaran dan semester Ganjil hanya diisi jika sebelumnya kosong. Data yang tidak jelas tetap untuk pemeriksaan manual.
4. Isi Tahun Ajaran dan Semester ketika mencatat ujian baru. Status penilaian dapat berupa `Sudah Dinilai`, `Belum Dinilai`, `Tidak Mengikuti`, atau `Dikecualikan`.

## 5. Hasil klasifikasi ujian lama

Sebelum perubahan, sistem membuat salinan penuh sheet `Database` bernama `Backup_Klasifikasi_Ujian_...`. Hasil per baris dan pengecualian dicatat pada sheet `Laporan_Klasifikasi_Ujian`. Data yang tidak memiliki tanggal layak, Halaqah yang tidak dapat dipastikan, program yang belum diatur, atau semester yang sudah tercatat sebagai Genap tidak diubah. Tombol klasifikasi massal hanya dapat digunakan oleh Admin.

## 6. Pemeriksaan setelah aktivasi

- Muat ulang aplikasi dan pastikan Admin dapat mengatur jenis program Halaqah.
- Pastikan akun Guru hanya melihat Halaqah sesuai penugasannya.
- Uji input satu catatan Tahfidz dan satu catatan Tahsin/Iqra pada santri uji.
- Uji presensi massal, input cepat, perubahan Halaqah santri, dan catatan perpindahan; pastikan setiap catatan baru memakai ID Halaqah yang sesuai dengan peristiwa.
- Periksa snapshot `Halaqah ID` dan `Jenis Program` pada sheet Database. Untuk riwayat lama, periksa kolom yang masih kosong dan ringkasan pada `Laporan_Migrasi_Akademik`.
- Periksa gradebook (termasuk santri yang belum dinilai), rapor, ekspor Excel, ekspor daftar Halaqah, dan ekspor CSV.
- Jangan klasifikasikan data ujian lama sebelum diperiksa terhadap arsip lembaga.

## Catatan rumus nilai

Modul mempertahankan komponen dan cara hitung yang sudah digunakan oleh form ujian saat ini. Tidak ada bobot atau rumus baru yang ditambahkan karena ketentuan bobot resmi lembaga belum diberikan.
