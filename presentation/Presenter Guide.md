# Campus Group Order Assistant

Use the [full ten-minute English script](../docs/competition/LIVE_DEMO_SCRIPT.md) and [five-minute Q&A bank](../docs/competition/JUDGES_QA.md). This page is the operator’s cue sheet.

## Before the room opens

- Open the [PowerPoint](deck/Campus%20Group%20Order%20Assistant.pptx) and a private window at the [guest demo](https://campus-group-order-helper.finitejoy64.chatgpt.site/competition). The [browser slides](../public/slides.html) support arrow keys. Keep the student view and deck in separate tabs.
- Use a fresh visitor session in English. Check Scenario 1, Alex and Emma’s 18:30 Palm Tea request. **Reset Demo** resets the current scenario. **Start New Scenario** rotates menus. A second tab in the same browser profile can share state.
- Use synthetic details only. Close private tabs, notifications and developer panels before projection. Never display admin configuration, member accounts, API headers or real messages.
- For a local backup, run `node server.mjs` from the repository and append `/competition` to the printed address. Run `node presentation/compare.mjs` to check the slide 4 numbers. Keep the local server available. The slides work without a network. The guest app needs a server even in rules mode.
- Rehearse the recovery sequence below. The team leader must attend. The handbook allows a ten-minute presentation and five minutes for questions, all in English.

## Stage cues

| Clock | Screen | Key point or action |
|---|---|---|
| 0:00–1:00 | Slide 1 | Alex wants a drink at 18:30 with RM12 available. Emma needs a firm answer. |
| 1:00–2:00 | Slide 2 | Who rechecks a group-chat promise after a withdrawal? |
| 2:00–3:00 | Slide 3 | A model can select a read-only planning step. The pricing engine calculates in sen. The host controls approval. |
| 3:00–3:25 | Slide 4 | Two separate RM9.50 orders cost RM19. The RM13 pair qualifies for free delivery. |
| 3:25–4:35 | Slide 5, then browser | Type **One Milk Tea at 18:30 under RM12.** Read the last request’s mode. Type **What if I increase my budget to RM15?** Select **Keep Original**. |
| 4:35–5:45 | Scenario Controls | Select **Partner leaves**, then **New partner arrives**. Watch the quote move from RM6.50 to RM9.50 and back. |
| 5:45–7:30 | Student switcher | Join at 18:30, reload while pending and switch to the current host. Confirm once. Check Alex’s receipt and an uninvolved role. |
| 7:30–8:30 | Slide 6 | Separate price arithmetic, deadline eligibility and host approval. Identify the actual test mode. |
| 8:30–9:30 | Slide 7 | Describe a one-menu pilot. Measure task time, quote accuracy and cost per group. |
| 9:30–10:00 | Slide 7 | Return to Alex and Emma. Close with the decision they can now make. |

## If something changes

- **No model response.** Identify the fallback aloud. Retry once if available, then continue with the rules parser. Use the same menu sentence. Never call a button action proof of inference.
- **Partner missing.** Reset Scenario 1 and repeat the short request. Use Emma’s original group. A pending request requires switching to the listed host.
- **No network.** Switch to the prestarted local server. If that also fails, explain slides 4–6 as a worked example. Say that the live run could not finish.
- **Different amount.** Read the actual offer and time. The older member example used RM8.50 plus RM2 delivery and saved RM2 per pair. Palm Tea in this presentation uses a different menu.
- **Over time.** Drop the optional questions and protect the host approval step.

## Five-minute Q&A rehearsal

| Minute | Practice question | Evidence to point to |
|---|---|---|
| 1 | Why does the task need an agent? | A withdrawal triggers a new quote without another request. |
| 2 | Could it make up a price or approve a partner? | Server-side fee calculation, pending request and host action. |
| 3 | What data reaches the provider? | Filtered menu input and limited synthetic context. The model record distinguishes live calls from fallback. |
| 4 | How much did users actually save? | RM6 in this fictional basket. Real adoption, savings and time remain unmeasured. |
| 5 | Who built it and what would a pilot cost? | Refer to the [disclosure](../DISCLOSURE.md) and describe usage-based measurement. |

Use [the rubric audit](../docs/competition/HANDBOOK_RUBRIC_AUDIT.md) for the manual comparison and [the deployment record](../docs/competition/DEPLOYMENT_RECORD.md) for the released build. Confirm the release matches the slides before the single permitted submission.
