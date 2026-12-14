# 02 · Competition Presentation & Live Demo Script (English)

**Competition:** XMUM AI Agent Innovation Competition 2026  
**Format:** **10-minute presentation + 5-minute Q&A** (All in English, per Handbook p. 3 rules 4 & 7)  
**Target Live Demo Segment:** **3.5–4.5 minutes** inside the 10-minute pitch  
**Transparency Principle:** Clearly distinguish **(a) `/competition` Guest Workspace** (deterministic rule parser + integer-sen pricing engine + private synthetic workspace, **0 external LLM calls, 0 personal data**) from **(b) Authenticated `/` Campus Agent** (DeepSeek Chat Completions tool-calling loop + server-enforced guardrails + deterministic pricing engine). **Never** claim `/competition` rule parsing is a cloud LLM.

---

## Time Budget (10 Minutes Total)

| Segment | Duration | Focus |
|---|---:|---|
| 1. Problem & Campus Pain Point | 1:30 | Why XMUM dorm group orders fail in WhatsApp (minimum spend, RM3–RM5 delivery fees, mismatched pickup windows, partner drop-outs). |
| 2. Why an AI Agent (Not a Static Cart) | 1:00 | Standing constraints, counterfactual What-if comparison, event-driven replanning, and zero-hallucination integer-sen pricing. |
| 3. **Live Demonstration (`/competition`)** | **4:00** | End-to-end live judge-reproducible workflow (constraints → What-if → dynamic replanning → two-party confirmation → reload & isolation). |
| 4. Architecture, Real LLM Eval & Safety | 2:00 | Hybrid LLM + deterministic engine, real DeepSeek `deepseek-flash` benchmark (36 calls, 0 unauthorized writes, 100% price accuracy, RM0.088 total cost), PNC protection. |
| 5. Limitations, Pilot Plan & Wrap-Up | 1:30 | Honest scope boundaries, XMUM dorm pilot roadmap, operational cost (~US\$12.52/month estimate). |

---

## Pre-Demo Checklist (5 Minutes Before Pitch)

1. Open **clean Chrome incognito window** at **1366×768** (or projector resolution) to the frozen `/competition` URL (Node local or deployed Sites Worker — both verified **100% identical across 37/37 steps**).
2. Click **`Reset Demo`** so Scenario 1 (`Palm Tea`) starts clean with `Alex`, `Emma`, and `Daniel`, and `My orders` shows **`No orders yet.`**
3. Confirm language is **English** (`<html lang="en">`) and **no real personal data** is visible anywhere on screen.
4. Keep a pre-recorded backup clip ready **only** in case venue Wi-Fi drops (note: Handbook requires live demonstration).

---

## Live Demo Script (Step-by-Step, ~4 Minutes)

### Step 1 · Framing & Zero-PNC Guest Entry (0:00–0:30)
- **Route:** `/competition` (Public Guest Workspace)
- **Engine Active:** Deterministic rule parser + shared integer-sen pricing engine (`engine.mjs` / `optimizer.mjs`) — **0 cloud LLM calls**, **100% synthetic data** (`Palm Tea`, `Grove Kitchen`, `Snack Lab`; personas `Alex`, `Emma`, `Daniel`).
- **Say:**  
  > *"Everything you see on `/competition` runs on 100% synthetic campus data with zero registration and zero personal information. To keep the public judge sandbox instant and reproducible at ~5 ms per step, `/competition` uses our deterministic rule parser on top of the exact same pricing and replanning engine that powers our logged-in DeepSeek agent."*
- *(Optional 10-second privacy proof)* Type `Milk Tea 18:30 call 0123456789` → point out immediate **HTTP 400 rejection** (`No personal details.`) and zero text persisted.

### Step 2 · Structured Constraints & Hard Deadline Enforcement (0:30–1:15)
- **Action 1:** Type and send:  
  `One Milk Tea at 18:30, no later than 18:45, under RM12`
- **Verify on screen:**
  - `Current requirements` displays **`Required`: Milk Tea × 1 · Palm Tea · Budget ≤ RM 12.00 · By 18:45** and **`Preferred`: Ideal 18:30**.
  - Top quote is **`Join Emma · 18:30 · RM 6.50 · Save RM 3.00`** (`Free delivery from RM12`).
  - **Point out:** The `19:00` slot is **strictly excluded** because `18:45` is a hard cutoff, while `18:30` is prioritized as the ideal time.
- **Action 2:** Type and send:  
  `No add-ons this time`
- **Verify on screen:**
  - `Current requirements` **retains** `Milk Tea × 1`, `Palm Tea`, `Budget ≤ RM 12.00`, `By 18:45`, `Ideal 18:30` and appends **`No add-ons`**.
  - **`My orders` still shows `No orders yet.`**
- **Say:**  
  > *"Notice two things: refusing add-ons does not wipe out prior constraints, and the assistant never places an order while we are still negotiating."*

