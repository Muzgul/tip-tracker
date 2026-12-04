# Tip tracker

Track each service run, the tips received (mostly cash) and salary, with dates, and estimate the US tax owed, for a US person working in Turks and Caicos.

Goal: Linear project "Tip tracker" (STA). Owner request 4 Dec 2026.

## Use

A phone web app: open it, then Share → Add to Home Screen. Records stay on the device (export a CSV to back up). It has four tabs: Log, Totals, Tax and Help. Help holds the Guide.

Files: `index.html` (page), `app.js` (logging, totals, export), `tax.js` (tax estimate, pure functions), `sw.js` + `manifest.json` (offline, install).

Tax figures are in `tax.js`, keyed by year. Add a year each November, when the IRS publishes its inflation adjustments.

## Test

    node --test test/tax.test.js
