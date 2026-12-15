'use strict';
// Suite C — Student-facing error messages.
//
// Students read these messages (and screen readers announce them), so each test
// pins the exact text the Output panel shows: "Line N: message" plus the hint line.
// If you deliberately reword a message, update the expected text here too.
//
// Not covered here: keywordCaseHint (wrong-case keywords like "get next input")
// and the 10,000-line output limit, which both live in the UI layer (coral.js).

const { test } = require('node:test');
const assert = require('node:assert/strict');
const { runProgram, isCoralError } = require('./helpers');

function expectError(code, expectedText, inputs = '') {
  const r = runProgram(code, inputs);
  assert.ok(r.error, 'expected an error, but the program ran successfully');
  assert.ok(isCoralError(r.error), `raw JS error instead of a student-facing one: ${r.errorText}`);
  assert.equal(r.errorText, expectedText);
  return r;
}

test('syntax errors', async t => {
  await t.test('tab used for indentation', () => expectError(
    'integer x\nif 1 < 2\n\tx = 1',
    'Line 3: Indentation uses a tab character. Coral uses exactly 3 spaces per level; replace the tab with spaces.'));

  await t.test('indentation not a multiple of 3', () => expectError(
    'integer x\nif 1 < 2\n  x = 1',
    'Line 3: Indentation must be in steps of 3 spaces (found 2). Coral uses exactly 3 spaces per level.'));

  await t.test('unterminated string', () => expectError(
    'Put "abc to output',
    'Line 1: Unterminated string literal.'));

  await t.test('single = in an if condition', () => expectError(
    'integer x\nif x = 1\n   x = 2',
    "Line 2: '=' can't be used in the 'if' condition\nTo compare two values, use == (two equals signs). A single = assigns a value."));

  await t.test('no Main when functions are used', () => expectError(
    'Function F() returns nothing\n   Put "a" to output',
    "Line 1: No Main function\nNo 'Main' function found. When using Function definitions, you must include 'Function Main() returns nothing'."));
});

test('runtime errors', async t => {
  await t.test('undeclared variable', () => expectError(
    'x = 1',
    "Line 1: Variable 'x' is not declared\n'x' has not been declared."));

  await t.test('array index out of bounds', () => expectError(
    'integer array(2) a\na[2] = 1',
    'Line 2: Index 2 out of bounds\nIndex 2 is out of bounds for an array of size 2. Valid indices are 0 to 1.'));

  await t.test('no more inputs', () => expectError(
    'integer x\nx = Get next input',
    'Line 2: No more inputs\nInput required but no more inputs are available. Add more values in the Program Inputs box and restart.'));

  await t.test('input is not a number', () => expectError(
    'integer x\nx = Get next input',
    "Line 2: Invalid input 'abc'\n'abc' is not a valid number.",
    'abc'));

  await t.test('division by zero', () => expectError(
    'integer x\nx = 1 / 0',
    'Line 2: Division by zero\nCannot divide by zero.'));

  await t.test('infinite while loop', () => expectError(
    'integer x\nwhile 1 < 2\n   x = 1',
    'Line 2: Infinite loop\nLoop ran over 100,000 iterations. Check your loop condition — it may never become false.'));

  await t.test('RandomNumber bounds reversed', () => expectError(
    'integer x\nx = RandomNumber(5, 1)',
    'Line 2: RandomNumber lower bound exceeds upper bound\nRandomNumber lower bound (5) must be less than or equal to upper bound (1).'));

  await t.test('runaway recursion (statement call)', () => expectError(
    'Function F(integer x) returns integer y\n   y = F(x)\n\nFunction Main() returns nothing\n   integer r\n   r = F(1)',
    'Line 2: Maximum call depth exceeded\nToo many nested function calls. Check for infinite recursion.'));
});

test('errors include a hint (consistency)', async t => {
  // Every runtime error should tell the student what to do next.
  await t.test('invalid input into an array element',
    () => {
      const r = runProgram('integer array(1) a\na[0] = Get next input', 'abc');
      assert.match(r.errorText, /\n.+/, 'expected a hint line');
    });

  await t.test('infinite loop inside a function called in an expression',
    () => {
      const r = runProgram(`Function Spin() returns integer y
   while 1 < 2
      y = 1

Function Main() returns nothing
   integer r
   r = Spin() + 0`);
      assert.match(r.errorText, /Infinite loop\n.+/, 'expected a hint line');
    });
});

test('array size from input', async t => {
  await t.test('input is not a number', () => expectError(
    'integer array(?) a\na.size = Get next input',
    "Line 2: Invalid input 'abc'\n'abc' is not a valid number.",
    'abc'));

  await t.test('no more inputs gives the same hint as other input statements', () => expectError(
    'integer array(?) a\na.size = Get next input',
    'Line 2: No more inputs\nInput required but no more inputs are available. Add more values in the Program Inputs box and restart.'));
});

test('RandomNumber is repeatable with a fixed seed', () => {
  const code = 'integer i\nfor i = 0; i < 5; i = i + 1\n   Put RandomNumber(1, 100) to output\n   Put " " to output';
  const a = runProgram(code, '', { seed: 42 });
  const b = runProgram(code, '', { seed: 42 });
  assert.equal(a.errorText, null);
  assert.equal(a.output, b.output);
  for (const n of a.output.trim().split(' ').map(Number)) assert.ok(n >= 1 && n <= 100, `${n} out of range`);
});
