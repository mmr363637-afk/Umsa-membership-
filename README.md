# سامانه مدیریت انجمن علمی دانشجویان پزشکی ارومیه (UMSA)

سامانه تحت وب فارسی و راست‌چین برای مدیریت اعضا، کمیته‌ها، فعالیت‌ها، گواهی‌ها و کارت‌های عضویت. این پروژه با React، TypeScript، Vite، Tailwind CSS و Supabase ساخته شده است.

## ماژول‌ها

- **اعضا:** ایجاد، ویرایش و حذف توسط مدیر؛ عضو ثبت‌نام‌شده اطلاعات شخصی و عکس پروفایل خود را ویرایش می‌کند، اما کد عضویت، کمیته، سمت و وضعیت فعال فقط در اختیار مدیر است؛ شماره دانشجویی و عضویت، ورودی، تماس، جست‌وجو و فیلتر؛ واردات Excel/CSV با قالب آماده.
- **کمیته‌ها و بخش‌ها:** SCOME، SCOPH، SCORA، SCORP، SCOR، روابط عمومی، SPARK، Capacity Building و نشریه AVECINA؛ ایجاد و ویرایش بخش‌های بیشتر. `PUB` فقط alias legacy برای AVECINA است. نگاشت‌های SCOPH، SCORA، SCORP و AVECINA (formerly PUB) از Drive تأیید شده‌اند؛ نگاشت سایر بخش‌ها تا تأیید owner به‌عنوان candidate نگهداری می‌شود.
- **فعالیت‌ها:** پرونده اختصاصی هر برنامه با تاریخ، محل، کمیته، مسئول، مدرسین، عوامل اجرایی و شرکت‌کنندگان؛ آرشیو عکس‌های خصوصی فعالیت‌های برگزارشده برای کاربران واردشده؛ آپلود/حذف با مدیران فعالیت و نقش PR (بدون آرشیو عمومی).
- **ارزیابی عملکرد:** برای هر فعالیت، معیارهای قابل ویرایش/افزودن/حذف با سقف امتیاز و نوع (عادی، ایده، حضور و مازاد)؛ ثبت امتیاز و توضیح جداگانه برای هر عضو؛ مشاهدهٔ امتیاز شخصی و Top 10 با نام و امتیاز برای اعضا. فقط مدیر کل، دبیر و مسئول کمیتهٔ مربوط می‌توانند امتیاز ثبت یا ویرایش کنند.
- **گواهی:** سه نوع شرکت‌کننده، عوامل اجرایی و مدرس؛ چندین قالب؛ پس‌زمینه PNG/JPG؛ متغیرهای پویا؛ فونت، اندازه، رنگ و موقعیت متن؛ PDF تکی، ZIP، PDF چندصفحه‌ای و تصاویر ZIP؛ ویرایش و صدور مجدد؛ شمارهٔ نامه مستقل از کد یکتا و QR استعلام. قالب‌های پیش‌فرض انگلیسی‌اند و چیدمان امضا/خط امضا مطابق نمونهٔ ابلاغ‌شده هستند.
- **کارت عضویت:** قالب عمودی ۴:۵ مطابق کارت مرجع، عکس شش‌ضلعی، لوگوی رسمی هر کمیته/کارگروه/نشریه و پالت رنگ همان بخش، مشخصات پویای عضو، تاریخ اعتبار و QR؛ PDF و تصویر تکی و گروهی. عضو می‌تواند درخواست کارت با وضعیت `pending`/`approved`/`rejected` ثبت کند و با مدیر گفت‌وگوی یک‌به‌یک ذخیره‌شده در دیتابیس داشته باشد.
- **پروفایل عضو:** سوابق کمیته‌ها و سمت‌ها، فعالیت‌های اجرایی، برنامه‌های شرکت‌کرده، تدریس، گواهی‌ها و آمارهای مشارکت.
- **داشبورد:** آمار اعضا، فعالیت‌ها، گواهی‌ها، کارت‌ها، کمیته‌ها و آخرین رویدادها.
- **دسترسی:** مدیر کل، دبیر انجمن، مسئول کمیته، روابط عمومی و عضو عادی.
- **پشتیبان:** خروجی و بازیابی/ادغام JSON در بخش تنظیمات؛ در Supabase حساب‌های Auth در بازیابی دست‌نخورده می‌مانند.

## راه‌اندازی محلی

```bash
npm install
npm run dev
```

