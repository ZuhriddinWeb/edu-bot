/**
 * 🎮 Matematik o'yinlar — mini ilova API si.
 *
 * To'lov: har bir o'quvchiga `game_free_count` (standart 3) ta bepul o'yin, keyin har bir o'yin
 * uchun `game_price` so'm umumiy balansdan yechiladi. Adminlar uchun bepul.
 *
 * Duel (⚔️ Tezkor hisob): «Raqib topish» → shu darajada kutayotgan o'yinchi bo'lsa, jonli duel;
 * 12 soniyada hech kim chiqmasa — boshqa o'quvchining yozib olingan o'yini (ghost) bilan,
 * u ham bo'lmasa — robot bilan. Do'stni chaqirish: tugagan o'yin havolasi (startapp=gc_<kod>),
 * do'st xuddi shu misollarni yechadi va natijalar solishtiriladi.
 *
 * Vaqt va javoblar faqat serverda hisoblanadi (aldab bo'lmasin).
 */
const crypto = require('crypto');
const { db } = require('./db');
const G = require('./games');
const { getNum, charge, esc, money } = require('./utils');

const COUNTDOWN = 3500; // 3-2-1
const WAIT_LIVE = 12000; // jonli raqib kutish
const GRACE = 1500;
const DAY_MS = 24 * 3600 * 1000;

