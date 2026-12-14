# What the team can defend at judging

Campus Group Order Assistant · XMUM Campus AI Agent Innovation Competition 2026 · Evidence reviewed 14 December 2026 · Repository baseline `66a22fa`

The strongest demonstration is a quote that disappears when a partner leaves and becomes feasible again with a different partner. The team can explain the arithmetic and show the software checks today. Whether students encounter this often enough to change how they order is an open question.

## Scoring guide

**Verified facts · H.** Local [Competition Handbook, pp. 12–13](../../../XMUM%20Campus%20AI%20Agent%20Innovation%20Competition%202026/XMUM%20Campus%20AI%20Agent%20Innovation%20Competition%202026/19.11_Competition%20Handbook.pdf#page=12), evaluation tables. These eight sub-criteria account for 50 of 100 marks. This is coverage, with no predicted score. The page 13 wording for practical usefulness includes “and Value”.

| Page | Sub-criterion | Weight | Evidence to present | Remaining test |
|---|---|---:|---|---|
| 12 | Problem Definition | 8% | [One pre-checkout decision](problem-analysis.md) with a budget and pickup deadline | Observe abandoned attempts as well as successes |
| 12 | Target User and Needs Analysis | 6% | Organiser and joiner scenarios, P1 context, [11-item survey](anonymous-survey.md) | Establish local needs, including reasons for opting out |
| 12 | Problem Significance | 6% | P2–P3 fee and commitment rules, M1 withdrawal case | Estimate incidence and consequences independently |
| 12 | Originality and Novelty | 10% | [Five comparisons](competitor-analysis.md) and D implementation paths | Verify local app versions before claiming a feature gap |
| 13 | Practical Usefulness and Value | 6% | [M1 quote and refusal to form infeasible pairs](impact-experiment.md) | Compare six outcomes with manual coordination |
| 13 | Implementation Feasibility | 6% | [Storage and model paths](cost-and-scalability.md), [staged rehearsal](pilot-plan.md) | Test under load, confirm catalogue ownership and consent |
| 13 | Scalability and Sustainability | 4% | Cost sensitivity, one-writer limitation and pilot expansion rules | Measure demand overlap, staff minutes and actual bills |
| 13 | Broader Potential Impact | 4% | [Counter workload, access and club purchasing hypotheses](pilot-plan.md#broader-potential-impact--4) | Check queues, participation barriers and transfer to new rules |

## Evidence ledger and limits

| ID and class | Source and scope | Interpretation |
|---|---|---|
| P1 · Verified facts | [Eu & Sameeha, 2021, Methods and Table 4](https://www.frontiersin.org/journals/nutrition/articles/10.3389/fnut.2021.674427/full) | One retrospective convenience-related food-choice study. Its 290 respondents are external to this project. Price and convenience are a combined construct. |
| P2–P3 · Verified facts | [Grab MY fees](https://help.grab.com/passenger/en-my/115015723367) and [group terms](https://www.grab.com/my/terms-policies/group-order-terms-of-service/) | Small-order delivery surcharge excludes pickup. The local offer threshold in M1 is a different rule. P3 and the same terms in G are one source. |
| W, G, F, P, C · Verified facts | [Official sources under each comparison column](competitor-analysis.md) | Documentation of specific workflows. Campaigns and regional releases do not prove current XMUM availability. Unknown cells carry no score. |
| D · Verified facts | [Implementation references](competitor-analysis.md#d), [server](../../../server.mjs) and [provider default](../../../agent.mjs) | Code capabilities across distinct routes. No evidence of production deployment or privacy certification. |
| M1 · Measured results | [Seven synthetic snapshots](check-quotes.mjs) and [expected outcomes](impact-experiment.md) | Two valid proposals, five empty results. No time measurement, completed transaction or manual arm. |
| M2 · Measured results | Node 24.24.0, command below | 22 passing tests across three selected suites. These include related fixtures. Never pool M1 and M2 as independent evidence of reliability. |
| K · Verified facts and Assumptions | [DeepSeek](https://api-docs.deepseek.com/quick_start/pricing/) and [Lightsail](https://aws.amazon.com/lightsail/pricing/) unit prices, [scenario calculations](cost-and-scalability.md) | Prices are sourced. Monthly load, model selection, host fit and operating budget remain assumptions. |
| U · Proposed future evaluation | [Questionnaire](anonymous-survey.md), [protocol](impact-experiment.md), [pilot gates](pilot-plan.md) | Separate respondent, assigned team-task, request and completed-group denominators. No student data collected. |

### Reproduction and counting rules

Run from the repository root. Each command must exit successfully.

```sh
node docs/competition/research/check-quotes.mjs
node --test test/engine.test.mjs test/member-board.test.mjs test/multi-planner.test.mjs
```

M1 covers all seven specified inputs. Each row represents one related state. IDs denote synthetic roles, pickup is local HH:mm, and money is integer sen. Blank fields mean no proposed group. Zero is a real amount only where explicitly configured, such as the fee. Check each row against its expected role set, time and amounts. No imputation, average across cases or success-rate inference is appropriate. The two RM18 amounts describe alternatives. Count a discount only once per actual basket and compare the same basket in both arms.

### Review scope

Targeted desk review on 14 December 2026. The team checked Malaysian student food-choice research, Malaysian fee and group-order terms, first-party feature guides, the issuer's annual filing and provider tariffs. Useful lookup terms include “Malaysia university students online food delivery price convenience”, “GrabFood Malaysia small order fee”, “foodpanda MY group order terms” and “Pinduoduo team purchase 20-F”. Prefer original methods and terms over promotional summaries. Exclude anonymous anecdotes, inferred missing features and savings claims without a baseline. The linked pages identify the passages used. This scope cannot establish prevalence or exhaust the market.

[English slide copy and graphics](slide-summary.md)
