# Campus Group Order Agent: competition demo

This is a **local development build** of the existing campus site. The conversation below comes from executing the existing planner and pricing/matching engines on a frozen synthetic catalog; it is not a live merchant or model transcript.

## What changed

- **My Requirements.** Chat and panel edits use the same versioned task. Hard constraints, flexible preferences and open questions are separate. A removal or rejection can be undone/restored individually without replacing the current task or unrelated fields. “Before 6:30” excludes 6:30; “prefer 6:30” isn't a deadline. An ambiguous daypart or unidentifiable item stays unconfirmed.
- **Execution facts.** The user sees server-recorded stages and countable facts only. No private model reasoning. Very short stages can complete before the browser polls; the final receipt shows completed work, not a replayed loading spinner.
- **Decisions.** One recommendation and up to two meaningfully different options. The chooser can keep requirements, prioritize matching, or minimize a verified payable price. Nearby times may be suggested for review but remain non-actionable when outside allowed bounds. An unmatched plan shows no actual group price; an infeasible solo basket doesn't get fabricated savings. Demo orders are labelled and kept apart from live candidates.
- **What-if.** A separate preview runs the same engines using a copy of the requirements. It holds no order references. Approve applies only the previewed changes, after checking the current revision and quotes; decline preserves the task. A stale preview is rejected. Placing an order remains a separate checkout with an explicit confirmation and a fresh quote.

## English walkthrough

From a clean checkout run `node --test test/competition-scenario.test.mjs`. On the main site, open the AI assistant from `/demo` and use test accounts; the guided Sites replay already includes the fixture below. The fixture renames the sample shop and product to English; it does not add a merchant to the real directory.

| Step | Student says / does | Assistant or observed result | Actual state change |
| --- | --- | --- | --- |
| 1 | “I want 1 cup of Classic Milk Tea from Dusk Tea. My budget is RM12. I prefer pickup at 6:30 pm.” | “Top option: Classic Milk Tea × 1 from Dusk Tea, 18:30, RM6.00.” | RM12 limit; quantity 1; preferred time 18:30; the seeded synthetic match enables this group quote. Solo minimum isn't met, so solo price and savings aren't treated as executable. |
| 2 | “I don't want any snacks.” | The current match remains; the rejection appears in My Requirements. | Adds a snack-category rejection, not a refusal of every possible add-on; no change to the main product, budget or time. |
| 3 | “I must collect it before 6:35 pm.” | The recommendation still fits. | Stores an exclusive 18:35 deadline while retaining 18:30 as the preference. |
| 4 | “What if I increase my budget by RM2?” | “Your requirements and orders have not changed. Apply this change?” Before and after both show 18:30 with a RM6.00 group quote. | Opens a preview for RM14. The original task still says RM12. No price improvement is claimed. |
| 5 | Click **Keep my original requirements**. | “I discarded the preview and kept your original requirements.” | Preview removed; formal task and orders unchanged. |
| 6 | Set sorting to **Match fastest**. | Existing 18:30 match remains first in this fixture. | Ranking changes to `fast`, not the requirements. Other fixtures verify rankings can yield different winners. |
| 7 | A synthetic test partner withdraws. | The previous matching quote is no longer usable; compatible group price becomes unavailable. | Actual board withdrawal triggers recalculation and past quote invalidation; no automated order by the assistant. |
| 8 | Reload. | Deadline, rejection, budget and new match availability remain visible. | Requirements and ranking restore from the server snapshot. Assistant order writes: **0**. |

Discussion prompts: “I can wait another ten minutes”; “I don't want this particular snack”; “I can switch stores but not products”; “Would adding a snack make it cheaper?” For an unnamed snack, choose an explicit valid quote with one snack or name the item; the assistant asks if it cannot determine the identity safely. A separate synthetic fixture demonstrates a verified pricing change from RM6.00 to RM5.00 after adding a snack; it is not the Dusk Tea walkthrough.

## Local use and Sites

- Full app: run `node server.mjs` with Node 22 or 24. For an isolated test account set `CAMPUS_STATE` to a new file path; use the printed loopback URL and open `/demo`. Do not mix synthetic tests with the normal state file.
- Local static Sites adaptation: `node scripts/build-sites-demo.mjs` builds `dist/competition-demo`. Serve that directory over local HTTP rather than opening it as a `file://` page. This preserves a runnable, responsive competition replay with relative assets and only synthetic planner evidence. It intentionally has no credentials, login, API, order mutation or external requests.
- The complete app still requires the included Node backend. The static Sites build is not a live backend port. No Site, version, public URL, deployment or GitHub push was created.
