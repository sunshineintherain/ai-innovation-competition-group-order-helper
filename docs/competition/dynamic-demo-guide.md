# Dynamic Scenario Simulation & Autonomous Re-planning — 3-minute judge demo

> This guide covers the separate administrator simulation. Use the [guest script](LIVE_DEMO_SCRIPT.md) for judging.
> Everything on screen is produced by the real business engine: the agent never
> invents a price, and it never writes an order without the user's confirmation.

---

## 0. What the judge will see

A participant asks for a milk tea. While they are deciding, **the world changes**
(a partner leaves, an item sells out, a price goes up). The agent notices that its
own plan is no longer valid, invalidates the dead quote, recomputes with the same
hard constraints, and shows a **Plan updated** card with *previous plan → new plan*.
The judge can watch every number move because every number comes from
`engine.mjs` / `optimizer.mjs`.

Nothing is pre-scripted: no event has a canned answer, and no card is swapped for a
stored one. An event mutates the business data, then the normal tools re-run.

---

## 1. Start the demo

```powershell
cd <repo>
$env:CAMPUS_DEMO_MODE='1'      # Competition Demo Mode (on by default; ='0' disables it)
node server.mjs                # prints http://127.0.0.1:<port>
```

* Create the presenter account once: `node create-admin.mjs` (it prints the password).
* Open **two browser tabs**:
  * **Tab A – Presenter**: logged in as `admin`. This tab hosts the *Scenario Controls* console.
  * **Tab B – Participant**: logged in as a normal account (register in the UI).
    This is the chat that the judge reads.

> The live board (`state.members.live`) and the regular demo board are never touched
> by a scenario event. Every event is applied inside one **demo space**, which owns
> its own catalogue, requests, groups and clock.

---

## 2. The three-minute script

| # | Time | Who | Do this | What the judge sees |
|---|------|-----|---------|----------------------|
| 1 | 0:00 | Presenter | Open **Scenario Controls** → create a demo space (label `Judge A`). A 6-character **space code** appears. | An isolated competition space with the English tea catalogue (Courtyard Tea House, Library Milk Tea Stall, Dorm Milk Tea Stall, Evening Tea House). |
| 2 | 0:15 | Participant | In Tab B, enter the space code (console → *Enter space*). | The participant's catalogue switches to that space. Another space, or the real site, is unaffected. |
| 3 | 0:30 | Participant | Type: `One milk tea, under RM12, preferably at 6:30 PM and no later than 6:45 PM.` | Two **real** quotes with cards: Courtyard Tea House Oolong Milk Tea **RM9.50** (RM6.50 + RM3.00 delivery) and Jasmine Milk Tea **RM10.00**. |
| 4 | 0:50 | Participant | Type: `No add-ons please, I do not want to buy extra stuff.` | The agent stops pushing add-ons. The refusal is stored as a hard preference and is honoured by every later re-plan. |
| 5 | 1:00 | Participant | Type: `It has to be 6:30 PM exactly, nothing later.` | The pickup window is now exactly 18:30. A later re-plan may not quietly offer 19:00. |
| 6 | 1:10 | Presenter | Event **New partner joins waiting list** → Courtyard Tea House / Oolong Milk Tea / 18:30. | A real waiting request is created in the space (normal business rules: slot must exist, stock must exist). |
| 7 | 1:20 | Participant | Type: `Is anyone waiting for the same thing?` → click the **join** card. | A *join* quote appears: **RM8.00** (delivery split two ways). The confirmation panel asks for the dorm building and whether you can collect at the gate — choose **LY1** and *Yes*. Then the group forms. |
| 8 | 1:45 | Presenter | Event **Partner leaves** → the partner. | 🔥 The participant's chat gets a **Plan updated** card: *what happened*, *previous plan* (RM8.00, joining an existing group) → *new plan* (RM9.50, waiting for partners), *what stayed the same* (budget RM12.00, 18:30, no add-ons), *what changed* (Total cost 800 → 950, Pickup/Match status), *what you can do next*. The old card is marked **expired** and can no longer be submitted. |
| 9 | 2:10 | Presenter | Event **Product sold out** → Courtyard Tea House / Jasmine Milk Tea. | Another re-plan; the sold-out item disappears from the options. The catalogue really shows `stock: 0`. |
| 10 | 2:30 | Presenter | Event **New partner joins waiting list** → again. | The plan improves again to a partner-backed option (RM8.00) — recomputed from the current board. |
| 11 | 2:45 | Participant | Type: `Yes, join that one.` → confirm → pick **LY1** in the confirmation panel. | The order is created. The partner confirms → the group completes and *View order details* shows the partner's WhatsApp. |

After the demo, open **Scenario Controls** and select **Leave space** on each
account. This restores the regular catalogue and chat. Signing out alone keeps
the account in its current space. Re-enter the code to resume the demo.

> **The confirmation panel.** Every order needs a dorm building and a
> "will you collect at the gate?" answer before it can be written — matching only happens
> inside one building. The demo space puts everybody in **LY1**, and the partner created by
> the *New partner joins waiting list* event lives in the same building, so choosing LY1
> (and *Yes*) is all the presenter has to do. Nothing is auto-filled.

**Narrative line for the presenter:** *"The agent did not guess. It kept the user's
budget, the exact pickup minute and the refusal of add-ons, threw away the dead
quote, recomputed from the live board, and asked before touching the order."*

---

## 3. The genuinely unsolvable variant (separate space)

