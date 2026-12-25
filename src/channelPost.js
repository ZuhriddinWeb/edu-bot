/**
 * 📢 Test yoki online darsni kanalga post qilish.
 *
 * Admin test varianti (yoki mavzu) sahifasida «📢 Kanalga post qilish» ni bosadi →
 * bot avval ko'rinishini ko'rsatadi → «✅ Kanalga yuborish» → post kanalga (CHANNEL_ID) chiqadi.
 *
 * Post tugmalari:
 *  • «📱 Testni ilovada ishlash» — https://t.me/<bot>?startapp=tv_<id>
 *    Mini ilova to'g'ridan-to'g'ri shu test sahifasida ochiladi (BotFather'da «Main Mini App» yoqilgan bo'lishi kerak).
 *  • «🤖 Botda ishlash» — https://t.me/<bot>?start=tv_<id> (bot ichida shu test ochiladi).
 * Kanalda web_app tugmalarini qo'yib bo'lmaydi (Telegram cheklovi), shuning uchun havola tugmalari ishlatiladi.
 *
 * O'qituvchi testlari (tt_<kod>): o'qituvchi botning asosiy kanaliga yoki bot admin qilingan
 * istalgan kanalga post qiladi. O'qituvchining o'zi kanal admini bo'lishi shart emas —
 * faqat bot o'sha kanalda «Post yuborish» huquqi bilan admin bo'lsa yetarli.
 * Post o'qituvchiga ham yuboriladi — uni istalgan guruhga forward qilish mumkin (tugmalar saqlanadi).
 *
 * To'lov: test pullik bo'lsa, ilovada ham, botda ham avval «Sotib olish» chiqadi;
 * sotib olgan (yoki bepul test) bo'lsa — darhol «Testni boshlash».
 */
const { Markup } = require('telegraf');
const config = require('./config');
const { db } = require('./db');
const cats = require('./categories');
const { esc, money } = require('./utils');
const { log } = require('./logger');

const PREFIX = { variant: 'tv', topic: 'tp' };

async function load(type, id) {
  const table = type === 'variant' ? 'variants' : 'topics';
  const it = await db(table).where({ id, is_active: 1 }).first();
  if (!it) return null;
  const [{ c }] = await db('questions').where({ owner_type: type, owner_id: id }).count({ c: '*' });
  return { it, qcount: Number(c) };
}

function postText(type, it, qcount) {
  const isT = type === 'variant';
  const group = isT ? cats.name('test', it.category) : cats.name('video', it.grp);
  return (
    `${isT ? '📝 <b>Yangi test!</b>' : '💻 <b>Yangi online dars!</b>'}\n\n` +
    `<b>${esc(it.title)}</b>\n` +
    (group ? `📚 ${esc(group)}\n` : '') +
    (qcount ? `❓ ${qcount} ta savol${isT ? '' : ' (takrorlash testi)'}\n` : '') +
    `⏱ Vaqt: ${it.time_limit ? `${it.time_limit} daqiqa` : 'cheklanmagan'}\n` +
    `💵 Narxi: ${it.price ? money(it.price) : 'bepul'}\n` +
    (it.description ? `\n${esc(String(it.description).slice(0, 600))}\n` : '') +
    `\n👇 ${isT ? 'Testni ishlash' : "Darsni ko'rish"} uchun tugmani bosing.`
  );
}

function postKb(type, id, botUsername) {
  const p = `${PREFIX[type]}_${id}`;
  return Markup.inlineKeyboard([
    [Markup.button.url(type === 'variant' ? '📱 Testni ilovada ishlash' : "📱 Ilovada ko'rish", `https://t.me/${botUsername}?startapp=${p}`)],
    [Markup.button.url('🤖 Botda ishlash', `https://t.me/${botUsername}?start=${p}`)],
  ]);
}

