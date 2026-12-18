/**
 * Formules van een kostenrecept. Een eigen, kleine rekenaar: geen `eval`, geen
 * afhankelijkheden, zodat een recept van buiten (API, MCP, een ander
 * programma) veilig te rekenen is.
 *
 * Kan: getallen (punt of komma als decimaalteken is NIET toegestaan: alleen
 * de punt, een komma scheidt argumenten), tekst tussen enkele of dubbele
 * aanhalingstekens, namen, + - * / ^, haakjes, vergelijkingen
 * (== != < <= > >=), `and`/`or`/`not`, en de functies hieronder.
 */

export type RecipeValue = number | string | boolean;
export type RecipeScope = Readonly<Record<string, RecipeValue>>;

export class RecipeFormulaError extends Error {
  constructor(message: string, readonly formula: string) {
    super(message);
    this.name = 'RecipeFormulaError';
  }
}

type Token =
  | { t: 'num'; v: number }
  | { t: 'str'; v: string }
  | { t: 'id'; v: string }
  | { t: 'op'; v: string };

const OPERATORS = ['==', '!=', '<=', '>=', '<', '>', '+', '-', '*', '/', '^', '(', ')', ','];
const MAX_FORMULA_LENGTH = 2000;
const MAX_DEPTH = 64;

function tokenize(src: string): Token[] {
  if (src.length > MAX_FORMULA_LENGTH) throw new RecipeFormulaError('Formula is too long.', src.slice(0, 40));
  const out: Token[] = [];
  let i = 0;
  while (i < src.length) {
    const c = src[i];
    if (c === ' ' || c === '\t' || c === '\n' || c === '\r') { i++; continue; }
    if ((c >= '0' && c <= '9') || (c === '.' && src[i + 1] >= '0' && src[i + 1] <= '9')) {
      const m = /^(\d+\.?\d*|\.\d+)([eE][+-]?\d+)?/.exec(src.slice(i))!;
      out.push({ t: 'num', v: Number(m[0]) });
      i += m[0].length;
      continue;
    }
    if (c === '"' || c === "'") {
      const end = src.indexOf(c, i + 1);
      if (end < 0) throw new RecipeFormulaError('Text without closing quote.', src);
      out.push({ t: 'str', v: src.slice(i + 1, end) });
      i = end + 1;
      continue;
    }
    const id = /^[A-Za-z_\u00C0-\u024F][A-Za-z0-9_\u00C0-\u024F]*/.exec(src.slice(i));
    if (id) { out.push({ t: 'id', v: id[0] }); i += id[0].length; continue; }
    const op = OPERATORS.find(o => src.startsWith(o, i));
    if (!op) throw new RecipeFormulaError(`Unexpected character "${c}".`, src);
    out.push({ t: 'op', v: op });
    i += op.length;
  }
  return out;
}

function num(v: RecipeValue, formula: string): number {
  if (typeof v === 'boolean') return v ? 1 : 0;
  if (typeof v !== 'number') throw new RecipeFormulaError(`"${v}" is text, a number is needed.`, formula);
  return v;
}

function truthy(v: RecipeValue): boolean {
  return typeof v === 'string' ? v.length > 0 : !!v;
}

const FUNCTIONS: Record<string, (args: number[]) => number> = {
  min: a => Math.min(...a),
  max: a => Math.max(...a),
  abs: a => Math.abs(a[0]),
  sqrt: a => Math.sqrt(a[0]),
  ceil: a => Math.ceil(a[0] - 1e-9),
  floor: a => Math.floor(a[0] + 1e-9),
  /** round(x) of round(x, decimalen) */
  round: a => { const f = 10 ** (a[1] ?? 0); return Math.round(a[0] * f) / f; },
  /** roundup(x, stap): naar boven op een veelvoud van de stap, bv. handelslengte. */
  roundup: a => { const s = a[1] || 1; return Math.ceil(a[0] / s - 1e-9) * s; },
};