1. Create a second space (`Judge B`) and enter it with another account.
2. Ask for a milk tea with a budget that no item can satisfy, e.g.
   `One milk tea, under RM7, at 6:30 PM.` → the agent reports that nothing fits the
   RM7 budget and the 18:30 window, and offers to relax **one** constraint.
3. Fire **Product sold out** on the last remaining item of that store.
4. The agent says plainly that there is no plan that fits the stated constraints and
   asks the user what to relax. It never quietly loosens the budget or the time,
   and it never creates an order on its own.

---

## 4. What each event really changes

| Event | Real business state it mutates | Re-plan trigger |
|---|---|---|
| Partner leaves | The partner's request is withdrawn through the normal member action; groups are re-matched. A settled (completed) group is refused (`locked_order`). | The user's join quote dies → re-plan. |
| Product sold out | `items[].stock` becomes 0 in the space catalogue; the catalogue is re-applied so groups re-evaluate. | Quotes for that item become unavailable → re-plan. |
| Product stock reduced | `items[].stock` is lowered to the given number. | Options that need more portions disappear → re-plan. |
| Price increases | `items[].price` is changed; every computed total follows. | The old card is stale (`price_changed`) → re-plan. |
| Delivery fee changes | The merchant `fee` is changed; the split and the totals follow. | Totals move → re-plan. |
| New partner joins waiting list | A new waiting request is created through the normal save path (valid slot, stock, owner). | A partner appeared → re-plan (better option). |
| Pickup window changes | The merchant `pickupSlots` are replaced (validated against opening hours). | The requested slot may no longer exist → re-plan. |
| Promotion expires | The offer's `end` moves into the past, so the discount stops applying. | The discounted total changes → re-plan. |
| Store becomes unavailable | The store is delisted from the space catalogue. | Its quotes disappear → re-plan. |
| Reset scenario | The catalogue, requests, groups, event log and clock are restored to the space's initial state. | Everything is re-planned. |

Every event carries a unique id and a monotonic sequence number. A repeated event
with no state change is rejected (`duplicate_event`); an event built on a stale
sequence is rejected (`stale_event`).

---

## 5. What the agent may and may not do

| Allowed automatically | Always requires the user's confirmation |
|---|---|
| Query the catalogue, stock and waiting orders | Publish a new order |
| Compute and re-rank candidate plans | Join somebody else's order |
| Detect the conflict and diagnose it | Cancel or withdraw an order |
| Explain what changed and propose the next step | Accept a changed price |
| | Change a hard constraint (budget, pickup time, quantity) |
| | Replace an order that was already confirmed |

The re-planner never calls a write tool. It only reads, computes, ranks and
proposes. The new plan is rendered as the ordinary quote cards, so confirming it
goes through the same guarded write path as any other order — including the
"the quote must have been shown before it can be submitted" rule and the
independent authorisation check.

---

## 6. Anti-loop rules (all enforced server-side)

* Unique event id + monotonic per-space sequence; stale sequences are refused.
* Duplicate events are refused instead of applied twice.
* Impact analysis first: an event that does not touch the user's task produces
  **no** re-plan and **no** notification.
* One in-flight re-plan per (space, user, task); a second request is refused
  (`replan_in_progress`).
* Bounded search: at most 8 tool calls and 4 s per re-plan.
* Stale results are dropped when a newer event arrives during planning.
* Identical summaries are fingerprinted and suppressed.
* Every proposed option is re-validated (`revalidate`) before it is shown.

---

## 7. HTTP reference (for technical reviewers)

```
GET  /api/demo/session                  → console state for the current user
POST /api/demo/spaces                   → create and enter (admin)       {label}
POST /api/demo/enter                    → join by six-character code     {code}
POST /api/demo/leave                    → return to the regular board    {}
POST /api/demo/spaces/:id/enter         → bind this account to the space
POST /api/demo/spaces/:id/events        → apply one event (admin)        {type, target}
```

`GET /api/demo/session` returns the space, the space catalogue, the participants
that can be removed, and the event log. Non-admin participants receive no event
controls.

---

## 8. Troubleshooting

| Symptom | Cause / fix |
|---|---|
| No *Scenario Controls* panel | The account is not an admin, or `CAMPUS_DEMO_MODE=0`. |
| The participant's menu still shows the old shops | They have not entered the space yet — enter the space code first. |
| An event is rejected with `duplicate_event` | The same change is already in effect. Fire a different one, or *Reset scenario* first. |
| An event is rejected with `locked_order` | The order is already settled; a confirmed group is never rewritten. |
| The change card did not appear | The event did not touch this participant's task (by design) — or the participant has no quoted plan yet. |
| The agent answered in Chinese | The prompt follows the participant's language; type the request in English. |

---

## 9. Check the demo before you present it

```bash
node --test test/*.test.mjs                      # 157 unit tests
CAMPUS_BROWSER_HEADLESS=1 node test/browser-scenario.cjs   # real browser end-to-end
node .agents/skills/campus-e2e-regression/scripts/pre-delivery-audit.mjs
node .agents/skills/campus-agent-eval/scripts/evaluate-agent-quality.mjs
```

The browser run drives the same flow a judge sees: an admin creates a demo space,
fires a price change, and the participant gets a *Plan updated* card with the old
quote disabled. It also asserts that **no order is created automatically** — every
transaction still needs a click.

The browser suite needs Playwright (`npm i playwright-core` is enough when a system
Chrome or Edge is installed).
