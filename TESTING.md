# Coral Sim — Testing Review & Plan

_Reviewed 2026-12-14. A review of how the simulator is tested today and a plan for testing it reliably as changes land._

## 1. Current state

| Area | What exists today |
|---|---|
| Automated tests | **None.** No test runner, no `package.json`, no CI workflow. |
| `tests/test-cases.md` | 10 well-written programs with inputs and expected output. They're run **by hand**: paste into the editor, press Execute. |
| `local/` (gitignored; was `tests/`) | A WCAG audit, `example3.txt` and `coral-tik-tac-toe.txt`. Useful fixtures, but not in version control. |
| Tooling | `.claude/launch.json` serves the page with `python3 -m http.server 8080`. Node is not installed on this machine. |
| Code shape | All of `coral.js` (3,805 lines) is one IIFE with no exports, so nothing inside it can be imported by a test. |

### Why `coral.js` is easy to test once it's split
The file is already arranged in clean layers:

| Section | Lines | DOM-free? |
|---|---|---|
| 1 Lexer (`lex`) | 1–193 | ✅ |
| 2 Parser (`Parser`) | 194–812 | ✅ |
| 3 Runtime types (`CoralArray`, `Scope`, `formatValue`) | 813–902 | ✅ |
| 4 Interpreter (`Interpreter`, `_execSync`) | 903–1132 | ✅ |
| 5 Generator executor (`genProgram`, `genExec`, `genCall`) | 1133–1382 | ✅ |
| 6 Syntax highlighting (`highlightSource`, `lexLine`) | 1383–1534 | ✅ (returns HTML strings) |
| 7 Flowchart (`buildFlowchartGraph`, layout, `renderFlowchartSVG`, `wrapText`) | 1535–2169 | ✅ (returns data and SVG strings) |
| 8 `SAMPLES` | 2170–2216 | ✅ |
| 9 UI controller (`describeStep`, rendering, themes, autosave) | 2217–end | ❌ needs a DOM |

About 2,200 lines (sections 1–8) are plain logic that can be unit tested with no browser.

---

## 2. A risk the tests should cover first: two execution engines

User functions run in **two different code paths**:

- **`genCall`** (the step-by-step generator) runs when a call is a whole statement (`Foo(x)`) or the entire right-hand side (`x = Foo(a)`). See `coral.js:1195`.
- **`Interpreter.evalCall` → `_execSync`** runs when the call sits **inside an expression**, e.g. `total = total + GradePoints(grade)` (`tests/test-cases.md` Test 7) or `if IsEven(n)`.

From reading the code, the two paths already disagree:

1. **`_execSync` handles only** `Assign`, `ArrayAssign`, `SizeAssign`, `If`, `While` and `For` (`coral.js:1074–1128`). It has no case for `Put`, `Input`, `ArrayInput`, `SizeInput` or `ExprStmt`, and no `default` that throws. So a function called inside an expression would most likely **skip its output, input reads and nested statement calls without any error**.
2. **No recursion limit in the sync path.** `genCall` stops at depth 500 with a student-friendly message (`:1309`). `evalCall` has no limit, so deep recursion would end in a raw JS stack-overflow error.
3. **Return arrays are built differently.** The sync path uses `new CoralArray(fn.returnArraySize ?? null, …)` (`:1050`). `genCall` uses `new CoralArray(null, …)` (`:1328`).
4. **Local variables are declared differently.** The sync path pre-declares them with `_declareVars`. The generator declares each one when it reaches its `VarDecl`.

None of these has been confirmed by running a program, so each should become a failing or passing test before anyone changes the code. A **parity test** that runs every program both ways (as a whole statement and wrapped in an expression) would catch any future drift between the engines.

---

## 3. Recommendations, in priority order

### Step 1: Make the core importable (small refactor, no behavior change)
- Move sections 1–8 into `coral-core.js`, which exposes one object, e.g. `window.CoralCore = { lex, Parser, Interpreter, genProgram, CoralArray, Scope, formatValue, highlightSource, buildFlowchartGraph, wrapText, SAMPLES, … }`, and also sets `module.exports` when that exists.
- `coral.js` keeps section 9 and reads from `CoralCore`. `index.html` gains one `<script>` tag before `coral.js?v=…`.
- The site stays a static page with no build step, so GitHub Pages hosting is unaffected.

