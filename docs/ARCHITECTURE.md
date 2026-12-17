# Architecture Guide

This project follows a **four-layer Nuxt 4 architecture** designed to run natively on **Cloudflare Workers** (`nitro.preset: 'cloudflare_module'`) + **Supabase** while staying modular, bilingual (`EN / ខ្មែរ`), and strict about server-side authorization.

---

## 1. Directory Layers

```text
shared/                     # Layer 1: Shared contracts (used by BOTH app/ and server/)
├── constants/content.ts    # Subjects, Grade 7–12 options, categories, weekdays, MIME & upload limits
├── schemas/*.ts            # Zod validation schemas & inferred input types (auth, classes, payments, payway, docs)
├── types/domain.ts         # Shared API DTO interfaces (StudentDTO, ReceiptDTO, SystemHealthDTO, etc.)
└── utils/*.ts              # Tuition math, OOXML XLSX builder, PDF builder, SHA-256 backup verifier, cache helpers

server/                     # Layer 2 & 3: Server-only business logic & HTTP handlers
├── utils/                  # Auth, JWT/OIDC, PKCE, rate limiting, ABA PayWay HMAC, upload safety, realtime pub/sub
├── services/*.service.ts   # Domain services taking (supabase, input)
└── api/**/*.ts             # Thin H3 controllers: checkOrigin -> enforceRateLimit -> requireUser -> parseBody -> service

app/                        # Layer 4: Frontend UI (Vue 3 + Tailwind CSS v4 + shadcn-vue)
├── composables/            # useAuth(), useLocale(), useSchoolSettings(), useFormatters(), useLiveSync(), useInstantFetch(), useAppearance(), useKeyboardShortcuts()
├── components/base/        # BreadcrumbCustom, DarkToggle, DateRangePicker
├── components/classes/     # ClassFormDialog, ClassCard, ClassListTable, ClassStudentsDialog
├── components/content/     # DocumentUploadDialog, DocumentEditDialog, DocumentFolderDialog, AnnouncementDialog
├── components/layout/      # AppSidebar, Header, HeaderControls, QuickSearch, AppearanceSettings, SidebarNav*
├── components/payments/    # PaymentDialog, PaymentCardMobile, PayWayCheckoutDialog, ReceiptModal
├── components/students/    # StudentFormDialog
├── layouts/                # default (admin shell + live badges/toasts), student (mobile portal), blank (login/library/docs)
├── middleware/auth.ts      # UX route redirects (authoritative enforcement happens server-side on every /api/** call)
└── pages/                  # Thin route views (/admin/**, /student, /library, /docs, /login, /pending, /403)

tests/                      # Vitest test suites
├── auth/                   # Auth guard, Telegram OIDC/webhook, OAuth state crypto, mobile codes
├── domains/                # Classes, enrollments, tuition, ABA PayWay, documents, reports
├── platform/               # Shared schemas, realtime, live pulse, health & backups, cache
└── e2e/                    # Cross-domain teacher/student flows & regression suites
```

---

## 2. Active Production Modules

- **Authentication & Approvals**: Telegram-only OIDC login (`/login`, `/api/auth/telegram/*`), companion Android mobile-code exchange (`/api/auth/mobile-code/*`), Telegram Bot webhook (`/api/telegram/webhook`), and admin account approval/role management (`/admin/approvals`).
- **Classes & Multi-Class Enrollment**: Grade 7–12 and optional group categorization (`classes`), junction-table multi-class enrollment (`student_classes`), student self-service enrollment applications (`class_enrollment_requests`), and per-student fee overrides/discounts/waivers.
- **Tuition Billing, Invoices & Receipts**: Monthly invoice generation (`POST /api/payments/generate`), partial/full/overdue/waived tracking, immutable numbered receipts (`RCP-YYYYMM-NNNN`), reference number hydration, high-contrast print CSS, Khmer-safe PDF export, and shareable PNG receipts.
- **ABA PayWay Integration**: Server-only HMAC-SHA512 signed purchase & verification requests (`server/utils/abaPayway.ts`, `server/services/payway.service.ts`), `payway_transactions` ledger idempotency, USD/KHR conversion handling, and double-payment prevention.
- **Financial Reports & Spreadsheets**: Date-range, class, and student analytics (`/admin/reports`, `GET /api/admin/reports`) with 4-sheet Excel (`.xlsx`) export containing native `SUM(...)` formulas and Khmer-safe PDF export.
- **Study Documents, Nested Folders & Public Library**: Private Supabase Storage bucket (`documents`), nested `document_folders` with inherited privacy scopes, Grade & Academic Year archives, 60-second signed download URLs, magic-byte/extension upload checks (`server/utils/uploadSafety.ts`), and public `/library`.
- **Real-Time Live Sync**: Multiplexed WebSocket bridge (`/api/ws`) backed by Supabase Realtime REST broadcasts (`publishRealtimeTopics`) and student-scoped fallback polling (`GET /api/live/pulse`) that isolates `payments` and `students` updates strictly to the target student + admins without dropping WebSockets.
- **Data Safety, SHA-256 Backups & Diagnostics**: Paginated 1,000-row batch exports (`GET /api/admin/backup`) with SHA-256 manifests (`shared/utils/backupIntegrity.ts`), safe document/PayWay delete guards, and secret-free System Health checks (`GET /api/admin/health`).

---

## 3. Request & Security Flow

1. **Browser** calls `/api/**` with an `httpOnly`, `Secure`, `SameSite=Lax` HS256 session cookie (`session`), while the Android companion uses Bearer JWTs.
2. **API route (`server/api/**`)**:
   - Calls `checkOrigin(event)` on mutating browser requests (`POST`, `PATCH`, `PUT`, `DELETE`).
   - Enforces per-route rate limiting (`enforceRateLimit`) on auth, upload, checkout, and webhook paths.
   - Calls `requireUser(event, { roles })`, which verifies the JWT and **re-checks `app_users.role` and `app_users.status` in Supabase** on every request so revocations apply immediately.
   - Validates route params (`parseUuidParam`) and request bodies (`parseBody(event, schema)`) against `#shared/schemas/*`.
3. **Domain Service (`server/services/*.service.ts`)**:
   - Uses `createSupabaseAdmin(event)` (`NUXT_SUPABASE_SERVICE_ROLE_KEY`, server-only).
   - Uses pure Web APIs (`crypto.subtle`, `fetch`, `Uint8Array`, `Intl.Segmenter`) with zero Node-only imports so Cloudflare Workers bundles cleanly without Node compatibility shims.
4. **Supabase**:
   - Row Level Security is enabled on every table with deny-by-default policies for anon/client access.
   - All 13 migration files (`0001_init.sql` through `0014_payway_transactions.sql`) reside in `supabase/migrations/`.
   - The `documents` Storage bucket is private; downloads and branding assets always use short-lived signed URLs.
