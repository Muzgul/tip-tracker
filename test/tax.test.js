const test = require('node:test');
const assert = require('node:assert');
const Tax = require('../tax.js');

const base = { year: 2026, filing: 'single', employeeWages: 0, employeeTips: 0, contractorPay: 0,
  contractorTips: 0, expenses: 0, usEmployer: false, feieTest: 'none', tipsQualify: false };

test('brackets: 2026 single', () => {
  assert.strictEqual(Tax.bracketTax(12400, Tax.YEARS[2026].brackets.single), 1240);
  assert.strictEqual(Math.round(Tax.bracketTax(105700, Tax.YEARS[2026].brackets.single)), 17966);
});

test('employee of a foreign employer under the exclusion owes nothing but must file', () => {
  const r = Tax.estimate({ ...base, employeeWages: 30000, employeeTips: 20000, feieTest: 'ppt' });
  assert.strictEqual(r.excluded, 50000);
  assert.strictEqual(r.total, 0);
  assert.strictEqual(r.mustFile, true);
});

test('contractor under the exclusion still owes self-employment tax', () => {
  const r = Tax.estimate({ ...base, contractorPay: 40000, contractorTips: 20000, feieTest: 'ppt' });
  assert.strictEqual(r.incomeTax, 0);
  assert.strictEqual(r.seTax, 8477.73); // 60000 * 0.9235 * 0.153
  assert.strictEqual(r.total, 8477.73);
});

test('employee over the exclusion: income above it is taxed at stacked rates', () => {
  const r = Tax.estimate({ ...base, employeeWages: 100000, employeeTips: 60000, feieTest: 'bfr' });
  assert.strictEqual(r.excluded, 132900);
  assert.strictEqual(r.taxable, 11000); // 27100 - 16100
  assert.strictEqual(r.incomeTax, 2640); // 11000 at 24%, not 1100 at 10%
});

test('qualified tips deduction without the exclusion', () => {
  const r = Tax.estimate({ ...base, employeeWages: 30000, employeeTips: 20000, tipsQualify: true });
  assert.strictEqual(r.tipsDed, 20000);
  assert.strictEqual(r.taxable, 13900);
  assert.strictEqual(r.incomeTax, 1420);
});

test('mixed pay, American employer, no exclusion', () => {
  const r = Tax.estimate({ ...base, employeeWages: 20000, employeeTips: 10000, contractorPay: 10000,
    contractorTips: 5000, expenses: 1000, usEmployer: true, withheld: 1000 });
  const se = 14000 * 0.9235 * 0.153;
  assert.strictEqual(r.seTax, Math.round(se * 100) / 100);
  assert.strictEqual(r.ficaTips, 765);
  const agi = 44000 - se / 2;
  const taxable = agi - 16100;
  const it = 1240 + (taxable - 12400) * 0.12;
  assert.ok(Math.abs(r.incomeTax - it) < 0.02);
  assert.ok(Math.abs(r.balance - (r.total - 1000)) < 0.01);
});

test('partial-year exclusion is prorated by qualifying days', () => {
  const r = Tax.estimate({ ...base, employeeWages: 200000, feieTest: 'ppt', feieDays: 146 });
  assert.strictEqual(r.exclusionCap, 53160); // 132900 * 146 / 365
});

test('unknown year falls back to the latest figures and says so', () => {
  const r = Tax.estimate({ ...base, year: 2030, employeeWages: 10000 });
  assert.strictEqual(r.fallback, true);
  assert.strictEqual(r.year, 2027);
  assert.match(r.notes[0], /using 2027/);
});
