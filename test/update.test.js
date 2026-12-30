const test = require('node:test');
const assert = require('node:assert');
const Module = require('module');
// store.js asks Electron for the Documents folder; a stand-in is enough here
const load = Module._load; Module._load = (id, ...a) => id === 'electron' ? { app: { getPath: () => require('os').tmpdir() } } : load(id, ...a);
const { isNewer } = require('../main/update.js');
test('versions compare by number, and odd tags never count as newer', () => {
  for (const [a, b, want] of [['1.2.0', '1.1.9', true], ['v1.10.0', '1.9.0', true], ['1.1.0', '1.1.0', false], ['1.0.9', '1.1.0', false], [null, '1.1.0', false], ['nightly', '1.1.0', false]]) assert.equal(isNewer(a, b), want, `${a} vs ${b}`);
});
