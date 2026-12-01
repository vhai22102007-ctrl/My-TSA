// Shared service configuration.
window.SUPABASE_CONFIG = {
  url: 'https://jlnfnnrboozwywikxtel.supabase.co',
  anonKey: 'sb_publishable_hVMMz3_-yMQtsF4REDyDoQ_PRLgRGYE'
};

window.TMA_STORAGE_CONFIG = {
  publicBaseUrl: 'https://assets.tmastudy.io.vn',
  examsBaseUrl: 'https://assets.tmastudy.io.vn/data/exams/',
  gatewayUrl: 'https://tma-upload-gateway.vhai22102007.workers.dev'
};

window.TMA_AI_CONFIG = {
  endpoint: 'https://tma-upload-gateway.vhai22102007.workers.dev/ai'
};

(function () {
  'use strict';

  function cleanObjectKey(value) {
    return String(value || '')
      .replace(/\\/g, '/')
      .replace(/^\/+/, '')
      .split('/')
      .filter(function (part) { return part && part !== '.' && part !== '..'; })
      .join('/');
  }

  function ensureSupabaseAuthClient() {
    if (window.supabaseClient && window.supabaseClient.auth) {
      return window.supabaseClient;
    }
    if (window.supabase && typeof window.supabase.createClient === 'function' && window.SUPABASE_CONFIG && window.SUPABASE_CONFIG.url && window.SUPABASE_CONFIG.anonKey) {
      window.supabaseClient = window.supabase.createClient(window.SUPABASE_CONFIG.url, window.SUPABASE_CONFIG.anonKey);
      return window.supabaseClient;
    }
    return null;
  }

  function isJwtExpired(token) {
    try {
      var parts = String(token || '').split('.');
      if (parts.length !== 3) return false;
      var payloadStr = parts[1].replace(/-/g, '+').replace(/_/g, '/');
      while (payloadStr.length % 4) payloadStr += '=';
      var payload = JSON.parse(atob(payloadStr));
      if (!payload || !payload.exp) return false;
      return (payload.exp * 1000) <= (Date.now() + 30000);
    } catch (_e) {
      return false;
    }
  }

  async function getTeacherToken(forceRefresh) {
    var storedInfo = null;
    try {
      storedInfo = JSON.parse(localStorage.getItem('teacherInfo') || 'null');
    } catch (_e) {}

    try {
      var client = ensureSupabaseAuthClient();
      if (client && client.auth) {
        if (!forceRefresh && typeof client.auth.getSession === 'function') {
          var sessionResult = await client.auth.getSession();
          var freshToken = sessionResult && sessionResult.data && sessionResult.data.session && sessionResult.data.session.access_token;
          if (freshToken && !isJwtExpired(freshToken)) {
            var currentInfo = storedInfo && typeof storedInfo === 'object' ? storedInfo : {};
            currentInfo.token = freshToken;
            if (sessionResult.data.session.refresh_token) {
              currentInfo.refreshToken = sessionResult.data.session.refresh_token;
            }
            localStorage.setItem('teacherInfo', JSON.stringify(currentInfo));
            return freshToken;
          }
        }
        if (typeof client.auth.refreshSession === 'function') {
          var refreshOpts = (storedInfo && storedInfo.refreshToken) ? { refresh_token: storedInfo.refreshToken } : undefined;
          var refreshed = await client.auth.refreshSession(refreshOpts);
          var refreshedSession = refreshed && refreshed.data && refreshed.data.session;
          if (refreshedSession && refreshedSession.access_token) {
            var updatedInfo = storedInfo && typeof storedInfo === 'object' ? storedInfo : {};
            updatedInfo.token = refreshedSession.access_token;
            if (refreshedSession.refresh_token) {
              updatedInfo.refreshToken = refreshedSession.refresh_token;
            }
            localStorage.setItem('teacherInfo', JSON.stringify(updatedInfo));
            return refreshedSession.access_token;
          }
        }
      }
    } catch (error) {
      console.warn('Khong the lam moi phien giao vien cho R2:', error);
    }

    return storedInfo && storedInfo.token && !isJwtExpired(storedInfo.token) ? String(storedInfo.token) : '';
  }

  async function gatewayRequest(path, options) {
    var token = await getTeacherToken(false);
    if (!token) throw new Error('Phien giao vien da het han. Vui long dang nhap lai.');
    var requestOptions = options || {};
    var headers = new Headers(requestOptions.headers || {});
    headers.set('Authorization', 'Bearer ' + token);
    requestOptions.headers = headers;

    var response = await fetch(window.TMA_STORAGE_CONFIG.gatewayUrl + path, requestOptions);
    if (response.status === 401) {
      var refreshedToken = await getTeacherToken(true);
      if (refreshedToken && refreshedToken !== token) {
        headers.set('Authorization', 'Bearer ' + refreshedToken);
        response = await fetch(window.TMA_STORAGE_CONFIG.gatewayUrl + path, requestOptions);
      }
    }
    var result = await response.json().catch(function () { return {}; });
    if (!response.ok || result.success === false) {
      throw new Error((result.error && (result.error.message || result.error)) || result.message || ('R2 tra ve loi ' + response.status));
    }
    return result;
  }

  async function upload(key, body, contentType) {
    var objectKey = cleanObjectKey(key);
    if (!objectKey) throw new Error('Duong dan R2 khong hop le.');
    var slashIndex = objectKey.lastIndexOf('/');
    var folder = slashIndex === -1 ? '' : objectKey.slice(0, slashIndex);
    var fileName = slashIndex === -1 ? objectKey : objectKey.slice(slashIndex + 1);
    return gatewayRequest('/', {
      method: 'POST',
      headers: {
        'Content-Type': contentType || (body && body.type) || 'application/octet-stream',
        'X-File-Name': encodeURIComponent(fileName),
        'X-File-Path': encodeURIComponent(folder)
      },
      body: body
    });
  }

  window.TMAR2 = {
    publicUrl: function (key) {
      return window.TMA_STORAGE_CONFIG.publicBaseUrl.replace(/\/$/, '') + '/' + cleanObjectKey(key);
    },
    examUrl: function (fileName) {
      return window.TMA_STORAGE_CONFIG.examsBaseUrl + cleanObjectKey(fileName);
    },
    upload: upload,
    putJson: function (key, value) {
      return upload(key, new Blob([JSON.stringify(value, null, 2)], { type: 'application/json' }), 'application/json');
    },
    list: function (prefix) {
      return gatewayRequest('/objects?prefix=' + encodeURIComponent(cleanObjectKey(prefix)), { method: 'GET' });
    },
    remove: function (key) {
      return gatewayRequest('/objects?key=' + encodeURIComponent(cleanObjectKey(key)), { method: 'DELETE' });
    }
  };
})();
