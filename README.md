# Ta'lim Telegram boti + Mini ilova (Node.js)

Testlar, videodarslar, balans, kitoblar, o'quv markazlar, o'qituvchilar bo'limi, reyting va Mini ilova.
Lokalda **SQLite**, serverda **MySQL** (kod bir xil, faqat `.env` o'zgaradi).
Admin qismi botda, foydalanuvchilar bot yoki Mini ilovadan foydalanadi.

## Ishga tushirish (lokal)

```bash
npm install
cp .env.example .env      # Windows: copy .env.example .env
# .env: BOT_TOKEN, ADMIN_IDS, CHANNEL_ID, LOG_CHANNEL_ID ni to'ldiring
npm start
```

Node.js 18+ kerak. Jadvallar va yangi ustunlar ishga tushganda avtomatik yaratiladi (eski bazani o'chirish shart emas).

**Bot admin bo'lishi kerak bo'lgan kanallar:**
1. `CHANNEL_ID` — majburiy obuna kanali (obunani tekshirish uchun).
2. `LOG_CHANNEL_ID` — maxfiy log kanali (xabar yozish va tahrirlash uchun).

## Bo'limlar

| Bo'lim | Nima qiladi |
|--------|-------------|
| Asosiy menyu | Tepada ism-familiya, telefon, ID, balans |
| 📝 Test ishlash | «📄 Elektron variantlar (PDF)» — testlarning PDF faylini alohida sotib olish. Sinf bo'limlari (standart: 1, 2, 3, 4, 5-sinf, 6-7-sinf, maxsus maktablar) → variantlar → vaqtli test → natija + 🎥 video yechimlar |
| 🎬 Videodarslar (onlayn dars) | Sinf bo'limlari (standart: 1-2, 3-4, 5-7-sinf, maxsus maktablar) → mavzu → video → takrorlash testi |
| 💰 Balans | Balans, do'st taklif qilish (bonus), chek orqali to'ldirish, tarix |
| 📚 Kitoblar | Qidiruv, sotuvdagilar, kitob qo'shish (pullik, 1 oy) |
| 🏫 O'quv markaz / maktab | Viloyat → tuman → ro'yxat (nomi, tel, lokatsiya); qo'shish pullik, 1 oy |
| 👨‍🏫 O'qituvchilar uchun | Test tuzish (bittalab) → havola → o'quvchilar yechadi → natijalar o'qituvchiga |
| 🎓 Sertifikat | Test yoki videodars testini belgilangan foizdan (standart 80%) yuqori yechganga avtomatik: ism-familiya, mavzu, natija, sana, imzo. «🎓 Mening sertifikatlarim» — qayta olish, chop etish uchun asl sifatli fayl |
| 🏆 Reyting | Eng faol o'quvchilar: hafta / oy / umumiy |
| ☎️ Admin bilan bog'lanish | Xabar adminga, admin javob qaytaradi |
| 📱 Mini ilova | Yuqoridagilarning foydalanuvchi qismi chiroyli ilovada |

## 🎮 Matematik o'yinlar (mini ilovada)
- **⚔️ Tezkor hisob dueli** — raqib bilan bir xil 10 ta misol, 60 soniya. Shu paytda o'ynayotgan raqib bo'lmasa,
  12 soniyadan keyin boshqa o'quvchining yozib olingan o'yini bilan, u ham bo'lmasa robot bilan bellashadi.
  Tugagach «⚔️ Do'stimni chaqiraman» — do'st xuddi shu misollarni yechadi, natija chaqiruvchiga botda keladi.
- **🏆 Kunlik turnir** — hamma uchun bir xil 30 ta misol, 60 soniya, kuniga har bir darajada 1 urinish, kunlik TOP-20.
- **🧩 Sonlar jangi** — sonlarni + − × ÷ bilan birlashtirib nishon songa yetish, 2 daqiqa, kunlik reyting.
- **♟ Shaxmat va ruscha shashka** — robot bilan, 3 xil kuch, bepul. Robot o'quvchining telefonida o'ylaydi (`/board.js`),
  serverga yuk tushmaydi. Tugallanmagan o'yin telefonda saqlanadi. Natija reytingga kirmaydi.
- **♟ Ikki kishilik o'yin** (`src/boardOnline.js`) — «Raqib topish» yoki do'stga havola (`?startapp=gb_<kod>`). Har kimga 5 daqiqa,
  yurish va soatni server tekshiradi. To'lov: tasodifiy o'yinda har kim o'zi uchun, do'st chaqirilganda faqat chaqirgan; bepul o'yinlar soni umumiy.
  Boshlanmagan o'yin puli qaytadi. Daraja: g'alaba +15, durang +5, mag'lubiyat −5; bir xil raqib bilan kuniga 3 ta o'yin reytingga kiradi.
- **👑 Kun masalasi** — 1 yurishda mot, har kuni yangisi (365 ta, `src/puzzles.js`), ketma-ket kunlar yulduzi. Javobni server tekshiradi.
- Havolalar: `?startapp=games`, `?startapp=shaxmat`, `?startapp=shashka`, `?startapp=masala`.
- Darajalar: Oson (1–2-sinf), O'rta (3–4-sinf), Qiyin (Prezident maktablari).
- To'lov (duel, turnir, Sonlar jangi): `game_free_count` (standart 3) ta bepul, keyin har bir o'yin `game_price` (standart 500 so'm) umumiy balansdan.
- Javoblar va vaqt serverda tekshiriladi. Bo'limni admin «Bo'limlarni yoqish/o'chirish» dan o'chira oladi (`games`).
- Do'st chaqiruvini tugmali post qilib yuborish uchun BotFather'da inline rejim (`/setinline`) yoqilgan bo'lishi kerak.

## Admin panel

Admin panel **Mini ilovada** (pastki paneldagi «Admin» yoki bosh sahifadagi «Admin panel») va **botda** («🛠 Admin panel» yoki /admin) — ikkalasi bir xil ishlaydi.
Mini ilovada video va PDF fayllarni ham to'g'ridan-to'g'ri yuklash mumkin (50 MB gacha — Telegram cheklovi). To'lov so'rovlarida chek rasmi ko'rinadi.

### Botdagi admin panel

- **📊 Statistika** — foydalanuvchilar, faollik, kontent, to'lovlar.
- **👥 Foydalanuvchilar** — ID, telefon yoki ism bo'yicha qidirish; kartochkada: balansni o'zgartirish, xabar yozish, amallar tarixi, test natijalari, **🚫 bloklash / blokdan chiqarish**.
- **➕ Test varianti** — bo'lim → nom → narx → **vaqt (daqiqa)** → **PDF (elektron variant) va uning narxi** (ixtiyoriy) → savollarni bittalab kiritish.
  PDFni keyin «🗂 Kontent» dan yuklash, almashtirish, narxini o'zgartirish yoki olib tashlash mumkin.
- **➕ Video mavzu** — bo'lim → nom → tavsif → narx → takrorlash testi vaqti → video → takrorlash testi savollari.
- **📂 Sinflar** — testlar va onlayn darslar uchun sinf bo'limlarini boshqarish: yangi bo'lim qo'shish
  (alohida — «5-sinf», birgalikda — «6-7-sinf»), nomini o'zgartirish, tartibini o'zgartirish (⬆️⬇️), yashirish, o'chirish
  (bo'sh bo'lsa). Test yoki mavzu qo'shganda shu bo'limlardan biri tanlanadi.
- **🗂 Kontent** — «📂 Bo'limini o'zgartirish» bilan test/mavzuni boshqa sinf bo'limiga ko'chirish; har bir test/mavzu uchun: savol qo'shish, savollar ro'yxati (bittalab o'chirish), narx, vaqt, videoni almashtirish, yashirish/ko'rsatish, o'chirish.
- **💳 To'ldirish so'rovlari** — foydalanuvchi summani (kamida `min_topup`, standart 20 000) kiritib chek yuboradi.
  Adminga: «✅ Tasdiqlash», «✏️ Boshqa summa bilan», «❌ Rad etish» (6 ta tayyor sabab yoki o'zi yozadi). Sabab foydalanuvchiga yuboriladi.
  Bir nechta admin bo'lsa ham so'rov faqat bir marta ko'rib chiqiladi. «📊 Statistika» → «⏳ Kutilayotgan to'lovlar».
- **📣 Reklama** — matn / rasm / video + ixtiyoriy tugma (`Matn | https://havola`), muddati (kun). Muddat tugagach o'zi to'xtaydi.
  Har bir reklama: ko'rib chiqish, muddatni o'zgartirish, to'xtatish/yoqish, «📢 hozir hammaga yuborish», o'chirish, necha marta ko'rsatilgani.
  Foydalanuvchiga menyu ochganda ko'rsatiladi — bir odamga `ad_interval_hours` soatda bir martadan ko'p emas. Mini ilova bosh sahifasida banner.
- **📋 E'lonlar** — foydalanuvchilar joylagan kitob va markaz e'lonlari (faol / muddati tugagan): muddatni o'zgartirish, o'chirish.
  Admin o'zi joylagan e'lonlar bepul.
- **💵 Narxlar** — barcha narxlar va muddatlar tugma bilan o'zgaradi.
- **🎛 Bo'limlar** — har bir bo'limni yoqish/o'chirish (o'chirilgani foydalanuvchilarga ko'rinmaydi). «🤖 Bot» o'chirilsa — texnik ishlar rejimi (faqat adminlar ishlata oladi).
- **📢 Xabar yuborish** — barcha foydalanuvchilarga.

### Savolni kiritish (admin va o'qituvchi)

Boshida bot yo'riqnomani misollar bilan ko'rsatadi, har qadamda nima yozish kerakligini aytadi («❓ Yo'riqnoma» — qayta ko'rish):

1. **Savol matni** — yoki **rasm + izoh** (rasmli savol).
2. **Variantlar** — eng qulayi bitta xabarda, har birini yangi qatordan (bot o'zi A, B, C... qiladi). Bittalab ham bo'ladi.
3. **To'g'ri javob** — tugmani bosish yoki harfni yozish.
4. **🎥 Video yechim** — video yoki havola (ixtiyoriy).
5. Saqlangach keyingi savol so'raladi. Xato bo'lsa — «↩️ Oxirgi savolni o'chirish». Tugatish — «✅ Tayyor».

Video yechimlar o'quvchiga test **tugagandan keyin** «🎥 Video yechimlar» tugmasi orqali ko'rinadi.

### Standart narxlar (admin o'zgartiradi)

| Sozlama | Standart |
|---------|----------|
| Test varianti | 5 000 so'm (har variantga alohida narx qo'yiladi) |
| Video mavzu | 5 000 so'm |
| Kitob e'loni | 30 000 so'm / 30 kun (narx va muddat alohida) |
| O'quv markaz/maktab e'loni | 30 000 so'm / 30 kun (narx va muddat alohida) |
| Testning PDF varianti | 5 000 so'm (har biriga alohida narx) |
| Start bonusi (to'liq ro'yxatdan o'tgach, bir marta) | 10 000 so'm (0 — berilmaydi) |
| Reklama ko'rsatish oralig'i | 12 soat |
| Minimal to'ldirish summasi | 20 000 so'm |
| Sertifikat uchun minimal natija | 80% |
| Sertifikatdagi imzo | Behruz Halimov |
| Do'st taklif bonusi | 5 000 so'm (do'st kanalga a'zo bo'lib ro'yxatdan o'tgach) |
| O'qituvchi test tuzishi | 0 (bepul) |

## Chatni tozalash

Foydalanuvchi yangi menyu tugmasini bosganda oldingi menyu xabarlari, bosilgan tugma xabari va forma
davomida yozilgan javoblar avtomatik o'chiriladi — chatda faqat joriy bo'lim qoladi.
O'chmaydi: test savollari va natijalari, video darslar, video yechimlar, admin yuborgan bildirishnomalar.
Telegram 48 soatdan eski xabarlarni o'chirishga ruxsat bermaydi. Admin «🎛 Bo'limlar» → «🧹 Chatni tozalash» orqali o'chirib qo'yishi mumkin.

## Loglar (maxfiy kanal)

Har bir foydalanuvchining **bitta sessiyasi kanalda bitta xabar**: sarlavhada ism, telefon, ID; pastida
vaqt bilan ketma-ket harakatlar (qaysi tugmani bosdi, nima yozdi, nima sotib oldi, test natijasi,
mini ilovada nima qildi...). Yangi harakat bo'lganda xabar **tahrirlanib** to'ldiriladi.
30 daqiqa (`LOG_SESSION_MINUTES`) harakatsizlikdan keyin yangi xabar boshlanadi.

Telegram kanalga daqiqasiga ~20 ta xabar/tahrir cheklovi qo'yadi. Shuning uchun yozuvlar navbatga yig'iladi
va har 3 soniyada (`LOG_INTERVAL_MS`) bitta xabar yangilanadi — foydalanuvchilar ko'p bo'lsa loglar
biroz kechikib chiqadi, lekin yo'qolmaydi.

## Mini ilova

Mini ilova shu botning o'zida ishlaydi (`PORT` da HTTP server). Telegram mini ilovalari faqat **HTTPS** manzil bilan ochiladi:

**Serverda (domen bilan):**
1. Domen (masalan `bot.example.uz`) serverga yo'naltiriladi.
2. Nginx + bepul SSL (certbot):
   ```nginx
   server {
     server_name bot.example.uz;
     location / { proxy_pass http://127.0.0.1:3000; proxy_set_header Host $host; }
   }
   ```
   `sudo certbot --nginx -d bot.example.uz`
3. `.env`: `WEBAPP_URL=https://bot.example.uz`
4. Bot qayta ishga tushganda menyuda «📱 Mini ilova» tugmasi va chat pastida «📱 Ilova» tugmasi paydo bo'ladi.

**Lokalda sinash uchun:** `ngrok http 3000` → bergan https manzilni `WEBAPP_URL` ga yozing.

Mini ilovada botdagi barcha foydalanuvchi imkoniyatlari bor:
- profil, balans, taklif havolasi, amallar tarixi, **balansni chek rasmi bilan to'ldirish**;
- testlar (vaqt hisoblagich bilan), videodarslar, natija va video yechimlar, **PDF variantlar**, **sertifikatlar**;
- reyting; kitoblar va o'quv markazlar (qidirish, **qo'shish**, **«Mening e'lonlarim»** — uzaytirish/o'chirish);
- **o'qituvchilar**: test tuzish, savollarni forma orqali kiritish (rasmli savol, video yechim havolasi), natijalar, testni yopish/o'chirish;
- **o'qituvchi testini kod yoki havola bilan yechish** (bir marta, javoblar ko'rsatilmaydi, natija o'qituvchiga boradi);
- **admin bilan bog'lanish** (matn va rasm).
Admin paneli faqat botda.
Telegram videolari bot orqali chatga yuboriladi (himoyalangan holda).

Xavfsizlik: har bir so'rov Telegram `initData` imzosi bilan tekshiriladi; bloklangan, ro'yxatdan o'tmagan
yoki kanalga obuna bo'lmaganlar kira olmaydi; test vaqti server tomonda nazorat qilinadi.

## Railway'ga joylash

Batafsil: **RAILWAY.md** (MySQL ulash, domen, eski SQLite ma'lumotlarni ko'chirish).

## Serverga (MySQL) o'tkazish

1. `CREATE DATABASE edu_bot CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;`
2. `.env`: `MYSQL_URL=mysql://user:parol@host:3306/edu_bot` (yoki `MYSQLHOST`, `MYSQLUSER`...). Bot o'zi MySQL ga o'tadi.
   Eski SQLite ma'lumotlarni ko'chirish: `npm run migrate-sqlite -- data/bot.sqlite`.
3. Doimiy ishlashi uchun: `npm i -g pm2 && pm2 start src/index.js --name edu-bot && pm2 save`

## Tuzilma

```
src/
  index.js            ishga tushirish (bot + mini ilova serveri + loglar)
  bot.js              middleware'lar: foydalanuvchi, log, blok, obuna, bo'lim to'siqlari
  server.js           mini ilova API (initData tekshiruvi)
  logger.js           log kanali (sessiya = bitta tahrirlanadigan xabar)
  quiz.js             botda test ishlash (vaqt, rasmli savol, video yechim)
  questionWizard.js   savollarni bittalab kiritish
  listings.js         pullik e'lonlar: uzaytirish/o'chirish
  handlers/           har bir bo'lim alohida faylda
webapp/index.html     mini ilova interfeysi
```

## Eslatmalar

- Botdagi chala formalar va davom etayotgan testlar xotirada saqlanadi — bot qayta ishga tushsa ular boshidan boshlanadi. Ma'lumotlar (natijalar, balans, kontent) bazada saqlanadi.
- Bitta testni qayta yechish mumkin; reytingda faqat eng yaxshi natija hisoblanadi. O'qituvchi testlari esa bir marta yechiladi va javoblar ko'rsatilmaydi.

## 📄 Test natijalari (PDF)
O'qituvchi testini nechta o'quvchi yechgan bo'lsa, hammasi PDF da chiqadi (cheklovsiz). Telegram xabarida faqat birinchi 30 ta ko'rinadi.
- O'qituvchi: «📋 Mening testlarim» → test → «📊 Natijalar» → «📄 To'liq ro'yxat PDF».
- Admin: admin panel → «📄 Test natijalari» (botda) yoki «O'qituvchi testlari natijasi» (mini ilovada) — hamma o'qituvchilarning testlari.
Kod: `src/resultsReport.js`, shriftlar: `assets/Report-*.ttf`.
