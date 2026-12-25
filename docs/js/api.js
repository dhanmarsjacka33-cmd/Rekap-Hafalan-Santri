async function gasCall(action, payload = {}, options = {}) {
  const timeoutMs = options.timeout || 30000;
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);

  const sessionToken = !['login', 'ping'].includes(action)
    ? sessionStorage.getItem('rhs_session')
    : '';

  try {
    // Kirim JSON sebagai text/plain agar request POST termasuk CORS-safelisted
    // dan tidak memicu preflight OPTIONS (GAS Web App tidak menyediakan handler OPTIONS).
    const res = await fetch(window.APP_CONFIG.gasUrl, {
      method: 'POST',
      mode: 'cors',
      redirect: 'follow',
      headers: { 'Content-Type': 'text/plain;charset=utf-8' },
      body: JSON.stringify({ action: action, payload: payload, sessionToken: sessionToken || '' }),
      signal: controller.signal,
    });

    clearTimeout(timer);
    if (!res.ok) throw new Error('HTTP ' + res.status);

    const text = await res.text();
    try {
      const json = JSON.parse(text);
      if (json && json.code === 'AUTH_REQUIRED' &&
          !['login', 'validateSession', 'logout', 'ping'].includes(action)) {
        window.dispatchEvent(new Event('rhs:auth-expired'));
      }
      return json;
    } catch (e) {
      const match = text.match(/\{[\s\S]*\}/);
      if (match) return JSON.parse(match[0]);
      throw new Error('Response bukan JSON: ' + text.substring(0, 200));
    }
  } catch (e) {
    clearTimeout(timer);
    console.error('[gasCall]', action, e);
    throw e;
  }
}

