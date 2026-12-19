const { contextBridge, ipcRenderer } = require('electron');

// The customer-facing display window only needs to receive cart updates —
// don't give it printing, file export, cash drawer or offline-data access.
if (process.argv.includes('--customer-display')) {
  contextBridge.exposeInMainWorld('electronAPI', {
    onCartUpdate: (callback) => {
      const handler = (_, data) => callback(data);
      ipcRenderer.on('cart-updated', handler);
      return () => ipcRenderer.removeListener('cart-updated', handler);
    },
  });
} else {
  contextBridge.exposeInMainWorld('electronAPI', {
    printReceipt: (html) => ipcRenderer.invoke('print-receipt', html),
    printLabel: (html, widthMicrons, heightMicrons) => ipcRenderer.invoke('print-label', { html, widthMicrons, heightMicrons }),
    showNotification: (title, body) => ipcRenderer.invoke('show-notification', { title, body }),
    toggleFullscreen: () => ipcRenderer.invoke('toggle-fullscreen'),
    minimizeWindow: () => ipcRenderer.invoke('minimize-window'),
    maximizeWindow: () => ipcRenderer.invoke('maximize-window'),
    getAppVersion: () => ipcRenderer.invoke('get-app-version'),
  getCustomerDisplay: () => ipcRenderer.invoke('get-customer-display'),
  setCustomerDisplay: (enabled) => ipcRenderer.invoke('set-customer-display', enabled),
  getAutoStart: () => ipcRenderer.invoke('get-auto-start'),
  setAutoStart: (enabled) => ipcRenderer.invoke('set-auto-start', enabled),
    onLowStockAlert: (callback) => {
      const handler = (_, data) => callback(data);
      ipcRenderer.on('low-stock-alert', handler);
      // Return a cleanup function so callers can remove the listener
      return () => ipcRenderer.removeListener('low-stock-alert', handler);
    },
    sendCartUpdate: (cartData) => ipcRenderer.invoke('cart-update', cartData),
    onCartUpdate: (callback) => {
      const handler = (_, data) => callback(data);
      ipcRenderer.on('cart-updated', handler);
      return () => ipcRenderer.removeListener('cart-updated', handler);
    },
    openCashDrawer: () => ipcRenderer.invoke('open-cash-drawer'),
    exportFile: (defaultName, content) => ipcRenderer.invoke('export-file', { defaultName, content }),
    offlineCache: {
      getCatalog: () => ipcRenderer.invoke('offline-get-catalog'),
      setCatalog: (data) => ipcRenderer.invoke('offline-set-catalog', data),
      getQueue: () => ipcRenderer.invoke('offline-get-queue'),
      addToQueue: (sale) => ipcRenderer.invoke('offline-add-queue', sale),
      removeFromQueue: (localId) => ipcRenderer.invoke('offline-remove-queue', localId),
      updateQueueEntry: (localId, patch) => ipcRenderer.invoke('offline-update-queue', localId, patch),
    },
  });
}
