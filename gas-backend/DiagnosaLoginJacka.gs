/**
 * DIAGNOSTIK LOGIN JACKA — READ ONLY
 * Jalankan dari editor Apps Script yang terhubung ke spreadsheet.
 * Memeriksa username unik, header, Role, dan kecocokan PIN yang Anda masukkan.
 * PIN tidak ditulis ke Logger atau ditampilkan kembali.
 *
 * Fungsi ini TIDAK mengubah sheet, akun, PIN, atau deployment.
 */
function diagnosaLoginJacka() {
  const ui = SpreadsheetApp.getUi();
  const ss = SpreadsheetApp.getActiveSpreadsheet();
  const sheet = ss && ss.getSheetByName('Users');

  if (!sheet) {
    ui.alert('Diagnosa login', 'Sheet "Users" tidak ditemukan pada spreadsheet yang terhubung ke Apps Script ini.', ui.ButtonSet.OK);
    return;
  }

  if (sheet.getLastRow() < 2) {
    ui.alert('Diagnosa login', 'Sheet "Users" belum memiliki baris akun. Pastikan Apps Script terhubung ke spreadsheet database yang benar.', ui.ButtonSet.OK);
    return;
  }

  const raw = sheet.getDataRange().getValues();
  const display = sheet.getDataRange().getDisplayValues();
  const norm = value => String(value == null ? '' : value).trim().toLowerCase().replace(/\s+/g, ' ');
  const headers = raw[0].map(norm);
  const ix = {
    username: headers.indexOf('username'),
    pin: headers.indexOf('pin'),
    role: headers.indexOf('role'),
    reference: headers.indexOf('referensi')
  };

  const missing = Object.keys(ix).filter(key => ix[key] < 0);
  if (missing.length) {
    ui.alert(
      'Format sheet Users tidak sesuai',
      'Kolom yang tidak ditemukan: ' + missing.join(', ') +
      '. Backend memerlukan header Username, PIN, Role, dan Referensi.',
      ui.ButtonSet.OK
    );
    return;
  }

  const matches = [];
  for (let i = 1; i < raw.length; i++) {
    if (norm(raw[i][ix.username]) === 'jacka') matches.push(i);
  }

  if (matches.length === 0) {
    ui.alert(
      'Akun Jacka tidak ditemukan',
      'Tidak ada baris dengan Username "Jacka" pada sheet Users di spreadsheet yang sedang terhubung. Periksa apakah ini database yang benar dan apakah username sudah tercatat.',
      ui.ButtonSet.OK
    );
    return;
  }

  if (matches.length > 1) {
    ui.alert(
      'Username Jacka duplikat',
      'Ditemukan ' + matches.length + ' baris akun Jacka: baris ' +
      matches.map(i => i + 1).join(', ') +
      '. Backend menolak username yang tidak unik. Tidak ada data yang diubah.',
      ui.ButtonSet.OK
    );
    return;
  }

  const rowIndex = matches[0];
  const row = raw[rowIndex];
  const shown = display[rowIndex];
  const role = String(row[ix.role] == null ? '' : row[ix.role]).trim();
  const supportedRole = ['Admin', 'Guru'].includes(role);

  const response = ui.prompt(
    'Verifikasi PIN Jacka',
    'Masukkan PIN yang tadi Anda gunakan untuk login. PIN hanya dibandingkan di memori dan tidak disimpan atau dicetak ke log.',
    ui.ButtonSet.OK_CANCEL
  );

  if (response.getSelectedButton() !== ui.Button.OK) {
    ui.alert('Diagnosa dibatalkan. Tidak ada perubahan data.');
    return;
  }

  const enteredPin = String(response.getResponseText() == null ? '' : response.getResponseText()).trim();
  const storedPin = String(row[ix.pin] == null ? '' : row[ix.pin]).trim();
  const pinMatches = !!enteredPin && storedPin === enteredPin;

  let result = 'Akun ditemukan tepat satu kali pada baris ' + (rowIndex + 1) + '.\n';
  result += 'Username: cocok.\n';
  result += 'Role: ' + (supportedRole ? role + ' (diterima backend).' : '“' + role + '” (tidak diterima; harus Admin atau Guru).') + '\n';
  result += 'PIN: ' + (pinMatches ? 'cocok dengan nilai yang dibaca backend.' : 'TIDAK cocok dengan nilai yang dibaca backend.') + '\n';
  result += 'Jenis nilai PIN di sheet: ' + (row[ix.pin] === null ? 'null' : typeof row[ix.pin]) + '.\n';
  result += 'Panjang nilai PIN tersimpan: ' + storedPin.length + ' karakter.\n';
  result += 'Panjang PIN yang dimasukkan: ' + enteredPin.length + ' karakter.\n';
  result += 'Nilai PIN tidak ditampilkan.\n\n';

  if (!supportedRole) {
    result += 'Tindakan: perbaiki kolom Role menjadi persis Admin atau Guru melalui pengelolaan akun.';
  } else if (!pinMatches) {
    result += 'Tindakan: periksa kolom PIN pada baris akun ini. Jangan mengubah akun lain.';
  } else {
    result += 'Data akun pada sheet ini cocok. Jika login aplikasi masih ditolak, kemungkinan aplikasi mengarah ke deployment GAS atau spreadsheet yang berbeda dari script ini.';
  }

  ui.alert('Hasil diagnosa login Jacka', result, ui.ButtonSet.OK);
}
