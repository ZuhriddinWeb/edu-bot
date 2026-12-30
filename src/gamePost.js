/**
 * 🎮 O'yinlar bo'limi: botdagi xabar va kanal uchun rasmli post.
 *
 * Post tugmalari havola ko'rinishida (kanalda web_app tugmasi ishlamaydi), forward qilinganda ham saqlanadi:
 *  • ?startapp=games — mini ilova to'g'ridan-to'g'ri o'yinlar sahifasida ochiladi (BotFather'da «Main Mini App» yoqilgan bo'lsin)
 *  • ?start=games    — botda o'yinlar xabari ochiladi (ro'yxatdan o'tmagan bo'lsa, o'tgandan keyin)
 */
const fs = require('fs');
const path = require('path');
const { Markup } = require('telegraf');
const config = require('./config');
const { esc, getNum, isAdmin, money } = require('./utils');
const { log } = require('./logger');

const IMG = 'oyin-post.jpg';
function image() {
  const emb = global.__EMBEDDED_ASSETS && global.__EMBEDDED_ASSETS[IMG];
  return { source: emb ? Buffer.from(emb, 'base64') : fs.readFileSync(path.join(__dirname, '..', 'assets', IMG)) };
}

async function openGames(ctx) {
  const { WEBAPP_URL } = config;
  if (!WEBAPP_URL) return require('./menu').showMainMenu(ctx, "🎮 O'yinlar mini ilovada ishlaydi, u hozircha sozlanmagan.");
  const free = await getNum('game_free_count');
  const price = await getNum('game_price');
  const url = `${WEBAPP_URL}${WEBAPP_URL.includes('?') ? '&' : '?'}screen=games`;
  const rows = [[Markup.button.webApp("🎮 O'yinlarni ochish", url)]];
  if (isAdmin(ctx.from.id)) rows.push([Markup.button.callback("📢 O'yin postini kanalga chiqarish", 'gpost')]);
  return ctx.reply(
    "🎮 <b>Matematik o'yinlar</b>\n\n" +
    "⚔️ <b>Tezkor hisob dueli</b> — raqib bilan bir xil misollar, kim tez va to'g'ri?\n" +
    "🏆 <b>Kunlik turnir</b> — hamma uchun bir xil misollar, bugungi TOP-20\n" +
    "🧩 <b>Sonlar jangi</b> — sonlarni birlashtirib nishon songa yeting\n" +
    "♟ <b>Shaxmat va shashka</b> — robot bilan bepul, boshqa o'quvchi yoki do'st bilan jonli\n" +
    "👑 <b>Kun masalasi</b> — 1 yurishda mot qiling, har kuni yangisi, bepul\n\n" +
    "Misollar darajasi: Oson (1–2-sinf), O'rta (3–4-sinf), Qiyin (Prezident maktablari).\n\n" +
    `🎁 Duel, turnir, Sonlar jangi va jonli shaxmat/shashkada dastlabki <b>${free} ta o'yin bepul</b>, keyin har biri ${money(price)} (balansdan).`,
    { parse_mode: 'HTML', ...Markup.inlineKeyboard(rows) },
  );
}

async function caption() {
  const free = await getNum('game_free_count');
  return (
    "🚀 <b>O'quvchilar, matematik bellashuvga tayyormisiz?</b>\n\n" +
    "Mini ilovamizda <b>5 ta o'yin</b> bor:\n\n" +
    "⚔️ <b>Tezkor hisob dueli</b>\nRaqibing bilan bir xil 10 ta misol. Kimning raketasi marraga birinchi yetadi?\n\n" +
    "🏆 <b>Kunlik turnir</b>\n60 soniyada nechta misol yecha olasan? Har kuni yangi TOP-20!\n\n" +
    "🧩 <b>Sonlar jangi</b>\nSonlarni birlashtir va nishonga yet.\n\n" +
    "♟ <b>Shaxmat va shashka</b>\nRobot bilan mashq qil, do'stingni chaqir yoki yangi raqib top.\n\n" +
    "👫 Do'stingni bellashuvga chaqir va uni yengib ko'r!\n" +
    "📚 1-sinfdan Prezident maktabiga tayyorlanayotganlargacha: 3 xil daraja.\n" +
    (free > 0 ? `\n🎁 Birinchi <b>${free} ta o'yin bepul!</b>\n` : '') +
    "\n👇 Tugmani bos va o'yinni boshla"
  );
}

const postKb = (bot) => Markup.inlineKeyboard([
  [Markup.button.url("🎮 O'yinni boshlash", `https://t.me/${bot}?startapp=games`)],
  [Markup.button.url('🤖 Bot orqali kirish', `https://t.me/${bot}?start=games`)],
]);

const sendPost = async (telegram, chatId, bot) => telegram.sendPhoto(chatId, image(), { caption: await caption(), parse_mode: 'HTML', ...postKb(bot) });

function register({ bot }) {
  const admin = (re, fn) => bot.action(re, (ctx) => (isAdmin(ctx.from.id) ? fn(ctx) : ctx.answerCbQuery("Ruxsat yo'q", { show_alert: true })));

  admin('gpost', async (ctx) => {
    await ctx.answerCbQuery();
    await sendPost(ctx.telegram, ctx.chat.id, ctx.botInfo.username);
    return ctx.reply(
      "👆 Post shunday ko'rinadi. Uni istalgan guruh yoki kanalga forward qilsangiz ham tugmalari ishlaydi.",
      Markup.inlineKeyboard([
        ...(config.CHANNEL_ID ? [[Markup.button.callback(`✅ Kanalga yuborish (${config.CHANNEL_ID})`, 'gpostgo')]] : []),
        [Markup.button.callback('⬅️ Yopish', 'close_msg')],
      ]),
    );
  });

  admin('gpostgo', async (ctx) => {
    if (!config.CHANNEL_ID) return ctx.answerCbQuery('CHANNEL_ID sozlanmagan', { show_alert: true });
    let msg;
    try {
      msg = await sendPost(ctx.telegram, config.CHANNEL_ID, ctx.botInfo.username);
    } catch (e) {
      const d = (e.response && e.response.description) || e.message;
      return ctx.answerCbQuery(`Yuborib bo'lmadi: ${d}. Bot kanalda «Post yuborish» huquqi bilan admin bo'lsin.`.slice(0, 200), { show_alert: true });
    }
    log(ctx.from.id, "📢 O'yin postini kanalga chiqardi");
    await ctx.answerCbQuery('✅ Kanalga yuborildi');
    const ch = String(config.CHANNEL_ID);
    const kb = ch.startsWith('@') ? Markup.inlineKeyboard([[Markup.button.url("👀 Postni ko'rish", `https://t.me/${ch.slice(1)}/${msg.message_id}`)]]) : {};
    // Tugma ikkinchi marta bosilib, post takrorlanmasin
    return ctx.editMessageText(`✅ O'yin posti ${esc(ch)} kanaliga chiqdi.`, { parse_mode: 'HTML', ...kb }).catch(() => {});
  });
}

module.exports = { register, openGames, sendPost, caption, postKb };
