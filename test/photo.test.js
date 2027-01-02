const test = require('node:test');
const assert = require('node:assert/strict');
const MC = require('../src/members-core.js');

test('the default crop keeps the top of a portrait and the middle of a landscape', () => {
  assert.deepEqual(MC.cropBox(600, 1000, MC.defaultCrop(600, 1000)), { s: 600, sx: 0, sy: 60 });
  assert.deepEqual(MC.cropBox(1000, 600, MC.defaultCrop(1000, 600)), { s: 600, sx: 200, sy: 0 });
});
test('a crop never leaves the photo, however far it is dragged or zoomed', () => {
  for (const [sx, sy, z] of [[-500, -500, 1], [9999, 9999, 3], [120, -40, 2.5], [0, 0, 50]]) {
    const b = MC.cropBox(800, 1200, MC.cropAt(800, 1200, sx, sy, 800 / Math.min(z, MC.MAX_ZOOM), z));
    assert.ok(b.sx >= 0 && b.sy >= 0 && b.sx + b.s <= 800.001 && b.sy + b.s <= 1200.001, JSON.stringify(b));
  }
});
test('a saved crop gives the same square again', () => {
  const c = MC.cropAt(900, 1600, 210, 330, 300, 3), b = MC.cropBox(900, 1600, c);
  assert.deepEqual([b.sx, b.sy, b.s].map(Math.round), [210, 330, 300]);
});
test('the fancam search is group, member and "fancam"', () => {
  const { fancamQuery } = require('../src/members-core.js');
  assert.equal(fancamQuery('LE SSERAFIM', ' Kim Chaewon '), 'LE SSERAFIM Kim Chaewon fancam');
  assert.equal(fancamQuery('YENA', 'YENA'), 'YENA fancam');
  assert.equal(fancamQuery('', 'Yves'), 'Yves fancam');
});
