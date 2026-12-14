# What would a campus pilot cost?

**Implementation Feasibility (6%) · Scalability and Sustainability (4%)** · 14 December 2026

## Verified facts

- [Runtime](../../../package.json) and [server](../../../server.mjs) use Node.js 20+, HTTP, process-local sessions and a JSON state file. A commit reconciles orders, writes a temporary file synchronously and renames it. There is no separately provisioned database in this path. Growing state increases the work per full-file rewrite. Adding independent writers to one file risks lost updates.
- The [agent adapter](../../../agent.mjs) seeds deepseek-flash with a blank key and allows provider changes. Requests can involve several model steps. [Conversation logic](../../../natural-assistant.mjs) and the [matching engine](../../../engine.mjs) are separate. The legacy parse route in the server does not establish that all chat runs locally. The actual deployment configuration and token use are unknown.
- The engine limits one evaluation to 12 active requests and iterates subsets within merchant pools. The assistant candidate filter requires pairs. These limits describe search, not simultaneous logins or server capacity. [Multi-order planning](../../../multi-planner.mjs) is a separate path.
- [Catalog validation](../../../catalog.mjs) and the server support catalog updates. Validation cannot establish actual stock. [Completed contacts](../../../order-contacts.mjs) can expose peer nicknames and available WhatsApp numbers to participants in completed groups with account owners. The anonymous survey must stay separate.

## Assumptions · illustrative monthly budget in USD

[DeepSeek pricing](https://api-docs.deepseek.com/quick_start/pricing/) lists deepseek-flash at $0.30 per million uncached input tokens and $1.20 per million output tokens at peak, or $0.15 and $0.60 off-peak. [AWS Lightsail pricing](https://aws.amazon.com/lightsail/pricing/) lists a Linux/Unix public IPv4 bundle with 1 GB RAM, two vCPUs and 40 GB SSD at $7/month. Prices checked 14 December 2026. This is a candidate host, with no deployment or capacity test.

Assume four billable calls per attempted task, including failures on average, each with 3,000 uncached input and 400 billed output tokens. Assume all traffic at peak. Model cost = attempts × calls × (3,000 × 0.30 + 400 × 1.20) / 1,000,000. Count a shared task once, with calls across all members. Add one host once.

| Attempts/month | Calls | Model | Host + model |
|---:|---:|---:|---:|
| 100 | 400 | $0.552 | $7.552 |
| 1,000 | 4,000 | $5.52 | $12.52 |
| 5,000 | 20,000 | $27.60 | $34.60 |

At 1,000 attempts, eight calls instead of four raise model spend to $11.04. Four entirely off-peak calls per attempt reduce it to $2.76. Long tool histories, retries, reasoning tokens, cache hits and provider changes can alter both figures. These scenarios exclude unrelated admin calls, backups, monitoring, transfer overages, domain, taxes, exchange rates and labour. No managed database fee is assumed. Add maintenance hours × local hourly rate plus quoted services before setting a budget. Recheck regional availability, tariffs and data handling before procurement.

## Measured results

The [offline replay](impact-experiment.md) used no provider requests. It measures quote outcomes only. There is no measured monthly bill, concurrent capacity, staff time or unit economics.

## Proposed future evaluation and operating decisions

| Owner | Action and decision |
|---|---|
| Engineering | Test 1, 5, 10 and 20 simultaneous synthetic sessions on isolated data. Vary active requests per evaluation separately through 12, then verify safe overflow handling at 13. Track p95 response time, queue delay, memory, write duration, stale quotes and duplicate allocations. Stop expansion on any lost update or double allocation. |
| Operations | Keep one writer, encrypt backups and rehearse restoration. Before multiple app replicas, migrate to transactional storage with versioned offers, atomic stock checks, idempotent confirmations and shared sessions. Test restart and rollback. Budget for migration and retention work. |
| Privacy lead | Separate provider secrets from persisted account data and restrict file access. Use TLS, synthetic contacts and a field allowlist. Review outbound payloads and provider retention before real use. Require explicit permission before sharing contacts, test denial and deletion, and block rollout on unexpected disclosure. |
| Merchant liaison | Check hours, fees, minimums, stock and promotion eligibility before each service window. Timestamp and version each import, pause stale listings, reprice changes and seek renewed approval. Track correction minutes per merchant and mismatches per quote. |
| Pilot lead | Start with one merchant and pickup window. Track eligible requests per window, unmatched share and time to match. Expand only where overlapping demand and maintenance coverage exist. Splitting traffic across many shops may reduce matches. |
| Budget owner | Reconcile billed tokens by route against provider invoices, cap retries and set a spending alert. Divide total operating cost including support by distinct completed groups. Seek continued campus funding only if measured benefit justifies this cost. No revenue or adoption is assumed. |
