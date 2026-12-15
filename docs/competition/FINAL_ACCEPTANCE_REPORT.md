# Final acceptance • Campus Group Order Assistant

15 December 2026 MYT. Use the [guest demonstration](https://campus-group-order-helper.finitejoy64.chatgpt.site/competition). The same application serves /demo. This review concerns a synthetic prototype. No competition form was submitted.

## What changed

| Observed problem | Cause and implementation | Reproduction and evidence |
|---|---|---|
| A guest could only use rules | The anonymous route bypassed model configuration. guest-agent.mjs, competition-api.mjs, competition-node.mjs, server.mjs, agent.mjs and sites/competition-worker.mjs connect the active provider to a restricted tool set. The independent Worker projects provider configuration from the existing store and opens the encrypted key server-side. | test/guest-live.test.mjs, Sites test-reliability.mjs and [real calls](REAL_MODEL_VALIDATION.md). |
| “The group forms right away” | The editable business examples and optimisation labels conflated a compatible partner with settlement. agent-default.mjs, optimizer.mjs and natural-assistant.mjs add an overriding state instruction, structured approval fields, status and quote checks and server-authored confirmation messages. No saved admin prompt was replaced. | test/conversation-fix.test.mjs reproduced the exact claim before the fix. Tests include a misleading reply, requests, cancellation and completion. |
| Wrong reason for an impossible budget | The model could infer failures from a deadline without checking individual prices. Relative minutes and hypothetical increases could also overwrite the budget. task-planner.mjs, competition-core.mjs and what-if.mjs separate windows, caps, adjustments, refusals and previews. | test/competition-final-planner.test.mjs checks boundaries, no-match arithmetic and preservation. An earlier compatible pickup remains valid. |
| A new synthetic host could not approve | The event added a request without a switchable session. competition-replan.mjs and competition-core.mjs now expose the new synthetic role and discard it on reset. | Replace Emma, join Partner A, switch to that host and confirm. |
| Stale progress after approval | Version 11 retained an old approval step alongside a valid completed receipt. A new assertion failed in both fee examples. Order actions now clear obsolete execution snapshots. Repeated approval guidance was shortened. | The unit test checks the snapshot. scripts/verify-guest.cjs checks the actual activity panel after reload. |
| Mixed-language UI | Catalog names, dynamic checkout notices and form labels bypassed static translations. public/catalog-language.mjs, home-language.mjs, home.mjs, admin.mjs, assistant-ui.mjs, demo-console.mjs and competition.mjs cover these paths. | test/browser-english-audit.cjs scans rendered text, titles, placeholders, accessibility labels, options and horizontal overflow. The language switch, user messages and editable code are intentional exceptions. |
| Missing value evidence | Settlement now freezes delivery and discount facts. Individual and total savings use integer sen. | RM21 to RM19 saves RM2 (9.52%) in the fee fixture. The public synthetic pair costs RM13 instead of RM19 (31.58%). These are separate examples. |

## Test evidence

Selected logs and synthetic screenshots are [in the evidence folder](evidence/). Complete local logs are under outputs. final-unit.log records 288 passes, zero failures and zero skips. final-audit.log covers static registration, syntax, CSP and secret checks. final-eval.log records five passing agent scenarios. final-browser-verified.txt lists the final exit codes of all 15 browser scripts. The new asset initially broke the isolated UI test server. Its whitelist was corrected without removing assertions. The English scan also exposed four untranslated checkout and form strings before correction. The launcher checks a content hash, so the full suite was rerun after edits stopped. final-worker.log and final-test-*.log cover the independent Worker and browser adapter.

| Requested cases | Expected outcome and observed local result | Evidence |
|---|---|---|
| 1–2 | Extract order details and ask about missing requirements without writing. Passed. | final-eval.log, guest-live and competition-task |
| 3–6 | Find compatible people across times, compare merchants, calculate add-ons, respect refusal. Passed with synthetic fixtures. | optimizer-hooks, multi-planner, competition-final-planner |
| 7–12 | Pause without writes, start, quote, request, approve, isolate nonparticipants. Passed. | browser-group-order, browser-competition, conversation-fix |
| 13–18 | Withdrawal, stock, promotion and price events invalidate affected quotes. Replanning preserves constraints. Passed. | browser-competition-replan, competition-replan, dynamic-scenario |
| 19–21 | Discard or apply simulations, manage multiple orders, replay duplicates once. Passed. | competition-what-if, browser-multi-orders, Worker reliability |
| 22–24 | Recover from network failure, model timeout and page reload. Passed with local failure injection. | guest-live, browser-english-audit, Sites test-browser-recovery |
| 25–27 | English scan, bilingual workflows and mobile checkout. Passed on tested screens. | browser-language, browser-english-audit, browser-competition, Sites test-mobile |
| 28–31 | Correct budget and time boundaries, private guest reset and false completion suppression. Passed. | competition-final-planner, competition-http, conversation-fix |
| 32 | Explicit offline selection makes zero provider calls. Retry after injected timeout preserves requirements. Passed. | guest-live and [hosted record](REAL_MODEL_VALIDATION.md) |

The guest scan used 1920×1080, 1366×768, 1280×800, 768×1024, 390×844, 375×812 and 360×800. Local browser tests used synthetic accounts and providers where necessary. Only the hosted record establishes live provider use.

## Boundaries and remaining risks

- A judge switches fictional roles within a visitor space. A different browser context gets a different space. The HttpOnly cookie has a sliding two-hour expiry. Reset replaces that visitor's scenario. No member identity, payment, merchant checkout or external message is required. Do not enter real personal details. Input screening is conservative and cannot recognise every possible identifier.
- One filtered tool request per eligible turn, at most 240 input characters, a 4 KiB request envelope, 220 output tokens and a 12-second provider timeout. D1 admission limits are 25 attempts per workspace in two hours, 40 per minute and 500 per day globally, five concurrent leases and one per workspace. These limits can constrain a busy public demonstration. The rules path still needs server connectivity.
- The small guest menu has no second identical milk-tea merchant. Cross-store alternatives and larger groups are verified in fixtures or member workflows. The public path demonstrates two-party settlement. Unusual phrasing can lose meaning during vocabulary filtering. Check the visible requirements before committing.
- The separate member service retains editable prompts and generative prose. Its guard tests cover known failures, without proving every paraphrase safe. No real member data or production admin prompt was inspected for this release. No exhaustive assertion covers historical language changes, every custom merchant, every error path, screen reader behaviour or all device combinations.
- Slides were rendered and checked outside native PowerPoint. Human coordination time, provider billing, adoption, sustained load and satisfaction remain unmeasured. See [rubric evidence](HANDBOOK_RUBRIC_AUDIT.md) and [deployment](DEPLOYMENT_RECORD.md).
