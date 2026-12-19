import { jsPDF } from 'jspdf';
import autoTable from 'jspdf-autotable';
import writeXlsxFile from 'write-excel-file/universal-single-thread';
import { exportToCSV } from './csvExport';

const num = (v) => (v == null || v === '' || isNaN(Number(v)) ? 0 : Number(v));
const price = (r) => num(r.variant_price || r.base_price);
const money = (n) => n.toLocaleString('en-LK', { minimumFractionDigits: 2, maximumFractionDigits: 2 });

// Totals for the KPI cards. Cost uses the average cost recorded for each stock line;
// lines with no cost recorded count as 0 and are reported in `missingCost`.
export const computeStockTotals = (rows) => {
  let units = 0, retail = 0, cost = 0, missingCost = 0;
  for (const r of rows) {
    const q = num(r.stock_qty);
    units += q;
    retail += q * price(r);
    if (r.avg_cost == null) { if (q > 0) missingCost += 1; }
    else cost += q * num(r.avg_cost);
  }
  return { units, retail, cost, profit: retail - cost, missingCost };
};

const status = (r) =>
  num(r.stock_qty) === 0 ? 'Out of Stock'
  : num(r.stock_qty) <= num(r.low_stock_threshold) ? 'Low Stock' : 'In Stock';

// `withCost` is false for any role that shouldn't see cost figures.
const buildColumns = (withCost) => [
  { label: 'Product', get: (r) => r.product_name },
  { label: 'SKU', get: (r) => r.sku },
  { label: 'Size', get: (r) => r.size || '' },
  { label: 'Color', get: (r) => r.color || '' },
  { label: 'Branch', get: (r) => r.branch_name },
  { label: 'Stock', get: (r) => num(r.stock_qty), numeric: true },
  { label: 'Price', get: (r) => price(r), numeric: true, money: true },
  ...(withCost ? [{ label: 'Avg Cost', get: (r) => (r.avg_cost == null ? null : num(r.avg_cost)), numeric: true, money: true }] : []),
  { label: 'Stock Value', get: (r) => num(r.stock_qty) * price(r), numeric: true, money: true },
  { label: 'Status', get: status },
];

const stamp = () => new Date().toISOString().slice(0, 10);

export const exportStockCSV = (rows, { withCost = true } = {}) =>
  exportToCSV(`stock-${stamp()}.csv`, buildColumns(withCost).map((c) => ({ label: c.label, value: c.get })), rows);

export const exportStockXLSX = async (rows, { withCost = true } = {}) => {
  const cols = buildColumns(withCost);
  const header = cols.map((c) => ({ value: c.label, fontWeight: 'bold', backgroundColor: '#FCE4EC' }));
  const body = rows.map((r) =>
    cols.map((c) => {
      const v = c.get(r);
      if (v === null || v === '') return null;
      return c.numeric
        ? { value: v, type: Number, format: c.money ? '#,##0.00' : '0', align: 'right' }
        : { value: String(v), type: String };
    }),
  );
  const widths = cols.map((c) => ({ width: c.label === 'Product' ? 32 : c.label === 'Branch' ? 18 : 12 }));
  const buffer = await writeXlsxFile([header, ...body], { columns: widths, sheet: 'Stock' }).toArrayBuffer();
  return window.electronAPI.exportFile(`stock-${stamp()}.xlsx`, new Uint8Array(buffer));
};

export const exportStockPDF = async (rows, { withCost = true, title = 'Stock Report', subtitle = '' } = {}) => {
  const cols = buildColumns(withCost);
  const totals = computeStockTotals(rows);
  const doc = new jsPDF({ orientation: 'landscape', unit: 'pt', format: 'a4' });
  doc.setFontSize(16);
  doc.text(`Teen Girl - ${title}`, 40, 40);
  doc.setFontSize(9);
  doc.setTextColor(110);
  doc.text(`${subtitle ? subtitle + '  |  ' : ''}Generated ${new Date().toLocaleString()}`, 40, 56);
  doc.setTextColor(0);
  doc.setFontSize(10);
  const summary = [
    `Units: ${totals.units}`,
    `Stock value (selling): LKR ${money(totals.retail)}`,
    ...(withCost ? [`Stock cost: LKR ${money(totals.cost)}`, `Potential profit: LKR ${money(totals.profit)}`] : []),
  ].join('     ');
  doc.text(summary, 40, 74);

  autoTable(doc, {
    startY: 88,
    head: [cols.map((c) => c.label)],
    body: rows.map((r) => cols.map((c) => {
      const v = c.get(r);
      if (v === null || v === '') return '-';
      return c.money ? money(v) : String(v);
    })),
    styles: { fontSize: 8, cellPadding: 3 },
    headStyles: { fillColor: [233, 30, 99] },
    columnStyles: Object.fromEntries(cols.map((c, i) => [i, c.numeric ? { halign: 'right' } : {}])),
    margin: { left: 40, right: 40 },
    didDrawPage: () => {
      doc.setFontSize(8);
      doc.setTextColor(130);
      doc.text(`Page ${doc.getCurrentPageInfo().pageNumber}`, doc.internal.pageSize.getWidth() - 70, doc.internal.pageSize.getHeight() - 20);
      doc.setTextColor(0);
    },
  });
  return window.electronAPI.exportFile(`stock-${stamp()}.pdf`, new Uint8Array(doc.output('arraybuffer')));
};
