/* Coral Sim core: lexer, parser, interpreter, generator executor,
   syntax highlighting, flowchart builder and sample programs.
   No DOM access. Loaded by index.html before coral.js (exposed as
   window.CoralCore) and by the Node test suite (module.exports). */
(function () {
'use strict';

/* ============================================================
   SECTION 1 — LEXER
   ============================================================ */

const TK = {
  INTEGER:'INTEGER', FLOAT:'FLOAT',
  IDENTIFIER:'IDENTIFIER',
  INT_LIT:'INT_LIT', FLOAT_LIT:'FLOAT_LIT', STRING_LIT:'STRING_LIT',
  ASSIGN:'ASSIGN',
  PLUS:'PLUS', MINUS:'MINUS', STAR:'STAR', SLASH:'SLASH', PERCENT:'PERCENT',
  LPAREN:'LPAREN', RPAREN:'RPAREN', LBRACKET:'LBRACKET', RBRACKET:'RBRACKET',
  COMMA:'COMMA', SEMICOLON:'SEMICOLON', DOT:'DOT', QUESTION:'QUESTION',
  LT:'LT', GT:'GT', LTE:'LTE', GTE:'GTE', EQ:'EQ', NEQ:'NEQ',
  AND:'AND', OR:'OR', NOT:'NOT',
  IF:'IF', ELSEIF:'ELSEIF', ELSE:'ELSE', WHILE:'WHILE', FOR:'FOR',
  PUT:'PUT', TO:'TO', OUTPUT:'OUTPUT', GET:'GET', NEXT:'NEXT', INPUT:'INPUT',
  FUNCTION:'FUNCTION', RETURNS:'RETURNS', NOTHING:'NOTHING',
  ARRAY:'ARRAY', SIZE:'SIZE', WITH:'WITH', DECIMAL:'DECIMAL', PLACES:'PLACES',
  SQUAREROOT:'SQUAREROOT', RAISETOPOWER:'RAISETOPOWER',
  ABSOLUTEVALUE:'ABSOLUTEVALUE', RANDOMNUMBER:'RANDOMNUMBER',
  SEEDRANDOMNUMBERS:'SEEDRANDOMNUMBERS',
  NEWLINE:'NEWLINE', INDENT:'INDENT', EOF:'EOF'
};

const KEYWORDS = new Map([
  ['integer', TK.INTEGER], ['float', TK.FLOAT],
  ['if', TK.IF], ['elseif', TK.ELSEIF], ['else', TK.ELSE],
  ['while', TK.WHILE], ['for', TK.FOR],
  ['Put', TK.PUT], ['to', TK.TO], ['output', TK.OUTPUT],
  ['Get', TK.GET], ['next', TK.NEXT], ['input', TK.INPUT],
  ['Function', TK.FUNCTION], ['returns', TK.RETURNS], ['nothing', TK.NOTHING],
  ['array', TK.ARRAY], ['size', TK.SIZE], ['with', TK.WITH],
  ['decimal', TK.DECIMAL], ['places', TK.PLACES],
  ['and', TK.AND], ['or', TK.OR], ['not', TK.NOT],
  ['SquareRoot', TK.SQUAREROOT], ['RaiseToPower', TK.RAISETOPOWER],
  ['AbsoluteValue', TK.ABSOLUTEVALUE], ['RandomNumber', TK.RANDOMNUMBER],
  ['SeedRandomNumbers', TK.SEEDRANDOMNUMBERS],
]);

function LexError(message, line) {
  return { name:'LexError', message, line };
}

function lex(src) {
  const tokens = [];
  const lines = src.split('\n');

  for (let li = 0; li < lines.length; li++) {
    const lineNum = li + 1;
    const raw = lines[li];
    const trimmed = raw.trimStart();

    // Blank lines
    if (trimmed === '') {
      tokens.push({ type: TK.NEWLINE, value: '\n', line: lineNum });
      continue;
    }

    // Full-line comment
    if (trimmed.startsWith('//')) {
      tokens.push({ type: TK.NEWLINE, value: '\n', line: lineNum });
      continue;
    }

    // Detect inline comment
    const commentIdx = findInlineComment(raw);
    if (commentIdx !== -1) {
      throw LexError(
        `Line ${lineNum}: Comments must appear on their own line. Move the // comment to a separate line.`,
        lineNum
      );
    }

    // Indent
    let col = 0;
    while (col < raw.length && raw[col] === ' ') col++;
    // Indentation must be exactly 3 spaces per level. Anything else used to make the
    // parser silently stop at this line and ignore the rest of the program.
    if (raw[col] === '\t') {
      throw LexError(
        `Indentation uses a tab character. Coral uses exactly 3 spaces per level; replace the tab with spaces.`,
        lineNum
      );
    }
    if (col % 3 !== 0) {
      throw LexError(
        `Indentation must be in steps of 3 spaces (found ${col}). Coral uses exactly 3 spaces per level.`,
        lineNum
      );
    }
    if (col > 0) {
      tokens.push({ type: TK.INDENT, value: col, line: lineNum });
    }

    // Lex the rest of the line
    let i = col;
    while (i < raw.length) {
      const ch = raw[i];

      // Whitespace
      if (ch === ' ' || ch === '\t') { i++; continue; }

      // String literal
      if (ch === '"') {
        let str = '';
        i++;
        while (i < raw.length && raw[i] !== '"') {
          if (raw[i] === '\\' && i + 1 < raw.length) {
            const esc = raw[i+1];
            if (esc === 'n') { str += '\n'; i += 2; }
            else if (esc === '"') { str += '"'; i += 2; }
            else if (esc === '\\') { str += '\\'; i += 2; }
            else { str += raw[i]; i++; }
          } else {
            str += raw[i]; i++;
          }
        }
        if (raw[i] !== '"') throw LexError(`Line ${lineNum}: Unterminated string literal.`, lineNum);
        i++;
        tokens.push({ type: TK.STRING_LIT, value: str, line: lineNum });
        continue;
      }

      // Numeric literal
      if (ch >= '0' && ch <= '9') {
        let num = '';
        let isFloat = false;
        while (i < raw.length && ((raw[i] >= '0' && raw[i] <= '9') || raw[i] === '.')) {
          if (raw[i] === '.') {
            if (isFloat) break;
            isFloat = true;
          }
          num += raw[i++];
        }
        tokens.push({ type: isFloat ? TK.FLOAT_LIT : TK.INT_LIT, value: isFloat ? parseFloat(num) : parseInt(num, 10), line: lineNum });
        continue;
      }

      // Identifier or keyword
      if ((ch >= 'a' && ch <= 'z') || (ch >= 'A' && ch <= 'Z') || ch === '_') {
        let word = '';
        while (i < raw.length && ((raw[i] >= 'a' && raw[i] <= 'z') || (raw[i] >= 'A' && raw[i] <= 'Z') || (raw[i] >= '0' && raw[i] <= '9') || raw[i] === '_')) {
          word += raw[i++];
        }
        const kwType = KEYWORDS.get(word);
        tokens.push({ type: kwType || TK.IDENTIFIER, value: word, line: lineNum });
        continue;
      }

      // Two-char operators
      if (i + 1 < raw.length) {
        const two = raw.slice(i, i+2);
        if (two === '<=') { tokens.push({ type: TK.LTE, value: '<=', line: lineNum }); i += 2; continue; }
        if (two === '>=') { tokens.push({ type: TK.GTE, value: '>=', line: lineNum }); i += 2; continue; }
        if (two === '==') { tokens.push({ type: TK.EQ,  value: '==', line: lineNum }); i += 2; continue; }
        if (two === '!=') { tokens.push({ type: TK.NEQ, value: '!=', line: lineNum }); i += 2; continue; }
      }

      // Single-char operators / punctuation
      const ONE = {
        '=': TK.ASSIGN, '+': TK.PLUS, '-': TK.MINUS, '*': TK.STAR,
        '/': TK.SLASH,  '%': TK.PERCENT, '(': TK.LPAREN, ')': TK.RPAREN,
        '[': TK.LBRACKET, ']': TK.RBRACKET, ',': TK.COMMA,
        ';': TK.SEMICOLON, '.': TK.DOT, '?': TK.QUESTION,
        '<': TK.LT, '>': TK.GT
      };
      if (ONE[ch]) {
        tokens.push({ type: ONE[ch], value: ch, line: lineNum }); i++; continue;
      }

      throw LexError(`Line ${lineNum}: Unexpected character '${ch}'.`, lineNum);
    }

    tokens.push({ type: TK.NEWLINE, value: '\n', line: lineNum });
  }

  tokens.push({ type: TK.EOF, value: '', line: lines.length + 1 });
  return tokens;
}

function findInlineComment(raw) {
  let inStr = false;
  for (let i = 0; i < raw.length - 1; i++) {
    if (raw[i] === '"') inStr = !inStr;
    if (!inStr && raw[i] === '/' && raw[i+1] === '/') return i;
  }
  return -1;
}

/* ============================================================
   SECTION 2 — PARSER
   ============================================================ */

function ParseError(message, line, hint) {
  return { name:'ParseError', message, line, hint: hint || '' };
}

const SOFT_KW_AS_NAME = new Set([TK.SIZE, TK.WITH, TK.DECIMAL, TK.PLACES, TK.NOTHING,
  TK.TO, TK.OUTPUT, TK.NEXT, TK.INPUT, TK.RETURNS, TK.AND, TK.OR, TK.NOT]);

const RESERVED_JS_NAMES = new Set(['__proto__','constructor','prototype','__defineGetter__','__defineSetter__']);

function validateIdentifier(name, line) {
  if (RESERVED_JS_NAMES.has(name))
    throw ParseError(`'${name}' cannot be used as a variable name.`, line,
      `Line ${line}: '${name}' is a reserved name and cannot be used as a Coral identifier.`);
}

class Parser {
  constructor(tokens) {
    this.tokens = tokens;
    this.pos = 0;
  }

  peek() { return this.tokens[this.pos] || { type: TK.EOF, value: '', line: -1 }; }
  advance() { const t = this.tokens[this.pos]; if (t.type !== TK.EOF) this.pos++; return t; }
  check(type) { return this.peek().type === type; }
  getLine() { return this.peek().line; }
  curLoc() { return { line: this.peek().line }; }

  eat(type, msg) {
    if (this.peek().type === type) return this.advance();
    const t = this.peek();
    throw ParseError(msg || `Expected ${type} but got '${t.value}' (${t.type})`, t.line);
  }

  eatName() {
    const t = this.peek();
    if (t.type === TK.IDENTIFIER || SOFT_KW_AS_NAME.has(t.type)) {
      this.advance();
      return t.value;
    }
    throw ParseError(`Expected identifier but got '${t.value}'`, t.line,
      `Line ${t.line}: Expected a variable name here.`);
  }

  skipNewlines() {
    while (true) {
      if (this.check(TK.NEWLINE)) { this.advance(); continue; }
      if (this.check(TK.INDENT)) {
        // peek ahead: if next after INDENT is NEWLINE, skip both
        const saved = this.pos;
        this.advance(); // skip INDENT
        if (this.check(TK.NEWLINE)) { this.advance(); continue; }
        this.pos = saved; // restore
        break;
      }
      break;
    }
  }

  currentIndentLevel() {
    if (this.check(TK.INDENT)) return this.peek().value;
    if (this.check(TK.NEWLINE) || this.check(TK.EOF)) return -1;
    return 0;
  }

  parse() {
    this.skipNewlines();
    // Detect if any FUNCTION tokens exist
    const hasFunctions = this.tokens.some(t => t.type === TK.FUNCTION);
    let body;
    if (hasFunctions) {
      body = this.parseFunctionList();
      return { type:'Program', hasFunctions: true, functions: body };
    } else {
      const stmts = this.parseBlock(0);
      return { type:'Program', hasFunctions: false,
        functions: [{ type:'FunctionDef', name:'Main', params:[], returnVar:null, returnType:'nothing', body: stmts }] };
    }
  }

  parseFunctionList() {
    const fns = [];
    this.skipNewlines();
    while (!this.check(TK.EOF)) {
      if (this.check(TK.FUNCTION)) {
        fns.push(this.parseFunctionDef());
      } else {
        throw ParseError(`Expected 'Function' keyword`, this.getLine());
      }
      this.skipNewlines();
    }
    return fns;
  }

  parseFunctionDef() {
    const line = this.getLine();
    this.eat(TK.FUNCTION, `Expected 'Function'`);
    const name = this.eatName();
    validateIdentifier(name, line);
    this.eat(TK.LPAREN, `Expected '(' after function name '${name}'`);
    const params = this.parseParamList();
    this.eat(TK.RPAREN, `Expected ')' after parameter list`);
    this.eat(TK.RETURNS, `Expected 'returns' after ')'`);
    // ReturnSpec: 'nothing' | Type [array(N)] Name
    let returnType, returnVar, returnIsArray = false, returnArraySize = null;
    if (this.check(TK.NOTHING)) {
      this.advance(); // consume 'nothing'
      returnType = 'nothing'; returnVar = null;
    } else if (this.check(TK.INTEGER) || this.check(TK.FLOAT)) {
      const rt = this.advance();
      returnType = rt.type === TK.INTEGER ? 'integer' : 'float';
      if (this.check(TK.ARRAY)) {
        this.advance(); // consume 'array'
        this.eat(TK.LPAREN, `Expected '(' after 'array' in return type`);
        if (this.check(TK.QUESTION)) { this.advance(); returnArraySize = null; }
        else if (this.peek().type === TK.INT_LIT) { returnArraySize = Number(this.advance().value); }
        else throw ParseError(`Expected array size or '?'`, this.getLine());
        this.eat(TK.RPAREN, `Expected ')' after array size in return type`);
        returnIsArray = true;
      }
      returnVar = this.eatName();
      validateIdentifier(returnVar, this.getLine());
    } else {
      throw ParseError(`Expected return type after 'returns'`, this.getLine());
    }
    this.eat(TK.NEWLINE, `Expected newline after function signature`);
    const body = this.parseBody(3, line, `Function '${name}'`);
    return { type:'FunctionDef', name, params, returnVar, returnType, returnIsArray, returnArraySize, body, line };
  }

  parseParamList() {
    const params = [];
    if (this.check(TK.RPAREN)) return params;
    params.push(this.parseParam());
    while (this.check(TK.COMMA)) {
      this.advance();
      params.push(this.parseParam());
    }
    return params;
  }

  parseParam() {
    const line = this.getLine();
    if (!this.check(TK.INTEGER) && !this.check(TK.FLOAT))
      throw ParseError(`Expected parameter type (integer or float)`, line);
    const typeToken = this.advance();
    const ptype = typeToken.type === TK.INTEGER ? 'integer' : 'float';
    // Check for array param: integer array(?) name  OR  integer array(9) name
    let isArray = false;
    if (this.check(TK.ARRAY)) {
      this.advance();
      this.eat(TK.LPAREN, `Expected '(' after 'array'`);
      if (this.check(TK.QUESTION)) { this.advance(); }
      else if (this.peek().type === TK.INT_LIT) { this.advance(); }
      else throw ParseError(`Expected array size or '?'`, this.getLine());
      this.eat(TK.RPAREN, `Expected ')'`);
      isArray = true;
    }
    const name = this.eatName();
    validateIdentifier(name, line);
    return { name, ptype, isArray, line };
  }

  parseBlock(expectedIndent) {
    const stmts = [];
    let seenNonDecl = false;
    this.skipNewlines();

    while (true) {
      // Check indent level
      const indentLevel = this.currentIndentLevel();
      if (indentLevel < 0) break; // NEWLINE/EOF = done
      if (indentLevel > expectedIndent) {
        // Nested blocks consume their own deeper lines, so a deeper line here is
        // never valid — previously it silently ended the program at this line.
        const ln = this.getLine();
        throw ParseError(
          `This line is indented ${indentLevel} spaces, but it should be indented ${expectedIndent}.`,
          ln,
          `Only lines inside an if, elseif, else, while, for, or Function are indented further, by 3 spaces per level.`
        );
      }
      if (indentLevel !== expectedIndent) break; // shallower: this block has ended

      // Consume indent token if present
      if (this.check(TK.INDENT)) this.advance();

      if (this.check(TK.NEWLINE) || this.check(TK.EOF)) break;

      const stmt = this.parseStatement(expectedIndent);
      if (!stmt) break;

      // Declarations must precede non-decl statements
      const isDecl = stmt.type === 'VarDecl' || stmt.type === 'ArrayDecl';
      if (isDecl && seenNonDecl) {
        throw ParseError(
          `Line ${stmt.line}: Variable declarations must appear at the top of the function, before any statements. Move the declaration of '${stmt.name}' to the top.`,
          stmt.line
        );
      }
      if (!isDecl) seenNonDecl = true;

      stmts.push(stmt);
      this.skipNewlines();
    }
    return stmts;
  }

  // Like parseBlock, but the block must contain at least one statement. An empty
  // body (the next line not indented) used to run silently with nothing in it.
  parseBody(expectedIndent, headerLine, what) {
    const stmts = this.parseBlock(expectedIndent);
    if (stmts.length === 0) {
      throw ParseError(
        `The ${what} needs at least one line below it, indented ${expectedIndent} spaces.`,
        headerLine,
        `Indent the lines that belong to it by 3 more spaces than the ${what} line.`
      );
    }
    return stmts;
  }

  parseStatement(indentLevel) {
    const t = this.peek();

    if (t.type === TK.INTEGER || t.type === TK.FLOAT) return this.parseVarOrArrayDecl();
    if (t.type === TK.IF)    return this.parseBranch(indentLevel);
    if (t.type === TK.WHILE) return this.parseWhile(indentLevel);
    if (t.type === TK.FOR)   return this.parseFor(indentLevel);
    if (t.type === TK.PUT)   return this.parsePut();

    // Built-in functions used as statements (SeedRandomNumbers)
    if (t.type === TK.SEEDRANDOMNUMBERS) return this.parseExprStmt();

    // Identifier or soft keyword → assignment or input
    if (t.type === TK.IDENTIFIER || SOFT_KW_AS_NAME.has(t.type)) {
      return this.parseAssignOrInput();
    }

    throw ParseError(`Unexpected token '${t.value}'`, t.line,
      `Line ${t.line}: '${t.value}' is not a valid statement here.`);
  }

  parseVarOrArrayDecl() {
    const line = this.getLine();
    const typeToken = this.advance(); // INTEGER or FLOAT
    const dataType = typeToken.type === TK.INTEGER ? 'integer' : 'float';

    // Check for array: integer array(N) name  OR  integer array(?) name
    if (this.check(TK.ARRAY)) {
      this.advance();
      this.eat(TK.LPAREN, `Expected '(' after 'array'`);
      let size = null;
      if (this.check(TK.QUESTION)) {
        this.advance();
        size = null;
      } else if (this.check(TK.INT_LIT)) {
        size = this.advance().value;
      } else {
        throw ParseError(`Expected array size or '?'`, this.getLine());
      }
      this.eat(TK.RPAREN, `Expected ')'`);
      const name = this.eatName();
      validateIdentifier(name, line);
      this.eat(TK.NEWLINE, `Expected newline after array declaration`);
      return { type:'ArrayDecl', name, dataType, size, line };
    }

    const name = this.eatName();
    validateIdentifier(name, line);
    this.eat(TK.NEWLINE, `Expected newline after variable declaration`);
    return { type:'VarDecl', name, dataType, line };
  }

  parseAssignOrInput() {
    const line = this.getLine();
    const name = this.eatName();

    // Array element assignment or input: name[expr] = ...
    if (this.check(TK.LBRACKET)) {
      this.advance();
      const index = this.parseCondExpr();
      this.eat(TK.RBRACKET, `Expected ']'`);
      this.eat(TK.ASSIGN, `Expected '=' after array access`);
      if (this.check(TK.GET)) {
        this.advance();
        this.eat(TK.NEXT, `Expected 'next' after 'Get'`);
        this.eat(TK.INPUT, `Expected 'input' after 'Get next'`);
        this.eat(TK.NEWLINE, `Expected newline`);
        return { type:'ArrayInput', name, index, line };
      }
      const value = this.parseCondExpr();
      this.eat(TK.NEWLINE, `Expected newline after assignment`);
      return { type:'ArrayAssign', name, index, value, line };
    }

    // .size access
    if (this.check(TK.DOT)) {
      this.advance();
      this.eat(TK.SIZE, `Expected 'size' after '.'`);
      this.eat(TK.ASSIGN, `Expected '=' after '.size'`);
      if (this.check(TK.GET)) {
        this.advance();
        this.eat(TK.NEXT, `Expected 'next'`);
        this.eat(TK.INPUT, `Expected 'input'`);
        this.eat(TK.NEWLINE, `Expected newline`);
        return { type:'SizeInput', name, line };
      }
      const value = this.parseCondExpr();
      this.eat(TK.NEWLINE, `Expected newline`);
      return { type:'SizeAssign', name, value, line };
    }

    // Regular assignment or user-function call as statement
    if (this.check(TK.LPAREN)) {
      // Function call as statement
      this.advance();
      const args = this.parseArgList();
      this.eat(TK.RPAREN, `Expected ')'`);
      this.eat(TK.NEWLINE, `Expected newline`);
      return { type:'ExprStmt', expr:{ type:'Call', name, args, line }, line };
    }

    this.eat(TK.ASSIGN, `Expected '=' after '${name}'`);

    // Get next input
    if (this.check(TK.GET)) {
      this.advance();
      this.eat(TK.NEXT, `Expected 'next' after 'Get'`);
      this.eat(TK.INPUT, `Expected 'input' after 'Get next'`);
      this.eat(TK.NEWLINE, `Expected newline`);
      return { type:'Input', name, line };
    }

    const value = this.parseCondExpr();
    this.eat(TK.NEWLINE, `Expected newline after assignment`);
    return { type:'Assign', name, value, line };
  }

  parsePut() {
    const line = this.getLine();
    this.eat(TK.PUT);
    const expr = this.parseCondExpr();
    let decimals = null;
    if (this.check(TK.WITH)) {
      this.advance();
      const n = this.eat(TK.INT_LIT, `Expected integer after 'with'`);
      decimals = n.value;
      this.eat(TK.DECIMAL, `Expected 'decimal' after number`);
      this.eat(TK.PLACES, `Expected 'places' after 'decimal'`);
    }
    this.eat(TK.TO, `Expected 'to' after expression in Put statement`);
    this.eat(TK.OUTPUT, `Expected 'output' after 'to'`);
    this.eat(TK.NEWLINE, `Expected newline after Put statement`);
    return { type:'Put', expr, decimals, line };
  }

  // End of an if / elseif / while condition. A single '=' here is almost always
  // a comparison written as an assignment, so say so (WCAG 3.3.3).
  eatConditionEnd(keyword) {
    const t = this.peek();
    if (t.type === TK.ASSIGN) {
      throw ParseError(`'=' can't be used in the '${keyword}' condition`, t.line,
        `To compare two values, use == (two equals signs). A single = assigns a value.`);
    }
    this.eat(TK.NEWLINE, `Expected newline after '${keyword}' condition`);
  }

  parseBranch(indentLevel) {
    const line = this.getLine();
    this.eat(TK.IF);
    const condLoc = { line };
    const condition = this.parseCondExpr();
    this.eatConditionEnd('if');
    const consequent = this.parseBody(indentLevel + 3, line, "'if'");
    const elseifs = [];
    let alternate = null;

    this.skipNewlines();
    while (this.currentIndentLevel() === indentLevel && this.check(TK.ELSEIF) ||
           (this.check(TK.INDENT) && this._peekAfterIndent(indentLevel) === TK.ELSEIF)) {
      if (this.check(TK.INDENT)) this.advance();
      const eiLine = this.getLine();
      this.eat(TK.ELSEIF);
      const eiCondLoc = { line: eiLine };
      const cond = this.parseCondExpr();
      this.eatConditionEnd('elseif');
      const body = this.parseBody(indentLevel + 3, eiLine, "'elseif'");
      elseifs.push({ condLoc: eiCondLoc, cond, body, line: eiLine });
      this.skipNewlines();
    }

    if (this._atTokenAtIndent(indentLevel, TK.ELSE)) {
      if (this.check(TK.INDENT)) this.advance();
      const elseLine = this.getLine();
      this.eat(TK.ELSE);
      this.eat(TK.NEWLINE, `Expected newline after 'else'`);
      alternate = this.parseBody(indentLevel + 3, elseLine, "'else'");
    }

    return { type:'If', condLoc, condition, consequent, elseifs, alternate, line };
  }

  _peekAfterIndent(expectedIndent) {
    if (!this.check(TK.INDENT)) return null;
    if (this.peek().value !== expectedIndent) return null;
    const saved = this.pos;
    this.advance();
    const t = this.peek().type;
    this.pos = saved;
    return t;
  }

  _atTokenAtIndent(expectedIndent, tokenType) {
    const saved = this.pos;
    this.skipNewlines();
    const indentLevel = this.currentIndentLevel();
    if (indentLevel === expectedIndent) {
      if (this.check(TK.INDENT)) { this.advance(); }
      if (this.check(tokenType)) { this.pos = saved; return true; }
    }
    this.pos = saved;
    return false;
  }

  parseWhile(indentLevel) {
    const line = this.getLine();
    const condLoc = { line };
    this.eat(TK.WHILE);
    const condition = this.parseCondExpr();
    this.eatConditionEnd('while');
    const body = this.parseBody(indentLevel + 3, line, "'while' loop");
    return { type:'While', condLoc, condition, body, line };
  }

  parseFor(indentLevel) {
    const line = this.getLine();
    const initLoc = { line };
    const condLoc = { line };
    const updateLoc = { line };
    this.eat(TK.FOR);
    // init: name = expr
    const initName = this.eatName();
    this.eat(TK.ASSIGN, `Expected '=' in for-loop initializer`);
    const initValue = this.parseCondExpr();
    const init = { type:'Assign', name: initName, value: initValue, line };
    this.eat(TK.SEMICOLON, `Expected ';' after for-loop initializer`);
    // condition
    const condition = this.parseCondExpr();
    this.eat(TK.SEMICOLON, `Expected ';' after for-loop condition`);
    // update: name = expr
    const updateName = this.eatName();
    this.eat(TK.ASSIGN, `Expected '=' in for-loop update`);
    const updateValue = this.parseCondExpr();
    const update = { type:'Assign', name: updateName, value: updateValue, line };
    this.eat(TK.NEWLINE, `Expected newline after for-loop header`);
    const body = this.parseBody(indentLevel + 3, line, "'for' loop");
    return { type:'For', initLoc, condLoc, updateLoc, init, condition, update, body, line };
  }

  parseExprStmt() {
    const line = this.getLine();
    const expr = this.parsePrimary();
    this.eat(TK.NEWLINE, `Expected newline after statement`);
    return { type:'ExprStmt', expr, line };
  }

  parseArgList() {
    const args = [];
    if (this.check(TK.RPAREN)) return args;
    args.push(this.parseCondExpr());
    while (this.check(TK.COMMA)) {
      this.advance();
      args.push(this.parseCondExpr());
    }
    return args;
  }

  // Expression parsers (correct precedence)
  parseCondExpr() { return this.parseOr(); }

  parseOr() {
    let left = this.parseAnd();
    while (this.check(TK.OR)) {
      const line = this.getLine();
      this.advance();
      const right = this.parseAnd();
      left = { type:'BinOp', op:'or', left, right, line };
    }
    return left;
  }

  parseAnd() {
    let left = this.parseNot();
    while (this.check(TK.AND)) {
      const line = this.getLine();
      this.advance();
      const right = this.parseNot();
      left = { type:'BinOp', op:'and', left, right, line };
    }
    return left;
  }

  parseNot() {
    if (this.check(TK.NOT)) {
      const line = this.getLine();
      this.advance();
      const operand = this.parseNot();
      return { type:'UnaryOp', op:'not', operand, line };
    }
    return this.parseComparison();
  }

  parseComparison() {
    let left = this.parseArith();
    const CMP_OPS = { [TK.LT]:'<', [TK.GT]:'>', [TK.LTE]:'<=', [TK.GTE]:'>=', [TK.EQ]:'==', [TK.NEQ]:'!=' };
    if (CMP_OPS[this.peek().type]) {
      const line = this.getLine();
      const op = CMP_OPS[this.advance().type];
      const right = this.parseArith();
      return { type:'BinOp', op, left, right, line };
    }
    return left;
  }

  parseArith() {
    let left = this.parseTerm();
    while (this.check(TK.PLUS) || this.check(TK.MINUS)) {
      const line = this.getLine();
      const op = this.advance().value;
      const right = this.parseTerm();
      left = { type:'BinOp', op, left, right, line };
    }
    return left;
  }

  parseTerm() {
    let left = this.parseUnary();
    while (this.check(TK.STAR) || this.check(TK.SLASH) || this.check(TK.PERCENT)) {
      const line = this.getLine();
      const op = this.advance().value;
      const right = this.parseUnary();
      left = { type:'BinOp', op, left, right, line };
    }
    return left;
  }

  parseUnary() {
    if (this.check(TK.MINUS)) {
      const line = this.getLine();
      this.advance();
      const operand = this.parsePrimary();
      return { type:'UnaryOp', op:'-', operand, line };
    }
    return this.parsePrimary();
  }

  parsePrimary() {
    const t = this.peek();
    const line = t.line;

    if (t.type === TK.LPAREN) {
      this.advance();
      const expr = this.parseCondExpr();
      this.eat(TK.RPAREN, `Expected ')'`);
      return expr;
    }

    if (t.type === TK.INT_LIT) { this.advance(); return { type:'Literal', dataType:'integer', value: t.value, line }; }
    if (t.type === TK.FLOAT_LIT) { this.advance(); return { type:'Literal', dataType:'float', value: t.value, line }; }
    if (t.type === TK.STRING_LIT) { this.advance(); return { type:'Literal', dataType:'string', value: t.value, line }; }

    // Built-in function calls
    const BUILTINS = { [TK.SQUAREROOT]:'SquareRoot', [TK.RAISETOPOWER]:'RaiseToPower',
      [TK.ABSOLUTEVALUE]:'AbsoluteValue', [TK.RANDOMNUMBER]:'RandomNumber',
      [TK.SEEDRANDOMNUMBERS]:'SeedRandomNumbers' };
    if (BUILTINS[t.type]) {
      this.advance();
      this.eat(TK.LPAREN, `Expected '(' after '${BUILTINS[t.type]}'`);
      const args = this.parseArgList();
      this.eat(TK.RPAREN, `Expected ')'`);
      return { type:'Call', name: BUILTINS[t.type], args, line };
    }

    // Identifier: array access, size access, function call, or variable
    if (t.type === TK.IDENTIFIER || SOFT_KW_AS_NAME.has(t.type)) {
      const name = this.eatName();

      if (this.check(TK.LBRACKET)) {
        this.advance();
        const index = this.parseCondExpr();
        this.eat(TK.RBRACKET, `Expected ']'`);
        return { type:'ArrayAccess', name, index, line };
      }

      if (this.check(TK.DOT)) {
        this.advance();
        this.eat(TK.SIZE, `Expected 'size' after '.'`);
        return { type:'SizeAccess', name, line };
      }

      if (this.check(TK.LPAREN)) {
        this.advance();
        const args = this.parseArgList();
        this.eat(TK.RPAREN, `Expected ')'`);
        return { type:'Call', name, args, line };
      }

      return { type:'Var', name, line };
    }

    throw ParseError(`Unexpected token '${t.value}' in expression`, line,
      `Line ${line}: '${t.value}' is not valid here in an expression.`);
  }
}

/* ============================================================
   SECTION 3 — RUNTIME TYPES
   ============================================================ */

function RuntimeError(message, line, hint) {
  return { name:'RuntimeError', message, line: line || null, hint: hint || '' };
}

class CoralArray {
  constructor(size, dataType) {
    this.dataType = dataType;
    this._size = size !== null ? size : 0;
    this._sizeSet = size !== null;
    this.data = size !== null ? new Array(size).fill(0) : [];
  }

  get size() { return this._size; }

  setSize(n, line) {
    const MAX = 100000;
    if (this._sizeSet) throw RuntimeError(`Array size already set`, line,
      `Line ${line}: This array's size was already set and cannot be changed.`);
    if (n > MAX) throw RuntimeError(`Array size ${n} exceeds maximum`, line,
      `Line ${line}: Array size ${n} is too large. Maximum is ${MAX.toLocaleString()}.`);
    if (n < 0) throw RuntimeError(`Array size cannot be negative`, line,
      `Line ${line}: Array size must be a non-negative integer.`);
    this._size = n;
    this._sizeSet = true;
    this.data = new Array(n).fill(0);
  }

  get(idx, line) {
    if (!this._sizeSet) throw RuntimeError(`Array size not set`, line,
      `Line ${line}: You must set this array's size before accessing elements.`);
    if (idx < 0 || idx >= this._size) throw RuntimeError(`Index ${idx} out of bounds`, line,
      `Line ${line}: Index ${idx} is out of bounds for an array of size ${this._size}. Valid indices are 0 to ${this._size - 1}.`);
    return this.data[idx];
  }

  set(idx, val, line) {
    if (!this._sizeSet) throw RuntimeError(`Array size not set`, line,
      `Line ${line}: You must set this array's size before assigning elements.`);
    if (idx < 0 || idx >= this._size) throw RuntimeError(`Index ${idx} out of bounds`, line,
      `Line ${line}: Index ${idx} is out of bounds for an array of size ${this._size}. Valid indices are 0 to ${this._size - 1}.`);
    this.data[idx] = val;
  }

  clone() {
    const c = new CoralArray(null, this.dataType);
    c._size = this._size; c._sizeSet = this._sizeSet;
    c.data = [...this.data];
    return c;
  }
}

class Scope {
  constructor() { this._vars = new Map(); }

  declare(name, value, declaredType) {
    this._vars.set(name, { value, declaredType, initialized: false });
  }

  get(name, line) {
    const entry = this._vars.get(name);
    if (!entry) throw RuntimeError(`Variable '${name}' is not declared`, line,
      `Line ${line}: '${name}' has not been declared. Add 'integer ${name}' or 'float ${name}' at the top of your function.`);
    return entry.value;
  }

  set(name, value, line) {
    const entry = this._vars.get(name);
    if (!entry) throw RuntimeError(`Variable '${name}' is not declared`, line,
      `Line ${line}: '${name}' has not been declared.`);
    entry.value = value;
    entry.initialized = true;
  }

  getType(name) { return this._vars.get(name)?.declaredType; }
  isInitialized(name) { return this._vars.get(name)?.initialized ?? false; }
  allVars() { return new Map(this._vars); }
}

function formatValue(val, declaredType, decimals) {
  if (decimals !== null && decimals !== undefined) return Number(val).toFixed(decimals);
  if (declaredType === 'float') {
    return Number.isInteger(val) ? val.toFixed(1) : String(val);
  }
  return String(Math.trunc(Number(val)));
}

/* ============================================================
   SECTION 4 — INTERPRETER (expression evaluation)
   ============================================================ */

class Interpreter {
  constructor() {
    this._rngState = Date.now() >>> 0;  // auto-seed so each run differs without SeedRandomNumbers
  }

  seedRng(n) { this._rngState = (n >>> 0); }
  rng() {
    this._rngState = (Math.imul(this._rngState, 1664525) + 1013904223) >>> 0;
    return this._rngState / 0x100000000;
  }

  coerce(val, type, line) {
    if (type === 'integer') return Math.trunc(Number(val));
    if (type === 'float')   return Number(val);
    return val;
  }

  evalTyped(node, scope) {
    switch (node.type) {
      case 'Literal':
        return { val: node.value, isFloat: node.dataType === 'float' };

      // An already-computed value: genEvalTyped substitutes these for sub-expressions
      // it evaluated itself (because they call user functions), then hands the rest of
      // the expression back here so the operator rules live in one place.
      case 'Value':
        return { val: node.val, isFloat: node.isFloat };

      case 'Var': {
        const val = scope.get(node.name, node.line);
        return { val, isFloat: scope.getType(node.name) === 'float' };
      }

      case 'ArrayAccess': {
        const arr = scope.get(node.name, node.line);
        if (!(arr instanceof CoralArray))
          throw RuntimeError(`'${node.name}' is not an array`, node.line);
        const idx = Math.trunc(this.eval(node.index, scope));
        return { val: arr.get(idx, node.line), isFloat: arr.dataType === 'float' };
      }

      case 'SizeAccess': {
        const arr = scope.get(node.name, node.line);
        if (!(arr instanceof CoralArray))
          throw RuntimeError(`'${node.name}' is not an array`, node.line);
        return { val: arr.size, isFloat: false };
      }

      case 'UnaryOp': {
        if (node.op === '-') {
          const { val, isFloat } = this.evalTyped(node.operand, scope);
          return { val: -val, isFloat };
        }
        if (node.op === 'not') {
          const { val } = this.evalTyped(node.operand, scope);
          if (typeof val !== 'boolean')
            throw RuntimeError(`'not' requires a boolean`, node.line,
              `Line ${node.line}: 'not' can only be applied to a boolean (true/false) expression.`);
          return { val: !val, isFloat: false };
        }
        break;
      }

      case 'BinOp': {
        const L = this.evalTyped(node.left, scope);
        const R = this.evalTyped(node.right, scope);
        const lv = L.val, rv = R.val;

        if (node.op === 'and') return { val: Boolean(lv) && Boolean(rv), isFloat: false };
        if (node.op === 'or')  return { val: Boolean(lv) || Boolean(rv), isFloat: false };

        const CMP = { '<': (a,b)=>a<b, '>': (a,b)=>a>b, '<=': (a,b)=>a<=b,
                      '>=': (a,b)=>a>=b, '==': (a,b)=>a===b, '!=': (a,b)=>a!==b };
        if (CMP[node.op]) return { val: CMP[node.op](lv, rv), isFloat: false };

        const isFloat = L.isFloat || R.isFloat;
        if (node.op === '+') return { val: lv + rv, isFloat };
        if (node.op === '-') return { val: lv - rv, isFloat };
        if (node.op === '*') return { val: lv * rv, isFloat };
        if (node.op === '/') {
          if (rv === 0) throw RuntimeError(`Division by zero`, node.line,
            `Line ${node.line}: Cannot divide by zero.`);
          const result = lv / rv;
          return { val: isFloat ? result : Math.trunc(result), isFloat };
        }
        if (node.op === '%') {
          if (rv === 0) throw RuntimeError(`Modulo by zero`, node.line,
            `Line ${node.line}: Cannot compute remainder with divisor zero.`);
          return { val: isFloat ? lv % rv : Math.trunc(lv) % Math.trunc(rv), isFloat };
        }
        break;
      }

      case 'Call':
        return this.evalCall(node, scope);
    }
    throw RuntimeError(`Unknown expression node '${node.type}'`, node.line);
  }

  eval(node, scope) { return this.evalTyped(node, scope).val; }

  evalCall(node, scope) {
    const BUILTINS = {
      'SquareRoot':        (args) => ({ val: Math.sqrt(args[0]),       isFloat: true }),
      'RaiseToPower':      (args) => ({ val: Math.pow(args[0], args[1]), isFloat: true }),
      'AbsoluteValue':     (args) => ({ val: Math.abs(args[0]),         isFloat: true }),
      'RandomNumber':      (args, nd) => {
        if (args.length !== 2) throw RuntimeError(
          `RandomNumber requires 2 arguments`, nd.line,
          `Line ${nd.line}: RandomNumber(lower, upper) requires a lower and upper bound. Example: RandomNumber(1, 10)`);
        const lo = Math.trunc(args[0]), hi = Math.trunc(args[1]);
        if (lo > hi) throw RuntimeError(
          `RandomNumber lower bound exceeds upper bound`, nd.line,
          `Line ${nd.line}: RandomNumber lower bound (${lo}) must be less than or equal to upper bound (${hi}).`);
        return { val: Math.floor(this.rng() * (hi - lo + 1)) + lo, isFloat: false };
      },
      'SeedRandomNumbers': (args, nd) => {
        if (args.length !== 1) throw RuntimeError(
          `SeedRandomNumbers requires 1 argument`, nd.line,
          `Line ${nd.line}: SeedRandomNumbers(seed) requires exactly one integer seed value.`);
        this.seedRng(args[0]);
        return { val: null, isFloat: false };
      },
    };

    if (BUILTINS[node.name]) {
      const argVals = node.args.map(a => this.eval(a, scope));
      return BUILTINS[node.name](argVals, node);
    }

    // User-defined functions never reach here: genEvalTyped (Section 5) runs them on
    // the step-by-step executor, so they behave the same wherever they're called.
    throw RuntimeError(`Unknown function '${node.name}'`, node.line,
      `Line ${node.line}: '${node.name}' is not defined.`);
  }
}

/* ============================================================
   SECTION 5 — GENERATOR EXECUTOR
   ============================================================ */

// Does this expression call a user-defined function anywhere inside it? Cached per
// AST node; expressions without one take the fast path through Interpreter.evalTyped.
const _userCallCache = new WeakMap();
function hasUserCall(node, functions) {
  if (!node || typeof node !== 'object') return false;
  let r = _userCallCache.get(node);
  if (r !== undefined) return r;
  switch (node.type) {
    case 'Call':        r = functions.has(node.name) || node.args.some(a => hasUserCall(a, functions)); break;
    case 'ArrayAccess': r = hasUserCall(node.index, functions); break;
    case 'UnaryOp':     r = hasUserCall(node.operand, functions); break;
    case 'BinOp':       r = hasUserCall(node.left, functions) || hasUserCall(node.right, functions); break;
    default:            r = false;
  }
  _userCallCache.set(node, r);
  return r;
}

// Evaluate an expression on the step-by-step executor. User function calls anywhere
// in it (`total + GradePoints(g)`, `if IsEven(n)`, `F(G(x))`) run through genCall, so
// they can be stepped into and get the same Put/input/recursion handling as a call
// on a line of its own. Sub-expressions are evaluated left to right, as before.
function* genEvalTyped(node, scope, ctx) {
  if (!hasUserCall(node, ctx.functions)) return ctx.interp.evalTyped(node, scope);
  const V = r => ({ type: 'Value', val: r.val, isFloat: r.isFloat, line: node.line });
  switch (node.type) {
    case 'Call': {
      const args = [];
      for (const a of node.args) args.push(yield* genEvalTyped(a, scope, ctx));
      if (ctx.functions.has(node.name)) return yield* genCall(node, args, ctx);
      return ctx.interp.evalCall({ ...node, args: args.map(V) }, scope); // built-in with a user call in its args
    }
    case 'ArrayAccess': {
      const idx = yield* genEvalTyped(node.index, scope, ctx);
      return ctx.interp.evalTyped({ ...node, index: V(idx) }, scope);
    }
    case 'UnaryOp': {
      const operand = yield* genEvalTyped(node.operand, scope, ctx);
      return ctx.interp.evalTyped({ ...node, operand: V(operand) }, scope);
    }
    case 'BinOp': {
      const left = yield* genEvalTyped(node.left, scope, ctx);
      const right = yield* genEvalTyped(node.right, scope, ctx);
      return ctx.interp.evalTyped({ ...node, left: V(left), right: V(right) }, scope);
    }
  }
  return ctx.interp.evalTyped(node, scope);
}

function* genEval(node, scope, ctx) {
  return (yield* genEvalTyped(node, scope, ctx)).val;
}

// Take the next value from Program Inputs as a number, with the same messages for
// every kind of input statement.
function readNumberInput(ctx, line) {
  if (ctx.inputQueue.length === 0)
    throw RuntimeError(`No more inputs`, line,
      `Line ${line}: Input required but no more inputs are available. Add more values in the Program Inputs box and restart.`);
  const raw = ctx.inputQueue.shift();
  const parsed = parseFloat(raw);
  if (isNaN(parsed)) throw RuntimeError(`Invalid input '${raw}'`, line,
    `Line ${line}: '${raw}' is not a valid number.`);
  return parsed;
}

function* genBlock(stmts, scope, ctx) {
  for (const stmt of stmts) yield* genExec(stmt, scope, ctx);
}

function* genExec(node, scope, ctx) {
  switch (node.type) {

    case 'VarDecl':
      scope.declare(node.name, node.dataType === 'integer' ? 0 : 0.0, node.dataType);
      yield { loc: { line: node.line }, scope, callStack: ctx.callStack };
      break;

    case 'ArrayDecl':
      scope.declare(node.name, new CoralArray(node.size, node.dataType), node.dataType+'[]');
      yield { loc: { line: node.line }, scope, callStack: ctx.callStack };
      break;

    case 'Input': {
      yield { loc: { line: node.line }, scope, callStack: ctx.callStack };
      const parsed = readNumberInput(ctx, node.line);
      scope.set(node.name, ctx.interp.coerce(parsed, scope.getType(node.name), node.line), node.line);
      break;
    }

    case 'ArrayInput': {
      yield { loc: { line: node.line }, scope, callStack: ctx.callStack };
      const arr = scope.get(node.name, node.line);
      const idx = Math.trunc(yield* genEval(node.index, scope, ctx));
      const parsed = readNumberInput(ctx, node.line);
      arr.set(idx, ctx.interp.coerce(parsed, arr.dataType, node.line), node.line);
      break;
    }

    case 'SizeInput': {
      yield { loc: { line: node.line }, scope, callStack: ctx.callStack };
      const arr = scope.get(node.name, node.line);
      const n = Math.trunc(readNumberInput(ctx, node.line));
      arr.setSize(n, node.line);
      break;
    }

    case 'Assign': {
      yield { loc: { line: node.line }, scope, callStack: ctx.callStack };
      const rawVal = yield* genEval(node.value, scope, ctx);
      const declType = scope.getType(node.name);
      scope.set(node.name, ctx.interp.coerce(rawVal, declType, node.line), node.line);
      break;
    }

    case 'ArrayAssign': {
      yield { loc: { line: node.line }, scope, callStack: ctx.callStack };
      const arr = scope.get(node.name, node.line);
      const idx = Math.trunc(yield* genEval(node.index, scope, ctx));
      const rawVal = yield* genEval(node.value, scope, ctx);
      arr.set(idx, ctx.interp.coerce(rawVal, arr.dataType, node.line), node.line);
      break;
    }

    case 'SizeAssign': {
      yield { loc: { line: node.line }, scope, callStack: ctx.callStack };
      const arr = scope.get(node.name, node.line);
      const n = Math.trunc(yield* genEval(node.value, scope, ctx));
      arr.setSize(n, node.line);
      break;
    }

    case 'Put': {
      yield { loc: { line: node.line }, scope, callStack: ctx.callStack };
      const { val, isFloat } = yield* genEvalTyped(node.expr, scope, ctx);
      const exprType = node.expr.type === 'Var' ? scope.getType(node.expr.name) : (isFloat ? 'float' : 'integer');
      const str = typeof val === 'string' ? val : formatValue(val, exprType, node.decimals);
      ctx.output.push(str);
      break;
    }

    case 'If': {
      yield { loc: node.condLoc, scope, callStack: ctx.callStack };
      const taken = yield* genEval(node.condition, scope, ctx);
      if (taken) {
        yield* genBlock(node.consequent, scope, ctx);
      } else {
        let found = false;
        for (const ei of node.elseifs) {
          yield { loc: ei.condLoc, scope, callStack: ctx.callStack };
          if ((yield* genEval(ei.cond, scope, ctx))) {
            yield* genBlock(ei.body, scope, ctx);
            found = true; break;
          }
        }
        if (!found && node.alternate) {
          yield* genBlock(node.alternate, scope, ctx);
        }
      }
      break;
    }

    case 'While': {
      let guard = 0;
      while (true) {
        yield { loc: node.condLoc, scope, callStack: ctx.callStack };
        if (!(yield* genEval(node.condition, scope, ctx))) break;
        if (++guard > 100000) throw RuntimeError(`Infinite loop`, node.line,
          `Line ${node.line}: Loop ran over 100,000 iterations. Check your loop condition — it may never become false.`);
        yield* genBlock(node.body, scope, ctx);
      }
      break;
    }

    case 'For': {
      // Init
      yield { loc: { line: node.line, part: 'forInit' }, scope, callStack: ctx.callStack };
      const initV = yield* genEval(node.init.value, scope, ctx);
      scope.set(node.init.name, ctx.interp.coerce(initV, scope.getType(node.init.name), node.line), node.line);
      let forGuard = 0;
      while (true) {
        // Condition
        yield { loc: { line: node.line, part: 'forCond' }, scope, callStack: ctx.callStack };
        if (!(yield* genEval(node.condition, scope, ctx))) break;
        if (++forGuard > 100000) throw RuntimeError(`Infinite loop`, node.line,
          `Line ${node.line}: For loop ran over 100,000 iterations.`);
        // Body
        yield* genBlock(node.body, scope, ctx);
        // Update
        yield { loc: { line: node.line, part: 'forUpdate' }, scope, callStack: ctx.callStack };
        const updV = yield* genEval(node.update.value, scope, ctx);
        scope.set(node.update.name, ctx.interp.coerce(updV, scope.getType(node.update.name), node.line), node.line);
      }
      break;
    }

    case 'ExprStmt': {
      yield { loc: { line: node.line }, scope, callStack: ctx.callStack };
      yield* genEvalTyped(node.expr, scope, ctx);
      break;
    }
  }
}

// argResults: the already-evaluated arguments ({ val, isFloat }), from genEvalTyped.
function* genCall(callNode, argResults, ctx) {
  const fn = ctx.functions.get(callNode.name);
  if (!fn) throw RuntimeError(`Unknown function '${callNode.name}'`, callNode.line);

  if (++ctx.callDepth > 500)
    throw RuntimeError(`Maximum call depth exceeded`, callNode.line,
      `Line ${callNode.line}: Too many nested function calls. Check for infinite recursion.`);

  const argVals = argResults.map(r => r.val);
  const fnScope = new Scope();

  // Bind params — array params passed by reference (same CoralArray object)
  fn.params.forEach((p, i) => {
    if (p.isArray) {
      fnScope.declare(p.name, argVals[i], p.ptype + '[]');
      fnScope.set(p.name, argVals[i], callNode.line);
    } else {
      fnScope.declare(p.name, 0, p.ptype);
      fnScope.set(p.name, ctx.interp.coerce(argVals[i], p.ptype, callNode.line), callNode.line);
    }
  });
  if (fn.returnVar) {
    if (fn.returnIsArray) {
      fnScope.declare(fn.returnVar, new CoralArray(fn.returnArraySize ?? null, fn.returnType), fn.returnType + '[]');
    } else {
      fnScope.declare(fn.returnVar, fn.returnType === 'integer' ? 0 : 0.0, fn.returnType);
    }
  }

  const frame = { label: fn.name, scope: fnScope, kind: 'function', fn,
    paramNames: new Set(fn.params.map(p => p.name)), returnVar: fn.returnVar };
  ctx.callStack.push(frame);

  // Stop on the function header first, so students see the parameters receive
  // their values and the return variable start out before the body runs.
  yield { loc: { line: fn.line, part: 'entering' }, scope: fnScope, callStack: ctx.callStack };

  yield* genBlock(fn.body, fnScope, ctx);

  // Extra yield so students can see the final variable state (including return value)
  // while still inside the function, before control returns to the caller.
  yield { loc: { line: fn.line, part: 'returning' }, scope: fnScope, callStack: ctx.callStack };

  ctx.callStack.pop();
  ctx.callDepth--;

  if (fn.returnVar) {
    const rv = fnScope.get(fn.returnVar, callNode.line);
    return { val: rv, isFloat: fn.returnType === 'float' };
  }
  return { val: null, isFloat: false };
}

function* genProgram(ast, inputQueue, output) {
  const functions = new Map();
  for (const fn of ast.functions) functions.set(fn.name, fn);

  const interp = new Interpreter();

  const mainFn = functions.get('Main');
  if (!mainFn) throw RuntimeError(`No Main function`, 1,
    `No 'Main' function found. When using Function definitions, you must include 'Function Main() returns nothing'.`);

  const scope = new Scope();
  if (mainFn.returnVar) {
    scope.declare(mainFn.returnVar, mainFn.returnType === 'integer' ? 0 : 0.0, mainFn.returnType);
  }

  const callStack = [{ label:'Main', scope, kind:'main', paramNames: new Set(), returnVar: mainFn.returnVar }];
  const ctx = { interp, functions, output, inputQueue, callStack, callDepth: 0 };

  yield* genBlock(mainFn.body, scope, ctx);
  // Final yield exposes complete state
  yield { loc: null, scope, callStack };
}

/* ============================================================
   SECTION 6 — SYNTAX HIGHLIGHTING
   ============================================================ */

function escHtml(s) {
  return String(s)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

const HL_CLASS = {
  [TK.INTEGER]:'hl-type', [TK.FLOAT]:'hl-type',
  [TK.IF]:'hl-keyword', [TK.ELSEIF]:'hl-keyword', [TK.ELSE]:'hl-keyword',
  [TK.WHILE]:'hl-keyword', [TK.FOR]:'hl-keyword',
  [TK.PUT]:'hl-keyword', [TK.TO]:'hl-keyword', [TK.OUTPUT]:'hl-keyword',
  [TK.GET]:'hl-keyword', [TK.NEXT]:'hl-keyword', [TK.INPUT]:'hl-keyword',
  [TK.FUNCTION]:'hl-keyword', [TK.RETURNS]:'hl-keyword', [TK.NOTHING]:'hl-keyword',
  [TK.ARRAY]:'hl-keyword', [TK.AND]:'hl-keyword', [TK.OR]:'hl-keyword', [TK.NOT]:'hl-keyword',
  [TK.SQUAREROOT]:'hl-builtin', [TK.RAISETOPOWER]:'hl-builtin',
  [TK.ABSOLUTEVALUE]:'hl-builtin', [TK.RANDOMNUMBER]:'hl-builtin',
  [TK.SEEDRANDOMNUMBERS]:'hl-builtin',
  [TK.STRING_LIT]:'hl-string',
  [TK.INT_LIT]:'hl-number', [TK.FLOAT_LIT]:'hl-number',
  [TK.PLUS]:'hl-operator', [TK.MINUS]:'hl-operator', [TK.STAR]:'hl-operator',
  [TK.SLASH]:'hl-operator', [TK.PERCENT]:'hl-operator',
  [TK.LT]:'hl-operator', [TK.GT]:'hl-operator', [TK.LTE]:'hl-operator',
  [TK.GTE]:'hl-operator', [TK.EQ]:'hl-operator', [TK.NEQ]:'hl-operator',
  [TK.ASSIGN]:'hl-operator',
};

function highlightSource(src) {
  if (!src) return '';
  let html = '';
  let pos = 0;

  // Process line by line for comment detection
  const lines = src.split('\n');
  let charPos = 0;

  for (let li = 0; li < lines.length; li++) {
    const line = lines[li];
    const lineStart = charPos;
    const lineEnd = charPos + line.length;

    // Check for full-line comment
    const trimmed = line.trimStart();
    if (trimmed.startsWith('//')) {
      html += `<span class="hl-comment">${escHtml(line)}</span>`;
      if (li < lines.length - 1) html += '\n';
      charPos += line.length + 1;
      continue;
    }

    // Check for inline comment (error — just highlight in red to draw attention)
    const commentIdx = findInlineComment(line);
    if (commentIdx !== -1) {
      html += escHtml(line.slice(0, commentIdx));
      html += `<span class="hl-comment" style="color:var(--error)">${escHtml(line.slice(commentIdx))}</span>`;
      if (li < lines.length - 1) html += '\n';
      charPos += line.length + 1;
      continue;
    }

    // Lex the line for highlighting
    try {
      const tokens = lexLine(line, li + 1);
      let col = 0;
      for (const tok of tokens) {
        if (tok.col > col) html += escHtml(line.slice(col, tok.col));
        const cls = HL_CLASS[tok.type];
        if (cls) {
          html += `<span class="${cls}">${escHtml(tok.text)}</span>`;
        } else {
          html += escHtml(tok.text);
        }
        col = tok.col + tok.text.length;
      }
      if (col < line.length) html += escHtml(line.slice(col));
    } catch(e) {
      html += escHtml(line);
    }

    if (li < lines.length - 1) html += '\n';
    charPos += line.length + 1;
  }

  return html;
}

// Minimal line-level lexer returning {type, text, col} for highlighting
function lexLine(line, lineNum) {
  const toks = [];
  let i = 0;

  while (i < line.length) {
    const ch = line[i];
    if (ch === ' ' || ch === '\t') { i++; continue; }

    // String literal
    if (ch === '"') {
      const start = i; i++;
      while (i < line.length && line[i] !== '"') {
        if (line[i] === '\\') i++;
        i++;
      }
      if (i < line.length) i++; // closing "
      toks.push({ type: TK.STRING_LIT, text: line.slice(start, i), col: start });
      continue;
    }

    // Number
    if (ch >= '0' && ch <= '9') {
      const start = i;
      let isFloat = false;
      while (i < line.length && ((line[i] >= '0' && line[i] <= '9') || line[i] === '.')) {
        if (line[i] === '.') isFloat = true;
        i++;
      }
      toks.push({ type: isFloat ? TK.FLOAT_LIT : TK.INT_LIT, text: line.slice(start, i), col: start });
      continue;
    }

    // Identifier / keyword
    if ((ch >= 'a' && ch <= 'z') || (ch >= 'A' && ch <= 'Z') || ch === '_') {
      const start = i;
      while (i < line.length && ((line[i] >= 'a' && line[i] <= 'z') || (line[i] >= 'A' && line[i] <= 'Z') || (line[i] >= '0' && line[i] <= '9') || line[i] === '_')) i++;
      const word = line.slice(start, i);
      const kw = KEYWORDS.get(word);
      toks.push({ type: kw || TK.IDENTIFIER, text: word, col: start });
      continue;
    }

    // Two-char operators
    if (i + 1 < line.length) {
      const two = line.slice(i, i+2);
      const twoMap = { '<=': TK.LTE, '>=': TK.GTE, '==': TK.EQ, '!=': TK.NEQ };
      if (twoMap[two]) { toks.push({ type: twoMap[two], text: two, col: i }); i += 2; continue; }
    }

    // Single-char
    const oneMap = { '=':TK.ASSIGN, '+':TK.PLUS, '-':TK.MINUS, '*':TK.STAR, '/':TK.SLASH,
      '%':TK.PERCENT, '<':TK.LT, '>':TK.GT };
    if (oneMap[ch]) { toks.push({ type: oneMap[ch], text: ch, col: i }); i++; continue; }

    i++; // unknown char — skip
  }
  return toks;
}

/* ============================================================
   SECTION 7 — FLOWCHART
   ============================================================ */

const FC = {
  NODE_W: 160, NODE_H: 40,
  DIAMOND_W: 180, DIAMOND_H: 80,
  OVAL_W: 120, OVAL_H: 36,
  VERT_GAP: 28,
  BRANCH_OFFSET: 230,  // horizontal offset from main cx to branch cx
  FONT_SIZE: 11, CHARS_PER_LINE: 22,
  PARA_SHEAR: 12,
};

// Geometry tiers — applied via Object.assign(FC, FC_TIERS[size]) on text-size change
const FC_TIERS = {
  normal:    { FONT_SIZE:12, NODE_W:160, NODE_H:40,  DIAMOND_W:180, DIAMOND_H:80,  OVAL_W:120, OVAL_H:36, VERT_GAP:28, BRANCH_OFFSET:230, CHARS_PER_LINE:22, PARA_SHEAR:12 },
  large:     { FONT_SIZE:15, NODE_W:195, NODE_H:48,  DIAMOND_W:220, DIAMOND_H:97,  OVAL_W:145, OVAL_H:44, VERT_GAP:34, BRANCH_OFFSET:280, CHARS_PER_LINE:20, PARA_SHEAR:14 },
  xl:        { FONT_SIZE:18, NODE_W:240, NODE_H:60,  DIAMOND_W:270, DIAMOND_H:120, OVAL_W:180, OVAL_H:54, VERT_GAP:42, BRANCH_OFFSET:345, CHARS_PER_LINE:18, PARA_SHEAR:18 },
  projector: { FONT_SIZE:22, NODE_W:300, NODE_H:75,  DIAMOND_W:340, DIAMOND_H:150, OVAL_W:225, OVAL_H:68, VERT_GAP:52, BRANCH_OFFSET:430, CHARS_PER_LINE:16, PARA_SHEAR:22 },
};

let _nodeId = 0;
function newNodeId() { return 'fc' + (++_nodeId); }

function exprText(node) {
  if (!node) return '';
  switch (node.type) {
    case 'Literal': return typeof node.value === 'string'
      ? `"${node.value.replace(/\\/g, '\\\\').replace(/\n/g, '\\n').replace(/\t/g, '\\t')}"`
      : String(node.value);
    case 'Var': return node.name;
    case 'ArrayAccess': return `${node.name}[${exprText(node.index)}]`;
    case 'SizeAccess': return `${node.name}.size`;
    case 'UnaryOp': return node.op === '-' ? `-${exprText(node.operand)}` : `not ${exprText(node.operand)}`;
    case 'BinOp': return `${exprText(node.left)} ${node.op} ${exprText(node.right)}`;
    case 'Call': return `${node.name}(${node.args.map(exprText).join(', ')})`;
    default: return '?';
  }
}

/*
  Layout strategy:
  - Main spine nodes sit centered at `ls.cx` stacking top-to-bottom.
  - Branch bodies (True/loop) are placed at `ls.cx + BRANCH_OFFSET`.
  - placeBlock() accepts and returns arrays of "previous IDs" (multi-exit support for If).
  - Positions are computed in a single recursive pass while building the graph.
*/

function buildFlowchartGraph(ast) {
  _nodeId = 0;

  // Layout state (mutated during traversal)
  const ls = {
    cx: 200,       // current center-x of the spine
    y:  30,        // current top-y of next node on the spine
    nodes: [],
    edges: [],
    lineToNodeId: new Map(),
    forCondMap: new Map(),   // line → For condition diamond id
    forUpdateMap: new Map(), // line → For update rect id
  };

  // Start oval
  const startId = newNodeId();
  _placeNode(ls, startId, 'oval', 'Start', FC.OVAL_W, FC.OVAL_H, null);
  ls.edges.push({ from: '__entry__', to: startId }); // placeholder removed below

  const mainFn = ast.functions[0];
  let prevIds = [startId];
  prevIds = _placeBlock(mainFn.body, prevIds, ls);

  // End oval
  const endId = newNodeId();
  _placeNode(ls, endId, 'oval', 'End', FC.OVAL_W, FC.OVAL_H, null);
  for (const pid of prevIds) {
    ls.edges.push({ from: pid, to: endId, fromSide:'bottom', toSide:'top' });
  }

  // Remove placeholder
  ls.edges = ls.edges.filter(e => e.from !== '__entry__');

  // Widen shapes to fit their text and re-space the columns so arrows stay visible
  _fitColumns(ls.nodes);

  return {
    nodes: ls.nodes,
    edges: ls.edges,
    lineToNodeId: ls.lineToNodeId,
    forCondMap: ls.forCondMap,
    forUpdateMap: ls.forUpdateMap,
    startId, endId,
  };
}

// Place a node at current ls.cx, ls.y — advances ls.y
// Compute dynamic node height based on how many lines the label wraps to.
// Ovals are always fixed (they only ever say "Start" or "End").
// Rects and paras: height = max(NODE_H, lines × lineH + top+bottom padding).
// Diamonds: text must sit in the central ~50% of the height to clear the
//   pointed corners, so height = max(DIAMOND_H, lines × lineH × 2 + padding).
function _computeNodeH(shape, label) {
  if (shape === 'oval') return FC.OVAL_H;
  const lines  = wrapText(label, FC.CHARS_PER_LINE).length;
  const lineH  = FC.FONT_SIZE * 1.45;
  if (shape === 'diamond') {
    return Math.max(FC.DIAMOND_H, Math.ceil(lines * lineH * 2 + FC.FONT_SIZE));
  }
  // rect or para
  return Math.max(FC.NODE_H, Math.ceil(lines * lineH + FC.FONT_SIZE * 1.8));
}

// Look ahead at the first statement in a body block and return what height its
// first flowchart node will have.  Used to center the TRUE branch's first node
// on the diamond's midpoint so the horizontal TRUE arrow stays straight.
function _firstBodyH(stmts) {
  if (!stmts || stmts.length === 0) return FC.NODE_H;
  const s = stmts[0];
  const shapeFor = { Input:'para', ArrayInput:'para', SizeInput:'para', Put:'para' };
  const labelFor = {
    VarDecl:    (s) => s.dataType + ' ' + s.name,
    ArrayDecl:  (s) => `${s.dataType} array(${s.size !== null ? s.size : '?'}) ${s.name}`,
    Assign:     (s) => `${s.name} = ${exprText(s.value)}`,
    ArrayAssign:(s) => `${s.name}[${exprText(s.index)}] = ${exprText(s.value)}`,
    SizeAssign: (s) => `${s.name}.size = ${exprText(s.value)}`,
    Input:      (s) => `${s.name} = Get next input`,
    ArrayInput: (s) => `${s.name}[${exprText(s.index)}] = Get next input`,
    SizeInput:  (s) => `${s.name}.size = Get next input`,
    Put:        (s) => `Put ${exprText(s.expr)}${s.decimals !== null ? ` with ${s.decimals} decimal places` : ''} to output`,
    ExprStmt:   (s) => exprText(s.expr),
  };
  if (labelFor[s.type]) {
    return _computeNodeH(shapeFor[s.type] || 'rect', labelFor[s.type](s));
  }
  if (s.type === 'While') return _computeNodeH('diamond', exprText(s.condition));
  // If nodes store their first condition in .condition (there is no .branches) —
  // reading .branches crashed the flowchart for any block starting with an `if`
  if (s.type === 'If')    return _computeNodeH('diamond', exprText(s.condition));
  return FC.NODE_H; // For init-rect, default height
}

function _placeNode(ls, id, shape, label, w, _hHint, line) {
  const h = _computeNodeH(shape, label);
  const n = { id, shape, label, w, h, x: ls.cx - w / 2, y: ls.y, line };
  ls.nodes.push(n);
  if (line !== null && line !== undefined) ls.lineToNodeId.set(line, id);
  // Diamonds get extra vertical gap so the FALSE label (below the bottom vertex)
  // never overlaps the next node.
  const gap = shape === 'diamond'
    ? FC.VERT_GAP + Math.round(FC.FONT_SIZE * 1.5)
    : FC.VERT_GAP;
  ls.y += h + gap;
  return n;
}

// Place a node at an explicit cx (branch column) without touching ls.y
function _placeNodeAt(ls, id, shape, label, w, _hHint, cx, y, line) {
  const h = _computeNodeH(shape, label);
  const n = { id, shape, label, w, h, x: cx - w / 2, y, line };
  ls.nodes.push(n);
  if (line !== null && line !== undefined) ls.lineToNodeId.set(line, id);
  return n;
}

// placeBlock: places a sequence of statements.
// prevIds: array of IDs to connect from (supports multi-exit from If).
// Returns array of exit IDs.
function _placeBlock(stmts, prevIds, ls) {
  let currentIds = prevIds;
  for (const stmt of stmts) {
    currentIds = _placeStmt(stmt, currentIds, ls);
  }
  return currentIds;
}

function _placeStmt(stmt, prevIds, ls) {
  const mainCx = ls.cx;

  // ── Simple linear nodes ──
  const simpleTypes = {
    VarDecl:    (s) => s.dataType + ' ' + s.name,
    ArrayDecl:  (s) => `${s.dataType} array(${s.size !== null ? s.size : '?'}) ${s.name}`,
    Assign:     (s) => `${s.name} = ${exprText(s.value)}`,
    ArrayAssign:(s) => `${s.name}[${exprText(s.index)}] = ${exprText(s.value)}`,
    SizeAssign: (s) => `${s.name}.size = ${exprText(s.value)}`,
    Input:      (s) => `${s.name} = Get next input`,
    ArrayInput: (s) => `${s.name}[${exprText(s.index)}] = Get next input`,
    SizeInput:  (s) => `${s.name}.size = Get next input`,
    Put:        (s) => `Put ${exprText(s.expr)}${s.decimals !== null ? ` with ${s.decimals} decimal places` : ''} to output`,
    ExprStmt:   (s) => exprText(s.expr),
  };
  const shapeFor = { Input:'para', ArrayInput:'para', SizeInput:'para', Put:'para' };

  if (simpleTypes[stmt.type]) {
    const id  = newNodeId();
    const lbl = simpleTypes[stmt.type](stmt);
    const shp = shapeFor[stmt.type] || 'rect';
    _placeNode(ls, id, shp, lbl, FC.NODE_W, FC.NODE_H, stmt.line);
    for (const pid of prevIds) ls.edges.push({ from: pid, to: id, fromSide:'bottom', toSide:'top' });
    return [id];
  }

  // ── While ──
  if (stmt.type === 'While') {
    const condId = newNodeId();
    _placeNode(ls, condId, 'diamond', exprText(stmt.condition), FC.DIAMOND_W, FC.DIAMOND_H, stmt.line);
    const condNode = ls.nodes.find(n => n.id === condId);
    const condTopY = condNode.y;
    const afterCondY = ls.y;  // where FALSE exit continues

    for (const pid of prevIds) ls.edges.push({ from: pid, to: condId, fromSide:'bottom', toSide:'top' });

    // Body in branch column — first node vertically centered with diamond right midpoint
    const branchCx = mainCx + FC.BRANCH_OFFSET;
    const savedCx = ls.cx, savedY = ls.y;
    ls.cx = branchCx;
    ls.y  = condTopY + condNode.h / 2 - _firstBodyH(stmt.body) / 2;

    const bodyExits = _placeBlock(stmt.body, [condId], ls);
    const bodyBottomY = ls.y;

    ls.cx = savedCx;
    ls.y  = Math.max(afterCondY, bodyBottomY);

    // Back edges from body exits to condition (arrive at right-bottom edge of diamond)
    for (const eid of bodyExits) {
      ls.edges.push({ from: eid, to: condId, fromSide:'bottom', isBack: true });
    }
    // Mark the cond→body edge: exits right side of diamond, arrives at left side of first body node
    _markFirstForwardEdgeSides(ls.edges, condId, 'yes', 'left');

    return [condId]; // FALSE exit = bottom of diamond
  }

  // ── For ──
  if (stmt.type === 'For') {
    // Init rect on spine
    const initId = newNodeId();
    _placeNode(ls, initId, 'rect', `${stmt.init.name} = ${exprText(stmt.init.value)}`, FC.NODE_W, FC.NODE_H, stmt.line);
    for (const pid of prevIds) ls.edges.push({ from: pid, to: initId, fromSide:'bottom', toSide:'top' });
    ls.lineToNodeId.set(stmt.line, initId); // init shown for first step

    // Condition diamond on spine
    const condId = newNodeId();
    _placeNode(ls, condId, 'diamond', exprText(stmt.condition), FC.DIAMOND_W, FC.DIAMOND_H, null);
    ls.forCondMap.set(stmt.line, condId);
    ls.edges.push({ from: initId, to: condId, fromSide:'bottom', toSide:'top' });
    const condNode = ls.nodes.find(n => n.id === condId);
    const condTopY = condNode.y;
    const afterCondY = ls.y;

    // Body in branch column — first node vertically centered with diamond right midpoint
    const branchCx = mainCx + FC.BRANCH_OFFSET;
    const savedCx = ls.cx, savedY = ls.y;
    ls.cx = branchCx;
    ls.y  = condTopY + condNode.h / 2 - _firstBodyH(stmt.body) / 2;

    const bodyExits = _placeBlock(stmt.body, [condId], ls);

    // Update rect in branch column, below body
    const updId = newNodeId();
    const updN = _placeNodeAt(ls, updId, 'rect',
      `${stmt.update.name} = ${exprText(stmt.update.value)}`,
      FC.NODE_W, FC.NODE_H, branchCx, ls.y, null);
    ls.forUpdateMap.set(stmt.line, updId);
    for (const eid of bodyExits) ls.edges.push({ from: eid, to: updId, fromSide:'bottom', toSide:'top' });
    const branchBottomY = ls.y + updN.h + FC.VERT_GAP;

    ls.cx = savedCx;
    ls.y  = Math.max(afterCondY, branchBottomY);

    // Back edge: update → condition (arrive at right-bottom edge of diamond)
    ls.edges.push({ from: updId, to: condId, fromSide:'bottom', isBack: true });

    // Mark cond→body edge: exits right side of diamond, arrives at left side of first body node
    _markFirstForwardEdgeSides(ls.edges, condId, 'yes', 'left');

    return [condId]; // FALSE exit
  }

  // ── If / elseif / else ──
  if (stmt.type === 'If') {
    // Build the full chain: if → [elseif...] → [else]
    const branches = [
      { cond: stmt.condition, body: stmt.consequent, line: stmt.line },
      ...stmt.elseifs.map(ei => ({ cond: ei.cond, body: ei.body, line: ei.line })),
    ];

    let chainPrevIds = prevIds;
    const allBranchExits = [];  // exits from all true-bodies
    let lastCondId = null;
    let branchColMaxY = ls.y;   // tracks furthest-down point in branch column

    for (const branch of branches) {
      const condId = newNodeId();
      _placeNode(ls, condId, 'diamond', exprText(branch.cond), FC.DIAMOND_W, FC.DIAMOND_H, branch.line);
      const condNode = ls.nodes.find(n => n.id === condId);
      const condTopY = condNode.y;
      const afterCondY = ls.y;

      for (const pid of chainPrevIds) ls.edges.push({ from: pid, to: condId, fromSide:'bottom', toSide:'top' });

      // TRUE body in branch column — first node vertically centered with diamond right midpoint
      const branchCx = mainCx + FC.BRANCH_OFFSET;
      const savedCx = ls.cx, savedY = ls.y;
      ls.cx = branchCx;
      ls.y  = condTopY + condNode.h / 2 - _firstBodyH(branch.body) / 2;

      const trueExits = _placeBlock(branch.body, [condId], ls);
      const branchBottomY = ls.y;
      branchColMaxY = Math.max(branchColMaxY, branchBottomY);
      allBranchExits.push(...trueExits);

      ls.cx = savedCx;
      ls.y  = Math.max(afterCondY, branchBottomY);

      // Mark cond→true body edge: exits right side, arrives at left side of first body node
      _markFirstForwardEdgeSides(ls.edges, condId, 'yes', 'left');

      // The FALSE path from this condition leads to the next elseif/else/merge
      chainPrevIds = [condId]; // condId FALSE exit feeds next condition
      lastCondId = condId;
    }

    // Else body or pass-through
    if (stmt.alternate) {
      // Else body in branch column, placed below all TRUE branch bodies
      const branchCx = mainCx + FC.BRANCH_OFFSET;
      const savedCx = ls.cx, savedY = ls.y;
      ls.cx = branchCx;
      ls.y  = branchColMaxY;  // start after all TRUE branch bodies in branch column

      const elseExits = _placeBlock(stmt.alternate, chainPrevIds, ls);
      // Mark else edge to arrive at left-center (same as TRUE branches)
      const elseEdge = ls.edges.slice().reverse().find(e => e.from === chainPrevIds[0] && !e.isBack);
      if (elseEdge) elseEdge.toSide = 'left';
      const elseBottomY = ls.y;
      allBranchExits.push(...elseExits);

      ls.cx = savedCx;
      ls.y  = Math.max(savedY, elseBottomY);
    } else {
      // No else: FALSE exit of last condition is also an exit
      allBranchExits.push(lastCondId);
    }

    // All exits from all branches converge → returned as multi-exit
    return allBranchExits;
  }

  return prevIds;
}

// ── Fitting shapes to their text ──
// Node text is monospaced (JetBrains Mono / Courier New), so every character is
// 0.6em wide; a little extra covers bold active-node text and font fallback.
const FC_CHAR_W = 0.62;

function _textBlock(n) {
  const lines = wrapText(n.label, FC.CHARS_PER_LINE);
  return {
    w: Math.max(...lines.map(l => l.length)) * FC.FONT_SIZE * FC_CHAR_W,
    h: lines.length * FC.FONT_SIZE * 1.45,
  };
}

// Narrowest width at which this node's text stays inside the shape's edges
function _requiredWidth(n) {
  const { w: tw, h: th } = _textBlock(n);
  const pad = FC.FONT_SIZE * 0.6;
  if (n.shape === 'rect') return tw + 2 * pad;
  // Parallelogram: the slant takes away (shear × text height / shape height) of width
  if (n.shape === 'para') return tw + 2 * pad + FC.PARA_SHEAR * th / n.h;
  // Diamond: usable width shrinks toward the top and bottom points
  if (n.shape === 'diamond') return (tw + 2 * pad) / Math.max(0.25, 1 - th / n.h);
  return 0; // ovals only ever say Start / End
}

// Gives every shape in a column the same width (wide enough for the longest label
// in that column), then re-spaces the columns. Columns are spaced by their real
// widths plus a gap that always fits an arrowhead and the TRUE label, so widening
// one column can never push a shape over another column's arrows.
function _fitColumns(nodes) {
  const SPINE_CX = 200;
  const colOf = n => Math.round((n.x + n.w / 2 - SPINE_CX) / FC.BRANCH_OFFSET);

  // 1. Width per column, kept separately for boxes (rect + para) and diamonds
  const cols = new Map();
  for (const n of nodes) {
    if (n.shape === 'merge') continue;
    const k = colOf(n);
    if (!cols.has(k)) cols.set(k, { box: FC.NODE_W, diamond: FC.DIAMOND_W, oval: 0, hasPara: false });
    const c = cols.get(k);
    const req = Math.ceil(_requiredWidth(n));
    if (n.shape === 'rect' || n.shape === 'para') c.box = Math.max(c.box, req);
    if (n.shape === 'para') c.hasPara = true;
    if (n.shape === 'diamond') c.diamond = Math.max(c.diamond, req);
    if (n.shape === 'oval') c.oval = Math.max(c.oval, n.w);
  }

  // 2. Column centres. The gap between neighbouring columns is at least the
  // original design gap, and always room for "TRUE" plus the arrowhead.
  const labelFont = FC.FONT_SIZE - 1; // .fc-edge-label is 1px smaller than node text
  const labelGap  = Math.ceil(4 * labelFont * 0.7) + 30; // "TRUE" + margins + arrowhead
  const baseGap   = FC.BRANCH_OFFSET - FC.DIAMOND_W / 2 - FC.NODE_W / 2;
  const gap = Math.max(baseGap, labelGap);
  const keys = [...cols.keys()].sort((a, b) => a - b);
  const centre = new Map();
  let prevRight = null;
  for (const k of keys) {
    const c = cols.get(k);
    const leftHalf  = Math.max(c.box, c.diamond, c.oval) / 2;
    const rightHalf = Math.max(c.box / 2 + (c.hasPara ? FC.PARA_SHEAR : 0), c.diamond / 2, c.oval / 2);
    const cx = prevRight === null ? Math.max(SPINE_CX, leftHalf + 40) : prevRight + gap + leftHalf;
    centre.set(k, cx);
    prevRight = cx + rightHalf;
  }

  // 3. Apply widths and positions
  for (const n of nodes) {
    if (n.shape === 'merge') continue;
    const k = colOf(n);
    const c = cols.get(k);
    if (n.shape === 'rect' || n.shape === 'para') n.w = c.box;
    if (n.shape === 'diamond') n.w = c.diamond;
    n.x = centre.get(k) - n.w / 2;
  }
}

function _markFirstForwardEdgeSides(edges, fromId, fromSide, toSide) {
  const e = edges.find(e => e.from === fromId && !e.isBack);
  if (e) { e.fromSide = fromSide; if (toSide !== undefined) e.toSide = toSide; }
}

function renderFlowchartSVG(graph, activeNodeId) {
  const { nodes, edges } = graph;
  const nodeMap = new Map(nodes.map(n => [n.id, n]));

  const visibleNodes = nodes.filter(n => n.shape !== 'merge');
  if (visibleNodes.length === 0) return '<svg></svg>';

  const pad = 60;
  // Parallelograms shear rightward: their visible right edge is n.x + n.w + PARA_SHEAR.
  // Use that true visual bound so the right-rail routing clears all shapes.
  const rightBound = Math.max(...visibleNodes.map(n =>
    n.x + n.w + (n.shape === 'para' ? FC.PARA_SHEAR : 0)
  ));
  const maxX = rightBound + pad + 40;  // extra space for right-rail routing
  const maxY = Math.max(...visibleNodes.map(n => n.y + n.h)) + pad;

  const svgParts = [
    `<svg xmlns="http://www.w3.org/2000/svg" width="${maxX}" height="${maxY}" viewBox="0 0 ${maxX} ${maxY}">`,
    `<defs>`,
    `<marker id="arrow" markerWidth="8" markerHeight="8" refX="6" refY="3" orient="auto">`,
    `<path d="M0,0 L0,6 L8,3 z" fill="var(--fc-arrow)"/></marker>`,
    `</defs>`,
  ];

  // Helper: get connection point on a node
  function connPt(n, side) {
    const cx = n.x + n.w / 2, cy = n.y + n.h / 2;
    // Parallelogram sides slant: at mid-height they sit half a shear further right
    // than the box edges, so arrows meet the drawn edge instead of starting inside it
    const sideShift = n.shape === 'para' ? FC.PARA_SHEAR / 2 : 0;
    if (side === 'top')              return [cx, n.y];
    if (side === 'bottom')           return [cx, n.y + n.h];
    if (side === 'left')             return [n.x + sideShift, cy];
    if (side === 'right' || side === 'yes') return [n.x + n.w + sideShift, cy];
    return [cx, n.y + n.h]; // default bottom
  }

  // Draw edges
  for (const e of edges) {
    const from = nodeMap.get(e.from);
    const to   = nodeMap.get(e.to);
    if (!from || !to) continue;
    if (from.shape === 'merge' || to.shape === 'merge') continue;

    const fromSide = e.fromSide || 'bottom';
    const toSide   = e.toSide   || 'top';
    const [fx, fy] = connPt(from, fromSide);
    const [tx, ty] = connPt(to, toSide);

    let d;
    if (e.isBack) {
      // Back edge (loop return): arrive at midpoint of diamond's right-bottom edge
      // (halfway between right corner and bottom corner — between TRUE and FALSE exits)
      const atx = to.x + to.w * 3 / 4;           // right-bottom edge x
      const aty = to.y + to.h * 3 / 4;           // right-bottom edge y
      const routingY = Math.max(fy + 10, aty + 30); // safely below diamond's bottom corner
      d = `M${fx},${fy} L${fx},${routingY} L${atx},${routingY} L${atx},${aty}`;
    } else if (fromSide === 'yes' || fromSide === 'right') {
      // TRUE branch: from diamond right point to left-center of first body node.
      // Always end horizontally so the arrowhead points left into the node.
      if (Math.abs(fy - ty) < 1) {
        // Body node center exactly aligned: straight horizontal line
        d = `M${fx},${fy} L${tx},${ty}`;
      } else {
        // Body node center is at a different Y (node is taller/shorter than standard height).
        // Z-route: out from diamond → midpoint jog → horizontal into node left-center.
        const midX = Math.round(fx + (tx - fx) / 2);
        d = `M${fx},${fy} L${midX},${fy} L${midX},${ty} L${tx},${ty}`;
      }
    } else if (Math.abs(fx - tx) < 4) {
      // Same column: straight vertical line
      d = `M${fx},${fy} L${tx},${ty}`;
    } else if (fx > tx) {
      // Branch column → spine (converging exits): exit from right-center of the branch node,
      // route via right rail, then drop straight down so arrowhead points into the target's top
      const [rfx, rfy] = connPt(from, 'right');
      const rightRailX = rightBound + 28;
      d = `M${rfx},${rfy} L${rightRailX},${rfy} L${rightRailX},${ty-20} L${tx},${ty-20} L${tx},${ty}`;
    } else {
      // Spine → branch column (e.g. else body edge): go down on spine then right to branch
      d = `M${fx},${fy} L${fx},${ty} L${tx},${ty}`;
    }

    svgParts.push(`<path class="fc-edge" d="${d}" marker-end="url(#arrow)"/>`);

    // Edge labels on diamond exits
    if (from.shape === 'diamond') {
      if (fromSide === 'yes' || fromSide === 'right') {
        // Label just above the horizontal segment, right of the diamond right point
        svgParts.push(`<text class="fc-edge-label" x="${fx+6}" y="${fy-4}">TRUE</text>`);
      } else if (fromSide === 'bottom' || fromSide === 'no') {
        // Label just below the diamond's bottom vertex, offset left to clear the downward arrow.
        // x is scaled so "FALSE" text clears the center arrow at all font sizes.
        // y is scaled so the label sits in the gap between diamond and next node.
        const flx = Math.round(FC.FONT_SIZE * 3.8);
        const fly = Math.round(FC.FONT_SIZE * 1.2);
        svgParts.push(`<text class="fc-edge-label" x="${fx - flx}" y="${fy + fly}">FALSE</text>`);
      }
    }
  }

  // Draw nodes
  for (const n of visibleNodes) {
    const active = n.id === activeNodeId;
    const cls = `fc-node${active ? ' fc-active' : ''}`;
    const cx = n.x + n.w / 2;
    const cy = n.y + n.h / 2;
    const lines = wrapText(n.label, FC.CHARS_PER_LINE);

    let shape = '';
    if (n.shape === 'oval') {
      shape = `<ellipse class="fc-shape" cx="${cx}" cy="${cy}" rx="${n.w/2}" ry="${n.h/2}" fill="var(--fc-oval)" stroke="var(--fc-border)" stroke-width="1.5"/>`;
    } else if (n.shape === 'rect') {
      shape = `<rect class="fc-shape" x="${n.x}" y="${n.y}" width="${n.w}" height="${n.h}" rx="4" fill="var(--fc-rect)" stroke="var(--fc-border)" stroke-width="1.5"/>`;
    } else if (n.shape === 'para') {
      const s = FC.PARA_SHEAR;
      const pts = `${n.x+s},${n.y} ${n.x+n.w+s},${n.y} ${n.x+n.w},${n.y+n.h} ${n.x},${n.y+n.h}`;
      shape = `<polygon class="fc-shape" points="${pts}" fill="var(--fc-para)" stroke="var(--fc-border)" stroke-width="1.5"/>`;
    } else if (n.shape === 'diamond') {
      const pts = `${cx},${n.y} ${n.x+n.w},${cy} ${cx},${n.y+n.h} ${n.x},${cy}`;
      shape = `<polygon class="fc-shape" points="${pts}" fill="var(--fc-diamond)" stroke="var(--fc-border)" stroke-width="1.5"/>`;
    }

    const lineHeight = FC.FONT_SIZE * 1.45;
    const totalH = lines.length * lineHeight;
    const textY = cy - totalH / 2 + FC.FONT_SIZE * 0.85;
    // A parallelogram is drawn sheared right, so its visual centre is half a shear
    // to the right of the box centre — centre the text there so it clears both slants
    const textX = n.shape === 'para' ? cx + FC.PARA_SHEAR / 2 : cx;
    const tspans = lines.map((l, i) =>
      `<tspan x="${textX}" dy="${i === 0 ? 0 : lineHeight}">${escHtml(l)}</tspan>`).join('');

    svgParts.push(`<g class="${cls}" id="${n.id}">${shape}<text class="fc-node-text" x="${textX}" y="${textY}" text-anchor="middle">${tspans}</text></g>`);
  }

  svgParts.push('</svg>');
  return svgParts.join('');
}

// Splits a flowchart label into units that must never be broken across lines:
//  - string literals            "Integer Division\n"
//  - names with [] or () groups scores[i], arr[j + 1], RaiseToPower(i, 2)
//  - fixed Coral phrases        Get next input, to output, with 2 decimal places
// Everything else splits at spaces (operators and plain names).
function labelUnits(text) {
  const words = [];
  let cur = '', depth = 0, inStr = false;
  for (let i = 0; i < text.length; i++) {
    const ch = text[i];
    if (inStr) {
      cur += ch;
      if (ch === '\\' && i + 1 < text.length) { cur += text[++i]; continue; }
      if (ch === '"') inStr = false;
      continue;
    }
    if (ch === '"') { inStr = true; cur += ch; continue; }
    if (ch === '[' || ch === '(') depth++;
    if (ch === ']' || ch === ')') depth = Math.max(0, depth - 1);
    if (ch === ' ' && depth === 0) { if (cur) words.push(cur); cur = ''; continue; }
    cur += ch;
  }
  if (cur) words.push(cur);

  // Merge fixed phrases into single units
  const units = [];
  for (let i = 0; i < words.length; i++) {
    const w = words[i];
    if (w === 'Get' && words[i + 1] === 'next' && words[i + 2] === 'input') {
      units.push('Get next input'); i += 2;
    } else if (w === 'to' && words[i + 1] === 'output') {
      units.push('to output'); i += 1;
    } else if (w === 'with' && words[i + 2] === 'decimal' && words[i + 3] === 'places') {
      units.push(`with ${words[i + 1]} decimal places`); i += 3;
    } else {
      units.push(w);
    }
  }
  return units;
}

// Wraps a flowchart label at about charsPerLine characters, breaking only between
// whole units (see labelUnits). A unit longer than the limit gets a line to itself
// and the shape widens to fit it — code is never split or cut off.
function wrapText(text, charsPerLine) {
  if (!text) return [''];
  if (text.length <= charsPerLine) return [text];
  const units = labelUnits(text);
  // Keep "Put" with what it outputs, so it is never left alone on a line
  if (units[0] === 'Put' && units.length > 1) {
    units.splice(0, 2, `Put ${units[1]}`);
  }
  const lines = [];
  let cur = '';
  for (const u of units) {
    if (cur && (cur + ' ' + u).length > charsPerLine) { lines.push(cur); cur = u; }
    else { cur = cur ? cur + ' ' + u : u; }
  }
  if (cur) lines.push(cur);
  return lines;
}

/* ============================================================
   SECTION 8 — SAMPLE PROGRAMS
   ============================================================ */

const SAMPLES = {
  hello: {
    label: 'Hello World',
    code: `Put "Hello, World!" to output`,
    inputs: ''
  },
  math: {
    label: 'Simple Math',
    code: `integer a\ninteger b\ninteger sum\na = Get next input\nb = Get next input\nsum = a + b\nPut "Sum: " to output\nPut sum to output`,
    inputs: '10 3'
  },
  branch: {
    label: 'If/Else Branch',
    code: `integer score\nscore = Get next input\nif score >= 90\n   Put "A" to output\nelseif score >= 80\n   Put "B" to output\nelseif score >= 70\n   Put "C" to output\nelseif score >= 60\n   Put "D" to output\nelse\n   Put "F" to output`,
    inputs: '85'
  },
  while: {
    label: 'While Loop',
    code: `integer total\ninteger num\ntotal = 0\nnum = Get next input\nwhile num != -1\n   total = total + num\n   num = Get next input\nPut "Total: " to output\nPut total to output`,
    inputs: '5 10 15 20 -1'
  },
  for: {
    label: 'For Loop',
    code: `integer i\nfor i = 0; i < 5; i = i + 1\n   Put i to output\n   Put "\\n" to output`,
    inputs: ''
  },
  array: {
    label: 'Array Example',
    code: `integer array(5) nums\ninteger i\nfor i = 0; i < 5; i = i + 1\n   nums[i] = Get next input\nfor i = 0; i < 5; i = i + 1\n   Put nums[i] to output\n   Put "\\n" to output`,
    inputs: '10 20 30 40 50'
  },
  func: {
    label: 'Function Example (F→C)',
    code: `Function FahrenheitToCelsius(float fahr) returns float celsius\n   celsius = (fahr - 32.0) * 5.0 / 9.0\n\nFunction Main() returns nothing\n   float temp\n   float result\n   temp = Get next input\n   result = FahrenheitToCelsius(temp)\n   Put "Celsius: " to output\n   Put result with 1 decimal places to output`,
    inputs: '98.6'
  },
  division: {
    label: 'Division (Integer vs Float)',
    code: `integer int1\ninteger int2\ninteger answer1\nfloat float1\nfloat float2\nfloat answer2\n\nint1 = Get next input\nint2 = Get next input\nfloat1 = Get next input\nfloat2 = Get next input\n\nPut "Integer Division\\n" to output\nanswer1 = int1 / int2\nPut answer1 to output\nPut "\\n" to output\n\n// Integer Division assigned to a float\nanswer2 = int1 / int2\nPut answer2 to output\n\nPut "\\n\\nFloating-Point Division\\n" to output\n\n// Float Division assigned to an integer\nanswer1 = int1 / float2\nPut answer1 to output\nPut "\\n" to output\n\n// Float Division assigned to an integer\nanswer1 = float1 / float2\nPut answer1 to output\nPut "\\n" to output\n\n// Float Division assigned to a float\nanswer2 = float1 / float2\nPut answer2 to output\nPut "\\n" to output\n\n// Float Division assigned to a float\nanswer2 = int1 / float2\nPut answer2 to output`,
    inputs: '7 2 7.0 2.0'
  }
};

/* ============================================================
   EXPORTS
   ============================================================ */

const CoralCore = Object.freeze({
  TK, KEYWORDS, LexError, lex, findInlineComment, ParseError, SOFT_KW_AS_NAME, RESERVED_JS_NAMES, validateIdentifier, Parser, RuntimeError, CoralArray, Scope, formatValue, Interpreter, genBlock, genExec, genCall, genProgram,
  genEval, genEvalTyped, hasUserCall, escHtml, HL_CLASS, highlightSource, lexLine, FC, FC_TIERS, newNodeId, exprText, buildFlowchartGraph, _computeNodeH, _firstBodyH, _placeNode, _placeNodeAt, _placeBlock, _placeStmt, FC_CHAR_W, _textBlock, _requiredWidth, _fitColumns, _markFirstForwardEdgeSides, renderFlowchartSVG, labelUnits, wrapText, SAMPLES,
});

if (typeof module !== 'undefined' && module.exports) module.exports = CoralCore;
if (typeof window !== 'undefined') window.CoralCore = CoralCore;

})();
