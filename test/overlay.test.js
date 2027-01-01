const test = require('node:test');
const assert = require('node:assert/strict');
const O = require('../src/overlay-core.js');
const scr = { x: 1920, y: -200, width: 2560, height: 1440 };
const song = (id, extra) => ({ playing: true, track: { spotifyId: id, title: id, durationMs: 200000 }, progressMs: 1000, ...extra });

test('options: off until you turn it on, and bad values fall back', () => {
  assert.equal(O.opts().on, false);
  const o = O.opts({ on: true, opacity: 3, layout: 'x', x: 7, y: null, size: 'l' });
  assert.deepEqual([o.opacity, o.layout, o.x, o.y, o.size], [10, 'two', 1, 0, 'l']);
});
test('every spot stays on its own screen, and dragging gives the same spot back', () => {
  for (const size of ['s', 'm', 'l']) for (const x of [0, 0.37, 1]) for (const y of [0, 0.5, 1]) {
    const o = O.opts({ size, x, y }), r = O.place(o, scr);
    assert.ok(r.x >= scr.x && r.y >= scr.y && r.x + r.width <= scr.x + scr.width && r.y + r.height <= scr.y + scr.height);
    const f = O.toFraction(r, scr); assert.ok(Math.abs(f.x - x) < 0.001 && Math.abs(f.y - y) < 0.001);
  }
  assert.deepEqual(O.toFraction({ x: -500, y: 9000, width: 540, height: 76 }, scr), { x: 0, y: 1 });
  assert.deepEqual(O.align(O.opts({ x: 1, y: 0.5 })), { h: 'end', v: 'center' });
});
test('when it shows', () => {
  const on = O.opts({ on: true }), pop = O.opts({ on: true, when: 'change' }), c = x => O.visible({ o: on, np: song('a'), now: 100000, since: 99000, ...x });
  assert.equal(c({}), true); assert.equal(c({ hidden: true }), false); assert.equal(c({ o: O.opts() }), false);
  assert.equal(c({ np: song('a', { playing: false }) }), false); assert.equal(c({ np: null }), false);
  assert.equal(c({ np: null, previewUntil: 100001 }), true); assert.equal(c({ hidden: true, placing: true }), true);
  assert.equal(c({ o: pop }), true); assert.equal(c({ o: pop, since: 90000 }), false);
});
test('asks again right after the song should have ended', () => {
  assert.equal(O.nextCheck(song('a')), 3000); assert.equal(O.nextCheck(song('a', { progressMs: 199000 })), 1600);
  assert.equal(O.nextCheck(song('a', { progressMs: 210000 })), 700); assert.equal(O.nextCheck(null), 8000);
});
