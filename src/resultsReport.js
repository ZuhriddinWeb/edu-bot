/**
 * 📄 O'qituvchi testi natijalari: to'liq ro'yxat (cheklovsiz) va PDF hisobot.
 *
 * Telegram xabariga 4096 belgi sig'adi (~80 o'quvchi), shuning uchun xabarda faqat birinchi TOP ta o'quvchi,
 * hammasi esa PDF faylda beriladi. PDF tashqi kutubxonasiz yoziladi: matn haqiqiy matn (qidirsa bo'ladi),
 * shriftlar — assets/Report-*.ttf (Inter, SIL OFL; lotin va kirill).
 */
const fs = require('fs');
const path = require('path');
const zlib = require('zlib');
const { Markup } = require('telegraf');
const { db } = require('./db');
const { esc, fmtDate, getUser, isAdmin, safeEdit } = require('./utils');
const { BTN } = require('./keyboards');
const { log } = require('./logger');

const TOP = 30;
const PAGE = 8;

// ---------- Ma'lumot ----------
const pct = (r) => (r.total ? Math.round((r.correct / r.total) * 100) : 0);
// Sarlavha va ismdagi qator uzilishlari, emoji va bezak harflarni oddiy matnga keltiradi
const clean = (s) => String(s || '').normalize('NFKC').replace(/[\p{Extended_Pictographic}\p{Cf}\uFE0F\u20E3]/gu, '').replace(/\s+/g, ' ').trim();

async function allResults(testId) {
  const rows = await db('results')
    .join('users', 'users.tg_id', 'results.user_tg')
    .where({ 'results.owner_type': 'tt', 'results.owner_id': testId })
    .orderBy([{ column: 'results.correct', order: 'desc' }, { column: 'results.id', order: 'asc' }])
    .select('users.first_name', 'users.last_name', 'results.correct', 'results.total', 'results.created_at');
  return rows.map((r) => ({ name: `${r.first_name || ''} ${r.last_name || ''}`.trim() || 'Ismsiz', correct: r.correct, total: r.total, at: Number(r.created_at) }));
}
const average = (rows) => (rows.length ? Math.round(rows.reduce((s, r) => s + (r.total ? (r.correct / r.total) * 100 : 0), 0) / rows.length) : 0);

/** Xabar matni: umumiy hisob + birinchi TOP ta o'quvchi. HTML teg o'rtasidan kesilmaydi. */
function summary(title, rows, extra = '') {
  const head = `📊 <b>${esc(title)}</b>\n${extra}👥 Yechganlar: <b>${rows.length}</b>\n📈 O'rtacha: <b>${average(rows)}%</b>\n`;
  const cut = (s) => (s.length > 45 ? `${s.slice(0, 44)}…` : s);
  let text = `${head}\n${rows.slice(0, TOP).map((r, i) => `${i + 1}. ${esc(cut(r.name))} — <b>${r.correct}/${r.total}</b> (${pct(r)}%)`).join('\n')}`;
  if (rows.length > TOP) text += `\n\n…va yana <b>${rows.length - TOP}</b> ta o'quvchi. Hammasi PDF faylda 👇`;
  return text;
}
const pdfBtn = (id, n) => Markup.button.callback(`📄 To'liq ro'yxat PDF (${n} ta)`, `ttrp:${id}`);

