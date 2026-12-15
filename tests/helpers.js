'use strict';
// Shared helpers for the Coral Sim test suite.
// Runs programs through coral-core.js the same way the Execute button in
// coral.js does: lex → Parser → genProgram, with inputs split on whitespace.

const fs = require('node:fs');
const path = require('node:path');
const Core = require('../coral-core.js');

const ROOT = path.join(__dirname, '..');

/**
 * Run a Coral program to completion.
 * @param {string} code    Coral source
 * @param {string} inputs  Space-separated inputs, as typed in "Program Inputs"
 * @param {object} [opts]
 * @param {number} [opts.seed]      Fixed RandomNumber seed (default: the app's Date.now() seed)
 * @param {number} [opts.maxSteps]  Safety cap on generator steps (default 2,000,000)
 * @returns {{ output: string, error: object|null, errorText: string|null,
 *             steps: number, locs: object[], inputsLeft: string[] }}
 */
function runProgram(code, inputs = '', opts = {}) {
  const output = [];
  const inputQueue = String(inputs).trim().split(/\s+/).filter(Boolean);
  const locs = [];
  let steps = 0;
  let error = null;

  const realNow = Date.now;
  if (opts.seed !== undefined) Date.now = () => opts.seed; // Interpreter seeds its RNG from Date.now()
  try {
    const ast = new Core.Parser(Core.lex(code)).parse();
    const gen = Core.genProgram(ast, inputQueue, output);
    const maxSteps = opts.maxSteps ?? 2_000_000;
    for (;;) {
      const { value, done } = gen.next();
      if (done) break;
      locs.push(value && value.loc ? { ...value.loc } : null);
      if (++steps > maxSteps) throw new Error(`runProgram: exceeded ${maxSteps} steps`);
    }
  } catch (e) {
    error = e;
  } finally {
    Date.now = realNow;
  }

  return { output: output.join(''), error, errorText: error ? formatError(error) : null,
           steps, locs, inputsLeft: inputQueue };
}

/**
 * The text the Output panel shows for an error (mirrors showError in coral.js,
 * minus keywordCaseHint, which lives in the UI layer).
 */
function formatError(e) {
  if (!e || typeof e !== 'object' || !('name' in e)) return String(e);
  const line = e.line || null;
  const msg = (e.message || String(e)).replace(/^Line \d+:\s*/, '');
  const hint = (e.hint || '').replace(/^Line \d+:\s*/, '');
  return (line ? `Line ${line}: ` : '') + msg + (hint ? '\n' + hint : '');
}

/** True when e is one of the simulator's own student-facing errors (not a raw JS crash). */
function isCoralError(e) {
  return !!e && ['LexError', 'ParseError', 'RuntimeError'].includes(e.name) && !(e instanceof Error);
}

/**
 * Parse tests/test-cases.md into runnable cases.
 * Each "## Test N: Title" section has: a ``` code block, "**Inputs:** `…`",
 * and "**Expected output:**" followed by a ``` block.
 */
function loadDocCases(file = path.join(__dirname, 'test-cases.md')) {
  const md = fs.readFileSync(file, 'utf8');
  const sections = md.split(/^## /m).slice(1);
  return sections.map(sec => {
    const title = sec.split('\n', 1)[0].trim();
    const blocks = [...sec.matchAll(/^```[^\n]*\n([\s\S]*?)^```/gm)].map(m => m[1]);
    const inputs = (sec.match(/\*\*Inputs:\*\*\s*`([^`]*)`/) || [])[1];
    const expIdx = sec.indexOf('**Expected output:**');
    const expected = expIdx === -1 ? undefined
      : (sec.slice(expIdx).match(/^```[^\n]*\n([\s\S]*?)^```/m) || [])[1];
    return { title, code: blocks[0], inputs, expected };
  });
}

/** Load fixture triples from tests/fixtures: name.coral, name.in (optional), name.out */
function loadFixtures(dir = path.join(__dirname, 'fixtures')) {
  if (!fs.existsSync(dir)) return [];
  return fs.readdirSync(dir).filter(f => f.endsWith('.coral')).sort().map(f => {
    const base = path.join(dir, f.slice(0, -'.coral'.length));
    const read = ext => fs.existsSync(base + ext) ? fs.readFileSync(base + ext, 'utf8') : undefined;
    return { name: f, code: read('.coral'), inputs: read('.in') ?? '', expected: read('.out') };
  });
}

/**
 * Drop trailing newlines. They're invisible in the Output panel, and a markdown or
 * fixture block can't show whether the program printed a final "\n". Trailing
 * spaces are kept: those are real output (e.g. Bubble Sort's "12 22 25 34 64 ").
 */
function trimTrailingNewlines(s) { return String(s).replace(/\n+$/, ''); }

module.exports = { Core, ROOT, runProgram, formatError, isCoralError, loadDocCases, loadFixtures, trimTrailingNewlines };
