# 3-Minute English Competition Demo Walkthrough

**Entry URL**: `/competition` (or `/demo`) — **No login, no registration, no admin access, and no real payments.**  
**Workspace**: Private cookie-scoped synthetic campus workspace (`Palm Tea`, `Grove Kitchen`, `Snack Lab`), isolated per browser session. Every price, discount, stock check, and replan is computed live by the production planning and pricing engine (`engine.mjs`, `optimizer.mjs`, `task-planner.mjs`, `demo-scenario.mjs`, `replanner.mjs`).

---

## 0:00 – 0:25 · Opening & Private Synthetic Workspace
- Open `/competition` directly (no account creation or real personal details).
- Point out the top banner: **Synthetic data · No real purchases or payments** and **Scenario 1 · XMUM 2026**.
- Show the initial **Open groups** panel: Emma is waiting for `1 × Milk Tea` at `Palm Tea` (`18:30`, `Library Plaza`).
- Key message: *"Every judge gets a private synthetic workspace. Nothing here touches production orders, exposes admin controls, or shares state across browsers."*

## 0:25 – 0:55 · Structured Request, Hard Constraints & Rejected Strategies
- In the **Order assistant** input (as **Alex**), type:
  `One Milk Tea at 18:30, no later than 18:45, under RM12`
- Show the engine-computed quote card: **Join Emma · RM 6.50** (saving **RM 3.00** vs solo RM 9.50 via `Free delivery from RM12`), and note that `19:00` slots are automatically excluded by the `18:45` cutoff.
- Now add a strategy refusal:
  `No add-ons and no store changes`
- Show the **Current requirements** panel: `Budget ≤ RM 12.00`, `By 18:45`, `No add-ons`, and `No store changes` are all preserved as structured constraints.

## 0:55 – 1:35 · Live Disruption #1: Partner Leaves → Automatic Replanning
- Click to expand the collapsible **Scenario Controls** panel.
- Click **Partner leaves** (targeting Emma's waiting request).
- Highlight what happens immediately without any hardcoded reply:
  1. Emma's synthetic request is withdrawn from the live demo board (`demo-scenario.mjs`).
  2. The old **RM 6.50** join quote is invalidated server-side (any attempt to submit it is blocked with HTTP `409`).
  3. The **Plan update** card renders all six structured sections:
     - **What happened**: Partner left the group, triggering automatic replanning.
     - **Previous plan**: Join group · Palm Tea · Milk Tea · `18:30` · **RM 6.50** (Save RM 3.00).
     - **New plan**: Start group (Waiting for partners) · Palm Tea · Milk Tea · `18:30` · **RM 9.50**.
     - **What stayed the same**: Store (`Palm Tea`), Product (`Milk Tea`), Budget (`RM 12.00`), Cutoff (`By 18:45`), `No add-ons`, `No store changes`.
     - **What changed**: Total cost `RM 6.50 → RM 9.50`, Savings `RM 3.00 → RM 0.00`, Match status `Joining an existing group → Waiting for partners`.
     - **Next action**: Explicit button (**Publish this new order**) — confirm **My orders** still says `No orders yet.` (the agent **never** auto-places an order).

## 1:35 – 2:10 · Live Disruption #2: New Partner Arrives & Product Sold Out
- Click **New partner arrives** (at `Palm Tea`, `Milk Tea`, `18:30`).
  - The planner detects the new real waiting partner and replans back to **Join group · RM 6.50** (saving RM 3.00), again waiting for explicit user confirmation.
- Click **Product sold out** (`Palm Tea` · `Milk Tea`).
  - Real synthetic stock drops to `0` in **Explore the menu**.
  - The old Milk Tea quote is invalidated (`409` if replayed).
  - Because `No store changes` and `No add-ons` are preserved, the engine replans within `Palm Tea` to an available drink (**Lemon Tea**), computing the exact new price live and showing `Product: Milk Tea → Lemon Tea` in **What changed**.

## 2:10 – 2:40 · Honest No-Solution Explanation & Promotion/Price Impact
- Click **Reset scenario** to restore the clean starting catalog (`stock: 12`, Emma waiting).
- Enter a tight constraint:
  `One Milk Tea at 18:30 under RM7` followed by `No add-ons and no store changes`.
- Trigger **Partner leaves** (or **Promotion expires** / **Price increases**).
- Show the **No matching plan** state:
  - **New plan** explicitly reports no valid option instead of hallucinating or silently relaxing the user's rules.
  - The explanation names the exact preserved blockers (`budget limit RM 7.00`, `no add-ons`, `no store changes`).
  - Zero orders are created.

## 2:40 – 3:00 · Explicit Confirmation, Idempotency & Multi-Judge Isolation
- Click **Reset scenario** (one-click clean state for the next judge).
- Optional closing proof: show that firing the same event twice is ignored idempotently (`This event was already applied.` — no duplicate replan card), and open a second private browser window to show two judges running different disruptions side-by-side with zero cross-contamination.
- Key closing line: *"Every event mutates real synthetic state, invalidates stale quotes, preserves user refusals, explains unsolvable constraints honestly, and waits for human confirmation before any order is placed."*
