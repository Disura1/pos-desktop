import axios from 'axios';

const apiClient = axios.create({
  baseURL: process.env.API_URL || 'http://localhost:5000/api',
  timeout: 15000,
});

apiClient.interceptors.request.use((config) => {
  const token = localStorage.getItem('tg_token');
  if (token) config.headers.Authorization = `Bearer ${token}`;
  return config;
});

apiClient.interceptors.response.use(
  res => res,
  err => {
    const isLoginRequest = err.config?.url?.includes('/auth/login');
    // A 401 on the login request itself just means "wrong password" —
    // that's an expected error to show on the login form, not a session expiry.
    if (err.response?.status === 401 && !isLoginRequest) {
      // Let open pages (e.g. the POS cart) save their work before the reload
      window.dispatchEvent(new Event('tg-session-expired'));
      try { sessionStorage.setItem('tg_session_expired', '1'); } catch { /* ignore */ }
      localStorage.removeItem('tg_user');
      localStorage.removeItem('tg_token');
      localStorage.removeItem('tg_last_refresh');
      window.location.reload();
    }
    return Promise.reject(err);
  }
);

export default apiClient;
