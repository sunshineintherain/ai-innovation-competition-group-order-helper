# 03 · Known Limitations & Risk Register

**Snapshot Verified:** `c3e973cf58e2499625009b3b19e5e4bb2a905f98e64cd377a47baf2ced4255d9` (2026-12-14)  
All limitations below are directly verified from fresh automated tests, adversarial audits, real DeepSeek evaluation, and codebase inspection.

---

## 1. P0 Submission-Blocking Limitations (Must Resolve Before 16 Dec 2026)

| ID | Area | Verified Limitation | Exact Evidence / Location | Recommended Fix |
|---|---|---|---|---|
| **L-01** | Presentation Materials | Slide deck (`Campus Group Order Assistant.pptx`), `public/slides.html`, and `Presenter Guide.md` are **19 days obsolete (2026-11-25)** and describe the deprecated Demo Café / Aster / Birch prototype. | `presentation/deck/Campus Group Order Assistant.pptx`, `presentation/Presenter Guide.md:5` | Rebuild `.pptx` and `Presenter Guide.md` using Dec 14 verified architecture, real DeepSeek metrics, and `02_Competition_Demo_Script.md`. |
| **L-02** | Handbook English-Only Rule | Root homepage `/` defaults to Chinese (`<html lang="zh-CN">`, `校园拼单`), `README.md` and `VALIDATION.md` are predominantly Chinese, and unauthenticated API errors return `请先登录。`. | `public/home.html:2`, `public/home.mjs`, `server.mjs:557`, `README.md` | Default `/` to English (`lang="en"`), translate `README.md` / `VALIDATION.md` (or provide English submission README), and localize 401 errors. |
| **L-03** | Repo & Sites Sync Drift | ~20 uncommitted working-tree files in root repo; `sites-campus/sync-upstream.mjs --check` fails on `test/browser-competition-replan.cjs` (`1/112` drifted). | `sites-campus/sync-upstream.mjs:38`, `git status` | Commit settled changes, run `node sync-upstream.mjs && node build.mjs` in `sites-campus`, re-test, deploy, and freeze before submitting URL. |
| **L-04** | Disclosure Accuracy | `DISCLOSURE.md` (2026-11-29) cites `"GPT-6-based development agent"` and omits Dec 13–14 modules, DeepSeek `deepseek-flash` real-model eval, and Sites/Cloudflare deployment. | `DISCLOSURE.md:5,14-16` | Rewrite `DISCLOSURE.md` in clean English listing every actual tool, model, runtime, and synthetic-data boundary. |

---

## 2. P1 Technical, Security & UX Limitations

