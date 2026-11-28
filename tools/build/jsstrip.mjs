// Comment and indentation stripper for the site build (tools/build/build_site.mjs). No dependencies.
//
//   import { stripJs } from './jsstrip.mjs'
//   const { code, tokens } = stripJs(source)     code: the same program without comments or indentation
//
// It only removes what the language ignores: comments, indentation and blank lines. Every token is kept byte for byte
// (strings, template literals with their ${} parts, regex literals, numbers, names, punctuators), and wherever the
// removed run held a line break one line break stays, so automatic semicolon insertion sees the same program. A run
// with no line break becomes one space. Nothing is renamed or reordered; this is not a minifier.
//
// The one judgement call is a '/' : a regex literal or a division. It is a regex after an operator, an opening bracket,
// a comma or semicolon, the start of the file, or a keyword that takes an expression (return, typeof, case, ...); a
// division after a name, a number, a string, ')' or ']'. A '}' counts as a block end (a regex may follow). The build
// parses every output file again (vm.SourceTextModule) and fails on any error, so a wrong guess cannot ship quietly.

const ID = /[A-Za-z0-9_$\u0080-\uffff\\]/;
const KW_BEFORE_EXPR = new Set(['return', 'typeof', 'instanceof', 'in', 'of', 'new', 'delete', 'void', 'throw', 'case', 'do', 'else', 'yield', 'await', 'extends']);

export function stripJs(src) {
  const out = [];
  let i = 0, n = src.length;
  let gap = null;               // null: no gap; ' ' or '\n': what the removed run between two tokens becomes
  let prev = '';                // the previous significant token (for the regex question)
  let prevKind = 'start';       // 'start' | 'punct' | 'name' | 'num' | 'str' | 'regex' | 'tpl'
  const braces = [];            // template nesting: for each open ${, the brace depth it started at
  let depth = 0;
  let tokens = 0;

  const emit = (text, kind) => {
    if (out.length && gap) out.push(gap);
    gap = null;
    out.push(text);
    prev = text; prevKind = kind; tokens++;
  };
  const addGap = (nl) => { if (!out.length) return; if (nl) gap = '\n'; else if (!gap) gap = ' '; };
  const regexAllowed = () => {
    if (prevKind === 'start') return true;
    if (prevKind === 'name') return KW_BEFORE_EXPR.has(prev);
    if (prevKind === 'num' || prevKind === 'str' || prevKind === 'regex' || prevKind === 'tpl') return false;
    return !(prev === ')' || prev === ']');
  };
  // a template literal from index i (at the backtick or just after a closing } of ${...}); returns the end index
  const readTemplate = (start) => {
    let j = start;
    while (j < n) {
      const c = src[j];
      if (c === '\\') { j += 2; continue; }
      if (c === '`') return { end: j + 1, open: false };
      if (c === '$' && src[j + 1] === '{') return { end: j + 2, open: true };
      j++;
    }
    throw new Error('unterminated template literal');
  };

  while (i < n) {
    const c = src[i];
    // whitespace
    if (c === ' ' || c === '\t' || c === '\r' || c === '\n' || c === '\f' || c === '\v' || c === '\u00a0' || c === '\ufeff' || c === '\u2028' || c === '\u2029') {
      let nl = false;
      while (i < n && /[ \t\r\n\f\v\u00a0\ufeff\u2028\u2029]/.test(src[i])) { if (src[i] === '\n' || src[i] === '\r' || src[i] === '\u2028' || src[i] === '\u2029') nl = true; i++; }
      addGap(nl);
      continue;
    }
    // comments
    if (c === '/' && src[i + 1] === '/') {
      while (i < n && src[i] !== '\n' && src[i] !== '\r') i++;
      addGap(false);
      continue;
    }
    if (c === '/' && src[i + 1] === '*') {
      const e = src.indexOf('*/', i + 2);
      if (e < 0) throw new Error('unterminated block comment');
      const body = src.slice(i, e + 2);
      addGap(/[\r\n\u2028\u2029]/.test(body));
      i = e + 2;
      continue;
    }
    // strings
    if (c === '"' || c === "'") {
      let j = i + 1;
      while (j < n && src[j] !== c) {
        if (src[j] === '\\') { j += src[j + 1] === '\r' && src[j + 2] === '\n' ? 3 : 2; continue; }
        if (src[j] === '\n') throw new Error('newline in string');
        j++;
      }
      emit(src.slice(i, j + 1), 'str');
      i = j + 1;
      continue;
    }
    // template literals
    if (c === '`') {
      const r = readTemplate(i + 1);
      emit(src.slice(i, r.end), r.open ? 'punct' : 'tpl');
      if (r.open) braces.push(depth);
      i = r.end;
      continue;
    }
    if (c === '}' && braces.length && braces[braces.length - 1] === depth) {
      braces.pop();
      const r = readTemplate(i + 1);
      emit(src.slice(i, r.end), r.open ? 'punct' : 'tpl');
      if (r.open) braces.push(depth);
      i = r.end;
      continue;
    }
    // regex literal
    if (c === '/' && regexAllowed()) {
      let j = i + 1, cls = false;
      while (j < n) {
        const d = src[j];
        if (d === '\\') { j += 2; continue; }
        if (d === '\n') throw new Error(`newline in regex at ${i}`);
        if (cls) { if (d === ']') cls = false; } else if (d === '[') cls = true; else if (d === '/') break;
        j++;
      }
      j++;
      while (j < n && /[a-z]/i.test(src[j])) j++;
      emit(src.slice(i, j), 'regex');
      i = j;
      continue;
    }
    // names and numbers
    if (ID.test(c)) {
      let j = i;
      if (/[0-9]/.test(c) || (c === '.' && /[0-9]/.test(src[i + 1]))) {
        while (j < n && (/[0-9A-Za-z_.]/.test(src[j]) || ((src[j] === '+' || src[j] === '-') && /[eE]/.test(src[j - 1]) && !/^0[xX]/.test(src.slice(i, j))))) j++;
        emit(src.slice(i, j), 'num');
      } else {
        while (j < n && ID.test(src[j])) j++;
        emit(src.slice(i, j), 'name');
      }
      i = j;
      continue;
    }
    if (c === '.' && /[0-9]/.test(src[i + 1])) {
      let j = i + 1;
      while (j < n && /[0-9A-Za-z_]/.test(src[j])) j++;
      emit(src.slice(i, j), 'num');
      i = j;
      continue;
    }
    // punctuators, one character at a time (adjacent ones stay adjacent: no gap is ever added between them)
    if (c === '{') depth++;
    else if (c === '}') depth--;
    emit(c, 'punct');
    i++;
  }
  // a single punctuator stream keeps its original adjacency, but a gap between two punctuators that were apart in the
  // source must stay a space: "a + +b", "a - -b", "x / /re/". emit() already puts the gap back, so nothing to do here.
  return { code: out.join('') + '\n', tokens };
}