module.exports = (h) => {
  const { ApiError, need, wlog, bot } = h;
  const nowMs = () => Date.now();
  const J = (s, d) => { try { return s ? JSON.parse(s) : d; } catch (e) { return d; } };
  const level = (v) => (G.LEVELS[v] ? v : (() => { throw new ApiError(400, 'bad_input', "Darajani tanlang"); })());
  const userName = async (tg) => {
    const u = await db('users').where({ tg_id: tg }).first();
    return u ? `${u.first_name || ''} ${(u.last_name || '').slice(0, 1)}${u.last_name ? '.' : ''}`.trim() || "O'quvchi" : "O'quvchi";
  };

  // ---------- to'lov ----------
  async function freeLeft(me) {
    if (me.admin) return Infinity;
    const used = Number((await db('game_plays').where({ user_tg: me.tg, free: 1 }).count({ c: '*' }))[0].c);
    return Math.max(0, (await getNum('game_free_count')) - used);
  }
  async function pay(me, what) {
    if (me.admin) return { cost: 0, free: 0 };
    if ((await freeLeft(me)) > 0) return { cost: 0, free: 1 };
    const price = await getNum('game_price');
    if (price > 0) {
      const r = await charge(me.tg, price, 'game', `🎮 ${what}`);
      if (r === 'nofunds') {
        throw new ApiError(402, 'nofunds', `Bepul o'yinlaringiz tugadi. Bitta o'yin — ${money(price)}. Balansingizda mablag' yetarli emas.`);
      }
    }
    return { cost: price, free: 0 };
  }
  async function refund(play) {
    if (play.cost > 0) {
      await db('users').where({ tg_id: play.user_tg }).increment('balance', play.cost);
      await db('transactions').insert({ user_tg: play.user_tg, amount: play.cost, type: 'game', note: "🎮 O'yin bekor qilindi (qaytarildi)", created_at: nowMs() });
    }
    await db('game_plays').where({ id: play.id }).del();
  }

  // ---------- holat ----------
  const limitOf = (kind) => G.GAMES[kind === 'challenge' ? 'duel' : kind].limit;
  const countOf = (round) => J(round.questions, []).length;

  // Raqibning hozirgi holati (yozib olingan / robot raqib — o'tgan vaqtga qarab)
  async function opponentView(play, elapsed) {
    if (!play.opp_kind) return null;
    if (play.opp_kind === 'bot') {
      const d = J(play.opp_data, {});
      const seen = (d.timeline || []).filter((a) => a.t <= elapsed);
      const fin = elapsed >= (d.total || 0);
      return { name: d.name, kind: 'bot', answered: seen.length, correct: seen.filter((a) => a.ok).length, finished: fin };
    }
    const o = await db('game_plays').where({ id: play.opp_play_id }).first();
    if (!o) return null;
    const ans = J(o.answers, []);
    const name = await userName(o.user_tg);
    if (play.opp_kind === 'live') {
      return { name, kind: 'live', answered: ans.length, correct: ans.filter((a) => a.ok).length, finished: !!o.finished_at };
    }
    const seen = ans.filter((a) => a.t <= elapsed);
    return { name, kind: play.opp_kind, answered: seen.length, correct: seen.filter((a) => a.ok).length, finished: elapsed >= o.time_ms };
  }

  // O'yinni yakunlash (vaqt tugadi yoki hammasiga javob berildi)
  async function finalize(play) {
    if (play.finished_at) return play;
    const round = await db('game_rounds').where({ id: play.round_id }).first();
    const ans = J(play.answers, []);
    const limit = limitOf(play.kind);
    const all = ans.length >= countOf(round);
    const last = ans.length ? ans[ans.length - 1].t : limit;
    const upd = { finished_at: nowMs(), time_ms: Math.min(limit, all ? last : limit) };
    if (play.kind === 'target') upd.time_ms = Math.min(limit, ans.length ? last : limit);
    await db('game_plays').where({ id: play.id }).whereNull('finished_at').update(upd);
    return db('game_plays').where({ id: play.id }).first();
  }

  // Duel natijasini hisoblash (ikkala tomon ham tugagan bo'lsa)
  async function settle(play) {
    if (play.result || !play.finished_at || !['duel', 'challenge'].includes(play.kind)) return play;
    let opp;
    if (play.opp_kind === 'bot') {
      const d = J(play.opp_data, {});
      opp = { correct: (d.timeline || []).filter((a) => a.ok).length, time_ms: d.total };
    } else {
      let o = await db('game_plays').where({ id: play.opp_play_id }).first();
      if (!o) return play;
      if (play.opp_kind === 'live' && !o.finished_at) {
        // Raqib ilovani yopib qo'ygan bo'lsa — vaqti tugagach majburan yakunlaymiz
        if (nowMs() < Number(o.started_at) + limitOf(o.kind) + 8000) return play;
        o = await finalize(o);
      }
      opp = o;
    }
    const res = G.compare(play, opp);
    await db('game_plays').where({ id: play.id }).whereNull('result').update({ result: res });
    if (play.opp_kind === 'live') {
      const back = res === 'win' ? 'lose' : res === 'lose' ? 'win' : 'draw';
      await db('game_plays').where({ id: play.opp_play_id }).whereNull('result').update({ result: back });
    }
    if (play.opp_kind === 'challenge') notifyChallenger(play, opp, res).catch(() => {});
    return db('game_plays').where({ id: play.id }).first();
  }

  async function notifyChallenger(play, opp, res) {
    const name = await userName(play.user_tg);
    const t = res === 'win' ? `😮 ${esc(name)} sizni yutdi` : res === 'lose' ? `🎉 Siz ${esc(name)} ni yutdingiz` : `🤝 ${esc(name)} bilan durang`;
    const text = `⚔️ <b>Chaqiruvingiz qabul qilindi!</b>\n\n${t}: <b>${opp.correct} : ${play.correct}</b>\n\nYana o'ynash uchun mini ilovani oching → «🎮 O'yinlar».`;
    await bot().telegram.sendMessage(opp.user_tg, text, { parse_mode: 'HTML' });
  }

  // Kutish 12 soniyadan oshsa — yozib olingan o'yin yoki robot bilan boshlaymiz
  async function fallbackOpponent(play, round) {
    const n = await db('game_rounds').where({ id: round.id, status: 'waiting' }).update({ status: 'ghost' });
    if (!n) return; // shu paytda jonli raqib qo'shildi
    const start = nowMs() + COUNTDOWN;
    const ghosts = await db('game_plays').whereIn('kind', ['duel', 'challenge']).where({ level: play.level })
      .whereNot({ user_tg: play.user_tg }).whereNotNull('finished_at').where('correct', '>', 0)
      .orderBy('id', 'desc').limit(100);
    const g = ghosts.length ? ghosts[Math.floor(Math.random() * ghosts.length)] : null;
    if (g) {
      const gr = await db('game_rounds').where({ id: g.round_id }).first();
      await db('game_rounds').where({ id: round.id }).update({ questions: gr.questions, start_at: start });
      await db('game_plays').where({ id: play.id }).update({ opp_play_id: g.id, opp_kind: 'ghost', started_at: start });
    } else {
      const tl = G.botTimeline(crypto.randomInt(1e9), play.level, countOf(round), G.GAMES.duel.limit);
      const total = tl.length === countOf(round) ? tl[tl.length - 1].t : G.GAMES.duel.limit;
      await db('game_rounds').where({ id: round.id }).update({ start_at: start });
      await db('game_plays').where({ id: play.id }).update({
        opp_kind: 'bot', started_at: start,
        opp_data: JSON.stringify({ name: G.BOT_NAMES[crypto.randomInt(G.BOT_NAMES.length)], timeline: tl, total }),
      });
    }
  }

  // O'yinchiga ko'rsatiladigan holat
  async function view(playId, me) {
    let play = await db('game_plays').where({ id: Number(playId), user_tg: me.tg }).first();
    if (!play || !['duel', 'challenge', 'daily', 'target'].includes(play.kind)) throw new ApiError(404, 'not_found', "O'yin topilmadi");
    let round = await db('game_rounds').where({ id: play.round_id }).first();
    const t = nowMs();
    if (!play.started_at && round.status === 'waiting' && t - Number(round.created_at) > WAIT_LIVE) {
      await fallbackOpponent(play, round);
      play = await db('game_plays').where({ id: play.id }).first();
      round = await db('game_rounds').where({ id: round.id }).first();
    }
    const limit = limitOf(play.kind);
    if (play.started_at && !play.finished_at && t > Number(play.started_at) + limit + GRACE) play = await finalize(play);
    if (play.finished_at) play = await settle(play);
    const base = { id: play.id, kind: play.kind, level: play.level, now: t, limit, correct: play.correct, wrong: play.wrong };
    if (!play.started_at) return { ...base, status: 'waiting', waited: t - Number(round.created_at) };
    const elapsed = t - Number(play.started_at);
    const ans = J(play.answers, []);
    const items = J(round.questions, []);
    const out = {
      ...base,
      status: play.finished_at ? 'finished' : elapsed < 0 ? 'countdown' : 'playing',
      startAt: Number(play.started_at),
      answered: ans.map((a) => ({ i: a.i, ok: a.ok })),
      opponent: await opponentView(play, play.finished_at ? Infinity : elapsed),
      result: play.result || null,
      time_ms: play.time_ms,
    };
    if (play.kind === 'target') out.puzzles = items.map((p) => ({ nums: p.nums, target: p.target, ops: p.ops }));
    else out.questions = items.map((q) => ({ text: q.text, options: q.options }));
    if (play.finished_at && play.opp_kind && play.opp_kind !== 'bot') {
      const o = await db('game_plays').where({ id: play.opp_play_id }).first();
      if (o) out.opponentFinal = { correct: o.correct, time_ms: o.time_ms, finished: !!o.finished_at };
    } else if (play.finished_at && play.opp_kind === 'bot') {
      const d = J(play.opp_data, {});
      out.opponentFinal = { correct: (d.timeline || []).filter((a) => a.ok).length, time_ms: d.total, finished: true };
    }
    if (play.finished_at && play.kind === 'daily') out.rank = await dailyRank(play);
    return out;
  }

  async function dailyRank(play) {
    const better = Number((await db('game_plays').where({ kind: 'daily', day: play.day, level: play.level }).whereNotNull('finished_at')
      .where((q) => q.where('correct', '>', play.correct).orWhere((q2) => q2.where('correct', play.correct).andWhere('time_ms', '<', play.time_ms)))
      .count({ c: '*' }))[0].c);
    const total = Number((await db('game_plays').where({ kind: 'daily', day: play.day, level: play.level }).whereNotNull('finished_at').count({ c: '*' }))[0].c);
    return { place: better + 1, total };
  }

  async function newPlay(me, round, kind, extra) {
    const [id] = await db('game_plays').insert({
      round_id: round.id, user_tg: me.tg, kind, level: round.level, day: G.tashkentDay(), answers: '[]', created_at: nowMs(), ...extra,
    });
    return id;
  }

  const routes = {
    // Bosh sahifa ma'lumotlari
    'GET /api/game/info': async (me) => {
      await need('games', me);
      const day = G.tashkentDay();
      const today = await db('game_plays').where({ user_tg: me.tg, kind: 'daily', day }).select('level');
      const week = nowMs() - 7 * DAY_MS;
      const mine = await db('game_plays').where({ user_tg: me.tg }).whereIn('kind', ['duel', 'challenge']).where('created_at', '>=', week).select('result');
      const fl = await freeLeft(me);
      return {
        freeLeft: fl === Infinity ? null : fl, price: await getNum('game_price'), balance: me.u.balance,
        levels: G.LEVELS, games: G.GAMES, dailyDone: today.map((r) => r.level),
        puzzleDone: !!(await db('puzzle_solves').where({ user_tg: me.tg, day, solved: 1 }).first()),
        board: (await db('board_games').where({ status: 'live' }).where((w) => w.where('white_tg', me.tg).orWhere('black_tg', me.tg)).orderBy('id', 'desc').limit(1).select('id', 'game'))[0] || null,
        week: { win: mine.filter((r) => r.result === 'win').length, lose: mine.filter((r) => r.result === 'lose').length, draw: mine.filter((r) => r.result === 'draw').length },
      };
    },

    // ⚔️ Duel: raqib topish
    'POST /api/game/duel/find': async (me, q, b) => {
      await need('games', me);
      const lv = level(b.level);
      const p = await pay(me, "O'yin: tezkor hisob dueli");
      const t = nowMs();
      // shu darajada kutayotgan boshqa o'yinchi bormi?
      const waiting = await db('game_rounds').where({ kind: 'duel', level: lv, status: 'waiting' }).whereNot({ host_tg: me.tg })
        .where('created_at', '>', t - WAIT_LIVE + 1000).orderBy('id').limit(3);
      for (const r of waiting) {
        const start = t + COUNTDOWN;
        const n = await db('game_rounds').where({ id: r.id, status: 'waiting' }).update({ status: 'live', start_at: start });
        if (!n) continue;
        const host = await db('game_plays').where({ round_id: r.id, user_tg: r.host_tg }).first();
        const id = await newPlay(me, r, 'duel', { ...p, opp_play_id: host.id, opp_kind: 'live', started_at: start });
        await db('game_plays').where({ id: host.id }).update({ opp_play_id: id, opp_kind: 'live', started_at: start });
        wlog(me.tg, `🎮 Duel (${G.LEVELS[lv].name}) — jonli raqib topildi`);
        return view(id, me);
      }
      const [rid] = await db('game_rounds').insert({
        kind: 'duel', level: lv, status: 'waiting', host_tg: me.tg, created_at: t,
        questions: JSON.stringify(G.makeQuiz(crypto.randomInt(1e9), lv, G.GAMES.duel.count)),
      });
      const round = await db('game_rounds').where({ id: rid }).first();
      const id = await newPlay(me, round, 'duel', p);
      wlog(me.tg, `🎮 Duel (${G.LEVELS[lv].name}) — raqib qidirilmoqda`);
      return view(id, me);
    },

    // Kutishni bekor qilish (pul qaytariladi)
    'POST /api/game/cancel': async (me, q, b) => {
      const play = await db('game_plays').where({ id: Number(b.play), user_tg: me.tg }).first();
      if (!play || play.started_at) return { ok: false };
      const n = await db('game_rounds').where({ id: play.round_id, status: 'waiting' }).update({ status: 'cancel' });
      if (!n) return { ok: false };
      await refund(play);
      return { ok: true };
    },

    // ⚔️ Do'stning chaqiruvini qabul qilish
    'POST /api/game/duel/challenge': async (me, q, b) => {
      await need('games', me);
      const src = await db('game_plays').where({ code: String(b.code || '').toLowerCase() }).first();
      if (!src || !src.finished_at) throw new ApiError(404, 'not_found', 'Chaqiruv topilmadi');
      if (Number(src.user_tg) === Number(me.tg)) throw new ApiError(400, 'bad_input', "Bu o'zingizning chaqiruvingiz. Havolani do'stlaringizga yuboring!");
      if (await db('game_plays').where({ user_tg: me.tg, opp_play_id: src.id, opp_kind: 'challenge' }).first()) {
        throw new ApiError(400, 'bad_input', 'Bu chaqiruvni allaqachon qabul qilgansiz');
      }
      const p = await pay(me, "O'yin: do'st chaqiruvi");
      const round = await db('game_rounds').where({ id: src.round_id }).first();
      const id = await newPlay(me, round, 'challenge', { ...p, opp_play_id: src.id, opp_kind: 'challenge', started_at: nowMs() + COUNTDOWN });
      wlog(me.tg, `🎮 Do'st chaqiruvini qabul qildi (${G.LEVELS[round.level].name})`);
      return view(id, me);
    },

    // Chaqiruv haqida (kim chaqirdi) — qabul qilishdan oldin ko'rsatish uchun
    'GET /api/game/challenge': async (me, q) => {
      await need('games', me);
      const src = await db('game_plays').where({ code: String(q.code || '').toLowerCase() }).first();
      if (!src || !src.finished_at) throw new ApiError(404, 'not_found', 'Chaqiruv topilmadi');
      return { name: await userName(src.user_tg), level: src.level, correct: src.correct, own: Number(src.user_tg) === Number(me.tg), freeLeft: (await freeLeft(me)) === Infinity ? null : await freeLeft(me), price: await getNum('game_price') };
    },

    // Tugagan duelni do'stga yuborish havolasi
    'POST /api/game/share': async (me, q, b) => {
      const play = await db('game_plays').where({ id: Number(b.play), user_tg: me.tg }).first();
      if (!play || !play.finished_at || !['duel', 'challenge'].includes(play.kind)) throw new ApiError(400, 'bad_input', "Avval o'yinni tugating");
      let { code } = play;
      if (!code) {
        code = crypto.randomBytes(5).toString('hex');
        await db('game_plays').where({ id: play.id }).update({ code });
      }
      const username = bot().botInfo.username;
      return { code, link: `https://t.me/${username}?startapp=gc_${code}`, level: play.level, correct: play.correct };
    },

    // 🏆 Kunlik turnir: kuniga har bir darajada bitta urinish
    'POST /api/game/daily/start': async (me, q, b) => {
      await need('games', me);
      const lv = level(b.level);
      const day = G.tashkentDay();
      if (await db('game_plays').where({ user_tg: me.tg, kind: 'daily', day, level: lv }).first()) {
        throw new ApiError(400, 'bad_input', `Bugun «${G.LEVELS[lv].name}» darajasida qatnashgansiz. Ertaga yangi turnir!`);
      }
      let round = await db('game_rounds').where({ kind: 'daily', day, level: lv }).first();
      if (!round) {
        await db('game_rounds').insert({
          kind: 'daily', level: lv, day, status: 'done', created_at: nowMs(),
          questions: JSON.stringify(G.makeQuiz(G.strSeed(`${day}:${lv}`), lv, G.GAMES.daily.count)),
        });
        round = await db('game_rounds').where({ kind: 'daily', day, level: lv }).orderBy('id').first();
      }
      const p = await pay(me, "O'yin: kunlik turnir");
      const id = await newPlay(me, round, 'daily', { ...p, started_at: nowMs() + COUNTDOWN });
      wlog(me.tg, `🎮 Kunlik turnir (${G.LEVELS[lv].name})`);
      return view(id, me);
    },

    // 🧩 Sonlar jangi
    'POST /api/game/target/start': async (me, q, b) => {
      await need('games', me);
      const lv = level(b.level);
      const p = await pay(me, "O'yin: sonlar jangi");
      const [rid] = await db('game_rounds').insert({
        kind: 'target', level: lv, status: 'done', host_tg: me.tg, created_at: nowMs(),
        questions: JSON.stringify(G.makePuzzles(crypto.randomInt(1e9), lv, G.GAMES.target.count)),
      });
      const round = await db('game_rounds').where({ id: rid }).first();
      const id = await newPlay(me, round, 'target', { ...p, started_at: nowMs() + COUNTDOWN });
      wlog(me.tg, `🎮 Sonlar jangi (${G.LEVELS[lv].name})`);
      return view(id, me);
    },

    'GET /api/game/state': async (me, q) => view(q.play, me),

    // Tezkor hisob: javob (savollar ketma-ket)
    'POST /api/game/answer': async (me, q, b) => {
      let play = await db('game_plays').where({ id: Number(b.play), user_tg: me.tg }).first();
      if (!play || play.kind === 'target') throw new ApiError(404, 'not_found', "O'yin topilmadi");
      if (play.finished_at) return { done: true, state: await view(play.id, me) };
      const elapsed = nowMs() - Number(play.started_at);
      const limit = limitOf(play.kind);
      if (!play.started_at || elapsed < -500) throw new ApiError(400, 'bad_input', "O'yin hali boshlanmadi");
      if (elapsed > limit + GRACE) { await finalize(play); return { done: true, timeUp: true, state: await view(play.id, me) }; }
      const round = await db('game_rounds').where({ id: play.round_id }).first();
      const qs = J(round.questions, []);
      const ans = J(play.answers, []);
      const i = Number(b.i);
      if (i !== ans.length || !qs[i]) return { ok: null, stale: true, answeredCount: ans.length };
      const ok = Number(b.c) === qs[i].correct;
      ans.push({ i, c: Number(b.c), ok, t: Math.max(0, Math.min(elapsed, limit)) });
      // bir vaqtdagi ikki so'rov bir javobni ikki marta yozmasin
      const n = await db('game_plays').where({ id: play.id, correct: play.correct, wrong: play.wrong }).whereNull('finished_at')
        .update({ answers: JSON.stringify(ans), correct: play.correct + (ok ? 1 : 0), wrong: play.wrong + (ok ? 0 : 1) });
      if (!n) return { ok: null, stale: true };
      play = await db('game_plays').where({ id: play.id }).first();
      const done = ans.length >= qs.length;
      if (done) await finalize(play);
      return { ok, correct: qs[i].correct, done, state: done ? await view(play.id, me) : undefined };
    },

    // Sonlar jangi: jumboq yechimi
    'POST /api/game/solve': async (me, q, b) => {
      let play = await db('game_plays').where({ id: Number(b.play), user_tg: me.tg, kind: 'target' }).first();
      if (!play) throw new ApiError(404, 'not_found', "O'yin topilmadi");
      if (play.finished_at) return { done: true, state: await view(play.id, me) };
      const elapsed = nowMs() - Number(play.started_at);
      if (elapsed < -500) throw new ApiError(400, 'bad_input', "O'yin hali boshlanmadi");
      if (elapsed > G.GAMES.target.limit + GRACE) { await finalize(play); return { done: true, timeUp: true, state: await view(play.id, me) }; }
      const round = await db('game_rounds').where({ id: play.round_id }).first();
      const ps = J(round.questions, []);
      const ans = J(play.answers, []);
      const i = Number(b.i);
      if (!ps[i] || ans.some((a) => a.i === i)) return { ok: false };
      if (!G.checkSteps(ps[i], b.steps)) return { ok: false };
      ans.push({ i, ok: true, t: Math.max(0, elapsed) });
      const n = await db('game_plays').where({ id: play.id, correct: play.correct }).whereNull('finished_at')
        .update({ answers: JSON.stringify(ans), correct: play.correct + 1 });
      if (!n) return { ok: false, stale: true };
      play = await db('game_plays').where({ id: play.id }).first();
      const done = ans.length >= ps.length;
      if (done) await finalize(play);
      return { ok: true, done, state: done ? await view(play.id, me) : undefined };
    },

    // Yakunlash (vaqt tugadi / o'yinchi tugatdi)
    'POST /api/game/finish': async (me, q, b) => {
      const play = await db('game_plays').where({ id: Number(b.play), user_tg: me.tg }).first();
      if (!play) throw new ApiError(404, 'not_found', "O'yin topilmadi");
      if (play.started_at && !play.finished_at && nowMs() >= Number(play.started_at)) await finalize(play);
      return view(play.id, me);
    },

    // 🏅 Reytinglar
    'GET /api/game/top': async (me, q) => {
      await need('games', me);
      const kind = ['daily', 'target', 'duel'].includes(q.kind) ? q.kind : 'daily';
      const lv = level(q.level || 'easy');
      let rows = [];
      if (kind === 'duel') {
        const week = nowMs() - 7 * DAY_MS;
        const wins = await db('game_plays').whereIn('kind', ['duel', 'challenge']).where({ level: lv, result: 'win' })
          .where('created_at', '>=', week).select('user_tg').count({ c: '*' }).groupBy('user_tg').orderBy('c', 'desc').limit(20);
        rows = wins.map((r) => ({ tg: Number(r.user_tg), score: Number(r.c) }));
      } else {
        const day = G.tashkentDay();
        const plays = await db('game_plays').where({ kind, day, level: lv }).whereNotNull('finished_at')
          .orderBy([{ column: 'correct', order: 'desc' }, { column: 'time_ms', order: 'asc' }]).limit(500).select('user_tg', 'correct', 'time_ms');
        const seen = new Set();
        for (const p of plays) {
          if (seen.has(Number(p.user_tg))) continue; // har bir o'quvchining eng yaxshi natijasi
          seen.add(Number(p.user_tg));
          rows.push({ tg: Number(p.user_tg), score: p.correct, time_ms: p.time_ms });
          if (rows.length >= 20) break;
        }
      }
      const out = [];
      for (const r of rows) out.push({ name: await userName(r.tg), score: r.score, time_ms: r.time_ms, me: r.tg === me.tg });
      return { kind, level: lv, rows: out };
    },
  };

  return { routes, pay, refund, freeLeft, userName };
};
