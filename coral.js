(function () {
'use strict';

/* The language engine (sections 1–8) lives in coral-core.js, which must load first. */
const {
  TK, KEYWORDS, LexError, lex, findInlineComment, ParseError, SOFT_KW_AS_NAME, RESERVED_JS_NAMES, validateIdentifier, Parser, RuntimeError, CoralArray, Scope, formatValue, Interpreter, genBlock, genExec, genCall, genProgram, escHtml, HL_CLASS, highlightSource, lexLine, FC, FC_TIERS, newNodeId, exprText, buildFlowchartGraph, _computeNodeH, _firstBodyH, _placeNode, _placeNodeAt, _placeBlock, _placeStmt, FC_CHAR_W, _textBlock, _requiredWidth, _fitColumns, _markFirstForwardEdgeSides, renderFlowchartSVG, labelUnits, wrapText, SAMPLES,
} = window.CoralCore;

/* ============================================================
   SECTION 9 — UI CONTROLLER
   ============================================================ */

// DOM refs
const editor         = document.getElementById('code-editor');
const overlay        = document.getElementById('highlight-overlay');
const gutter         = document.getElementById('gutter');
const activeLineDiv  = document.getElementById('active-line-highlight');
const inputTextarea  = document.getElementById('input-textarea');
const outputEl       = document.getElementById('output');
const varsSections   = document.getElementById('vars-sections');
const varsFnName     = document.getElementById('vars-fn-name');
const statusBar      = document.getElementById('status-bar');
const statusState    = document.getElementById('status-state');
const statusDetail   = document.getElementById('status-detail');
const statusStep     = document.getElementById('status-step');
const btnExecuteEdit = document.getElementById('btn-execute-edit');
const btnStep        = document.getElementById('btn-step');
const btnRestart     = document.getElementById('btn-restart');
const btnRunPause    = document.getElementById('btn-run-pause');
const speedSlider    = document.getElementById('speed-slider');
const btnInstant     = document.getElementById('btn-instant');
const sampleSelect   = document.getElementById('sample-select');
const btnHelp        = document.getElementById('btn-help');
const themeSelect    = document.getElementById('theme-select');
const textSizeSelect = document.getElementById('text-size-select');
const helpModal      = document.getElementById('help-modal');
const btnHelpClose   = document.getElementById('btn-help-close');
const btnClearOutput  = document.getElementById('btn-clear-output');
const errorAnnounce   = document.getElementById('error-announce');
const stepAnnounce    = document.getElementById('step-announce');
const urlBanner      = document.getElementById('url-banner');
const btnUrlClose     = document.getElementById('btn-url-banner-close');
const editorKeyboardHint = document.getElementById('editor-keyboard-hint');
const editorPosVisible   = document.getElementById('editor-pos-visible');
const panelCode      = document.getElementById('panel-code');
const panelFlowchart = document.getElementById('panel-flowchart');
const tabCode        = document.getElementById('tab-code');
const tabFlowchart   = document.getElementById('tab-flowchart');
const flowchartSvg   = document.getElementById('flowchart-svg');
const chartRoot      = document.getElementById('chart-root');
const fcPlaceholder  = document.getElementById('flowchart-placeholder');
const fcViewport     = document.getElementById('flowchart-viewport');
const btnFit         = document.getElementById('btn-fit');
const btnZoomIn      = document.getElementById('btn-zoom-in');
const btnZoomOut     = document.getElementById('btn-zoom-out');

// State
// ERROR: the program stopped on a runtime error (not "Complete", which would
// tell students it ran successfully) (WCAG 3.3.1 / 4.1.3)
const STATE = { EDIT:'EDIT', READY:'READY', RUNNING:'RUNNING', PAUSED:'PAUSED', COMPLETE:'COMPLETE', ERROR:'ERROR' };
let state = STATE.EDIT;
let currentGenerator = null;
let genOutput = [];
let genInputQueue = [];
let ast = null;
let flowchartGraph = null;
let lineToNodeId = new Map();
let forCondMap   = new Map();
let forUpdateMap = new Map();
let stepIndex = 0;
let lastStepLine = null;
let lastStepPart = null; // for-loop part of the current step, so the Flowchart tab can re-highlight it
let runTimer = null;
let outputLineCount = 0;
let currentOutputLine = null;
let prevVarSnapshot = new Map(); // previous values for the frame being rendered (flash + announcements)
let frameSnapshots = new WeakMap(); // call-stack frame → its last snapshot, so Main's values survive a function call
let fcScale = 1, fcTx = 0, fcTy = 0;
let fcPanActive = false, fcPanStartX = 0, fcPanStartY = 0, fcPanStartTx = 0, fcPanStartTy = 0;
let activeTab = 'code';
let announceTimer = null;
let logSilenceTimer = null;
let pendingDecision = null; // decision line from the previous step, resolved true/false on the next step
let stepDepth = 1;          // call-stack depth at the previous step ("Back in Main" when it drops)

// ── Screen-reader announcements ──
// Polite announcement (WCAG 4.1.3). Clear first so identical consecutive
// messages (e.g. two steps on the same line) are re-announced.
// setTimeout (not rAF) so it still fires when the tab isn't being painted.
function announce(text) {
  clearTimeout(announceTimer);
  stepAnnounce.textContent = '';
  announceTimer = setTimeout(() => { stepAnnounce.textContent = text; }, 50);
}

// Runs fn with the Output log's live announcements switched off, for content that
// is already spoken another way (step messages, #error-announce), so screen
// readers hear it once instead of two polite regions competing.
function withLogSilenced(fn) {
  clearTimeout(logSilenceTimer);
  outputEl.setAttribute('aria-live', 'off');
  try { fn(); }
  finally { logSilenceTimer = setTimeout(() => outputEl.setAttribute('aria-live', 'polite'), 100); }
}

// ── State machine ──
function setState(newState) {
  const focusedBefore = document.activeElement;
  state = newState;
  const isEdit     = state === STATE.EDIT;
  const isRunning  = state === STATE.RUNNING;
  const isPaused   = state === STATE.PAUSED;
  const isReady    = state === STATE.READY;
  const isComplete = state === STATE.COMPLETE || state === STATE.ERROR; // finished, either way
  const inExec     = !isEdit;

  btnExecuteEdit.textContent = isEdit ? 'Execute' : 'Edit';
  // Names start with the visible word so "Click Edit" works by voice (WCAG 2.5.3)
  btnExecuteEdit.setAttribute('aria-label', isEdit ? 'Execute program' : 'Edit: return to edit mode');

  btnStep.disabled = !(isReady || isPaused);
  btnRestart.disabled = isEdit;
  btnRunPause.disabled = isEdit || isComplete;
  // Label change alone conveys the state; no aria-pressed (it made screen readers
  // say "Pause execution, toggle button, pressed") (WCAG 4.1.2)
  btnRunPause.textContent = isRunning ? 'Pause' : 'Run';
  btnRunPause.classList.toggle('is-running', isRunning);
  btnRunPause.setAttribute('aria-label', isRunning ? 'Pause execution' : 'Run program');
  btnInstant.disabled = !(isReady || isPaused);

  speedSlider.disabled = isEdit || isComplete;
  editor.readOnly = inExec;
  inputTextarea.readOnly = inExec;
  sampleSelect.disabled = inExec;
  // Explain why the sample menu is greyed out (tooltip + screen-reader description)
  const sampleHint = inExec ? 'Press Edit to load a different sample.' : '';
  sampleSelect.title = sampleHint;
  document.getElementById('sample-select-hint').textContent = sampleHint;
  // While running, the editor is read-only and Tab leaves it normally
  editorKeyboardHint.textContent = inExec
    ? 'Read-only while the program runs · Tab moves to the next control · Press Edit to change code'
    : 'Tab indents · Shift+Tab outdents · Esc then Tab leaves the editor';

  // Status bar state class
  statusBar.className = 'state-' + state.toLowerCase();
  const labels = { EDIT:'Edit Mode', READY:'Ready', RUNNING:'Running', PAUSED:'Paused', COMPLETE:'Complete',
                   ERROR:'Stopped: error' };
  statusState.textContent = labels[state] || state;

  if (isEdit) {
    statusDetail.textContent = '';
    statusStep.textContent = '';
    clearActiveLineHighlight();
  }

  updateSpeedAriaText();

  // If the control that had focus just became disabled (e.g. Step at the end of a
  // program), the browser drops focus to <body>. Move it somewhere useful (WCAG 2.4.3).
  if (focusedBefore && focusedBefore !== document.body && focusedBefore.disabled) {
    const target = isComplete ? btnRestart
                 : isEdit     ? btnExecuteEdit
                 : !btnStep.disabled ? btnStep : btnExecuteEdit;
    target.focus();
  }
}

// Run speed: 9 slider positions on a log scale from 8 s per step (slow enough for
// a screen reader to finish each step message) to 0.1 s (fast-forwarding in lecture)
const SPEED_SLOWEST_MS = 8000;
const SPEED_FASTEST_MS = 100;
// At or above this step time, Run speaks the full step message; faster, it speaks
// only output, errors and completion (full messages would pile up) (WCAG 4.1.3)
const FULL_MESSAGE_MS = 6000;
// Below this step time, changed values aren't flashed (keeps flashes under 3 per second, WCAG 2.3.1)
const NO_FLASH_MS = 350;

function currentSpeedMs() {
  const pos = Number(speedSlider.value);
  const min = Number(speedSlider.min), max = Number(speedSlider.max);
  return Math.round(SPEED_SLOWEST_MS *
    Math.pow(SPEED_FASTEST_MS / SPEED_SLOWEST_MS, (pos - min) / (max - min)));
}

// While running fast, step messages are skipped and variable flashes turned off
function isFastRun() {
  return state === STATE.RUNNING && currentSpeedMs() < FULL_MESSAGE_MS;
}

function updateSpeedAriaText() {
  const ms = currentSpeedMs();
  const secs = Number((ms / 1000).toFixed(ms < 1000 ? 2 : 1));
  const spoken = ms >= FULL_MESSAGE_MS ? 'reads every step' : 'reads output only until paused';
  speedSlider.setAttribute('aria-valuenow', speedSlider.value);
  speedSlider.setAttribute('aria-valuetext', `Step every ${secs} seconds, ${spoken}`);
}

// ── Execute / Edit ──
btnExecuteEdit.addEventListener('click', () => {
  if (state !== STATE.EDIT) {
    exitToEdit();
    return;
  }

  const src = editor.value;
  if (!src.trim()) {
    showError({ message:'Nothing to run — write some Coral code first.', line: null });
    return;
  }

  let tokens, parsedAst;
  try {
    tokens = lex(src);
    parsedAst = new Parser(tokens).parse();
  } catch(e) {
    // Show only the current error — old errors from earlier attempts piled up here
    clearOutput();
    setFlowchartUnavailable(e.line
      ? `Fix the error on line ${e.line} (shown in Output), then press Execute again.`
      : 'Fix the error shown in Output, then press Execute again.');
    showError(e);
    return;
  }

  ast = parsedAst;
  genOutput = [];
  outputLineCount = 0;
  currentOutputLine = null;
  clearOutput();
  clearVars();

  genInputQueue = inputTextarea.value.trim().split(/\s+/).filter(Boolean);
  stepIndex = 0;
  currentGenerator = genProgram(ast, genInputQueue, genOutput);

  // Build flowchart graph if no user functions
  if (!ast.hasFunctions) {
    try {
      flowchartGraph = buildFlowchartGraph(ast);
      lineToNodeId   = flowchartGraph.lineToNodeId;
      forCondMap     = flowchartGraph.forCondMap;
      forUpdateMap   = flowchartGraph.forUpdateMap;
      fcPlaceholder.style.display = 'none';
    } catch(e) {
      // Never fail silently: tell the student, and log details for the instructor
      console.error('Flowchart layout failed:', e);
      flowchartGraph = null;
      lineToNodeId = new Map();
      forCondMap   = new Map();
      forUpdateMap = new Map();
      setFlowchartUnavailable("The flowchart couldn't be drawn for this program. " +
        'Your program still runs; use the Code tab to follow it.');
    }
  } else {
    flowchartGraph = null;
    lineToNodeId = new Map();
    forCondMap   = new Map();
    forUpdateMap = new Map();
    setFlowchartUnavailable('Flowchart not available for programs with user-defined functions.');
  }

  if (activeTab === 'flowchart') renderFlowchart(null);

  setState(STATE.READY);
});

// ── Restart ──
btnRestart.addEventListener('click', () => {
  if (!ast) return;
  if (runTimer) { clearInterval(runTimer); runTimer = null; }
  genOutput = [];
  outputLineCount = 0;
  currentOutputLine = null;
  clearOutput();
  clearVars();
  clearActiveLineHighlight();
  if (activeTab === 'flowchart') renderFlowchart(null);

  genInputQueue = inputTextarea.value.trim().split(/\s+/).filter(Boolean);
  stepIndex = 0;
  currentGenerator = genProgram(ast, genInputQueue, genOutput);
  setState(STATE.READY);
});

function exitToEdit() {
  if (runTimer) { clearInterval(runTimer); runTimer = null; }
  currentGenerator = null;
  genOutput = [];
  genInputQueue = [];
  stepIndex = 0;
  lastStepLine = null;
  ast = null;
  flowchartGraph = null;
  lineToNodeId = new Map();
  forCondMap   = new Map();
  forUpdateMap = new Map();
  clearOutput();
  clearVars();
  clearFlowchart();
  clearActiveLineHighlight();
  setState(STATE.EDIT);
}

// ── Step forward ──
btnStep.addEventListener('click', advanceOneStep);

function advanceOneStep() {
  if (!currentGenerator) return;
  try {
    const { value, done } = currentGenerator.next();
    // Output from this step is spoken as part of the step message, so keep the
    // Output log quiet while adding it (one announcement, not two competing ones)
    const produced = genOutput.join('');
    withLogSilenced(flushOutput);
    if (done) {
      finishExecution(produced);
      return;
    }
    if (value) applyStep(value, produced);
    if (state !== STATE.RUNNING) setState(STATE.PAUSED);
  } catch(e) {
    if (runTimer) { clearInterval(runTimer); runTimer = null; }
    takeRunOutput(); // the error is spoken instead; the output stays in the log
    withLogSilenced(flushOutput);
    showError(e);
    setState(STATE.ERROR);
  }
}

// ── Fast-run speech ──
// While Run is faster than FULL_MESSAGE_MS, only program output is spoken,
// gathered up and read at most every 1.5 s so messages don't pile up.
let runOutputBuffer = '';
let runOutputTimer = null;
let lastStepMessage = ''; // full message for the current step, spoken on Pause

function queueRunOutput(text) {
  runOutputBuffer += text;
  if (!runOutputTimer) runOutputTimer = setTimeout(speakRunOutput, 1500);
}

function speakRunOutput() {
  const text = takeRunOutput();
  if (text) announce(`Output: ${describeOutput(text)}.`);
}

// Returns output not yet spoken and clears it
function takeRunOutput() {
  clearTimeout(runOutputTimer);
  runOutputTimer = null;
  const text = runOutputBuffer;
  runOutputBuffer = '';
  return text;
}

function applyStep(yieldValue, produced) {
  const { loc, scope, callStack } = yieldValue;
  if (loc) {
    lastStepLine = loc.line;
    lastStepPart = loc.part || null;
    highlightEditorLine(loc.line);
    syncFlowchartHighlight(loc.line, loc.part);
  } else {
    clearActiveLineHighlight();
  }
  const varChanges = renderVarsTable(callStack) || [];
  stepIndex++;
  statusStep.textContent = `Step ${stepIndex}`;

  // Show which function is currently executing in the status bar detail
  if (callStack && callStack.length > 1) {
    const frame = callStack[callStack.length - 1];
    if (loc && loc.part === 'returning') {
      statusDetail.textContent = `returning from ${frame.label}`;
    } else {
      statusDetail.textContent = `in ${frame.label}`;
    }
  } else {
    statusDetail.textContent = '';
  }

  const depth = callStack ? callStack.length : 1;
  if (isFastRun()) {
    // Output only; the step message is kept (without output, which is queued) for Pause
    lastStepMessage = describeStep(loc, varChanges, '', callStack);
    if (produced) queueRunOutput(produced);
  } else {
    lastStepMessage = describeStep(loc, varChanges, produced, callStack);
    announce(lastStepMessage);
  }
}

// Builds the screen-reader text for one step, e.g.
// "Step 8. i < 5 is true. Output: 0. i is now 1. Line 3: Put i to output"
// Everything before "Line N" is the result of the previous line; the highlighted
// line is the one about to run (same as the visual display).
const FOR_PART_TEXT = { forInit: 'setup', forCond: 'condition', forUpdate: 'update' };

function srcLine(lineNum) {
  return (editor.value.split('\n')[lineNum - 1] || '').trim();
}

// "for i = 0; i < 5; i = i + 1" → { forInit:'i = 0', forCond:'i < 5', forUpdate:'i = i + 1' }
function parseForHeader(code) {
  const m = /^for\s+(.*)$/.exec(code);
  if (!m) return null;
  const [forInit, forCond, forUpdate] = m[1].split(';').map(s => s.trim());
  return { forInit, forCond, forUpdate };
}

// Last line number of the indented block that belongs to lineNum (Coral blocks are
// defined by indentation), or lineNum itself if it has no block.
function blockEnd(lineNum) {
  const lines = editor.value.split('\n');
  const indentOf = s => s.match(/^ */)[0].length;
  const base = indentOf(lines[lineNum - 1] || '');
  let end = lineNum;
  for (let k = lineNum; k < lines.length; k++) {
    if (!lines[k].trim()) continue;
    if (indentOf(lines[k]) <= base) break;
    end = k + 1;
  }
  return end;
}

// Is the line about to run a decision? (if / elseif / while / for condition)
function decisionAt(loc, depth) {
  if (!loc || !loc.line) return null;
  const code = srcLine(loc.line);
  if (loc.part === 'forCond') {
    const p = parseForHeader(code);
    return p ? { line: loc.line, cond: p.forCond, depth } : null;
  }
  if (loc.part) return null;
  const m = /^(?:if|elseif|while)\s+(.*)$/.exec(code);
  return m ? { line: loc.line, cond: m[1], depth } : null;
}

// The decision from the previous step was true if execution moved into its block.
// If the condition called a function (we're deeper in the call stack), wait.
function resolveDecision(loc, depth) {
  const d = pendingDecision;
  if (!d || depth > d.depth) return '';
  pendingDecision = null;
  const wentIn = !!(loc && depth === d.depth && loc.line > d.line && loc.line <= blockEnd(d.line));
  return `${d.cond} is ${wentIn ? 'true' : 'false'}.`;
}

// Spoken form of program output: makes newlines and spaces audible, including
// spaces at the start or end, which screen readers otherwise skip
function describeOutput(text) {
  if (/^\n+$/.test(text)) return text.length === 1 ? 'new line' : `${text.length} new lines`;
  if (/^ +$/.test(text))  return text.length === 1 ? 'a space' : `${text.length} spaces`;
  const spaces = n => n === 1 ? 'a space' : `${n} spaces`;
  const lead  = text.match(/^ */)[0].length;
  const trail = text.match(/ *$/)[0].length;
  const notes = [];
  if (lead)  notes.push(`starts with ${spaces(lead)}`);
  if (trail) notes.push(`ends with ${spaces(trail)}`);
  const body = text.replace(/\n/g, ' (new line) ').replace(/\s+/g, ' ').trim();
  return notes.length ? `${body} (${notes.join(', ')})` : body;
}

// ── Function calls in step messages ──
const article = type => /^[aeiou]/.test(type) ? 'an' : 'a';

function spokenValue(val, type) {
  return type === 'float' ? formatValue(val, 'float', null) : String(Math.trunc(Number(val)));
}

// Entering a function: explains each part of its header in plain words, e.g.
// "Parameter n is an integer, set to 3. result is an integer that starts at 0.
//  Its value is returned when Factorial ends."
function describeFunctionEntry(frame) {
  const fn = frame.fn;
  const parts = fn.params.map(p => {
    const val = frame.scope.get(p.name);
    if (p.isArray) {
      return val.size === 0
        ? `Parameter ${p.name} is ${article(p.ptype)} ${p.ptype} array, empty`
        : `Parameter ${p.name} is ${article(p.ptype)} ${p.ptype} array with ${val.size} element${val.size === 1 ? '' : 's'}`;
    }
    return `Parameter ${p.name} is ${article(p.ptype)} ${p.ptype}, set to ${spokenValue(val, p.ptype)}`;
  });
  if (!fn.params.length) parts.push(`${fn.name} has no parameters`);
  if (!fn.returnVar) {
    parts.push(`${fn.name} returns nothing`);
  } else if (fn.returnIsArray) {
    parts.push(`${fn.returnVar} is ${article(fn.returnType)} ${fn.returnType} array. ` +
               `Its contents are returned when ${fn.name} ends`);
  } else {
    const start = spokenValue(frame.scope.get(fn.returnVar), fn.returnType);
    parts.push(`${fn.returnVar} is ${article(fn.returnType)} ${fn.returnType} that starts at ${start}. ` +
               `Its value is returned when ${fn.name} ends`);
  }
  return parts.join('. ') + '.';
}

// Leaving a function: only the value goes back to the caller, never the name of
// the return variable, e.g. "Factorial returns 6 to Main."
function describeFunctionReturn(frame, callerLabel) {
  const fn = frame.fn;
  if (!fn.returnVar) return `${fn.name} is complete. Nothing is returned to ${callerLabel}.`;
  const rv = frame.scope.get(fn.returnVar);
  if (fn.returnIsArray) {
    return `${fn.name} returns ${article(fn.returnType)} ${fn.returnType} array with ` +
           `${rv.size} element${rv.size === 1 ? '' : 's'} to ${callerLabel}.`;
  }
  return `${fn.name} returns ${spokenValue(rv, fn.returnType)} to ${callerLabel}.`;
}

function describeStep(loc, varChanges, produced, callStack) {
  const depth = callStack ? callStack.length : 1;
  const frame = callStack ? callStack[depth - 1] : null;
  let msg = `Step ${stepIndex}.`;

  // Moved back out of a function (said once, not on every step)
  if (depth < stepDepth && frame) msg += ` Back in ${frame.label}.`;
  stepDepth = depth;

  if (loc && loc.part === 'entering' && frame && frame.fn) {
    msg += ` Entered ${frame.label}. Line ${loc.line}: ${srcLine(loc.line)}. ${describeFunctionEntry(frame)}`;
    pendingDecision = pendingDecision && depth > pendingDecision.depth ? pendingDecision : null;
    return msg;
  }

  const outcome = resolveDecision(loc, depth);
  if (outcome) msg += ' ' + outcome;
  if (produced) msg += ` Output: ${describeOutput(produced)}.`;
  const MAX_CHANGES = 4;
  if (varChanges.length) {
    msg += ' ' + varChanges.slice(0, MAX_CHANGES).join('. ') + '.';
    if (varChanges.length > MAX_CHANGES) {
      msg += ` And ${varChanges.length - MAX_CHANGES} more changes in the Variables panel.`;
    }
  }
  if (loc && loc.line) {
    const code = srcLine(loc.line);
    const forParts = FOR_PART_TEXT[loc.part] && parseForHeader(code);
    if (forParts) {
      // Read only the part of the for header that is running (matches the flowchart node)
      msg += ` Line ${loc.line}, loop ${FOR_PART_TEXT[loc.part]}: ${forParts[loc.part]}`;
    } else if (loc.part === 'returning' && frame && frame.fn) {
      const caller = callStack[depth - 2];
      msg += ` Line ${loc.line}. ${describeFunctionReturn(frame, caller ? caller.label : 'the caller')}`;
    } else {
      msg += ` Line ${loc.line}`;
      msg += code ? `: ${code}` : '.';
    }
  } else {
    msg += ' Reached the end of the program.';
  }
  pendingDecision = decisionAt(loc, depth);
  return msg;
}

// produced: output from the final step when finishing via Step/Run (spoken in the
// step message); undefined when finishing via Instant (the Output log speaks it).
function finishExecution(produced) {
  clearActiveLineHighlight();
  statusDetail.textContent = '';
  setState(STATE.COMPLETE);
  if (runTimer) { clearInterval(runTimer); runTimer = null; }
  // Highlight the End node in the flowchart so students know execution is done
  if (flowchartGraph && activeTab === 'flowchart') {
    renderFlowchart(flowchartGraph.endId);
  }
  const done = document.createElement('div');
  done.className = 'out-warn';
  done.textContent = '— Program complete —';
  if (produced === undefined) {
    outputEl.appendChild(done);
  } else {
    withLogSilenced(() => outputEl.appendChild(done));
    const outcome = resolveDecision(null, 1);
    const spoken = takeRunOutput() + produced; // output a fast Run hadn't spoken yet
    announce((outcome ? outcome + ' ' : '') +
      (spoken ? `Output: ${describeOutput(spoken)}. ` : '') + 'Program complete.');
  }
  outputEl.scrollTop = outputEl.scrollHeight;
}

// ── Run / Pause ──
btnRunPause.addEventListener('click', () => {
  if (state === STATE.RUNNING) {
    const wasFast = isFastRun();
    clearInterval(runTimer); runTimer = null;
    setState(STATE.PAUSED);
    // A fast Run only spoke output, so say where it stopped
    if (wasFast) {
      const pending = takeRunOutput();
      announce((pending ? `Output: ${describeOutput(pending)}. ` : '') + 'Paused. ' + lastStepMessage);
    }
  } else {
    setState(STATE.RUNNING);
    runTimer = setInterval(advanceOneStep, currentSpeedMs());
  }
});

speedSlider.addEventListener('input', () => {
  updateSpeedAriaText();
  if (state === STATE.RUNNING && runTimer) {
    clearInterval(runTimer);
    runTimer = setInterval(advanceOneStep, currentSpeedMs());
  }
});

// ── Instant ──
btnInstant.addEventListener('click', () => {
  if (!currentGenerator) return;
  if (runTimer) { clearInterval(runTimer); runTimer = null; }
  takeRunOutput();
  // The Variables panel is drawn once at the end, not on every step: redrawing it
  // 100,000 times froze the page for seconds on long loops
  let lastCallStack = null;
  try {
    while (true) {
      const { value, done } = currentGenerator.next();
      if (genOutput.length) flushOutput();
      if (value && value.callStack) lastCallStack = value.callStack;
      if (done) {
        if (lastCallStack) renderVarsTable(lastCallStack);
        finishExecution();
        return;
      }
    }
  } catch(e) {
    flushOutput();
    if (lastCallStack) renderVarsTable(lastCallStack);
    showError(e);
    setState(STATE.ERROR);
  }
});

// ── Output ──
function flushOutput() {
  for (const fragment of genOutput) appendOutputFragment(fragment);
  genOutput.length = 0;
}

function appendOutputFragment(text) {
  const OUTPUT_LINE_LIMIT = 10000;
  for (const ch of text) {
    if (ch === '\n') {
      // If currentOutputLine is already null, this is a consecutive newline
      // (blank line). Emit an empty div so the blank line renders visibly.
      if (currentOutputLine === null) {
        const blank = document.createElement('div');
        blank.className = 'out-line';
        outputEl.appendChild(blank);
      }
      currentOutputLine = null;
      outputLineCount++;
      if (outputLineCount >= OUTPUT_LINE_LIMIT) {
        const warn = document.createElement('div');
        warn.className = 'out-warn';
        warn.textContent = '\u26A0 Output truncated at 10,000 lines.';
        outputEl.appendChild(warn);
        throw RuntimeError('Output limit reached', null,
          'Output truncated at 10,000 lines. Reduce output in your program.');
      }
    } else {
      if (!currentOutputLine) {
        currentOutputLine = document.createElement('div');
        currentOutputLine.className = 'out-line';
        outputEl.appendChild(currentOutputLine);
      }
      currentOutputLine.textContent += ch;
    }
  }
  outputEl.scrollTop = outputEl.scrollHeight;
}

function clearOutput() {
  outputEl.textContent = '';
  outputLineCount = 0;
  currentOutputLine = null;
}

btnClearOutput.addEventListener('click', () => {
  clearOutput();
  announce('Output cleared.'); // otherwise nothing tells a screen-reader user it worked (WCAG 4.1.3)
});

// ── Error display ──
// Lower-cased keyword → correct spelling, for "did you mean" suggestions
const KEYWORD_SPELLING = new Map([...KEYWORDS.keys()].map(k => [k.toLowerCase(), k]));

// If a syntax-error line contains a keyword typed in the wrong case (e.g. "put"),
// suggest the correct spelling (WCAG 3.3.3 Error Suggestion)
function keywordCaseHint(lineNum) {
  if (!lineNum) return '';
  for (const word of srcLine(lineNum).match(/[A-Za-z]+/g) || []) {
    const proper = KEYWORD_SPELLING.get(word.toLowerCase());
    if (proper && proper !== word) {
      return `Coral keywords are case-sensitive. Did you mean '${proper}' instead of '${word}'?`;
    }
  }
  return '';
}

function showError(e) {
  const line  = e.line  || null;
  // Some messages carry their own "Line N:" prefix — drop it so it isn't doubled
  const msg   = (e.message || String(e)).replace(/^Line \d+:\s*/, '');
  const isSyntax = e.name === 'ParseError' || e.name === 'LexError';
  // Hints sometimes start with their own "Line N:" — drop it so the line number is
  // stated (and spoken) once
  let hint = (e.hint || '').replace(/^Line \d+:\s*/, '');
  if (isSyntax) hint = keywordCaseHint(line) || hint;

  // Highlight line if available — in the editor and, for runtime errors, the flowchart
  if (line) {
    highlightEditorLine(line);
    if (flowchartGraph) syncFlowchartHighlight(line);
    // Focus isn't moved (the student may be on a toolbar button), but the next
    // time they go to the editor the cursor is on the error line
    placeCursorOnLine(line);
  }

  const text = (line ? `Line ${line}: ` : '') + msg + (hint ? '\n' + hint : '');

  // Visible error in output log, kept quiet so it is spoken once (by
  // #error-announce below); the text stays in the log for students to review later.
  const div = document.createElement('div');
  div.className = 'out-error';
  div.textContent = text;
  withLogSilenced(() => outputEl.appendChild(div));
  outputEl.scrollTop = outputEl.scrollHeight;

  // Assertive screen-reader announcement (WCAG 4.1.3) — clears then sets so
  // repeated errors are always re-announced even if the text is identical.
  errorAnnounce.textContent = '';
  setTimeout(() => { errorAnnounce.textContent = 'Error: ' + text; }, 50); // not rAF: must fire even when the tab isn't painting
}

// ── Editor: active line highlight ──
//
// Line positions are calculated using a hidden DOM measurement div rather than
// CSS math (getComputedStyle().lineHeight). DOM measurement uses the browser's own
// layout engine, so Chrome and Safari agree exactly — CSS-parsed line-height values
// can differ subtly between browsers and cause the highlight to drift over many lines.

let _lineMeasureDiv = null;
let _activeLineContentTop = null; // raw offset from content top (pre-scroll)

function ensureLineMeasureDiv() {
  if (_lineMeasureDiv) return;
  _lineMeasureDiv = document.createElement('div');
  _lineMeasureDiv.setAttribute('aria-hidden', 'true');
  _lineMeasureDiv.style.cssText =
    'position:absolute;top:-9999px;left:-9999px;' +
    'visibility:hidden;pointer-events:none;' +
    'white-space:pre-wrap;overflow-wrap:anywhere;' +
    'padding:0;margin:0;border:0;';
  document.body.appendChild(_lineMeasureDiv);
}

// Configures the measurement div to match the editor's content-area width and font.
function configMeasureDiv(cs) {
  const d      = _lineMeasureDiv;
  const pLeft  = parseFloat(cs.paddingLeft)  || 8;
  const pRight = parseFloat(cs.paddingRight) || 8;
  d.style.width      = Math.max(1, editor.clientWidth - pLeft - pRight) + 'px';
  d.style.fontFamily = cs.fontFamily;
  d.style.fontSize   = cs.fontSize;
  d.style.lineHeight = cs.lineHeight;
}

// Returns the pixel top-offset (from the editor content area top) of lineNum.
// Desktop (white-space:pre): fast CSS formula.
// Mobile (white-space:pre-wrap): DOM measurement so Safari and Chrome agree.
function getVisualLineTop(lineNum, paddingTop, cs) {
  if (cs.whiteSpace !== 'pre-wrap') {
    const lh = parseFloat(cs.lineHeight) || 20.8;
    return paddingTop + (lineNum - 1) * lh;
  }
  if (lineNum <= 1) return paddingTop;

  ensureLineMeasureDiv();
  configMeasureDiv(cs);
  const d     = _lineMeasureDiv;
  const lines = editor.value.split('\n');

  // Fill with lines 1..(lineNum-1) plus a one-character sentinel on a new line.
  // The sentinel ensures empty preceding lines are measured correctly.
  // scrollHeight = visual height of those (lineNum-1) lines + one sentinel line.
  d.textContent = lines.slice(0, lineNum - 1).join('\n') + '\nx';
  const totalH = d.getBoundingClientRect().height;

  // Measure a single sentinel line to get the true browser-rendered line height,
  // then subtract it — leaving only the height of the (lineNum-1) preceding lines.
  d.textContent = 'x';
  const oneLineH = d.getBoundingClientRect().height;

  return paddingTop + Math.max(0, totalH - oneLineH);
}

// Returns the visual height of the active line (covers multiple line-heights when
// the line wraps on mobile).
function getActiveLineHeight(lineNum, cs) {
  if (cs.whiteSpace !== 'pre-wrap') {
    return parseFloat(cs.lineHeight) || 20.8;
  }
  ensureLineMeasureDiv();
  configMeasureDiv(cs);
  const d          = _lineMeasureDiv;
  const activeLine = editor.value.split('\n')[lineNum - 1] ?? '';
  // Use a non-breaking space for empty lines to ensure a proper text box is created.
  d.textContent = activeLine || '\u00a0';
  return d.getBoundingClientRect().height;
}

function highlightEditorLine(lineNum) {
  if (!lineNum) { clearActiveLineHighlight(); return; }
  const cs         = getComputedStyle(editor);
  const paddingTop = parseFloat(cs.paddingTop) || 8;
  const top        = getVisualLineTop(lineNum, paddingTop, cs);
  const hlHeight   = getActiveLineHeight(lineNum, cs);

  _activeLineContentTop = top;
  activeLineDiv.style.display = 'block';
  activeLineDiv.style.top    = (top - editor.scrollTop) + 'px';
  activeLineDiv.style.height = hlHeight + 'px';

  // Gutter highlight (no-op on mobile where the gutter is hidden)
  document.querySelectorAll('.gutter-line').forEach((el, idx) => {
    el.classList.toggle('active', idx + 1 === lineNum);
  });

  // Scroll editor to keep the active line in view
  const editorRect = editor.getBoundingClientRect();
  const lineTop    = top - editor.scrollTop;
  if (lineTop < 0 || lineTop > editorRect.height - hlHeight) {
    editor.scrollTop = top - editorRect.height / 2;
  }
}

function clearActiveLineHighlight() {
  _activeLineContentTop = null;
  activeLineDiv.style.display = 'none';
  document.querySelectorAll('.gutter-line.active').forEach(el => el.classList.remove('active'));
}

// ── Editor: gutter & overlay ──
function updateEditorUI() {
  const src = editor.value;
  const lines = src.split('\n');

  // Gutter
  gutter.innerHTML = lines.map((_, i) =>
    `<span class="gutter-line">${i + 1}</span>`).join('');
  gutter.scrollTop = editor.scrollTop;

  // Highlight overlay
  overlay.innerHTML = highlightSource(src);
  overlay.scrollTop  = editor.scrollTop;
  overlay.scrollLeft = editor.scrollLeft;
}

editor.addEventListener('input', updateEditorUI);

editor.addEventListener('scroll', () => {
  overlay.scrollTop  = editor.scrollTop;
  overlay.scrollLeft = editor.scrollLeft;
  gutter.scrollTop   = editor.scrollTop;
  if (_activeLineContentTop !== null) {
    activeLineDiv.style.top = (_activeLineContentTop - editor.scrollTop) + 'px';
  }
});

// ── Cursor position for screen readers (WCAG 1.3.1) ──
// Line numbers are only drawn in the (aria-hidden) gutter, but errors refer to
// them, so keep "Line N, column C" in the editor's description and speak the
// line number when the cursor moves to a different line.
const editorPosition = document.getElementById('editor-position');
const cursorAnnounce = document.getElementById('cursor-announce');
let lastCursorLine = 1;
let cursorAnnounceTimer = null;

function caretLineCol() {
  const before = editor.value.slice(0, editor.selectionStart);
  const line = before.split('\n').length;
  const col  = editor.selectionStart - (before.lastIndexOf('\n') + 1) + 1;
  return { line, col };
}

function updateCursorPosition(speak) {
  const { line, col } = caretLineCol();
  editorPosition.textContent = `Line ${line}, column ${col}`;
  editorPosVisible.textContent = `Ln ${line}, Col ${col}`;
  if (speak && line !== lastCursorLine) {
    // Wait until the cursor settles so holding an arrow key doesn't queue every line
    clearTimeout(cursorAnnounceTimer);
    cursorAnnounceTimer = setTimeout(() => {
      cursorAnnounce.textContent = '';
      setTimeout(() => { cursorAnnounce.textContent = `Line ${caretLineCol().line}`; }, 50);
    }, 400);
  }
  lastCursorLine = line;
}

editor.addEventListener('keyup', e => {
  if (/^(Arrow|Page|Home|End|Enter|Backspace|Delete)/.test(e.key)) updateCursorPosition(true);
  else updateCursorPosition(false);
});
editor.addEventListener('mouseup', () => updateCursorPosition(true));
editor.addEventListener('focus',   () => updateCursorPosition(false));

// Puts the cursor at the start of a line's code (after its indentation), so a
// student returning to the editor after an error lands on the line it names.
function placeCursorOnLine(lineNum) {
  const lines = editor.value.split('\n');
  if (lineNum < 1 || lineNum > lines.length) return;
  let pos = 0;
  for (let k = 0; k < lineNum - 1; k++) pos += lines[k].length + 1;
  pos += lines[lineNum - 1].match(/^ */)[0].length;
  const focused = document.activeElement;
  editor.setSelectionRange(pos, pos);
  // Some browsers focus a field when its selection is set; keep focus where it was
  if (focused && focused !== editor && document.activeElement === editor) focused.focus();
  updateCursorPosition(false);
}

// Replaces editor text from start to end through the browser's editing commands,
// so Cmd/Ctrl+Z can undo it (setting editor.value wipes the undo history).
// The 'input' event this fires redraws the editor and schedules the auto-save.
function editorReplace(start, end, text, selStart, selEnd) {
  editor.setSelectionRange(start, end);
  let ok = false;
  try {
    ok = text === '' ? (start === end || document.execCommand('delete'))
                     : document.execCommand('insertText', false, text);
  } catch (err) { ok = false; }
  if (!ok) {  // fallback for browsers without execCommand (no undo there)
    editor.setRangeText(text, start, end, 'end');
    editor.dispatchEvent(new Event('input', { bubbles: true }));
  }
  editor.setSelectionRange(selStart, selEnd);
}

// Start of the line holding pos, and end of the selected block of lines. A
// selection that ends at the very start of a line doesn't include that line.
function selectedLineRange(selStart, selEnd) {
  const val = editor.value;
  const lineStart = val.lastIndexOf('\n', selStart - 1) + 1;
  let blockEnd = selEnd;
  if (selEnd > selStart && val[selEnd - 1] === '\n') blockEnd = selEnd - 1;
  const nl = val.indexOf('\n', blockEnd);
  return { lineStart, lineEnd: nl === -1 ? val.length : nl };
}

// Lines that start a block: the next line is indented one more level
const BLOCK_START_RE = /^(if|elseif|else|while|for|Function)\b/;

// Tab indents, Shift+Tab outdents (3 spaces, per the Coral spec), Enter keeps indentation
editor.addEventListener('keydown', e => {
  // While executing, the editor is read-only: let Tab / Shift+Tab move focus normally
  if (editor.readOnly) {
    if (e.key === 'Escape') editor.blur();
    return;
  }
  const val = editor.value;
  const selStart = editor.selectionStart, selEnd = editor.selectionEnd;

  if (e.key === 'Tab' && e.shiftKey) {
    // Shift+Tab outdents: removes up to 3 leading spaces from each selected line
    e.preventDefault();
    const { lineStart, lineEnd } = selectedLineRange(selStart, selEnd);
    const lines = val.slice(lineStart, lineEnd).split('\n');
    let removedFirst = 0, removedTotal = 0;
    const outdented = lines.map((ln, i) => {
      const n = ln.match(/^ {0,3}/)[0].length;
      if (i === 0) removedFirst = n;
      removedTotal += n;
      return ln.slice(n);
    }).join('\n');
    if (removedTotal === 0) return;
    const newStart = Math.max(lineStart, selStart - removedFirst);
    const newEnd   = Math.max(newStart, selEnd - removedTotal);
    editorReplace(lineStart, lineEnd, outdented, newStart, newEnd);
    return;
  }

  if (e.key === 'Tab') {
    e.preventDefault();
    if (selStart === selEnd) {
      // No selection: insert 3 spaces at the cursor
      editorReplace(selStart, selEnd, '   ', selStart + 3, selStart + 3);
      return;
    }
    // Selection: indent every selected line (never replace the selected code)
    const { lineStart, lineEnd } = selectedLineRange(selStart, selEnd);
    const lines = val.slice(lineStart, lineEnd).split('\n');
    const indented = lines.map(ln => '   ' + ln).join('\n');
    editorReplace(lineStart, lineEnd, indented, selStart + 3, selEnd + 3 * lines.length);
    return;
  }

  if (e.key === 'Enter' && !e.shiftKey && !e.ctrlKey && !e.metaKey && !e.altKey && !e.isComposing) {
    // Keep the current line's indentation; add a level after if/elseif/else/while/for/Function
    e.preventDefault();
    const lineStart = val.lastIndexOf('\n', selStart - 1) + 1;
    const before = val.slice(lineStart, selStart);
    let indent = before.match(/^ */)[0];
    if (BLOCK_START_RE.test(before.trim())) indent += '   ';
    const text = '\n' + indent;
    editorReplace(selStart, selEnd, text, selStart + text.length, selStart + text.length);
    return;
  }

  if (e.key === 'Escape') {
    editor.blur();
  }
});

// ── Variables panel ──
function renderVarsTable(callStack) {
  if (!callStack || callStack.length === 0) return;

  const frame = callStack[callStack.length - 1];
  const vars = frame.scope.allVars();
  const isFunction = callStack.length > 1;

  // Compare against this frame's own last snapshot. A single shared snapshot lost
  // Main's values during a function call, so the returned value (e.g. result = 37.0)
  // was never flashed or announced.
  const isNewFrame = !frameSnapshots.has(frame);
  prevVarSnapshot = frameSnapshots.get(frame) || new Map();

  // Flat list of all rows for flash detection
  const allRowData = [];
  vars.forEach((entry, name) => {
    const val = entry.value;
    const type = entry.declaredType;
    const typeDisplay = type.replace('integer[]','int[]');
    const key = name + ':' + (val instanceof CoralArray ? JSON.stringify(val.data) : val);
    allRowData.push({ name, entry, type, typeDisplay, key });
  });

  varsFnName.hidden = !isFunction;
  varsFnName.textContent = isFunction ? frame.label : '';
  varsSections.innerHTML = '';

  if (isFunction) {
    const paramRows = [], localRows = [], returnRows = [];
    for (const row of allRowData) {
      if (frame.paramNames.has(row.name))      paramRows.push(row);
      else if (frame.returnVar === row.name)   returnRows.push(row);
      else                                     localRows.push(row);
    }
    varsSections.appendChild(buildSectionTable('Parameters',      'params', paramRows));
    varsSections.appendChild(buildSectionTable('Local Variables', 'locals', localRows));
    varsSections.appendChild(buildSectionTable('Return',          'return', returnRows));
  } else {
    varsSections.appendChild(buildSectionTable(null, null, allRowData));
  }

  // Build snapshot: scalar vars keyed by name, array vars keyed per-element ("name[i]")
  // so that only the changed index row flashes, not the entire variable row.
  const newSnapshot = new Map();
  for (const r of allRowData) {
    const val = r.entry.value;
    if (val instanceof CoralArray && val._sizeSet) {
      val.data.forEach((v, i) => newSnapshot.set(r.name + '[' + i + ']', String(v)));
    } else {
      newSnapshot.set(r.name, r.key);
    }
  }

  // Plain-language list of what changed since the last step, for screen readers.
  const changes = [];
  if (isFunction && isNewFrame) {
    // Just entered a function: say what was passed in
    const params = allRowData.filter(r => frame.paramNames.has(r.name)).map(r =>
      r.entry.value instanceof CoralArray
        ? (r.entry.value.data.length ? `${r.name} (array of ${r.entry.value.data.length})` : `${r.name} (empty array)`)
        : `${r.name} = ${scalarDisplay(r)}`);
    if (params.length) changes.push('Parameters: ' + params.join(', '));
  } else for (const r of allRowData) {
    const val = r.entry.value;
    if (val instanceof CoralArray) {
      const wasSized = prevVarSnapshot.has(r.name + '[0]');
      const existed  = wasSized || prevVarSnapshot.has(r.name);
      if (!existed) {
        changes.push(`${r.name} declared`);
      } else if (val._sizeSet && !wasSized) {
        changes.push(`${r.name} now has ${val.data.length} elements`);
      } else if (val._sizeSet) {
        val.data.forEach((v, i) => {
          const prev = prevVarSnapshot.get(r.name + '[' + i + ']');
          if (prev === undefined) changes.push(`${r.name}[${i}] added, value ${v}`);
          else if (prev !== String(v)) changes.push(`${r.name}[${i}] is now ${v}`);
        });
      }
    } else {
      const prevKey = prevVarSnapshot.get(r.name);
      if (prevKey === undefined) {
        changes.push(`${r.name} declared, value ${scalarDisplay(r)}`);
      } else if (prevKey !== r.key) {
        changes.push(`${r.name} is now ${scalarDisplay(r)}`);
      }
    }
  }

  frameSnapshots.set(frame, newSnapshot);
  prevVarSnapshot = newSnapshot;

  function buildSectionTable(label, sectionKey, rows) {
    const table = document.createElement('table');
    table.className = 'vars-section-table' + (sectionKey ? ' vars-table-' + sectionKey : '');

    if (label) {
      const cap = document.createElement('caption');
      cap.textContent = label;
      table.appendChild(cap);
    } else {
      // Named by the visible "Variables" heading, so it isn't read twice
      table.setAttribute('aria-labelledby', 'vars-header');
    }

    const thead = document.createElement('thead');
    thead.innerHTML = '<tr><th scope="col">Name</th><th scope="col">Type</th><th scope="col">Value</th></tr>';
    table.appendChild(thead);

    const tbody = document.createElement('tbody');
    if (rows.length === 0) {
      const tr = document.createElement('tr');
      // A function declared "returns nothing" says so, like a void function
      const empty = sectionKey === 'return' && !frame.returnVar ? 'Returns nothing' : '&mdash;';
      tr.innerHTML = `<td colspan="3" class="vars-empty">${empty}</td>`;
      tbody.appendChild(tr);
    } else {
      for (const row of rows) tbody.appendChild(buildVarRow(row));
    }
    table.appendChild(tbody);
    return table;
  }

  function buildVarRow(row) {
    const { name, entry, type, typeDisplay, key } = row;
    const val = entry.value;

    const tr = document.createElement('tr');

    if (val instanceof CoralArray) {
      // Build name/type cells via innerHTML, then DOM-append the subtable into the value cell
      // so buildArraySubTable can attach .flashing to individual index rows.
      tr.innerHTML = `<td class="var-name">${escHtml(name)}</td><td class="var-type">${escHtml(typeDisplay)}</td><td></td>`;
      tr.lastElementChild.appendChild(buildArraySubTable(val, name));
      // No flash on the outer row — individual index rows flash instead.
    } else {
      const cls = type === 'float' ? 'var-float' : 'var-int';
      const dispVal = scalarDisplay(row);
      tr.innerHTML = `<td class="var-name">${escHtml(name)}</td><td class="var-type">${escHtml(typeDisplay)}</td><td class="${cls}">${escHtml(dispVal)}</td>`;

      // Flash scalar row if value changed
      const prevKey = prevVarSnapshot.get(name);
      if (prevKey !== undefined && prevKey !== key && flashAllowed()) {
        tr.classList.add('flashing');
        setTimeout(() => tr.classList.remove('flashing'), 650);
      }
    }
    return tr;
  }

  return changes;
}

// Value text shown in the Variables panel (and spoken) for a scalar variable
function scalarDisplay(row) {
  const val = row.entry.value;
  return row.type === 'float'
    ? formatValue(val, 'float', null)
    : String(Math.trunc(Number(val)));
}

// Changed values flash, except during a Run faster than NO_FLASH_MS per step,
// which would flash more than 3 times a second (WCAG 2.3.1)
function flashAllowed() {
  return !(state === STATE.RUNNING && currentSpeedMs() < NO_FLASH_MS);
}

function buildArraySubTable(arr, name) {
  const table = document.createElement('table');
  table.className = 'array-subtable';
  // Names the nested table for screen readers (WCAG 1.3.1)
  const n = arr.data.length;
  table.setAttribute('aria-label', !arr._sizeSet ? `Array ${name}, size not set`
    : n === 0 ? `Array ${name}, empty` : `Array ${name}, ${n} element${n === 1 ? '' : 's'}`);

  const thead = document.createElement('thead');
  thead.innerHTML = '<tr><th scope="col">Index</th><th scope="col">Value</th></tr>';
  table.appendChild(thead);

  const tbody = document.createElement('tbody');

  if (!arr._sizeSet) {
    const tr = document.createElement('tr');
    const td = document.createElement('td');
    td.colSpan = 2;
    td.style.cssText = 'color:var(--muted);font-style:italic';
    td.textContent = 'Size not yet set';
    tr.appendChild(td);
    tbody.appendChild(tr);
  } else {
    arr.data.forEach((v, i) => {
      const tr = document.createElement('tr');
      const th = document.createElement('th');
      th.scope = 'row';
      th.textContent = i;
      const td = document.createElement('td');
      td.textContent = String(v);
      tr.appendChild(th);
      tr.appendChild(td);

      // Flash only this index row if its value changed since the last step
      const snapKey = name + '[' + i + ']';
      const prevVal = prevVarSnapshot.get(snapKey);
      if (prevVal !== undefined && prevVal !== String(v) && flashAllowed()) {
        tr.classList.add('flashing');
        setTimeout(() => tr.classList.remove('flashing'), 650);
      }

      tbody.appendChild(tr);
    });
  }

  table.appendChild(tbody);
  return table;
}

function clearVars() {
  // Named by the visible "Variables" heading (no hidden caption, so it isn't read twice)
  varsSections.innerHTML =
    '<table class="vars-section-table" aria-labelledby="vars-header">' +
    '<thead><tr><th scope="col">Name</th><th scope="col">Type</th><th scope="col">Value</th></tr></thead>' +
    '<tbody><tr><td colspan="3" class="vars-empty">No variables yet</td></tr></tbody></table>';
  varsFnName.hidden = true;
  varsFnName.textContent = '';
  prevVarSnapshot = new Map();
  frameSnapshots = new WeakMap();
  // clearVars runs on every Execute/Restart/Edit — a fresh run
  pendingDecision = null;
  stepDepth = 1;
  lastStepMessage = '';
  takeRunOutput();
}

// ── Flowchart ──

// Empties the flowchart and shows `message` in its place. The SVG is hidden from
// screen readers so they hear the message, not the previous program's description.
function setFlowchartUnavailable(message) {
  chartRoot.innerHTML = '';
  flowchartSvg.setAttribute('aria-hidden', 'true');
  flowchartSvg.setAttribute('aria-label', 'Program flowchart');
  document.getElementById('flowchart-desc').textContent = '';
  if (message) fcPlaceholder.textContent = message;
  fcPlaceholder.style.display = 'flex';
}

function renderFlowchart(activeNodeId) {
  if (!flowchartGraph) {
    setFlowchartUnavailable();
    return;
  }
  fcPlaceholder.style.display = 'none';
  flowchartSvg.removeAttribute('aria-hidden');
  const svgHtml = renderFlowchartSVG(flowchartGraph, activeNodeId);
  // Set SVG content via temporary element to avoid script injection
  const parser = new DOMParser();
  const doc = parser.parseFromString(svgHtml, 'image/svg+xml');
  const svgEl = doc.documentElement;

  // Copy attributes & content to our existing SVG element
  flowchartSvg.setAttribute('width',   svgEl.getAttribute('width')   || '600');
  flowchartSvg.setAttribute('height',  svgEl.getAttribute('height')  || '400');
  flowchartSvg.setAttribute('viewBox', svgEl.getAttribute('viewBox') || '0 0 600 400');
  chartRoot.innerHTML = svgEl.innerHTML;

  // Update accessible description with node/edge count (WCAG 1.1.1 / 4.1.2)
  const nodeCount = flowchartGraph.nodes ? flowchartGraph.nodes.length : 0;
  const edgeCount = flowchartGraph.edges ? flowchartGraph.edges.length : 0;
  const activeNode = activeNodeId != null
    ? (flowchartGraph.nodes || []).find(n => n.id === activeNodeId) : null;
  flowchartSvg.setAttribute('aria-label',
    `Program flowchart: ${nodeCount} node${nodeCount !== 1 ? 's' : ''}, ` +
    `${edgeCount} connection${edgeCount !== 1 ? 's' : ''}.` +
    (activeNode ? ` Current: ${describeFcNode(activeNode)}.` : ''));

  // Text alternative (WCAG 1.1.1): every node in reading order. The Code tab
  // holds the same program as plain text.
  const outline = (flowchartGraph.nodes || []).map((n, i) =>
    `${i + 1}. ${describeFcNode(n)}` + (n.line ? ` (line ${n.line})` : ''));
  document.getElementById('flowchart-desc').textContent =
    'Flowchart steps: ' + outline.join('; ') +
    '. The Code tab contains the same program as text.';

  updateFcTransform();
}

const FC_SHAPE_TEXT = { oval: 'Terminal', rect: 'Process', para: 'Input or output', diamond: 'Decision' };
function describeFcNode(n) {
  const kind = FC_SHAPE_TEXT[n.shape] || 'Step';
  return n.label ? `${kind}: ${String(n.label).replace(/\n/g, ' ')}` : kind;
}

function syncFlowchartHighlight(lineNum, part) {
  if (activeTab !== 'flowchart' || !flowchartGraph) return;
  let nodeId;
  if (part === 'forCond')   nodeId = forCondMap.get(lineNum);
  else if (part === 'forUpdate') nodeId = forUpdateMap.get(lineNum);
  else                      nodeId = lineToNodeId.get(lineNum);
  renderFlowchart(nodeId || null);
}

function clearFlowchart() {
  setFlowchartUnavailable('Press Execute to generate the flowchart.');
}

// Zoom / pan
function updateFcTransform() {
  chartRoot.setAttribute('transform', `translate(${fcTx},${fcTy}) scale(${fcScale})`);
}

function fitFlowchart() {
  if (!flowchartGraph) return;
  const svgW = parseFloat(flowchartSvg.getAttribute('width'))  || 600;
  const svgH = parseFloat(flowchartSvg.getAttribute('height')) || 400;
  const vpW = fcViewport.clientWidth  || 400;
  const vpH = fcViewport.clientHeight || 300;
  fcScale = Math.min(vpW / svgW, vpH / svgH, 1);
  fcTx = (vpW - svgW * fcScale) / 2;
  fcTy = (vpH - svgH * fcScale) / 2;
  updateFcTransform();
}

// Scroll wheel pans vertically — no zoom on scroll (use + / - buttons to zoom)
fcViewport.addEventListener('wheel', e => {
  e.preventDefault();
  fcTx -= e.deltaX;
  fcTy -= e.deltaY;
  updateFcTransform();
}, { passive: false });

fcViewport.addEventListener('pointerdown', e => {
  fcPanActive = true; fcViewport.setPointerCapture(e.pointerId);
  fcPanStartX = e.clientX; fcPanStartY = e.clientY;
  fcPanStartTx = fcTx; fcPanStartTy = fcTy;
  fcViewport.style.cursor = 'grabbing';
});
fcViewport.addEventListener('pointermove', e => {
  if (!fcPanActive) return;
  fcTx = fcPanStartTx + (e.clientX - fcPanStartX);
  fcTy = fcPanStartTy + (e.clientY - fcPanStartY);
  updateFcTransform();
});
fcViewport.addEventListener('pointerup',   () => { fcPanActive = false; fcViewport.style.cursor = ''; });
fcViewport.addEventListener('pointerleave', () => { fcPanActive = false; fcViewport.style.cursor = ''; });

btnFit.addEventListener('click', fitFlowchart);
btnZoomIn.addEventListener('click',  () => { fcScale = Math.min(3, fcScale * 1.2); updateFcTransform(); });
btnZoomOut.addEventListener('click', () => { fcScale = Math.max(0.2, fcScale / 1.2); updateFcTransform(); });

// Flowchart keyboard navigation (WCAG 2.1.1) — zoom and pan without mouse
// + / = → zoom in;  - → zoom out;  0 → fit;  Arrow keys → pan 40px
fcViewport.setAttribute('tabindex', '0');
fcViewport.setAttribute('aria-label',
  'Flowchart view. Scroll or drag to pan. Keyboard: + zoom in, - zoom out, 0 fit, arrow keys pan.');
fcViewport.addEventListener('keydown', e => {
  if (!flowchartGraph) return;
  const PAN = 40;
  let handled = true;
  switch (e.key) {
    case '+': case '=':
      fcScale = Math.min(3, fcScale * 1.2);   break;
    case '-':
      fcScale = Math.max(0.2, fcScale / 1.2); break;
    case '0':
      fitFlowchart(); return;
    case 'ArrowLeft':  fcTx += PAN; break;
    case 'ArrowRight': fcTx -= PAN; break;
    case 'ArrowUp':    fcTy += PAN; break;
    case 'ArrowDown':  fcTy -= PAN; break;
    default: handled = false;
  }
  if (handled) { e.preventDefault(); updateFcTransform(); }
});

// ── Tabs ──
tabCode.addEventListener('click',      () => switchToTab('code'));
tabFlowchart.addEventListener('click', () => switchToTab('flowchart'));

document.getElementById('tab-bar').addEventListener('keydown', e => {
  const tabs = [tabCode, tabFlowchart];
  const idx  = tabs.indexOf(document.activeElement);
  if (idx === -1) return;
  if (e.key === 'ArrowRight') { e.preventDefault(); tabs[(idx + 1) % tabs.length].focus(); }
  if (e.key === 'ArrowLeft')  { e.preventDefault(); tabs[(idx - 1 + tabs.length) % tabs.length].focus(); }
});

function switchToTab(name) {
  activeTab = name;
  const isCode = name === 'code';
  panelCode.hidden      = !isCode;
  panelFlowchart.hidden = isCode;
  tabCode.setAttribute('aria-selected', isCode ? 'true' : 'false');
  tabFlowchart.setAttribute('aria-selected', isCode ? 'false' : 'true');
  tabCode.tabIndex      = isCode ? 0 : -1;
  tabFlowchart.tabIndex = isCode ? -1 : 0;
  if (!isCode && flowchartGraph) {
    const activeId = state === STATE.COMPLETE ? flowchartGraph.endId : null;
    renderFlowchart(activeId);
    // Mid-run, highlight the current step (it was blank until the next Step)
    if (!activeId && lastStepLine && state !== STATE.EDIT && state !== STATE.READY) {
      syncFlowchartHighlight(lastStepLine, lastStepPart);
    }
  }
}

// ── Theme select ──
const THEMES = ['dark', 'rhc-dark', 'light', 'classroom', 'dyslexic-light', 'dyslexic-dark', 'hc', 'synthwave', 'voyager'];

function applyTheme(name) {
  // Remove all theme classes, then add the one for non-default themes
  THEMES.forEach(t => document.documentElement.classList.remove('theme-' + t));
  if (name !== 'dark') {
    document.documentElement.classList.add('theme-' + name);
  }
  try { localStorage.setItem('coral-theme', name); } catch(e) {}
}

(function initTheme() {
  const saved = localStorage.getItem('coral-theme');
  const theme = THEMES.includes(saved) ? saved : 'classroom';
  applyTheme(theme);
  themeSelect.value = theme;
})();

themeSelect.addEventListener('change', () => {
  applyTheme(themeSelect.value);
});

// ── Text size ──
const TEXT_SIZES = ['normal', 'large', 'xl', 'projector'];
const EDITOR_PX  = { normal: 13, large: 16, xl: 20, projector: 25 };

function applyTextSize(size) {
  TEXT_SIZES.forEach(s => document.documentElement.classList.remove('size-' + s));
  if (size !== 'normal') document.documentElement.classList.add('size-' + size);
  const px = (EDITOR_PX[size] ?? EDITOR_PX.normal) + 'px';
  editor.style.fontSize   = px;
  overlay.style.fontSize  = px;
  gutter.style.fontSize   = px;
  outputEl.style.fontSize = px;
  // Reset scroll so textarea/overlay stay pixel-aligned after font-size change
  editor.scrollTop  = 0;
  editor.scrollLeft = 0;
  overlay.scrollTop  = 0;
  overlay.scrollLeft = 0;
  gutter.scrollTop   = 0;
  // ── Flowchart geometry rescale ──
  Object.assign(FC, FC_TIERS[size] ?? FC_TIERS.normal);
  if (flowchartGraph && ast) {
    try {
      flowchartGraph = buildFlowchartGraph(ast);
      lineToNodeId   = flowchartGraph.lineToNodeId;
      forCondMap     = flowchartGraph.forCondMap;
      forUpdateMap   = flowchartGraph.forUpdateMap;
    } catch(e) { /* layout error — leave existing graph */ }
    const activeId = lastStepLine ? lineToNodeId.get(lastStepLine) : null;
    if (activeTab === 'flowchart') renderFlowchart(activeId ?? null);
  }
  try { localStorage.setItem('coral-text-size', size); } catch(e) {}
}

(function initTextSize() {
  const saved = localStorage.getItem('coral-text-size');
  const size  = TEXT_SIZES.includes(saved) ? saved : 'normal';
  applyTextSize(size);
  textSizeSelect.value = size;
})();

textSizeSelect.addEventListener('change', () => applyTextSize(textSizeSelect.value));

// ── Help modal ──
btnHelp.addEventListener('click', () => { helpModal.showModal(); btnHelpClose.focus(); });
btnHelpClose.addEventListener('click', () => { helpModal.close(); btnHelp.focus(); });
helpModal.addEventListener('close',    () => btnHelp.focus());

// Keep Tab inside the Help dialog: wrap from the last control to the first (and
// back with Shift+Tab), so focus never lands on the page body or browser UI (WCAG 2.4.7)
helpModal.addEventListener('keydown', e => {
  if (e.key !== 'Tab') return;
  const items = [...helpModal.querySelectorAll('button, a[href], input, select, textarea, [tabindex]:not([tabindex="-1"])')]
    .filter(el => !el.disabled && el.offsetParent !== null);
  if (!items.length) return;
  const first = items[0], last = items[items.length - 1];
  if (e.shiftKey && document.activeElement === first) { e.preventDefault(); last.focus(); }
  else if (!e.shiftKey && document.activeElement === last) { e.preventDefault(); first.focus(); }
});

// ── Sample programs ──
sampleSelect.addEventListener('change', () => {
  const key = sampleSelect.value;
  if (!key || !SAMPLES[key]) return;
  const s = SAMPLES[key];
  // Protect the student's own work (WCAG 3.2.2): only replace without asking when
  // the editor is empty or still holds an unedited sample.
  const current = editor.value.trim();
  const isUnchangedSample = Object.values(SAMPLES).some(x => x.code.trim() === current);
  if (current && !isUnchangedSample &&
      !confirm(`Replace the code in the editor with the "${s.label}" sample? Your current code will be lost.`)) {
    sampleSelect.value = '';
    return;
  }
  editor.value = s.code;
  inputTextarea.value = s.inputs;
  sampleSelect.value = '';
  updateEditorUI();
  scheduleAutoSave();
  // Focus stays on the menu (no unexpected focus jump); confirm the load instead.
  announce(`${s.label} sample loaded into the code editor.`);
});

// ── URL banner ──
btnUrlClose.addEventListener('click', () => { urlBanner.hidden = true; });

// Escape key dismisses the URL banner (keyboard users)
document.addEventListener('keydown', e => {
  if (e.key === 'Escape' && !urlBanner.hidden && !helpModal.open) {
    urlBanner.hidden = true;
  }
});

// ── Auto-save code and inputs to localStorage (WCAG usability / learning disability support) ──
let autoSaveTimer = null;
function scheduleAutoSave() {
  clearTimeout(autoSaveTimer);
  autoSaveTimer = setTimeout(() => {
    try {
      localStorage.setItem('coral-autosave-code',   editor.value);
      localStorage.setItem('coral-autosave-inputs',  inputTextarea.value);
    } catch(err) { /* storage full or blocked — silently ignore */ }
  }, 800);
}
editor.addEventListener('input', scheduleAutoSave);
inputTextarea.addEventListener('input', scheduleAutoSave);

// ── URL parameter loading ──
function loadUrlParams() {
  let params;
  try { params = new URLSearchParams(window.location.search); }
  catch(e) { return; }

  const code  = params.get('code');
  const input = params.get('input');
  const autorun = params.has('autorun');

  if (code !== null) {
    editor.value = code.slice(0, 50000);
    updateEditorUI();
  }
  if (input !== null) {
    inputTextarea.value = input.slice(0, 10000);
  }
  if (code !== null || input !== null) {
    urlBanner.hidden = false;
    document.getElementById('url-banner-msg').textContent =
      '\u2139\uFE0E Code pre-loaded from shared link. Review it below, then press Execute.';
  }
  if (autorun && code !== null) {
    requestAnimationFrame(() => btnExecuteEdit.click());
  }
}

// ── Initialization ──
updateEditorUI();
setState(STATE.EDIT);
loadUrlParams();

// Restore auto-saved work only when no URL params provided code
(function restoreAutoSave() {
  // If loadUrlParams already populated the editor (URL ?code= param), skip restore
  if (editor.value.trim()) return;
  try {
    const savedCode   = localStorage.getItem('coral-autosave-code');
    const savedInputs = localStorage.getItem('coral-autosave-inputs');
    if (savedCode) {
      editor.value = savedCode;
      updateEditorUI();
    }
    if (savedInputs) inputTextarea.value = savedInputs;
  } catch(err) { /* storage blocked — silently ignore */ }
})();

})();
