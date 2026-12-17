# Class Manager — Sroknh Family

> A production-ready web app built by **Sroknh Family** for high school teachers managing extra-school classes (Grades 7–12), student tuition payments, KHQR / ABA PayWay online checkout, study materials organized by grade & academic year, and bilingual English / Khmer (`EN / ខ្មែរ`) workflows.

---

## Quick Navigation

- **In-App Docs**: Visit `/docs` on your deployed domain (publicly readable without login)
- **Architecture Reference**: [`docs/ARCHITECTURE.md`](docs/ARCHITECTURE.md)
- **Troubleshooting Playbook**: [`docs/TROUBLESHOOTING.md`](docs/TROUBLESHOOTING.md)

### Jump to a Feature

1. [Feature Overview](#feature-overview)
2. [Telegram Login & Approvals](#1-telegram-login--approvals)
3. [Classes (Grades 7–12 & Groups)](#2-classes-grades-712--groups)
4. [Students & Class Applications](#3-students--class-applications)
5. [Tuition Billing, Payments & Receipts](#4-tuition-billing-payments--official-receipts)
6. [ABA PayWay Online Payments (KHQR)](#5-aba-payway-online-payments-khqr--aba-mobile)
7. [Study Library, Folders & Public `/library`](#6-study-library-folders--public-library)
8. [Real-Time Sync & Quick Jump (`⌘K`)](#7-real-time-live-sync--quick-jump-k)
9. [Financial Reports, Excel & PDF Exports](#8-financial-reports-excel-xlsx--pdf-exports)
10. [Announcements, Schedule & Bilingual Settings](#9-announcements-schedule--bilingual-settings)
11. [Data Safety, Backups & System Health](#10-data-safety-sha-256-backups--system-health)
12. [Setup & Deployment](#setup--deployment)
13. [Common Troubleshooting](#common-troubleshooting)

---

## Feature Overview

| Feature | Route | Access | What it does |
|---|---|---|---|
| **Dashboard Overview** | `/admin` | Teacher | Live KPIs, 6-month revenue chart, class leaderboard, unpaid alerts, recent payments, and weekly schedule |
| **Account & Class Approvals** | `/admin/approvals` | Teacher | Approve/reject Telegram logins, link student records, approve student class applications |
| **Students Roster & Profile** | `/admin/students`, `/admin/students/[id]` | Teacher | Multi-class enrollment, student codes (`STU-YYYY-NNNN`), custom fee/discount/waiver, Excel export |
| **Classes Management** | `/admin/classes` | Teacher | Organize Chemistry / Mathematic classes by Grade 7–12 and optional group name |
| **Payments & Invoices** | `/admin/payments` | Teacher | Generate monthly invoices, record full/partial payments, send receipts, export Excel |
| **Financial Reports** | `/admin/reports` | Teacher | Filter daily/monthly/yearly revenue and export 4-sheet Excel (`.xlsx`) + Khmer-safe PDF |
| **Documents & Folders** | `/admin/documents` | Teacher | Nested folders organized by Grade & Academic Year, private or public study library |
| **Announcements & Schedule** | `/admin/announcements` | Teacher | Post pinned or class-scoped notices and maintain the weekly class timetable |
| **Settings, Backup & Health** | `/admin/settings` | Teacher | Branding, KHQR upload, `USD / KHR` rate, SHA-256 JSON backups, backup verifier, System Health |
| **Student Portal** | `/student` | Student | View classes, apply to join classes, browse lesson folders, pay via ABA PayWay, download receipts |
| **Public Study Library** | `/library` | Public | Open materials & folders published as **Public** without requiring login |
| **Feature Documentation** | `/docs` | Public | Clean built-in documentation reference accessible from login & settings |

---

## Feature Guides

### 1. Telegram Login & Approvals

- **Sign in with Telegram OIDC**: Uses official `oauth.telegram.org` OpenID Connect with PKCE (`S256`), signed `state` / `nonce`, and JWKS verification.
- **Pending gate (`/pending`)**: Every new user starts as `pending` until an admin approves them as either **Student** or **Admin** in `/admin/approvals` (or directly inside Telegram via inline bot buttons if configured).
- **Android Companion Code**: Teachers can generate a short-lived one-time code on `/admin/approvals` for mobile companion login.
- **Instant Revocation**: Rejecting or deleting an account revokes API/WebSocket access immediately without waiting for cookie expiry.

### 2. Classes (Grades 7–12 & Groups)

- Create classes categorized by **Subject** (`Chemistry`, `Mathematic`), **Grade** (`Grade 7` – `Grade 12`), optional **Group Name** (e.g. `Morning`, `Group A`), teacher name, schedule time, and monthly tuition (`USD` or `KHR`).
- Each class card shows active student counts, document counts, and pending class applications, with direct shortcuts to **Manage Students**, **Payments**, and **Docs**.
- **Safe removal**: Deleting a class opens a confirmation dialog showing student/doc counts and offers **Archive Instead** so historical payment records stay intact.

### 3. Students & Class Applications

- **Student-led onboarding**: Once an account is approved as Student, the student signs into `/student` and applies to study in one or more classes from the catalog.
- **Multi-class studying**: One student can study multiple classes (`student_classes`); monthly tuition automatically sums all enrolled classes.
- **Flexible billing rules per student**:
  - **Custom Fee Override**: Fixed monthly price regardless of class total.
  - **Monthly Discount**: Flat amount subtracted monthly.
  - **Free Tuition Waiver**: Automatically marks monthly invoices `waived` (`$0`).
- **Inactive protection**: Deactivating a student pauses billing and shows a clear notice on `/student`, blocking new applications or online checkout until reactivated by a teacher.

### 4. Tuition Billing, Payments & Official Receipts

- **Generate Monthly Invoices**: One click creates invoices for all active enrolled students using the school's default due day and each student's effective tuition rule.
- **Statuses & Methods**: Supports `paid`, `partial`, `unpaid`, `overdue`, and `waived` statuses across `cash`, `bank_transfer`, and `khqr`.
- **Official Receipts (`RCP-YYYYMM-NNNN`)**:
  - Automatically issued on every payment or partial installment.
  - Includes school branding/logo, `Paid` / `Partial` / `Waived` badge, student code, class list, payment method, and bank/ABA PayWay `Reference #`.
  - **Export & Share options**: Print (forced high-contrast light mode), Download PDF, **Save / Share Image (PNG)** for Telegram chat, and **Copy Text** summary.

### 5. ABA PayWay Online Payments (KHQR & ABA Mobile)

- Students see a **Pay with ABA PayWay** button on `/student` whenever they have an unpaid/partial balance for the month.
- **Zero-trust verification**:
  - Requests are signed server-side using HMAC-SHA512 (`crypto.subtle` — native Cloudflare Workers compatible).
  - Both USD and KHR invoices are supported; if the merchant account requires USD, KHR balances convert automatically using the school's configured rate (minimum partial payment `$1 USD` / `4,000 KHR`).
  - Tuition is **only** credited after server-to-server `check-transaction-2` confirmation returns HTTP 200, status `00`, and `APPROVED` matching transaction ID and amount.
- **Reliability safeguards**: Reopening checkout checks any pending QR against ABA first so students never accidentally pay twice, marks stale QRs `cancelled`, and automatically removes `?payway_tran` after settlement.

### 6. Study Library, Folders & Public `/library`

- **Grade & Academic Year Archive**: Upload files tagged by **Grade 7–12** and **Academic Year** (e.g. `2025-2026`, `2026-2027`) so students can still research past-year materials alongside current-year lessons.
- **Nested Folders**: Teachers can create unlimited nested folders (`parent_id`) and mark specific folders or files as **Public** to appear on `/library` without login.
- **Inherited Privacy**: Private folders and subfolders inherit parent grade/class restrictions automatically; downloads use **60-second signed Supabase Storage URLs** and validate file extensions/magic bytes on upload.

### 7. Real-Time Live Sync & Quick Jump (`⌘K`)

- **Bidirectional Updates**: Powered by WebSockets (`/api/ws`) + Supabase Realtime broadcast + per-student scoped HTTP fallback polling (`/api/live/pulse`).
- When a teacher records a payment, approves a class application, or uploads a handout, the affected student's `/student` view updates automatically (without disconnecting their socket or leaking data to other students).
- **Admin Live Shell**: Sidebar badges for **Approvals** and **Unpaid Alerts** update live across all `/admin/**` pages, with toast notifications when new requests or payments arrive.
- **Quick Jump (`⌘K` / `Ctrl+K`)**: Jump directly from anywhere in Admin to any page, student profile, or class payments view.

### 8. Financial Reports, Excel (`.xlsx`) & PDF Exports

- **4-Sheet Accountant Excel Workbook** (`/admin/reports`):
  1. `Summary` (metrics, period, currency rate, export timestamp)
  2. `Payments` (14 columns, AutoFilter, frozen header, currency formatting, Excel `SUM(...)` totals row)
  3. `By Class` (invoices, collected, outstanding, collection %, `SUM` totals)
  4. `By Month` (expected, collected, remaining, collection %, `SUM` totals)
- **Additional One-Click Excel Exports**: Export current-month **Payments** on `/admin/payments` and **Students Roster** on `/admin/students`.
- **Khmer-Safe PDF Export**: Grapheme-safe text truncation/wrapping via `Intl.Segmenter` prevents Khmer cluster clipping across multi-page PDF tables and receipts.

### 9. Announcements, Schedule & Bilingual Settings

- Post general or class-specific announcements (`pinned` support) and maintain the weekly class schedule (weekday, start/end time, room).
- Switch globally between **English & Khmer (`EN / ខ្មែរ`)** and **`$ USD / ៛ KHR`** (converted using the school exchange rate in `/admin/settings`).

### 10. Data Safety, SHA-256 Backups & System Health

- **Complete JSON Backups**: `/admin/settings` exports all 14 tables with 1,000-row pagination (zero silent cap) plus a SHA-256 `manifest` checksum and a built-in **Verify File** checker.
- **Confirmation & Delete Guards**: Confirmation dialogs protect every delete action (classes, documents, folders, announcements, schedule slots, students, users, payments), and clearing an ABA PayWay-verified payment requires explicit force confirmation.
- **System Health & Support Diagnostics**: `/admin/settings` runs live checks across all 13 monitored database tables, missing SQL migrations, Storage bucket health, Telegram/PayWay readiness, and stuck PayWay transactions — with a one-click **Copy Support Report** button and **`ERR-YYYYMMDD-XXXX`** error codes on [error page](app/error.vue).

---

## Setup & Deployment

### 1. Supabase Database & Storage

1. Create a Supabase project at [supabase.com](https://supabase.com).
2. In **SQL Editor**, run all 13 SQL files in `supabase/migrations/` in exact order:
   1. `0001_init.sql`
   2. `0002_content_management.sql`
   3. `0003_partial_payments.sql`
   4. `0004_classes.sql`
   5. `0005_class_grade_and_student_class.sql`
   6. `0006_students_upgrade.sql`
   7. `0007_payments_and_receipts.sql`
   8. `0009_school_settings.sql`
   9. `0010_class_group_and_document_grade_year.sql`
   10. `0011_document_folders_and_public.sql`
   11. `0012_class_enrollment_requests.sql`
   12. `0013_student_classes.sql`
   13. `0014_payway_transactions.sql`
3. Verify the **private** `documents` Storage bucket exists (created by migrations).
4. Optional test data: run [`supabase/seed.sql`](supabase/seed.sql).

### 2. Telegram OIDC & Optional Inline Webhook

1. Create or select your bot in [@BotFather](https://t.me/botfather) and copy the Bot Token (`NUXT_TELEGRAM_BOT_TOKEN`).
2. Under **Bot Settings → Login Widget**, copy **Client ID** and **Client Secret**, and register your domain in **Allowed URLs**:
   - `https://<your-domain>`
   - `https://<your-domain>/api/auth/telegram/callback`
3. Get your numeric Telegram ID via [@userinfobot](https://t.me/userinfobot) for `NUXT_INITIAL_ADMIN_TELEGRAM_ID`.
4. *(Optional)* Set up inline approval buttons in Telegram:
   ```bash
   openssl rand -hex 32 # Save as NUXT_TELEGRAM_WEBHOOK_SECRET
   curl -X POST "https://api.telegram.org/bot<BOT_TOKEN>/setWebhook" \
     -H "Content-Type: application/json" \
     -d '{"url":"https://<YOUR_DOMAIN>/api/telegram/webhook","secret_token":"<WEBHOOK_SECRET>","allowed_updates":["callback_query"]}'
   ```

### 3. Cloudflare Workers Environment Secrets

Copy `.env.example` to `.env` for local runs. In production (**Cloudflare Dashboard → Workers → Settings → Variables and secrets**), store all secrets encrypted:

| Variable | Required | Description |
|---|---|---|
| `NUXT_SUPABASE_URL` | Yes | Supabase Project URL |
| `NUXT_SUPABASE_SERVICE_ROLE_KEY` | Yes | Supabase `service_role` key (server-only) |
| `NUXT_SESSION_SECRET` | Yes | Random 32-byte key (`openssl rand -base64 32`) |
| `NUXT_APP_URL` | Yes | Public origin with no trailing slash (e.g. `https://highschool.dashboard.sroknh.com`) |
| `NUXT_TELEGRAM_CLIENT_ID` | Yes | BotFather Login Widget Client ID |
| `NUXT_TELEGRAM_CLIENT_SECRET` | Yes | BotFather Login Widget Client Secret |
| `NUXT_PUBLIC_TELEGRAM_CLIENT_ID` | Yes | Same Client ID exposed cleanly to client login UI |
| `NUXT_TELEGRAM_BOT_TOKEN` | Yes | Telegram Bot API token for admin/student notifications |
| `NUXT_INITIAL_ADMIN_TELEGRAM_ID` | Yes | Numeric Telegram ID auto-promoted on first login |
| `NUXT_TELEGRAM_WEBHOOK_SECRET` | Optional | Shared secret header for `/api/telegram/webhook` |
| `NUXT_ABA_PAYWAY_MERCHANT_ID` | Optional | ABA PayWay Merchant ID (enables PayWay online checkout) |
| `NUXT_ABA_PAYWAY_API_KEY` | Optional | ABA PayWay API key for HMAC-SHA512 request signing |
| `NUXT_ABA_PAYWAY_API_URL` | Optional | Sandbox or live ABA PayWay Purchase endpoint |
| `NUXT_ABA_PAYWAY_RSA_PUBLIC_KEY` | Optional | Optional ABA PayWay RSA Public Key |
| `NUXT_ABA_PAYWAY_RSA_PRIVATE_KEY` | Optional | Optional ABA PayWay RSA Private Key |

### 4. Local Commands

Use **`pnpm`** for packages and **`cf`** CLI for Cloudflare Workers:

```bash
pnpm install      # Install dependencies
pnpm dev          # Start Nuxt dev server on http://localhost:3000
pnpm lint         # Run ESLint (@antfu/eslint-config)
pnpm format       # Auto-fix ESLint formatting rules
pnpm typecheck    # Run vue-tsc strict type checking
pnpm test         # Run Vitest suite
pnpm build        # Build Cloudflare Workers bundle (cloudflare_module preset)
```

---

## Common Troubleshooting

| Symptom | Likely Cause | How to Fix |
|---|---|---|
| Telegram login loops back to `/pending` | Account is not yet approved | Teacher approves account in `/admin/approvals` (or taps Approve in Telegram bot) |
| ABA PayWay button is hidden on `/student` | Missing PayWay credentials or balance is `$0` | Check **System Health** in `/admin/settings` and verify `NUXT_ABA_PAYWAY_MERCHANT_ID` + `NUXT_ABA_PAYWAY_API_KEY` |
| Health Check shows `missing_migration` | SQL file hasn't been applied in Supabase | Run the listed `.sql` file from `supabase/migrations/` in Supabase SQL Editor |
| Student paid via ABA Mobile but receipt didn't open | Webhook delayed or user closed early | Student clicks **I've Paid — Verify** in the PayWay dialog (`GET /api/student/payway/status` checks ABA directly and credits once) |
| Student cannot see a newly uploaded PDF | File isn't marked Public or belongs to another Grade/Class | Edit the file or parent folder in `/admin/documents` to assign the matching Grade/Class or toggle **Public** |
| Unexpected 500 error or bug report needed | Server/network/configuration issue | Copy the `ERR-...` code or click **Copy Support Report** in `/admin/settings` → System Health |

For deep step-by-step debugging procedures, see [`docs/TROUBLESHOOTING.md`](docs/TROUBLESHOOTING.md).

---

## License

Copyright © 2026 Sroknh Family. All rights reserved. Proprietary software — see [`LICENSE`](LICENSE).
