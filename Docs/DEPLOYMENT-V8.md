# استقرار Hokm Pro v8.2 — GitHub Pages + Render

## آدرس‌های این استقرار AAA
- Game: `https://hokm-game-1btb.onrender.com`
- Friends/Auth: `https://hokm-friends.onrender.com`
- Clubs: `https://hokm-clabs.onrender.com`

## Frontend روی GitHub Pages
- پوشه `hokm-repo` را در شاخه اصلی repository قرار دهید.
- از Settings → Pages، شاخه `main` و پوشه root را انتخاب کنید.
- `ServerClubs.py` روی GitHub Pages اجرا نمی‌شود و باید روی Render مستقر شود.
- در `index.html` قبل از `js/clubs.js` این تنظیم را قرار دهید:
  ```html
  <script>window.HOKM_CLUBS_API = 'https://hokm-clabs.onrender.com';</script>
  ```
- آدرس دقیق origin فرانت را در `CORS_ORIGINS` قرار دهید.

## Backend روی Render
- Runtime: Python 3.12
- Build: `pip install -r requirements.txt`
- سرویس مستقل باشگاه‌ها: `python ServerClubs.py`
- متغیرها: `DATA_DIR=/var/data`, `HOKM_SECRET=<random-secret>`, `CORS_ORIGINS=<comma-separated-origins>`, `HOKM_USERS_DB=/var/data/hokm_friends.db`, `HOKM_GAME_DB=/var/data/hokm.db`, `HOKM_CLUBS_SHARED_SECRET=<same-secret-on-game-and-clubs>`.
- سرویس Friends و بازی نیز باید از همین `HOKM_USERS_DB` استفاده کنند؛ سرویس بازی از `HOKM_GAME_DB` برای دیتابیس مستقل خودش استفاده می‌کند.
- دیسک پایدار را روی `/var/data` mount کنید.
- مسیر دیتابیس به‌صورت پیش‌فرض `/var/data/hokm_clubs.db` است.

## نکته حیاتی دیتابیس کاربران
سرویس باشگاه باید بتواند دیتابیس `hokm_friends.db` سرویس Friends را بخواند تا توکن‌ها را اعتبارسنجی کند. دیسک Render معمولاً به یک سرویس متصل است؛ اگر دیتابیس بین دو سرویس قابل اشتراک نیست، از کپی‌کردن فایل SQLite به‌عنوان راه‌حل همزمان استفاده نکنید. یک endpoint احراز هویت داخلی با کلید محرمانه یا سرویس هویت مشترک ایجاد کنید. نسخه ارتقایافته `ServerFriends.py` ستون `coins` را به‌صورت migration ایجاد می‌کند؛ پیش از استفاده، این نسخه را یک‌بار deploy و اجرا کنید تا migration روی دیتابیس کاربران انجام شود.

## سلامت سرویس
`GET /health` باید پاسخ `{"ok":true,"service":"hokm-clubs","version":"8.2.0"}` بدهد.

## اتصال نتیجه جنگ‌های باشگاهی
- در سرویس بازی و سرویس باشگاه مقدار یکسان و تصادفی `HOKM_CLUBS_SHARED_SECRET` تعریف کنید. این مقدار را در مخزن عمومی یا فرانت‌اند قرار ندهید.
- در سرویس بازی مقدار `HOKM_CLUBS_RESULT_URL` را روی آدرس `/internal/game-result` سرویس باشگاه قرار دهید.
- بازیکنان باید با حساب معتبر وارد بازی شوند؛ نتیجه بازی مهمان یا بازی‌ای که اعضای دو باشگاه متفاوت در دو تیم آن نیستند، به‌عنوان جنگ ثبت نمی‌شود.
- نتیجه هفتگی با اولین درخواست بخش جنگ‌ها ساخته می‌شود؛ برای همین به سرویس زمان‌بند جداگانه نیاز نیست.


## چک‌لیست پیش از انتشار
- مقدار واقعی `window.HOKM_CLUBS_API` را در فرانت تنظیم کنید؛ مقدار `localhost` فقط برای توسعه محلی است.
- `HOKM_CLUBS_SHARED_SECRET` فقط در دو سرویس بک‌اند تنظیم شود و در GitHub Pages یا مخزن عمومی قرار نگیرد.
- مسیر `HOKM_USERS_DB` باید به همان دیتابیس کاربران سرویس Friends اشاره کند؛ اگر دو سرویس روی دیسک‌های مستقل Render هستند، این اتصال با تنظیم متغیر به‌تنهایی برقرار نمی‌شود. ابتدا معماری دیتابیس/احراز هویت مشترک را حل کنید.
- سرویس باشگاه را با worker سازگار با Socket.IO اجرا کنید؛ اجرای Gunicorn ساده با WSGI ممکن است چت بلادرنگ را غیرفعال کند.
- قبل از انتشار عمومی، ثبت‌نام، ورود، ساخت باشگاه، کسر سکه، عضویت، چت، مدیریت نقش و حداقل یک براکت چندمرحله‌ای را با دو حساب واقعی در محیط staging آزمایش کنید.
- این بسته هنوز استقرار خودکار یا تست end-to-end روی Render را انجام نداده است.