// ---------- Shrift (TrueType) ----------
function loadFont(file) {
  const emb = global.__EMBEDDED_ASSETS && global.__EMBEDDED_ASSETS[file];
  const d = emb ? Buffer.from(emb, 'base64') : fs.readFileSync(path.join(__dirname, '..', 'assets', file));
  const t = {};
  for (let i = 0, n = d.readUInt16BE(4); i < n; i += 1) { const o = 12 + i * 16; t[d.toString('latin1', o, o + 4)] = d.readUInt32BE(o + 8); }
  const upm = d.readUInt16BE(t.head + 18);
  const k = 1000 / upm;
  const nh = d.readUInt16BE(t.hhea + 34);
  const glyphs = d.readUInt16BE(t.maxp + 4);
  const widths = Array.from({ length: glyphs }, (_, g) => Math.round(d.readUInt16BE(t.hmtx + Math.min(g, nh - 1) * 4) * k));
  const map = new Map();
  for (let i = 0, n = d.readUInt16BE(t.cmap + 2); i < n; i += 1) {
    const s = t.cmap + d.readUInt32BE(t.cmap + 4 + i * 8 + 4);
    if (d.readUInt16BE(s) !== 4) continue;
    const seg = d.readUInt16BE(s + 6) / 2;
    for (let j = 0; j < seg; j += 1) {
      const end = d.readUInt16BE(s + 14 + j * 2);
      const start = d.readUInt16BE(s + 16 + (seg + j) * 2);
      const delta = d.readUInt16BE(s + 16 + (seg * 2 + j) * 2);
      const ro = s + 16 + (seg * 3 + j) * 2;
      const off = d.readUInt16BE(ro);
      for (let c = start; c <= end && c < 0xffff; c += 1) {
        const g = off ? d.readUInt16BE(ro + off + (c - start) * 2) : c;
        if (g || !off) map.set(c, off ? (g + delta) & 0xffff : (c + delta) & 0xffff);
      }
    }
  }
  const box = [36, 38, 40, 42].map((o) => Math.round(d.readInt16BE(t.head + o) * k));
  return { d, widths, map, box, asc: Math.round(d.readInt16BE(t.hhea + 4) * k), desc: Math.round(d.readInt16BE(t.hhea + 6) * k), used: new Map() };
}

// ---------- PDF ----------
const W = 595; const H = 842; const M = 40;
const COL = { no: M + 26, name: M + 40, res: 392, pct: 446, date: W - M };
const ROW = 21;

