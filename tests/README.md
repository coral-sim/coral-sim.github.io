# Coral Sim tests

Automated tests for the simulator's language engine (`coral-core.js`) and how the page loads it.

## Running the tests

Install Node 20 or newer once, then from the repo root:

```bash
npm test
```

While fixing a bug, `npm run test:watch` reruns the tests on every save. There's nothing to `npm install`: the suite uses only Node's built-in `node:test` and `node:assert`.

## What's here

| File | What it checks |
|---|---|
| `helpers.js` | `runProgram(code, inputs, {seed})` runs a program the way the Execute button does and returns `{ output, error, errorText, steps, locs, inputsLeft }`. |
| `golden.test.js` | Complete programs with exact output: the 10 programs in `test-cases.md`, every built-in sample in the "Load sample…" menu, and every program in `fixtures/`. |
| `parity.test.js` | A function must behave the same wherever it's called: on its own line, as the whole right-hand side, or inside a larger expression. It must also work in every expression position. |
| `errors.test.js` | The exact error text students see (message, line number and hint), plus repeatable `RandomNumber` output with a fixed seed. |
| `site.test.js` | `index.html` loads `coral-core.js` before `coral.js`, and both `?v=` numbers match. |
| `test-cases.md` | Student-facing worked examples, linked from the main README. `golden.test.js` runs every one, so the expected output shown to students is always correct. |
| `fixtures/` | Extra programs: `name.coral`, optional `name.in`, and `name.out`. Create the folder when you add the first one. |

## How the code is split

- **`coral-core.js`**: the language engine, with no DOM access. It holds the lexer, parser, interpreter, step-by-step executor, syntax highlighting, flowchart builder and samples. The tests load it with `require()`, and the page loads it as `window.CoralCore`.
- **`coral.js`**: the page itself (editor, buttons, variables panel, flowchart view, screen-reader narration). The unit tests don't cover it.

There's **one execution engine**. Every user function call, including one inside an expression such as `total + GradePoints(g)`, runs through `genCall` via `genEvalTyped`, so it can be stepped into and behaves the same everywhere. Keep it that way: `parity.test.js` fails if the paths drift apart.

## Adding tests

> **Never add solutions to student assignments or projects to the repo**, not as fixtures, test cases or examples. The repo and its website are public. Keep those programs in `local/` (gitignored) for manual testing only.

- **A new program with known output:** drop `name.coral`, `name.in` (optional) and `name.out` into `fixtures/`. No code needed. Trailing newlines are ignored when comparing; trailing spaces aren't.
- **A new built-in sample:** add its expected output to `SAMPLE_OUTPUT` in `golden.test.js`. The test fails until you do.
- **A new or reworded error message:** add or update its case in `errors.test.js`.
- **A bug you aren't fixing yet:** write the test for the correct behavior and pass `{ todo: 'why' }` as its second argument. Node reports it without failing the run. When the bug is fixed, delete the `todo` so the test guards the fix.
- **Every bug fix:** add a test that fails before the fix and passes after.
- **When you change `coral-core.js` or `coral.js`:** bump both `?v=` numbers in `index.html` together.

## Not covered yet

In rough priority order:

1. **CI:** a GitHub Actions workflow running `npm test` on every push and pull request. The site deploys straight from `main`, so this is the safety net.
2. **Lexer and parser units:** tricky tokens (`//` inside strings, `.5`, negative literals), operator precedence and `for` headers.
3. **Runtime semantics:** integer division, int and float coercion, `with N decimal places`, and dynamic `.size`.
4. **Step-trace snapshots:** the sequence of highlighted lines and steps students see when stepping through a program.
5. **Flowchart:** `buildFlowchartGraph` shapes and edges, and `wrapText` label wrapping.
6. **Page and accessibility:** screen-reader narration (`describeStep`), the wrong-case keyword hint and the 10,000-line output limit. These live in `coral.js`. Playwright tests could load programs through `?code=…&input=…&autorun`, with `@axe-core/playwright` re-checking WCAG 2.1 AA across the themes.
