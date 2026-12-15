# Handbook rubric audit

The XMUM AI Agent Innovation Competition 2026 handbook assigns the following weights on pages 12–13. These are available marks. Only the judges award scores. Test names identify reproducible checks. See the [acceptance report](FINAL_ACCEPTANCE_REPORT.md) for results and the [model record](REAL_MODEL_VALIDATION.md) for live calls. All paths below start at the main repository root.

## Problem Identification and Relevance (20%)

| Criterion | Marks | Implementation and demonstration | Evidence | Gap and next check |
|---|---:|---|---|---|
| Problem Definition | 8 | A student with RM12 needs one milk tea at 18:30. Compare the bill before and after losing a partner on slides 1–2. | Palm Tea in competition-data.mjs and presentation/compare.mjs | This bounds one decision. Repeat with a lunch minimum. |
| Target User and Needs Analysis | 6 | Alex needs an affordable quote. Emma needs control over acceptance. Switch student in public/competition.mjs. | test/browser-competition.cjs checks both perspectives and a third student. | These roles are hypotheses. Arrange authorised usability observation before making claims about students. |
| Problem Significance | 6 | A withdrawal removes a fee waiver, increasing the individual estimate by RM3. Trigger Partner leaves. | test/competition-replan.test.mjs and the comparison below | Frequency of withdrawals and missed pickups is unknown. Measure both in a pilot. |

## Innovation and Creativity (20%)

| Criterion | Marks | Implementation and demonstration | Evidence | Gap and next check |
|---|---:|---|---|---|
| Originality and Novelty | 10 | Compare manual coordination with a persistent task, reversible preview and replacement quote. Show Keep Original in what-if.mjs and replanning in competition-replan.mjs. | test/competition-what-if.test.mjs and test/browser-competition-replan.cjs | The comparison covers a manual workflow. Benchmark an existing ordering service before making broader claims. |
| Innovative Application of AI Agent Capabilities | 10 | In guest-agent.mjs a server model can classify a request, map an item and choose an explanation focus. Ask for a comparison, then a hypothetical change. | test/guest-live.test.mjs exercises controlled model output. Check actual inference independently in the model record. | Vocabulary filters can lose meaning. Compare unseen paraphrases with the rules parser. |

## Functionality and Technical Implementation (25%)

| Criterion | Marks | Implementation and demonstration | Evidence | Gap and next check |
|---|---:|---|---|---|
| Agent Task Execution and Autonomy | 8 | task-planner.mjs retains refusals and optimizer.mjs ranks options. Remove a partner. Check the new plan and absence of an automatic order. | test/competition-replan.test.mjs and test/competition-final-planner.test.mjs | Inspect harder combinations of soft preferences and firm limits. |
| Technical Architecture and Integration | 5 | Show slide 3 and refresh a pending request. competition-api.mjs connects to Node storage or the Sites Worker and D1. | test/competition-worker.test.mjs and test/competition-http.test.mjs | Local SQLite cannot establish deployed capacity. Check the released Worker and migration record. |
| Accuracy and Reliability | 5 | engine.mjs calculates sen. competition-core.mjs checks current quotes. Show an impossible budget and the pending approval step. | test/competition-constraints.test.mjs, test/competition-final-planner.test.mjs and test/guest-live.test.mjs | Continue checking failure explanations against actual live utterances. |
| Prototype Completeness | 4 | Ask for a quote, join, switch to the host, approve and refresh. Show the completed simulation in public/competition.mjs. | test/browser-competition.cjs and test/competition-core.test.mjs | No merchant fulfilment. Validate an authorised handoff separately. |
| Testing and Validation | 3 | Show the same price calculation in the app and the paired worksheet. Identify simulated and live results separately. | presentation/compare.mjs and the two linked validation records | A small set of live turns cannot establish a population success rate. Repeat on unseen requests. |

## Practical Application and Potential Impact (20%)

| Criterion | Marks | Implementation and demonstration | Evidence | Gap and next check |
|---|---:|---|---|---|
| Implementation Feasibility | 6 | Launch /competition without registration. Explain the anonymous workspace, expiry and model fallback in competition-api.mjs and guest-agent.mjs. | test/competition-http.test.mjs and test/sites-reliability.test.mjs | A pilot needs a menu owner, permission, operational limits and a privacy review. |
| Practical Usefulness and Value | 6 | Compare individual and shared prices on slide 4. Explain the waiver in competition-data.mjs. | presentation/compare.mjs verifies RM6 combined saving. The RM2 case uses a different menu. | Measure manual and assisted task time before claiming efficiency gains. |
| Scalability and Sustainability | 4 | Explain request limits, TTL and revision checks in sites/competition-worker.mjs and competition-api.mjs. | test/competition-worker.test.mjs and the Sites reliability suite | Load-test concurrent workspaces off production and measure cost per confirmed group. |
| Broader Potential Impact | 4 | Relate the same eligibility and pickup checks to club purchases. Demonstrate another fictional shop with Start New Scenario. | test/competition-core.test.mjs covers three synthetic menus. | New stakeholders and order types require separate validation. Test one club scenario with permission. |

