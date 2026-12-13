# Architecture Guide

This project follows a **four-layer Nuxt 4 architecture** designed to run on **Cloudflare Workers** + **Supabase** while staying modular, bilingual (`EN / ខ្មែរ`), and strict about server-side authorization.

---

## 1. Directory Layers

```text
shared/                     # Layer 1: Shared contracts (used by BOTH app/ and server/)
├── constants/content.ts    # Subjects, grades, categories, weekdays, file-size & MIME limits
├── schemas/*.ts            # Zod validation schemas & inferred input types
├── types/domain.ts         # Shared API DTO interfaces (StudentDTO, ReceiptDTO, ReportDTO, etc.)
└── utils/*.ts              # Tuition math, XLSX/PDF builders, schedule & cache helpers

server/                     # Layer 2 & 3: Server-only business logic & HTTP handlers
├── utils/                  # Auth, JWT/OIDC, PKCE, rate limiting, realtime pub/sub, Zod body helpers
├── services/*.service.ts   # Pure domain services taking (supabase, input)
└── api/**/*.ts             # Thin H3 controllers: checkOrigin -> requireUser -> parseBody -> service

app/                        # Layer 4: Frontend UI (Vue 3 + Tailwind CSS v4 + shadcn-vue)
├── composables/            # useAuth(), useLocale(), useSchoolSettings(), useFormatters(), useLiveSync()
├── components/classes/     # ClassFormDialog, ClassCard, ClassStudentsDialog
├── components/content/     # DocumentUploadDialog, DocumentEditDialog, AnnouncementDialog
├── components/payments/    # PaymentDialog, PaymentCardMobile, ReceiptModal (Print + PDF)
├── components/students/    # StudentFormDialog (with override/discount/free tuition fields)
├── layouts/                # default (admin shell), student (mobile-first portal), blank (auth/errors)
├── middleware/auth.ts      # UX route redirects (authoritative enforcement is server-side)
└── pages/                  # Thin route views consuming APIs + #shared types
```

---

## 2. Active Production Modules

- **Authentication & Approvals**: Telegram-only OIDC login (`/login`, `/api/auth/telegram/*`), companion Android mobile-code exchange (`/api/auth/mobile-code/*`), Telegram Bot webhook (`/api/telegram/webhook`), and admin account approval/role management (`/admin/approvals`).
- **Classes & Enrollment**: Multi-class organization (`classes`), grade/subject categorization, student assignment (`students.class_id`), and per-student tuition overrides/discounts/waivers.
- **Tuition, Invoices & Receipts**: Monthly invoice generation (`POST /api/payments/generate`), partial/full payments (`cash`, `bank_transfer`, `khqr`), overdue detection, and immutable numbered receipts (`RCP-YYYYMM-NNNN`) with print and PDF export.
- **Financial Reports**: Date-range, class, and student revenue filtering (`/admin/reports`, `GET /api/admin/reports`) with Excel (`.xlsx`) and PDF export.
- **Class Documents & Announcements**: Private Supabase Storage bucket (`documents`) with class-scoped access filtering for students (`GET /api/documents`, `GET /api/announcements`, `GET /api/schedule`).
- **School Settings & Backup**: Single-row center configuration (`school_settings`) for school/teacher branding, logo & KHQR QR image upload, currency (`USD` / `KHR` rate), language (`en` / `km`), due day, and full JSON backup (`GET /api/admin/backup`).
- **Student Portal (`/student`)**: Mobile-first portal backed by `GET /api/student/me` showing current tuition balance, KHQR payment dialog, downloadable receipts, class schedule, announcements, and class-filtered documents.

---

## 3. Request & Security Flow

1. **Browser** calls `/api/**` with an `httpOnly`, `Secure`, `SameSite=Lax` HS256 session cookie (`session`), while the Android companion uses Bearer JWTs.
2. **Thin API route (`server/api/**`)**:
   - Calls `checkOrigin(event)` on mutating browser requests (`POST`, `PATCH`, `PUT`, `DELETE`).
   - Calls `requireUser(event, { roles })`, which verifies the JWT and **re-checks `app_users.role` and `app_users.status` in Supabase** on every request so revocations take effect immediately.
   - Validates route params (`parseUuidParam`) and request bodies (`parseBody(event, schema)`) against `#shared/schemas/*`.
3. **Domain Service (`server/services/*.service.ts`)**:
   - Receives `createSupabaseAdmin(event)` (using `NUXT_SUPABASE_SERVICE_ROLE_KEY`, server-only) and validated inputs.
   - Uses Web APIs only (`crypto.subtle`, `fetch`, `Uint8Array`) so bundles run natively on Cloudflare Workers (`nitro.preset: 'cloudflare_module'`).
4. **Supabase**:
   - Row Level Security is enabled on every table with **no public policies** (deny by default).
   - Migrations `0001` through `0009` (`0001_init.sql`, `0002_content_management.sql`, `0003_partial_payments.sql`, `0004_classes.sql`, `0005_class_grade_and_student_class.sql`, `0006_students_upgrade.sql`, `0007_payments_and_receipts.sql`, `0009_school_settings.sql`) live in `supabase/migrations/`.
   - The `documents` Storage bucket is **private**; downloads and branding assets use short-lived signed URLs.

---

## 4. Deployment & CLI Tooling

- **Cloudflare Workers**: Built with `pnpm build` (`nitro.preset: 'cloudflare_module'`, configured in `cloudflare.config.ts`) and managed via the `cf` CLI (`cf dev`, `cf deploy`) or Cloudflare Workers Git Integration on `main`.
- **Verification Pipeline**: Run `pnpm lint`, `pnpm test`, `pnpm typecheck`, and `pnpm build` before pushing changes.