function buildPdf({ title, teacher, rows, bot }) {
  const F = { r: loadFont('Report-Regular.ttf'), b: loadFont('Report-Bold.ttf') };
  // Shriftda yo'q belgi (emoji, ieroglif) tashlab yuboriladi
  const chars = (f, s) => Array.from(s).filter((c) => F[f].map.has(c.codePointAt(0)));
  const width = (f, size, s) => chars(f, s).reduce((n, c) => n + F[f].widths[F[f].map.get(c.codePointAt(0))], 0) * (size / 1000);
  const hex = (f, s) => chars(f, s).map((c) => { const g = F[f].map.get(c.codePointAt(0)); F[f].used.set(g, c.codePointAt(0)); return g.toString(16).padStart(4, '0'); }).join('');
  const fitText = (f, size, s, max) => {
    if (width(f, size, s) <= max) return s;
    let t = Array.from(s);
    while (t.length > 1 && width(f, size, `${t.join('')}…`) > max) t = t.slice(0, -1);
    return `${t.join('').trim()}…`;
  };
  const wrap = (f, size, s, max, lines) => {
    const out = ['']; const w = s.split(' ');
    for (let i = 0; i < w.length; i += 1) {
      const next = `${out[out.length - 1]} ${w[i]}`.trim();
      if (width(f, size, next) <= max || !out[out.length - 1]) out[out.length - 1] = next;
      else if (out.length < lines) out.push(w[i]);
      else { out[out.length - 1] = `${out[out.length - 1]} ${w.slice(i).join(' ')}`; break; }
    }
    return out.map((l) => fitText(f, size, l, max));
  };
  const n2 = (v) => Number(v.toFixed(2));
  const text = (f, size, x, y, s, color = '.11 .09 .25', align = 'l') => {
    const x0 = align === 'r' ? x - width(f, size, s) : align === 'c' ? x - width(f, size, s) / 2 : x;
    return `BT /F${f} ${size} Tf ${color} rg ${n2(x0)} ${n2(H - y)} Td <${hex(f, s)}> Tj ET\n`;
  };
  const rect = (x, y, w, h, c) => `${c} rg ${n2(x)} ${n2(H - y - h)} ${n2(w)} ${n2(h)} re f\n`;
  const GREY = '.4 .38 .5'; const VIOLET = '.36 .29 .86';
  // Server qaysi mintaqada bo'lmasin, Toshkent vaqti
  const when = (ms) => { if (!ms) return ''; const s = new Date(ms + 5 * 3600 * 1000).toISOString(); return `${s.slice(8, 10)}.${s.slice(5, 7)}.${s.slice(0, 4)} ${s.slice(11, 16)}`; };

  const pages = [];
  let p = ''; let y = 0;
  const tableHead = () => {
    p += rect(M, y, W - 2 * M, 24, VIOLET);
    const w = '1 1 1';
    p += text('b', 9.5, COL.no, y + 15.5, '№', w, 'r') + text('b', 9.5, COL.name, y + 15.5, "O'quvchi", w)
      + text('b', 9.5, COL.res, y + 15.5, 'Natija', w, 'r') + text('b', 9.5, COL.pct, y + 15.5, 'Foiz', w, 'r') + text('b', 9.5, COL.date - 8, y + 15.5, 'Yechgan vaqti', w, 'r');
    y += 24;
  };
  // 1-bet boshi
  y = 56;
  for (const l of wrap('b', 19, clean(title) || 'Test', W - 2 * M, 3)) { p += text('b', 19, M, y, l); y += 24; }
  if (clean(teacher)) { p += text('r', 11, M, y, `O'qituvchi: ${clean(teacher)}`, GREY); y += 16; }
  p += text('r', 11, M, y, `Hisobot tuzildi: ${when(Date.now())}`, GREY); y += 20;
  const cards = [['Yechganlar', `${rows.length} ta`], ["O'rtacha natija", `${average(rows)}%`], ['Eng yuqori', rows.length ? `${pct(rows[0])}%` : '0%'], ['Hammasini topgan', `${rows.filter((r) => r.total && r.correct === r.total).length} ta`]];
  const cw = (W - 2 * M - 30) / 4;
  cards.forEach(([l, v], i) => { const x = M + i * (cw + 10); p += rect(x, y, cw, 48, '.95 .94 .99') + text('b', 16, x + 11, y + 22, v) + text('r', 9.5, x + 11, y + 38, l, GREY); });
  y += 64;
  tableHead();
  rows.forEach((r, i) => {
    if (y + ROW > H - 50) { pages.push(p); p = ''; y = 40; tableHead(); }
    if (i % 2) p += rect(M, y, W - 2 * M, ROW, '.97 .965 .995');
    const v = pct(r); const by = y + 14.2;
    p += text('r', 10, COL.no, by, String(i + 1), GREY, 'r') + text('r', 10.5, COL.name, by, fitText('r', 10.5, clean(r.name) || 'Ismsiz', COL.res - COL.name - 46))
      + text('b', 10.5, COL.res, by, `${r.correct}/${r.total}`, undefined, 'r') + text('b', 10.5, COL.pct, by, `${v}%`, v >= 86 ? '.05 .5 .27' : v >= 60 ? '.66 .4 0' : '.75 .15 .2', 'r')
      + text('r', 9.5, COL.date - 8, by, when(r.at), GREY, 'r');
    y += ROW;
  });
  pages.push(p);
  const foot = (i) => text('r', 9, M, H - 24, bot ? `Matematika sayyorasi, @${bot}` : 'Matematika sayyorasi', GREY) + text('r', 9, W - M, H - 24, `${i + 1} / ${pages.length}`, GREY, 'r');
  const streams = pages.map((s, i) => s + foot(i));

  // Obyektlar: 1 katalog, 2 sahifalar, 3–7 oddiy shrift, 8–12 qalin shrift, keyin har bet uchun 2 tadan
  const objs = [];
  const add = (dict, body) => {
    if (body === undefined) return objs.push(Buffer.from(dict));
    const z = zlib.deflateSync(body);
    return objs.push(Buffer.concat([Buffer.from(`<< ${dict} /Filter /FlateDecode /Length ${z.length} >>\nstream\n`), z, Buffer.from('\nendstream')]));
  };
  add('<< /Type /Catalog /Pages 2 0 R /Lang (uz) >>');
  add(`<< /Type /Pages /Count ${pages.length} /Kids [${pages.map((_, i) => `${13 + i * 2} 0 R`).join(' ')}] >>`);
  for (const [f, name, o] of [['r', 'ReportInter-Regular', 3], ['b', 'ReportInter-Bold', 8]]) {
    const q = F[f]; const used = [...q.used.keys()].sort((a, b) => a - b);
    add(`<< /Type /Font /Subtype /Type0 /BaseFont /${name} /Encoding /Identity-H /DescendantFonts [${o + 1} 0 R] /ToUnicode ${o + 4} 0 R >>`);
    add(`<< /Type /Font /Subtype /CIDFontType2 /BaseFont /${name} /CIDSystemInfo << /Registry (Adobe) /Ordering (Identity) /Supplement 0 >> /FontDescriptor ${o + 2} 0 R /DW 600 /CIDToGIDMap /Identity /W [${used.map((g) => `${g} [${q.widths[g]}]`).join(' ')}] >>`);
    add(`<< /Type /FontDescriptor /FontName /${name} /Flags 4 /FontBBox [${q.box.join(' ')}] /ItalicAngle 0 /Ascent ${q.asc} /Descent ${q.desc} /CapHeight 727 /StemV ${f === 'b' ? 140 : 80} /FontFile2 ${o + 3} 0 R >>`);
    add(`/Length1 ${q.d.length}`, q.d);
    const h4 = (v) => v.toString(16).padStart(4, '0');
    const blocks = [];
    for (let i = 0; i < used.length; i += 100) { const part = used.slice(i, i + 100); blocks.push(`${part.length} beginbfchar\n${part.map((g) => `<${h4(g)}> <${h4(q.used.get(g))}>`).join('\n')}\nendbfchar`); }
    add('', Buffer.from(`/CIDInit /ProcSet findresource begin\n12 dict begin\nbegincmap\n/CIDSystemInfo << /Registry (Adobe) /Ordering (UCS) /Supplement 0 >> def\n/CMapName /Adobe-Identity-UCS def\n/CMapType 2 def\n1 begincodespacerange\n<0000> <ffff>\nendcodespacerange\n${blocks.join('\n')}\nendcmap\nCMapName currentdict /CMap defineresource pop\nend\nend`));
  }
  streams.forEach((s, i) => {
    add(`<< /Type /Page /Parent 2 0 R /MediaBox [0 0 ${W} ${H}] /Resources << /Font << /Fr 3 0 R /Fb 8 0 R >> >> /Contents ${14 + i * 2} 0 R >>`);
    add('', Buffer.from(s));
  });
  const out = [Buffer.from('%PDF-1.5\n%\xE2\xE3\xCF\xD3\n', 'latin1')];
  let pos = out[0].length; const at = [];
  objs.forEach((o, i) => { const b = Buffer.concat([Buffer.from(`${i + 1} 0 obj\n`), o, Buffer.from('\nendobj\n')]); at.push(pos); pos += b.length; out.push(b); });
  out.push(Buffer.from(`xref\n0 ${objs.length + 1}\n0000000000 65535 f \n${at.map((v) => `${String(v).padStart(10, '0')} 00000 n \n`).join('')}trailer\n<< /Size ${objs.length + 1} /Root 1 0 R >>\nstartxref\n${pos}\n%%EOF\n`));
  return Buffer.concat(out);
}

