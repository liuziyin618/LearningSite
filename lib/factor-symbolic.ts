// Exact, bounded polynomial arithmetic for the advanced factorisation questions.
// No eval, floating point grading, or variable denominators in answer fields.
type Q = [bigint, bigint];
export type Algebra = Map<string, Q>;
const maxRadicand = 1_000_000;
const gcd = (a: bigint, b: bigint): bigint => b ? gcd(b, a % b) : a < 0n ? -a : a;
function q(n: bigint, d = 1n): Q {
  if (!d) throw Error("分母不能为0");
  const g = gcd(n, d), sign = d < 0n ? -1n : 1n;
  n = n / g * sign; d = d / g * sign;
  if (n > 10n ** 24n || n < -(10n ** 24n) || d > 10n ** 24n) throw Error("系数过大");
  return [n, d];
}
const plus = (a: Q, b: Q): Q => q(a[0] * b[1] + b[0] * a[1], a[1] * b[1]);
const times = (a: Q, b: Q): Q => q(a[0] * b[0], a[1] * b[1]);
function root(r: number): [number, number] {
  let out = 1;
  for (let i = 2; i * i <= r; i++) while (r % (i * i) === 0) { out *= i; r /= i * i; }
  return [out, r];
}
function put(p: Algebra, x: number, y: number, r: number, c: Q) {
  if (x + y > 8) throw Error("次数过高");
  const k = `${x},${y},${r}`;
  const value = plus(p.get(k) ?? [0n, 1n], c);
  if (value[0]) p.set(k, value); else p.delete(k);
  if (p.size > 128) throw Error("式子过长");
}
const constant = (c: Q): Algebra => c[0] ? new Map([["0,0,1", c]]) : new Map();
export function algebraAdd(a: Algebra, b: Algebra, sign = 1): Algebra {
  const p = new Map(a);
  for (const [k, c] of b) { const [x, y, r] = k.split(",").map(Number); put(p, x, y, r, times(c, [BigInt(sign), 1n])); }
  return p;
}
export function algebraMultiply(a: Algebra, b: Algebra): Algebra {
  if (a.size * b.size > 1024) throw Error("式子过长");
  const p: Algebra = new Map();
  for (const [ka, ca] of a) for (const [kb, cb] of b) {
    const [x, y, r] = ka.split(",").map(Number), [u, v, s] = kb.split(",").map(Number);
    // All radicands are square-free. Shared primes leave the root as a whole-number factor.
    const common = r === 1 || s === 1 ? 1 : Number(gcd(BigInt(r), BigInt(s)));
    const radicand = (r / common) * (s / common);
    if (radicand > maxRadicand) throw Error("根式化简后的被开方数过大");
    put(p, x + u, y + v, radicand, q(ca[0] * cb[0] * BigInt(common), ca[1] * cb[1]));
  }
  return p;
}
export function algebraEqual(a: Algebra, b: Algebra) { return algebraAdd(a, b, -1).size === 0; }
export const algebraDegree = (p: Algebra) => Math.max(0, ...[...p.keys()].map(k => { const [x, y] = k.split(",").map(Number); return x + y; }));

function reciprocal(coefficient: Algebra): Algebra {
  if (!coefficient.size) throw Error("分母不能为0");
  const rational = coefficient.get("0,0,1");
  if (coefficient.size === 1 && rational) return constant(q(rational[1], rational[0]));
  let numerator = constant([1n, 1n]);
  let denominator = coefficient;
  for (let step = 0; denominator.size > 1; step++) {
    if (step === 8) throw Error("分母中的根式过于复杂");
    const radicand = [...denominator.keys()].map(key => Number(key.split(",")[2])).find(r => r > 1)!;
    let prime = 2;
    while (prime * prime <= radicand && radicand % prime !== 0) prime++;
    if (radicand % prime !== 0) prime = radicand;
    // Conjugating the terms containing sqrt(prime) removes that prime from the denominator.
    const conjugate: Algebra = new Map();
    for (const [key, [n, d]] of denominator) {
      const r = Number(key.split(",")[2]);
      conjugate.set(key, [r % prime === 0 ? -n : n, d]);
    }
    numerator = algebraMultiply(numerator, conjugate);
    denominator = algebraMultiply(denominator, conjugate);
  }
  const [[key, [n, d]]] = denominator;
  const radicand = Number(key.split(",")[2]);
  return algebraMultiply(numerator, new Map([[key, q(d, n * BigInt(radicand))]]));
}

