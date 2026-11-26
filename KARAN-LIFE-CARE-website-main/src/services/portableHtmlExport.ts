import { ErpDatabase } from '../types/erp';

async function imageUrlToDataUri(url: string): Promise<string> {
  try {
    const res = await fetch(url);
    if (!res.ok) return '';
    const blob = await res.blob();
    return await new Promise<string>((resolve) => {
      const reader = new FileReader();
      reader.onloadend = () => resolve(typeof reader.result === 'string' ? reader.result : '');
      reader.onerror = () => resolve('');
      reader.readAsDataURL(blob);
    });
  } catch {
    return '';
  }
}

function escapeJsonForScript(obj: unknown): string {
  return JSON.stringify(obj)
    .replace(/</g, '\\u003c')
    .replace(/>/g, '\\u003e')
    .replace(/&/g, '\\u0026');
}

export async function downloadPortableHtmlErp(database: ErpDatabase): Promise<void> {
  const logoDataUri = await imageUrlToDataUri('/assets/aistudio/Karan_Life_Care_Logo_6902ece0.png');
  const safeDbJson = escapeJsonForScript(database);

  const html = `<!doctype html>
<html lang="en">
<head>
<meta charset="UTF-8" />
<meta name="viewport" content="width=device-width, initial-scale=1.0" />
<title>${database.company.name} — Offline Portable ERP</title>
<style>
  :root {
    --navy: #0B2A63;
    --green: #179642;
    --gold: #F4AE1A;
    --bg: #F8FAFC;
    --card: #FFFFFF;
    --border: #E2E8F0;
    --text: #0F172A;
    --muted: #64748B;
    --danger: #DC2626;
  }
  * { box-sizing: border-box; }
  body {
    margin: 0;
    font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif;
    background: var(--bg);
    color: var(--text);
    font-size: 14px;
  }
  .topbar {
    background: #FFFFFF;
    border-bottom: 1px solid var(--border);
    padding: 12px 20px;
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    justify-content: space-between;
    gap: 12px;
    position: sticky;
    top: 0;
    z-index: 20;
  }
  .brand { display: flex; align-items: center; gap: 14px; }
  .brand img { height: 44px; width: auto; object-fit: contain; }
  .brand-meta { font-size: 12px; color: var(--muted); }
  .nav { display: flex; flex-wrap: wrap; gap: 6px; }
  .nav button {
    border: 1px solid var(--border);
    background: #fff;
    color: var(--text);
    padding: 9px 14px;
    border-radius: 8px;
    font-weight: 600;
    cursor: pointer;
    min-height: 40px;
  }
  .nav button.active {
    background: var(--navy);
    color: #fff;
    border-color: var(--navy);
  }
  .container { max-width: 1280px; margin: 0 auto; padding: 20px; }
  .card {
    background: var(--card);
    border: 1px solid var(--border);
    border-radius: 10px;
    padding: 16px;
    margin-bottom: 16px;
  }
  .grid-4 {
    display: grid;
    grid-template-columns: repeat(auto-fit, minmax(210px, 1fr));
    gap: 12px;
    margin-bottom: 16px;
  }
  .kpi-label { font-size: 12px; color: var(--muted); font-weight: 600; }
  .kpi-val { font-size: 22px; font-weight: 700; margin-top: 4px; font-variant-numeric: tabular-nums; }
  .row { display: flex; flex-wrap: wrap; gap: 12px; align-items: end; }
  .field { display: flex; flex-direction: column; gap: 4px; flex: 1; min-width: 160px; }
  .field label { font-size: 12px; font-weight: 600; color: var(--muted); }
  input, select, textarea {
    border: 1px solid #CBD5E1;
    border-radius: 8px;
    padding: 9px 10px;
    font-size: 14px;
    min-height: 40px;
    background: #fff;
    color: var(--text);
  }
  .btn {
    border: 1px solid var(--border);
    background: #fff;
    color: var(--text);
    padding: 9px 16px;
    border-radius: 8px;
    font-weight: 600;
    cursor: pointer;
    min-height: 40px;
  }
  .btn-primary { background: var(--navy); color: #fff; border-color: var(--navy); }
  .btn-green { background: var(--green); color: #fff; border-color: var(--green); }
  .btn-danger { background: #FEF2F2; color: var(--danger); border-color: #FECACA; }
  table { width: 100%; border-collapse: collapse; font-size: 13px; }
  th, td { padding: 9px 10px; border-bottom: 1px solid var(--border); text-align: left; }
  th { background: #F1F5F9; font-weight: 600; color: #334155; }
  .num { text-align: right; font-variant-numeric: tabular-nums; font-family: ui-monospace, SFMono-Regular, Menlo, monospace; }
  .mono { font-family: ui-monospace, SFMono-Regular, Menlo, monospace; font-variant-numeric: tabular-nums; }
  .hidden { display: none !important; }
  .modal-backdrop {
    position: fixed; inset: 0; background: rgba(15,23,42,0.55);
    display: flex; align-items: center; justify-content: center; padding: 16px; z-index: 50;
  }
  .modal-sheet {
    background: #fff; border-radius: 10px; max-width: 860px; width: 100%;
    max-height: 92vh; overflow-y: auto; padding: 24px; border: 1px solid var(--border);
  }
  .inv-box { border: 1px solid #0F172A; padding: 14px; font-size: 12px; }
  .inv-head { display: flex; justify-content: space-between; gap: 12px; border-bottom: 2px solid var(--navy); padding-bottom: 10px; margin-bottom: 10px; }
  .inv-table th, .inv-table td { border: 1px solid #CBD5E1; padding: 5px 6px; font-size: 11px; }
  @media print {
    body { background: #fff; }
    .no-print { display: none !important; }
    .modal-backdrop { position: static; background: none; padding: 0; }
    .modal-sheet { border: none; max-height: none; padding: 0; }
  }
</style>
</head>
<body>
<div class="topbar no-print">
  <div class="brand">
    ${logoDataUri ? `<img src="${logoDataUri}" alt="Karan Life Care" />` : `<strong style="font-size:18px;color:#0B2A63">${database.company.name}</strong>`}
    <div class="brand-meta">
      <div><strong>${database.company.name}</strong> · Portable Offline ERP</div>
      <div>GSTIN: <span class="mono">${database.company.gstin}</span> · DL: ${database.company.dlNo1} / ${database.company.dlNo2}</div>
    </div>
  </div>
  <div class="nav">
    <button id="tab-billing" class="active" onclick="showTab('billing')">Sale Bill</button>
    <button id="tab-stock" onclick="showTab('stock')">Stock &amp; Batches</button>
    <button id="tab-sales" onclick="showTab('sales')">Sales Register</button>
    <button id="tab-parties" onclick="showTab('parties')">Parties</button>
    <button onclick="exportJsonSnapshot()">Export .JSON for Sync</button>
  </div>
</div>

<div class="container no-print">
  <div id="view-billing">
    <div class="card">
      <div style="display:flex;justify-content:space-between;align-items:center;margin-bottom:12px;flex-wrap:wrap;gap:8px;">
        <h2 style="margin:0;font-size:18px;">New GST Sale Bill (Offline)</h2>
        <span class="mono" style="font-size:12px;color:#64748B;">Changes save to browser storage · Export JSON anytime to merge into Google Drive</span>
      </div>
      <div class="row" style="margin-bottom:12px;">
        <div class="field">
          <label>Customer / Medical Shop</label>
          <select id="bill-party"></select>
        </div>
        <div class="field" style="max-width:170px;">
          <label>Bill Date</label>
          <input type="date" id="bill-date" />
        </div>
        <div class="field" style="max-width:170px;">
          <label>Payment Mode</label>
          <select id="bill-mode">
            <option>Credit</option>
            <option>Cash</option>
            <option>UPI</option>
            <option>Bank / NEFT</option>
          </select>
        </div>
      </div>

      <div class="card" style="background:#F8FAFC;">
        <div class="row">
          <div class="field" style="flex:2;">
            <label>Select Item &amp; Batch</label>
            <select id="line-item-batch" onchange="onSelectBatch()"></select>
          </div>
          <div class="field" style="max-width:95px;">
            <label>Qty</label>
            <input type="number" id="line-qty" value="1" min="1" />
          </div>
          <div class="field" style="max-width:90px;">
            <label>Free</label>
            <input type="number" id="line-free" value="0" min="0" />
          </div>
          <div class="field" style="max-width:110px;">
            <label>Rate (PTR)</label>
            <input type="number" step="0.01" id="line-rate" />
          </div>
          <div class="field" style="max-width:95px;">
            <label>Disc %</label>
            <input type="number" step="0.1" id="line-disc" value="0" />
          </div>
          <button class="btn btn-primary" onclick="addLine()">+ Add Item</button>
        </div>
      </div>

      <div style="overflow-x:auto;">
        <table>
          <thead>
            <tr>
              <th>#</th>
              <th>Product</th>
              <th>Batch</th>
              <th>Exp</th>
              <th class="num">MRP</th>
              <th class="num">Qty</th>
              <th class="num">Free</th>
              <th class="num">Rate</th>
              <th class="num">Disc%</th>
              <th class="num">GST%</th>
              <th class="num">Net Amt</th>
              <th></th>
            </tr>
          </thead>
          <tbody id="bill-lines"></tbody>
        </table>
      </div>

      <div style="display:flex;justify-content:space-between;align-items:center;margin-top:16px;flex-wrap:wrap;gap:12px;">
        <div id="bill-summary" class="mono" style="font-size:13px;"></div>
        <div style="display:flex;gap:8px;">
          <button class="btn" onclick="clearBill()">Clear</button>
          <button class="btn btn-green" onclick="saveBill()">Save &amp; Print GST Bill</button>
        </div>
      </div>
    </div>
  </div>

  <div id="view-stock" class="hidden">
    <div class="card">
      <div class="row" style="margin-bottom:12px;">
        <div class="field">
          <label>Search Medicine / Company / Batch / HSN</label>
          <input type="text" id="stock-search" placeholder="Type medicine name..." oninput="renderStock()" />
        </div>
      </div>
      <div style="overflow-x:auto;">
        <table>
          <thead>
            <tr>
              <th>Item Name</th>
              <th>Mfg</th>
              <th>Pack</th>
              <th>HSN</th>
              <th>Batch</th>
              <th>Exp</th>
              <th class="num">Stock</th>
              <th class="num">MRP</th>
              <th class="num">PTR</th>
              <th class="num">GST%</th>
            </tr>
          </thead>
          <tbody id="stock-rows"></tbody>
        </table>
      </div>
    </div>
  </div>

  <div id="view-sales" class="hidden">
    <div class="card">
      <h3 style="margin-top:0;">Sales Register</h3>
      <div style="overflow-x:auto;">
        <table>
          <thead>
            <tr>
              <th>Invoice No</th>
              <th>Date</th>
              <th>Party Name</th>
              <th>Mode</th>
              <th class="num">Taxable</th>
              <th class="num">GST</th>
              <th class="num">Grand Total</th>
              <th>Action</th>
            </tr>
          </thead>
          <tbody id="sales-rows"></tbody>
        </table>
      </div>
    </div>
  </div>

  <div id="view-parties" class="hidden">
    <div class="card">
      <h3 style="margin-top:0;">Customers &amp; Suppliers</h3>
      <div style="overflow-x:auto;">
        <table>
          <thead>
            <tr>
              <th>Party Name</th>
              <th>Type</th>
              <th>GSTIN</th>
              <th>DL No.</th>
              <th>Phone</th>
              <th class="num">Opening Bal</th>
            </tr>
          </thead>
          <tbody id="parties-rows"></tbody>
        </table>
      </div>
    </div>
  </div>
</div>

<div id="print-modal" class="modal-backdrop hidden">
  <div class="modal-sheet">
    <div class="no-print" style="display:flex;justify-content:space-between;margin-bottom:12px;">
      <strong>GST Tax Invoice Preview</strong>
      <div style="display:flex;gap:8px;">
        <button class="btn btn-primary" onclick="window.print()">Print / Save PDF</button>
        <button class="btn" onclick="closePrintModal()">Close</button>
      </div>
    </div>
    <div id="print-content"></div>
  </div>
</div>

<script id="erp-seed" type="application/json">${safeDbJson}</script>
<script>
(function() {
  const LS_KEY = 'karan_portable_html_erp_v1';
  const seed = JSON.parse(document.getElementById('erp-seed').textContent);
  let db;
  try {
    const saved = localStorage.getItem(LS_KEY);
    if (saved) {
      const parsed = JSON.parse(saved);
      db = (parsed && parsed.lastModifiedAt && parsed.lastModifiedAt > seed.lastModifiedAt) ? parsed : seed;
    } else {
      db = seed;
    }
  } catch (e) {
    db = seed;
  }

  let draftLines = [];
  const logoUri = ${JSON.stringify(logoDataUri)};

  function saveDb() {
    db.lastModifiedAt = new Date().toISOString();
    try { localStorage.setItem(LS_KEY, JSON.stringify(db)); } catch (e) {}
  }

  function fmt(n) {
    return '₹' + Number(n || 0).toLocaleString('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
  }

  window.showTab = function(name) {
    ['billing','stock','sales','parties'].forEach(t => {
      document.getElementById('view-' + t).classList.toggle('hidden', t !== name);
      document.getElementById('tab-' + t).classList.toggle('active', t === name);
    });
    if (name === 'stock') renderStock();
    if (name === 'sales') renderSales();
    if (name === 'parties') renderParties();
  };

  function populateDropdowns() {
    const pSel = document.getElementById('bill-party');
    const customers = db.parties.filter(p => p.type === 'customer');
    pSel.innerHTML = customers.map(c => '<option value="' + c.id + '">' + c.name + (c.gstin ? ' (' + c.gstin + ')' : '') + '</option>').join('');

    const bSel = document.getElementById('line-item-batch');
    const opts = [];
    db.items.forEach(itm => {
      itm.batches.forEach(b => {
        if (b.qty > 0) {
          opts.push('<option value="' + itm.id + '::' + b.id + '">' + itm.name + ' | Batch: ' + b.batchNo + ' | Exp: ' + b.expiry + ' | Stock: ' + b.qty + ' | PTR: ' + b.ptr + '</option>');
        }
      });
    });
    bSel.innerHTML = opts.join('');
    document.getElementById('bill-date').value = new Date().toISOString().slice(0,10);
    onSelectBatch();
  }

  window.onSelectBatch = function() {
    const val = document.getElementById('line-item-batch').value;
    if (!val) return;
    const [itemId, batchId] = val.split('::');
    const itm = db.items.find(i => i.id === itemId);
    const bat = itm && itm.batches.find(b => b.id === batchId);
    if (bat) document.getElementById('line-rate').value = bat.ptr;
  };

  window.addLine = function() {
    const val = document.getElementById('line-item-batch').value;
    if (!val) return;
    const [itemId, batchId] = val.split('::');
    const itm = db.items.find(i => i.id === itemId);
    const bat = itm && itm.batches.find(b => b.id === batchId);
    if (!itm || !bat) return;
    const qty = Math.max(1, Number(document.getElementById('line-qty').value || 1));
    const freeQty = Math.max(0, Number(document.getElementById('line-free').value || 0));
    const rate = Math.max(0, Number(document.getElementById('line-rate').value || bat.ptr));
    const disc = Math.max(0, Math.min(100, Number(document.getElementById('line-disc').value || 0)));
    const partyId = document.getElementById('bill-party').value;
    const party = db.parties.find(p => p.id === partyId);
    const isInter = party && party.stateCode && party.stateCode !== db.company.stateCode;
    const gross = qty * rate;
    const taxable = +(gross * (1 - disc / 100)).toFixed(2);
    const tax = +(taxable * (itm.gstRate / 100)).toFixed(2);
    const cgst = isInter ? 0 : +(tax / 2).toFixed(2);
    const sgst = isInter ? 0 : +(tax / 2).toFixed(2);
    const igst = isInter ? tax : 0;
    draftLines.push({
      id: 'ln_' + Date.now() + '_' + Math.random().toString(36).slice(2,6),
      itemId: itm.id, itemName: itm.name, packing: itm.packing, hsn: itm.hsn,
      batchId: bat.id, batchNo: bat.batchNo, expiry: bat.expiry, mrp: bat.mrp,
      qty, freeQty, rate, discountPct: disc, gstRate: itm.gstRate,
      taxableAmount: taxable, cgstAmount: cgst, sgstAmount: sgst, igstAmount: igst,
      totalAmount: +(taxable + cgst + sgst + igst).toFixed(2)
    });
    renderDraftLines();
  };

  window.removeLine = function(idx) {
    draftLines.splice(idx, 1);
    renderDraftLines();
  };

  function renderDraftLines() {
    const tbody = document.getElementById('bill-lines');
    tbody.innerHTML = draftLines.map((l, i) =>
      '<tr><td>' + (i+1) + '</td><td>' + l.itemName + '</td><td class="mono">' + l.batchNo + '</td><td class="mono">' + l.expiry + '</td><td class="num">' + l.mrp.toFixed(2) + '</td><td class="num">' + l.qty + '</td><td class="num">' + l.freeQty + '</td><td class="num">' + l.rate.toFixed(2) + '</td><td class="num">' + l.discountPct + '%</td><td class="num">' + l.gstRate + '%</td><td class="num"><strong>' + l.totalAmount.toFixed(2) + '</strong></td><td><button class="btn btn-danger" style="padding:4px 8px;min-height:28px;" onclick="removeLine(' + i + ')">×</button></td></tr>'
    ).join('');
    const taxable = draftLines.reduce((s, l) => s + l.taxableAmount, 0);
    const tax = draftLines.reduce((s, l) => s + l.cgstAmount + l.sgstAmount + l.igstAmount, 0);
    const net = Math.round(taxable + tax);
    document.getElementById('bill-summary').innerHTML = 'Taxable: ' + fmt(taxable) + ' · GST: ' + fmt(tax) + ' · <strong>Net Payable: ' + fmt(net) + '</strong>';
  }

  window.clearBill = function() {
    draftLines = [];
    renderDraftLines();
  };

  window.saveBill = function() {
    if (!draftLines.length) return;
    const partyId = document.getElementById('bill-party').value;
    const party = db.parties.find(p => p.id === partyId);
    if (!party) return;
    const date = document.getElementById('bill-date').value || new Date().toISOString().slice(0,10);
    const mode = document.getElementById('bill-mode').value;
    const nextNum = db.sales.length + 1;
    const invNo = 'KLC/26-27/' + String(nextNum).padStart(3, '0');
    const taxableTotal = +draftLines.reduce((s, l) => s + l.taxableAmount, 0).toFixed(2);
    const cgstTotal = +draftLines.reduce((s, l) => s + l.cgstAmount, 0).toFixed(2);
    const sgstTotal = +draftLines.reduce((s, l) => s + l.sgstAmount, 0).toFixed(2);
    const igstTotal = +draftLines.reduce((s, l) => s + l.igstAmount, 0).toFixed(2);
    const rawTotal = taxableTotal + cgstTotal + sgstTotal + igstTotal;
    const grandTotal = Math.round(rawTotal);
    const now = new Date().toISOString();

    const inv = {
      id: 'inv_' + Date.now().toString(36),
      invoiceNo: invNo,
      date,
      billType: party.gstin ? 'tax-invoice' : 'retail-bill',
      paymentMode: mode,
      partyId: party.id,
      partyName: party.name,
      partyGstin: party.gstin || '',
      partyDlNo: party.dlNo || '',
      partyAddress: party.address || '',
      partyStateCode: party.stateCode || '33',
      isInterState: party.stateCode !== db.company.stateCode,
      lines: draftLines,
      subTotal: +draftLines.reduce((s, l) => s + l.qty * l.rate, 0).toFixed(2),
      totalDiscount: 0,
      taxableTotal, cgstTotal, sgstTotal, igstTotal,
      roundOff: +(grandTotal - rawTotal).toFixed(2),
      grandTotal,
      paidAmount: mode === 'Credit' ? 0 : grandTotal,
      notes: 'Created in Portable Offline HTML',
      createdAt: now, updatedAt: now
    };

    // Deduct stock
    draftLines.forEach(l => {
      const itm = db.items.find(i => i.id === l.itemId);
      const bat = itm && itm.batches.find(b => b.id === l.batchId);
      if (bat) {
        bat.qty = Math.max(0, bat.qty - l.qty);
        bat.freeQty = Math.max(0, bat.freeQty - l.freeQty);
        bat.updatedAt = now;
        itm.updatedAt = now;
      }
    });

    db.sales.unshift(inv);
    saveDb();
    draftLines = [];
    renderDraftLines();
    populateDropdowns();
    openPrint(inv.id);
  };

  window.renderStock = function() {
    const q = (document.getElementById('stock-search').value || '').toLowerCase();
    const rows = [];
    db.items.forEach(itm => {
      itm.batches.forEach(b => {
        const hay = (itm.name + ' ' + itm.company + ' ' + itm.hsn + ' ' + b.batchNo).toLowerCase();
        if (!q || hay.includes(q)) {
          rows.push('<tr><td><strong>' + itm.name + '</strong></td><td>' + itm.company + '</td><td>' + itm.packing + '</td><td class="mono">' + itm.hsn + '</td><td class="mono">' + b.batchNo + '</td><td class="mono">' + b.expiry + '</td><td class="num">' + b.qty + (b.freeQty ? ' +' + b.freeQty : '') + '</td><td class="num">' + b.mrp.toFixed(2) + '</td><td class="num">' + b.ptr.toFixed(2) + '</td><td class="num">' + itm.gstRate + '%</td></tr>');
        }
      });
    });
    document.getElementById('stock-rows').innerHTML = rows.join('');
  };

  window.renderSales = function() {
    document.getElementById('sales-rows').innerHTML = db.sales.map(s =>
      '<tr><td class="mono"><strong>' + s.invoiceNo + '</strong></td><td class="mono">' + s.date + '</td><td>' + s.partyName + '</td><td>' + s.paymentMode + '</td><td class="num">' + fmt(s.taxableTotal) + '</td><td class="num">' + fmt(s.cgstTotal + s.sgstTotal + s.igstTotal) + '</td><td class="num"><strong>' + fmt(s.grandTotal) + '</strong></td><td><button class="btn" style="padding:4px 10px;min-height:30px;" onclick="openPrint(\\'' + s.id + '\\')">Print</button></td></tr>'
    ).join('');
  };

  window.renderParties = function() {
    document.getElementById('parties-rows').innerHTML = db.parties.map(p =>
      '<tr><td><strong>' + p.name + '</strong></td><td>' + p.type.toUpperCase() + '</td><td class="mono">' + (p.gstin || '-') + '</td><td class="mono">' + (p.dlNo || '-') + '</td><td class="mono">' + (p.phone || '-') + '</td><td class="num">' + fmt(p.openingBalance) + '</td></tr>'
    ).join('');
  };

  window.openPrint = function(id) {
    const s = db.sales.find(x => x.id === id);
    if (!s) return;
    const html = '<div class="inv-box">' +
      '<div class="inv-head">' +
        '<div style="display:flex;gap:12px;align-items:center;">' +
          (logoUri ? '<img src="' + logoUri + '" style="height:48px;" />' : '') +
          '<div><div style="font-size:17px;font-weight:800;color:#0B2A63;">' + db.company.name + '</div>' +
          '<div>' + db.company.address + '</div>' +
          '<div>Ph: ' + db.company.phone + ' · Email: ' + db.company.email + '</div></div>' +
        '</div>' +
        '<div style="text-align:right;font-size:11px;">' +
          '<div><strong>GST TAX INVOICE</strong></div>' +
          '<div>GSTIN: <strong class="mono">' + db.company.gstin + '</strong></div>' +
          '<div>DL: ' + db.company.dlNo1 + '</div>' +
          '<div>DL: ' + db.company.dlNo2 + '</div>' +
        '</div>' +
      '</div>' +
      '<div style="display:flex;justify-content:space-between;margin-bottom:10px;gap:12px;">' +
        '<div><strong>Billed To:</strong> ' + s.partyName + '<br/>' + (s.partyAddress || '') + '<br/>GSTIN: ' + (s.partyGstin || 'Unregistered') + ' · DL: ' + (s.partyDlNo || '-') + '</div>' +
        '<div style="text-align:right;">Invoice No: <strong class="mono">' + s.invoiceNo + '</strong><br/>Date: <span class="mono">' + s.date + '</span><br/>Mode: ' + s.paymentMode + '</div>' +
      '</div>' +
      '<table class="inv-table"><thead><tr><th>#</th><th>Product</th><th>HSN</th><th>Batch</th><th>Exp</th><th class="num">MRP</th><th class="num">Qty</th><th class="num">Free</th><th class="num">Rate</th><th class="num">Disc%</th><th class="num">GST%</th><th class="num">Amount</th></tr></thead><tbody>' +
      s.lines.map((l, idx) => '<tr><td>' + (idx+1) + '</td><td>' + l.itemName + ' (' + l.packing + ')</td><td class="mono">' + l.hsn + '</td><td class="mono">' + l.batchNo + '</td><td class="mono">' + l.expiry + '</td><td class="num">' + l.mrp.toFixed(2) + '</td><td class="num">' + l.qty + '</td><td class="num">' + l.freeQty + '</td><td class="num">' + l.rate.toFixed(2) + '</td><td class="num">' + l.discountPct + '</td><td class="num">' + l.gstRate + '%</td><td class="num">' + l.totalAmount.toFixed(2) + '</td></tr>').join('') +
      '</tbody></table>' +
      '<div style="display:flex;justify-content:space-between;margin-top:12px;align-items:flex-end;">' +
        '<div style="font-size:10px;max-width:55%;white-space:pre-line;">' + db.company.terms + '</div>' +
        '<div style="text-align:right;font-size:12px;">' +
          '<div>Taxable: <span class="mono">' + fmt(s.taxableTotal) + '</span></div>' +
          '<div>CGST + SGST: <span class="mono">' + fmt(s.cgstTotal + s.sgstTotal) + '</span></div>' +
          (s.igstTotal ? '<div>IGST: <span class="mono">' + fmt(s.igstTotal) + '</span></div>' : '') +
          '<div style="font-size:16px;font-weight:800;color:#0B2A63;margin-top:4px;">Grand Total: ' + fmt(s.grandTotal) + '</div>' +
        '</div>' +
      '</div></div>';
    document.getElementById('print-content').innerHTML = html;
    document.getElementById('print-modal').classList.remove('hidden');
  };

  window.closePrintModal = function() {
    document.getElementById('print-modal').classList.add('hidden');
  };

  window.exportJsonSnapshot = function() {
    const blob = new Blob([JSON.stringify(db, null, 2)], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = 'Karan_Life_Care_ERP_Snapshot_' + new Date().toISOString().slice(0,10) + '.json';
    a.click();
    URL.revokeObjectURL(url);
  };

  populateDropdowns();
  renderDraftLines();
})();
</script>
</body>
</html>`;

  const blob = new Blob([html], { type: 'text/html;charset=utf-8' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = `Karan_Life_Care_ERP_${new Date().toISOString().slice(0, 10)}.html`;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  URL.revokeObjectURL(url);
}
