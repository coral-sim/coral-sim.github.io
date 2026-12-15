'use strict';
// Suite A — Golden programs: run complete programs and compare exact output.
//   1. Every "## Test N" in tests/test-cases.md (the student-facing doc), so the doc
//      can never drift from what the simulator actually prints.
//   2. Every built-in sample in the "Load sample…" menu (SAMPLES in coral-core.js).
//   3. Every fixture in tests/fixtures (name.coral + name.in + name.out).

const { test } = require('node:test');
const assert = require('node:assert/strict');
const { Core, runProgram, loadDocCases, loadFixtures, trimTrailingNewlines } = require('./helpers');

test('tests/test-cases.md', async t => {
  const cases = loadDocCases();
  assert.equal(cases.length, 10, 'expected 10 "## Test" sections in test-cases.md');

  for (const c of cases) {
    await t.test(c.title, () => {
      assert.ok(c.code, 'no code block found');
      assert.ok(c.inputs !== undefined, 'no **Inputs:** line found');
      assert.ok(c.expected !== undefined, 'no **Expected output:** block found');
      const r = runProgram(c.code, c.inputs);
      assert.equal(r.errorText, null);
      assert.equal(trimTrailingNewlines(r.output), trimTrailingNewlines(c.expected));
    });
  }
});

// Expected output for each built-in sample with its built-in inputs.
const SAMPLE_OUTPUT = {
  hello:    'Hello, World!',
  math:     'Sum: 13',
  branch:   'B',
  while:    'Total: 50',
  for:      '0\n1\n2\n3\n4\n',
  array:    '10\n20\n30\n40\n50\n',
  func:     'Celsius: 37.0',
  division: 'Integer Division\n3\n3.0\n\nFloating-Point Division\n3\n3\n3.5\n3.5',
};

test('built-in samples (Load sample… menu)', async t => {
  assert.deepEqual(Object.keys(Core.SAMPLES).sort(), Object.keys(SAMPLE_OUTPUT).sort(),
    'a sample was added or removed: add its expected output to SAMPLE_OUTPUT');
  for (const [key, s] of Object.entries(Core.SAMPLES)) {
    await t.test(`${key}: ${s.label}`, () => {
      const r = runProgram(s.code, s.inputs);
      assert.equal(r.errorText, null);
      assert.equal(r.output, SAMPLE_OUTPUT[key]);
    });
  }
});

test('fixtures (tests/fixtures)', async t => {
  for (const f of loadFixtures()) {
    await t.test(f.name, () => {
      assert.ok(f.expected !== undefined, `missing ${f.name.replace(/\.coral$/, '.out')}`);
      const r = runProgram(f.code, f.inputs);
      assert.equal(r.errorText, null);
      assert.equal(trimTrailingNewlines(r.output), trimTrailingNewlines(f.expected));
    });
  }
});
