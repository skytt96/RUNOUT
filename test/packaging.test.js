// Everything the app loads must exist and be listed in package.json's build.files,
// or an installed build crashes at start.
const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const path = require('path');
const ROOT = path.join(__dirname, '..');
const patterns = require('../package.json').build.files;
const covered = f => patterns.some(p => p.endsWith('/**/*') ? f.startsWith(p.slice(0, -4)) : p === f);
const rel = f => path.relative(ROOT, f).split(path.sep).join('/');

test('every required file exists and ships', () => {
  const seen = new Set(), todo = ['main.js', 'preload.js', 'quickrate-preload.js', 'overlay-preload.js'].map(f => path.join(ROOT, f));
  while (todo.length) {
    const f = todo.pop(); if (seen.has(f)) continue; seen.add(f);
    assert.ok(fs.existsSync(f), `${rel(f)} is missing`);
    if (rel(f) === 'package.json') continue;   // always shipped by electron-builder
    assert.ok(covered(rel(f)), `${rel(f)} is not in build.files`);
    for (const [, r] of fs.readFileSync(f, 'utf8').matchAll(/require\('(\.[^']+)'\)/g)) todo.push(path.resolve(path.dirname(f), r));
  }
  assert.ok(seen.size > 10);
});

test('every script, stylesheet and font the pages use exists', () => {
  for (const page of ['index.html', 'quickrate.html', 'overlay.html']) {
    const html = fs.readFileSync(path.join(ROOT, 'src', page), 'utf8');
    assert.ok(!/(src|href)="https?:/.test(html), `${page} loads something from the internet`);
    for (const [, f] of html.matchAll(/<(?:script src|link rel="stylesheet" href)="([^"]+)"/g)) {
      const file = path.join(ROOT, 'src', f);
      assert.ok(fs.existsSync(file), `${page} → ${f} is missing`);
      if (f.endsWith('.css') && !f.startsWith('vendor/')) for (const [, u] of fs.readFileSync(file, 'utf8').matchAll(/url\('([^')]+)'\)/g)) assert.ok(fs.existsSync(path.resolve(path.dirname(file), u)), `${f} → ${u} is missing`);
    }
  }
});