برنامه به‌صورت پیش‌فرض در حالت محلی کار می‌کند. در فرم ثبت‌نام، نام، ایمیل و شمارهٔ دانشجویی لازم است؛ یک member جدید ساخته می‌شود و پروفایل کاربر به آن linked می‌شود. در حالت محلی، با وارد کردن یکی از حساب‌های نمونه زیر، داده‌های آزمایشی در همان ابتدای ورود ساخته می‌شوند:

| ایمیل | رمز عبور | نقش |
| --- | --- | --- |
| `admin@umsa.ir` | `admin123` | مدیر کل |
| `secretary@umsa.ir` | `secretary123` | دبیر انجمن |
| `pr@umsa.ir` | `pr123456` | روابط عمومی |
| `member@umsa.ir` | `member123` | عضو عادی |

**حالت محلی فقط برای آزمایش است.** رمزهای محلی در `localStorage` امن نیستند و داده‌ها فقط در همان مرورگر باقی می‌مانند. برای استفاده رسمی حتماً Supabase را فعال کنید و داده‌های آزمایشی را از اطلاعات واقعی جدا نگه دارید.

### عیب‌یابی ورود

- اگر پروژهٔ Supabase تأیید ایمیل را فعال کرده باشد، بعد از ثبت‌نام باید لینک تأیید را در ایمیل باز کنید. در پروژهٔ فعلی `mailer_autoconfirm` برای ثبت‌نام‌های جدید فعال است؛ حساب‌های قدیمی unconfirmed ممکن است هنوز به تأیید یا اقدام مدیر نیاز داشته باشند.
- در حالت محلی، حساب و رمز فقط در همان مرورگر و همان origin ذخیره می‌شوند؛ تغییر مرورگر، incognito یا پاک کردن site data باعث «کاربر یافت نشد» می‌شود.
- پیام `Invalid login credentials` لزوماً به معنی نبودن کاربر نیست؛ ایمیل/شماره، رمز و پروژهٔ Supabase متصل به نسخهٔ منتشرشده را بررسی کنید. رمز را در چت یا مخزن قرار ندهید.
- ورود با ایمیل یا شمارهٔ دانشجوییِ linked member پشتیبانی می‌شود. در Supabase، تابع سرور `umsa-login` شماره را resolve می‌کند و فقط پس از تأیید رمز، توکن session می‌دهد؛ ایمیل یا ردیف عضو در پاسخ خطا برنمی‌گردد. شماره باید به دقیقاً یک پروفایل فعال متصل باشد؛ اگر چند حساب به یک عضو وصل باشند، از ایمیل استفاده کنید.
- برای endpoint عمومی ورود با شماره، rate limit edge/WAF در production توصیه می‌شود؛ کلید service_role فقط داخل Edge Function است و هرگز به مرورگر نمی‌رود.

برای ثبت اولین کاربر واقعی در حالت محلی، صفحه ثبت‌نام را باز کنید؛ اولین کاربر مدیر کل می‌شود و تنظیمات پایه ساخته می‌شود.

## راه‌اندازی Supabase

1. در Supabase Dashboard پروژه خود را بسازید یا پروژه موجود را انتخاب کنید.
2. فایل `supabase/schema.sql` را در SQL Editor اجرا کنید یا به‌عنوان migration به پروژه اعمال نمایید. تمامی جدول‌های این سامانه با پیشوند `umsa_` ساخته می‌شوند تا با سایر برنامه‌های پروژه تداخل نداشته باشند.
3. فایل `.env.example` را به `.env.local` کپی کنید و مقادیر زیر را از **Connect** یا **Settings → API Keys → Publishable and secret API keys** بگیرید. برای مرورگر فقط کلید **publishable** را استفاده کنید؛ کلید secret/service_role هرگز در frontend نیست:

   ```env
   VITE_SUPABASE_URL=https://YOUR_PROJECT_REF.supabase.co
   VITE_SUPABASE_ANON_KEY=YOUR_ANON_OR_PUBLISHABLE_KEY
   VITE_SITE_URL=https://your-public-domain.example
   ```

