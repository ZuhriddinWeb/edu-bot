/**
 * 📢 Test yoki videodarsni kanalga post qilish.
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
    `${isT ? '📝 <b>Yangi test!</b>' : '🎬 <b>Yangi videodars!</b>'}\n\n` +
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

function register({ bot, adminAction }) {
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

module.exports = { register, postText, postKb, PREFIX };
