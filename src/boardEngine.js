/**
 * ♟ Shaxmat va ruscha shashka: qoidalar va robot.
 *
 * makeEngine() o'zidan tashqaridagi hech narsaga bog'liq emas: server uni o'zi ishlatadi (kun masalasini
 * tekshirish) va xuddi shu kodni /board.js manzilida mini ilovaga beradi — robot o'quvchining telefonida
 * o'ylaydi, serverga yuk tushmaydi. Shuning uchun ichida require ishlatmang.
 *
 * Kataklar: 0 = a8, 7 = h8, 63 = h1. Oq (birinchi yuradigan) tomon = 1, qora = -1.
 */
/* eslint-disable no-bitwise */
function makeEngine() {
  const row = (s) => s >> 3;
  const col = (s) => s & 7;
  const DIRS = [[-1, 0], [1, 0], [0, -1], [0, 1], [-1, -1], [-1, 1], [1, -1], [1, 1]]; // 0–3 to'g'ri, 4–7 qiya
  const RAY = DIRS.map(([dr, dc]) => Array.from({ length: 64 }, (_, s) => {
    const out = [];
    for (let r = row(s) + dr, c = col(s) + dc; r >= 0 && r < 8 && c >= 0 && c < 8; r += dr, c += dc) out.push(r * 8 + c);
    return out;
  }));
  const leaps = (list) => Array.from({ length: 64 }, (_, s) => list
    .map(([dr, dc]) => [row(s) + dr, col(s) + dc]).filter(([r, c]) => r >= 0 && r < 8 && c >= 0 && c < 8).map(([r, c]) => r * 8 + c));
  const KN = leaps([[-2, -1], [-2, 1], [-1, -2], [-1, 2], [1, -2], [1, 2], [2, -1], [2, 1]]);
  const KG = leaps(DIRS);
  const center = (s) => 3.5 - Math.max(Math.abs(row(s) - 3.5), Math.abs(col(s) - 3.5)); // 0 chet … 3 markaz
  const TIMEOUT = {};

  // ===================================================================
  // SHAXMAT.  1 piyoda, 2 ot, 3 fil, 4 rux, 5 farzin, 6 shoh; qora — manfiy.
  // Holat: { b: taxta, t: navbat, c: rokirovka (1 K, 2 Q, 4 k, 8 q), e: «yo'l-yo'lakay» katagi yoki -1, h: 50 yurish hisobi }
  // Yurish: from | to<<6 | aylanish<<12 | belgi<<15 (1 — yo'l-yo'lakay olish, 2 — rokirovka, 3 — piyodaning 2 katak yurishi)
  // ===================================================================
  const LET = '.pnbrqk';
  function fromFen(fen) {
    const [pl, t, c = '-', e = '-', hm = '0'] = fen.trim().split(/\s+/);
    const b = new Array(64).fill(0);
    let i = 0;
    for (const ch of pl) {
      if (ch === '/') continue;
      if (/\d/.test(ch)) i += Number(ch);
      else { const p = LET.indexOf(ch.toLowerCase()); b[i] = ch === ch.toLowerCase() ? -p : p; i += 1; }
    }
    let cr = 0;
    if (c.includes('K')) cr |= 1;
    if (c.includes('Q')) cr |= 2;
    if (c.includes('k')) cr |= 4;
    if (c.includes('q')) cr |= 8;
    return { b, t: t === 'b' ? -1 : 1, c: cr, e: e === '-' ? -1 : (8 - Number(e[1])) * 8 + 'abcdefgh'.indexOf(e[0]), h: Number(hm) || 0 };
  }
  const sqName = (s) => 'abcdefgh'[col(s)] + (8 - row(s));
  function toFen(s) {
    let out = '';
    for (let r = 0; r < 8; r += 1) {
      let gap = 0;
      for (let c = 0; c < 8; c += 1) {
        const p = s.b[r * 8 + c];
        if (!p) { gap += 1; continue; }
        if (gap) { out += gap; gap = 0; }
        out += p > 0 ? LET[p].toUpperCase() : LET[-p];
      }
      if (gap) out += gap;
      if (r < 7) out += '/';
    }
    const c = `${s.c & 1 ? 'K' : ''}${s.c & 2 ? 'Q' : ''}${s.c & 4 ? 'k' : ''}${s.c & 8 ? 'q' : ''}` || '-';
    return `${out} ${s.t > 0 ? 'w' : 'b'} ${c} ${s.e < 0 ? '-' : sqName(s.e)} ${s.h} 1`;
  }
  // `sq` katakka `by` tomon hujum qilyaptimi
  function attacked(b, sq, by) {
    const pr = row(sq) + by; // piyoda shu qatordan uradi
    if (pr >= 0 && pr < 8) {
      if (col(sq) > 0 && b[pr * 8 + col(sq) - 1] === by) return true;
      if (col(sq) < 7 && b[pr * 8 + col(sq) + 1] === by) return true;
    }
    const kn = KN[sq];
    for (let i = 0; i < kn.length; i += 1) if (b[kn[i]] === 2 * by) return true;
    const kg = KG[sq];
    for (let i = 0; i < kg.length; i += 1) if (b[kg[i]] === 6 * by) return true;
    for (let d = 0; d < 8; d += 1) {
      const ray = RAY[d][sq];
      for (let i = 0; i < ray.length; i += 1) {
        const p = b[ray[i]];
        if (!p) continue;
        const a = p * by;
        if (a === 5 || a === (d < 4 ? 4 : 3)) return true;
        break;
      }
    }
    return false;
  }
  const kingSq = (b, t) => b.indexOf(6 * t);
  // Shohning xavfsizligi tekshirilmagan yurishlar
  function pseudo(s, onlyCaps) {
    const { b, t } = s;
    const out = [];
    for (let f = 0; f < 64; f += 1) {
      const p = b[f] * t;
      if (p <= 0) continue;
      if (p === 1) {
        const last = t > 0 ? 0 : 7;
        const add = (to, fl) => {
          if (row(to) === last) for (let q = 5; q >= 2; q -= 1) out.push(f | (to << 6) | (q << 12));
          else out.push(f | (to << 6) | (fl << 15));
        };
        const one = f - 8 * t;
        if (!b[one] && (!onlyCaps || row(one) === last)) {
          add(one, 0);
          if (row(f) === (t > 0 ? 6 : 1) && !b[one - 8 * t] && !onlyCaps) add(one - 8 * t, 3);
        }
        for (let dc = -1; dc <= 1; dc += 2) {
          if (col(f) + dc < 0 || col(f) + dc > 7) continue;
          const to = one + dc;
          if (b[to] * t < 0) add(to, 0);
          else if (to === s.e) add(to, 1);
        }
      } else if (p === 2 || p === 6) {
        const l = p === 2 ? KN[f] : KG[f];
        for (let i = 0; i < l.length; i += 1) {
          const x = b[l[i]] * t;
          if (x < 0 || (x === 0 && !onlyCaps)) out.push(f | (l[i] << 6));
        }
        if (p === 6 && !onlyCaps) {
          const home = t > 0 ? 60 : 4;
          const k = t > 0 ? s.c & 3 : s.c >> 2;
          if (k && f === home && !attacked(b, f, -t)) {
            if ((k & 1) && !b[f + 1] && !b[f + 2] && !attacked(b, f + 1, -t)) out.push(f | ((f + 2) << 6) | (2 << 15));
            if ((k & 2) && !b[f - 1] && !b[f - 2] && !b[f - 3] && !attacked(b, f - 1, -t)) out.push(f | ((f - 2) << 6) | (2 << 15));
          }
        }
      } else {
        for (let d = p === 3 ? 4 : 0; d < (p === 4 ? 4 : 8); d += 1) {
          const ray = RAY[d][f];
          for (let i = 0; i < ray.length; i += 1) {
            const x = b[ray[i]] * t;
            if (x > 0) break;
            if (x < 0 || !onlyCaps) out.push(f | (ray[i] << 6));
            if (x < 0) break;
          }
        }
      }
    }
    return out;
  }
  const MASK = new Array(64).fill(15);
  MASK[60] = 12; MASK[63] = 14; MASK[56] = 13; MASK[4] = 3; MASK[7] = 11; MASK[0] = 7;
  function make(s, m) {
    const { b, t } = s;
    const f = m & 63; const to = (m >> 6) & 63; const pr = (m >> 12) & 7; const fl = m >> 15;
    const u = { x: b[to], c: s.c, e: s.e, h: s.h };
    s.h = b[f] === t || u.x ? 0 : s.h + 1;
    b[to] = pr ? pr * t : b[f]; b[f] = 0;
    s.e = -1;
    if (fl === 1) b[to + 8 * t] = 0;
    else if (fl === 3) s.e = to + 8 * t;
    else if (fl === 2) { if (to > f) { b[f + 1] = b[f + 3]; b[f + 3] = 0; } else { b[f - 1] = b[f - 4]; b[f - 4] = 0; } }
    s.c &= MASK[f] & MASK[to];
    s.t = -t;
    return u;
  }
  function unmake(s, m, u) {
    s.t = -s.t;
    const { b, t } = s;
    const f = m & 63; const to = (m >> 6) & 63; const fl = m >> 15;
    b[f] = (m >> 12) & 7 ? t : b[to]; b[to] = u.x;
    if (fl === 1) b[to + 8 * t] = -t;
    else if (fl === 2) { if (to > f) { b[f + 3] = b[f + 1]; b[f + 1] = 0; } else { b[f - 4] = b[f - 1]; b[f - 1] = 0; } }
    s.c = u.c; s.e = u.e; s.h = u.h;
  }
  const clone = (s) => ({ ...s, b: Array.from(s.b) });
  function legal(s0) {
    const s = clone(s0);
    return pseudo(s, false).filter((m) => {
      const u = make(s, m);
      const ok = !attacked(s.b, kingSq(s.b, -s.t), s.t);
      unmake(s, m, u);
      return ok;
    });
  }
  // Takrorlanishni sanash uchun kalit (faqat haqiqatan mumkin bo'lgan «yo'l-yo'lakay» olish hisobga olinadi)
  function chessKey(s) {
    let e = -1;
    if (s.e >= 0) { const r = s.e + 8 * s.t; for (const dc of [-1, 1]) if (col(s.e) + dc >= 0 && col(s.e) + dc < 8 && s.b[r + dc] === s.t) e = s.e; }
    return `${s.b.join('')}${s.t}${s.c}/${e}`;
  }

  const VAL = [0, 100, 320, 330, 500, 900, 0];
  // Oq tomon uchun joylashuv bahosi: [dona][katak]; qora uchun qator aks ettiriladi
  const PST = [null,
    (s) => (6 - row(s)) * 4 + ((col(s) === 3 || col(s) === 4) && row(s) <= 4 ? 18 : 0) + (row(s) === 1 ? 45 : row(s) === 2 ? 18 : 0) - (row(s) === 6 && (col(s) === 3 || col(s) === 4) ? 14 : 0),
    (s) => center(s) * 14 - 26 - (row(s) === 7 ? 8 : 0),
    (s) => center(s) * 7 - 8 - (row(s) === 7 ? 8 : 0),
    (s) => (row(s) === 1 ? 16 : 0) + (row(s) === 7 && (col(s) === 3 || col(s) === 4) ? 8 : 0),
    (s) => center(s) * 3 - 4,
    (s) => (row(s) === 7 ? (col(s) === 6 || col(s) === 2 || col(s) === 1 ? 32 : col(s) === 0 || col(s) === 7 ? 18 : 0) : -22 * (7 - row(s))),
  ].map((f) => (f ? Array.from({ length: 64 }, (_, s) => f(s)) : null));
  const KEND = Array.from({ length: 64 }, (_, s) => center(s) * 14 - 16);
  function chessEval(s) {
    const { b } = s;
    let sc = 0; let heavyW = 0; let heavyB = 0; let kw = 0; let kb = 0; let bw = 0; let bb = 0;
    const pawnW = [0, 0, 0, 0, 0, 0, 0, 0]; const pawnB = [0, 0, 0, 0, 0, 0, 0, 0];
    for (let q = 0; q < 64; q += 1) {
      const p = b[q];
      if (!p) continue;
      if (p > 0) {
        if (p === 6) { kw = q; continue; }
        sc += VAL[p] + PST[p][q];
        if (p === 1) pawnW[col(q)] += 1; else heavyW += VAL[p];
        if (p === 3) bw += 1;
      } else {
        if (p === -6) { kb = q; continue; }
        sc -= VAL[-p] + PST[-p][q ^ 56];
        if (p === -1) pawnB[col(q)] += 1; else heavyB += VAL[-p];
        if (p === -3) bb += 1;
      }
    }
    if (bw > 1) sc += 30;
    if (bb > 1) sc -= 30;
    for (let c = 0; c < 8; c += 1) { if (pawnW[c] > 1) sc -= 14 * (pawnW[c] - 1); if (pawnB[c] > 1) sc += 14 * (pawnB[c] - 1); }
    sc += heavyB > 1400 ? PST[6][kw] : KEND[kw];
    sc -= heavyW > 1400 ? PST[6][kb ^ 56] : KEND[kb];
    // Yutuqli oxirgi o'yinda raqib shohini chetga siqamiz
    const dist = Math.max(Math.abs(row(kw) - row(kb)), Math.abs(col(kw) - col(kb)));
    if (heavyB < 400 && heavyW >= 500 && sc > 350) sc += (3 - center(kb)) * 22 + (7 - dist) * 9;
    else if (heavyW < 400 && heavyB >= 500 && sc < -350) sc -= (3 - center(kw)) * 22 + (7 - dist) * 9;
    return sc * s.t;
  }

  const MATE = 100000;
  function chessSearch(limitMs) {
    const until = Date.now() + limitMs;
    let nodes = 0;
    const killer = [];
    const hist = new Int32Array(4096);
    const order = (s, list, ply, first) => {
      const sc = list.map((m) => {
        if (m === first) return 1e9;
        const x = Math.abs(s.b[(m >> 6) & 63]);
        if (x || m >> 15 === 1 || (m >> 12) & 7) return 1e6 + (VAL[x] || 100) * 10 + VAL[(m >> 12) & 7] * 10 - VAL[Math.abs(s.b[m & 63])] / 10;
        return m === killer[ply] ? 9e5 : hist[m & 4095];
      });
      return list.map((m, i) => i).sort((p, q) => sc[q] - sc[p]).map((i) => list[i]);
    };
    const tick = () => { nodes += 1; if ((nodes & 511) === 0 && Date.now() > until) throw TIMEOUT; };
    function quiet(s, a, be, ply) {
      tick();
      const st = chessEval(s);
      if (st >= be) return st;
      let al = Math.max(a, st);
      if (ply > 24) return al;
      for (const m of order(s, pseudo(s, true), ply)) {
        const u = make(s, m);
        if (attacked(s.b, kingSq(s.b, -s.t), s.t)) { unmake(s, m, u); continue; }
        const v = -quiet(s, -be, -al, ply + 1);
        unmake(s, m, u);
        if (v >= be) return v;
        if (v > al) al = v;
      }
      return al;
    }
    function ab(s, depth, a, be, ply) {
      tick();
      if (s.h >= 100) return 0;
      const chk = attacked(s.b, kingSq(s.b, s.t), -s.t);
      const d = chk && ply < 12 ? depth + 1 : depth;
      if (d <= 0) return quiet(s, a, be, ply);
      let al = a; let best = -Infinity;
      for (const m of order(s, pseudo(s, false), ply)) {
        const u = make(s, m);
        if (attacked(s.b, kingSq(s.b, -s.t), s.t)) { unmake(s, m, u); continue; }
        const v = -ab(s, d - 1, -be, -al, ply + 1);
        unmake(s, m, u);
        if (v > best) best = v;
        if (v > al) al = v;
        if (al >= be) {
          if (!s.b[(m >> 6) & 63]) { killer[ply] = m; hist[m & 4095] += d * d; }
          break;
        }
      }
      if (best === -Infinity) return chk ? ply - MATE : 0;
      return best;
    }
    return { ab, order };
  }
  // Har bir yurishga baho: [{ m, v }], eng yaxshisi birinchi
  function chessScores(s0, depth, limitMs, seen) {
    const s = clone(s0);
    const S = chessSearch(limitMs);
    return legal(s).map((m) => {
      const u = make(s, m);
      const n = clone(s); // vaqt tugab qidiruv yarmida uzilsa ham asosiy holat buzilmaydi
      unmake(s, m, u);
      let v = -chessEval(n);
      try { v = seen && seen[chessKey(n)] ? 0 : -S.ab(n, depth - 1, -Infinity, Infinity, 1); } catch (e) { if (e !== TIMEOUT) throw e; }
      return { m, v };
    }).sort((p, q) => q.v - p.v);
  }
  function chessDeep(s0, limitMs, maxDepth, seen) {
    const S = chessSearch(limitMs);
    let list = legal(s0);
    let best = list[0];
    if (list.length < 2) return best;
    for (let d = 1; d <= maxDepth; d += 1) {
      const s = clone(s0);
      let al = -Infinity; let cur = null;
      try {
        for (const m of d === 1 ? S.order(s, list, 0) : list) {
          const u = make(s, m);
          // Ilgari bo'lgan holatga qaytish — durangga yo'l
          const v = seen && seen[chessKey(s)] ? 0 : -S.ab(s, d - 1, -Infinity, -al, 1);
          unmake(s, m, u);
          if (v > al) { al = v; cur = m; }
        }
      } catch (e) { if (e !== TIMEOUT) throw e; if (cur === null) break; best = cur; break; }
      best = cur;
      list = [best, ...list.filter((m) => m !== best)];
      if (Math.abs(al) > MATE - 100) break;
    }
    return best;
  }

  const chessView = (m) => ({ m, from: m & 63, to: (m >> 6) & 63, promo: (m >> 12) & 7, flag: m >> 15 });
  const chess = {
    start: () => fromFen('rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1'),
    fromFen, toFen, sqName, key: chessKey,
    moves: (s) => legal(s).map(chessView),
    play: (s, mv) => { const n = clone(s); make(n, mv.m); return n; },
    inCheck: (s) => attacked(s.b, kingSq(s.b, s.t), -s.t),
    kingSq: (s) => kingSq(s.b, s.t),
    // null — davom etadi; { win: 1 | -1 | 0, why }
    over: (s, seen) => {
      if (!legal(s).length) return chess.inCheck(s) ? { win: -s.t, why: 'mate' } : { win: 0, why: 'stalemate' };
      if (s.h >= 100) return { win: 0, why: 'fifty' };
      if (seen && seen[chessKey(s)] >= 3) return { win: 0, why: 'repeat' };
      const rest = s.b.filter((p) => p && Math.abs(p) !== 6);
      if (!rest.length || (rest.length === 1 && [2, 3].includes(Math.abs(rest[0])))) return { win: 0, why: 'material' };
      return null;
    },
    best: (s, level, seen, ms) => {
      const list = legal(s);
      if (!list.length) return null;
      if (level === 3) return chessView(chessDeep(s, ms || 900, 12, seen));
      if (level === 1 && Math.random() < 0.35) return chessView(list[Math.floor(Math.random() * list.length)]);
      const noise = level === 1 ? 170 : 36;
      const sc = chessScores(s, level === 1 ? 1 : 2, 1500, seen).map((x) => ({ m: x.m, v: x.v + Math.random() * noise }));
      return chessView(sc.sort((p, q) => q.v - p.v)[0].m);
    },
  };

  // ===================================================================
  // RUSCHA SHASHKA.  1 dona, 2 damka; qora — manfiy.
  // Olish majburiy, dona orqaga ham oladi, damka uzoqqa yuradi, olingan donalar yurish tugagach yig'iladi.
  // Holat: { b, t, h: faqat damka yurilgan, olishsiz yurishlar soni }
  // Yurish: { from, to, path: [bosib o'tilgan kataklar], caps: [olingan donalar] }
  // ===================================================================
  const lastRow = (t) => (t > 0 ? 0 : 7);
  function capsFrom(b, t, at, isKing, path, caps, out) {
    let found = false;
    for (let d = 4; d < 8; d += 1) {
      const ray = RAY[d][at];
      let i = 0;
      if (isKing) while (i < ray.length && !b[ray[i]]) i += 1;
      const mid = ray[i];
      if (mid === undefined || b[mid] * t >= 0 || caps.includes(mid)) continue;
      const land = [];
      for (let k = i + 1; k < ray.length && !b[ray[k]]; k += 1) { land.push(ray[k]); if (!isKing) break; }
      if (!land.length) continue;
      found = true;
      caps.push(mid);
      const enders = []; let goes = false;
      for (const sq of land) {
        const k2 = isKing || row(sq) === lastRow(t);
        path.push(sq);
        if (capsFrom(b, t, sq, k2, path, caps, out)) goes = true;
        else enders.push({ path: path.slice(), caps: caps.slice(), king: k2 });
        path.pop();
      }
      if (!goes) out.push(...enders); // davom etish mumkin bo'lgan katak bo'lsa, o'shani tanlash shart
      caps.pop();
    }
    return found;
  }
  function dMoves(s) {
    const { b, t } = s;
    const caps = [];
    for (let f = 0; f < 64; f += 1) {
      const p = b[f] * t;
      if (p <= 0) continue;
      const out = [];
      b[f] = 0;
      capsFrom(b, t, f, p === 2, [], [], out);
      b[f] = p * t;
      for (const o of out) caps.push({ from: f, to: o.path[o.path.length - 1], path: o.path, caps: o.caps, king: o.king && p === 1 });
    }
    if (caps.length) return caps;
    const out = [];
    for (let f = 0; f < 64; f += 1) {
      const p = b[f] * t;
      if (p <= 0) continue;
      for (let d = 4; d < 8; d += 1) {
        if (p === 1 && DIRS[d][0] !== -t) continue;
        const ray = RAY[d][f];
        for (let i = 0; i < ray.length && !b[ray[i]]; i += 1) {
          out.push({ from: f, to: ray[i], path: [ray[i]], caps: [], king: p === 1 && row(ray[i]) === lastRow(t) });
          if (p === 1) break;
        }
      }
    }
    return out;
  }
  function dPlay(s, m) {
    const b = s.b.slice();
    const p = b[m.from];
    b[m.from] = 0;
    for (let i = 0; i < m.caps.length; i += 1) b[m.caps[i]] = 0;
    b[m.to] = m.king ? 2 * s.t : p;
    return { b, t: -s.t, h: m.caps.length || Math.abs(p) === 1 ? 0 : s.h + 1 };
  }
  function dEval(s) {
    const { b, t } = s;
    let sc = 0; let w = 0; let k = 0;
    for (let q = 0; q < 64; q += 1) {
      const p = b[q];
      if (!p) continue;
      if (p > 0) w += 1; else k += 1;
      if (p === 1) sc += 100 + (7 - row(q)) * 3 + (row(q) === 7 ? 9 : 0) + center(q) * 3;
      else if (p === -1) sc -= 100 + row(q) * 3 + (row(q) === 0 ? 9 : 0) + center(q) * 3;
      else if (p === 2) sc += 300 + (row(q) + col(q) === 7 ? 14 : 0) + center(q) * 2;
      else sc -= 300 + (row(q) + col(q) === 7 ? 14 : 0) + center(q) * 2;
    }
    if (w > k) sc += Math.round((60 * (w - k)) / (w + k)); else if (k > w) sc -= Math.round((60 * (k - w)) / (w + k));
    return sc * t;
  }
  function dSearch(until) {
    let nodes = 0;
    return function ab(s, depth, a, be, ply) {
      nodes += 1;
      if ((nodes & 255) === 0 && Date.now() > until) throw TIMEOUT;
      if (s.h >= 30) return 0;
      const list = dMoves(s);
      if (!list.length) return ply - MATE;
      if (depth <= 0 && (!list[0].caps.length || ply > 40)) return dEval(s);
      if (list[0].caps.length > 0) list.sort((p, q) => q.caps.length - p.caps.length);
      let al = a; let best = -Infinity;
      for (const m of list) {
        const v = -ab(dPlay(s, m), depth - (list.length === 1 ? 0.5 : 1), -be, -al, ply + 1);
        if (v > best) best = v;
        if (v > al) al = v;
        if (al >= be) break;
      }
      return best;
    };
  }
  const dKey = (s) => `${s.b.join('')}${s.t}`;
  const draughts = {
    start: () => {
      const b = new Array(64).fill(0);
      for (let q = 0; q < 64; q += 1) if ((row(q) + col(q)) % 2) { if (row(q) < 3) b[q] = -1; else if (row(q) > 4) b[q] = 1; }
      return { b, t: 1, h: 0 };
    },
    key: dKey,
    moves: dMoves,
    play: dPlay,
    over: (s, seen) => {
      if (!dMoves(s).length) return { win: -s.t, why: s.b.some((p) => p * s.t > 0) ? 'blocked' : 'all' };
      if (s.h >= 30) return { win: 0, why: 'fifteen' };
      if (seen && seen[dKey(s)] >= 3) return { win: 0, why: 'repeat' };
      return null;
    },
    best: (s, level, seen, ms) => {
      let list = dMoves(s);
      if (list.length < 2) return list[0] || null;
      if (level === 1 && Math.random() < 0.35) return list[Math.floor(Math.random() * list.length)];
      if (level < 3) {
        const ab = dSearch(Date.now() + 1500);
        const val = (m) => { const n = dPlay(s, m); if (seen && seen[dKey(n)]) return 0; try { return -ab(n, level === 1 ? 0 : 3, -Infinity, Infinity, 1); } catch (e) { if (e !== TIMEOUT) throw e; return -dEval(n); } };
        return list.map((m) => ({ m, v: val(m) + Math.random() * (level === 1 ? 90 : 14) })).sort((p, q) => q.v - p.v)[0].m;
      }
      const ab = dSearch(Date.now() + (ms || 900));
      let best = list[0];
      for (let d = 1; d <= 24; d += 1) {
        let al = -Infinity; let cur = null;
        try {
          for (const m of list) {
            const n = dPlay(s, m);
            const v = seen && seen[dKey(n)] ? 0 : -ab(n, d - 1, -Infinity, -al, 1);
            if (v > al) { al = v; cur = m; }
          }
        } catch (e) { if (e !== TIMEOUT) throw e; if (cur) best = cur; break; }
        best = cur; list = [cur, ...list.filter((m) => m !== cur)]; // eslint-disable-line no-loop-func
        if (Math.abs(al) > MATE - 100) break;
      }
      return best;
    },
  };
  return { chess, draughts };
}

const engine = makeEngine();
// Mini ilovaga beriladigan matn (/board.js). Fon oqimida (Worker) ham shu kod ishlaydi.
const browserSource = `self.BoardEngine=(${makeEngine.toString()})();\n`;

module.exports = { ...engine, browserSource };
