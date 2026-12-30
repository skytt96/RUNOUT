const test = require('node:test');
const assert = require('node:assert/strict');
const RC = require('../src/rel-core.js');
const f = (releaseDate, year, today = '2026-12-30') => RC.releaseDate({ releaseDate, year }, today);

test('release dates spell out the month and say how long ago it was', () => {
  assert.deepEqual(f('2026-05-22', 2026), { iso: '2026-05-22', short: '22 May 2026', long: 'Friday 22 May 2026 · 7 months ago' });
  assert.equal(f('2026-12-30', 2026).long, 'Wednesday 30 December 2026 · today');
  assert.equal(f('2026-12-29', 2026).long, 'Tuesday 29 December 2026 · yesterday');
  assert.equal(f('2025-12-30', 2025).long, 'Tuesday 30 December 2025 · 1 year ago');
  assert.equal(f('1997-05-21', 1997).long, 'Wednesday 21 May 1997 · 29 years ago');
  assert.equal(f('2027-01-04', 2027).long, 'Monday 4 January 2027 · in 5 days');
});
test('month or year only, no date, and a year you changed yourself', () => {
  assert.equal(f('1981-03', 1981).short, 'March 1981');
  assert.deepEqual(f('1981', 1981), { iso: '1981', short: '1981', long: '' });
  assert.equal(f(null, 2020).short, '2020');
  assert.deepEqual(f('2025-05-22', 2024), { iso: '2024', short: '2024', long: '' });
});
