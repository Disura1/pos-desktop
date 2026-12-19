import React, { useState } from 'react';
import { fmtCurrency } from '../utils/formatters';
import { computeStockTotals, exportStockCSV, exportStockXLSX, exportStockPDF } from '../utils/stockReport';

// Stock value / cost / potential profit cards. Shows figures for the rows it's given
// (so it follows the branch filter and search of the page it's placed on).
export const StockKpiCards = ({ rows }) => {
  const t = computeStockTotals(rows);
  const Card = ({ label, value, color, note }) => (
    <div className="card" style={{ padding: '10px 18px', flex: 1, minWidth: 170 }}>
      <div style={{ fontSize: 11, color: 'var(--text-muted)', fontWeight: 600 }}>{label}</div>
      <div style={{ fontSize: 20, fontWeight: 800, color: color || 'var(--text)' }}>{value}</div>
      {note && <div style={{ fontSize: 10.5, color: 'var(--text-muted)', marginTop: 2 }}>{note}</div>}
    </div>
  );
  return (
    <div style={{ display: 'flex', gap: 14, marginBottom: 20, flexWrap: 'wrap' }}>
      <Card label="TOTAL UNITS IN STOCK" value={t.units.toLocaleString()} />
      <Card label="STOCK VALUE (SELLING PRICE)" value={fmtCurrency(t.retail)} color="var(--info)" />
      <Card
        label="STOCK COST"
        value={fmtCurrency(t.cost)}
        color="var(--warning)"
        note={t.missingCost > 0 ? `${t.missingCost} item(s) have no cost recorded` : undefined}
      />
      <Card label="POTENTIAL PROFIT" value={fmtCurrency(t.profit)} color={t.profit >= 0 ? 'var(--success)' : 'var(--danger)'} />
    </div>
  );
};

// Export the given rows as PDF / Excel / CSV.
export const StockExportButtons = ({ rows, subtitle, title }) => {
  const [busy, setBusy] = useState(false);
  const [note, setNote] = useState({ text: '', type: 'success' });

  const run = async (fn) => {
    if (busy) return;
    setBusy(true);
    try {
      const res = await fn();
      if (res?.saved) setNote({ text: `Saved to ${res.path}`, type: 'success' });
      else setNote({ text: '', type: 'success' });
    } catch (err) {
      console.error(err);
      setNote({ text: 'Export failed. Please try again.', type: 'danger' });
    } finally {
      setBusy(false);
      setTimeout(() => setNote({ text: '', type: 'success' }), 5000);
    }
  };

  const opts = { withCost: true, subtitle, title };
  const btn = { background: 'var(--pink-light)', color: 'var(--pink-dark)', border: '1.5px solid var(--pink-mid)', fontWeight: 700 };
  return (
    <>
      <div style={{ display: 'flex', gap: 8 }}>
        <button className="btn btn-sm" style={btn} disabled={busy} onClick={() => run(() => exportStockPDF(rows, opts))}>⬇ PDF</button>
        <button className="btn btn-sm" style={btn} disabled={busy} onClick={() => run(() => exportStockXLSX(rows, opts))}>⬇ Excel</button>
        <button className="btn btn-sm" style={btn} disabled={busy} onClick={() => run(() => exportStockCSV(rows, opts))}>⬇ CSV</button>
      </div>
      {note.text && <div className={`alert alert-${note.type}`} style={{ flexBasis: '100%', marginTop: 4 }}>{note.text}</div>}
    </>
  );
};
