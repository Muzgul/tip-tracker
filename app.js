// Tip tracker, in Ekko's Cave design: one screen at a time, read at the top, act at the bottom.
// Records stay on this device (localStorage key and entry shape unchanged since the first version).
(function () {
  'use strict';
  var KEY = 'tiptracker.v1';
  var app = document.getElementById('app');

  // ---------- helpers ----------
  var esc = function (s) { return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]; }); };
  var money = function (n, cents) { n = Number(n) || 0; var c = cents !== undefined ? cents : n % 1 !== 0; return '$' + n.toLocaleString('en-US', { minimumFractionDigits: c ? 2 : 0, maximumFractionDigits: 2 }); };
  var iso = function (d) { return d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0') + '-' + String(d.getDate()).padStart(2, '0'); };
  var parse = function (s) { var p = s.split('-'); return new Date(+p[0], p[1] - 1, +p[2]); };
  var today = function () { return iso(new Date()); };
  var addDays = function (s, n) { var d = parse(s); d.setDate(d.getDate() + n); return iso(d); };
  var dayName = function (s) {
    if (s === today()) return 'Today';
    if (s === addDays(today(), -1)) return 'Yesterday';
    return parse(s).toLocaleDateString(undefined, { weekday: 'short', day: 'numeric', month: 'short' });
  };
  var longDate = function (s) { return parse(s).toLocaleDateString(undefined, { weekday: 'short', day: 'numeric', month: 'short', year: 'numeric' }); };
  var weekStart = function (s) { var d = parse(s); d.setDate(d.getDate() - ((d.getDay() + 6) % 7)); return iso(d); };
  var newId = function () { return Date.now().toString(36) + Math.random().toString(36).slice(2, 6); };
  var I = {
    back: '<path d="M15 18l-6-6 6-6"/>', plus: '<path d="M12 5v14M5 12h14"/>', check: '<path d="M5 12l5 5 9-10"/>',
    share: '<path d="M12 3v12M7 8l5-5 5 5"/><path d="M5 13v6h14v-6"/>',
  };
  var icon = function (n, cls) { return '<svg class="ic ' + (cls || '') + '" viewBox="0 0 24 24" aria-hidden="true">' + I[n] + '</svg>'; };

  // ---------- data ----------
  var db = (function () {
    try { var d = JSON.parse(localStorage.getItem(KEY)); if (d && d.entries) return d; } catch (e) { /* new */ }
    return { entries: [], settings: { defaultType: 'employee' }, tax: {}, lastBackup: null, guideSeen: false };
  })();
  db.settings = db.settings || { defaultType: 'employee' };
  db.tax = db.tax || {};
  function save() { localStorage.setItem(KEY, JSON.stringify(db)); }
  if (navigator.storage && navigator.storage.persist) navigator.storage.persist();

  var byDate = function (a, b) { return a.date < b.date ? -1 : a.date > b.date ? 1 : (a.id < b.id ? -1 : 1); }; // oldest first
  var sum = function (list) {
    var t = { n: list.length, pay: 0, tips: 0, cash: 0, card: 0, mixed: 0 };
    list.forEach(function (x) { t.pay += x.pay; t.tips += x.tips; t[x.method === 'card' ? 'card' : x.method === 'mixed' ? 'mixed' : 'cash'] += x.tips; });
    return t;
  };
  var inRange = function (from, to) { return db.entries.filter(function (x) { return x.date >= from && x.date <= to; }); };
  // Services, most used first; and what was last logged (for one service, or at all).
  // Wake to Wake's kinds of day (waketowake.tc): Ride, Explore, Fly, Take it slow.
  var STARTERS = ['Wake charter', 'Explore · half day', 'Explore · full day', 'eFoil lesson', 'eFoil / eSurf rental', 'Clear kayak tour'];
  function services() {
    var n = {}; db.entries.forEach(function (x) { n[x.service] = (n[x.service] || 0) + 1; });
    var used = Object.keys(n).sort(function (a, b) { return n[b] - n[a] || a.localeCompare(b); });
    return used.concat(STARTERS.filter(function (s) { return !n[s]; }));
  }
  function lastOf(service) { var l = db.entries.filter(function (x) { return !service || x.service === service; }).sort(byDate); return l[l.length - 1]; }

  // ---------- navigation ----------
  var stack = [];
  var state = {};
  function go(id, params) { toast = ''; stack.push({ id: id, params: params || {} }); render(); }
  function home() { stack = [{ id: 'home', params: {} }]; render(); }
  function back() {
    var top = stack[stack.length - 1];
    if (top.id === 'taxq' && top.prev) { stack[stack.length - 1] = top.prev; render(); return; } // back through the questions
    if (stack.length > 1) stack.pop();
    render();
  }
  var toast = '';
  function flash(msg) { toast = msg; setTimeout(function () { if (toast === msg) { toast = ''; var t = app.querySelector('.toast'); if (t) t.remove(); } }, 2200); }

  // ---------- Cave pieces ----------
  function screen(o) {
    return '<div class="cv-screen">' +
      '<div class="cv-head"><div class="cv-head-title">' + esc(o.title) + '</div>' + (o.right || '') +
      (o.noHelp ? '' : '<button class="cv-help" data-act="help" aria-label="Help and guide">?</button>') + '</div>' +
      '<div class="cv-wall" id="wall">' + o.wall + '</div>' +
      '<div class="cv-floor"' + (o.tall ? ' data-tall' : '') + '>' + (toast ? '<div class="toast" role="status">' + esc(toast) + '</div>' : '') + (o.floor || '') + '</div></div>';
  }
  function bottom(o) {
    return '<div class="cv-bottom">' + (o.back === false ? '' : '<button class="cv-sq" data-act="back" aria-label="Back">' + icon('back') + '</button>') +
      (o.primary ? primary(o.primary) : '') + '</div>';
  }
  function primary(p) {
    return '<button class="cv-primary" data-act="' + p.act + '"' + (p.missing ? ' aria-disabled="true" data-missing="' + esc(p.missing) + '"' : '') + '>' +
      (p.icon ? icon(p.icon, 's') : '') + esc(p.label) + '</button>';
  }
  function foot(left, right) { return '<div class="cv-foot">' + (left || '<span></span>') + (right || '<span></span>') + '</div>'; }
  function word(a, label, cls) { return '<button data-act="' + a + '"' + (cls ? ' class="' + cls + '"' : '') + '>' + label + '</button>'; }
  function sw(name, options, value, label) {
    return '<div class="cv-switch" role="group" aria-label="' + esc(label) + '"' + (options.length > 3 ? ' data-many' : '') + '>' +
      options.map(function (o) {
        return '<button data-act="' + name + '" data-v="' + esc(o.v) + '" aria-pressed="' + (o.v === value) + '"' + (o.attrs || '') + '>' + esc(o.label) + '</button>';
      }).join('') + '</div>';
  }
  function option(a, v, label, note, selected) {
    return '<button class="cv-option" data-act="' + a + '" data-v="' + esc(v) + '" aria-pressed="' + !!selected + '">' + esc(label) +
      (note ? '<span class="cv-m">' + esc(note) + '</span>' : '') + '</button>';
  }
  function entryRow(x) {
    return '<button class="entry" data-act="edit" data-v="' + x.id + '"><span><b>' + esc(x.service) + '</b><span class="cv-m">' +
      (x.type === 'contractor' ? 'contractor' : 'employee') + (x.note ? ' · ' + esc(x.note) : '') + '</span></span>' +
      '<span class="amt">' + money(x.tips) + ' tips<span class="cv-m">' + money(x.pay) + ' pay · ' + (x.method === 'mixed' ? 'cash+card' : x.method) + '</span></span></button>';
  }
  // An amount is a native field with the phone's decimal keyboard.
  function amountCard(field, label, value, note) {
    return '<label class="amount"><span class="cv-label">' + esc(label) + (note ? ' <span class="cv-am">' + esc(note) + '</span>' : '') + '</span>' +
      '<span class="v">$<input class="amt-in" id="amt-' + field + '" data-f="' + field + '" type="text" inputmode="decimal" enterkeyhint="done" autocomplete="off" placeholder="0" value="' + esc(value) + '" aria-label="' + esc(label) + ' in dollars"></span></label>';
  }
  function cleanAmount(v) {
    v = v.replace(/,/g, '.').replace(/[^0-9.]/g, '');
    var i = v.indexOf('.'); if (i >= 0) v = v.slice(0, i + 1) + v.slice(i + 1).replace(/\./g, '').slice(0, 2);
    return v.slice(0, 9);
  }

  // ---------- screens ----------
  var S = {};

  S.home = function () {
    var t = today(), dayT = sum(inRange(t, t));
    var wk = sum(inRange(weekStart(t), t)), mo = sum(inRange(t.slice(0, 8) + '01', t));
    var list = db.entries.slice().sort(byDate).slice(-3); // newest lowest, next to the thumb; Totals has the rest
    var installed = (window.matchMedia && matchMedia('(display-mode: standalone)').matches) || navigator.standalone;
    var mobile = /iPhone|iPad|Android/i.test(navigator.userAgent);
    var days = db.lastBackup ? (Date.now() - parse(db.lastBackup)) / 864e5 : Infinity;
    var wall = '';
    if (!installed && mobile) wall += '<div class="cv-card" data-tone="needs"><span class="cv-label cv-am">Do this first</span>Add to Home Screen before you log anything: Share → Add to Home Screen, then open Tips from its icon. Records in a browser tab can be wiped.</div>';
    if (db.entries.length >= 5 && days > 30) wall += '<button class="cv-card" data-tone="needs" data-act="data" style="text-align:left"><span class="cv-label cv-am">Back up</span>Your records live only on this phone. Tap to share a CSV copy.</button>';
    wall += '<span class="cv-label">Tips today</span><div class="money-count" data-tone="' + (dayT.tips ? 'needs' : 'none') + '">' + money(dayT.tips) + '</div>' +
      '<span class="cv-m">' + (dayT.n ? dayT.n + ' service' + (dayT.n > 1 ? 's' : '') + ' · ' + money(dayT.pay) + ' pay · ' + money(dayT.pay + dayT.tips) + ' in all' : 'Nothing logged today yet.') + '</span>' +
      '<div class="stats"><button class="cv-card" data-act="totals" data-v="week" style="text-align:left"><span class="cv-label">This week</span><b>' + money(wk.pay + wk.tips) + '</b><span class="cv-m">' + money(wk.tips) + ' tips</span></button>' +
      '<button class="cv-card" data-act="totals" data-v="month" style="text-align:left"><span class="cv-label">This month</span><b>' + money(mo.pay + mo.tips) + '</b><span class="cv-m">' + money(mo.tips) + ' tips</span></button></div>' +
      '<div class="cv-sp"></div>';
    if (list.length) {
      var lastDay = '';
      wall += '<div class="entries">' + list.map(function (x) {
        var lbl = x.date !== lastDay ? '<span class="cv-label day-label">' + dayName(x.date) + '</span>' : '';
        lastDay = x.date; return lbl + entryRow(x);
      }).join('') + '</div>';
    } else wall += '<p class="cv-m">Log your first service with the button below. Tap ? for the guide.</p>';
    return screen({
      title: 'Tips', wall: wall,
      floor: bottom({ back: false, primary: { act: 'log', label: 'Log a service', icon: 'plus' } }) + foot(word('totals', 'totals ›'), word('tax', 'tax estimate ›')),
    });
  };

  // Capture: the last service, its pay and pay type, and last cash/card are filled in; you type the tips and save.
  function newDraft() {
    var last = lastOf();
    var d = { id: null, date: today(), service: last ? last.service : '', type: db.settings.defaultType, pay: '', tips: '', method: last ? last.method : 'cash', note: '', paySuggested: false, adding: false };
    applySuggestion(d);
    return d;
  }
  function applySuggestion(d) {
    var l = d.service ? lastOf(d.service) : null;
    if (l) { d.type = l.type; d.pay = l.pay ? String(l.pay) : ''; d.paySuggested = !!l.pay; }
    else { d.type = db.settings.defaultType; d.pay = ''; d.paySuggested = false; }
  }
  S.log = function () {
    var d = state.draft;
    var names = services();
    // The chosen service first (after + new), so it is never scrolled out of view.
    var chips = names.filter(function (n) { return n !== d.service; }).map(function (n) { return { v: n, label: n }; });
    if (d.service && !d.adding) chips.unshift({ v: d.service, label: d.service });
    chips.unshift({ v: '__new', label: '+ new', attrs: ' data-new' });
    var sv = saveState(d);
    var wall = '<span class="cv-label">' + (d.id ? 'Editing' : 'Logging') + ' · ' + esc(longDate(d.date)) + '</span>' +
      (d.adding ? '' : '<div class="cv-heading">' + (d.service ? esc(d.service) : '<span class="cv-m">Which service?</span>') + '</div>');
    var showNote = d.id || d.noteOpen || d.note;
    var floor = (showNote ? '<input class="field" id="note" placeholder="Note: guests, boat, hours…" value="' + esc(d.note) + '" maxlength="120">' : '') + (d.adding ? '<input class="field" id="newService" placeholder="Name the service, e.g. Sandbar cruise" value="' + esc(d.service) + '" maxlength="60" autocomplete="off" enterkeyhint="done">' : '') +
      sw('service', chips, d.adding ? '__new' : d.service, 'Service') +
      '<div class="amounts">' + amountCard('tips', 'Tips', d.tips) + amountCard('pay', 'Pay', d.pay, !d.id && d.paySuggested ? '· last' : '') + '</div>' +
      sw('method', [{ v: 'cash', label: 'Cash tips' }, { v: 'card', label: 'Card' }, { v: 'mixed', label: 'Both' }], d.method, 'Tips paid in') +
      bottom({ primary: { act: 'save', label: sv.label, icon: 'check', missing: sv.missing } }) +
      foot(word('toggleType', 'paid as ' + d.type + ' ⇄'), d.id ? word('askDelete', 'delete', 'danger') : showNote ? '' : word('openNote', '+ note'));
    return screen({ tall: true, title: d.id ? 'Edit service' : 'Log a service', right: '<button class="cv-chip" data-tone="off" data-act="date" aria-label="Change date, now ' + esc(dayName(d.date)) + '">' + esc(dayName(d.date)) + '</button>', wall: wall, floor: floor });
  };

  function saveState(d) {
    var total = (+d.pay || 0) + (+d.tips || 0);
    return { label: (d.id ? 'Save changes' : 'Save') + (total ? ' · ' + money(total) : ''), missing: !d.service.trim() ? 'pick or name a service' : !total ? 'enter tips or pay' : '' };
  }
  // Typing in an amount changes only the Save button, so the field and its keyboard stay put.
  function updateSave() {
    var b = app.querySelector('.cv-primary[data-act=save]'); if (!b) return;
    var sv = saveState(state.draft);
    b.innerHTML = icon('check', 's') + esc(sv.label);
    if (sv.missing) { b.setAttribute('aria-disabled', 'true'); b.dataset.missing = sv.missing; } else { b.removeAttribute('aria-disabled'); delete b.dataset.missing; }
  }

  S.date = function () {
    var d = state.draft, pick = state.datePick || d.date, t = today();
    var opts = [[addDays(t, -2), longDate(addDays(t, -2))], [addDays(t, -1), 'Yesterday'], [t, 'Today']];
    var listed = opts.some(function (o) { return o[0] === pick; });
    return screen({
      title: 'Date',
      wall: '<span class="cv-label">When was it?</span><div class="cv-heading">' + longDate(pick) + '</div><div class="cv-sp"></div>',
      floor: '<div class="cv-choices"><label class="cv-option" aria-pressed="' + !listed + '">Another day<input class="field" type="date" id="otherDate" max="' + t + '" value="' + (listed ? '' : pick) + '"></label>' +
        opts.map(function (o) { return option('pickDate', o[0], o[1], '', o[0] === pick); }).join('') + '</div>' +
        bottom({ primary: { act: 'useDate', label: 'Use ' + dayName(pick) } }),
    });
  };

  S.del = function () {
    var x = db.entries.find(function (e) { return e.id === state.draft.id; });
    return screen({
      title: 'Delete',
      wall: '<span class="cv-label">Delete this service?</span><div class="cv-heading">' + esc(x.service) + '</div><span class="cv-m">' + longDate(x.date) + ' · ' + money(x.tips) + ' tips · ' + money(x.pay) + ' pay</span><div class="cv-sp"></div>',
      floor: '<p class="cv-m">It is removed from this phone. Back keeps it.</p>' + bottom({ primary: { act: 'doDelete', label: 'Delete it' } }),
    });
  };

  // Totals
  function rangeOf(kind) {
    var t = today();
    if (kind === 'week') return { from: weekStart(t), to: addDays(weekStart(t), 6), name: 'This week', by: 'day' };
    if (kind === 'month') { var d = new Date(); return { from: t.slice(0, 8) + '01', to: iso(new Date(d.getFullYear(), d.getMonth() + 1, 0)), name: 'This month', by: 'week' }; }
    if (kind === 'year') return { from: t.slice(0, 4) + '-01-01', to: t.slice(0, 4) + '-12-31', name: 'This year', by: 'month' };
    return { from: '0000-01-01', to: '9999-12-31', name: 'Everything', by: 'month' };
  }
  S.totals = function () {
    var kind = state.range || 'month', r = rangeOf(kind);
    var list = inRange(r.from, r.to), t = sum(list), bySvc = state.by === 'service';
    var groups = {};
    list.forEach(function (x) {
      var k = bySvc ? x.service : r.by === 'day' ? x.date : r.by === 'week' ? weekStart(x.date) : x.date.slice(0, 7);
      (groups[k] = groups[k] || []).push(x);
    });
    var keys = Object.keys(groups).sort(); // dates: newest lowest
    if (bySvc) keys.sort(function (a, b) { var A = sum(groups[a]), B = sum(groups[b]); return (A.pay + A.tips) - (B.pay + B.tips); }); // biggest lowest
    var label = function (k) {
      if (bySvc) return esc(k);
      if (r.by === 'day') return dayName(k);
      if (r.by === 'week') return 'Week of ' + parse(k).toLocaleDateString(undefined, { day: 'numeric', month: 'short' });
      return parse(k + '-01').toLocaleDateString(undefined, { month: 'long', year: 'numeric' });
    };
    var span = kind === 'all' ? '' : ' · ' + parse(r.from).toLocaleDateString(undefined, { day: 'numeric', month: 'short' }) + ' to ' + parse(r.to).toLocaleDateString(undefined, { day: 'numeric', month: 'short' });
    var wall = '<span class="cv-label">' + r.name + span + '</span>' +
      '<div class="money-count" data-tone="' + (t.pay + t.tips ? 'needs' : 'none') + '">' + money(t.pay + t.tips) + '</div>' +
      '<span class="cv-m">earned from ' + t.n + ' service' + (t.n === 1 ? '' : 's') + '</span>' +
      '<div class="stats"><div class="cv-card"><span class="cv-label">Tips</span><b>' + money(t.tips) + '</b><span class="cv-m">' + money(t.cash) + ' cash · ' + money(t.card) + ' card' + (t.mixed ? ' · ' + money(t.mixed) + ' both' : '') + '</span></div>' +
      '<div class="cv-card"><span class="cv-label">Pay</span><b>' + money(t.pay) + '</b><span class="cv-m">' + (t.n ? money((t.pay + t.tips) / t.n) + ' a service' : '—') + '</span></div></div>' +
      '<div class="cv-sp"></div>' +
      (keys.length ? '<div class="cv-card"><span class="cv-label">By ' + (bySvc ? 'service' : r.by) + '</span><div class="rows">' + keys.map(function (k) {
        var g = sum(groups[k]); return '<div class="r"><span>' + label(k) + '<span class="cv-m">' + g.n + ' · ' + money(g.tips) + ' tips · ' + money(g.pay) + ' pay</span></span><span>' + money(g.pay + g.tips) + '</span></div>';
      }).join('') + '</div></div>' : '<p class="cv-m">Nothing logged in this range.</p>');
    return screen({
      title: 'Totals', wall: wall,
      floor: sw('range', [{ v: 'week', label: 'Week' }, { v: 'month', label: 'Month' }, { v: 'year', label: 'Year' }, { v: 'all', label: 'All' }], kind, 'Range') +
        bottom({ primary: { act: 'export', label: 'Share CSV', icon: 'share' } }) +
        foot(word('groupBy', bySvc ? 'by date' : 'by service'), word('data', 'your data ›')),
    });
  };

  // Tax: answers live in db.tax under the first version's keys, so earlier answers carry over.
  var TQ = [
    { key: 't-filing', q: 'How will you file?', help: 'Head of household and married filing separately are not covered.', opts: [['single', 'Single'], ['mfj', 'Married, filing jointly']] },
    { key: 't-feie', q: 'Do you pass a test for the Foreign Earned Income Exclusion?', help: 'It can remove up to about $133,000 of pay and tips from income tax. Your tax home must be abroad too.',
      opts: [['bfr', 'Bona fide resident', 'Resident of Turks and Caicos for the whole tax year'], ['ppt', 'Physical presence', '330 full days abroad in any 12 months'], ['none', "No, or I'm not sure", 'Everything is taxed. The safe answer.']] },
    { key: 't-usemp', q: 'Is your employer an American company?', help: 'An American employer means Social Security and Medicare on employee pay and tips.', opts: [['yes', 'Yes, an American employer'], ['no', 'No, a Turks and Caicos or other foreign employer']] },
    { key: 't-tipsq', q: 'Is yours a job where tips are customary?', help: 'Charter captains and mates, eFoil and kayak guides, servers and the like can deduct up to $25,000 of tips (2025–2028). It needs a valid Social Security number.', opts: [['yes', 'Yes, and I have a valid SSN'], ['no', 'No, or not sure']] },
    { key: 'money', q: 'Any of these this year?', help: 'Expenses: contractor costs such as fuel or gear. Withheld: US income tax taken from pay. Paid: estimated tax already sent to the IRS. Leave $0 if none.' },
  ];
  var taxDone = function () { return TQ.slice(0, 4).every(function (q) { return db.tax[q.key]; }); };
  function taxInput(year) {
    var inc = { employeeWages: 0, employeeTips: 0, contractorPay: 0, contractorTips: 0 }, n = 0;
    db.entries.forEach(function (x) {
      if (x.date.slice(0, 4) !== String(year)) return; n++;
      if (x.type === 'contractor') { inc.contractorPay += x.pay; inc.contractorTips += x.tips; } else { inc.employeeWages += x.pay; inc.employeeTips += x.tips; }
    });
    var a = db.tax;
    return { n: n, input: Object.assign(inc, { year: +year, filing: a['t-filing'], feieTest: a['t-feie'] || 'none', feieDays: a['t-days'], usEmployer: a['t-usemp'] === 'yes', tipsQualify: a['t-tipsq'] === 'yes', expenses: a['t-exp'], withheld: a['t-withheld'], paid: a['t-paid'] }) };
  }
  S.tax = function () {
    if (!taxDone()) {
      return screen({ title: 'US tax estimate',
        wall: '<span class="cv-label">Estimate, not tax advice</span><div class="cv-heading">Five questions, once.</div><p class="cv-m">They shape how US tax applies to what you log here. You can change them any time. Every assumption is shown with the result; check it with a tax professional before you file or pay.</p><div class="cv-sp"></div>',
        floor: bottom({ primary: { act: 'taxq', label: 'Answer 5 questions' } }) });
    }
    var years = {}; years[new Date().getFullYear()] = 1; db.entries.forEach(function (x) { years[x.date.slice(0, 4)] = 1; });
    var ys = Object.keys(years).sort();
    var year = state.taxYear || String(new Date().getFullYear());
    var ti = taxInput(year), r = Tax.estimate(ti.input);
    var row = function (l, v, h) { return '<div class="r"><span>' + l + (h ? '<span class="cv-m">' + h + '</span>' : '') + '</span><span>' + v + '</span></div>'; };
    var wall = (r.fallback ? '<div class="cv-card" data-tone="needs"><span class="cv-label cv-am">Rough</span>No IRS figures for ' + year + ' yet: using ' + r.year + ' figures.</div>' : '') +
      '<div class="cv-card" data-dashed><span class="cv-label">Estimate, not tax advice</span>How US federal tax works on what you logged, with every assumption below. Check it with a tax professional before you file or pay.</div>' +
      '<span class="cv-label">US tax for ' + year + ' · ' + ti.n + ' services</span>' +
      '<div class="money-count" data-tone="' + (r.total ? 'needs' : 'none') + '">' + money(r.total, true) + '</div>' +
      '<span class="cv-m">' + (r.balance > 0 ? 'Still to pay after withholding and payments: <b>' + money(r.balance, true) + '</b>' : r.balance < 0 ? 'You may be due about ' + money(-r.balance, true) + ' back.' : 'Nothing left to pay on these figures.') + '</span>' +
      '<div class="cv-card"><div class="rows">' +
      row('Pay and tips counted', money(r.earned, true), r.seNet ? 'Contractor income after expenses.' : '') +
      row('Foreign Earned Income Exclusion', '−' + money(r.excluded, true), r.exclusionCap ? 'Up to ' + money(r.exclusionCap) + ' this year.' : 'Not used.') +
      (r.halfSE ? row('Half of self-employment tax', '−' + money(r.halfSE, true)) : '') +
      row('Standard deduction', '−' + money(r.std, true)) +
      (r.tipsDed ? row('Tips deduction', '−' + money(r.tipsDed, true)) : '') +
      row('Taxable income', money(r.taxable, true)) +
      row('Federal income tax', money(r.incomeTax, true), r.excluded && r.taxable ? 'At the higher rates the excluded income would have reached.' : '') +
      row('Self-employment tax', money(r.seTax, true), r.seNet ? (r.seTax ? '15.3% on 92.35% of contractor profit. The exclusion does not cover it.' : 'None while contractor profit stays under about $433.') : '') +
      (r.ficaTips ? row('Social Security and Medicare on tips', money(r.ficaTips, true), 'Through your employer or Form 4137.') : '') +
      '<div class="r total"><span>Total</span><span>' + money(r.total, true) + '</span></div></div>' +
      (r.ficaWages ? '<span class="cv-m">Your employer also withholds about ' + money(r.ficaWages) + ' Social Security and Medicare from pay (not in the total).</span>' : '') + '</div>' +
      '<div class="cv-card"><span class="cv-label">What to do</span><ul class="notes">' +
      (r.mustFile ? '<li><b>File a US return for ' + year + '</b>, even if you owe nothing' + (r.excluded ? ' (you claim the exclusion on Form 2555)' : '') + '.</li>' : '<li>On these figures you may not need to file. Check once the year is over.</li>') +
      '<li>Living abroad: automatic extension to June 15, ' + (+year + 1) + ', but interest runs from April 15.</li>' +
      (r.balance >= 1000 ? '<li>Pay quarterly estimates (Form 1040-ES), about ' + money(r.balance / 4) + ' each, due ' + r.quarterly.map(function (q) { return parse(q).toLocaleDateString(undefined, { day: 'numeric', month: 'short', year: 'numeric' }); }).join(', ') + '.</li>' : '') +
      '<li>Keep logging cash tips daily: it is the record the IRS asks for.</li></ul></div>' +
      '<div class="cv-card"><span class="cv-label">Assumptions</span><ul class="notes">' + r.notes.map(function (s) { return '<li>' + esc(s) + '</li>'; }).join('') +
      '<li>Only what is logged here; no other income, credits, state tax or housing exclusion.</li><li>The exclusion is for one worker; a working spouse claims their own.</li>' +
      '<li>Figures: ' + esc(r.source) + '.</li></ul><span class="cv-m"><b>Ask a tax professional</b> if you are near the 330-day line, have an American employer, are unsure whether you are an employee or a contractor, or still have ties to a US state.</span></div>';
    return screen({ title: 'US tax estimate', wall: wall,
      floor: (ys.length > 1 ? sw('taxYear', ys.map(function (y) { return { v: y, label: y }; }), year, 'Tax year') : '') +
        bottom({ primary: { act: 'taxq', label: 'Change answers' } }) });
  };

  S.taxq = function (p) {
    var i = p.step || 0, q = TQ[i], a = state.answers;
    var last = i === TQ.length - 1;
    var wall = '<span class="cv-label">Question ' + (i + 1) + ' of ' + TQ.length + '</span><div class="cv-heading">' + esc(q.q) + '</div><p class="cv-m">' + esc(q.help) + '</p><div class="cv-sp"></div>';
    var floor, missing = '';
    if (q.key !== 'money') {
      floor = '<div class="cv-choices">' + q.opts.map(function (o) { return option('answer', o[0], o[1], o[2], a[q.key] === o[0]); }).join('') + '</div>';
      if (q.key === 't-feie' && a[q.key] && a[q.key] !== 'none') {
        floor += '<input class="field" id="feieDays" inputmode="numeric" pattern="[0-9]*" placeholder="Days this year in your qualifying period (empty = all)" value="' + esc(a['t-days'] || '') + '">';
      }
      if (!a[q.key]) missing = 'pick an answer';
    } else {
      floor = '<div class="amounts" style="grid-template-columns:1fr 1fr 1fr">' + amountCard('t-exp', 'Expenses', a['t-exp'] || '') +
        amountCard('t-withheld', 'Withheld', a['t-withheld'] || '') + amountCard('t-paid', 'Paid', a['t-paid'] || '') + '</div>';
    }
    return screen({ title: 'Tax questions', wall: wall, floor: floor + bottom({ primary: { act: 'nextQ', label: last ? 'See the estimate' : 'Next', missing: missing } }) });
  };

  S.help = function () {
    return screen({ title: 'Help and guide', noHelp: true, wall: document.getElementById('helpText').innerHTML,
      floor: bottom({ primary: { act: 'back', label: db.entries.length ? 'Back to logging' : 'Start logging' } }) + foot(word('data', 'your data ›'), '') });
  };

  S.data = function () {
    var info = db.entries.length + ' services on this phone only. ' + (db.lastBackup ? 'Last shared ' + longDate(db.lastBackup) + '.' : 'Never backed up.');
    return screen({ title: 'Your data',
      wall: '<span class="cv-label">Stored on this device</span><div class="cv-heading">' + db.entries.length + ' services</div><p class="cv-m">' + esc(info) + ' Share CSV makes a spreadsheet you can save to Files, email to yourself, or give a tax preparer. Import adds rows from such a file and skips ones already here.</p><div class="cv-sp"></div>',
      floor: '<span class="cv-label">New services are paid as</span>' + sw('defType', [{ v: 'employee', label: 'Employee' }, { v: 'contractor', label: 'Contractor' }], db.settings.defaultType, 'Default paid as') + '<div class="cv-choices">' + (db.entries.length ? '<button class="cv-option" data-tone="danger" data-act="askClear">Delete everything<span class="cv-m">Share a CSV first if you want a copy</span></button>' : '') +
        '<button class="cv-option" data-act="import">Import a CSV<span class="cv-m">From a file made by Share CSV</span></button></div>' +
        '<input type="file" id="importFile" accept=".csv,text/csv" hidden>' + bottom({ primary: { act: 'export', label: 'Share CSV', icon: 'share' } }) });
  };

  S.clear = function () {
    return screen({ title: 'Delete everything',
      wall: '<span class="cv-label cv-am">This cannot be undone</span><div class="cv-heading">Delete all ' + db.entries.length + ' services from this phone?</div><div class="cv-sp"></div>',
      floor: '<div class="cv-choices">' + option('clearOk', 'yes', "Yes, I have a copy or don't need one", '', state.clearOk) + '</div>' +
        bottom({ primary: { act: 'doClear', label: 'Delete everything', missing: state.clearOk ? '' : 'pick yes above first' } }) });
  };

  // ---------- render and actions ----------
  function render() {
    var top = stack[stack.length - 1];
    var ae = document.activeElement, keepFocus = ae && app.contains(ae) && ae.tagName === 'INPUT' && ae.id && top.id === state.lastId ? ae.id : null;
    var old = document.getElementById('wall');
    var keep = top.id === state.lastId && old ? old.scrollTop : null;
    app.innerHTML = S[top.id](top.params);
    var wall = document.getElementById('wall');
    if (wall) wall.scrollTop = keep != null ? keep : 0;
    state.lastId = top.id;
    var ns = document.getElementById('newService');
    if (ns) ns.oninput = function () { state.draft.service = ns.value; var h = app.querySelector('.cv-heading'); if (h) h.textContent = ns.value; updateSave(); };
    app.querySelectorAll('input.amt-in').forEach(function (el) {
      el.oninput = function () {
        var v = cleanAmount(el.value); if (v !== el.value) el.value = v;
        if (top.id === 'taxq') state.answers[el.dataset.f] = v;
        else { state.draft[el.dataset.f] = v; if (el.dataset.f === 'pay') state.draft.paySuggested = false; updateSave(); }
      };
      el.onfocus = function () { if (el.dataset.f === 'pay' && state.draft && state.draft.paySuggested) setTimeout(function () { el.setSelectionRange(0, el.value.length); }, 0); };
      el.onkeydown = function (e) { if (e.key === 'Enter') el.blur(); };
    });
    var want = state.focus || keepFocus; state.focus = null;
    if (want && document.getElementById(want)) { var f = document.getElementById(want); f.focus({ preventScroll: true }); }
    var note = document.getElementById('note'); if (note) note.oninput = function () { state.draft.note = note.value; };
    var od = document.getElementById('otherDate'); if (od) od.onchange = function () { if (od.value) { state.datePick = od.value; render(); } };
    var fd = document.getElementById('feieDays'); if (fd) fd.oninput = function () { state.answers['t-days'] = fd.value.replace(/\D/g, ''); };
    var imp = document.getElementById('importFile'); if (imp) imp.onchange = importCSV;
  }

  var act = {
    back: back, help: function () { go('help'); },
    log: function () { state.draft = newDraft(); state.focus = state.draft.service ? 'amt-tips' : null; go('log'); },
    edit: function (v) {
      var x = db.entries.find(function (e) { return e.id === v; }); if (!x) return;
      state.draft = { id: x.id, date: x.date, service: x.service, type: x.type, pay: x.pay ? String(x.pay) : '', tips: x.tips ? String(x.tips) : '', method: x.method, note: x.note || '', paySuggested: false, adding: false };
      go('log');
    },
    service: function (v) {
      var d = state.draft;
      if (v === '__new') { d.adding = true; d.service = ''; state.focus = 'newService'; if (!d.id) applySuggestion(d); }
      else { d.adding = false; d.service = v; if (!d.id) applySuggestion(d); if (!d.tips) state.focus = 'amt-tips'; }
      render();
    },
    openNote: function () { state.draft.noteOpen = true; state.focus = 'note'; render(); },
    toggleType: function () { state.draft.type = state.draft.type === 'contractor' ? 'employee' : 'contractor'; render(); },
    method: function (v) { state.draft.method = v; render(); },
    save: function () {
      var d = state.draft, total = (+d.pay || 0) + (+d.tips || 0);
      if (!d.service.trim() || !total) return;
      var e = { id: d.id || newId(), date: d.date, service: d.service.trim(), type: d.type, pay: +d.pay || 0, tips: +d.tips || 0, method: d.method, note: (d.note || '').trim() };
      if (d.id) db.entries = db.entries.map(function (x) { return x.id === d.id ? e : x; }); else db.entries.push(e);
      save(); flash((d.id ? 'Saved changes · ' : 'Saved · ') + money(total) + ' · ' + e.service); home();
    },
    date: function () { state.datePick = state.draft.date; go('date'); },
    pickDate: function (v) { state.datePick = v; render(); },
    useDate: function () { state.draft.date = state.datePick; back(); },
    askDelete: function () { go('del'); },
    doDelete: function () { var id = state.draft.id; db.entries = db.entries.filter(function (x) { return x.id !== id; }); save(); flash('Deleted'); home(); },
    totals: function (v) { state.range = v || state.range || 'month'; go('totals'); },
    range: function (v) { state.range = v; render(); },
    groupBy: function () { state.by = state.by === 'service' ? '' : 'service'; render(); },
    tax: function () { go('tax'); },
    taxYear: function (v) { state.taxYear = v; render(); },
    taxq: function () { state.answers = Object.assign({}, db.tax); go('taxq', { step: 0 }); },
    answer: function (v) { var q = TQ[stack[stack.length - 1].params.step]; state.answers[q.key] = v; if (q.key === 't-feie' && v === 'none') state.answers['t-days'] = ''; render(); },
    nextQ: function () {
      var top = stack[stack.length - 1], i = top.params.step, q = TQ[i];
      if (q.key !== 'money' && !state.answers[q.key]) return;
      if (i < TQ.length - 1) { stack[stack.length - 1] = { id: 'taxq', params: { step: i + 1 }, prev: top }; render(); return; }
      db.tax = state.answers; save();
      stack = stack.filter(function (s) { return s.id !== 'taxq'; });
      if (stack[stack.length - 1].id !== 'tax') stack.push({ id: 'tax', params: {} });
      render();
    },
    data: function () { go('data'); },
    defType: function (v) { db.settings.defaultType = v; save(); render(); },
    import: function () { document.getElementById('importFile').click(); },
    askClear: function () { state.clearOk = false; go('clear'); },
    clearOk: function () { state.clearOk = !state.clearOk; render(); },
    doClear: function () { if (!state.clearOk) return; db.entries = []; save(); flash('Deleted everything'); home(); },
    export: exportCSV,
  };

  // Tapping a button while typing must not take focus from the field, so the keyboard stays up.
  app.addEventListener('mousedown', function (e) {
    var ae = document.activeElement;
    if (e.target.closest('button') && ae && ae.tagName === 'INPUT' && app.contains(ae)) e.preventDefault();
  });
  app.addEventListener('click', function (e) {
    var b = e.target.closest('[data-act]'); if (!b || !app.contains(b)) return;
    if (b.getAttribute('aria-disabled') === 'true') { showMissing(b); return; }
    var f = act[b.dataset.act]; if (f) f(b.dataset.v);
  });
  // A dimmed primary still answers a tap, and says what is missing (Cave).
  function showMissing(b) {
    var m = b.querySelector('.cv-missing');
    if (!m) { m = document.createElement('span'); m.className = 'cv-missing'; m.setAttribute('role', 'status'); b.appendChild(m); }
    m.textContent = b.dataset.missing;
  }

  // ---------- CSV (columns unchanged since the first version) ----------
  var COLS = ['date', 'service', 'type', 'pay', 'tips', 'method', 'note'];
  function csvCell(v) { v = String(v == null ? '' : v); return /[",\n]/.test(v) ? '"' + v.replace(/"/g, '""') + '"' : v; }
  function exportCSV() {
    var csv = COLS.join(',') + '\n' + db.entries.slice().sort(byDate).map(function (x) { return COLS.map(function (c) { return csvCell(x[c]); }).join(','); }).join('\n') + '\n';
    var name = 'tips-' + today() + '.csv';
    var done = function () { db.lastBackup = today(); save(); flash('Backup made'); render(); };
    var file = typeof File === 'function' ? new File([csv], name, { type: 'text/csv' }) : null;
    // The share sheet (Save to Files, Mail…) is the reliable way out of an installed iPhone app.
    if (file && navigator.canShare && navigator.canShare({ files: [file] })) {
      navigator.share({ files: [file], title: 'Tip tracker backup' }).then(done).catch(function (e) { if (e.name !== 'AbortError') { flash('Could not share: ' + e.message); render(); } });
      return;
    }
    var a = document.createElement('a');
    a.href = URL.createObjectURL(new Blob([csv], { type: 'text/csv' }));
    a.download = name; document.body.appendChild(a); a.click(); a.remove();
    done();
  }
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
  function importCSV() {
    var input = this, f = input.files[0]; if (!f) return;
    f.text().then(function (text) {
      var rows = parseCSV(text), head = rows.shift() || [], idx = {};
      head.forEach(function (h, i) { idx[h.trim().toLowerCase()] = i; });
      if (idx.date === undefined || idx.service === undefined) { flash('No date and service columns in that file'); render(); return; }
      var seen = {}; db.entries.forEach(function (x) { seen[[x.date, x.service, x.pay, x.tips].join('|')] = 1; });
      var added = 0;
      rows.forEach(function (r) {
        var g = function (c) { return idx[c] === undefined ? '' : (r[idx[c]] || '').trim(); };
        var x = { id: newId(), date: g('date'), service: g('service'), type: g('type') === 'contractor' ? 'contractor' : 'employee', pay: +g('pay') || 0, tips: +g('tips') || 0,
          method: ['cash', 'card', 'mixed'].indexOf(g('method')) >= 0 ? g('method') : 'cash', note: g('note') };
        if (!/^\d{4}-\d{2}-\d{2}$/.test(x.date) || !x.service) return;
        var k = [x.date, x.service, x.pay, x.tips].join('|'); if (seen[k]) return;
        seen[k] = 1; db.entries.push(x); added++;
      });
      save(); flash('Added ' + added + ' service' + (added === 1 ? '' : 's') + (rows.length > added ? ' · skipped ' + (rows.length - added) + ' already here' : '')); render();
    });
    input.value = '';
  }

  // ---------- theme, keyboard, start ----------
  var light = window.matchMedia && matchMedia('(prefers-color-scheme: light)');
  function theme() { if (light && light.matches) app.setAttribute('data-theme', 'day'); else app.removeAttribute('data-theme'); }
  theme(); if (light && light.addEventListener) light.addEventListener('change', theme);
  // With the phone's keyboard up, keep the app inside what is visible (Cave's visual viewport hook, made plain).
  var vv = window.visualViewport;
  if (vv) {
    // iOS 26 gives a Home Screen app a viewport shorter than the screen (WebKit bugs 300965, 301994),
    // which left a strip at the bottom. Installed with the keyboard down, fill the whole screen.
    var standalone = navigator.standalone || (window.matchMedia && matchMedia('(display-mode: standalone)').matches);
    var fit = function () {
      keys();
      var typing = app.hasAttribute('data-keys-up');
      var full = Math.abs(window.orientation || 0) === 90 ? screen.width : screen.height;
      var h = standalone && !typing && full > vv.height ? full : vv.height;
      app.style.setProperty('--cave-h', h + 'px'); app.style.setProperty('--cave-top', (typing ? vv.offsetTop : 0) + 'px');
      if (/[?&]debug/.test(location.search)) flashDebug(h);
    };
    vv.addEventListener('resize', fit); vv.addEventListener('scroll', fit); window.addEventListener('orientationchange', function () { setTimeout(fit, 300); });
    app.addEventListener('focusin', fit); app.addEventListener('focusout', function () { setTimeout(fit, 60); });
    fit();
  }
  // ?debug shows the sizes iOS reports, to check the fit on a phone.
  function flashDebug(h) {
    var t = document.createElement('div'); t.style.cssText = 'position:absolute;top:0;left:0;width:300px;height:200px;padding-top:env(safe-area-inset-top);padding-bottom:env(safe-area-inset-bottom);visibility:hidden';
    document.body.appendChild(t); var cs = getComputedStyle(t), st = cs.paddingTop, sb = cs.paddingBottom; t.remove();
    var d = document.getElementById('dbg') || document.body.appendChild(Object.assign(document.createElement('div'), { id: 'dbg' }));
    d.style.cssText = 'position:fixed;left:8px;top:45%;z-index:9;background:#000c;color:#0f0;font:11px monospace;padding:6px;pointer-events:none';
    d.textContent = 'inner ' + innerHeight + ' vv ' + Math.round(vv.height) + '/' + Math.round(vv.offsetTop) + ' screen ' + screen.height + ' safe ' + st + '/' + sb + ' used ' + h + (standalone ? ' standalone' : '');
  }
  // The keyboard is up while a text field has focus (and the visible height has shrunk, on a phone).
  function keys() {
    var ae = document.activeElement, typing = ae && ae.tagName === 'INPUT' && ae.type !== 'file' && ae.type !== 'date' && app.contains(ae);
    if (typing) app.setAttribute('data-keys-up', ''); else app.removeAttribute('data-keys-up');
    // iOS scrolls the page to show a field and can leave it scrolled when the keyboard closes,
    // which pushes the header under the status bar and leaves a gap at the bottom.
    if (!typing && (window.scrollY || document.documentElement.scrollTop)) window.scrollTo(0, 0);
  }
  app.addEventListener('focusin', keys);
  app.addEventListener('focusout', function () { setTimeout(keys, 50); });
  stack = [{ id: 'home', params: {} }];
  if (!db.guideSeen) { db.guideSeen = true; save(); stack.push({ id: 'help', params: {} }); }
  render();
  if ('serviceWorker' in navigator && location.protocol === 'https:') navigator.serviceWorker.register('sw.js');
})();
