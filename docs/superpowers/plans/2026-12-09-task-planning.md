# Campus task planning implementation plan

> Implement inline in the requested workspace; user explicitly authorized implementation and local verification without a planning approval gate.

**Goal:** Persist task requirements, compare grounded plans and replan safely after observable changes.

**Architecture:** Root Node modules are authoritative. Sites compiles its upstream mirror plus Worker persistence adapter. Add a bounded planner around the existing optimizer and pricing engine; keep transaction authorization in the existing natural assistant.

**Tech Stack:** Node ES modules, vanilla browser UI, existing Sites Worker/D1 adapter, node:test and Playwright.

**Spec:** User request in this chat, 2026-12-09 (six feature/acceptance sections).

## Global constraints

- No deployment or real-data cleanup; leave campus-05abb41 archive untouched.
- Hard constraints and task-scoped rejections survive model search, refresh and partial edits.
- No automatic publish/join/cancel/accept; latest state rechecked at submission.
- Prices from existing engine; no cross-merchant combined checkout.
- Separate mocked regression evidence from real-provider evaluation.

## Review focus

- Legacy ambiguous fields are not relaxation permission.
- A model clearing fields cannot bypass server validation.
- Repeated events must not generate repeated planning or notifications.
- Stale cards and concurrent edits fail closed.
- Account isolation and mobile/English flows remain usable.

## Task 1: requirements and planner

Files: task-planner.mjs, optimizer.mjs, test/task-planner.test.mjs.
Interfaces: ensureTask(draft), updateTask(task,text,changes,state), taskPrefs(task), assessOption(task,option,state), planTask(state,user,task).

- [ ] Add continuous synthetic-state tests, run them before implementation.
- [ ] Implement partial typed constraints, refusal scope, bounded candidate comparison and structured diagnostics using existing quotes.
- [ ] Verify amounts, limits, rejection persistence, input order and impossible cases.

## Task 2: orchestration, tools and persistence

Files: natural-assistant.mjs, server.mjs, release.mjs.

- [ ] Use same task state for language and explicit edits; protect tool arguments and writes.
- [ ] Invalidate quotes on task/catalog/order changes; replan once per version and report differences.
- [ ] Test adversarial model changes, repeated events, refresh and authorization.

## Task 3: interface and Sites parity

Files: public/assistant-ui.mjs, public/home.css, public/home-language.mjs, sites-campus/build.mjs and upstream mirror.

- [ ] Add expandable requirements, one-field edits, ranking and refusal removal.
- [ ] Show main/alternative plans, retained/changed conditions, status and replan summary.
- [ ] Sync source with explicit script and verify hash parity; build Worker and run persistence tests.

## Task 4: acceptance

- [ ] Run specified agent evaluation, static audit, full unit/HTTP suite and browser suites.
- [ ] Add desktop/mobile bilingual continuous-flow verification and reproducible demo.
- [ ] Record exact results, real-model availability and remaining limitations.

## Evidence ledger

- Baseline static audit passed. Sandboxed unit/HTTP run: 63/75 pass; 12 failures include loopback EACCES. Rerun with loopback access requested.
- Baseline rerun with loopback access: 75/75 passed.
- Implementation: 83/83 unit and HTTP tests. Continuous synthetic-state demonstration and static audit passed.
- Agent evaluator: 5/5 with simulated responses. Browser group-order suite passed separately with the configured real provider and synthetic users.
- Browser assistant, members, tabs, demo, import and language suites passed. Sites source parity, Worker build, two database tests and 390 px Chrome preview passed.
- Known boundaries: browser polling presents updates only while the page is active. Catalog and waiting-request availability limit the search. Offline parsing supports known patterns and catalog names; the requirements panel supports explicit edits for expressions it cannot resolve.