4. `VITE_SITE_URL` نشانی عمومی سایت برای QR Codeها و لینک تأیید ایمیل است. اگر خالی باشد، origin و base path مرورگر استفاده می‌شود (برای GitHub Pages شامل `/REPOSITORY/` است). در Supabase Dashboard نیز **Authentication → Settings → Site URL** و **Redirect URLs** را روی همین نشانی و در توسعه روی `http://localhost:5173` تنظیم کنید؛ `localhost:3000` پیش‌فرض پروژه نیست.
5. اسکریپت SQL یک bucket خصوصی جداگانه به نام `umsa-membership` می‌سازد و فقط سیاست‌های همان bucket را می‌سازد یا به‌روز می‌کند. تصاویر avatar، پس‌زمینه و فعالیت در Supabase با URL موقت خوانده می‌شوند و در حالت محلی به‌صورت data URL باقی می‌مانند. bucket قدیمی `umsa` متعلق به برنامهٔ دیگر است و نباید برای این سامانه استفاده یا تغییر داده شود.
6. ثبت‌نام عمومی در Supabase فقط پروفایل `member` می‌سازد و در صورت وارد کردن شمارهٔ دانشجویی، یک member جدید با همان شماره می‌سازد و پروفایل را به آن linked می‌کند؛ هرگز نقش مدیر یا member موجود را از مرورگر انتخاب نمی‌کند. برای پروژهٔ موجود، migration `20261225210000_umsa_registration_member` را اعمال کنید. برای همگام‌سازی بخش‌ها و رنگ‌های candidate کارت، migration `20261225230000_umsa_official_card_sections` نیز لازم است؛ این migration فقط پیکربندی بخش‌ها را تغییر می‌دهد و نگاشت‌های تأییدنشده را به‌عنوان تأیید owner معرفی نمی‌کند. برای ویرایش شخصی، عکس فعالیت، درخواست کارت و پیام‌ها، migrationهای `20261225243000_umsa_member_self_service_and_support` و `20261225250000_umsa_activity_photo_pr` را به‌ترتیب اعمال کنید. پشتیبانی از چند کمیته و اصلاح محدودهٔ دسترسی در migrationهای `20261225260000_umsa_multiple_committees_and_reliable_profiles` و `20261225273000_umsa_committee_scope_reconciliation` است و محدودیت تغییر فقط عکس فعالیت در `20261225274500_umsa_activity_photo_rpc_and_acl` قرار دارد. برای ارزیابی عملکرد، migrationهای `20261226000000_umsa_activity_evaluations` و `20261226001000_umsa_evaluation_read_rls` را به‌ترتیب اعمال کنید. نگاشت نسخه‌های محلی و نسخه‌های از قبل اعمال‌شدهٔ Supabase در `supabase/migrations/README.md` ثبت شده است؛ این migrationها را دوباره روی پروژهٔ فعلی اعمال نکنید. برای راه‌اندازی اولیه، یک کاربر Auth در Supabase Dashboard بسازید و سپس با جایگزین کردن ایمیل، این دستور را در SQL Editor اجرا کنید (رمز عبور را در کد یا مخزن قرار ندهید):

   ```sql
   insert into public.umsa_profiles (id, email, full_name, role)
   select id, email, coalesce(raw_user_meta_data ->> 'full_name', ''), 'super_admin'
   from auth.users where email = 'admin@example.com'
   on conflict (id) do update set role = 'super_admin', is_active = true;
   ```

   پس از ورود مدیر کل، کمیته‌ها و سه قالب پایه گواهی به‌صورت خودکار ساخته می‌شوند. این مرحله داده شخصی یا داده آزمایشی ایجاد نمی‌کند. برای جلوگیری از ثبت‌نام‌های ناخواسته بعد از راه‌اندازی، گزینه signup را در Authentication → Settings غیرفعال کنید.

   ساخت کاربر از صفحه **کاربران** فقط برای مدیر کل فعال است. تابع `umsa-create-user` (کد در `supabase/functions/umsa-create-user/index.ts`) JWT caller را بررسی می‌کند، نقش `super_admin` فعال را در Postgres کنترل می‌کند و سپس Auth user را با `email_confirm=true` می‌سازد؛ service role فقط در محیط سرور Edge Function است. برای پروژهٔ دیگر، این تابع را با `verify_jwt=true` deploy کنید. کاربر جدید نیازی به تأیید ایمیل ندارد و public signup نیز برای ساخت کاربر توسط مدیر لازم نیست.

  برای ورود با شمارهٔ دانشجویی، کد `supabase/functions/umsa-login/index.ts` را به‌عنوان Edge Function با نام `umsa-login` و `verify_jwt=false` deploy کنید. در محیط سرور Edge Function، `SUPABASE_URL`، `SUPABASE_ANON_KEY` و `SUPABASE_SERVICE_ROLE_KEY` را تنظیم کنید. `SUPABASE_URL` و کلید publishable برای frontend هم لازم‌اند، اما `service_role` هرگز نباید در frontend، GitHub Actions یا چت قرار بگیرد. این endpoint بدون JWT caller کار می‌کند، بنابراین rate limit edge/WAF و بررسی linked-member بودن شماره در سرور ضروری است.