// ---------- O'qituvchi testi ----------
function ttText(t, teacherName, qcount) {
  return (
    `📝 <b>${esc(t.title)}</b>\n\n` +
    (teacherName ? `👨‍🏫 O'qituvchi: ${esc(teacherName)}\n` : '') +
    `❓ ${qcount} ta savol\n` +
    `⏱ Vaqt: ${t.time_limit ? `${t.time_limit} daqiqa` : 'cheklanmagan'}\n\n` +
    "⚠️ Testni faqat <b>bir marta</b> yechish mumkin. Natijangiz o'qituvchiga yuboriladi.\n\n" +
    '👇 Testni ishlash uchun tugmani bosing.'
  );
}

function ttKb(code, botUsername) {
  return Markup.inlineKeyboard([
    [Markup.button.url('📱 Testni ilovada ishlash', `https://t.me/${botUsername}?startapp=tt_${code}`)],
    [Markup.button.url('🤖 Botda ishlash', `https://t.me/${botUsername}?start=tt_${code}`)],
  ]);
}

// «@kanal», «t.me/kanal» yoki «-100…» → chat id
function normChannel(t) {
  const s = String(t || '').trim().replace(/^https?:\/\//i, '').replace(/^(t\.me|telegram\.me)\//i, '');
  if (/^-100\d{5,}$/.test(s)) return s;
  const m = s.replace(/^@/, '').match(/^([A-Za-z][A-Za-z0-9_]{4,31})$/);
  return m ? `@${m[1]}` : null;
}

/**
 * O'qituvchi testini kanalga yuboradi. Natija: { ok, link } yoki { error }.
 * O'qituvchining kanal admini bo'lishi tekshirilmaydi: bot admin bo'lgan har qanday kanalga yuboriladi.
 */
async function postTeacherTest(telegram, botUsername, t, teacherTg, channel, { isAdminUser = false } = {}) {
  const ch = normChannel(channel);
  if (!ch) return { error: "Kanal manzili noto'g'ri. Masalan: @mening_kanalim" };
  // Asosiy kanal: o'qituvchi posti avval admin tasdig'iga boradi (+ kunlik cheklov)
  if (!isAdminUser && isMainChannel(ch)) return requestApproval(telegram, botUsername, t, teacherTg);
  const [{ c }] = await db('questions').where({ owner_type: 'tt', owner_id: t.id }).count({ c: '*' });
  if (!Number(c)) return { error: "Testda hali savol yo'q" };
  const u = await db('users').where({ tg_id: t.teacher_tg }).first();
  const name = u ? `${u.first_name || ''} ${u.last_name || ''}`.trim() : '';
  try {
    const msg = await telegram.sendMessage(ch, ttText(t, name, Number(c)), { parse_mode: 'HTML', ...ttKb(t.code, botUsername) });
    log(teacherTg, `📢 O'qituvchi testini kanalga post qildi: ${esc(t.title)} → ${esc(ch)}`);
    return { ok: true, channel: ch, link: ch.startsWith('@') ? `https://t.me/${ch.slice(1)}/${msg.message_id}` : null };
  } catch (e) {
    return { error: `Yuborib bo'lmadi: ${(e.response && e.response.description) || e.message}. Bot shu kanalda «Post yuborish» huquqi bilan admin bo'lishi kerak.` };
  }
}

// ---------- Asosiy kanal: admin tasdig'i va kunlik cheklov ----------
const isMainChannel = (ch) => !!config.CHANNEL_ID && String(config.CHANNEL_ID).toLowerCase() === String(ch).toLowerCase();
const TZ = 5 * 60 * 60 * 1000; // Toshkent vaqti (UTC+5)
const dayStart = () => { const n = Date.now(); return n - ((n + TZ) % (24 * 60 * 60 * 1000)); };

async function ttPostPayload(t) {
  const [{ c }] = await db('questions').where({ owner_type: 'tt', owner_id: t.id }).count({ c: '*' });
  const u = await db('users').where({ tg_id: t.teacher_tg }).first();
  return { qcount: Number(c), name: u ? `${u.first_name || ''} ${u.last_name || ''}`.trim() : '' };
}

async function requestApproval(telegram, botUsername, t, teacherTg) {
  const { getNum } = require('./utils');
  const limit = await getNum('tt_post_daily_limit');
  if (limit > 0) {
    const [{ c }] = await db('channel_posts').where({ teacher_tg: teacherTg }).whereIn('status', ['pending', 'approved'])
      .where('created_at', '>=', dayStart()).count({ c: '*' });
    if (Number(c) >= limit) return { error: `Asosiy kanalga kuniga ${limit} tadan ortiq post yuborib bo'lmaydi. Ertaga yana urinib ko'ring.` };
  }
  if (await db('channel_posts').where({ test_id: t.id, status: 'pending' }).first()) return { error: "Bu test allaqachon admin tasdig'ini kutmoqda." };
  const p = await ttPostPayload(t);
  if (!p.qcount) return { error: "Testda hali savol yo'q" };
  const [id] = await db('channel_posts').insert({ teacher_tg: teacherTg, test_id: t.id, channel: String(config.CHANNEL_ID), status: 'pending', created_at: Date.now() });
  const msgs = [];
  for (const adminId of config.ADMIN_IDS) {
    try {
      await telegram.sendMessage(adminId, `📢 <b>O'qituvchi asosiy kanalga post so'ramoqda</b>\n👨‍🏫 ${esc(p.name)} (<code>${teacherTg}</code>)\n\n👇 Post ko'rinishi:`, { parse_mode: 'HTML' });
      const m = await telegram.sendMessage(adminId, ttText(t, p.name, p.qcount), {
        parse_mode: 'HTML',
        ...Markup.inlineKeyboard([
          ...ttKb(t.code, botUsername).reply_markup.inline_keyboard,
          [Markup.button.callback('✅ Chiqarish', `cpa:${id}`), Markup.button.callback('❌ Rad etish', `cpr:${id}`)],
        ]),
      });
      msgs.push([adminId, m.message_id]);
    } catch (e) {
      // admin botni bloklagan bo'lishi mumkin
    }
  }
  await db('channel_posts').where({ id }).update({ admin_msgs: JSON.stringify(msgs) });
  log(teacherTg, `📢 Asosiy kanalga post so'radi: ${esc(t.title)} (so'rov #${id})`);
  return { ok: true, pending: true, channel: String(config.CHANNEL_ID) };
}

// Admin qarori: bir vaqtda faqat bitta admin hal qiladi (status pending → approved/rejected atomik)
async function decide(telegram, botUsername, id, adminTg, approve) {
  const n = await db('channel_posts').where({ id, status: 'pending' }).update({ status: approve ? 'approved' : 'rejected', admin_tg: adminTg, decided_at: Date.now() });
  const r = await db('channel_posts').where({ id }).first();
  if (!n) return { error: r ? (r.status === 'approved' ? 'Allaqachon chiqarilgan' : 'Allaqachon rad etilgan') : 'Topilmadi' };
  const t = await db('teacher_tests').where({ id: r.test_id, is_deleted: 0 }).first();
  let link = null;
  if (approve) {
    if (!t) {
      await db('channel_posts').where({ id }).update({ status: 'rejected' });
      return { error: "Test o'chirilgan" };
    }
    const p = await ttPostPayload(t);
    try {
      const msg = await telegram.sendMessage(r.channel, ttText(t, p.name, p.qcount), { parse_mode: 'HTML', ...ttKb(t.code, botUsername) });
      link = r.channel.startsWith('@') ? `https://t.me/${r.channel.slice(1)}/${msg.message_id}` : null;
    } catch (e) {
      await db('channel_posts').where({ id }).update({ status: 'pending', admin_tg: null, decided_at: null });
      return { error: `Kanalga yuborib bo'lmadi: ${(e.response && e.response.description) || e.message}` };
    }
  }
  const title = t ? t.title : 'test';
  const note = approve
    ? `✅ «${esc(title)}» testingiz admin tomonidan tasdiqlandi va asosiy kanalga chiqarildi.`
    : `❌ «${esc(title)}» testingizni asosiy kanalga chiqarish admin tomonidan rad etildi.`;
  await telegram.sendMessage(r.teacher_tg, note, {
    parse_mode: 'HTML',
    ...(link ? Markup.inlineKeyboard([[Markup.button.url("👀 Postni ko'rish", link)]]) : {}),
  }).catch(() => {});
  // Boshqa adminlardagi tugmalarni yangilaymiz
  const status = approve ? `✅ Chiqarildi${link ? `: ${link}` : ''}` : '❌ Rad etildi';
  for (const [chatId, msgId] of JSON.parse(r.admin_msgs || '[]')) {
    await telegram.editMessageReplyMarkup(chatId, msgId, undefined, { inline_keyboard: [[{ text: status.slice(0, 60), callback_data: 'noop' }]] }).catch(() => {});
  }
  log(adminTg, `${approve ? '✅ Tasdiqladi' : '❌ Rad etdi'}: o'qituvchi posti #${id} (${esc(title)})`);
  return { ok: true, link };
}

// ---------- 📤 Inline rejim: tugmali postni istalgan chatga yuborish ----------
// So'rov: «tt_<kod>» (o'qituvchi testi), «tv_<id>» (test varianti), «tp_<id>» (online dars).
async function answerInline(ctx) {
  const q = String((ctx.inlineQuery && ctx.inlineQuery.query) || '').trim();
  const bot = ctx.botInfo.username;
  const results = [];
  try {
    let m = /^tt_([a-f0-9]{6,20})$/i.exec(q);
    if (m) {
      const t = await db('teacher_tests').where({ code: m[1].toLowerCase(), is_deleted: 0 }).first();
      if (t) {
        const p = await ttPostPayload(t);
        results.push({
          type: 'article', id: `tt_${t.code}`, title: `📝 ${t.title}`,
          description: `${p.qcount} ta savol · ${t.time_limit ? `${t.time_limit} daqiqa` : 'vaqt cheklanmagan'} — testni yuborish`,
          input_message_content: { message_text: ttText(t, p.name, p.qcount), parse_mode: 'HTML' },
          reply_markup: ttKb(t.code, bot).reply_markup,
        });
      }
    }
    m = /^gc_([a-f0-9]{6,20})$/i.exec(q); // 🎮 o'yin: do'stni duelga chaqirish
    if (m) {
      const p = await db('game_plays').where({ code: m[1].toLowerCase() }).first();
      if (p && p.finished_at) {
        const u = await db('users').where({ tg_id: p.user_tg }).first();
        const name = u ? `${u.first_name || ''}`.trim() : '';
        const lv = { easy: 'Oson', mid: "O'rta", hard: 'Qiyin' }[p.level] || '';
        results.push({
          type: 'article', id: `gc_${p.code}`, title: '⚔️ Do\'stni matematik duelga chaqirish',
          description: `${p.correct} ta to'g'ri · ${lv} daraja`,
          input_message_content: {
            message_text: `⚔️ <b>Matematik duel!</b>\n\n${esc(name)} 10 ta misoldan <b>${p.correct}</b> tasini to'g'ri yechdi (${lv} daraja).\n\nSiz uni yenga olasizmi? 👇`,
            parse_mode: 'HTML',
          },
          reply_markup: { inline_keyboard: [[{ text: '⚔️ Qabul qilaman', url: `https://t.me/${bot}?startapp=gc_${p.code}` }]] },
        });
      }
    }
    m = /^(tv|tp)_(\d+)$/.exec(q);
    if (m) {
      const type = m[1] === 'tv' ? 'variant' : 'topic';
      const d = await load(type, Number(m[2]));
      if (d) {
        results.push({
          type: 'article', id: q, title: `${type === 'variant' ? '📝' : '🎬'} ${d.it.title}`,
          description: d.it.price ? `Narxi: ${money(d.it.price)}` : 'Bepul',
          input_message_content: { message_text: postText(type, d.it, d.qcount), parse_mode: 'HTML' },
          reply_markup: postKb(type, d.it.id, bot).reply_markup,
        });
      }
    }
  } catch (e) {
    // bazada xato — bo'sh javob
  }
  return ctx.answerInlineQuery(results, { cache_time: 10, is_personal: true }).catch(() => {});
}

function register({ bot, adminAction }) {
  adminAction(/^cp([ar]):(\d+)$/, async (ctx) => {
    const r = await decide(ctx.telegram, ctx.botInfo.username, Number(ctx.match[2]), ctx.from.id, ctx.match[1] === 'a');
    return ctx.answerCbQuery(r.error || (ctx.match[1] === 'a' ? '✅ Kanalga chiqarildi' : '❌ Rad etildi'), { show_alert: !!r.error });
  });
  bot.action('noop', (ctx) => ctx.answerCbQuery());

  // 1) Ko'rinishini ko'rsatish
  adminAction(/^ac_post:(variant|topic):(\d+)$/, async (ctx) => {
    const type = ctx.match[1];
    const id = Number(ctx.match[2]);
    if (!config.CHANNEL_ID) return ctx.answerCbQuery("Kanal sozlanmagan: .env / Railway'da CHANNEL_ID ni kiriting", { show_alert: true });
    const d = await load(type, id);
    if (!d) return ctx.answerCbQuery('Topilmadi yoki yashirilgan', { show_alert: true });
    if (type === 'variant' && !d.qcount) return ctx.answerCbQuery("Bu testda hali savol yo'q", { show_alert: true });
    await ctx.answerCbQuery();
    const username = ctx.botInfo.username;
    await ctx.reply(`👇 <b>Kanaldagi post ko'rinishi</b> (${esc(config.CHANNEL_ID)}):`, { parse_mode: 'HTML' });
    await ctx.reply(postText(type, d.it, d.qcount), { parse_mode: 'HTML', ...postKb(type, id, username) });
    return ctx.reply(
      "Hammasi to'g'rimi?\n\nℹ️ «📱 Ilovada ishlash» tugmasi ishlashi uchun BotFather'da bir marta «Main Mini App» yoqilgan bo'lishi kerak (yo'riqnoma RAILWAY.md da).",
      Markup.inlineKeyboard([
        [Markup.button.callback('✅ Kanalga yuborish', `ac_postgo:${type}:${id}`)],
        [Markup.button.callback('❌ Bekor qilish', 'close_msg')],
      ]),
    );
  });

  // 2) Kanalga yuborish
  adminAction(/^ac_postgo:(variant|topic):(\d+)$/, async (ctx) => {
    const type = ctx.match[1];
    const id = Number(ctx.match[2]);
    const d = await load(type, id);
    if (!d) return ctx.answerCbQuery('Topilmadi yoki yashirilgan', { show_alert: true });
    try {
      const msg = await ctx.telegram.sendMessage(config.CHANNEL_ID, postText(type, d.it, d.qcount), {
        parse_mode: 'HTML',
        ...postKb(type, id, ctx.botInfo.username),
      });
      log(ctx.from.id, `📢 Kanalga post qildi: ${esc(d.it.title)} (${type}#${id})`);
      await ctx.answerCbQuery('✅ Kanalga yuborildi');
      const ch = String(config.CHANNEL_ID);
      const link = ch.startsWith('@') ? `https://t.me/${ch.slice(1)}/${msg.message_id}` : null;
      return ctx.editMessageText(
        `✅ Post kanalga yuborildi.${link ? `\n🔗 ${link}` : ''}`,
        link ? Markup.inlineKeyboard([[Markup.button.url("👀 Postni ko'rish", link)]]) : undefined,
      ).catch(() => {});
    } catch (e) {
      const desc = (e.response && e.response.description) || e.message;
      return ctx.answerCbQuery(`Yuborib bo'lmadi: ${desc}. Bot kanalda admin bo'lib, «Post yuborish» huquqi bo'lishi kerak.`.slice(0, 200), { show_alert: true });
    }
  });
}

module.exports = { register, postText, postKb, PREFIX, ttText, ttKb, normChannel, postTeacherTest, isMainChannel, answerInline };
