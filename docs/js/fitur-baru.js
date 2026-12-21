let pecahState = { asal: '', tujuan: '', selectedIds: new Set(), allSantri: [] };
let undoState = { santriBackup: [], isAvailable: false };

function showToastBaru(message, type = 'success') { if (typeof showToast === 'function') showToast(message, type === 'error'); else alert(message); }

function openPecahModal(presetAsal = '', presetTujuan = '') {
  const halaqahData = halaqahList(); 
  const listHalaqah = halaqahData.map(h => h.nama).sort((a,b) => a.localeCompare(b, "id", {numeric: true}));
  
  const selAsal = document.getElementById('select-asal');
  const selTujuan = document.getElementById('select-tujuan');
  
  selAsal.innerHTML = '<option value="">-- Pilih Asal --</option>' + listHalaqah.map(h => `<option value="${h}">${h}</option>`).join('');
  selTujuan.innerHTML = '<option value="">-- Pilih Tujuan --</option>' + listHalaqah.map(h => `<option value="${h}">${h}</option>`).join('');

  if (presetAsal) selAsal.value = presetAsal;
  if (presetTujuan) selTujuan.value = presetTujuan;

  pecahState = { asal: presetAsal, tujuan: presetTujuan, selectedIds: new Set(), allSantri: [] };
  
  document.getElementById('search-santri-pecah').value = '';
  document.getElementById('modal-pecah').classList.remove('hidden');
  document.getElementById('modal-pecah').classList.add('flex');
  
  if (presetAsal) loadSantriPecah(presetAsal);
}

function loadSantriPecah(asal) {
  pecahState.asal = asal;
  pecahState.selectedIds.clear();
  pecahState.allSantri = window.masterSantri.filter(s => s.halaqah === asal && s.status === 'Aktif');
  renderSantriPecah();
}

function renderSantriPecah() {
  const query = document.getElementById('search-santri-pecah').value.toLowerCase();
  const container = document.getElementById('list-santri-pecah');
  const filtered = pecahState.allSantri.filter(s => s.nama.toLowerCase().includes(query));
  container.innerHTML = filtered.map(s => `
    <label class="flex items-center gap-2 p-2 hover:bg-stone-100 cursor-pointer rounded-lg">
      <input type="checkbox" value="${s.id}" ${pecahState.selectedIds.has(s.id) ? 'checked' : ''} onchange="toggleSelectSantri('${s.id}', this.checked)" class="w-4 h-4 text-emerald-600 rounded">
      <span>${s.nama}</span>
    </label>
  `).join('') || '<p class="text-stone-500 text-center py-4">Tidak ada santri ditemukan.</p>';
  updatePreviewPecah();
}

window.toggleSelectSantri = function(id, isChecked) {
  if (isChecked) pecahState.selectedIds.add(id); else pecahState.selectedIds.delete(id);
  updatePreviewPecah();
};

function updatePreviewPecah() {
  const totalAsal = pecahState.allSantri.length; const dipilih = pecahState.selectedIds.size; const sisa = totalAsal - dipilih;
  const tujuan = document.getElementById('select-tujuan').value || '[Belum dipilih]';
  document.getElementById('preview-pecah').innerHTML = `<strong>${dipilih}</strong> santri akan dipindah dari <strong>${pecahState.asal}</strong> ke <strong>${tujuan}</strong>.<br>Sisa di ${pecahState.asal}: <strong>${sisa}</strong>.`;
}

async function prosesPecahHalaqah() {
  const asal = document.getElementById('select-asal').value; const tujuan = document.getElementById('select-tujuan').value; const ids = Array.from(pecahState.selectedIds);
  if (!tujuan) { showToastBaru('Pilih halaqah tujuan!', 'error'); return; }
  if (ids.length === 0) { showToastBaru('Pilih minimal 1 santri!', 'error'); return; }
  if (asal === tujuan) { showToastBaru('Asal dan tujuan tidak boleh sama!', 'error'); return; }
  if (!confirm(`Yakin ingin memindahkan ${ids.length} santri dari ${asal} ke ${tujuan}?`)) return;

  const btn = document.getElementById('btn-confirm-pecah'); btn.disabled = true; btn.innerHTML = 'Memproses...';
  undoState.santriBackup = window.masterSantri.filter(s => ids.includes(s.id)).map(s => ({...s})); undoState.isAvailable = true;

  try {
    for (const id of ids) {
      const santri = window.masterSantri.find(s => s.id === id);
      if (santri) await window.dataSdk.updateSantri({ id: santri.id, nama: santri.nama, kelas: santri.kelas, halaqah: tujuan, foto: santri.foto, status: 'Aktif' });
    }
    showToastBaru(`Berhasil memindah ${ids.length} santri ke ${tujuan}`, 'success');
    document.getElementById('btn-close-pecah').click(); showUndoToast();
  } catch (err) { console.error(err); showToastBaru('Gagal memindahkan santri. Cek koneksi.', 'error'); }
  finally { btn.disabled = false; btn.innerHTML = 'Konfirmasi Pindah'; }
}

