/* Small sums in the design files, such as "big.y + big.h*0.3". compile(text) gives a function; it asks env(name) for every name. */
(function (root) {
'use strict';
const FN = { min: Math.min, max: Math.max, sin: Math.sin, cos: Math.cos, sqrt: Math.sqrt, abs: Math.abs, floor: Math.floor, if: (a, b, c) => (a ? b : c) };
const done = new Map();
function compile(src) {
  if (typeof src === 'number') return () => src;
  if (done.has(src)) return done.get(src);
  const tok = src.match(/\d*\.?\d+|[A-Za-z_][\w.]*|[-+*/^(),<>]/g) || []; let i = 0;
  if (tok.join('') !== src.replace(/\s/g, '')) throw Error('Cannot read "' + src + '"');
  const take = t => { if (tok[i] !== t) throw Error('Expected ' + t + ' in "' + src + '"'); i++; };
  const chain = (next, ops) => () => { let a = next(); while (ops[tok[i]]) { const f = ops[tok[i++]], l = a, r = next(); a = e => f(l(e), r(e)); } return a; };
  const atom = () => {
    const t = tok[i++];
    if (t === '(') { const a = cmp(); take(')'); return a; }
    if (t === '-') { const a = pow(); return e => -a(e); }
    if (t === undefined) throw Error('"' + src + '" ends too early');
    if (/^[\d.]/.test(t)) { const n = +t; return () => n; }
    if (tok[i] === '(') { const f = FN[t], args = []; if (!f) throw Error('Unknown ' + t); i++; do args.push(cmp()); while (tok[i] === ',' && ++i); take(')'); return e => f(...args.map(a => a(e))); }
    return e => e(t);
  };
  const pow = () => { const a = atom(); if (tok[i] !== '^') return a; i++; const b = pow(); return e => a(e) ** b(e); };
  const mul = chain(pow, { '*': (a, b) => a * b, '/': (a, b) => a / b }), add = chain(mul, { '+': (a, b) => a + b, '-': (a, b) => a - b });
  const cmp = chain(add, { '<': (a, b) => (a < b ? 1 : 0), '>': (a, b) => (a > b ? 1 : 0) });
  const f = cmp(); if (i < tok.length) throw Error('Left over in "' + src + '"'); done.set(src, f); return f;
}
root.PWExpr = { compile };
if (typeof module !== 'undefined') module.exports = root.PWExpr;
})(typeof window !== 'undefined' ? window : globalThis);
