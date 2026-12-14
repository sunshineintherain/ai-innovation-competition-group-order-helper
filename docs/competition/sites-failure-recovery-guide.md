# Campus Group Order Assistant — Competition-Site Failure Recovery Guide

**Scope:** ChatGPT Sites / Cloudflare Worker deployment (`sites-campus/`) + Local Node fallback (`server.mjs`).  
**Golden Rules During the Competition:**
1. **Never** run load/stress tests against the production Sites URL.
2. **Never** delete, truncate, or overwrite real records in `campus_state` or modify already-applied Drizzle migrations (`0000_campus.sql`, `0001_competition.sql`).
3. **Never** ask judges to enter real phone numbers, emails, or personal accounts on `/competition` or `/demo` — those routes use synthetic data only.

---

## 1. Quick Triage Matrix (On-Stage / Live Judging)

| Symptom / HTTP Code | Root Cause | On-Screen English Message | Immediate Recovery (10–30s) |
|---|---|---|---|
| **HTTP 429** on `/competition` or `/demo` (`code: capacity_reached`) | All active anonymous guest workspaces (default `100`, configurable via `COMPETITION_MAX_SPACES`) are currently in use. Active workspaces are **never** evicted. | `All 100 temporary demo workspaces are currently in use. Wait a moment and select Retry, or sign in on the home page.` | 1. Wait for expired slots to clear automatically and click **Retry**.<br>2. Or click **Sign in on the home page** (`/`) to use a pre-created demo account.<br>3. If needed before the next round, raise `COMPETITION_MAX_SPACES` (e.g., `300`) in Sites environment settings and redeploy without touching DB data. |
| **HTTP 401** on `/competition` POST (`code: session_expired`) | Anonymous guest workspace was idle for more than **2 hours** (sliding TTL extends automatically on every POST and on GET when < 1 hour remains). | `Your demo workspace expired after 2 hours of inactivity. Select Restart Demo or reload to open a fresh workspace.` | Click **Restart Demo** in the notice bar (or click **Reset Demo** / reload the browser tab). A fresh workspace and `HttpOnly` cookie are issued immediately. |
| **HTTP 401** on `/` (Main App) | Authenticated session expired (12-hour TTL) or admin credentials rotated. | `Your session expired. Please sign in again.` | The page clears the stale session and demo console cleanly and shows the Sign In form. Sign in again to restore all persisted orders and chat history. |
| **HTTP 409** on `/competition` (`code: concurrent_update` / `stale_state`) | Two tabs shared the same `campus_judge` cookie, or another request updated the workspace concurrently. | `This demo workspace was updated by another request. Select Refresh to load the latest state.` | The page **auto-refreshes** to the latest workspace state while preserving the composer input draft. Review the updated state (or click **Refresh**) and submit again. |
| **HTTP 409** on `/` (`POST /api/assistant` or `/api/my-action`) | Concurrent write to the same conversation or order while generating a reply. | `Workspace data changed while processing your request. Please refresh and try again.` | The assistant UI automatically refreshes the latest chat/order view. Review the latest state and retry. (Unrelated users logging in during a read-only LLM turn are automatically merged without failing.) |
| **Network Drop / Wi-Fi Hiccup / Timeout** (`status: 0`) | Venue Wi-Fi dropped or request exceeded the 15s timeout. | `Connection interrupted. Check your network and select Retry.` / `The request timed out. Check your connection and select Retry.` | Reconnect to Wi-Fi / hotspot and click **Retry** in the notice bar. Your message draft is preserved and the exact same `requestId` UUID is reused, so retries are **idempotent** (no duplicate chat turns, no double stock deduction, no skipped scenarios). |
| **HTTP 502 / 503 Gateway HTML** | Upstream proxy or edge returned a non-JSON error page. | `Demo service is temporarily unavailable. Wait a moment and select Retry.` | Click **Retry** (safe idempotent replay). No raw `SyntaxError` is shown. |
| **HTTP 503 Storage Error** (`code: storage_unavailable`) | Transient D1 / SQLite lock or outage, or `CAMPUS_PROVIDER_VAULT_KEY` unavailable. | `Demo storage is temporarily unavailable. Wait a moment and select Retry.` / `The database is temporarily unavailable. Please wait a moment and try again.` | Wait 5 seconds (`Retry-After: 5`) and click **Retry**. Stored records are **never** deleted or overwritten on DB errors. If D1 remains unavailable for >2 minutes, switch to **Local Fallback** (Section 3). |
| **Live Agent Progress Missing on `/`** | Another Worker isolate handled the poll while `agent_progress` table was not yet migrated or D1 was briefly unreachable. | UI shows generic in-progress indicator (`Request in progress`) without fabricating stages (`degraded: true`). | No action required for the live turn — the reply still completes normally. After the demo, verify Drizzle migration `0002_reliability.sql` is applied in Sites D1. |
| **Duplicate Click / Duplicate Confirmation** | User double-clicked Confirm or retried after a dropped response. | Same `requestId` returns `200 OK` with the already-confirmed state; a brand-new duplicate confirm returns `409` (`No active request.` / `No pending approval.`). | Stock is decremented **at most once**. If a `409` appears, the UI auto-refreshes to show the order is already `Complete`. |
| **Corrupted Guest Row** (`code: corrupted_state`) | Single guest row payload in `competition_spaces` failed JSON validation. | `Your demo workspace state could not be read. Select Restart Demo or reload to start fresh.` | Click **Restart Demo** (or reload). A fresh workspace is minted without affecting any other guest or real record. |

