/**
 * 🎮 Matematik o'yinlar — sof mantiq (bazasiz): misollar generatori, «Sonlar jangi» jumboqlari,
 * javoblarni tekshirish va natijani hisoblash. Barcha javoblar SERVERDA tekshiriladi.
 *
 * O'yinlar:
 *  • duel   — «⚔️ Tezkor hisob dueli»: 10 ta misol, 60 soniya, raqib bilan (jonli / yozib olingan / robot)
 *  • daily  — «🏆 Kunlik turnir»: 30 ta misol, 60 soniya, kuniga bir urinish, kunlik TOP
 *  • target — «🧩 Sonlar jangi»: sonlarni + − × ÷ bilan birlashtirib nishon songa yetish, 120 soniya
 *
 * Daraja: easy (Oson · 1–2-sinf), mid (O'rta · 3–4-sinf), hard (Qiyin · Prezident maktablari).
 */

const LEVELS = {
  easy: { name: 'Oson', hint: '1–2-sinf' },
  mid: { name: "O'rta", hint: '3–4-sinf' },
  hard: { name: 'Qiyin', hint: 'Prezident maktablari' },
};

const GAMES = {
  duel: { name: '⚔️ Tezkor hisob dueli', count: 10, limit: 60000 },
  daily: { name: '🏆 Kunlik turnir', count: 30, limit: 60000 },
  target: { name: '🧩 Sonlar jangi', count: 10, limit: 120000 },
};

