# Can students agree on a shared order before pickup?

Campus Group Order Assistant · XMUM · 14 December 2026

## Problem Definition (8%)

An XMUM student wants a particular meal or drink, has a maximum total price and can collect it only within a short window. A second student might make the basket viable. Can they find each other and approve the same current quote before time runs out? If nobody fits, an early, clear explanation lets the student switch plans.

The unit of analysis is one **pre-checkout coordination attempt** for a shared campus handoff, including abandoned attempts. The task ends at an agreed plan or a decision to stop. Merchant acceptance, payment collection and delivery performance fall outside this claim.

## Target User and Needs Analysis (6%)

**Assumptions.** The organiser needs to see which requests fit and who has agreed to the latest amount. A joiner needs to see their own share, reject an extra item and keep contact details private while browsing. Students who already have a reliable group may find a shared cart sufficient. Students without an existing group have more to gain from discovery, provided compatible requests overlap.

**Verified facts.** [P1 · Eu and Sameeha, 2021, Methods and Table 4](https://www.frontiersin.org/journals/nutrition/articles/10.3389/fnut.2021.674427/full) ranked the combined price and convenience motive first among five food-choice motives (mean 4.29/5). The 290 app users were hostel residents at 20 Malaysian public universities, recruited by snowball sampling in August 2020 and recalling pre-restriction behaviour. The study measured food choice. Its sample cannot establish current XMUM group-order demand.

[P2 · Grab Malaysia fee guidance](https://help.grab.com/passenger/en-my/115015723367) describes distance-based delivery fees and a possible surcharge below a varying minimum for delivery. A surcharge differs from a hard checkout minimum. [P3 · Grab Malaysia group terms, clauses 2–3 and 7](https://www.grab.com/my/terms-policies/group-order-terms-of-service/) describe host exposure to unpaid amounts and limits on changes once placed. These rules explain why the timing of agreement matters on that service.

| Issue | Evidence boundary | Assumption to check at XMUM and design implication |
|---|---|---|
| Delivery cost | P2 documents a charge | If the fee changes decisions, compare each person's all-in amount with ordering alone. |
| Below minimum | P2 documents a surcharge | Distinguish an extra charge from a blocked basket. Show the eligible gap and the cost of filling it. |
| Partner discovery | Local frequency unknown | A suitable request may be hard to find in time. Show compatible waiting requests and an exit option. |
| Conflicting schedules | Local frequency unknown | A shared merchant may still yield no common pickup time. Check overlap before proposing a match. |
| Manual discounts and fees | Local effort unknown | A revised basket may require recalculation. Show each share and reconcile the sum to the group total. |
| Partner withdrawal | P3 establishes a reason to settle changes early | A departure can invalidate a discount. Recheck price and ask again before commitment. |
| Sold-out item | Local frequency unknown | A replacement may breach a preference. Recheck stock and require approval for substitutions. |
| Repeated messages | Local frequency unknown | People may repeat unchanged constraints after a revision. Preserve them and highlight what changed. |
| Contact privacy | [Contact disclosure code](../../../order-contacts.mjs) restricts this lookup to completed-group participants | Early disclosure may deter joining. Explain that other members may see a WhatsApp number after completion. The service is not anonymous. |

## Problem Significance (6%)

**Assumptions.** One departure can simultaneously reduce the qualifying subtotal, increase a remaining member's share and leave less time to agree. A discount can also induce an unwanted purchase. Evaluate the final amount and item consent together. Counting the same incident as three failed orders would inflate the problem.

**Measured results.** No XMUM responses, observed student attempts or human time savings are reported here. The [prototype walkthrough](../../../README.md) illustrates scenarios only.

**Proposed future evaluation.** Use the [anonymous questionnaire](anonymous-survey.md) to separate non-participation from failed attempts and identify which events actually affected decisions. Use the [controlled comparison](impact-experiment.md) to test recovery and cost under identical conditions. If most attempts succeed easily with known partners, narrow the pilot to students seeking a partner. If compatible requests rarely overlap even in a focused window, revisit discovery before expanding.
