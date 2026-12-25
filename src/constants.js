// Sinf bo'limlari endi bazada (categories jadvali) — admin «📂 Sinflar» orqali boshqaradi.
// Quyidagilar faqat birinchi ishga tushishdagi boshlang'ich ro'yxat.
// code — ichki kalit (o'zgarmaydi), name — foydalanuvchiga ko'rinadigan nom.
const TEST_CATEGORIES = [
  { code: 'c1', name: '1-sinf' },
  { code: 'c2', name: '2-sinf' },
  { code: 'c3', name: '3-sinf' },
  { code: 'c4', name: '4-sinf' },
  { code: 'c5', name: '5-sinf' },
  { code: 'c67', name: '6-7-sinf' },
  { code: 'sp', name: "Maxsus maktablarga tayyorgarlik" },
];

const VIDEO_GROUPS = [
  { code: 'g12', name: '1-2-sinf' },
  { code: 'g34', name: '3-4-sinf' },
  { code: 'g57', name: '5-7-sinf' },
  { code: 'sp', name: "Maxsus maktablarga tayyorgarlik" },
];

const CENTER_KINDS = {
  center: { name: "O'quv markaz", plural: "O'quv markazlar", icon: '🏫' },
  school: { name: 'Xususiy maktab', plural: 'Xususiy maktablar', icon: '🏛' },
};

// Admin yoqib/o'chira oladigan bo'limlar (settings jadvalida f_<kalit> = 1/0)
const FEATURES = {
  bot: "🤖 Bot (umuman, texnik ishlar rejimi)",
  tests: '📝 Test ishlash',
  videos: '💻 Online darslar',
  books: '📚 Kitoblar',
  centers: "🏫 O'quv markaz / maktablar",
  teacher: "👨‍🏫 O'qituvchilar uchun",
  rating: '🏆 Reyting',
  referral: "👥 Do'st taklif qilish (bonus)",
  topup: "💳 Balansni to'ldirish (chek)",
  support: "☎️ Admin bilan bog'lanish",
  webapp: '📱 Mini ilova',
  clean: "🧹 Chatni tozalash (eski menyu xabarlari o'chadi)",
  ads: "📣 Reklama ko'rsatish",
  certs: '🎓 Sertifikat berish',
  games: "🎮 Matematik o'yinlar",
};

// Narxlar va sozlamalar (admin paneldagi «💵 Narxlar» orqali o'zgaradi)
const DEFAULT_SETTINGS = {
  default_test_price: '5000',
  default_video_price: '5000',
  default_pdf_price: '5000',
  book_price: '30000',
  book_days: '30',
  center_price: '30000',
  center_days: '30',
  start_bonus: '10000',
  min_topup: '20000',
  referral_bonus: '5000',
  ad_interval_hours: '12',
  cert_min_percent: '80',
  cert_test_min_percent: '60',
  name_change_days: '30',
  tt_post_daily_limit: '2',
  game_free_count: '3',
  game_price: '500',
  cert_signer: 'Behruz Halimov',
  teacher_test_price: '0',
  payment_info: "💳 Karta: 8600 0000 0000 0000\n👤 Ism Familiya\n\nTo'lov qilgach, chek rasmini shu yerga yuboring.",
};
for (const k of Object.keys(FEATURES)) DEFAULT_SETTINGS[`f_${k}`] = '1';

const SETTING_HELP = {
  default_test_price: "Test varianti standart narxi (har bir variantga alohida ham qo'yiladi)",
  default_video_price: 'Online dars standart narxi',
  default_pdf_price: "Testning elektron varianti (PDF) standart narxi",
  book_price: "Kitob e'loni narxi",
  book_days: "Kitob e'loni muddati (kun)",
  center_price: "O'quv markaz/maktab e'loni narxi",
  center_days: "O'quv markaz/maktab e'loni muddati (kun)",
  min_topup: "Balansni to'ldirishning minimal summasi",
  start_bonus: "Start bonusi — to'liq ro'yxatdan o'tganga bir marta (0 — berilmaydi)",
  cert_min_percent: "Mavzu (online dars testi) sertifikati uchun minimal natija (foiz)",
  cert_test_min_percent: "Test varianti sertifikati uchun minimal natija (foiz)",
  game_free_count: "Har bir o'quvchiga nechta bepul o'yin beriladi",
  game_price: "Bepul o'yinlar tugagach, bitta o'yin narxi (balansdan yechiladi)",
  tt_post_daily_limit: "Bitta o'qituvchi asosiy kanalga kuniga nechta test post qila oladi (0 — cheklovsiz)",
  name_change_days: "Foydalanuvchi ism-familiyasini necha kunda bir marta o'zgartira oladi (0 — cheklovsiz)",
  cert_signer: "Sertifikatdagi imzo (ism familiya)",
  ad_interval_hours: "Reklama bitta foydalanuvchiga necha soatda bir ko'rsatiladi",
  referral_bonus: "Taklif qilingan do'st kanalga a'zo bo'lib ro'yxatdan o'tganda beriladigan bonus",
  teacher_test_price: "O'qituvchi test tuzishi narxi (0 — bepul)",
  payment_info: "Balansni to'ldirish uchun to'lov ma'lumoti (matn)",
};

// O'quv markaz / maktab tavsifi uchun yo'riqnoma (bot va mini ilovada bir xil)
const CENTER_DESC_HINT =
  "Qisqacha tavsif yozing: qaysi yo'nalishlarda o'quvchi tayyorlaysiz, qaysi sinflardan qabul qilasiz va h.k.\n\n" +
  "Masalan:\n📚 Yo'nalishlar: matematika, ingliz tili, IT, Prezident maktablariga tayyorlov\n" +
  "👦 Qabul: 1–11-sinf o'quvchilari\n🕒 Darslar: haftada 3 marta, 90 daqiqa\n💵 Narx: oyiga 300 000 so'mdan\n🎁 Birinchi dars bepul";
const CENTER_DESC_MAX = 1000;

module.exports = {
  CENTER_DESC_HINT,
  CENTER_DESC_MAX, TEST_CATEGORIES, VIDEO_GROUPS, CENTER_KINDS, FEATURES, DEFAULT_SETTINGS, SETTING_HELP };
