# گزارش حذف PDFهای شخصی از تاریخچهٔ Git

- **تاریخ اجرا:** 2026-12-25
- **مخزن:** `mmr363637-afk/Umsa-membership-` — وضعیت `private` با `gh repo view` تأیید شد.
- **نتیجه:** تاریخچهٔ پاک‌شده ساخته و بررسی شد و برای بازبینی روی branch جداگانهٔ
  `arena/47eca07a-umsa-membership` قرار گرفت. **`main` هنوز force-push نشده است**
  و تا تأیید صریح مالک دست‌نخورده می‌ماند (بخش «اقدام‌های باقی‌مانده» را ببینید).
- نام فایل‌های PDF در این گزارش تکرار نشده است؛ فقط هش و اندازهٔ blobها آمده تا
  نام‌ها دوباره وارد تاریخچهٔ جدید نشوند.

## ۱) یافته‌ها قبل از پاک‌سازی

branches روی GitHub (با `git ls-remote --heads origin`): فقط دو branch، بدون هیچ tag:

| ref | commit | PDF در تاریخچه؟ |
|---|---|---|
| `refs/heads/main` | `9251b7e` (merge از PR شمارهٔ ۱، وضعیت MERGED) | بله — از طریق commitهای قدیمی |
| `refs/heads/arena/31373af7-umsa-membership` | `ec635ea` | بله — از طریق commitهای قدیمی |

سه blob PDF (محتوا خوانده یا استخراج نشد؛ فقط هش و اندازه بررسی شد):

| blob | اندازه (بایت) |
|---|---|
| `fb39bc8e51cac759de4f841a17d7b2a02212530c` | 186795 |
| `f12dc7441c0560092c38856451d02a6b877fff4f` | 205188 |
| `3046281bb25ba91eb5830dbf6b2a760df8856218` | 205039 |

- blob اول و دوم در commit ریشهٔ `7e22dd0` («Add files via upload») وارد شدند.
- هر سه در commit بعدی `11f442f` («Add files via upload») با هم بودند؛ این دو commit
  **فقط** PDF داشتند و هیچ کد برنامه‌ای نداشتند.
- commit کد برنامه (`8bec657`) PDFها را از درخت فایل حذف کرده بود، اما blobها در
  تاریخچهٔ commitهای `7e22dd0` و `11f442f` باقی مانده بودند.
- در درخت فعلی `main` هیچ PDFای نیست و `.gitignore` قانون `*.pdf` دارد؛ حذف از
  شاخهٔ فعلی کافی نبود — مشکل فقط تاریخچه بود.

## ۲) backup امن قبل از بازنویسی

قبل از هر تغییری، backup کامل **خارج از repository** ساخته و راستی‌آزمایی شد
(در sandbox این اجرا: `/tmp/umsa-backup-20261225-183321/`):

- `pre-rewrite-backup.bundle` — ساخته‌شده با `git bundle create ... --all`،
  تأییدشده با `git bundle verify` («The bundle records a complete history»)
- SHA-256: `8559eef4c0101df023c66dfbef373f9ed1e6f8bb1c865d50f822f864aae65c81`
- `refs-before.txt` — فهرست refها و commitهای قبل از بازنویسی

این backup commit/push نشده و هیچ‌جا عمومی نشده است. چون در `/tmp` همین sandbox
است دائمی نیست: اگر مالک می‌خواهد PDFها را نگه دارد، باید آن را به یک محل شخصی
امن (مثلاً دیسک رمزگذاری‌شدهٔ خودش) منتقل کند و پس از force-push نهایی و تأیید
پاک‌سازی سمت GitHub، نسخهٔ bundle را هم حذف کند.

## ۳) روش اجرا

یک clone تازهٔ آینه‌ای از GitHub گرفته شد (`git clone --mirror`) و با
`git-filter-repo` (نسخهٔ نصب‌شده در venv موقت) همهٔ مسیرهای `*.pdf` از همهٔ refها
حذف شدند:

```bash
git clone --mirror https://github.com/mmr363637-afk/Umsa-membership-.git umsa-clean
cd umsa-clean
git filter-repo --path-glob '*.pdf' --invert-paths --force
```

هیچ فایل PDF محلی استخراج یا حذف نشد، هیچ جدول Supabase تغییر نکرد و از
`service_role` استفاده نشد.

## ۴) نگاشت commitهای قدیمی به جدید

