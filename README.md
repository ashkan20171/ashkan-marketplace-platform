# Ashkan Estate React v12.0.0

نسخه Phase 12 پروژه املاک اشکان: **Security & Production Hardening**.

## تغییرات اصلی

- Access Token کوتاه‌عمر (۱۵ دقیقه)
- Refresh Token چرخشی ۳۰ روزه در HttpOnly Cookie
- Revocation و Rotation برای Refresh Token
- Logout واقعی و باطل‌سازی نشست
- Password Reset با توکن یک‌بارمصرف و انقضای ۳۰ دقیقه
- Email Verification با توکن یک‌بارمصرف و انقضای ۲۴ ساعت
- در Development، توکن‌های reset/verification برای تست در پاسخ API برگردانده می‌شوند؛ در Production هرگز برگردانده نمی‌شوند.
- Rate Limiting سراسری و محدودیت ویژه برای Login/Register/Refresh/Reset
- قفل موقت حساب پس از چند تلاش ناموفق ورود
- محدودیت اندازه JSON request
- Validation پایه ایمیل، نام و رمز عبور
- Security Headers شامل CSP، X-Frame-Options، Referrer-Policy و Permissions-Policy
- CORS محدود به Origin مشخص و Credentials
- Connection Pooling برای PostgreSQL
- محدودسازی آپلود به JPEG/PNG/WEBP
- ثبت Login موفق و ناموفق در Audit Log
- پاکسازی دوره‌ای توکن‌های منقضی هنگام Startup
- Frontend با credentials شامل Cookie و Refresh خودکار پس از 401
- Environment variables برای تنظیمات Production

## راه‌اندازی

```bash
npm install
```

فایل `.env.example` را به `.env` کپی کن و حداقل `ASHKAN_JWT_SECRET` را با یک مقدار تصادفی طولانی جایگزین کن.

PostgreSQL:

```bash
docker compose up -d
```

Backend:

```bash
npm run api
```

Frontend:

```bash
npm run dev
```

## بررسی Syntax

```bash
npm run security:check
```

## Production

در Production حتماً:

- `NODE_ENV=production`
- `ASHKAN_JWT_SECRET` حداقل ۳۲ کاراکتر تصادفی
- `CORS_ORIGIN` فقط دامنه واقعی Frontend
- HTTPS
- مقدارهای واقعی و امن برای Database credentials
- ارسال Email واقعی برای Verification/Password Reset
- Reverse Proxy مانند Nginx یا Caddy
- Backup و Monitoring برای PostgreSQL

## نکته

Password Reset و Email Verification در این مرحله **زیرساخت امنیتی کامل دارند اما سرویس ارسال ایمیل به‌صورت واقعی متصل نشده است**. برای Production باید Email Provider متصل شود.


## Phase 21
Real payment-provider architecture, signed Stripe webhooks, idempotency, refunds, immutable financial ledger entries, and payment reconciliation are documented in `README-PHASE21.md`.


## Current Version

Phase 30 — Event-Driven AI Automation, Scheduler & Human Approval. See `README-PHASE30.md`.
"# ashkan-marketplace-platform" 
