# Scalable Architecture Guide

This project follows a **four-layer Nuxt 4 architecture** designed to run on **Cloudflare Workers** + **Supabase** while staying easy to extend as the app grows.

---

## 1. Directory Layers

```text
shared/                     # Layer 1: Shared contracts (used by BOTH app/ and server/)
├── constants/content.ts    # Categories, weekdays, file-size & MIME limits
├── schemas/*.ts            # Zod validation schemas & inferred input types
└── types/domain.ts         # Shared API DTO interfaces (StudentDTO, DocumentDTO, etc.)

server/                     # Layer 2 & 3: Server-only business logic & HTTP handlers
├── utils/                  # Auth, JWT/OIDC, PKCE, rate limiting, Zod body helpers
├── services/*.service.ts   # Pure domain services taking (supabase, input)
└── api/**/*.ts             # Thin H3 controllers: checkOrigin -> requireUser -> parseBody -> service

app/                        # Layer 4: Frontend UI (Vue 3 + shadcn-vue)
├── composables/            # useAuth(), useFormatters(), UI helpers
├── components/content/     # Reusable content dialogs (DocumentUploadDialog, AnnouncementDialog)
├── components/payments/    # Reusable payment dialogs (PaymentDialog for partial/full payments)
├── layouts/                # default (admin), student (mobile-first), blank (auth/errors)
├── middleware/auth.ts      # UX route redirects (real security is server-side)
└── pages/                  # Thin route views consuming APIs + #shared types
```

---

## 2. Request & Security Flow

1. **Browser** calls `/api/**` with an `httpOnly`, `Secure`, `SameSite=Lax` HS256 session cookie (`session`).
2. **Thin API route (`server/api/**`)**:
   - Calls `checkOrigin(event)` on every `POST`, `PATCH`, `PUT`, `DELETE` request.
   - Calls `requireUser(event, { roles })`, which verifies the JWT and **re-checks `app_users.role` and `app_users.status` in Supabase** so revoking access takes effect immediately.
   - Validates route params (`parseUuidParam`) and request bodies (`parseBody(event, schema)`) against `#shared/schemas/*`.
3. **Domain Service (`server/services/*.service.ts`)**:
   - Receives `createSupabaseAdmin(event)` (using `NUXT_SUPABASE_SERVICE_ROLE_KEY`, which never leaves the server) and validated inputs.
   - Contains all database queries, Storage operations, and business rules — zero H3 request/cookie coupling.
4. **Supabase**:
   - Row Level Security is enabled on every table with **no public policies** (deny by default).
   - The `documents` Storage bucket is **private**; downloads return a 60-second signed URL.

---

## 3. How to Add a New Feature Cleanly

1. **Database**: Add a new numbered migration in `supabase/migrations/000N_<name>.sql` with RLS enabled and no public policies.
2. **Shared Contract**:
   - Add DTO interfaces to `shared/types/domain.ts`.
   - Add Zod input schemas to `shared/schemas/<feature>.ts`.
3. **Service**: Create `server/services/<feature>.service.ts` taking `(supabase: SupabaseClient, ...)` and returning typed DTOs.
4. **API Controller**: Add thin `server/api/<feature>/*.ts` handlers (`checkOrigin` + `requireUser` + `parseBody` + service call).
5. **UI**: Build reusable dialogs/cards in `app/components/<feature>/` and wire pages in `app/pages/` using `useFetch` + `#shared/types/domain`.
6. **Tests**: Add schema tests in `tests/` and security/unit tests for any new helper logic.

---

## 4. Multi-Class Scaling Roadmap

Currently, the app manages a single part-time class. Because all queries and mutations are already isolated inside `server/services/*.service.ts`, scaling to **multiple classes or multiple teachers** requires no UI rewrite:

1. Add a `classes` table (`id`, `name`, `teacher_id`, `created_at`) and a `class_members` join table (`class_id`, `student_id`, `role`).
2. Add a `class_id uuid references classes(id)` column to `students`, `payments`, `documents`, `announcements`, and `class_schedule`.
3. Add `classId: string` as a parameter to each service function (`listStudents(supabase, classId, q)`, `listDocuments(supabase, classId, opts)`, etc.) and enforce membership in `requireUser` / controller routes.
4. Add a class selector dropdown in `app/components/layout/SidebarNavHeader.vue` (and student portal if a student attends multiple classes).
