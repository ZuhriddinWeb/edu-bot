/**
 * ♟ Shaxmat va shashka — ikki o'quvchi o'rtasida (jonli o'yin).
 *
 * Raqib: tasodifiy (mode=rand) yoki havola bilan chaqirilgan do'st (mode=friend, startapp=gb_<kod>).
 * To'lov: tasodifiy o'yinda har kim o'zi uchun, do'st chaqirilganda faqat chaqirgan to'laydi. Bepul o'yinlar
 * soni boshqa pullik o'yinlar bilan umumiy (game_plays jadvali). Boshlanmay qolgan o'yin puli qaytariladi.
 *
 * Soat: har kimga 5 daqiqa, server hisoblaydi. Soat ikkala tomon birinchi yurishini qilgach yuradi. Birinchi yurish
 * juda kechiksa, o'yin bekor bo'ladi. Yurishlarni server tekshiradi, `n` (yurishlar soni) bir vaqtdagi ikki so'rovdan himoya qiladi.
 */
const crypto = require('crypto');
const { db } = require('./db');
const { Markup } = require('telegraf');
const ENG = require('./boardEngine');
const config = require('./config');
const { tashkentDay } = require('./games');
const { esc, getNum } = require('./utils');

const CLOCK = 5 * 60 * 1000;
const FIRST = { rand: 60 * 1000, friend: 10 * 60 * 1000 }; // birinchi yurishga beriladigan vaqt
const LAG = 500; // tarmoq kechikishi uchun
const ONLINE = 9000; // shuncha vaqt so'rov kelmasa — aloqada emas
const WAIT_DEAD = 15000; // raqib kutayotgan o'quvchi ilovani yopgan
const INVITE_TTL = 60 * 60 * 1000;
const REMATCH_TTL = 3 * 60 * 1000; // natija sahifasida javob kutiladi
const NAME = { chess: 'Shaxmat', draughts: 'Shashka' };
const TO = { chess: 'shaxmatga', draughts: 'shashkaga' };

// ---------- daraja ----------
const PTS = { win: 15, draw: 5, lose: -5 };
const STEP = 60; // bir daraja
const MAX_LEVEL = 10;
const PAIR_LIMIT = 3; // bir xil raqib bilan kuniga nechta o'yin reytingga kiradi
const MIN_PLIES = 6; // juda qisqa o'yin reytingga kirmaydi (motdan tashqari)
const TITLES = ['Shogird', "O'yinchi", 'Usta', 'Chempion'];
function levelOf(points) {
  const level = Math.min(MAX_LEVEL, Math.floor(points / STEP) + 1);
  const top = level === MAX_LEVEL;
  return { points, level, title: TITLES[Math.min(3, Math.floor((level - 1) / 3))], pct: top ? 100 : Math.round(((points % STEP) / STEP) * 100), wins: top ? 0 : Math.ceil((level * STEP - points) / PTS.win) };
}

