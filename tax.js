// US federal tax estimate for a US person earning pay and tips in Turks and Caicos.
// Pure functions, no DOM. Used by the page (window.Tax) and by the tests (require).
// This is an estimate with its assumptions listed, never tax advice.

(function (root) {
  'use strict';

  // Figures by tax year. Single and married filing jointly only.
  // brackets: lower edge of each rate band, rates 10, 12, 22, 24, 32, 35, 37 %.
  var YEARS = {
    2026: {
      std: { single: 16100, mfj: 32200 },
      brackets: {
        single: [0, 12400, 50400, 105700, 201775, 256225, 640600],
        mfj: [0, 24800, 100800, 211400, 403550, 512450, 768700],
      },
      feie: 132900,
      ssBase: 184500,
      source: 'IRS IR-2025-103 / Rev. Proc. 2025-32 (irs.gov, read 4 Dec 2026); SSA wage base (ssa.gov)',
    },
    2027: {
      std: { single: 16600, mfj: 33200 },
      brackets: {
        single: [0, 12800, 52025, 109125, 208325, 264550, 661375],
        mfj: [0, 25600, 104050, 218250, 416650, 529100, 793650],
      },
      feie: 137300,
      ssBase: 192300,
      source: 'IRS IR-2026-133 / Rev. Proc. 2026-35 (irs.gov, read 4 Dec 2026); SSA wage base (ssa.gov)',
    },
  };
  var RATES = [0.10, 0.12, 0.22, 0.24, 0.32, 0.35, 0.37];

  // Qualified tips deduction (2025 to 2028): up to $25,000, reduced by $100 per $1,000
  // of modified AGI over $150,000 ($300,000 joint). Modified AGI adds back the FEIE.
  var TIPS = { first: 2025, last: 2028, cap: 25000, phaseStart: { single: 150000, mfj: 300000 } };

  function figuresFor(year) {
    if (YEARS[year]) return { year: year, f: YEARS[year], fallback: false };
    var known = Object.keys(YEARS).map(Number).sort();
    var use = year < known[0] ? known[0] : known[known.length - 1];
    return { year: use, f: YEARS[use], fallback: true };
  }

  function bracketTax(income, edges) {
    var tax = 0;
    for (var i = 0; i < edges.length; i++) {
      var top = i + 1 < edges.length ? edges[i + 1] : Infinity;
      if (income <= edges[i]) break;
      tax += (Math.min(income, top) - edges[i]) * RATES[i];
    }
    return tax;
  }

  function daysInYear(y) { return (y % 4 === 0 && y % 100 !== 0) || y % 400 === 0 ? 366 : 365; }

  function r2(n) { return Math.round(n * 100) / 100; }

  // input: { year, filing: 'single'|'mfj', employeeWages, employeeTips, contractorPay,
  //   contractorTips, expenses, usEmployer, feieTest: 'none'|'bfr'|'ppt', feieDays,
  //   tipsQualify, withheld, paid }
  function estimate(input) {
    var n = function (v) { return Math.max(0, Number(v) || 0); };
    var filing = input.filing === 'mfj' ? 'mfj' : 'single';
    var fy = figuresFor(Number(input.year));
    var F = fy.f;
    var wages = n(input.employeeWages), eTips = n(input.employeeTips);
    var cPay = n(input.contractorPay), cTips = n(input.contractorTips);
    var expenses = n(input.expenses);
    var notes = [];

    // Self-employment tax: contractor pay and tips, after expenses. The FEIE never removes it.
    var seNet = Math.max(0, cPay + cTips - expenses);
    var nese = seNet * 0.9235;
    var seSS = 0, seMed = 0;
    var empSSWages = input.usEmployer ? wages + eTips : 0;
    if (nese >= 400) {
      seSS = 0.124 * Math.min(nese, Math.max(0, F.ssBase - empSSWages));
      seMed = 0.029 * nese;
    }
    var seTax = seSS + seMed;

    // Employee Social Security and Medicare: only when the employer is American.
    var ficaWages = 0, ficaTips = 0;
    if (input.usEmployer) {
      var ssRoom = F.ssBase;
      var ssOnWages = Math.min(wages, ssRoom);
      var ssOnTips = Math.min(eTips, Math.max(0, ssRoom - ssOnWages));
      ficaWages = ssOnWages * 0.062 + wages * 0.0145;
      ficaTips = ssOnTips * 0.062 + eTips * 0.0145;
    }

    // Foreign Earned Income Exclusion.
    var earned = wages + eTips + seNet;
    var cap = 0, excluded = 0;
    if (input.feieTest === 'bfr' || input.feieTest === 'ppt') {
      var dy = daysInYear(fy.year);
      var days = input.feieDays == null || input.feieDays === '' ? dy : Math.min(dy, n(input.feieDays));
      cap = F.feie * days / dy;
      excluded = Math.min(earned, cap);
    }
    var kept = earned > 0 ? (earned - excluded) / earned : 1; // share of earned income not excluded

    var halfSE = (seTax / 2) * kept;
    var agi = Math.max(0, earned - excluded - halfSE);

    // Qualified tips deduction.
    var tipsDed = 0;
    var yearNum = Number(input.year);
    if (input.tipsQualify && yearNum >= TIPS.first && yearNum <= TIPS.last) {
      var allowedContractorTips = Math.min(cTips, seNet);
      var tips = (eTips + allowedContractorTips) * kept;
      var magi = agi + excluded;
      var cut = Math.max(0, magi - TIPS.phaseStart[filing]) / 1000 * 100;
      tipsDed = Math.max(0, Math.min(tips, TIPS.cap) - cut);
    }

    var std = F.std[filing];
    var taxable = Math.max(0, agi - std - tipsDed);
    var edges = F.brackets[filing];
    // With the FEIE, the income left is taxed at the rates it would have had with the
    // excluded income included (Foreign Earned Income Tax Worksheet).
    var incomeTax = excluded > 0 && taxable > 0
      ? bracketTax(taxable + excluded, edges) - bracketTax(excluded, edges)
      : bracketTax(taxable, edges);

    var total = incomeTax + seTax + ficaTips;
    var withheld = n(input.withheld), paid = n(input.paid);
    var balance = total - withheld - paid;

    var gross = wages + eTips + cPay + cTips;
    var mustFile = gross >= std || nese >= 400;

    if (fy.fallback) notes.push('No ' + input.year + ' figures yet: using ' + fy.year + ' figures.');
    if (!input.feieTest || input.feieTest === 'none') notes.push('No Foreign Earned Income Exclusion: all pay and tips are taxed.');
    if (seNet > 0) notes.push('Contractor pay and tips owe self-employment tax (15.3%) even when the exclusion covers them.');
    if (input.usEmployer) notes.push('American employer: Social Security and Medicare apply to employee pay and tips. Pay is usually withheld; tips are taxed when reported to the employer or on Form 4137.');
    else if (wages + eTips > 0) notes.push('Foreign employer: no Social Security or Medicare on employee pay and tips (ask a pro to confirm).');
    if (input.tipsQualify && !(yearNum >= TIPS.first && yearNum <= TIPS.last)) notes.push('The tips deduction only covers 2025 to 2028.');

    return {
      year: fy.year, fallback: fy.fallback, source: F.source, filing: filing,
      earned: r2(earned), excluded: r2(excluded), exclusionCap: r2(cap),
      seNet: r2(seNet), seTax: r2(seTax), halfSE: r2(halfSE),
      ficaWages: r2(ficaWages), ficaTips: r2(ficaTips),
      agi: r2(agi), std: std, tipsDed: r2(tipsDed), taxable: r2(taxable),
      incomeTax: r2(incomeTax), total: r2(total), withheld: withheld, paid: paid,
      balance: r2(balance), mustFile: mustFile, notes: notes,
      quarterly: dueDates(yearNum),
    };
  }

  // Estimated tax due dates (moved to the next business day when they fall on a weekend or holiday).
  function dueDates(y) {
    return [y + '-04-15', y + '-06-15', y + '-09-15', (y + 1) + '-01-15'];
  }

  var Tax = { YEARS: YEARS, TIPS: TIPS, estimate: estimate, bracketTax: bracketTax, figuresFor: figuresFor };
  if (typeof module !== 'undefined' && module.exports) module.exports = Tax;
  else root.Tax = Tax;
})(this);