const teacherName = async (t) => { const u = await getUser(t.teacher_tg); return u ? `${u.first_name || ''} ${u.last_name || ''}`.trim() : ''; };
const fileName = (t) => `natijalar-${clean(t.title).toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 40).replace(/-$/, '') || 'test'}-${t.id}.pdf`;

const busy = new Set(); // tugma ketma-ket bosilganda bir xil fayl ikki marta ketmasin
/** PDF ni chatga yuboradi. Natija: o'quvchilar soni; 0 — hali hech kim yechmagan; -1 — hozir tayyorlanyapti. */
async function sendPdf(telegram, chatId, t, bot) {
  const key = `${chatId}:${t.id}`;
  if (busy.has(key)) return -1;
  busy.add(key);
  try {
    const rows = await allResults(t.id);
    if (!rows.length) return 0;
    const pdf = buildPdf({ title: t.title, teacher: await teacherName(t), rows, bot });
    await telegram.sendDocument(chatId, { source: pdf, filename: fileName(t) }, { caption: `📄 <b>${esc(clean(t.title).slice(0, 200))}</b>\n👥 ${rows.length} ta o'quvchining to'liq natijasi\n📈 O'rtacha: ${average(rows)}%`, parse_mode: 'HTML' });
    log(chatId, `📄 Test natijalarini PDF qilib oldi: ${esc(clean(t.title).slice(0, 80))} (${rows.length} ta)`);
    return rows.length;
  } finally { busy.delete(key); }
}