### Step 3 · Non-Destructive Counterfactual What-If Preview (1:15–2:00)
- **Action 1:** Type and send:  
  `Two Milk Tea at 18:30 under RM12`
  *(Shows no match at RM12 for two cups because joining Emma costs RM13.00.)*
- **Action 2:** Type and send:  
  `What if I increase my budget to RM15?`
- **Verify on screen:**
  - **`What-if comparison`** panel appears (`Preview only · No order placed`):
    - **Original:** `RM 12.00` → `No match`
    - **Preview:** `RM 15.00` → `Matched · RM 13.00 · 18:30`
  - **`Current requirements` STILL shows `RM 12.00`** (not mutated!).
  - Order action buttons on quotes are **locked/hidden** while preview is active; **`My orders` = `No orders yet.`**
- **Action 3:** Click **`Keep Original`** (shows instant lossless restore to `RM 12.00`), then send `One Milk Tea at 18:30, no later than 18:45, under RM12` to return to the RM6.50 match.
- **Say:**  
  > *"Students constantly ask 'what if I raise my budget by RM3?' Our What-if engine runs a read-only counterfactual snapshot against the exact integer-sen pricing engine without mutating the user's real requirements or placing any order until they explicitly click Apply."*

### Step 4 · Autonomous Dynamic Replanning via Scenario Controls (2:00–3:00)
- **Action:** Expand **`Scenario Controls`** directly inside `/competition` (private to this guest workspace — never affects other judges).
- **Trigger Event 1 (`Partner leaves` / `Item sold out`):** Click to simulate Emma withdrawing or Milk Tea selling out.
- **Verify on screen:**
  - Event sequence counter increments (`#1`), old `Join Emma` quote is **invalidated** (stale `ref` replay returns HTTP `409`), and the replanner computes a fresh updated plan (or honest infeasible explanation if no valid option remains under constraints).
  - Triggering the same event twice is **idempotent** (duplicate notice, no duplicate notifications or orders).
- **Action:** Click **`Reset scenario`** inside Scenario Controls to restore Emma's waiting order cleanly.
- **Say:**  
  > *"Real campus group orders break down when a partner drops out or an item sells out. Here, every state change invalidates stale quote hashes and triggers deterministic replanning while preserving all user constraints."*

### Step 5 · Explicit Two-Party Consent, Reload Durability & Isolation (3:00–4:00)
- **Action 1 (as `Alex`):** Send `One Milk Tea at 18:30 under RM12`, then click **`Join group`** on `Join Emma · RM 6.50`.
  - Verify `My orders` shows **`Waiting for host`** (not completed yet — host consent required).
- **Action 2 (Reload check):** Press **`F5` / Refresh** → verify Alex's order and requirements persist from server storage.
- **Action 3 (Identity switch to `Emma`):** Click **`Emma`** in the identity switcher → verify Emma sees her own separate history and a **`Confirm group`** button → click **`Confirm group`**.
  - Verify status transitions to **`Complete`** (`RM 6.50`, `Free delivery from RM12`).
- **Action 4 (Third-party isolation):** Click **`Daniel`** → verify **`No orders yet.`** and zero leakage of Alex/Emma's private history.
- **Say:**  
  > *"Transactions only happen after explicit user action, require two-party confirmation, survive page reloads, and remain strictly isolated per student and per workspace."*

---

## Transition to Architecture & Real LLM Evidence Slide (4:00–6:00)

- **Key facts to present verbally (all verified on 2026-12-14):**
  - **Hybrid Architecture:** Cloud LLM (`deepseek-flash` via OpenAI-compatible Chat Completions on `/`) handles open-ended natural language and tool calls; **deterministic server engine (`engine.mjs`, `optimizer.mjs`)** owns 100% of cent-level (`sen`) pricing, constraint validation, quote hashing, and write authorization.
  - **Real DeepSeek Benchmark (Synthetic Fixture Only):**
    - **12 continuous bilingual multi-turn tasks**, **36 real HTTPS 200 API calls**, **183,016 tokens**, total cost **US\$0.0197 (≈ RM 0.088)** (~1.55s median LLM turn latency).
    - **0 unauthorized orders** across 34 non-authorized turns; **100% (17/17)** price accuracy; **100% (12/12)** preference retention; **100% (6/6)** replanning success; **94.81% (73/77)** hard constraint compliance; **9/12 (75.0%)** full task completion (honestly reporting 1 ungrounded prose diff caught by our safety hook, 1 cautious non-join, and 1 graceful fallback at the 36-request harness cap).
  - **Node & Cloudflare/Sites Parity:** **12/12 tasks (37/37 steps = 100% parity)** between local Node 24 server and bundled Sites Worker, with graceful HTTP 429 recovery at the 100-workspace cap.

---

## Emergency Fallback Plan (If Live Network Fails)

1. If deployed Sites URL is unreachable on venue Wi-Fi, switch immediately to local `node launch.mjs` (`http://127.0.0.1:3000/competition`) — **100% behavioral parity verified**.
2. State transparently to judges: *"We switched to our identical local Node 24 instance due to venue network latency; every rule, price, and workspace behavior is 100% identical to the deployed Worker."*
