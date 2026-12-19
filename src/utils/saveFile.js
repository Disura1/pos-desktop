const MIME = {
  csv: 'text/csv;charset=utf-8',
  xlsx: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
  pdf: 'application/pdf',
};

// Saves a file: through the desktop app's "Save as" dialog, or as a normal
// browser download in the web/mobile version. `content` is a string or bytes.
export const saveFile = async (filename, content) => {
  if (window.electronAPI?.exportFile) return window.electronAPI.exportFile(filename, content);
  const ext = filename.split('.').pop().toLowerCase();
  const blob = new Blob([content], { type: MIME[ext] || 'application/octet-stream' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 2000);
  return { saved: true, path: filename };
};