// O'qituvchi faqat o'z testini, admin esa hamma testni ko'radi
const findTest = (id, tg) => db('teacher_tests').where(isAdmin(tg) ? { id } : { id, teacher_tg: tg, is_deleted: 0 }).first();
const solvedCount = async (id) => Number((await db('results').where({ owner_type: 'tt', owner_id: id }).count({ c: '*' }))[0].c);

/** Admin uchun: hamma o'qituvchilarning testlari, yangisi birinchi */
async function adminList(page) {
  const total = Number((await db('teacher_tests').where({ is_deleted: 0 }).count({ c: '*' }))[0].c);
  const pages = Math.max(1, Math.ceil(total / PAGE));
  const p = Math.min(Math.max(0, page || 0), pages - 1);
  const list = await db('teacher_tests').where({ is_deleted: 0 }).orderBy('id', 'desc').limit(PAGE).offset(p * PAGE);
  const items = [];
  for (const t of list) items.push({ id: t.id, title: clean(t.title) || 'Test', teacher: await teacherName(t), solved: await solvedCount(t.id), date: fmtDate(t.created_at) });
  return { total, page: p, pages, items };
}

function register({ bot, adminMenu, adminAction }) {
  // 📄 PDF: o'qituvchi (o'z testi) va admin (istalgan test)
  bot.action(/^ttrp:(\d+)$/, async (ctx) => {
    const t = await findTest(Number(ctx.match[1]), ctx.from.id);
    if (!t) return ctx.answerCbQuery('Test topilmadi', { show_alert: true });
    await ctx.answerCbQuery('📄 PDF tayyorlanmoqda…');
    try {
      const n = await sendPdf(ctx.telegram, ctx.chat.id, t, ctx.botInfo.username);
      return n === 0 ? ctx.reply('Bu testni hali hech kim yechmagan.') : null;
    } catch (e) {
      console.error('Natijalar PDF:', e.message);
      return ctx.reply("⚠️ PDF yuborilmadi. Birozdan keyin qayta urinib ko'ring.");
    }
  });

  const listView = async (page) => {
    const d = await adminList(page);
    if (!d.total) return ["📄 O'qituvchilar hali test tuzmagan.", {}];
    const rows = d.items.map((t) => [Markup.button.callback(`${t.solved} ta · ${t.title}`.slice(0, 60), `atr:${t.id}:${d.page}`)]);
    const nav = [];
    if (d.page > 0) nav.push(Markup.button.callback('⬅️ Oldingi', `atl:${d.page - 1}`));
    if (d.page < d.pages - 1) nav.push(Markup.button.callback('Keyingi ➡️', `atl:${d.page + 1}`));
    if (nav.length) rows.push(nav);
    return [`📄 <b>O'qituvchi testlari natijasi</b>\nJami ${d.total} ta test, ${d.page + 1}/${d.pages}-sahifa. Tugmadagi son: testni yechgan o'quvchilar.\n\nTestni tanlang:`, { parse_mode: 'HTML', ...Markup.inlineKeyboard(rows) }];
  };
  adminMenu(BTN.A_RESULTS, async (ctx) => { ctx.session.state = null; return ctx.reply(...(await listView(0))); });
  adminAction(/^atl:(\d+)$/, async (ctx) => { await ctx.answerCbQuery(); return safeEdit(ctx, ...(await listView(Number(ctx.match[1])))); });
  adminAction(/^atr:(\d+):(\d+)$/, async (ctx) => {
    await ctx.answerCbQuery();
    const back = [Markup.button.callback("⬅️ Testlar ro'yxati", `atl:${ctx.match[2]}`)];
    const t = await findTest(Number(ctx.match[1]), ctx.from.id);
    if (!t) return safeEdit(ctx, 'Test topilmadi.', Markup.inlineKeyboard([back]));
    const rows = await allResults(t.id);
    const who = `👨‍🏫 ${esc(await teacherName(t))}\n`;
    if (!rows.length) return safeEdit(ctx, `📊 <b>${esc(clean(t.title))}</b>\n${who}\nHali hech kim yechmagan.`, { parse_mode: 'HTML', ...Markup.inlineKeyboard([back]) });
    return safeEdit(ctx, summary(clean(t.title), rows, who), { parse_mode: 'HTML', ...Markup.inlineKeyboard([[pdfBtn(t.id, rows.length)], back]) });
  });
}

module.exports = { register, allResults, average, summary, pdfBtn, buildPdf, sendPdf, findTest, adminList, clean };