export function parseAlgebra(raw: string): Algebra {
  if (raw.length > 160) throw Error("式子过长");
  const text = raw.replace(/[！-～]/g, c => String.fromCharCode(c.charCodeAt(0) - 0xfee0))
    .replace(/sqrt/gi, "√").replace(/[gG]/g, "√").replace(/−/g, "-").replace(/×/g, "*").replace(/÷/g, "/")
    .replace(/[²³⁴⁵⁶⁷⁸]/g, s => `^${"²³⁴⁵⁶⁷⁸".indexOf(s) + 2}`).replace(/\s/g, "");
  const tokens = text.match(/\d+|[xy√+\-*/()^]/g) ?? [];
  if (!text || tokens.join("") !== text || tokens.length > 100) throw Error("仅支持 x、y、整数、分数、括号和根式");
  let pos = 0, depth = 0;
  const peek = () => tokens[pos];
  const read = () => tokens[pos++];
  function atom(): Algebra {
    if (++depth > 18) throw Error("括号过深");
    let p: Algebra;
    const t = read();
    if (t === "+" || t === "-") p = algebraMultiply(constant([t === "-" ? -1n : 1n, 1n]), atom());
    else if (t === "(") { p = expression(); if (read() !== ")") throw Error("括号不完整"); }
    else if (t === "√") {
      const paren = peek() === "("; if (paren) read();
      const value = read();
      if (!/^\d+$/.test(value ?? "") || Number(value) > maxRadicand || (paren && read() !== ")")) throw Error("根号内请填0至1000000的整数");
      p = new Map();
      if (Number(value)) {
        const [out, radicand] = root(Number(value));
        put(p, 0, 0, radicand, [BigInt(out), 1n]);
      }
    } else if (t === "x" || t === "y") p = new Map([[t === "x" ? "1,0,1" : "0,1,1", [1n, 1n]]]);
    else if (/^\d+$/.test(t ?? "")) p = constant(q(BigInt(t)));
    else throw Error("请输入完整的因式");
    depth--; return p;
  }
  function power(): Algebra {
    if (peek() === "+" || peek() === "-") { const sign = read(); return algebraMultiply(constant([sign === "-" ? -1n : 1n,1n]),power()); }
    let p = atom();
    if (peek() === "^") { read(); const e = read(); if (!/^[0-8]$/.test(e ?? "")) throw Error("次数只支持0至8"); const base = p; p = constant([1n, 1n]); for (let i = 0; i < Number(e); i++) p = algebraMultiply(p, base); }
    return p;
  }
  function product(): Algebra {
    let p = power();
    while (pos < tokens.length && peek() !== ")" && peek() !== "+" && peek() !== "-") {
      const t = peek();
      if (t === "/") {
        read();
        const denominator = power();
        if (algebraDegree(denominator) !== 0) throw Error("因式内分母不能含x或y");
        p = algebraMultiply(p, reciprocal(denominator));
      } else { if (t === "*") read(); p = algebraMultiply(p, power()); }
    }
    return p;
  }
  function expression(): Algebra { let p = product(); while (peek() === "+" || peek() === "-") { const t = read(); p = algebraAdd(p, product(), t === "-" ? -1 : 1); } return p; }
  const result = expression(); if (pos !== tokens.length) throw Error("式子不完整"); return result;
}
export function validLinearFactor(value: string | number) { try { return algebraDegree(parseAlgebra(String(value))) === 1; } catch { return false; } }
export function algebraProduct(factors: readonly (string | number)[]) { return factors.reduce<Algebra>((p, f) => algebraMultiply(p, parseAlgebra(String(f))), constant([1n, 1n])); }
export function formatAlgebra(p: Algebra): string {
  const ordered = [...p].sort(([a], [b]) => { const [x,y,r] = a.split(",").map(Number), [u,v,s] = b.split(",").map(Number); return u+v-x-y || u-x || s-r; });
  return ordered.map(([key,[n,d]], i) => {
    const [x,y,r] = key.split(",").map(Number), abs = n < 0n ? -n : n;
    const pow = (v: string, e: number) => e === 0 ? "" : e === 1 ? v : v + "⁰¹²³⁴⁵⁶⁷⁸"[e];
    const unit = (r === 1 ? "" : `√${r}`) + pow("x", x) + pow("y", y);
    const c = d === 1n ? unit && abs === 1n ? "" : String(abs) : unit ? `(${abs}/${d})` : `${abs}/${d}`;
    return `${n < 0n ? i ? " − " : "−" : i ? " + " : ""}${c}${unit}`;
  }).join("") || "0";
}
function leadingMonomial(poly: Algebra) {
  let x = 0, y = 0;
  let coefficient: Algebra = new Map();
  for (const [key, value] of poly) {
    const [u, v, r] = key.split(",").map(Number);
    const order = u + v - x - y || u - x;
    if (order < 0) continue;
    if (order > 0) { x = u; y = v; coefficient = new Map(); }
    coefficient.set(`0,0,${r}`, value);
  }
  return { x, y, coefficient };
}

// Exact long division for the front-of-expression trial tool. Never changes the answer.
export function divideAlgebra(a: Algebra, b: Algebra): Algebra {
  if (!b.size) throw Error("提取因子不能为0");
  const divisor = leadingMonomial(b);
  const inverse = reciprocal(divisor.coefficient);
  if (!divisor.x && !divisor.y) return algebraMultiply(a, inverse);
  let remainder = new Map(a); const result: Algebra = new Map();
  for (let i = 0; remainder.size && i < 80; i++) {
    const { x, y, coefficient } = leadingMonomial(remainder);
    if (x < divisor.x || y < divisor.y) throw Error("该因子不能整除原式，请再试一个因子");
    const term: Algebra = new Map();
    for (const [key, value] of algebraMultiply(coefficient, inverse)) {
      const r = Number(key.split(",")[2]);
      put(term, x - divisor.x, y - divisor.y, r, value);
      put(result, x - divisor.x, y - divisor.y, r, value);
    }
    remainder = algebraAdd(remainder, algebraMultiply(term, b), -1);
  }
  if (remainder.size || !algebraEqual(algebraMultiply(result,b),a)) throw Error("暂不能整除，请换一个因子");
  return result;
}
