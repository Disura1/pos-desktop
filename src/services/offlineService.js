import apiClient from '../api/client';
import { processCheckout } from './saleService';

export const isNetworkError = (err) => !err.response; // no HTTP response reached = can't reach the server

export const cacheCatalog = async (branchId) => {
  try {
    const { data } = await apiClient.get('/products/offline-catalog', { params: { branchId } });
    await window.electronAPI.offlineCache.setCatalog(data);
  } catch {
    // silent — keep using the last good cache if this fails
  }
};

export const getCachedCatalog = () => window.electronAPI.offlineCache.getCatalog();

const norm = (v) => String(v || '').trim().toLowerCase();

// Offline equivalent of the server search: name, SKU or QR code
export const searchCachedCatalog = async (query) => {
  const q = norm(query);
  const catalog = (await getCachedCatalog()) || [];
  return catalog
    .filter((p) => p.is_active_here !== false)
    .filter((p) => [p.name, p.sku, p.barcode].some((v) => norm(v).includes(q)))
    .slice(0, 50);
};

// Offline equivalent of a scan: exact QR code or SKU
export const findInCachedCatalog = async (code) => {
  const c = norm(code);
  const catalog = (await getCachedCatalog()) || [];
  return catalog.find((p) => norm(p.barcode) === c || norm(p.sku) === c);
};

// After an offline sale, take the sold units out of the cached stock so the
// same last item can't be sold twice before reconnecting.
export const reduceCachedStock = async (cartItems) => {
  const catalog = (await getCachedCatalog()) || [];
  const sold = new Map(cartItems.map((i) => [i.sku, i.quantity]));
  const updated = catalog.map((p) =>
    sold.has(p.sku) ? { ...p, stock_qty: Math.max(0, p.stock_qty - sold.get(p.sku)) } : p
  );
  await window.electronAPI.offlineCache.setCatalog(updated);
};

export const queueOfflineSale = (payload) => window.electronAPI.offlineCache.addToQueue(payload);

// Sales waiting to sync (rejected ones are counted separately by getFailedSales)
export const getPendingSyncCount = async () => {
  const queue = await window.electronAPI.offlineCache.getQueue();
  return queue.filter((q) => !q.failed).length;
};

// Temporary receipt number for a sale made offline: TEMP-001, TEMP-002, ...
// The real receipt number is assigned by the server once the sale syncs.
export const nextOfflineReceiptNo = () => {
  let n = 1;
  try {
    n = (parseInt(localStorage.getItem('tg_offline_receipt_seq'), 10) || 0) + 1;
    localStorage.setItem('tg_offline_receipt_seq', String(n));
  } catch { n = Date.now() % 1000; }
  return `TEMP-${String(n).padStart(3, '0')}`;
};

export const getFailedSales = async () => {
  const queue = await window.electronAPI.offlineCache.getQueue();
  return queue.filter((q) => q.failed);
};

// Put a rejected sale back in line for the next sync
export const retryFailedSale = (localId) =>
  window.electronAPI.offlineCache.updateQueueEntry(localId, { failed: false, error: null });

// Permanently drops a queued sale — the cashier must confirm before calling this
export const discardQueuedSale = (localId) => window.electronAPI.offlineCache.removeFromQueue(localId);

// Call this periodically — pushes any queued offline sales to the server
export const syncOfflineQueue = async (onResult) => {
  const queue = await window.electronAPI.offlineCache.getQueue();
  for (const entry of queue) {
    if (entry.failed) continue; // already rejected by the server — waits for retry/discard
    try {
      const res = await processCheckout(entry.sale);
      await window.electronAPI.offlineCache.removeFromQueue(entry.localId);
      onResult?.({ entry, success: true, res });
    } catch (err) {
      if (isNetworkError(err)) return; // still offline — stop, try again next interval
      // Reached the server, but it rejected the sale (e.g. stock ran out while offline).
      // Keep it, flag it so it stops blocking the rest, and let the cashier decide.
      const error = err.response?.data?.error || 'Sync failed';
      await window.electronAPI.offlineCache.updateQueueEntry(entry.localId, { failed: true, error });
      onResult?.({ entry, success: false, error });
    }
  }
};
