# What changes when the group is still forming?

**Originality and Novelty · 10%** | Public documentation reviewed 14 December 2026

**Positioning judgment.** Demonstrate how the assistant finds a compatible waiting request, checks the price against each person's limits and revises the proposal if a partner leaves. A shared cart, a discount or a chat interface alone would be a weak novelty claim. The comparison below supports a distinction in workflow. It cannot establish market exclusivity.

## Verified facts and open questions

Each column links to its evidence. **Unknown** means the cited materials do not establish that capability for this workflow. Where a cell describes a narrower feature, all wider automation remains **Unknown**. A host invitation is evidence of user-led recruitment. It tells us nothing about whether an automated matching service also exists. The manual baseline assumes an organizer using WhatsApp without additional bots. No competitor app or checkout was tested.

| Decision | WhatsApp [W](#w) | GrabFood Group Order [G](#g) | foodpanda MY [F](#f) | Pinduoduo [P](#p) | ChatGPT [C](#c) | Campus prototype [D](#d) |
|---|---|---|---|---|---|---|
| Natural-language request | Messages to peers | Separate AI food search in Singapore. MY group integration Unknown | Unknown | Unknown | Conversational instructions | Request to editable fields |
| Who finds partners? | Organizer asks a group | Host shares link or QR (regional) | Host shares link or QR | Buyers invite contacts | Unknown | User can browse or ask for matching waiting requests |
| Budget and time | Group can vote on times. Budget checks Unknown | Host deadline (regional). Personal caps Unknown | Host sets delivery time. Personal caps Unknown | Unknown | Instructions in context. Enforcement Unknown | Hard spending limits and pickup windows |
| Discount calculation | Unknown | MY campaign sets group tiers and stacking conditions. Best combination Unknown | Unknown | Team price. Calculation Unknown | Unknown | Configured eligibility and threshold rules |
| Add an item to meet a minimum within budget | Unknown | Unknown | Unknown | Unknown | Unknown | Searches add-ons and asks before adding |
| Respect a refusal during later searches | Unknown | Unknown | Unknown | Unknown | Prior turns inform replies. Hard exclusion Unknown | Scoped refusal retained until revised |
| Replan after withdrawal or stock loss | Unknown | Unknown | Stock alert at checkout. Host may add items or proceed without unavailable goods | Unknown | Contextual replies. Event monitoring Unknown | Refreshes open task against changed state |
| Who confirms? | Poll responses. Binding order approval Unknown | Host places order under MY terms | Host can check out before every guest submits | Unknown | Unknown | Members confirm their own parts in the multi-person flow |
| Privacy control | Poll can hide voters. Contact masking in ordinary chat Unknown | MY privacy notice applies. Peer masking Unknown | Peer masking Unknown | Peer masking Unknown | Temporary chat excludes model training while temporary. Peer masking Unknown | Member contact lookup checks completion and membership, then may reveal WhatsApp numbers |

### W

[Meta on group polls](https://about.fb.com/news/2026/08/were-upgrading-your-whatsapp-group-chats/amp/) describes timed polls and hidden voter names. [Meta on event invites](https://about.fb.com/news/2026/11/whatsapp-events-brings-people-together-beyond-the-group-chat/amp/) describes number protection for unfamiliar event guests. This separate rollout cannot establish ordinary group-chat anonymity.

### G

[Grab Malaysia terms, Host §§2–3](https://www.grab.com/my/terms-policies/group-order-terms-of-service/) assign the host responsibility for unpaid amounts and define confirmation. [MY campaign terms](https://www.grab.com/my/campaign/grouporder/) describe bill splitting and limited promotional rules. Do not quote them as a live offer. [Regional product guide](https://www.grab.com/inside-grab/stories/grabfood-delivery-group-order/) documents individual charging, fee allocation, invitations and deadlines. Local payment availability may vary. [Grab AI Assistant announcement](https://www.grab.com/inside-grab/stories/grabx-ai-assistant/) documents conversational food discovery in Singapore and a planned Malaysia rollout. It does not establish integration with Malaysian group orders.

### F

[foodpanda Malaysia Group Order terms, How it works and Payment](https://www.foodpanda.my/contents/terms-and-conditions-grouporder) describe host payment, guest edits and stock handling. The page dates from April 2022 and is referenced by the [Malaysia platform terms](https://www.foodpanda.my/contents/terms-and-conditions.htm). Availability at XMUM and current app parity are **Not verified**.

### P

[PDD Holdings FY2025 Form 20-F, Our Company](https://www.sec.gov/Archives/edgar/data/1737806/000110465926050727/pdd-20251231x20f.htm) describes social invitations for team pricing. This is a Chinese group-buying analogue. Local food delivery is outside this comparison.

### C

[OpenAI capabilities](https://help.openai.com/en/articles/9260256-chatgpt-capabilities-overview) and [Temporary Chat](https://help.openai.com/en/articles/8914046-temporary-chat-in-chatgpt) cover individual chat. [OpenAI's group chat retirement notice](https://help.openai.com/en/articles/12703475-retiring-group-chats-in-chatgpt) says new group creation and joining ended on 9 July 2026. Other assistants and custom integrations may differ.

### D

Inspect the [member workflow](../../../README.md), [conversation handler](../../../natural-assistant.mjs), [task constraints and refresh](../../../task-planner.mjs), [candidate and add-on search](../../../optimizer.mjs), [pricing](../../../engine.mjs), [contact check](../../../order-contacts.mjs) and [multi-person demo](../../multi-orders-demo.md). These are distinct paths in the repository. Do not imply every feature runs in one conversation, that a closed page receives alerts, or that a confirmed plan has been paid or delivered.

## What the team still needs to show

**Assumptions.** Students may prefer discovering a compatible request over recruiting their own group. Contact disclosure after matching may deter some participants.

**Measured results.** No cross-product performance, adoption or privacy outcomes were measured. Counting Unknown cells as losses would be misleading.

**Proposed future evaluation.** Use the [controlled comparison](impact-experiment.md) to test manual versus assisted coordination. Separately, verify Malaysian app versions, merchant eligibility and checkout screens with permission before making any head-to-head claim. Record region, date and account conditions. A manual comparison cannot prove superiority over GrabFood or foodpanda.
