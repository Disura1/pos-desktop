import apiClient from '../api/client';
export const login = (credentials) =>
  apiClient.post('/auth/login', credentials, { timeout: 60000 }).then(r => r.data);
export const wakeServer = () => apiClient.get('/status', { timeout: 60000 }).catch(() => {});
export const changePassword = (data) => apiClient.put('/auth/change-password', data).then(r => r.data);