| ID | Area | Verified Limitation | Exact Evidence / Location | Mitigation / Status |
|---|---|---|---|---|
| **L-05** | Defense-in-Depth Write Guardrail (`natural-assistant.mjs`) | Deterministic `nonCommit` pre-check catches Chinese hesitation (`先别下`, `我再想想`) and `What if`, **but misses English hesitation phrases** (`"Let me think about it."`, `"Hold on, let me ask my roommate."`, `"Don't place the order yet."`, `"How much would it cost"`) and Chinese questions containing `"帮我"`. Blocked in normal runs by `authorize()`, but would allow writes if `authorize()` fails open. | `scratch/subagent-c/audit-pricing-and-auth.jsonl` (`auth_natural_det`: 5/33 bypassed when `authorize` forced true) | Expand deterministic `nonCommit` regex in `natural-assistant.mjs` to cover English hesitation/inquiry/negation patterns and strip `"帮我"` override when `?`/`多少钱`/`看看` is present. |
| **L-06** | Reply Redaction & Ungrounded Amount Handling (`natural-assistant.mjs`) | `beforeReplyCommit` redacts `+60...`, `01...`, and `https://...`, **but misses bare `60123456789` (no `+`), `wa.me/...`, and `www....`**. Also detects ungrounded LLM prose amounts (e.g., real DeepSeek `RM0.75` in `R-EN-03`) in trace without stripping/retrying them from the user-visible reply. | `scratch/subagent-c/audit-pricing-and-auth.jsonl`, `scratch/subagent-b/eval-formal-real-results.jsonl` (`R-EN-03`) | Extend redaction regex to cover `60\d{8,10}`, `wa\.me/\S+`, `www\.\S+`; add automatic strip/rephrase or retry when `ungroundedAmounts.length > 0`. |
| **L-07** | Infeasible Solo `saving` Display (`optimizer.mjs` / `competition-core.mjs`) | When a solo order is below `minimumSubtotal` (`soloFeasible: false`, e.g., Grove Kitchen RM12 vs RM18 min; Snack Lab RM5 vs RM10 min), `optimizer.mjs:176` still computes `saving > 0` and `/competition` displays `Save RM4.50` / `Save RM2.00`. | `optimizer.mjs:176`, `competition-core.mjs`, `audit-pricing-and-auth.jsonl` (5 samples) | Gate `saving` on `soloFeasible` (set `saving: null` when solo is infeasible, matching `engine.mjs:247` and `natural-assistant.mjs:213`). |
| **L-08** | Guest Demo vs Logged-In Agent Boundary | `/competition` uses deterministic rule parsing (not an LLM) so it is fast (~5ms), free, and immune to prompt injection, **but** cannot understand arbitrary free-form conversational phrasing outside its rule grammar (e.g., `"如果预算提到15元呢？"` missed What-if preview in `ZH-04`; bare closed times `23:30` / `18:30` fall back to open slots as soft ideal times in `EN-06`/`ZH-06`). | `scratch/subagent-c/eval-competition-demo.jsonl` (11/14 tasks) | Disclose this architectural split transparently to judges; add `"如果.*预算"` / `"提到"` patterns to ZH What-if parser. |
| **L-09** | Real LLM Stochasticity | Under real `deepseek-flash` (12 tasks), 1 task (`R-ZH-05`) asked confirmation instead of calling `join_group` after sold-out replanning (safe-side conservatism, 0 unauthorized writes), and 1 task (`R-EN-03`) mentally subtracted `RM4.75 - RM4.00 = RM0.75` in prose. | `scratch/subagent-b/eval-formal-real-results.jsonl` (9/12 pass; 10/11 excl. 36-req cap) | Keep deterministic engine as single source of truth for prices & writes; add prose ungrounded-amount guard. |
| **L-10** | Production `/` WhatsApp Registration & Plaintext `.local/board.json` | Main `/` account registration requires a WhatsApp phone number (`input[name=whatsapp]`) and local Node mode stores state + API keys in `.local/board.json` (while Sites D1 encrypts API keys via `CAMPUS_PROVIDER_VAULT_KEY`). | `public/home.mjs:129`, `README.md:96`, `sites-campus/README.md:17` | Never register real phone numbers during demo; never bundle `.local/` in submissions; for campus pilot, migrate to XMUM SSO + PDPA consent + encrypted storage. |

---

## 3. P2 Minor Engineering & Operational Limitations

| ID | Area | Verified Limitation | Exact Evidence |
|---|---|---|---|
| **L-11** | Browser Test Portability & Console Noise | `test/browser-scenario.cjs:22-28` omits bundled Playwright fallback (requires `NODE_PATH`); `/favicon.ico` is missing from `server.mjs:282` `staticFiles` and returns HTTP `401` on every page load; `test/launcher.test.mjs` 5th subtest hangs during Windows sandbox child-process cleanup. | Subagent A report, `server.mjs:282`, `task-70` log |
| **L-12** | Multi-Instance Progress Visibility (Sites Worker) | Live decision-stage progress in `sites-campus/worker.mjs` is stored in-memory per Worker isolate (best-effort across isolates); gracefully degrades without breaking state or transactions. | `sites-campus/README.md:28` |
| **L-13** | Scale & Capacity Bounds | Public guest demo caps concurrent active workspaces at **100** (2-hour TTL; 101st guest receives clean HTTP `429` with English recovery guidance); single-writer JSON store in local Node mode and 12–30 active-request board caps suit a dorm/campus pilot, not city-scale traffic. | `eval-sites-node-parity.mjs` (`cap101: 429`), `sites/competition-worker.mjs` |
| **L-14** | Unvalidated Real-World Pilot & Catalog Operations | **Zero real XMUM student surveys, real merchant orders, or live Grab/foodpanda API integrations** have been executed yet. All reported savings and test scenarios use synthetic menus and verified public platform fee structures (`evidence-register.md`). Real campus rollout requires merchant menu maintenance, cold-start seeding, and no-show/payment governance. | `docs/competition/research/evidence-register.md` |
| **L-15** | Raw Multi-Planner Unvalidated Stacking | `multi-planner.mjs:93` has an arithmetic mismatch if raw unvalidated merchant JSON sets `stack: true` on a fee-waiver offer; blocked in practice by `validateCatalog()`. | `audit-pricing-and-auth.jsonl` |