> کلید `service_role` هرگز نباید در فایل `.env` سمت مرورگر، کد React، GitHub یا Vercel Client قرار بگیرد. ساخت کاربر فقط از طریق Edge Function `umsa-create-user` و در محیط سرور آن انجام می‌شود.

### امنیت و دسترسی

- RLS برای همه جدول‌های `umsa_` فعال است. در ارزیابی‌ها، نوشتن فقط از طریق RPCهای بررسی‌شده انجام می‌شود و `SELECT` مستقیم نیز با همان scope نقش و کمیته محدود شده است.
- trigger ثبت‌نام فقط یک member جدید می‌سازد و پروفایل همان auth user را linked می‌کند؛ unique index normalize شده از duplicate شدن شماره با ارقام فارسی/عربی/لاتین جلوگیری می‌کند.
- استعلام عمومی QR از توابع محدود `umsa_verify_certificate` و `umsa_verify_membership` استفاده می‌کند و جدول‌های شخصی را به صورت عمومی قابل خواندن نمی‌کند.
- نقش و کمیته کاربر در دیتابیس بررسی می‌شود؛ محدود کردن فقط در منوی React کافی نیست. توابع کمکی داخلی فقط برای `authenticated` و trigger Auth فقط برای صاحب تابع در دسترس هستند؛ فقط دو RPC استعلام عمومی برای `anon` مجوز دارند.
- bucket storage سامانه `umsa-membership` خصوصی است و anon دسترسی ندارد. avatarها در مسیر `avatars/<committee>/<member>/<file>` و پس‌زمینه‌ها در `backgrounds/` ذخیره می‌شوند؛ signed URL فقط برای نقش و محدودهٔ مجاز همان مسیر ساخته می‌شود. مدیر و دبیر به avatarها دسترسی دارند، مسئول کمیته فقط به avatarهای کمیتهٔ خود، عضو فقط به avatar خود، و روابط عمومی فقط برای پس‌زمینهٔ قالب‌ها اجازهٔ نوشتن دارد.
- فایل‌های پشتیبان حاوی اطلاعات شخصی هستند؛ در مکان امن نگهداری شوند و در مخزن عمومی قرار نگیرند.
- قبل از عمومی کردن مخزن، نمونه‌های PDF شخصی را از tracking مخزن حذف و در `.gitignore` محافظت کنید؛ کلیدهای واقعی هرگز commit نشوند. حذف فایل از شاخهٔ فعلی تاریخ commits قبلی را پاک نمی‌کند؛ برای انتشار عمومی باید مخزن خصوصی بماند یا تاریخ Git با بازنویسی کنترل‌شده پاک‌سازی شود.

## شمارهٔ نامه و امضای گواهی

`letter_number` شمارهٔ رسمی نامه است و در صدور گروهی برای هر فرد جداگانه وارد می‌شود؛ هنگام ویرایش گواهی نیز لازم است. این مقدار با `code` یکی نیست: `code` فقط برای QR و استعلام اعتبارسنجی استفاده می‌شود. نمونهٔ `49055` فقط یک مقدار نمایشی است و به‌صورت خودکار برای همهٔ گواهی‌ها استفاده نمی‌شود.

امضای دبیر در پروژهٔ فعلی به‌صورت `bytea` در جدول خصوصی `umsa_certificate_branding` ذخیره شده است و از طریق RPC بررسی نقش `umsa_certificate_signature` در رندر استفاده می‌شود. امضا در فایل عمومی، Storage عمومی یا Git قرار نمی‌گیرد. برای نصب تازه، migration `20261225220000_umsa_english_certificates` را اعمال کنید و امضای مالک را از طریق کانال خصوصی دیتابیس در دیتابیس قرار دهید؛ هیچ امضای جدیدی برای معاون فرهنگی ساخته نشده است.

## واردات Excel/CSV

از دکمه **قالب Excel** در صفحه اعضا فایل نمونه دانلود کنید. ستون‌های پذیرفته‌شده شامل نام، نام خانوادگی، شماره دانشجویی، شماره عضویت، ورودی، شماره تماس، ایمیل، کمیته و سمت هستند. ردیف‌های تکراری با شماره دانشجویی یا عضویت رد می‌شوند.

## آزمایش و ساخت

```bash
npm run lint
npm test
npm run build
npm run preview
npm audit --omit=dev
```

