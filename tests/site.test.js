'use strict';
// Checks on how index.html loads the scripts.

const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { ROOT } = require('./helpers');

const html = fs.readFileSync(path.join(ROOT, 'index.html'), 'utf8');

test('coral-core.js loads before coral.js', () => {
  const core = html.indexOf('src="coral-core.js');
  const ui = html.indexOf('src="coral.js');
  assert.ok(core !== -1, 'index.html has no <script src="coral-core.js…">');
  assert.ok(ui !== -1, 'index.html has no <script src="coral.js…">');
  assert.ok(core < ui, 'coral-core.js must load before coral.js');
});

test('coral-core.js and coral.js cache-busting versions match', () => {
  const v = name => (html.match(new RegExp(`src="${name.replace('.', '\\.')}\\?v=(\\d+)"`)) || [])[1];
  assert.ok(v('coral-core.js'), 'coral-core.js has no ?v= number');
  assert.equal(v('coral-core.js'), v('coral.js'), 'bump both ?v= numbers together so browsers reload both files');
});