window.dataSdk = {
  login: (username, pin) => gasCall('login', { username, pin }),
  validateSession: () => gasCall('validateSession'),
  logout: () => gasCall('logout'),
  init: async function(handler) {
    window.RHS_DATA_LOAD_STATE = 'loading';
    window.RHS_DATA_LOAD_ERROR = '';
    window.dispatchEvent(new Event('rhs:data-loading'));
    try {
      const data = await gasCall('getAll');
      if (!data || !data.isOk) {
        const message = data && data.message ? data.message : 'Backend tidak mengembalikan data.';
        window.RHS_DATA_LOAD_STATE = 'error';
        window.RHS_DATA_LOAD_ERROR = message;
        window.dispatchEvent(new Event('rhs:data-load-failed'));
        if (typeof showToast === 'function') showToast('Gagal memuat data: ' + message, true);
        return { isOk: false, message: message };
      }
      window.records = data.records || [];
      window.masterSantri = data.masterSantri || [];
      window.masterHalaqah = data.masterHalaqah || [];
      window.masterKelas = data.masterKelas || [];
      window.RHS_DATA_LOAD_STATE = 'loaded';
      window.RHS_DATA_LOAD_ERROR = '';
      if (handler && typeof handler.onDataChanged === 'function') {
        handler.onDataChanged(window.records);
      }
      window.dispatchEvent(new Event("rhs:data-loaded"));
      return { isOk: true };
    } catch (e) {
      window.RHS_DATA_LOAD_STATE = 'error';
      window.RHS_DATA_LOAD_ERROR = e && e.message ? e.message : String(e);
      window.dispatchEvent(new Event('rhs:data-load-failed'));
      if (typeof showToast === 'function') showToast('Gagal memuat data: ' + window.RHS_DATA_LOAD_ERROR, true);
      return { isOk: false, message: window.RHS_DATA_LOAD_ERROR };
    }
  },
  getAuditLogs: () => gasCall('getAuditLogs'),
  getUsers: () => gasCall('getUsers'),
  getTeacherAccess: () => gasCall('getTeacherAccess'),
  classifyLegacyExamsAuto: () => gasCall('classifyLegacyExamsAuto'),
  grantTeacherAccess: (d) => gasCall('grantTeacherAccess', d),
  revokeTeacherAccess: (d) => gasCall('revokeTeacherAccess', d),
  createUser: (d) => gasCall('createUser', d).then(r => { if (r.isOk) refreshData(); return r; }),
  updateUser: (d) => gasCall('updateUser', d).then(r => { if (r.isOk) refreshData(); return r; }),
  deleteUser: (d) => gasCall('deleteUser', d).then(r => { if (r.isOk) refreshData(); return r; }),
  create: (row, skipRefresh = false) => gasCall('createRecord', row).then(r => { if (r.isOk && !skipRefresh) refreshData(); return r; }),
  update: (row, skipRefresh = false) => gasCall('updateRecord', row).then(r => { if (r.isOk && !skipRefresh) refreshData(); return r; }),
  delete: (row, skipRefresh = false) => gasCall('deleteRecord', row).then(r => { if (r.isOk && !skipRefresh) refreshData(); return r; }),
  bulkAttendance: (rows, skipRefresh = false) => gasCall('processBulkAttendance', rows).then(r => { if (r.isOk && !skipRefresh) refreshData(); return r; }),
  createSantri: (d) => gasCall('createSantri', d).then(r => { if (r.isOk) refreshData(); return r; }),
  bulkCreateSantri: (d) => gasCall('bulkCreateSantri', d).then(r => { if (r.isOk) refreshData(); return r; }),
  updateSantri: (d) => gasCall('updateSantri', d).then(r => { if (r.isOk) refreshData(); return r; }),
  deleteSantri: (d) => gasCall('deleteSantri', d).then(r => { if (r.isOk) refreshData(); return r; }),
  createHalaqah: (d) => gasCall('createHalaqah', d).then(r => { if (r.isOk) refreshData(); return r; }),
  updateHalaqah: (d) => gasCall('updateHalaqah', d).then(r => { if (r.isOk) refreshData(); return r; }),
  deleteHalaqah: (d) => gasCall('deleteHalaqah', d).then(r => { if (r.isOk) refreshData(); return r; }),
  createKelas: (d) => gasCall('createKelas', d).then(r => { if (r.isOk) refreshData(); return r; }),
  updateKelas: (d) => gasCall('updateKelas', d).then(r => { if (r.isOk) refreshData(); return r; }),
  deleteKelas: (d) => gasCall('deleteKelas', d).then(r => { if (r.isOk) refreshData(); return r; })
};

async function refreshData() {
  window.RHS_DATA_LOAD_STATE = 'loading';
  window.RHS_DATA_LOAD_ERROR = '';
  window.dispatchEvent(new Event('rhs:data-loading'));
  try {
    const data = await gasCall('getAll');
    if (!data || !data.isOk) {
      const message = data && data.message ? data.message : 'Respons backend tidak valid.';
      window.RHS_DATA_LOAD_STATE = 'error';
      window.RHS_DATA_LOAD_ERROR = message;
      window.dispatchEvent(new Event('rhs:data-load-failed'));
      if (typeof showToast === 'function') showToast('Gagal refresh data: ' + message, true);
      return { isOk: false, message: message };
    }
    window.records = data.records || [];
    window.masterSantri = data.masterSantri || [];
    window.masterHalaqah = data.masterHalaqah || [];
    window.masterKelas = data.masterKelas || [];
    window.RHS_DATA_LOAD_STATE = 'loaded';
    window.RHS_DATA_LOAD_ERROR = '';
    if (typeof render === 'function') render();
    window.dispatchEvent(new Event("rhs:data-loaded"));
    return { isOk: true };
  } catch (e) {
    window.RHS_DATA_LOAD_STATE = 'error';
    window.RHS_DATA_LOAD_ERROR = e && e.message ? e.message : String(e);
    window.dispatchEvent(new Event('rhs:data-load-failed'));
    if (typeof showToast === 'function') showToast('Gagal refresh data: ' + window.RHS_DATA_LOAD_ERROR, true);
    return { isOk: false, message: window.RHS_DATA_LOAD_ERROR };
  }
}