## Presentation and Demonstration (15%)

| Criterion | Marks | Implementation and demonstration | Evidence | Gap and next check |
|---|---:|---|---|---|
| Presentation Clarity and Structure | 5 | The seven English slides follow Alex’s question through the pilot decision. Show the price table and explain its denominator. | presentation/deck, public/slides.html and the [timed script](LIVE_DEMO_SCRIPT.md) | Rehearse at the venue and check the projector. |
| Live Demonstration Effectiveness | 5 | Use /competition, disclose model status and show a withdrawal, recovery and host approval. | test/browser-competition.cjs and test/browser-competition-replan.cjs | Venue network reliability is unknown. Keep the local server ready. |
| Response to Judges' Questions | 5 | Explain the approval boundary, fee arithmetic, outage and proposed pilot using the [question bank](JUDGES_QA.md). | Repeat the pending/confirmed transition in test/competition-core.test.mjs and reproduce slide 4. | Written answers cannot measure delivery. Rehearse five questions in five minutes. |

## Controlled comparison of manual and assisted coordination

Use one drink per person at Palm Tea, Library Plaza, 18:30 MYT. Alex has RM12. Emma is waiting with the same item. The synthetic item costs RM6.50. Delivery costs RM3 per order and becomes free at RM12 of eligible goods. After the first quote remove Emma, then introduce one compatible partner. Do not submit orders. Count only immediately joinable pairs for the exact item and time. A waiting request counts as zero pairs.

1. **Manual condition.** Give a coordinator the same synthetic menu and written event cards. For each round, ask for the feasible pair count and Alex’s current cost. Check item and quantity, time, pickup point, available stock, partner availability, waiver eligibility, fee and final budget. These eight checks define the worksheet. They are not an observed human action count.
2. **Assisted condition.** Open a clean guest workspace. Send “One Milk Tea at 18:30 under RM12.” Open Scenario Controls. Select Partner leaves, then New partner arrives. Record the quote after each round. These four planned actions exclude reading and typing. Record actual actions separately. The planner repeats the partner and price checks when an event arrives.
3. **Timing protocol.** Alternate which condition goes first. Use the same device. Start each timer when the task or event appears. Stop when the coordinator states a correct cost and pair count. Count sends, button presses, calculations and corrections separately. Record errors and timeouts even if the trial fails. Record the model mode per turn. Use anonymous aggregates only.
4. **Independent calculation.** Run `node presentation/compare.mjs`. The script reads the fixture and uses a separate formula for this fee waiver. It then checks the rule-based planner in memory. No network, cloud model or production data is involved.

| Round | Exact pairs | Worksheet cost for Alex | Planner cost | Absolute difference | Manual work to repeat |
|---|---:|---:|---:|---:|---|
| Emma waiting | 1 | RM6.50 | RM6.50 | RM0.00 | Check all eight conditions. |
| Emma leaves | 0 | RM9.50 | RM9.50 | RM0.00 | Remove the pair, recompute fees and check the budget. |
| Replacement arrives | 1 | RM6.50 | RM6.50 | RM0.00 | Recheck the partner’s terms and recompute the bill. |

In one local run the core operations took 24.37, 6.85 and 4.98 ms respectively. These timings exclude the browser, human work and model inference. They vary by machine. Human time, observed clicks, end-to-end assisted time and any productivity gain remain unmeasured. Correct manual arithmetic produces the same monetary outcome. The RM6 saving compares two solo deliveries against one shared order.

## Submission safeguards

Handbook pages 3–6 require English slides, an accessible functional prototype and English delivery. A Word proposal is optional. Disclose development tools and AI services. Confirm eligibility, originality and team leader attendance. Keep all project demonstrations and submission materials free of personal, non-public and confidential information. Use only permitted assets. The stated deadline is 16 December 2026. Verify the exact deployment before submitting once. Freeze the submitted version after submission. The handbook allows ten minutes to present and five minutes for questions.