function showUndoToast() {
  const container = document.getElementById('toast-container'); if (!container) return;
  const toast = document.createElement('div'); toast.className = `toast bg-stone-800 text-white flex justify-between items-center gap-4`;
  toast.innerHTML = `<span>Data berhasil diubah.</span><button onclick="undoPecahHalaqah()" class="bg-white text-black px-2 py-1 rounded text-xs font-bold">Undo</button>`;
  container.appendChild(toast); setTimeout(() => toast.remove(), 10000);
}

window.undoPecahHalaqah = async function() {
  if (!undoState.isAvailable || undoState.santriBackup.length === 0) return;
  if (!confirm('Kembalikan data ke halaqah sebelumnya?')) return;
  try {
    for (const santri of undoState.santriBackup) {
      await window.dataSdk.updateSantri({ id: santri.id, nama: santri.nama, kelas: santri.kelas, halaqah: santri.halaqah, foto: santri.foto, status: santri.status });
    }
    showToastBaru('Berhasil dikembalikan (Undo).', 'success'); undoState.isAvailable = false;
  } catch (err) { showToastBaru('Undo gagal.', 'error'); }
};

function getRiwayatSetoran(studentOrName, limit = 5) {
  const isStudentObject = !!studentOrName && typeof studentOrName === 'object';
  const studentId = isStudentObject ? String(studentOrName.id || '').trim() : '';
  const studentName = isStudentObject ? studentOrName.nama : studentOrName;
  return (window.records || []).filter(r => {
    if (studentId && r.santri_id) return String(r.santri_id) === studentId;
    return normalizeStudentKey(r.nama_santri) === normalizeStudentKey(studentName);
  }).filter(r => r.tipe === 'setoran_kehadiran')
    .sort((a, b) => new Date(b.tanggal) - new Date(a.tanggal)).slice(0, limit);
}

function renderPanelRiwayat(studentOrName) {
  const panel = document.getElementById('panel-riwayat'); const list = document.getElementById('list-riwayat'); const btnSalin = document.getElementById('btn-salin-riwayat');
  if (!panel) return; const riwayat = getRiwayatSetoran(studentOrName); panel.classList.remove('hidden');
  if (riwayat.length === 0) { list.innerHTML = '<li class="text-stone-500 italic">Belum ada setoran.</li>'; btnSalin.classList.add('hidden'); return; }
  btnSalin.classList.remove('hidden'); btnSalin.onclick = () => prefillDariSetoranTerakhir(riwayat[0]);
  list.innerHTML = riwayat.map(r => {
    const kat = String(r.evaluasi).includes('[Ziyadah]') ? 'Ziyadah' : 'Murojaah'; const color = kat === 'Ziyadah' ? 'text-emerald-600' : 'text-indigo-600';
    return `<li class="border-b border-stone-200 pb-1 mb-1"><span class="font-bold text-stone-700">${new Date(r.tanggal).toLocaleDateString('id-ID')}</span> | <span class="uppercase text-xs font-bold ${color}">${kat}</span> | Juz ${r.juz} Hal/Ayat ${r.surah}:${r.ayat} | Nilai: ${r.status || '-'}${r.evaluasi && r.evaluasi.replace(/\[(Ziyadah|Murojaah)\]\s*/, '') ? `<br><span class="text-stone-500 italic">"${r.evaluasi.replace(/\[(Ziyadah|Murojaah)\]\s*/, '')}"</span>` : ''}</li>`;
  }).join('');
}