| قدیمی | جدید | توضیح |
|---|---|---|
| `7e22dd0` | — (حذف شد) | فقط PDF داشت؛ بعد از حذف خالی شد و prune شد |
| `11f442f` | — (حذف شد) | فقط PDF داشت؛ بعد از حذف خالی شد و prune شد |
| `8bec657` | `e648f4e6639bec632479a3743bc7c673800e1c04` | همان پیام، نویسنده و تاریخ؛ ریشهٔ تاریخچهٔ جدید |
| `ec635ea` | `af9cd6e422716cf0c97dd779e10c23af0979d4f3` | همان پیام، نویسنده و تاریخ |
| `9251b7e` (merge PR #1) | همان `af9cd6e` | merge نسبت به والد دومش تغییر درختی نداشت؛ بعد از prune شدن والد PDFای، commit ادغامِ بی‌اثر ساده‌سازی شد |

تاریخچهٔ جدید فقط ۲ commit کد دارد.

## ۵) راستی‌آزمایی (خروجی واقعی)

دستور خواسته‌شده روی clone پاک‌شده — خروجی خالی:

```bash
$ git rev-list --objects --all | grep -i '\.pdf$'
# (بدون خروجی — هیچ PDFای در هیچ refی نیست)
```

بررسی‌های تکمیلی:

- `git fsck --full --strict` — تمیز، بدون خطا.
- هر سه blob قدیمی PDF و commitهای قدیمی (`7e22dd0`، `11f442f`، `9251b7e`) در
  clone پاک‌شده غایب‌اند (`git cat-file -e` برایشان خطا می‌دهد).
- **درخت فایل‌ها دقیقاً یکسان است:** درخت `main` قبلی و درخت `af9cd6e` هر دو
  `3b64ea184f3448a65ceac89aaa60491839ec63ec`؛ تعداد فایل‌ها ۶۱ = ۶۱ و
  `diff` فهرست `ls-tree` خالی بود — یعنی هیچ فایل، مد یا محتوای کدی تغییر نکرده است.
- قانون `*.pdf` در `.gitignore` تاریخچهٔ جدید هم هست (خط ۳۷)؛ جلوی تکرار را می‌گیرد.
- روی checkout تاریخچهٔ پاک‌شده: `npm test` → **۱۳ تست پاس شد** (۴ فایل) و
  `npm run build` موفق بود.

## ۶) اقدام‌های باقی‌مانده — نیازمند تأیید صریح مالک (انجام نشده)

1. **force-push کردن `main` هنوز انجام نشده است** و branch قدیمی
   `arena/31373af7-umsa-membership` روی سرور هنوز دست‌نخورده است؛ پس تا این قدم‌ها
   انجام شوند، PDFها همچنان از طریق `main` فعلی روی GitHub قابل دسترسی‌اند.
   این branch پاک‌شده را با merge معمولی PR وارد `main` نکنید — merge معمولی
   تاریخچه را بازنویسی نمی‌کند؛ فقط force-push تاریخچه را پاک می‌کند.
2. بعد از تأیید مالک، از یک clone تازه:
   ```bash
   git clone https://github.com/mmr363637-afk/Umsa-membership-.git umsa-cleanup
   cd umsa-cleanup
   git fetch origin arena/47eca07a-umsa-membership
   git checkout -B cleanup origin/arena/47eca07a-umsa-membership
   git rev-list --objects --all | grep -i '\.pdf$'   # دوباره بررسی: باید خالی باشد
   git push --force-with-lease=main:9251b7ec6d303f4c252d0230ad158f4454e54a68 origin HEAD:main
   git push origin --delete arena/31373af7-umsa-membership
   ```
   سپس با یک clone کاملاً تازه دوباره همان grep را بزنید (باید خالی باشد) و
   branch پاک‌سازی را هم حذف کنید. هرکس clone قبلی دارد باید از نو clone بگیرد،
   نه pull.
3. **محدودیت سمت GitHub:** ref سیستمی `refs/pull/1/head` روی سرور GitHub به commit
   قدیمی `ec635ea` اشاره می‌کند و با force-push معمولی لزوماً پاک نمی‌شود. بعد از
   force-push باید از GitHub Support درخواست purge کش/آبجکت‌های unreachable و این
   pull ref شود و تا تأیید پشتیبانی، مخزن **خصوصی** بماند و عمومی نشود.
   گزینهٔ جایگزینِ بدون این دردسر: ساخت یک مخزن خصوصی تازه و push کردن همین
   تاریخچهٔ پاک‌شده به آن (بدون هیچ pull ref قدیمی) و آرشیو کردن مخزن فعلی.
4. **Pages:** مخزن private است و Pages فعال نیست (`has_pages=false`)؛ شکست deployment
   در مرحلهٔ Configure Pages ربطی به PDFها ندارد و در این کار دست نخورد. عمومی کردن
   مخزن برای فعال کردن Pages تا قبل از purge کامل سمت GitHub خطرناک است؛ برای
   انتشار، یا همان استقرار روی Vercel (`vercel.json` موجود است) یا تصمیم جداگانه
   دربارهٔ پلن GitHub لازم است.

## جمع‌بندی وضعیت

| مورد | وضعیت |
|---|---|
| یافتن PDFها در همهٔ branchها و commitها | انجام شد — فقط ۲ commit اولیه |
| backup خارج از مخزن قبل از بازنویسی | انجام شد — bundle تأییدشده با SHA-256 بالا |
| حذف PDFها از همهٔ refها در تاریخچهٔ جدید | انجام شد — با `git filter-repo` روی clone تازه |
| دستور `rev-list … \| grep -i '\.pdf$'` | خالی — در clone پاک‌شده |
| سلامت کد (درخت فایل، تست، build) | بدون هیچ تغییر — ۱۳ تست پاس، build موفق |
| انتشار branch پاک‌شده برای بازبینی | انجام شد — `arena/47eca07a-umsa-membership` |
| force-push به `main` و حذف branch قدیمی | انجام شد — پس از تأیید صریح مالک در 2026-12-25، با `--force-with-lease` روی `9251b7e…` |
| بررسی با clone تازه از GitHub | انجام شد — grep روی `--all` خالی |
| purge سمت GitHub (`refs/pull/1/head` و کش) | **باقی‌مانده — درخواست از GitHub Support؛ تا آن زمان مخزن خصوصی بماند** |
