# Campus Group Order Assistant

## Ten-minute presentation in English

Open the [guest workspace](https://campus-group-order-helper.finitejoy64.chatgpt.site/competition) in a fresh private browser window. Check for English, Alex, Palm Tea and Emma waiting at 18:30 MYT. Keep the [slides](../../public/slides.html) ready in another tab. Use only the fictional details below. Each time range includes the actions and pauses.

### 0:00–1:00 • The decision between classes

**Show slide 1.** “Imagine you have RM12 and ten minutes between lectures to arrange a drink for later. A cup of milk tea costs RM6.50. You can afford it, but the delivery charge depends on who else orders. Would you wait for someone you can meet at 18:30, or pay for delivery yourself?

“Alex is deciding whether to join. Emma is organising the pickup and needs to know who has actually committed. These are fictional students. We built a prototype to help each of them see the cost and decide whether to agree.”

### 1:00–2:00 • What a group chat leaves to the organiser

**Show slide 2.** “Emma posts a message about a pickup at Library Plaza. Alex replies, ‘How much would I pay?’ Someone has to check which drinks count towards free delivery, whether the collection times overlap and how to split the bill. If Emma leaves, the earlier calculation becomes misleading.

“Our assistant remembers Alex’s limits and checks the options again when the situation changes. Watch what happens to the quoted price when we remove one person. Then check whether asking about a price has committed Alex to anything.”

### 2:00–3:00 • How the agent works

**Show slide 3.** “For a live request the server gives the configured model filtered menu language and a small summary of the current task. The model can identify a menu item, choose a read-only tool such as comparison or simulation and select what to explain. The planner checks the available slots and compatible groups. The pricing code uses whole sen to calculate the bill.

“The server uses those facts to explain the result. Starting a request, asking to join and approving a partner take separate user actions. The Sites Worker stores this visitor’s synthetic workspace separately in D1. A rules parser is available if the model cannot respond.”

### 3:00–7:30 • Live demonstration

| Time | Action and words to use | What the audience can verify |
|---|---|---|
| 3:00–3:25 | Show slide 4. “Two separate deliveries cost RM19 including fees. A combined basket of RM13 clears the RM12 threshold. That removes both solo delivery charges. Let’s check the calculation.” | The same two drinks cost RM6 less as a pair. This is a quote for a fictional offer. |
| 3:25–4:00 | Show slide 5, then switch to the guest window. As Alex type **One Milk Tea at 18:30 under RM12.** Read the actual model status after the response. | Check the item, RM12 cap, time, pickup point and Emma’s quote. The agent has searched for a partner. Alex has no order. |
| 4:00–4:35 | Type **What if I increase my budget to RM15?** “A bigger budget may change what is feasible. Has Alex agreed to spend it?” Compare both columns. Select **Keep Original**. | The preview has a different cap. The original remains RM12. The agent can calculate a counterfactual without changing the order. |
| 4:35–5:15 | Open **Scenario Controls**. Select **Partner leaves**. “Read the difference between these two plans. Why has the price risen by RM3?” | The agent invalidates the prior join quote. The RM9.50 alternative is the solo cost if nobody joins. Alex’s item and budget survive. |
| 5:15–5:45 | Select **New partner arrives**. Read the new host’s name. “The offer applies again. Does Alex have an order yet?” | A new RM6.50 quote appears. The event triggers another calculation. Alex still has no order. |
| 5:45–6:30 | Select **Request to join** on the new 18:30 card and review any confirmation prompt. Refresh. “Alex has agreed to this price. The host still has to accept.” | The request survives refresh in the pending state. A join request cannot complete the agreement alone. |
| 6:30–7:05 | Switch to the host named on the card. Review the partner, point and share. Select **Confirm group** once. | The host’s action completes the simulated agreement. Show the two shares and delivery charge. No payment or merchant transaction occurs. |
| 7:05–7:30 | Switch back to Alex and refresh. Switch to an uninvolved student. “Who can see this agreement?” | Alex retains the receipt. The other student has a separate history. These are roles in one synthetic workspace. Independent browser contexts provide the visitor boundary. |

### 7:30–8:30 • Test results and failure cases

**Show slide 6.** “We used the same menu to check a worksheet calculation against the planner. For the original group, withdrawal and replacement, the quotes matched to the sen. That gives us one reproducible case. It cannot tell us the average saving on campus.

“We also looked at two ways a plausible answer can be wrong. First, a pickup at 18:00 satisfies ‘by 19:00’. A budget of RM1 fails on price. Second, a joinable group still requires approval. You just saw the pending state. We check those conditions separately from whether the language model responds.”

If time allows, use an independent clean guest window and type **I need one milk tea by 19:00 for at most RM1. No add-ons, no changes to my budget. Is there a match? Do not place an order.** Read the actual compatible time and shortfall. Do not promise a particular candidate unless it appears.

### 8:30–9:30 • Practical pilot

**Show slide 7.** “We would begin with one authorised menu, one public pickup point and a named reviewer for prices and expiry dates. We would ask participants to solve the same problem in chat and with the assistant. We would record time to a correct quote, missed constraints and the work needed after a withdrawal.

“Before adding merchants, we would test simultaneous requests, track model and storage costs per confirmed group and check how often the final bill differs from the quote. Handling real orders would also require permission, an operational owner and a separate privacy review.”

### 9:30–10:00 • Close

“Alex can see the difference between RM9.50 alone and RM6.50 together. Emma can see exactly when her approval matters. The useful part is that both can reconsider when the terms change. The next question for a pilot is whether students reach a correct agreement faster. Thank you. We welcome your questions.”

## Recovery during the demonstration

- **Model failure.** Say “The live model did not complete this request. The rules parser is handling this turn.” Check the retained requirements. Use **Retry with AI** once if available. Otherwise select **Use offline rules for the next requests** and continue with the same short menu request. Explain that the planner and prices still run on the server.
- **Workspace or network interruption.** Restore connectivity, reload and inspect the order before repeating an action. If the host cannot be selected, reset the demo, repeat the short request and use the original Emma group. Announce the reset. For a complete outage use a prestarted local Node server and disclose the switch. With no working server show slides 4–6 as an example only.
- **Short on time.** Skip the optional RM1 input and the preview. Preserve the withdrawal, pending state and host confirmation. Move to slide 6 by 7:30.
- **Different price or status.** Read what the application returns. Check the selected scenario and time. Never present a slide as the result of a live request.

Use the [question bank](JUDGES_QA.md) for the subsequent five minutes.