module.exports = ({ ApiError, need, wlog, bot, pay, refund, freeLeft, userName }) => {
  const now = () => Date.now();
  const J = (s) => { try { return JSON.parse(s || '[]'); } catch (e) { return []; } };
  const gameOf = (v) => { if (!NAME[v]) throw new ApiError(400, 'bad_input', "O'yinni tanlang"); return v; };
  const byId = (id) => db('board_games').where({ id }).first();
  const colorOf = (g, tg) => (Number(g.white_tg) === Number(tg) ? 1 : Number(g.black_tg) === Number(tg) ? -1 : 0);
  const seenCol = (c) => (c > 0 ? 'w_seen' : 'b_seen');

  // ---------- holatni yurishlardan tiklash (xotirada ushlab turiladi) ----------
  const cache = new Map();
  function position(g) {
    const moves = J(g.moves);
    const G = ENG[g.game];
    let c = cache.get(g.id);
    if (!c || c.n > moves.length) c = { n: 0, s: G.start(), seen: {} };
    if (!c.n) c.seen[G.key(c.s)] = 1;
    for (; c.n < moves.length; c.n += 1) {
      const list = G.moves(c.s);
      const m = g.game === 'chess' ? list.find((x) => x.m === moves[c.n]) : list[moves[c.n]];
      c.s = G.play(c.s, m);
      const k = G.key(c.s);
      c.seen[k] = (c.seen[k] || 0) + 1;
    }
    cache.delete(g.id); cache.set(g.id, c);
    if (cache.size > 500) cache.delete(cache.keys().next().value);
    return { G, moves, s: c.s, seen: c.seen };
  }

  // ---------- reyting ----------
  async function ratingOf(tg, game) {
    const r = await db('board_ratings').where({ user_tg: tg, game }).first();
    return { ...levelOf(r ? r.points : 0), win: r ? r.win : 0, lose: r ? r.lose : 0, draw: r ? r.draw : 0 };
  }
  async function addPoints(tg, game, res) {
    let r = await db('board_ratings').where({ user_tg: tg, game }).first();
    if (!r) {
      try { await db('board_ratings').insert({ user_tg: tg, game, points: 0, win: 0, lose: 0, draw: 0 }); } catch (e) { /* parallel yozildi */ }
      r = await db('board_ratings').where({ user_tg: tg, game }).first();
    }
    const points = Math.max(0, r.points + PTS[res]);
    await db('board_ratings').where({ id: r.id }).update({ points, [res]: r[res] + 1, updated_at: now() });
    return points - r.points;
  }

  // ---------- yakunlash ----------
  async function settle(g, win, why, extra = {}) {
    const n = await db('board_games').where({ id: g.id, status: 'live' }).update({ status: 'done', result: win, why, finished_at: now(), offer: 0, ...extra });
    if (!n) return; // boshqa so'rov allaqachon yakunladi
    cache.delete(g.id);
    const plies = extra.n || g.n;
    if (why !== 'mate' && plies < MIN_PLIES) return;
    const pair = [Number(g.white_tg), Number(g.black_tg)];
    const today = Number((await db('board_games').where({ status: 'done', rated: 1, day: tashkentDay() }).whereIn('white_tg', pair).whereIn('black_tg', pair).count({ c: '*' }))[0].c);
    if (today >= PAIR_LIMIT) return;
    const w = await addPoints(pair[0], g.game, win === 0 ? 'draw' : win > 0 ? 'win' : 'lose');
    const b = await addPoints(pair[1], g.game, win === 0 ? 'draw' : win < 0 ? 'win' : 'lose');
    await db('board_games').where({ id: g.id }).update({ rated: 1, w_delta: w, b_delta: b, day: tashkentDay() });
  }
  const refundAll = async (g) => {
    for (const p of await db('game_plays').where({ kind: g.game, round_id: g.id })) await refund(p);
  };
  async function abort(g, from, why) {
    const n = await db('board_games').where({ id: g.id, status: from }).update({ status: 'cancel', why, finished_at: now() });
    if (n) { cache.delete(g.id); await refundAll(g); }
    return !!n;
  }
  const left = (g, c) => Number(c > 0 ? g.w_ms : g.b_ms) - (g.n >= 2 && g.status === 'live' && turnOf(g) === c ? now() - Number(g.turn_at) : 0);
  const turnOf = (g) => (g.n % 2 ? -1 : 1);

  // Muddati o'tganlarni yopadi; yangilangan o'yinni qaytaradi
  async function expire(g) {
    const t = now();
    if (g.status === 'waiting') {
      const host = Number(g.w_seen || g.created_at);
      if (g.mode === 'rand' && t - host > WAIT_DEAD) { await abort(g, 'waiting', 'left'); return byId(g.id); }
      if (g.mode === 'friend' && t - Number(g.created_at) > (g.guest_tg ? REMATCH_TTL : INVITE_TTL)) { await abort(g, 'waiting', 'expired'); return byId(g.id); }
    } else if (g.status === 'live') {
      if (g.n < 2) {
        if (t - Number(g.turn_at) > FIRST[g.mode]) { await abort(g, 'live', 'nostart'); return byId(g.id); }
      } else if (left(g, turnOf(g)) < -LAG) {
        // Vaqti tugagan yutqazadi; raqibda mot qilishga dona qolmagan bo'lsa — durang
        const c = turnOf(g);
        const { s } = position(g);
        const rest = s.b.filter((p) => p * c < 0 && Math.abs(p) !== 6).map(Math.abs);
        const bare = g.game === 'chess' && (!rest.length || (rest.length === 1 && (rest[0] === 2 || rest[0] === 3)));
        await settle(g, bare ? 0 : -c, bare ? 'timedraw' : 'time', { [c > 0 ? 'w_ms' : 'b_ms']: 0 });
        return byId(g.id);
      }
    }
    return g;
  }
  // Ikkala o'quvchi ham ilovani yopib qo'ygan o'yinlar ham yakunlansin, pul qaytsin
  let sweeping = false;
  const sweep = setInterval(async () => {
    if (sweeping) return;
    sweeping = true;
    try { for (const g of await db('board_games').whereIn('status', ['waiting', 'live']).orderBy('id').limit(1000)) await expire(g); } catch (e) { console.error("Shaxmat/shashka tekshiruvi:", e.message); } finally { sweeping = false; }
  }, 10000);
  if (sweep.unref) sweep.unref();

  // ---------- o'yinga kirish ----------
  async function join(g, me) {
    const hostWhite = crypto.randomInt(2) === 0;
    const t = now();
    const n = await db('board_games').where({ id: g.id, status: 'waiting' }).update({
      status: 'live', white_tg: hostWhite ? g.host_tg : me.tg, black_tg: hostWhite ? me.tg : g.host_tg, turn_at: t,
      w_seen: hostWhite ? g.w_seen : t, b_seen: hostWhite ? t : g.w_seen,
    });
    return !!n;
  }
  async function create(me, game, mode, extra = {}) {
    const t = now();
    const code = crypto.randomBytes(5).toString('hex');
    const [id] = await db('board_games').insert({
      game, mode, code, status: 'waiting', host_tg: me.tg, moves: '[]', n: 0, w_ms: CLOCK, b_ms: CLOCK, w_seen: t, offer: 0, w_off: -99, b_off: -99, rated: 0, w_delta: 0, b_delta: 0, created_at: t, ...extra,
    });
    return byId(id);
  }
  // To'lov yozuvi: bepul o'yinlar soni game_plays bo'yicha hisoblanadi. started_at bor — duel API si uni bekor qila olmaydi
  async function charge(me, game, mode) {
    const p = await pay(me, `O'yin: ${NAME[game].toLowerCase()}${mode === 'friend' ? " (do'st bilan)" : ''}`);
    const [id] = await db('game_plays').insert({ round_id: 0, user_tg: me.tg, kind: game, level: '-', day: tashkentDay(), answers: '[]', started_at: now(), finished_at: now(), created_at: now(), ...p });
    return id;
  }
  const bindPay = (payId, gameId) => db('game_plays').where({ id: payId }).update({ round_id: gameId });
  async function current(tg, game) {
    const rows = await db('board_games').where({ status: 'live', game }).where((q) => q.where('white_tg', tg).orWhere('black_tg', tg)).orderBy('id', 'desc').limit(3);
    for (const r of rows) { const g = await expire(r); if (g.status === 'live') return g; }
    return null;
  }
  async function waitingOf(tg, game) {
    const r = await db('board_games').where({ status: 'waiting', game, host_tg: tg }).orderBy('id', 'desc').first();
    const g = r && (await expire(r));
    return g && g.status === 'waiting' ? g : null;
  }
  const freshRand = (game, tg) => db('board_games').where({ status: 'waiting', mode: 'rand', game }).whereNot({ host_tg: tg }).where('w_seen', '>', now() - ONLINE).orderBy('id').limit(5);

  // ---------- ko'rinish ----------
  const link = (g) => `https://t.me/${bot().botInfo.username}?startapp=gb_${g.code}`;
  async function view(g, me) {
    const c = colorOf(g, me.tg);
    const base = { id: g.id, game: g.game, mode: g.mode, status: g.status, code: g.code, why: g.why || null, host: Number(g.host_tg) === Number(me.tg), rematch: !!g.guest_tg };
    if (g.status === 'waiting' || !c) return { ...base, waited: now() - Number(g.created_at), link: g.mode === 'friend' ? link(g) : null };
    const oppTg = Number(c > 0 ? g.black_tg : g.white_tg);
    const r = await ratingOf(oppTg, g.game);
    const out = {
      ...base, me: c, n: g.n, moves: J(g.moves), ms: { w: Math.max(0, left(g, 1)), b: Math.max(0, left(g, -1)) }, running: g.status === 'live' && g.n >= 2,
      firstLeft: g.status === 'live' && g.n < 2 ? Math.max(0, FIRST[g.mode] - (now() - Number(g.turn_at))) : null,
      opponent: { name: await userName(oppTg), level: r.level, title: r.title, online: now() - Number((c > 0 ? g.b_seen : g.w_seen) || 0) < ONLINE },
      offer: g.offer ? (g.offer === c ? 'me' : 'opp') : null, canOffer: g.n - (c > 0 ? g.w_off : g.b_off) >= 6 && g.n >= 2,
    };
    if (g.status === 'done') {
      out.result = g.result; out.rated = !!g.rated; out.delta = c > 0 ? g.w_delta : g.b_delta;
      out.rating = await ratingOf(me.tg, g.game);
      if (g.next_id) {
        const nx = await byId(g.next_id);
        if (nx && ['waiting', 'live'].includes(nx.status)) out.next = { id: nx.id, code: nx.code, mine: Number(nx.host_tg) === Number(me.tg), status: nx.status };
      }
    }
    return out;
  }
  async function load(id, me) {
    let g = await byId(Number(id));
    if (!g || !(colorOf(g, me.tg) || Number(g.host_tg) === Number(me.tg))) throw new ApiError(404, 'not_found', "O'yin topilmadi");
    g = await expire(g);
    return g;
  }
  async function touch(g, me) {
    if (!['waiting', 'live'].includes(g.status)) return;
    const col = g.status === 'waiting' ? 'w_seen' : seenCol(colorOf(g, me.tg));
    if (now() - Number(g[col] || 0) > 2500) await db('board_games').where({ id: g.id, status: g.status }).update({ [col]: now() });
  }
  // Ikki o'quvchi bir paytda qidirsa, ikkalasi ham «kutayotgan» bo'lib qoladi: keyingisi oldingisiga qo'shiladi
  async function pairWaiting(g, me) {
    for (const o of await freshRand(g.game, me.tg)) {
      if (o.id >= g.id) return null;
      if (!(await db('board_games').where({ id: g.id, status: 'waiting' }).update({ status: 'moved' }))) return byId(g.id);
      if (await join(o, me)) {
        await db('board_games').where({ id: g.id }).update({ next_id: o.id });
        await db('game_plays').where({ kind: g.game, round_id: g.id }).update({ round_id: o.id });
        return byId(o.id);
      }
      await db('board_games').where({ id: g.id, status: 'moved' }).update({ status: 'waiting' });
    }
    return null;
  }

  async function notifyHost(g, me) {
    if (now() - Number(g.w_seen || 0) < 5000) return; // ilova ochiq turibdi
    const url = config.WEBAPP_URL && `${config.WEBAPP_URL}${config.WEBAPP_URL.includes('?') ? '&' : '?'}screen=gb_${g.code}`;
    const kb = url ? Markup.inlineKeyboard([[Markup.button.webApp("♟ O'yinga kirish", url)]]) : Markup.inlineKeyboard([[Markup.button.url("♟ O'yinga kirish", link(g))]]);
    await bot().telegram.sendMessage(g.host_tg, `♟ <b>${esc(await userName(me.tg))} chaqiruvingizni qabul qildi!</b>\n\n${NAME[g.game]} boshlandi. 10 daqiqa ichida kiring, aks holda o'yin bekor bo'ladi.`, { parse_mode: 'HTML', ...kb });
  }

  const routes = {
    // Raqib tanlash sahifasi
    'GET /api/board/info': async (me, q) => {
      await need('games', me);
      const game = gameOf(q.game);
      const live = await current(me.tg, game);
      const wait = live ? null : await waitingOf(me.tg, game);
      const fl = await freeLeft(me);
      return {
        freeLeft: fl === Infinity ? null : fl, price: await getNum('game_price'), rating: await ratingOf(me.tg, game),
        live: live && (await view(live, me)), waiting: wait && wait.mode === 'friend' ? await view(wait, me) : null,
      };
    },

    // Raqib topish
    'POST /api/board/find': async (me, q, b) => {
      await need('games', me);
      const game = gameOf(b.game);
      const live = await current(me.tg, game);
      if (live) return view(live, me);
      const own = await waitingOf(me.tg, game);
      if (own && own.mode === 'rand') return view(own, me);
      const payId = await charge(me, game, 'rand');
      for (const g of await freshRand(game, me.tg)) {
        if (!(await join(g, me))) continue;
        await bindPay(payId, g.id);
        wlog(me.tg, `♟ ${NAME[game]}: raqib topildi`);
        return view(await byId(g.id), me);
      }
      const g = await create(me, game, 'rand');
      await bindPay(payId, g.id);
      wlog(me.tg, `♟ ${NAME[game]}: raqib qidirmoqda`);
      return view(g, me);
    },

    // Do'stni chaqirish; rematch — shu o'yindagi raqib bilan yana
    'POST /api/board/invite': async (me, q, b) => {
      await need('games', me);
      let prev = null; let game;
      if (b.rematch) {
        prev = await load(b.rematch, me);
        if (prev.status !== 'done') throw new ApiError(400, 'bad_input', "O'yin hali tugamadi");
        game = prev.game;
        const nx = prev.next_id && (await byId(prev.next_id));
        if (nx && nx.status === 'waiting' && Number(nx.host_tg) !== Number(me.tg)) return routes['POST /api/board/join'](me, q, { code: nx.code });
        if (nx && ['waiting', 'live'].includes(nx.status)) return view(nx, me);
      } else game = gameOf(b.game);
      const live = await current(me.tg, game);
      if (live) return view(live, me);
      const own = await waitingOf(me.tg, game);
      if (own && own.mode === 'friend' && !prev) return view(own, me);
      if (own) await abort(own, 'waiting', 'left');
      const payId = await charge(me, game, 'friend');
      const g = await create(me, game, 'friend', prev ? { guest_tg: colorOf(prev, me.tg) > 0 ? prev.black_tg : prev.white_tg } : {});
      await bindPay(payId, g.id);
      if (prev) await db('board_games').where({ id: prev.id }).update({ next_id: g.id });
      wlog(me.tg, `♟ ${NAME[game]}: ${prev ? 'qayta bellashuvga chaqirdi' : "do'stini chaqirmoqda"}`);
      return view(g, me);
    },

    // Havola ochilganda: kim, qaysi o'yinga chaqirdi
    'GET /api/board/invite': async (me, q) => {
      await need('games', me);
      let g = await db('board_games').where({ code: String(q.code || '').toLowerCase() }).first();
      if (!g || g.mode !== 'friend') throw new ApiError(404, 'not_found', 'Chaqiruv topilmadi');
      g = await expire(g);
      const mine = !!colorOf(g, me.tg) || Number(g.host_tg) === Number(me.tg);
      return { code: g.code, game: g.game, name: await userName(g.host_tg), status: g.status, state: mine ? await view(g, me) : null };
    },

    'POST /api/board/join': async (me, q, b) => {
      await need('games', me);
      let g = await db('board_games').where({ code: String(b.code || '').toLowerCase() }).first();
      if (!g || g.mode !== 'friend') throw new ApiError(404, 'not_found', 'Chaqiruv topilmadi');
      g = await expire(g);
      if (colorOf(g, me.tg)) return view(g, me);
      if (Number(g.host_tg) === Number(me.tg)) throw new ApiError(400, 'bad_input', "Bu o'zingizning chaqiruvingiz. Havolani do'stingizga yuboring!");
      if (g.guest_tg && Number(g.guest_tg) !== Number(me.tg)) throw new ApiError(400, 'taken', 'Bu chaqiruv boshqa o\'quvchiga yuborilgan');
      if (g.status !== 'waiting') throw new ApiError(400, 'taken', g.status === 'cancel' ? 'Chaqiruv bekor qilingan yoki muddati tugagan' : "Bu o'yinga boshqa o'quvchi kirib bo'lgan");
      const live = await current(me.tg, g.game);
      if (live) throw new ApiError(400, 'busy', "Avval boshlangan o'yiningizni tugating");
      const own = await waitingOf(me.tg, g.game);
      if (own) await abort(own, 'waiting', 'left');
      if (!(await join(g, me))) throw new ApiError(400, 'taken', "Bu o'yinga boshqa o'quvchi kirib bo'lgan");
      wlog(me.tg, `♟ ${NAME[g.game]}: do'st chaqiruvini qabul qildi`);
      notifyHost(g, me).catch(() => {});
      return view(await byId(g.id), me);
    },

    'POST /api/board/cancel': async (me, q, b) => {
      const g = await load(b.id, me);
      if (g.status !== 'waiting') return { ok: false, state: await view(g, me) };
      return { ok: await abort(g, 'waiting', 'left') };
    },

    'GET /api/board/state': async (me, q) => {
      let g = await load(q.id, me);
      if (g.status === 'moved' && g.next_id) g = await load(g.next_id, me);
      await touch(g, me);
      if (g.status === 'waiting' && g.mode === 'rand') g = (await pairWaiting(g, me)) || g;
      return view(g, me);
    },

    // Yurish: { id, n, m }
    'POST /api/board/move': async (me, q, b) => {
      const g = await load(b.id, me);
      const c = colorOf(g, me.tg);
      if (g.status !== 'live' || turnOf(g) !== c || Number(b.n) !== g.n) return { ok: false, state: await view(g, me) };
      const { G, moves, s, seen } = position(g);
      const list = G.moves(s);
      const mv = g.game === 'chess' ? list.find((x) => x.m === Number(b.m)) : list[Number(b.m)];
      if (!mv) throw new ApiError(400, 'bad_input', "Bunday yurib bo'lmaydi");
      const next = G.play(s, mv);
      const key = G.key(next);
      const over = G.over(next, { ...seen, [key]: (seen[key] || 0) + 1 });
      const t = now();
      const upd = {
        moves: JSON.stringify([...moves, g.game === 'chess' ? mv.m : Number(b.m)]), n: g.n + 1, turn_at: t, [seenCol(c)]: t,
        [c > 0 ? 'w_ms' : 'b_ms']: Math.max(0, left(g, c)),
      };
      if (g.offer === -c) upd.offer = 0; // raqib taklifiga javob bermay yurdi — taklif bekor
      const n = await db('board_games').where({ id: g.id, n: g.n, status: 'live' }).update(upd);
      if (n && over) await settle({ ...g, ...upd }, over.win, over.why, { n: upd.n });
      return { ok: !!n, state: await view(await byId(g.id), me) };
    },

    'POST /api/board/resign': async (me, q, b) => {
      const g = await load(b.id, me);
      const c = colorOf(g, me.tg);
      if (g.status === 'live' && c) { if (g.n < 2) await abort(g, 'live', 'left'); else await settle(g, -c, 'resign'); }
      return view(await byId(g.id), me);
    },

    // Durang: taklif qilish / qabul qilish / rad etish (no)
    'POST /api/board/draw': async (me, q, b) => {
      const g = await load(b.id, me);
      const c = colorOf(g, me.tg);
      if (g.status !== 'live' || !c) return view(g, me);
      if (g.offer === -c) {
        if (b.no) await db('board_games').where({ id: g.id, offer: -c }).update({ offer: 0 });
        else await settle(g, 0, 'agreed');
      } else if (!b.no && !g.offer) {
        if (g.n < 2 || g.n - (c > 0 ? g.w_off : g.b_off) < 6) throw new ApiError(400, 'bad_input', "Durangni yana bir necha yurishdan keyin taklif qiling");
        await db('board_games').where({ id: g.id, status: 'live', offer: 0 }).update({ offer: c, [c > 0 ? 'w_off' : 'b_off']: g.n });
      }
      return view(await byId(g.id), me);
    },

    // TOP-20
    'GET /api/board/top': async (me, q) => {
      await need('games', me);
      const game = gameOf(q.game);
      const rows = await db('board_ratings').where({ game }).where('points', '>', 0).orderBy([{ column: 'points', order: 'desc' }, { column: 'win', order: 'desc' }, { column: 'updated_at', order: 'asc' }]).limit(20);
      const out = [];
      for (const r of rows) out.push({ name: await userName(r.user_tg), score: r.points, level: levelOf(r.points).level, win: r.win, me: Number(r.user_tg) === Number(me.tg) });
      return { game, rows: out, my: await ratingOf(me.tg, game) };
    },
  };
  return { routes, stop: () => clearInterval(sweep) };
};
module.exports.levelOf = levelOf;
module.exports.TO = TO;
