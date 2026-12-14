# 05 · Pre-Submission Verification Checklist

**Competition:** XMUM AI Agent Innovation Competition 2026  
**Submission Deadline:** **16 December 2026** (One-shot submission — **NO amendments, modifications, or resubmissions permitted after submitting**, per Handbook p. 4)  
**Official Form (DO NOT AUTO-SUBMIT):** `https://forms.gle/PuDyBVFuTLAFdotLA`  
**Current Gate Status:** **HOLD** until all 5 **P0 Blockers** below are checked off by the team leader.

---

## 1. P0 Blocking Items (MUST Complete Before Clicking Submit)

- [ ] **P0-1 · Rebuild English Presentation Deck & Presenter Guide**  
  - Replace the obsolete 2026-11-25 `presentation/deck/Campus Group Order Assistant.pptx`, `public/slides.html`, and `presentation/Presenter Guide.md`.  
  - Align slides 100% with the Dec 14 system (`/competition` guest sandbox + `/` DeepSeek agent + What-if + dynamic replanning + real DeepSeek 12-task benchmark + honest `docs/competition/research/` charts).  
  - Verify every slide renders cleanly in PowerPoint/PDF with zero Chinese text and zero PNC data.
- [ ] **P0-2 · English-Only Compliance on All Judge-Facing Surfaces & Docs**  
  - Change `/` (`public/home.html` & `public/home.mjs`) default language from `zh-CN` to **`en`** so a first-time judge never lands on Chinese UI (`校园拼单`).  
  - Ensure unauthenticated API error messages (`server.mjs:557`) and `/favicon.ico` (add to `staticFiles` to eliminate console `401`) are clean and in English.  
  - Provide an English submission `README.md` (and English access instructions for the prototype).
- [ ] **P0-3 · Sync, Rebuild, Commit & Freeze Production Sites Deployment**  
  - Commit all settled Dec 14 working-tree changes (`competition-core.mjs`, `competition-space.mjs`, `competition-replan.mjs`, `public/competition.*`, tests, etc.) to `main`.  
  - In `sites-campus/`, run `node sync-upstream.mjs`, `node sync-upstream.mjs --check` (must exit `0` with **0 drifted files**), `node build.mjs`, `node --test test-worker.mjs`, `node test-competition.cjs`, and `node test-mobile.mjs`.  
  - Deploy the rebuilt Sites bundle, verify the live public `/competition` URL in a clean incognito browser (Desktop + Mobile), and **freeze** the deployment until Qualification Review (17–18 Dec) and Finals (20 Dec) complete.
- [ ] **P0-4 · Update `DISCLOSURE.md` (Handbook p. 3 Rule 8)**  
  - Remove inaccurate `"GPT-6-based development agent"` wording.  
  - Disclose all actual tools, platforms, models (`DeepSeek deepseek-flash`, Node.js 24, Playwright/Chrome, Cloudflare/Sites Worker + D1, development assistants), and clearly separate `/competition` (rule-based parser, 0 LLM calls) vs `/` (DeepSeek tool-calling agent).
- [ ] **P0-5 · Zero PNC & Secret Hygiene Check (Handbook pp. 5–6)**  
  - Verify `.local/board.json`, `.local/board.json.admin`, API keys, and any real WhatsApp numbers are **excluded** from GitHub repo, ZIP packages, slides, and screenshots.  
  - Confirm `/competition` blocks phone/email/WhatsApp/student ID inputs (`6/6` verified) and never asks judges for personal info or admin credentials.

---

## 2. P1 High-Value Engineering Fixes (Strongly Recommended Before Freeze)

- [ ] **P1-1 · Harden Deterministic Guardrails (`natural-assistant.mjs`)**  
  - Add English hesitation/inquiry/negation patterns (`let me think`, `ask my roommate`, `don't place`, `how much`) to `nonCommit` and prevent `"帮我"` from overriding question phrases.  
  - Extend `beforeReplyCommit` redaction to catch bare `6012...`, `wa.me/...`, and `www....`; strip or retry replies when `ungroundedAmounts.length > 0`.
- [ ] **P1-2 · Fix Infeasible Solo `saving` Display (`optimizer.mjs:176`)**  
  - Set `saving: null` whenever `soloFeasible === false` (consistent with `engine.mjs:247` and `natural-assistant.mjs:213`).
- [ ] **P1-3 · Fix `test/browser-scenario.cjs` Playwright Fallback & ZH What-if Phrasing**  
  - Add bundled runtime `node_modules` fallback to `test/browser-scenario.cjs:22-28` so all 12/12 Node browser scripts pass without manually setting `NODE_PATH`.  
  - Add `"如果.*预算"` / `"提到"` pattern support for Chinese What-if in `competition-core.mjs` (`ZH-04`).

---

## 3. Final Re-Verification Commands (Run After Freeze)

Run from `d:\ai innovation competition` and archive outputs:
1. `node .agents/skills/campus-e2e-regression/scripts/pre-delivery-audit.mjs` → **PASS (exit 0)**
2. `node .agents/skills/campus-agent-eval/scripts/evaluate-agent-quality.mjs` → **5 / 5 PASS**
3. `node --test test/*.test.mjs` → **0 fail, 0 skipped**
4. `CAMPUS_BROWSER_HEADLESS=1 CAMPUS_BROWSER_REAL_MODEL=0` across all `test/browser*.cjs` → **12 / 12 PASS**
5. In `sites-campus/`: `node sync-upstream.mjs --check` → **0 drift**, `node --test test-worker.mjs` → **4 / 4 PASS**, `node test-competition.cjs` & `node test-mobile.mjs` → **PASS**
6. Clean incognito browser check of the live submitted `/competition` URL (Desktop 1366px + Mobile 375px): verify English default, `Reset Demo`, What-if, Scenario Controls, two-party confirm, reload, and `0` console errors.

---

## 4. Competition Logistics & Post-Submission Milestones

- [ ] **Eligibility & Team Details (Handbook p. 3):** 1–6 XMUM undergraduate/postgraduate students, each student in only 1 project, team leader must attend onsite finals on **20 December 2026**.
- [ ] **Required Upload Materials (Handbook p. 4):**
  1. English **Presentation Slides** (`.pptx` / `.pdf`)
  2. **AI Agent Prototype** access link & clear English walkthrough instructions (point judges directly to `/competition`!)
  3. Optional English **Project Proposal (Word)**
- [ ] **Manual Final Submission Only:** Team leader reviews all fields in `https://forms.gle/PuDyBVFuTLAFdotLA`, submits **once** before **16 December 2026**, and saves confirmation receipt + git commit hash + deployed Sites version ID.
- [ ] **Qualification Review:** 17–18 December 2026 (shortlist announced **18 December 2026**).
- [ ] **Timed English Rehearsal (before 20 Dec):** Practice 10-minute presentation + 5-minute Q&A using `02_Competition_Demo_Script.md` and `04_Judges_QA.md`.
- [ ] **Optional AI API Reimbursement (Deadline: 29 December 2026, Max RM150/team, Handbook p. 7):**  
  - Email to `innovation@xmu.edu.my` with: (1) Completed Student Claim Form signed by all team members, (2) Official Receipt/Invoice, (3) Proof of Payment, (4) DeepSeek dashboard API Usage Record screenshot.