/** Rekent één formule uit. Onbekende namen en delen door nul zijn een fout, geen 0. */
export function evaluateFormula(formula: string, scope: RecipeScope): RecipeValue {
  const tokens = tokenize(formula);
  let pos = 0;
  let depth = 0;
  const peek = () => tokens[pos];
  const isOp = (v: string) => peek()?.t === 'op' && peek()!.v === v;
  const isWord = (v: string) => peek()?.t === 'id' && (peek() as { v: string }).v === v;
  const fail = (m: string): never => { throw new RecipeFormulaError(m, formula); };

  function or(): RecipeValue {
    let left = and();
    while (isWord('or')) { pos++; const r = and(); left = truthy(left) || truthy(r); }
    return left;
  }
  function and(): RecipeValue {
    let left = not();
    while (isWord('and')) { pos++; const r = not(); left = truthy(left) && truthy(r); }
    return left;
  }
  function not(): RecipeValue {
    if (isWord('not')) { pos++; return !truthy(not()); }
    return compare();
  }
  function compare(): RecipeValue {
    const left = sum();
    const t = peek();
    if (t?.t === 'op' && ['==', '!=', '<', '<=', '>', '>='].includes(t.v)) {
      pos++;
      const right = sum();
      if (t.v === '==' || t.v === '!=') {
        const same = typeof left === 'number' && typeof right === 'number'
          ? Math.abs(left - right) < 1e-9 : left === right;
        return t.v === '==' ? same : !same;
      }
      const a = num(left, formula), b = num(right, formula);
      return t.v === '<' ? a < b : t.v === '<=' ? a <= b + 1e-9 : t.v === '>' ? a > b : a >= b - 1e-9;
    }
    return left;
  }
  function sum(): RecipeValue {
    let left = product();
    while (isOp('+') || isOp('-')) {
      const op = (tokens[pos++] as { v: string }).v;
      const right = num(product(), formula);
      left = op === '+' ? num(left, formula) + right : num(left, formula) - right;
    }
    return left;
  }
  function product(): RecipeValue {
    let left = unary();
    while (isOp('*') || isOp('/')) {
      const op = (tokens[pos++] as { v: string }).v;
      const right = num(unary(), formula);
      if (op === '/' && right === 0) fail('Division by zero.');
      left = op === '*' ? num(left, formula) * right : num(left, formula) / right;
    }
    return left;
  }
  function unary(): RecipeValue {
    if (isOp('-')) { pos++; return -num(unary(), formula); }
    if (isOp('+')) { pos++; return num(unary(), formula); }
    return power();
  }
  function power(): RecipeValue {
    const base = atom();
    if (isOp('^')) { pos++; return num(base, formula) ** num(unary(), formula); }
    return base;
  }
  function args(): RecipeValue[] {
    const list: RecipeValue[] = [];
    if (isOp(')')) { pos++; return list; }
    for (;;) {
      list.push(or());
      if (isOp(',')) { pos++; continue; }
      if (isOp(')')) { pos++; return list; }
      fail('Expected "," or ")".');
    }
  }
  function atom(): RecipeValue {
    if (++depth > MAX_DEPTH) fail('Formula is nested too deeply.');
    try {
      const t = tokens[pos++];
      if (!t) return fail('Formula ends too early.');
      if (t.t === 'num' || t.t === 'str') return t.v;
      if (t.t === 'op' && t.v === '(') {
        const v = or();
        if (!isOp(')')) fail('Missing ")".');
        pos++;
        return v;
      }
      if (t.t === 'id') {
        if (isOp('(')) {
          pos++;
          const list = args();
          if (t.v === 'if') {
            if (list.length !== 3) fail('if(condition, then, else) needs three arguments.');
            return truthy(list[0]) ? list[1] : list[2];
          }
          const fn = Object.prototype.hasOwnProperty.call(FUNCTIONS, t.v) ? FUNCTIONS[t.v] : undefined;
          if (!fn) return fail(`Unknown function "${t.v}".`);
          if (list.length === 0) fail(`${t.v}() needs an argument.`);
          return fn(list.map(a => num(a, formula)));
        }
        if (t.v === 'true') return true;
        if (t.v === 'false') return false;
        if (t.v === 'pi') return Math.PI;
        if (!Object.prototype.hasOwnProperty.call(scope, t.v)) return fail(`Unknown name "${t.v}".`);
        return scope[t.v];
      }
      return fail(`Unexpected "${t.v}".`);
    } finally { depth--; }
  }

  const value = or();
  if (pos < tokens.length) fail(`Unexpected "${(tokens[pos] as { v: unknown }).v}".`);
  if (typeof value === 'number' && !Number.isFinite(value)) fail('Result is not a finite number.');
  return value;
}

/** Een formule of een vast getal als getal. */
export function evaluateNumber(formula: string | number, scope: RecipeScope): number {
  if (typeof formula === 'number') return formula;
  const v = evaluateFormula(formula, scope);
  if (typeof v === 'string') throw new RecipeFormulaError(`"${v}" is text, a number is needed.`, formula);
  return typeof v === 'boolean' ? (v ? 1 : 0) : v;
}
