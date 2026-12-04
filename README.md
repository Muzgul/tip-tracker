# Tip tracker

Track each service run, the tips received (mostly cash) and salary, with dates, and estimate the US tax owed, for a US person working in Turks and Caicos.

Goal: Linear project "Tip tracker" (STA). Owner request 4 Dec 2026.

## Use

A phone web app at https://muzgul.github.io/tip-tracker/: open it, then Share → Add to Home Screen. Records stay on the device (Share CSV to back up).

It uses Ekko's Cave design system: one screen at a time, reading at the top and actions at the bottom (the Floor), one bottom row (back, then one amber primary), newest items lowest, and Help behind the ? in every header. Logging a repeat service is open, type the tips (the phone's decimal keyboard is already up), Save: the last service, its pay and cash or card are filled in. Starter services are Wake to Wake's kinds of day.

Files: `index.html` (shell and Help text), `app.js` (screens, logging, totals, export), `tax.js` (tax estimate, pure functions), `cave.css` (Cave tokens and primitives, vendored from agent-kit; fonts in `fonts/`, OFL), `app.css` (app-only styles from Cave tokens), `sw.js` + `manifest.json` (offline, install).

Tax figures are in `tax.js`, keyed by year. Add a year each November, when the IRS publishes its inflation adjustments.

## Test

    node --test test/tax.test.js
