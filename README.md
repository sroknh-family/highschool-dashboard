# Class Manager

A class-management web app for a high school teacher's part-time class, built with **Nuxt 4**, **shadcn-vue**, **Tailwind CSS 4**, **Supabase**, **Telegram OpenID Connect**, and **Cloudflare Workers**.

- **`/admin/**`** — Teacher dashboard (money management summary & alerts, students, full/partial payments + unpaid alerts tab, private document uploads, announcements + weekly schedule, and Telegram user approvals).
- **`/student`** — Mobile-first student portal (minimal header + logout, latest/pinned announcement, weekly schedule, and document downloads via 60-second signed URLs).
- **Telegram-only login** — Uses the official Telegram OpenID Connect flow (`oauth.telegram.org`) with PKCE (`S256`), `state`, `nonce`, and JWKS verification via `jose`. Only teacher-approved accounts can access the app.

---

## 1. Supabase Setup

1. Create a free project at [supabase.com](https://supabase.com).
2. Open **SQL Editor** and run the migrations in `supabase/migrations/` in order (`0001_init.sql` through `0014_payway_transactions.sql`):
   - Core schema, RLS policies, classes, grades, academic years, documents & public library folders, multi-class enrollments (`student_classes`), class enrollment requests, payments, receipts, ABA PayWay transactions (`payway_transactions`), and school settings.
   - See [THIRD_PARTY_NOTICES.md](THIRD_PARTY_NOTICES.md) for open-source license attributions.
3. *(Optional)* Run [`supabase/seed.sql`](supabase/seed.sql) in the SQL Editor if you want sample students, payments, announcements, and schedule rows for testing (all editable/deletable from `/admin`).
4. In **Project Settings → API**, copy:
   - **Project URL** → `NUXT_SUPABASE_URL`
   - **Service Role / Secret key** → `NUXT_SUPABASE_SERVICE_ROLE_KEY` (server-only; **never** expose to the browser)

---

## 2. Telegram Bot & BotFather Setup (OpenID Connect)

1. Open [@BotFather](https://t.me/botfather) in Telegram and create a bot (or select an existing bot). Copy the **Bot Token** → `NUXT_TELEGRAM_BOT_TOKEN`.
2. Open the `@BotFather` mini app → select your bot → **Login Widget**.
3. Copy your **Client ID** (`NUXT_TELEGRAM_CLIENT_ID` and `NUXT_PUBLIC_TELEGRAM_CLIENT_ID`) and **Client Secret** (`NUXT_TELEGRAM_CLIENT_SECRET`).
4. Under **Allowed URLs**, register your production Cloudflare Workers callback URL (and origin):
   - `https://<your-worker>.workers.dev`
   - `https://<your-worker>.workers.dev/api/auth/telegram/callback`
   - If BotFather accepts `http://localhost:3000/api/auth/telegram/callback`, you can add it too; otherwise test Telegram login on your deployed `workers.dev` URL.
5. Get your own numeric Telegram user ID (for example via [@userinfobot](https://t.me/userinfobot)) → `NUXT_INITIAL_ADMIN_TELEGRAM_ID`. The first login matching that ID when no approved admin exists yet is auto-approved as admin.

---

## 3. Optional: Telegram Bot Inline Approve / Reject Webhook

When a new pending user logs in, the bot sends all approved admins a Telegram message with **Approve Student**, **Approve Admin**, and **Reject** inline buttons (note `/admin/approvals` also works standalone without the webhook).

1. Generate a random secret token:
   ```bash
   openssl rand -hex 32
   ```
   Save it as `NUXT_TELEGRAM_WEBHOOK_SECRET`.
2. Register the webhook with Telegram (replace `<BOT_TOKEN>`, `<YOUR_WORKER_URL>`, and `<WEBHOOK_SECRET>`):
   ```bash
   curl -X POST "https://api.telegram.org/bot<BOT_TOKEN>/setWebhook" \
     -H "Content-Type: application/json" \
     -d '{
       "url": "https://<YOUR_WORKER_URL>/api/telegram/webhook",
       "secret_token": "<WEBHOOK_SECRET>",
       "allowed_updates": ["callback_query"]
     }'
   ```

---

## 4. Environment Variables & Cloudflare Secrets

Copy `.env.example` to `.env` for local runs (`.env` is gitignored).

In **Cloudflare Dashboard → Workers & Pages → `<your-worker>` → Settings → Variables and secrets**, add these as **Type: Secret** (encrypted, **not** plain-text Variables, so Cloudflare keeps them across future deployments):

| Name | Description |
|---|---|
| `NUXT_SUPABASE_URL` | Supabase project URL |
| `NUXT_SUPABASE_SERVICE_ROLE_KEY` | Supabase `service_role` / secret key (server-only) |
| `NUXT_TELEGRAM_CLIENT_ID` | BotFather Login Widget Client ID |
| `NUXT_TELEGRAM_CLIENT_SECRET` | BotFather Login Widget Client Secret |
| `NUXT_TELEGRAM_BOT_TOKEN` | Telegram Bot API token |
| `NUXT_TELEGRAM_WEBHOOK_SECRET` | Random secret token passed to `setWebhook` |
| `NUXT_PUBLIC_TELEGRAM_CLIENT_ID` | BotFather Login Widget Client ID |
| `NUXT_SESSION_SECRET` | Random 32-byte base64 key (`openssl rand -base64 32`) |
| `NUXT_APP_URL` | Public origin with no trailing slash (e.g. `https://<your-worker>.workers.dev`) |
| `NUXT_INITIAL_ADMIN_TELEGRAM_ID` | Your numeric Telegram ID for initial admin bootstrap |
| `NUXT_ABA_PAYWAY_MERCHANT_ID` | ABA PayWay Merchant ID (e.g. `ec...`) |
| `NUXT_ABA_PAYWAY_API_KEY` | ABA PayWay API / Public Key for HMAC-SHA512 signing |
| `NUXT_ABA_PAYWAY_API_URL` | ABA PayWay Purchase API URL (sandbox or production) |
| `NUXT_ABA_PAYWAY_RSA_PUBLIC_KEY` | Optional ABA PayWay RSA Public Key |
| `NUXT_ABA_PAYWAY_RSA_PRIVATE_KEY` | Optional ABA PayWay RSA Private Key |

---

## 5. Local Development & Testing

```bash
pnpm install
pnpm dev          # Start Nuxt dev server on http://localhost:3000
pnpm lint         # Run ESLint
pnpm typecheck    # Run vue-tsc
pnpm test         # Run Vitest unit/security tests
pnpm build        # Build for Cloudflare Workers (nitro cloudflare_module preset)
```

> **Testing Telegram Login locally**: Telegram's OpenID Connect endpoint only redirects to pre-registered **Allowed URLs** in `@BotFather`. If Telegram rejects `http://localhost:3000` in Allowed URLs, deploy to your `workers.dev` URL (`cf deploy` or push to your connected Git branch) with `NUXT_APP_URL=https://<your-worker>.workers.dev` and test the OIDC login flow on the deployed URL.