`npm run build` شامل بررسی TypeScript و ساخت نسخه production است. برای پروژهٔ جدید اسکریپت SQL را اجرا کنید؛ برای پروژهٔ موجود فقط migrationهای با پیشوند `umsa_` را اعمال کنید و جداول نامرتبط را تغییر ندهید. پس از راه‌اندازی، استعلام‌های QR، آپلود تصویر و محدودیت نقش‌ها را آزمایش کنید.

## انتشار با GitHub Pages (بدون Vercel)

فایل `.github/workflows/pages.yml` نسخهٔ static را می‌سازد و با `404.html` fallback مسیرهای SPA را فراهم می‌کند. برای repository project site، آدرس نهایی معمول به شکل `https://OWNER.github.io/REPOSITORY/` است.

1. تغییرات را به GitHub push کنید. workflow روی `main` اجرا می‌شود و با **Actions → Deploy to GitHub Pages → Run workflow** می‌توان branch فعلی را نیز منتشر کرد.
2. در repository به **Settings → Pages** بروید و **Build and deployment → Source** را روی **GitHub Actions** بگذارید.
3. در **Settings → Secrets and variables → Actions → Variables** مقادیر `VITE_SUPABASE_URL` و `VITE_SUPABASE_ANON_KEY` را وارد کنید. workflow بدون این دو مقدار build نمی‌شود تا حالت demo به‌صورت تصادفی منتشر نشود. `VITE_SITE_URL` اختیاری است؛ اگر خالی باشد، origin و base path مرورگر برای QR و لینک تأیید ایمیل استفاده می‌شود.
4. پس از اجرای موفق workflow، آدرس نمایش‌داده‌شده در Pages را به **Supabase → Authentication → Settings → Site URL** و **Redirect URLs** اضافه کنید. service role را در GitHub Actions یا مخزن قرار ندهید.
5. برای custom domain، `VITE_BASE_PATH=/` و `VITE_SITE_URL` را با دامنهٔ خود تنظیم کنید و base path workflow را بازبینی کنید.

## انتشار با Vercel (اختیاری)

1. مخزن را به GitHub push کنید و پروژه را در Vercel import کنید.
2. متغیرهای `VITE_SUPABASE_URL`، `VITE_SUPABASE_ANON_KEY` و `VITE_SITE_URL` را در Environment Variables تنظیم کنید.
3. Build Command: `npm run build` و Output Directory: `dist`.
4. فایل `vercel.json` برای مسیرهای SPA تنظیم شده است.

## پیش‌نمایش طراحی

فایل `public/design-preview.html` یک preview قدیمی از لوگوهای بخش‌ها، گواهی و کارت عضویت با دادهٔ فرضی است؛ نمونهٔ افقی کارت در آن فقط برای مقایسه با قالب تولیدی عمودی نگه داشته شده است. کارت تولیدی در برنامه از PNGهای Drive در `public/logos/committees/` و لوگوی انجمن در `public/logos/` استفاده می‌کند. فقط نگاشت‌های SCOPH، SCORA، SCORP و AVECINA (formerly PUB) صریحاً تأیید شده‌اند و نگاشت‌های دیگر تا تأیید owner candidate هستند. تصاویر شخصی مرجع و PDFهای شخصی در پیش‌نمایش و دارایی‌های عمومی استفاده نشده‌اند.

## ساختار کد

- `src/lib/types.ts`: مدل داده و متغیرهای گواهی
- `src/lib/db.ts`: لایه داده Supabase/local و عملیات CRUD
- `src/lib/certificate.ts`: رندر گواهی و صادرات PDF/PNG/ZIP
- `src/lib/card.ts`: رندر کارت عمودی ۴:۵ و PDF با نسبت مرجع (عرض 85.6 میلی‌متر، ارتفاع 107 میلی‌متر)
- `src/lib/permissions.ts`: ماتریس مجوزها
- `src/pages`: صفحات ماژول‌ها
- `supabase/schema.sql`: دیتابیس، RLS، storage خصوصی و توابع استعلام عمومی
- `supabase/migrations`: migrationهای افزایشی فقط برای اشیای `umsa_` و bucket اختصاصی
- `supabase/functions/umsa-create-user/index.ts`: ساخت امن Auth user توسط super admin
- `supabase/functions/umsa-login/index.ts`: ورود با شمارهٔ دانشجویی با verification رمز در سرور و بدون افشای ایمیل در خطا
- `.github/workflows/pages.yml`: build و انتشار static روی GitHub Pages
