# Historical local agent evaluation

For the current guest model and hosted evidence, see the [model record](REAL_MODEL_VALIDATION.md).

Base: GitHub `main` at `66a22faefbe0f2a4721c302020dd727a198a8dd3`, plus this local change set. Tests ran on Node 24.24.0, Linux, with Chromium 143 for browser tests. The unmodified baseline passed 91/91.

## Verified results

| Check | Result | What it proves |
| --- | --- | --- |
| `node --test test/*.test.mjs` | **118/118** | Unit and actual loopback HTTP integration, including planner, checkout, multi-order and the new decision flow. |
| Campus Agent evaluation skill | **5/5** | Simulated model: missing information, farewell behavior, cross-time/store, add-ons, and blocked unauthorized writes. No actual provider used. |
| Campus E2E static audit | **Pass** | Syntax, build source inclusion, static allowlist, CSP and source checks. |
| Chromium regressions | **11 scripts passed** | Existing assistant, group-order, members/admin, tabs, standard demo, import, multiple orders and bilingual browser flows; new mock-driven timing/interaction test, full local decision workflow, and Sites replay. Desktop 1366 and mobile-width 390 in the new tests. |
| Guided English scenario | **8 audited frames; zero assistant order writes** | Live code executed against a synthetic board; existing match ends on synthetic partner withdrawal and the saved requirements persist. |
| Real-model evaluation | **Blocked, zero calls** | This clean checkout does not contain a configured campus provider state file. Simulated model results are not real-provider results. |

## Coverage and interpretation

- Natural language: English and Chinese constraint pairs, two-digit noon, explicit daypart, soft ideal vs strict deadline, relative wait without silently lifting a hard limit, a snack category vs a grounded item, and permission to change store but keep the product.
- Requirements: single-field undo/redo and stale revision rejection, preserving unrelated later edits; UI and chat use the same server state restored on refresh.
- Decision comparison: stable distinct shortlist, three orders with different winners in tests, real pricing from integer sen, missing peers, unachievable minimum, no valid result, stale peer/stock/price. “Match fastest” prefers a currently joinable group and then earlier pickup, not a prediction of future waiting.
- What-if: budget, time, other store and snack; baseline and amended scenario use the current matching/pricing engine. A category rejection is relaxed only in the proposed scenario; named rejected SKUs stay blocked. Tested an engine-backed snack example reducing a quoted payable amount from RM6.00 to RM5.00 without inventing group savings; formal task and orders remain unchanged until approval, and acceptance still does not write orders.
- Progress: the actual HTTP endpoint is scoped to the signed-in account and message. Status/counter rendering is tested with deliberately controlled mock responses and with the real local backend as separate tests. Completed stage counts never come from the model. Latency-sensitive in-flight assertions use fixtures; they are not a service-level claim.
- Security: hypothetical messages never reach order tools; approvals bind to preview ID, task revision, expiry and reevaluated facts. Accepting a requirements preview is not order authorization. Existing checkout checks remain in force.

## Reproduce

Run from the project root:

```text
node --test test/*.test.mjs
node .agents/skills/campus-agent-eval/scripts/evaluate-agent-quality.mjs
node .agents/skills/campus-e2e-regression/scripts/pre-delivery-audit.mjs
node scripts/build-sites-demo.mjs
```

With Playwright installed and Chromium available (set `CHROME_PATH` if needed), run `node test/browser-decision-local.cjs`, `node test/browser-agent-decision.cjs`, and `node test/browser-competition-sites.cjs`. Each uses only a loopback server or fixture and cleans its test state. Neither a 390px browser viewport nor the static replay is physical-phone, production or hosted Sites certification.

### Real provider, separately

On the copy with the authorized campus provider already configured, run:

```text
node scripts/evaluate-live-competition.mjs --real-provider --state .local/board.json
```

The standalone evaluator reads the provider configuration locally without printing or modifying it, accepts the documented official DeepSeek endpoint, and sends only a synthetic conversation and synthetic context. It caps tool-model requests at 18, denies every order authorization inside the fixture, and fails if a mandatory model turn falls back. The run may consume provider quota. No credential is included in the delivery; never copy the normal state file into the release package or post keys in chat.

Full app and static demo are local deliverables. No changes were pushed to GitHub, no Site was published, and no personal production orders were touched.