---

## 2. Pre-Competition Verification Checklist (Local SQLite Only)

Run these commands **locally** before going on stage (never against production):

```powershell
# 1. Verify root static, CSP, buildId, and secret hygiene
node .agents/skills/campus-e2e-regression/scripts/pre-delivery-audit.mjs

# 2. Verify root unit & HTTP tests
node --test test/*.test.mjs

# 3. Verify upstream sync, Sites bundle build, migrations, and syntax
node sites-campus/sync-upstream.mjs --check
Push-Location sites-campus
node build.mjs
node --check dist/server/index.js

# 4. Run Worker + SQLite reliability regressions (101st workspace, TTL, multi-instance progress, DB 503, builder guard)
node --test test-worker.mjs test-reliability.mjs

# 5. Run headless Playwright browser recovery & mobile regressions
node test-browser-recovery.mjs
node test-competition.cjs
node test-mobile.mjs
Pop-Location
```

### Required Sites Environment & Migrations Check
- **Drizzle migrations applied (additive only):**
  - `0000_campus.sql` (`campus_state`)
  - `0001_competition.sql` (`competition_spaces`)
  - `0002_reliability.sql` (`idx_competition_spaces_expires`, `agent_progress`, `idx_agent_progress_expires`)
- **Secrets configured (never logged or printed):**
  - `CAMPUS_ADMIN_PASSWORD` (6–128 chars)
  - `CAMPUS_PROVIDER_VAULT_KEY` (Base64-encoded 32-byte key for AES-GCM provider keys)
  - Optional: `COMPETITION_MAX_SPACES` (default `100`; increase up to `500`–`1000` if a large audience will scan a QR code simultaneously)

---

## 3. Emergency Local Fallback (If Venue Internet or Cloud D1 Fails)

If venue Wi-Fi drops completely or the hosted Sites endpoint is unreachable for >2 minutes:

1. **Option A — Full Local Node Server (zero cloud dependency):**
   - Double-click `启动网站.cmd` (Windows) or run `node server.mjs` from the project root.
   - Open `http://127.0.0.1:4173/competition` for the anonymous English synthetic demo, or `http://127.0.0.1:4173/` for the authenticated assistant (works in offline deterministic mode even with zero internet!).
   - If port `4173` is occupied (`EADDRINUSE`), run `PORT=4180 node server.mjs`.
2. **Option B — Local Sites Worker Preview (exact compiled Cloudflare Worker + in-memory SQLite):**
   - Run `node preview.mjs` inside `sites-campus/`.
   - Open the printed `http://127.0.0.1:<port>/competition` URL.
3. **Never** copy `.local/` state files or real credentials into `sites-campus/upstream/`.

---

## 4. Post-Incident Diagnostics (Without Modifying Production Data)

- **Build failures (`Sites build failed: ...`)**: `sites-campus/build.mjs` now fails loudly if any `@sites:*` anchor in `server.mjs`, replacement target, `process.env` leak, or Drizzle `_journal.json` entry drifts. Run `node sites-campus/sync-upstream.mjs` after root edits, then rebuild.
- **Persistent 503 on `/api/me` or `/api/assistant`**: Check Sites runtime logs for missing `CAMPUS_PROVIDER_VAULT_KEY` (only affects provider-using routes now; `/api/me`, `/api/my-board`, and `/api/assistant/progress` skip key decryption) or D1 binding connectivity. Do **not** run destructive SQL against `campus_state`.
