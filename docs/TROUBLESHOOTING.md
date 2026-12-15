# Troubleshooting & Support Playbook

Use this guide whenever an admin or student reports a problem. Before escalating or guessing, always check **Admin → Settings → System Health & Diagnostics** and copy the diagnostic report (it contains zero secrets).

---

## 1. First-Response Triage Checklist

1. Open **`/admin/settings`** and click **Run Health Check** (calls `GET /api/admin/health`).
2. Look at the top status badge:
   - **`degraded`**: A database table error occurred or the private `documents` Storage bucket is unreachable.
   - **`warning`**: At least one SQL migration is missing, a PayWay transaction is stuck, or no JSON backup has been downloaded in over 7 days.
   - **`healthy`**: Database tables, Storage, and scheduled backup window are in good shape.
3. Click **Copy Support Report** on `/admin/settings` (or **Copy Diagnostic Info** if the user hit an error screen showing an `ERR-YYYYMMDD-XXXX` code).

---

## 2. Login, Approvals & Access Issues

| Symptom | Cause | Resolution |
|---|---|---|
| User stays on `/pending` after Telegram login | Account still has `status = 'pending'` | Admin goes to `/admin/approvals` → **Approve Student** (or **Approve Admin**) |
| User gets redirected to `/403` | Account was rejected (`status = 'rejected'`) | Admin goes to `/admin/approvals` → All Telegram Users → click **Approve** |
| First admin wasn't auto-approved | `NUXT_INITIAL_ADMIN_TELEGRAM_ID` did not match numeric Telegram ID or another admin already exists | Verify ID with [@userinfobot](https://t.me/userinfobot) and update secret or promote in Supabase `app_users` once |
| Student gets `403` when applying to a class | Student record is marked **Inactive** (`active = false`) | Admin opens `/admin/students/[id]` and clicks **Activate** |
| Telegram callback fails locally on `localhost:3000` | `@BotFather` OIDC Allowed URLs requires exact registered HTTPS domain | Deploy to `workers.dev` or custom domain with matching `NUXT_APP_URL` and BotFather Allowed URLs |

---

## 3. ABA PayWay, Payments & Receipts

| Symptom | Cause | Resolution |
|---|---|---|
| **Pay with ABA PayWay** button doesn't appear | Server missing `NUXT_ABA_PAYWAY_MERCHANT_ID` / `NUXT_ABA_PAYWAY_API_KEY`, or remaining balance is `$0` | Check `/admin/settings` → System Health (`ABA PayWay: sandbox` or `live`). Confirm student is enrolled and invoice has `remaining > 0` |
| Student paid on ABA Mobile, dialog still says Waiting | Webhook hasn't reached `/api/payments/payway/webhook` yet (or sandbox delayed) | Student clicks **I've Paid — Verify** in the dialog (`GET /api/student/payway/status` verifies directly with ABA `check-transaction-2` and settles idempotently) |
| Student sees `approved` in PayWay logs without receipt | Interrupted settlement (`stuckPayWayTransactions` in System Health) | Ask student to reopen the PayWay dialog or trigger `/api/student/payway/status?tranId=<TRAN_ID>` — settlement recovers cleanly |
| Teacher sees `409 Conflict` clearing a payment | Payment was verified via ABA PayWay (`status = 'approved'`) | Re-confirm via the **Clear Payment Record?** dialog, which warns about the PayWay reference and sends `?force=1` intentionally |
| Printed receipt looks blank or gray in dark mode | Old cached CSS before print-palette fix | Hard-refresh browser (`⌘⇧R` / `Ctrl+Shift+R`) or use **Download PDF** / **Save Image** |

---

## 4. Study Library, Uploads & Downloads

| Symptom | Cause | Resolution |
|---|---|---|
| Upload rejected (`400`) for PDF or image | Disallowed file extension or disguised HTML/SVG content | Check extension against safe allowlist (`.pdf`, `.png`, `.jpg`, `.docx`, `.xlsx`, `.pptx`, `.txt`, `.csv`) and ensure real file content matches |
| File exceeds size limit (`413`) | Document > 20 MB or logo/KHQR image > 2 MB | Compress PDF/images before uploading |
| Student sees folder but not a specific file inside | File is in another Grade/Class scope or `is_public = false` | Edit the file or parent folder in `/admin/documents` to assign matching Grade/Class or toggle **Public** |
| `documents` bucket error in System Health | Missing `documents` Storage bucket or invalid `NUXT_SUPABASE_SERVICE_ROLE_KEY` | Verify private `documents` bucket exists in Supabase Storage and Worker secret matches Project API settings |

---

## 5. Live Sync, Backups & Exports

| Symptom | Cause | Resolution |
|---|---|---|
| Admin or student page didn't refresh automatically | Network WebSocket blocked (e.g. strict school firewall) | App automatically switches to `/api/live/pulse` polling every 5 seconds; check **Live Sync** status under System Health (`live` vs `offline`) |
| `Verify File` reports checksum mismatch on a backup `.json` | JSON file was manually edited or truncated after export | Export a fresh JSON backup from `/admin/settings` and re-verify (untampered backups always match SHA-256) |
| Excel (`.xlsx`) warning on old spreadsheet tool | Unlikely after XML control-char sanitizer | Confirm you are on latest deployment (`1830fca`+); copy any exact error message + date range filter used |
