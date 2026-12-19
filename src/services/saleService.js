import apiClient from '../api/client';
// Longer timeout: a sleeping free-tier server can take ~60s to wake. Safe to retry
// because the payload's clientRef makes the server ignore a sale it already saved.
export const processCheckout = (payload) =>
  apiClient.post('/sales/checkout', payload, { timeout: 60000 }).then(r => r.data);
export const getSaleHistory = (params) => apiClient.get('/sales/history', { params }).then(r => r.data);
export const getReturnsTotal = (params) => apiClient.get('/sales/returns-total', { params }).then(r => r.data.total_returns);
export const getSaleDetail = (id) => apiClient.get(`/sales/${id}`).then(r => r.data);
