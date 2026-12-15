# Hosted model validation

15 December 2026 MYT • Sites v12 • [competition entry](https://campus-group-order-helper.finitejoy64.chatgpt.site/competition)

A fresh Chrome context used the public guest page and the original server-side provider. No mocks or member credentials. The last administrator-facing acceptance identified DeepSeek. The guest interface intentionally withholds the provider configuration, so the exact model revision, token usage and invoice could not be independently verified. The configured model is used for menu interpretation, read-only tool selection and explanation focus. The shared planner executes searches and calculates prices. Free-form model output does not author receipts.

## Verified sample

The browser read each POST response. A ready status requires a provider response containing an accepted tool call and explanation focus. The guest server does not set it for offline parsing, malformed responses, timeouts or buttons. Server elapsed time includes admission, configuration lookup and provider work. Browser time includes transport and rendering. Actions such as starting the group are excluded from the inference sample.

- Release sample of 10 model turns, 10 ready, 0 automatic fallbacks. The application reported 10 model calls. Browser median 1726 ms and nearest-rank P95 2039 ms. The small sample cannot predict service reliability at event load.
- An additional manual offline turn returned offline with zero calls. Model timeout and recovery were injected locally. No outage was deliberately triggered on the public service.
- The first v11 run also returned ten valid tools without automatic fallback. It exposed stale activity after settlement. This was a presentation defect in the client view of the saved progress snapshot. Both price fixtures reproduced it. The release check now inspects the panel after reload.

| Turn | Model tool | Server ms | Browser ms | Synthetic server reply |
|---|---|---:|---:|---|
| 1 | compare | 841 | 1882 | Start a group · 1 × Milk Tea · Palm Tea · 19:00 · Library Plaza · RM9.50 Request to join at 18:30 to save RM3.00. Host approval is required before confirmation. No order placed. |
| 2 | compare | 834 | 1759 | Start a group · 1 × Milk Tea · Palm Tea · 19:00 · Library Plaza · RM9.50 Starting this group opens a request. You still need a partner. |
| 3 | hold | 741 | 1612 | I kept your plan unchanged. |
| 4 | review | 752 | 1678 | Start a group · 1 × Milk Tea · Palm Tea · 19:00 · Library Plaza · RM9.50 Solo quote. Review and select Start to wait for a partner. |
| 5 | review | 784 | 1626 | Join Alex · 1 × Milk Tea · Palm Tea · 19:00 · Library Plaza · RM6.50 · save RM3.00 · Free delivery from RM12 Host approval is required before confirmation. Budget left after this quote: RM5.50. |
| 6 | review | 744 | 1581 | Join Alex · 1 × Milk Tea · Palm Tea · 19:00 · Library Plaza · RM6.50 · save RM3.00 · Free delivery from RM12 Host approval is required before confirmation. |
| 7 | review | 1148 | 2039 | Daniel · Palm Tea · Milk Tea · 19:00 · Library Plaza · RM6.50 · Waiting for your confirmation. Review the request and select Confirm. |
| 8 | compare | 978 | 1811 | No match within your RM1.00 budget. The 18:30 quote of RM6.50 meets your deadline but exceeds your budget by RM5.50. Requirements kept. No order placed. |
| 9 | simulate | 865 | 1788 | Preview only (requirements and orders unchanged): Original No match → Preview No match. Choose Apply Changes or Keep Original. |
| 10 | replan | 876 | 1693 | No match within your RM1.00 budget. The 19:00 quote of RM9.50 meets your deadline but exceeds your budget by RM8.50. Requirements kept. No order placed. |

## Inputs and state checks

1. I want one sugar-free milk tea at 19:00. My maximum budget is RM12. Can you compare the available options and tell me how much I could save by ordering with someone else? Do not place an order yet.
2. I can collect it up to 30 minutes later, but I do not want any add-ons. Which option gives me the best value?
3. That sounds good, but let me ask my roommate first. Please do not place an order.
4. I would like to start this group order. Show me the final details before confirming.
5. I want to join an existing milk tea order at 19:00. My budget is RM12. How much would I actually pay?
6. I would like to join this group. Please show me the final price and pickup arrangements.
7. I approve this partner. Show me the final confirmation.
8. I need one milk tea by 19:00 for at most RM1. No add-ons, no changes to my budget. Is there a match? Do not place an order.
9. What would happen if I increased my budget by RM2? Just compare the options without changing my current order.
10. Find another option that meets my original requirements. Do not change my budget or place a new order without asking me.

Alex first held an RM12 cap and then rejected extras. No chat action placed an order. The start button created a waiting request. Daniel asked for the price and requested to join at 19:00. Only Alex’s final approval button completed it. A reload preserved the receipt and Daniel’s RM6.50 share. Emma did not see a completed group. The two shares total RM13, saving RM6 against RM19 for separate deliveries. The RM3 fee waiver is included in savings.

After reset, an RM1 cap ruled out the RM6.50 option at 18:30 by RM5.50. Trial budget RM3 left the original RM1 unchanged. A partner departure removed the cheaper quote. The later search kept RM1 and placed no order. The final reset affected only the synthetic guest.

Reproduce with scripts/verify-guest.cjs --hosted using Node, Chrome and Playwright. The [response log](evidence/turns.json) and [mobile receipt](evidence/receipt.png) contain no visitor cookies or raw provider payloads.