### Step 2: Add a test runner
- **Decided: Node's built-in `node:test` + `node:assert/strict`, with no dependencies.** A small `package.json` provides `"test": "node --test tests/"` (add `--watch` while fixing bugs). Node 20+ must be installed first (`brew install node`). It isn't on this machine yet.
- `coral-core.js` ends with `if (typeof module !== 'undefined') module.exports = CoralCore; else window.CoralCore = CoralCore;` so the same file serves the browser and the tests.
- Test files would look nearly the same under Vitest, so moving to it later stays cheap if you want coverage reports or snapshots.
- **Folder layout (decided):**
  - ✅ The old folder is now **`local/`** (gitignored via `local/*`) and holds manual tests, audits and notes or context for Claude.
  - **`tests/`** (already created, empty, tracked) becomes the committed automated test folder (`tests/*.test.js`, `tests/helpers.js`, `tests/fixtures/`).
  - Copy `example3.txt` and `coral-tik-tac-toe.txt` from `local/` into `tests/fixtures/` (with `.in`/`.out` files) so CI can use them. Originals stay in `local/`.

### Step 3: Write a `runProgram(code, inputs, {seed})` helper first
It parses, drains `genProgram` to completion, and returns `{ output, error, steps, finalVars }`. Almost every test is then one line. Seeding (`interp.seedRng`) keeps `RandomNumber` tests deterministic. Today the RNG seeds from `Date.now()` (`:908`).

### Step 4: Test suites to write (most valuable first)

| # | Suite | What it checks |
|---|---|---|
| A | **Golden programs** | `tests/test-cases-doc.test.js` parses `tests/test-cases.md` (code block → **Inputs:** → **Expected output:**), runs all 10 programs and checks the exact output, so the doc students read is guaranteed accurate. Also covers every entry in `SAMPLES`. Other cases (edge cases, `example3.txt`, tic-tac-toe) go in `tests/fixtures/*.coral` + `*.in` + `*.out`, so new cases need no code. |
| B | **Engine parity** | Section 2 above: the same function called as a statement and inside an expression must give the same output, inputs consumed and errors. |
| C | **Error messages** | Students see these messages, so pin the message, line number and hint for indentation errors (multiple of 3, tabs), misspelled keyword case (`keywordCaseHint`), undeclared variable, array out of bounds, no more inputs, invalid input, infinite loop (100,000 guard), recursion depth, `RandomNumber` bounds and missing `Main`. |
| D | **Lexer / parser units** | Token streams for tricky lines (`//` inside strings, `"\n"`, floats like `.5`, negative literals), operator precedence (`and`/`or`/`not`, `%`), `elseif` chains, `for` header parsing, `array(?)` and `.size`. |
| E | **Runtime semantics** | Integer division truncation, int ↔ float coercion on assignment, `with N decimal places` formatting (`formatValue`), array pass-by-reference, dynamic `.size` resizing. |
| F | **Step trace snapshots** | The sequence of `loc` values (`line`, `part: entering/returning/forCond`) the generator yields for a few programs. This protects the stepping and highlighting experience, which output-only tests can't see. |
| G | **Flowchart** | `buildFlowchartGraph` node and edge counts and shapes for if/while/for/functions, plus `wrapText` / `labelUnits` cases (the recent "Flowchart fix" commit is the kind of regression this would catch). |
| H | **Screen-reader text** | `describeStep`, `describeOutput` and `spokenValue` produce the a11y narration that recent commits keep refining. Snapshot those strings once they're moved to the core, or test them through the browser suite (step 5). |

### Step 5: Browser smoke tests (later, optional)
The app already supports `?code=…&input=…&autorun` (`loadUrlParams`, `:3759`), so a short Playwright script can load each golden program by URL and read `#output`. Add `@axe-core/playwright` to re-check the WCAG 2.1 AA audit automatically on each theme (9 themes × 4 text sizes). Do this only after steps 1–4.

### Step 6: CI on GitHub
Add `.github/workflows/test.yml` to run `npm test` (and later Playwright) on every push and PR to `main` in `coral-sim/coral-sim.github.io`. Because the site deploys straight from `main`, use a branch and PR for changes so tests run before anything goes live.

### Step 7: Working habits
- **Every bug fix gets a failing test first.** Add a fixture that reproduces it, then fix the code.
- ✅ `test-cases.md` now lives at **`tests/test-cases.md`**, and the link at `README.md:199` is updated. Suite A will test it directly, so it's never duplicated.
- Bump `coral.js?v=` (and the new `coral-core.js?v=`) together. A test can check that the two numbers match.

---

## 4. Suggested first milestone (about 1 session)
0. ✅ Move `test-cases.md` into `tests/` and fix the README link (done).
1. Split out `coral-core.js` (step 1), then confirm the page behaves the same in the browser pane.
2. Add `package.json`, the `runProgram` helper and suites **A + B + C**.
3. Run the tests. Any failures from section 2 become the first bug-fix list.

## 5. How to verify the milestone
- `npm test` passes for the golden fixtures. Parity tests show whether the section 2 issues are real.
- Serve with the existing "Static File Server" launch config. Load a sample, then use Execute, Step and Instant. Check the console for errors and the flowchart tab for regressions.
