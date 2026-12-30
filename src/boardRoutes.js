/**
 * ♟ Shaxmat va shashka — mini ilova API si (1-bosqich: robot bilan o'yin va kun masalasi, hammasi bepul).
 *
 * Robot o'quvchining telefonida o'ylaydi (/board.js), shuning uchun robot bilan o'yin natijasi reytingga kirmaydi.
 * Kun masalasini server tekshiradi. Kunlar Toshkent vaqti bilan hisoblanadi.
 */
const { db } = require('./db');
const { tashkentDay } = require('./games');
const { chess, browserSource } = require('./boardEngine');
const PUZZLES = require('./puzzles');

const DAY_MS = 24 * 3600 * 1000;
const dayNo = (day) => Math.round(Date.parse(`${day}T00:00:00Z`) / DAY_MS);
const dayOf = (no) => new Date(no * DAY_MS).toISOString().slice(0, 10);
const puzzleOf = (day) => PUZZLES[dayNo(day) % PUZZLES.length];
const GAME = { chess: 'Shaxmat', draughts: 'Shashka' };
const LEVEL = { 1: 'Yangi', 2: 'Havaskor', 3: 'Kuchli' };

const isMate = (s) => { const o = chess.over(s); return !!o && o.why === 'mate'; };
const solution = (fen) => { const s = chess.fromFen(fen); return chess.moves(s).find((m) => isMate(chess.play(s, m))); };

module.exports = ({ ApiError, need, wlog }) => {
  const find = (me, day) => db('puzzle_solves').where({ user_tg: me.tg, day }).first();
  async function rowOf(me, day) {
    const r = await find(me, day);
    if (r) return r;
    // Ikki so'rov bir vaqtda kelsa, ikkinchisi yozilgan qatorni o'qiydi
    try { await db('puzzle_solves').insert({ user_tg: me.tg, day, created_at: Date.now() }); } catch (e) { const x = await find(me, day); if (!x) throw e; }
    return find(me, day);
  }
  // Ketma-ket yechilgan kunlar (bugun hali yechilmagan bo'lsa, kechagacha) va shu hafta
  async function progress(me, day) {
    const rows = await db('puzzle_solves').where({ user_tg: me.tg, solved: 1 }).orderBy('day', 'desc').limit(400).select('day');
    const set = new Set(rows.map((r) => r.day));
    const today = dayNo(day);
    let n = set.has(day) ? today : today - 1;
    let streak = 0;
    while (set.has(dayOf(n))) { streak += 1; n -= 1; }
    const wd = (new Date(`${day}T00:00:00Z`).getUTCDay() + 6) % 7; // dushanba = 0
    return { streak, today: wd, week: Array.from({ length: 7 }, (_, i) => set.has(dayOf(today - wd + i))) };
  }
  async function puzzleView(me, day, row) {
    const fen = puzzleOf(day);
    const done = !!(row && (row.solved || row.shown));
    const sol = done ? solution(fen) : null;
    return { day, fen, tries: row ? row.tries : 0, solved: !!(row && row.solved), shown: !!(row && row.shown), solution: sol && { from: sol.from, to: sol.to }, ...(await progress(me, day)) };
  }

  const routes = {
    'GET /api/puzzle': async (me) => {
      await need('games', me);
      const day = tashkentDay();
      return puzzleView(me, day, await find(me, day));
    },
    // Yurishni tekshirish: { day, from, to }
    'POST /api/puzzle/move': async (me, q, b) => {
      await need('games', me);
      const day = tashkentDay();
      if (b.day !== day) throw new ApiError(400, 'new_day', 'Yangi kun boshlandi — yangi masala tayyor');
      const row = await rowOf(me, day);
      const s = chess.fromFen(puzzleOf(day));
      const mv = chess.moves(s).filter((m) => m.from === Number(b.from) && m.to === Number(b.to));
      if (!mv.length) throw new ApiError(400, 'bad_input', "Bunday yurib bo'lmaydi");
      const ok = mv.some((m) => isMate(chess.play(s, m)));
      if (row.solved || row.shown) return { ok, ...(await puzzleView(me, day, row)) };
      if (ok) {
        const n = await db('puzzle_solves').where({ id: row.id, solved: 0, shown: 0 }).update({ solved: 1 });
        if (n) wlog(me.tg, `♟ Kun masalasini yechdi (${row.tries + 1}-urinishda)`);
      } else await db('puzzle_solves').where({ id: row.id }).increment('tries', 1);
      return { ok, ...(await puzzleView(me, day, await find(me, day))) };
    },
    // Maslahat: qaysi dona yurishini aytadi
    'POST /api/puzzle/hint': async (me) => {
      await need('games', me);
      return { from: solution(puzzleOf(tashkentDay())).from };
    },
    'POST /api/puzzle/show': async (me) => {
      await need('games', me);
      const day = tashkentDay();
      const row = await rowOf(me, day);
      await db('puzzle_solves').where({ id: row.id, solved: 0 }).update({ shown: 1 });
      return puzzleView(me, day, await find(me, day));
    },
    // Robot bilan o'yin boshlangani — faqat log uchun
    'POST /api/board/start': async (me, q, b) => {
      await need('games', me);
      if (!GAME[b.game] || !LEVEL[b.level]) throw new ApiError(400, 'bad_input', "O'yinni tanlang");
      wlog(me.tg, `♟ ${GAME[b.game]}: robot bilan (${LEVEL[b.level]})`);
      return { ok: true };
    },
  };

  const serveEngine = (res) => {
    res.writeHead(200, { 'Content-Type': 'text/javascript; charset=utf-8', 'Cache-Control': 'no-cache' });
    res.end(browserSource);
  };
  return { routes, serveEngine };
};
module.exports.solution = solution;
