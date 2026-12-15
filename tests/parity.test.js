'use strict';
// Suite B — Engine parity.
//
// User functions run on two different engines in coral-core.js:
//   • genCall (step-by-step generator) — when the call is a statement on its own,
//     `Foo(x)`, or the whole right-hand side, `r = Foo(x)`.
//   • Interpreter.evalCall → _execSync — when the call sits inside a larger
//     expression, e.g. `r = Foo(x) + 0` or `if Foo(x) > 1`.
//
// A student shouldn't be able to tell which engine ran their function, so each test
// runs the same function both ways and expects identical results.
//
// These began as known bugs (found by the 2026-12-14 testing review) and were fixed by routing every
// user function call through genCall. They now guard against the engines drifting apart.

const { test } = require('node:test');
const assert = require('node:assert/strict');
const { runProgram, isCoralError } = require('./helpers');

/** Build a program whose Main assigns `r = <call>` and prints r. */
function program(fnDef, rhs) {
  return `${fnDef}

Function Main() returns nothing
   integer r
   r = ${rhs}
   Put r to output`;
}

/** Run the call both as the whole right-hand side and wrapped in an expression. */
function bothWays(fnDef, call, inputs = '') {
  return {
    statement:  runProgram(program(fnDef, call), inputs),
    expression: runProgram(program(fnDef, `${call} + 0`), inputs),
  };
}

function assertSame({ statement, expression }) {
  assert.equal(expression.errorText, statement.errorText, 'errors differ');
  assert.equal(expression.output, statement.output, 'output differs');
  assert.deepEqual(expression.inputsLeft, statement.inputsLeft, 'inputs consumed differ');
}

test('pure calculation gives the same result both ways', () => {
  const r = bothWays(`Function Double(integer x) returns integer y
   y = x * 2`, 'Double(21)');
  assert.equal(r.statement.output, '42');
  assertSame(r);
});

test('if/elseif and loops inside the function give the same result both ways', () => {
  const r = bothWays(`Function SumTo(integer n) returns integer total
   integer i
   total = 0
   for i = 1; i <= n; i = i + 1
      if i % 2 == 0
         total = total + i
      else
         total = total + 0
   while total > 100
      total = total - 1`, 'SumTo(10)');
  assert.equal(r.statement.output, '30');
  assertSame(r);
});

test('arrays are passed by reference both ways', () => {
  const fn = `Function Bump(integer array(?) a) returns integer n
   a[0] = a[0] + 1
   n = a[0]`;
  const main = rhs => `${fn}

Function Main() returns nothing
   integer array(2) a
   integer r
   a[0] = 5
   r = ${rhs}
   Put a[0] to output`;
  assert.equal(runProgram(main('Bump(a)')).output, '6');
  assert.equal(runProgram(main('Bump(a) + 0')).output, '6');
});

test('Put inside a function is shown both ways',
  () => {
    const r = bothWays(`Function Show(integer x) returns integer y
   Put "in Show\\n" to output
   y = x * 2`, 'Show(5)');
    assert.equal(r.statement.output, 'in Show\n10');
    assertSame(r);
  });

test('Get next input inside a function reads input both ways',
  () => {
    const r = bothWays(`Function Read() returns integer v
   v = Get next input`, 'Read()', '7');
    assert.equal(r.statement.output, '7');
    assertSame(r);
  });

test('a function calling another function as a statement works both ways',
  () => {
    const r = bothWays(`Function Hello() returns nothing
   Put "hi\\n" to output

Function Wrap(integer x) returns integer y
   Hello()
   y = x`, 'Wrap(3)');
    assert.equal(r.statement.output, 'hi\n3');
    assertSame(r);
  });

test('runaway recursion gives the friendly error both ways',
  () => {
    const r = bothWays(`Function F(integer x) returns integer y
   y = F(x)`, 'F(1)');
    assert.match(r.statement.errorText, /Maximum call depth exceeded/);
    assert.ok(isCoralError(r.expression.error), `expression path threw a raw JS error: ${r.expression.errorText}`);
    assert.match(r.expression.errorText, /Maximum call depth exceeded/);
  });

test('a function returning a fixed-size array works both ways',
  () => {
    const fn = `Function Make() returns integer array(3) out
   out[0] = 5
   out[1] = 6
   out[2] = 7`;
    const r = runProgram(`${fn}

Function Main() returns nothing
   integer array(?) a
   a = Make()
   Put a[0] to output
   Put a[2] to output`);
    assert.equal(r.errorText, null);
    assert.equal(r.output, '57');
  });

test('calls work in every expression position', async t => {
  const fns = `Function Sq(integer x) returns integer y
   y = x * x

Function IsSmall(integer x) returns integer b
   b = 0
   if x < 3
      b = 1`;
  const run = body => runProgram(`${fns}

Function Main() returns nothing
   integer i
   integer array(5) a
${body.split('\n').map(l => '   ' + l).join('\n')}`);

  await t.test('nested: Sq(Sq(2))', () =>
    assert.equal(run('Put Sq(Sq(2)) to output').output, '16'));
  await t.test('inside a built-in: SquareRoot(Sq(4))', () =>
    assert.equal(run('Put SquareRoot(Sq(4)) with 1 decimal places to output').output, '4.0'));
  await t.test('both sides of an operator, left to right', () =>
    assert.equal(run('Put Sq(2) - Sq(1) to output').output, '3'));
  await t.test('if condition', () =>
    assert.equal(run('if IsSmall(1) == 1\n   Put "small" to output').output, 'small'));
  await t.test('while condition', () =>
    assert.equal(run('i = 0\nwhile IsSmall(i) == 1\n   i = i + 1\nPut i to output').output, '3'));
  await t.test('for condition and update', () =>
    assert.equal(run('for i = 0; i < Sq(2); i = i + Sq(1)\n   Put i to output').output, '0123'));
  await t.test('array index', () =>
    assert.equal(run('a[Sq(2)] = 9\nPut a[Sq(2)] to output').output, '9'));
  await t.test('unary minus and not', () =>
    assert.equal(run('Put -Sq(3) to output\nif not (IsSmall(5) == 1)\n   Put "big" to output').output, '-9big'));
});

test('a function called inside an expression can be stepped into', () => {
  const r = runProgram(program(`Function Double(integer x) returns integer y
   y = x * 2`, 'Double(4) + 1'));
  assert.equal(r.output, '9');
  const parts = r.locs.filter(Boolean).map(l => l.part).filter(Boolean);
  assert.deepEqual(parts, ['entering', 'returning'], 'the step trace should enter and return from Double');
});

test('side effects happen once per call, in order', () => {
  const r = runProgram(`Function Next() returns integer v
   v = Get next input
   Put v to output
   Put " " to output

Function Main() returns nothing
   integer total
   total = Next() + Next() * Next()
   Put total to output`, '2 3 4');
  assert.equal(r.output, '2 3 4 14');
  assert.deepEqual(r.inputsLeft, []);
});