// ---------- urug'li tasodif (bir xil urug' → bir xil savollar) ----------
function rng(seed) {
  let a = (Number(seed) >>> 0) || 1;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
const ri = (r, lo, hi) => lo + Math.floor(r() * (hi - lo + 1));
const pick = (r, arr) => arr[Math.floor(r() * arr.length)];
function shuffle(r, arr) {
  const a = arr.slice();
  for (let i = a.length - 1; i > 0; i -= 1) {
    const j = Math.floor(r() * (i + 1));
    [a[i], a[j]] = [a[j], a[i]];
  }
  return a;
}
const strSeed = (s) => { let h = 2166136261; for (const ch of String(s)) { h ^= ch.charCodeAt(0); h = Math.imul(h, 16777619); } return h >>> 0; };

// ---------- tezkor hisob misollari ----------
function makeExample(r, level) {
  if (level === 'easy') {
    const k = ri(r, 0, 5);
    if (k <= 1) { const a = ri(r, 1, 10); const b = ri(r, 1, 10); return { text: `${a} + ${b}`, answer: a + b }; }
    if (k === 2) { const a = ri(r, 5, 20); const b = ri(r, 1, a); return { text: `${a} − ${b}`, answer: a - b }; }
    if (k === 3) { const a = ri(r, 10, 60); const b = ri(r, 2, 30); return { text: `${a} + ${b}`, answer: a + b }; }
    if (k === 4) { const a = ri(r, 20, 99); const b = ri(r, 1, a - 1); return { text: `${a} − ${b}`, answer: a - b }; }
    const b = ri(r, 2, 9); const x = ri(r, 1, 10); return { text: `? + ${b} = ${x + b}`, answer: x };
  }
  if (level === 'mid') {
    const k = ri(r, 0, 5);
    if (k <= 1) { const a = ri(r, 2, 10); const b = ri(r, 2, 10); return { text: `${a} × ${b}`, answer: a * b }; }
    if (k === 2) { const b = ri(r, 2, 10); const x = ri(r, 2, 10); return { text: `${b * x} ÷ ${b}`, answer: x }; }
    if (k === 3) { const a = ri(r, 100, 600); const b = ri(r, 50, 399); return { text: `${a} + ${b}`, answer: a + b }; }
    if (k === 4) { const a = ri(r, 200, 999); const b = ri(r, 20, a - 50); return { text: `${a} − ${b}`, answer: a - b }; }
    const a = ri(r, 11, 49); const b = ri(r, 2, 9); return { text: `${a} × ${b}`, answer: a * b };
  }
  // hard
  const k = ri(r, 0, 6);
  if (k === 0) { const a = ri(r, 2, 9); const b = ri(r, 2, 9); const c = ri(r, 2, 30); return { text: `${a} × ${b} + ${c}`, answer: a * b + c }; }
  if (k === 1) { const a = ri(r, 2, 12); const b = ri(r, 2, 12); const c = ri(r, 2, 6); return { text: `(${a} + ${b}) × ${c}`, answer: (a + b) * c }; }
  if (k === 2) { const a = ri(r, 12, 25); const b = ri(r, 11, 19); return { text: `${a} × ${b}`, answer: a * b }; }
  if (k === 3) { const b = ri(r, 3, 12); const x = ri(r, 11, 30); return { text: `${b * x} ÷ ${b}`, answer: x }; }
  if (k === 4) { const a = ri(r, 4, 15); return { text: `${a}²`, answer: a * a }; }
  if (k === 5) { const b = ri(r, 3, 12); const x = ri(r, 3, 15); return { text: `? × ${b} = ${b * x}`, answer: x }; }
  const b = ri(r, 2, 9); const c = ri(r, 2, 9); const a = ri(r, b * c + 5, 200); return { text: `${a} − ${b} × ${c}`, answer: a - b * c };
}

function withOptions(r, q) {
  const ans = q.answer;
  const set = new Set([ans]);
  const cands = shuffle(r, [ans + 1, ans - 1, ans + 2, ans - 2, ans + 10, ans - 10, ans + 5, ans - 5,
    Number(String(Math.abs(ans)).split('').reverse().join('')) || ans + 3]);
  for (const c of cands) {
    if (set.size >= 4) break;
    if (c >= 0 && Number.isInteger(c)) set.add(c);
  }
  let x = ans + 3;
  while (set.size < 4) set.add(x++);
  const options = shuffle(r, [...set]);
  return { text: q.text, options, correct: options.indexOf(ans) };
}

/** Tezkor hisob savollari: [{ text, options[4], correct }] */
function makeQuiz(seed, level, count) {
  const r = rng(seed);
  const out = [];
  const seen = new Set();
  let guard = 0;
  while (out.length < count && guard < count * 20) {
    guard += 1;
    const q = makeExample(r, level);
    if (seen.has(q.text)) continue;
    seen.add(q.text);
    out.push(withOptions(r, q));
  }
  return out;
}

// ---------- 🧩 Sonlar jangi ----------
const TARGET_CFG = {
  easy: { n: 3, max: 9, ops: ['+', '-'], tmin: 3, tmax: 25 },
  mid: { n: 4, max: 10, ops: ['+', '-', '*'], tmin: 5, tmax: 60 },
  hard: { n: 4, max: 13, ops: ['+', '-', '*', '/'], tmin: 10, tmax: 120 },
};

function applyOp(a, op, b) {
  if (op === '+') return a + b;
  if (op === '-') return a - b >= 0 ? a - b : null;
  if (op === '*') return a * b;
  if (op === '/') return b !== 0 && a % b === 0 ? a / b : null;
  return null;
}

function makePuzzle(r, level) {
  const c = TARGET_CFG[level];
  for (let tries = 0; tries < 500; tries += 1) {
    const nums = Array.from({ length: c.n }, () => ri(r, 1, c.max));
    // tasodifiy tartibda ikki sonni birlashtirib, bitta son qolguncha
    let pool = nums.slice();
    let ok = true;
    while (pool.length > 1) {
      const i = ri(r, 0, pool.length - 1);
      let j = ri(r, 0, pool.length - 2);
      if (j >= i) j += 1;
      const v = applyOp(pool[i], pick(r, c.ops), pool[j]);
      if (v === null || v > 999) { ok = false; break; }
      pool = pool.filter((_, k) => k !== i && k !== j).concat(v);
    }
    const t = pool[0];
    if (!ok || t < c.tmin || t > c.tmax || nums.includes(t)) continue;
    return { nums, target: t, ops: c.ops };
  }
  return { nums: [2, 3, 4].slice(0, c.n), target: 9, ops: c.ops };
}

function makePuzzles(seed, level, count) {
  const r = rng(seed);
  return Array.from({ length: count }, () => makePuzzle(r, level));
}

/**
 * O'yinchi qadamlarini tekshiradi: steps = [[i, op, j], ...] — plitkalar indekslari
 * (boshlang'ich sonlar 0..n-1, har bir qadam natijasi keyingi indeksga qo'shiladi).
 * To'g'ri, agar barcha sonlar ishlatilib, oxirgi natija nishonga teng bo'lsa.
 */
function checkSteps(p, steps) {
  if (!Array.isArray(steps) || steps.length !== p.nums.length - 1) return false;
  const vals = p.nums.slice();
  const used = new Set();
  for (const s of steps) {
    if (!Array.isArray(s) || s.length !== 3) return false;
    const [i, op, j] = s;
    if (!Number.isInteger(i) || !Number.isInteger(j) || i === j) return false;
    if (i < 0 || j < 0 || i >= vals.length || j >= vals.length || used.has(i) || used.has(j)) return false;
    if (!p.ops.includes(op)) return false;
    const v = applyOp(vals[i], op, vals[j]);
    if (v === null) return false;
    used.add(i); used.add(j);
    vals.push(v);
  }
  return vals[vals.length - 1] === p.target && used.size === vals.length - 1;
}

// ---------- natija ----------
/** a, b: { correct, time_ms } → 'win' | 'lose' | 'draw' (a nuqtai nazaridan) */
function compare(a, b) {
  if (a.correct !== b.correct) return a.correct > b.correct ? 'win' : 'lose';
  if (a.correct === 0) return 'draw';
  if (Math.abs(a.time_ms - b.time_ms) < 300) return 'draw';
  return a.time_ms < b.time_ms ? 'win' : 'lose';
}

/** Robot raqib: savollarga javob vaqti va to'g'riligi (darajaga qarab) */
function botTimeline(seed, level, count, limit) {
  const r = rng(seed);
  const cfg = { easy: [2200, 5200, 0.8], mid: [2600, 6200, 0.75], hard: [3200, 7500, 0.7] }[level];
  const out = [];
  let t = 0;
  for (let i = 0; i < count; i += 1) {
    t += ri(r, cfg[0], cfg[1]);
    if (t > limit) break;
    out.push({ i, ok: r() < cfg[2], t });
  }
  return out;
}

// Toshkent sanasi (YYYY-MM-DD) — kunlik turnir va reyting uchun
function tashkentDay(ts = Date.now()) {
  return new Date(ts + 5 * 3600 * 1000).toISOString().slice(0, 10);
}

const BOT_NAMES = ['🤖 Robot Pifagor', '🤖 Robot Al-Xorazmiy', '🤖 Robot Ulug\'bek', '🤖 Robot Beruniy'];

module.exports = { LEVELS, GAMES, rng, strSeed, makeQuiz, makePuzzles, checkSteps, compare, botTimeline, tashkentDay, BOT_NAMES, TARGET_CFG };
