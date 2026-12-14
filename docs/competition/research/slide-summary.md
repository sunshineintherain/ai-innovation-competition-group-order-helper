# Campus Group Order Assistant

XMUM AI Agent Innovation Competition 2026 · English slide copy · 14 December 2026

## 1 · Can two students agree before pickup?

**Assumptions.** One student has RM10 and a short lunch break. Another could make a shared order affordable. They need a partner, a feasible time and a price each can approve.

**Verified facts.** Price and convenience ranked first as a combined food-choice motive in one survey of 290 Malaysian public university students using delivery apps. XMUM group-order demand remains unknown. [P1 and study limitations](problem-analysis.md)

## 2 · Start with a request, even before there is a group

**Verified facts.** Grab documents invitations and bill splitting. foodpanda Malaysia describes host checkout and stock alerts. [Official comparison sources G and F](competitor-analysis.md)

**Demo.** Show a waiting request, check the total against each budget, then change the roster and inspect the new proposal. Explain when members must approve. Our contribution is connecting these decisions in a campus workflow. [Prototype paths D](competitor-analysis.md#d)

## 3 · What happens when a partner leaves?

**Measured results.** In a synthetic replay, a + b qualify at 12:35. With only a, the engine returns no group. With c available, it proposes 12:30. These times describe pickup. Recovery speed still needs testing. [M1](impact-experiment.md)

![Recomputed pickup proposals after withdrawal and replacement](quote-recovery.png)

[Editable SVG](quote-recovery.svg) · [PowerPoint PNG](quote-recovery.png)

## 4 · Where does the RM4 come from?

**Measured results.** RM12 + RM10 qualifies for a merchant discount. The engine divides RM18 into RM9.82 and RM8.18. Both fit the assigned caps. A person using the same rules can obtain the same price. [Menu and calculation](impact-experiment.md)

![Menu subtotal and approved-budget shares under a synthetic promotion](price-split.png)

[Editable SVG](price-split.svg) · [PowerPoint PNG](price-split.png)

## 5 · Test coordination under identical conditions

**Proposed future evaluation.** Randomly assign teams to manual chat or assistant support. Give both the same menu, roles and withdrawal cue. Compare valid completion within five minutes, elapsed time, human actions, amount payable, recovery time and broken constraints. [Study protocol](impact-experiment.md)

## 6 · Start with one counter at lunch

**Assumptions.** At 1,000 attempted group tasks per month and four model calls per task, one illustrative host and peak model usage total US$12.52 monthly before staff and ancillary costs. [Inputs and sensitivity](cost-and-scalability.md)

**Proposed future evaluation.** Verify stock and consent before opening. Track compatible requests, counter workload and price errors before adding a merchant. Test whether students without an existing group can participate comfortably. [Pilot plan](pilot-plan.md)