function prefillDariSetoranTerakhir(last) {
  const isZiyadah = String(last.evaluasi).includes('[Ziyadah]');
  if (document.getElementById('f-juz') && last.juz) { document.getElementById('f-juz').value = last.juz; document.getElementById('f-juz').dispatchEvent(new Event('change')); }
  if (document.getElementById('f-kategori-quran')) document.getElementById('f-kategori-quran').value = isZiyadah ? 'Ziyadah' : 'Murojaah';
  const targetFocus = document.getElementById('f-ayat') || document.getElementById('f-halaman-iqra');
  if (targetFocus) { targetFocus.value = ''; targetFocus.focus(); }
  showToastBaru('Disalin dari setoran terakhir. Silakan ubah ayat/halaman.');
}

async function jalankanMigrasiSkenario() {
  if (!confirm('Yakin ingin menjalankan Migrasi Skenario?\n\nLangkah 1: Semua santri Ibrahim pindah ke Ilham.\nLangkah 2: Pilih 16 santri Isyaka pindah ke Ibrahim.')) return;
  const btn = document.getElementById('btn-migrasi'); btn.disabled = true; btn.innerHTML = 'Memproses Langkah 1...';
  try {
    const santriIbrahim = window.masterSantri.filter(s => s.halaqah === 'Ibrahim' && s.status === 'Aktif');
    if (santriIbrahim.length === 0) { showToastBaru('Tidak ada santri di halaqah Ibrahim.', 'error'); btn.disabled = false; btn.innerHTML = 'Migrasi Skenario'; return; }
    undoState.santriBackup = santriIbrahim.map(s => ({...s})); undoState.isAvailable = true;
    for (const santri of santriIbrahim) await window.dataSdk.updateSantri({ id: santri.id, nama: santri.nama, kelas: santri.kelas, halaqah: 'Ilham', foto: santri.foto, status: 'Aktif' });
    showToastBaru(`Langkah 1 Selesai: ${santriIbrahim.length} santri Ibrahim dipindah ke Ilham.`);
    btn.disabled = false; btn.innerHTML = 'Migrasi Skenario (Isyaka/Ibrahim)';
    openPecahModal('Isyaka', 'Ibrahim');
    document.getElementById('modal-pecah-title').innerHTML = 'Langkah 2: Pilih 16 Santri Isyaka &rarr; Ibrahim';
  } catch (err) { console.error(err); showToastBaru('Migrasi Gagal di Langkah 1.', 'error'); btn.disabled = false; btn.innerHTML = 'Migrasi Skenario'; }
}

document.addEventListener('DOMContentLoaded', () => {
  const btnPecah = document.getElementById('btn-pecah-halaqah'); const btnMigrasi = document.getElementById('btn-migrasi');
  if (btnPecah) btnPecah.addEventListener('click', () => openPecahModal());
  if (btnMigrasi) btnMigrasi.addEventListener('click', jalankanMigrasiSkenario);
  const btnClose = document.getElementById('btn-close-pecah');
  if (btnClose) btnClose.addEventListener('click', () => { document.getElementById('modal-pecah').classList.add('hidden'); document.getElementById('modal-pecah').classList.remove('flex'); document.getElementById('modal-pecah-title').innerHTML = 'Pecah / Pindah Halaqah'; });
  const selAsal = document.getElementById('select-asal'); if (selAsal) selAsal.addEventListener('change', (e) => loadSantriPecah(e.target.value));
  const selTujuan = document.getElementById('select-tujuan'); if (selTujuan) selTujuan.addEventListener('change', updatePreviewPecah);
  const search = document.getElementById('search-santri-pecah'); if (search) search.addEventListener('input', renderSantriPecah);
  const btnSelectAll = document.getElementById('btn-select-all');
  if (btnSelectAll) btnSelectAll.addEventListener('click', () => { const isAllSelected = pecahState.selectedIds.size === pecahState.allSantri.length; pecahState.selectedIds.clear(); if (!isAllSelected) pecahState.allSantri.forEach(s => pecahState.selectedIds.add(s.id)); renderSantriPecah(); });
  const btnConfirm = document.getElementById('btn-confirm-pecah'); if (btnConfirm) btnConfirm.addEventListener('click', prosesPecahHalaqah);
});

const originalOpenSetoran = window.openSetoran;
if (originalOpenSetoran) { window.openSetoran = function(student) { originalOpenSetoran(student); renderPanelRiwayat(student); }; }