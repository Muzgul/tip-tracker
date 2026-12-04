// Tip tracker: services, pay and tips stored on this device only (localStorage).
(function () {
  'use strict';
  var KEY = 'tiptracker.v1';
  var $ = function (id) { return document.getElementById(id); };
  var money = function (n) { return '$' + (Number(n) || 0).toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 }); };
  var esc = function (s) { return String(s).replace(/[&<>"']/g, function (c) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]; }); };
  var iso = function (d) { return d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0') + '-' + String(d.getDate()).padStart(2, '0'); };
  var parse = function (s) { var p = s.split('-'); return new Date(+p[0], p[1] - 1, +p[2]); };
  var fmtDate = function (s) { return parse(s).toLocaleDateString(undefined, { weekday: 'short', month: 'short', day: 'numeric', year: 'numeric' }); };

  var db = load();
  function load() {
    try { var d = JSON.parse(localStorage.getItem(KEY)); if (d && d.entries) return d; } catch (e) { /* fall through */ }
    return { entries: [], settings: { defaultType: 'employee' }, tax: {}, lastBackup: null, guideSeen: false };
  }
  function save() { localStorage.setItem(KEY, JSON.stringify(db)); }
  if (navigator.storage && navigator.storage.persist) navigator.storage.persist();

  // ---- Segmented controls ----
  function seg(el, value) {
    if (value !== undefined) Array.prototype.forEach.call(el.children, function (b) { b.classList.toggle('on', b.dataset.v === value); });
    var on = el.querySelector('.on'); return on ? on.dataset.v : null;
  }
  ['f-type', 'f-method', 'rangeSeg'].forEach(function (id) {
    $(id).addEventListener('click', function (e) { if (e.target.dataset.v) { seg($(id), e.target.dataset.v); if (id === 'rangeSeg') renderTotals(); } });
  });

  // ---- Navigation ----
  function show(view) {
    document.querySelectorAll('section.view').forEach(function (s) { s.classList.toggle('on', s.id === 'v-' + view); });
    document.querySelectorAll('nav button').forEach(function (b) { b.classList.toggle('on', b.dataset.view === view); });
    if (view === 'totals') renderTotals();
    if (view === 'tax') renderTax();
    if (view === 'help') renderHelp();
    window.scrollTo(0, 0);
  }
  document.querySelectorAll('nav button').forEach(function (b) { b.addEventListener('click', function () { show(b.dataset.view); }); });
  $('helpBtn').addEventListener('click', function () { show('help'); });

  // ---- Log ----
  var editing = null;
  function resetForm() {
    editing = null;
    $('entryForm').reset();
    $('f-date').value = iso(new Date());
    seg($('f-type'), db.settings.defaultType);
    seg($('f-method'), 'cash');
    $('formTitle').textContent = 'Add a service';
    $('saveBtn').textContent = 'Save';
    $('cancelEdit').hidden = true;
  }
  $('entryForm').addEventListener('submit', function (e) {
    e.preventDefault();
    var entry = {
      id: editing || Date.now().toString(36) + Math.random().toString(36).slice(2, 6),
      date: $('f-date').value, service: $('f-service').value.trim(),
      type: seg($('f-type')), pay: +$('f-pay').value || 0, tips: +$('f-tips').value || 0,
      method: seg($('f-method')), note: $('f-note').value.trim(),
    };
    if (editing) db.entries = db.entries.map(function (x) { return x.id === editing ? entry : x; });
    else db.entries.push(entry);
    save(); resetForm(); renderRecent(); renderBackup();
  });
  $('cancelEdit').addEventListener('click', resetForm);

  function sorted(list) { return list.slice().sort(function (a, b) { return a.date < b.date ? 1 : a.date > b.date ? -1 : 0; }); }
  function entryRow(x) {
    return '<div class="entry"><div><div class="what">' + esc(x.service) + '</div><div class="meta">' + fmtDate(x.date) + ' · ' +
      (x.type === 'contractor' ? 'Contractor' : 'Employee') + (x.note ? ' · ' + esc(x.note) : '') + '</div>' +
      '<button class="link" data-edit="' + x.id + '">Edit</button> &nbsp; <button class="link" data-del="' + x.id + '">Delete</button></div>' +
      '<div class="amt"><div>Pay ' + money(x.pay) + '</div><div class="meta">Tips ' + money(x.tips) + ' ' + x.method + '</div></div></div>';
  }
  function bindRows(container) {
    container.querySelectorAll('[data-edit]').forEach(function (b) { b.onclick = function () { startEdit(b.dataset.edit); }; });
    container.querySelectorAll('[data-del]').forEach(function (b) {
      b.onclick = function () {
        var x = db.entries.find(function (e) { return e.id === b.dataset.del; });
        if (x && confirm('Delete ' + x.service + ' on ' + fmtDate(x.date) + '?')) {
          db.entries = db.entries.filter(function (e) { return e.id !== x.id; }); save(); renderRecent(); renderTotals();
        }
      };
    });
  }
  function startEdit(id) {
    var x = db.entries.find(function (e) { return e.id === id; }); if (!x) return;
    show('log'); editing = id;
    $('f-date').value = x.date; $('f-service').value = x.service; seg($('f-type'), x.type);
    $('f-pay').value = x.pay || ''; $('f-tips').value = x.tips || ''; seg($('f-method'), x.method); $('f-note').value = x.note || '';
    $('formTitle').textContent = 'Edit service'; $('saveBtn').textContent = 'Save changes'; $('cancelEdit').hidden = false;
  }
  function renderRecent() {
    var list = sorted(db.entries).slice(0, 15);
    $('recent').innerHTML = list.length ? list.map(entryRow).join('') : '<p class="empty">Nothing logged yet. Add your first service above.</p>';
    bindRows($('recent'));
    var names = {}; db.entries.forEach(function (x) { names[x.service] = 1; });
    $('services').innerHTML = Object.keys(names).sort().map(function (n) { return '<option value="' + esc(n) + '">'; }).join('');
  }

  // ---- Totals ----
  function range() {
    var now = new Date(), from, to = now, kind = seg($('rangeSeg'));
    if (kind === 'week') { from = new Date(now); from.setDate(now.getDate() - ((now.getDay() + 6) % 7)); }
    else if (kind === 'month') from = new Date(now.getFullYear(), now.getMonth(), 1);
    else if (kind === 'year') from = new Date(now.getFullYear(), 0, 1);
    else return { from: $('r-from').value || '0000-01-01', to: $('r-to').value || '9999-12-31', open: !$('r-from').value || !$('r-to').value };
    if (kind !== 'custom') to = kind === 'week' ? new Date(from.getFullYear(), from.getMonth(), from.getDate() + 6)
      : kind === 'month' ? new Date(now.getFullYear(), now.getMonth() + 1, 0) : new Date(now.getFullYear(), 11, 31);
    return { from: iso(from), to: iso(to) };
  }
  function sum(list) {
    var t = { n: list.length, pay: 0, tips: 0, cash: 0, card: 0, mixed: 0 };
    list.forEach(function (x) { t.pay += x.pay; t.tips += x.tips; t[x.method === 'card' ? 'card' : x.method === 'mixed' ? 'mixed' : 'cash'] += x.tips; });
    return t;
  }
  function weekStart(s) { var d = parse(s); d.setDate(d.getDate() - ((d.getDay() + 6) % 7)); return iso(d); }
  function renderTotals() {
    $('customRange').hidden = seg($('rangeSeg')) !== 'custom';
    var r = range();
    var list = db.entries.filter(function (x) { return x.date >= r.from && x.date <= r.to; });
    var t = sum(list);
    $('rangeLabel').textContent = r.open
      ? 'Pick a start and end date (an empty one means no limit on that side).' : fmtDate(r.from) + ' to ' + fmtDate(r.to);
    $('stats').innerHTML = [['Total earned', t.pay + t.tips], ['Pay', t.pay], ['Tips', t.tips], ['Services', null, t.n],
      ['Cash tips', t.cash], ['Card tips', t.card]].concat(t.mixed ? [['Tips, cash and card', t.mixed]] : []).map(function (s) {
      return '<div class="stat"><b>' + (s[1] === null ? s[2] : money(s[1])) + '</b><span>' + s[0] + '</span></div>';
    }).join('');
    var by = $('groupBy').value, groups = {};
    list.forEach(function (x) {
      var k = by === 'week' ? weekStart(x.date) : by === 'month' ? x.date.slice(0, 7) : x.service;
      (groups[k] = groups[k] || []).push(x);
    });
    var keys = Object.keys(groups).sort(); if (by !== 'service') keys.reverse();
    var label = function (k) {
      if (by === 'week') return 'Week of ' + parse(k).toLocaleDateString(undefined, { month: 'short', day: 'numeric' });
      if (by === 'month') return parse(k + '-01').toLocaleDateString(undefined, { month: 'long', year: 'numeric' });
      return esc(k);
    };
    $('breakdown').innerHTML = keys.length ? '<table><tr><th></th><th>#</th><th>Pay</th><th>Tips</th><th>Total</th></tr>' +
      keys.map(function (k) { var g = sum(groups[k]); return '<tr><td>' + label(k) + '</td><td>' + g.n + '</td><td>' + money(g.pay) + '</td><td>' + money(g.tips) + '</td><td>' + money(g.pay + g.tips) + '</td></tr>'; }).join('') +
      '<tr class="total-row"><td>Total</td><td>' + t.n + '</td><td>' + money(t.pay) + '</td><td>' + money(t.tips) + '</td><td>' + money(t.pay + t.tips) + '</td></tr></table>'
      : '<p class="empty">No services in this range.</p>';
    $('rangeList').innerHTML = list.length ? sorted(list).map(entryRow).join('') : '<p class="empty">No services in this range.</p>';
    bindRows($('rangeList'));
  }
  ['r-from', 'r-to', 'groupBy'].forEach(function (id) { $(id).addEventListener('change', renderTotals); });

  // ---- Tax ----
  var taxFields = ['t-year', 't-filing', 't-feie', 't-days', 't-usemp', 't-tipsq', 't-exp', 't-withheld', 't-paid'];
  function renderTax() {
    var years = {}; var cy = new Date().getFullYear();
    years[cy] = 1; db.entries.forEach(function (x) { years[x.date.slice(0, 4)] = 1; });
    var ys = Object.keys(years).sort().reverse();
    var sel = $('t-year'), cur = sel.value || db.tax['t-year'] || String(cy);
    sel.innerHTML = ys.map(function (y) { return '<option>' + y + '</option>'; }).join('');
    taxFields.forEach(function (id) { if (db.tax[id] !== undefined && id !== 't-year') $(id).value = db.tax[id]; });
    sel.value = ys.indexOf(cur) >= 0 ? cur : String(cy);
    computeTax();
  }
  taxFields.forEach(function (id) {
    $(id).addEventListener('input', function () { db.tax[id] = $(id).value; save(); computeTax(); });
  });
  function computeTax() {
    var year = $('t-year').value;
    var inc = { employeeWages: 0, employeeTips: 0, contractorPay: 0, contractorTips: 0 };
    var n = 0;
    db.entries.forEach(function (x) {
      if (x.date.slice(0, 4) !== year) return; n++;
      if (x.type === 'contractor') { inc.contractorPay += x.pay; inc.contractorTips += x.tips; }
      else { inc.employeeWages += x.pay; inc.employeeTips += x.tips; }
    });
    $('daysWrap').hidden = $('t-feie').value === 'none';
    $('t-income').textContent = 'From ' + n + ' logged service' + (n === 1 ? '' : 's') + ' in ' + year + ': employee pay ' + money(inc.employeeWages) +
      ', employee tips ' + money(inc.employeeTips) + ', contractor pay ' + money(inc.contractorPay) + ', contractor tips ' + money(inc.contractorTips) + '.';
    var r = Tax.estimate(Object.assign(inc, {
      year: +year, filing: $('t-filing').value, feieTest: $('t-feie').value, feieDays: $('t-days').value,
      usEmployer: $('t-usemp').value === 'yes', tipsQualify: $('t-tipsq').value === 'yes',
      expenses: $('t-exp').value, withheld: $('t-withheld').value, paid: $('t-paid').value,
    }));
    var line = function (label, v, hint) { return '<tr><td>' + label + (hint ? '<div class="hint">' + hint + '</div>' : '') + '</td><td>' + v + '</td></tr>'; };
    var html = '';
    if (r.fallback) html += '<div class="banner bad">No IRS figures for ' + year + ' yet: using ' + r.year + ' figures. Treat this as rough.</div>';
    html += '<div class="card"><h2>Estimated US tax for ' + year + '</h2><div class="big">' + money(r.total) + '</div>' +
      '<p class="hint">' + (r.balance > 0 ? 'Still to pay after withholding and payments: <b>' + money(r.balance) + '</b>' : r.balance < 0 ? 'You may be due a refund of about ' + money(-r.balance) + '.' : 'Nothing left to pay on these figures.') + '</p>' +
      '<table>' +
      line('Pay and tips counted', money(r.earned), r.seNet ? 'Contractor income counted after expenses.' : '') +
      line('Foreign Earned Income Exclusion', '−' + money(r.excluded), r.exclusionCap ? 'Up to ' + money(r.exclusionCap) + ' this year.' : 'Not used.') +
      (r.halfSE ? line('Half of self-employment tax', '−' + money(r.halfSE)) : '') +
      line('Adjusted gross income', money(r.agi)) +
      line('Standard deduction', '−' + money(r.std)) +
      (r.tipsDed ? line('Tips deduction', '−' + money(r.tipsDed)) : '') +
      line('Taxable income', money(r.taxable)) +
      line('Federal income tax', money(r.incomeTax), r.excluded && r.taxable ? 'Taxed at the higher rates the excluded income would have reached.' : '') +
      line('Self-employment tax', money(r.seTax), r.seNet ? '15.3% on 92.35% of contractor profit. The exclusion does not cover it.' : '') +
      (r.ficaTips ? line('Social Security and Medicare on tips', money(r.ficaTips), 'Through your employer or Form 4137.') : '') +
      '<tr class="total-row"><td>Total</td><td>' + money(r.total) + '</td></tr></table>' +
      (r.ficaWages ? '<p class="hint">Your employer also withholds about ' + money(r.ficaWages) + ' Social Security and Medicare from your pay (not in the total).</p>' : '') +
      '</div>';
    html += '<div class="card"><h2>What to do</h2><ul class="notes">' +
      (r.mustFile ? '<li><b>You need to file a US return</b> for ' + year + ', even if you owe nothing' + (r.excluded ? ' (you claim the exclusion on Form 2555)' : '') + '.</li>' : '<li>On these figures you may not need to file. Check once the year is over.</li>') +
      '<li>Living abroad, you get an automatic extension to June 15, ' + (+year + 1) + ', but interest on unpaid tax runs from April 15.</li>' +
      (r.balance >= 1000 ? '<li>You may owe $1,000 or more: pay quarterly estimates (Form 1040-ES), about ' + money(r.balance / 4) + ' each, due ' +
        r.quarterly.map(function (d) { return parse(d).toLocaleDateString(undefined, { month: 'short', day: 'numeric', year: 'numeric' }); }).join(', ') + '.</li>' : '') +
      '<li>Keep logging cash tips daily: it is the record the IRS asks for.</li></ul></div>';
    html += '<div class="card"><h2>Assumptions</h2><ul class="notes">' + r.notes.map(function (s) { return '<li>' + esc(s) + '</li>'; }).join('') +
      '<li>Only the pay and tips logged here; no other income, credits, state tax or the housing exclusion.</li>' +
      '<li>The exclusion is for one worker only; a working spouse claims their own.</li>' +
      '<li>Figures: ' + esc(r.source) + '.</li></ul>' +
      '<p class="hint"><b>Ask a tax professional</b> if you are near the 330-day line, have a US employer, are unsure whether you are an employee or a contractor, or still have ties to a US state.</p></div>';
    $('taxOut').innerHTML = html;
  }

  // ---- Help, data and backup ----
  function renderHelp() {
    $('s-type').value = db.settings.defaultType;
    $('dataInfo').textContent = db.entries.length + ' services stored on this device only. ' +
      (db.lastBackup ? 'Last export ' + fmtDate(db.lastBackup) + '.' : 'Never exported.');
  }
  $('s-type').addEventListener('change', function () { db.settings.defaultType = $('s-type').value; save(); if (!editing) seg($('f-type'), db.settings.defaultType); });
  $('showGuide').addEventListener('click', function () { db.guideSeen = false; save(); alert('The guide will open next time.'); });

  var COLS = ['date', 'service', 'type', 'pay', 'tips', 'method', 'note'];
  function csvCell(v) { v = String(v == null ? '' : v); return /[",\n]/.test(v) ? '"' + v.replace(/"/g, '""') + '"' : v; }
  $('exportBtn').addEventListener('click', function () {
    var csv = COLS.join(',') + '\n' + sorted(db.entries).reverse().map(function (x) { return COLS.map(function (c) { return csvCell(x[c]); }).join(','); }).join('\n') + '\n';
    var name = 'tips-' + iso(new Date()) + '.csv';
    var done = function () { db.lastBackup = iso(new Date()); save(); renderHelp(); renderBackup(); };
    var file = typeof File === 'function' ? new File([csv], name, { type: 'text/csv' }) : null;
    // The share sheet (Save to Files, Mail…) is the reliable way out of an installed iPhone app.
    if (file && navigator.canShare && navigator.canShare({ files: [file] })) {
      navigator.share({ files: [file], title: 'Tip tracker backup' }).then(done).catch(function (e) { if (e.name !== 'AbortError') alert('Could not share: ' + e.message); });
      return;
    }
    var a = document.createElement('a');
    a.href = URL.createObjectURL(new Blob([csv], { type: 'text/csv' }));
    a.download = name;
    document.body.appendChild(a); a.click(); a.remove();
    done();
  });
  function parseCSV(text) {
    var rows = [], row = [], cell = '', q = false;
    for (var i = 0; i < text.length; i++) {
      var c = text[i];
      if (q) { if (c === '"' && text[i + 1] === '"') { cell += '"'; i++; } else if (c === '"') q = false; else cell += c; }
      else if (c === '"') q = true;
      else if (c === ',') { row.push(cell); cell = ''; }
      else if (c === '\n' || c === '\r') { if (c === '\r' && text[i + 1] === '\n') i++; row.push(cell); rows.push(row); row = []; cell = ''; }
      else cell += c;
    }
    if (cell || row.length) { row.push(cell); rows.push(row); }
    return rows.filter(function (r) { return r.join('').trim(); });
  }
  $('importBtn').addEventListener('click', function () { $('importFile').click(); });
  $('importFile').addEventListener('change', function () {
    var f = this.files[0]; if (!f) return;
    f.text().then(function (text) {
      var rows = parseCSV(text), head = rows.shift() || [];
      var idx = {}; head.forEach(function (h, i) { idx[h.trim().toLowerCase()] = i; });
      if (idx.date === undefined || idx.service === undefined) { alert('This file has no date and service columns. Use a file made by Export.'); return; }
      var seen = {}; db.entries.forEach(function (x) { seen[[x.date, x.service, x.pay, x.tips].join('|')] = 1; });
      var added = 0;
      rows.forEach(function (r) {
        var g = function (c) { return idx[c] === undefined ? '' : (r[idx[c]] || '').trim(); };
        var x = { id: Date.now().toString(36) + Math.random().toString(36).slice(2, 6), date: g('date'), service: g('service'),
          type: g('type') === 'contractor' ? 'contractor' : 'employee', pay: +g('pay') || 0, tips: +g('tips') || 0,
          method: ['cash', 'card', 'mixed'].indexOf(g('method')) >= 0 ? g('method') : 'cash', note: g('note') };
        if (!/^\d{4}-\d{2}-\d{2}$/.test(x.date) || !x.service) return;
        var k = [x.date, x.service, x.pay, x.tips].join('|'); if (seen[k]) return;
        seen[k] = 1; db.entries.push(x); added++;
      });
      save(); renderRecent(); renderHelp();
      alert('Added ' + added + ' service' + (added === 1 ? '' : 's') + '. Rows already here were skipped.');
    });
    this.value = '';
  });
  $('clearBtn').addEventListener('click', function () {
    if (db.entries.length && confirm('Delete all ' + db.entries.length + ' services from this device? Export first if you want a copy.') && confirm('Really delete everything?')) {
      db.entries = []; save(); renderRecent(); renderHelp();
    }
  });
  function renderBackup() {
    var b = $('backupBanner');
    var days = db.lastBackup ? (Date.now() - parse(db.lastBackup)) / 864e5 : Infinity;
    var due = db.entries.length >= 5 && days > 30;
    b.hidden = !due;
    if (due) { b.innerHTML = 'Your records live only on this phone. <button class="link" id="goBackup">Export a backup</button>'; $('goBackup').onclick = function () { show('help'); }; }
  }

  // ---- Start ----
  var installed = (window.matchMedia && matchMedia('(display-mode: standalone)').matches) || navigator.standalone;
  $('installBanner').hidden = installed || !/iPhone|iPad|Android/i.test(navigator.userAgent);
  resetForm(); renderRecent(); renderBackup();
  seg($('rangeSeg'), 'month');
  if (!db.guideSeen) { db.guideSeen = true; save(); show('help'); }
  if ('serviceWorker' in navigator && location.protocol === 'https:') navigator.serviceWorker.register('sw.js');
})();
