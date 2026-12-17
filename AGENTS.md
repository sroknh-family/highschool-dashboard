# AGENTS.md

Guidance for AI coding agents working in `sroknh-highschool-dashboard` (Sroknh Family).

## Project Overview

- **Stack**: Nuxt 4 (`^4.1.3`), Vue 3 (`^3.5.22`), TypeScript (`^5.9.3`), Tailwind CSS v4 (`@tailwindcss/vite`), `shadcn-nuxt` (`2.3.1`) + `reka-ui`, `@unovis/vue`, `zod`, `@supabase/supabase-js`, `jose`, `@vueuse/nuxt`, `@nuxt/icon`, `@nuxtjs/color-mode`, `@nuxt/fonts`.
- **Package Manager**: `pnpm` (`pnpm@10.10.0`, `engines.node: 22.x`). Always use `pnpm` (never `npm` or `yarn`).
- **Deployment Target**: Cloudflare Workers (`nitro.preset: 'cloudflare_module'` in `nuxt.config.ts`, `cloudflare.config.ts` with worker name `sroknh-highschool-dashboard`). Use the `cf` CLI (`cf dev`, `cf deploy`) rather than Wrangler.

## Directory Structure

```text
.
├── .github/workflows/       # CI (lint, typecheck, test, build)
├── app/
│   ├── app.config.ts        # Nuxt icon runtime config
│   ├── app.vue              # Root layout wrapper, SEO meta, appearance classes, G-H shortcut
│   ├── error.vue            # Global error handler with ERR-YYYYMMDD-XXXX diagnostics
│   ├── assets/css/          # tailwind.css & appearance.css
│   ├── components/
│   │   ├── ui/              # shadcn-vue primitives library (Accordion, Dialog, Table, Chart, AutoForm, etc.)
│   │   ├── approvals/       # FillApproveDialog, MobileCodeDialog
│   │   ├── base/            # BreadcrumbCustom, DarkToggle, DateRangePicker
│   │   ├── classes/         # ClassCard, ClassFormDialog, ClassListTable, ClassStudentsDialog
│   │   ├── content/         # Document & announcement dialogs
│   │   ├── dashboard/       # ClassLeaderboardCard, TodayScheduleCard
│   │   ├── layout/          # AppSidebar, Header, HeaderControls, QuickSearch, AppearanceSettings, SidebarNav*
│   │   ├── motion/          # AnimatedNumber, CardSkeleton, EmptyState, LiveClock, Reveal, StatCard, etc.
│   │   ├── payments/        # PaymentDialog, PaymentCardMobile, PayWayCheckoutDialog, ReceiptModal
│   │   └── students/        # StudentFormDialog
│   ├── composables/         # useAuth, useAppearance, useFormatters, useInstantFetch, useKeyboardShortcuts, useLiveSync, useLocale, useSchoolSettings
│   ├── constants/           # i18n.ts, menus.ts
│   ├── layouts/             # default.vue (admin shell), student.vue, blank.vue
│   ├── lib/utils.ts         # cn() helper
│   ├── middleware/auth.ts   # Route guards (server APIs enforce authoritative RBAC)
│   ├── pages/               # /admin/**, /student, /library, /docs, /login, /pending, (error)/*
│   ├── plugins/ssrWidth.ts  # VueUse SSR width provider (1024px)
│   ├── types/               # database.types.ts, nav.d.ts
│   └── utils/               # documentFolders.ts, exportExcel.ts, exportPdf.ts
├── docs/                    # ARCHITECTURE.md, TROUBLESHOOTING.md
├── public/                  # Static assets (favicon.svg)
├── server/
│   ├── api/                 # Thin Nitro/H3 route handlers
│   ├── middleware/          # noStoreApi.ts
│   ├── services/            # Domain services (Supabase admin client)
│   └── utils/               # Auth, JWT/OIDC, PKCE, rate limit, PayWay HMAC, realtime, upload safety
├── shared/                  # Shared constants, Zod schemas, domain types, pure utils
├── supabase/migrations/     # Ordered SQL migrations (0001..0014) + seed.sql
├── tests/                   # Vitest suites organized by domain (auth, domains, platform, e2e)
├── eslint.config.js         # @antfu/eslint-config + @nuxt/eslint
├── nuxt.config.ts           # Nuxt configuration
└── components.json          # shadcn-vue CLI configuration
```

## Commands

- `pnpm dev` — Start Nuxt dev server
- `pnpm build` — Build for production (Cloudflare Workers)
- `pnpm generate` — Static site generation
- `pnpm lint` — Run ESLint (`eslint .`)
- `pnpm format` — Auto-fix formatting & lint issues (`eslint --fix .`)
- `pnpm typecheck` — Run `vue-tsc --noEmit`
- `pnpm test` — Run Vitest test suite

## Code Style & Formatting Rules

- **ESLint is the source of truth** via `@antfu/eslint-config` + `@nuxt/eslint` (`eslint.config.js`).
- Style conventions:
  - **No semicolons**, **single quotes**, **2-space indentation**, **trailing commas** on multiline structures, **LF** line endings.
  - `.prettierrc`, `.prettierignore`, `.editorconfig`, and `.vscode/settings.json` are aligned with `@antfu/eslint-config` so editors do not conflict with ESLint.
- **Do not** run standalone Prettier with default settings; always verify changes with `pnpm lint`.
- **UI Primitives (`app/components/ui/`)**: Prefer adding/updating via `shadcn-vue` CLI (`components.json`) rather than hand-editing generated primitives unless fixing a specific bug. Note: `ChartSingleTooltip.vue` currently emits 2 `vue/one-component-per-file` warnings.
