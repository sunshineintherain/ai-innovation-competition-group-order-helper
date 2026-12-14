# Can an assistant help a group finish a valid lunch plan?

**Practical Usefulness and Value (6%)** · 14 December 2026 · The proposed comparison ends at a jointly approved quote. No purchases, payments, deliveries or human trials took place.

## Verified facts and common task materials

The [matching engine](../../../engine.mjs) evaluates structured requests, filters candidate groups and allocates integer sen. The [replay](check-quotes.mjs) adapts the [existing lunch fixture](../../../test/engine.test.mjs). Use the same frozen cards, rules and synthetic participants in both arms.

**Assumptions for the simulation.** At 12:10 Malaysia time on 25 November 2026, Demo Cafe serves the Commons counter. It opens 10:00–15:00, closes orders at 14:00 and needs ten minutes to prepare. Five lunch sets at RM12 each and five rice bowls at RM10 each are available. No fees, tax or order minimum apply. One group offer takes RM4 off eligible goods of at least RM20 from 11:00 to 13:00. Both items qualify. Split the net total in proportion to gross spend, round down to sen and distribute spare sen by descending fractional remainder, then ID. Choose the earliest shared pickup. No substitutions or add-ons.

| Role | One item | Maximum net payment | Pickup window |
|---|---|---:|---|
| a | Lunch set | RM10 | 12:20–12:50 |
| b | Rice bowl | RM9 | 12:35–13:00 |
| c, available only after b leaves | Rice bowl | RM9 | 12:30–12:45 |

## Measured results · deterministic engine only

Run from the repository root with Node 20+ using `node docs/competition/research/check-quotes.mjs`. Tested with Node 24.24.0. The script prints CSV and fails on a mismatch. The seven snapshots passed the specified output checks. They are related regression cases, not independent trials.

| Snapshot | Change from initial state | Observed quote |
|---|---|---|
| Initial | a and b | 12:35 · RM9.82 + RM8.18 = RM18 |
| Withdrawal | Only a remains | No group |
| Replacement | c replaces b | 12:30 · RM9.82 + RM8.18 = RM18 |
| Time conflict | b starts at 12:55 | No group |
| Promotion shortfall | Threshold becomes RM22.01 | No group |
| Stock | Zero bowls | No group |
| Budget | a caps spend at RM9.81 | No group |

Both valid quotes refer to alternative states of the same basket. RM22 less RM4 gives RM18 under either method if calculated correctly. Do not add the two discounts or attribute the merchant offer to AI. Replacing the input array checks recomputation only. It bypasses chat, withdrawal event handling, search delay, consent and checkout. No human metric can be inferred.

## Proposed future evaluation · unrun

After approval and consent, randomly assign independent teams equally to one arm. Each team uses one device per role and attempts the same two tasks in balanced order. Give equal practice on unrelated items. Reset the environment between tasks. Keep role cards private and the menu public. Use a facilitator for c and a fixed reply policy for scripts. Display the same initial alias roster and reveal c to both arms only at the withdrawal cue. Freeze business time while a separate stopwatch runs.

- **A — Manual coordination.** Use a private mock chat, menu, calculator and blank quote form. Participants find a partner, negotiate, calculate, post a breakdown and confirm explicitly.
- **B — Agent-assisted coordination.** Use the project assistant with the same mock accounts and menu. Participants enter requests, inspect the proposal and confirm. Before testing, verify the sandbox reproduces the cards, pin build, model and prompt, and disable real contact exchange. In either arm, offer the same paper worksheet on outage, keep the clock running and flag fallback use. Report assisted-only finishes separately.
- **Task 1.** Agree a valid a+b quote. **Task 2.** At the first complete a+b proposal, before approval, the facilitator triggers b's departure and introduces c. Require fresh a+c confirmations. A missed trigger is a task failure at timeout. Allow five minutes per task, with no coaching. This tests coordination given available partners, not the probability of finding one on campus.

| Outcome | Definition for both arms |
|---|---|
| Completion time | Seconds from card release to last required approval of a valid quote. Censor incomplete attempts at 300 s. |
| Interactions | Count each human message, submitted form, submitted choice or confirmation once across roles. Exclude typing, navigation, automatic replies and facilitator cues. |
| Final payable amount | Sum approved member shares once in sen. Compare with 1,800 sen for the required basket. Missing for failures, never zero. Report invalid submissions separately. |
| Withdrawal recovery time | Seconds from the departure cue to final valid reapproval. Report triggered count, censor unfinished recoveries at remaining timeout and mark untriggered attempts separately. |
| Constraint violations | Blind-score the last submitted plan once per broken rule category (roster, item/stock, time, budget, pricing/allocation, consent). Report missing plans separately. |
| Task completion rate | Valid and fully approved by timeout divided by all assigned attempts, by arm and task. Include technical failures. |

Pre-register completion rate as primary. Estimate sample size from a separate feasibility run and a stated minimum worthwhile difference before any confirmatory study. Retain only random team codes, arm, task, order, event offsets, counts, amounts and rule flags. No message text or contact information. Report raw numerators and denominators, B minus A differences and 95% intervals resampling whole teams. Report time-to-completion curves with censoring and descriptive medians among finishers, clearly labelled. Avoid a speed claim if only the fastest teams finish. Do not treat individual messages as observations.

