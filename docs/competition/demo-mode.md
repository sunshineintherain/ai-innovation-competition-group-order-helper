# Competition guest workspace

Open the [judge link](https://campus-group-order-helper.finitejoy64.chatgpt.site/competition) or run `node server.mjs` and append `/competition` to the printed address. The alias `/demo` uses the same guest workspace. The original board remains at `/admin-demo`. A judge needs neither account nor personal details.

## What runs

- In a configured build, guest chat can invoke the administrator-selected model through the server. The model gets filtered menu language, a synthetic item list and limited task context. It can choose a read-only operation, suggest a menu item and select the focus of a short explanation. See `guest-agent.mjs`.
- The shared task planner, optimiser and pricing engine check constraints, stock and amounts. The server determines what actions are valid. Scenario controls, switching identities and order buttons do not require a language model. See `competition-core.mjs` and `competition-replan.mjs`.
- Read the status of the last free-text request. A ready response records the selected tool and call count. If the model is unavailable, the rules parser can process supported phrases. Offline mode here still requires the application server. Consult [live validation](REAL_MODEL_VALIDATION.md) before attributing a result to a deployed model.
- The default scene has Alex asking for one Milk Tea at 18:30 and Emma waiting at Palm Tea. A quote alone performs no checkout. A join request waits for the host. The completed agreement is synthetic. See the [script](LIVE_DEMO_SCRIPT.md).

## API and recovery

GET `/api/competition` creates or restores the current visitor view. POST to the same path with same-origin JSON. The browser supplies a path-scoped HttpOnly cookie with SameSite Strict and Secure on HTTPS. Include the expected student, language and a fresh UUID request ID for each action. Reuse that ID only for a retry of the identical action. Obtain quote references from the current view. All amounts are integer sen.

| Operation | Required context | Effect |
|---|---|---|
| chat | text, e.g. One Milk Tea at 18:30 under RM12. | Read or update requirements, compare or preview. Set offline to true for rules. |
| join or start | Current join or publish quote reference | Request host approval or open a waiting order. |
| switch | Student ID from the workspace list | Show that synthetic role’s history. |
| confirm or cancel | An eligible current request | Approve or withdraw according to its state. |
| scenario-event | Event type, sequence and event key | Apply a change inside this workspace and check affected plans. |
| reset or scenario | Current guest session | Rebuild this scenario or cycle to the next one. |

After a 401 restore a new session. On 409 reload and review the current student and quote before acting. A 413 means the request is too large. Wait on a capacity or storage error. A model limit may instead return a usable rules-based result.

## Privacy and storage

This demonstration uses synthetic data. No real purchases, payments or external messages are made. Enter only fictional menu requests. Never use names of real people, contact details, student identifiers or private locations. Filters reduce accidental disclosures but cannot recognise every detail. A model provider may process filtered request content. Do not project admin pages, headers, tokens or raw logs.

The cookie identifies a workspace, so tabs in one profile can share it. Use independent browser profiles to demonstrate visitor isolation. The selected role is a simulated perspective within that workspace. Reset affects only this workspace. The guest storage adapter uses a separate Node state file or the D1 table `competition_spaces`. The API uses a two-hour expiry window and revision checks to prevent stale overwrites. Expired rows can remain until pruning. The Worker defaults to 100 active guest spaces. Capacity is a configuration limit, not a load-test result. The request body is limited to 4096 bytes and a chat message to 240 characters.

The deployed Sites application supplies the provider adapter and existing DB binding. The shared route in `sites/competition-worker.mjs` also supports isolated tests without a provider. Preserve migrations, runtime secrets, existing member state and project identity when publishing. See [deployment record](DEPLOYMENT_RECORD.md).
