# Deployment record

15 December 2026 • Singapore and Malaysia time (UTC+8)

| Checkpoint | GitHub runtime | Sites source | Version | Outcome |
|---|---|---|---|---|
| Retained baseline | 705cf8ca22cb62ef737ae16e847eb2438a05d09f | 6dc18077bcf68776c63c489393e5427bc6f7c78a | 10 | Previous stable version. Guest mode used rules only. |
| First release | 393e8b12b59a03c254e2ad17801ebf23c4f24373 | c0f6a3ed49d458cb8f4c4701af2b1eac155202c8 | 11 | Deployed at 08:09 MYT. Live flow completed but stale activity persisted. |
| Receipt correction | [fd5b757](https://github.com/sunshineintherain/ai-innovation-competition-group-order-helper/commit/fd5b757a52582632f087481fe84b5279509e6c6e) | 4f2d4ec420fa2045a41a6c26a3055f8f6aedd818 | 12 | Deployment succeeded at 08:16:25 MYT. Public audience retained. |

[Website](https://campus-group-order-helper.finitejoy64.chatgpt.site) • [Guest entry](https://campus-group-order-helper.finitejoy64.chatgpt.site/competition) • [Alias](https://campus-group-order-helper.finitejoy64.chatgpt.site/demo)

The existing Site was updated in place. No new Site or user database was created. The runtime tag in this record identifies the last code change. Evidence-only documentation can advance main without changing the Worker. GitHub accepted normal, non-force pushes to main and reported a pull request rule bypass on the correction. No branch rule was changed.

## Checks

- 119 upstream files verified with sync-upstream.mjs --check. SHA-256 a6dfa7a52891a44041127c25132b4f10f40823f16bde5f98693522f40e8a2669.
- Main audit passed. Five agent evaluation cases and 288 automated cases passed. All 15 main browser suites passed during this cycle. Three affected browser suites ran again after the progress fix.
- The Worker build, 11 Worker tests and all three Sites browser scripts passed after resynchronisation. The native deployment result was succeeded. See [hosted checks](REAL_MODEL_VALIDATION.md).
- D1 binding DB and migrations 0000–0002 were retained. No schema changes, re-seeding, credential edits, account deletion or production data resets. Throttling uses expiring guest entries in agent_progress. Only the synthetic browser workspace was reset. No production data export or database-wide integrity comparison was performed.

## Recovery

Before competition submission, use the existing Site’s saved version history to redeploy v10 if a rollback is needed. Keep public access, D1, the provider vault and runtime secrets in place. Verify sign-in, synthetic guest isolation, checkout and existing records before resuming. Version 10 restores rule-only guest behaviour. Version 11 supports live calls but retains the stale progress issue. The local branch codex/pre-final-705cf8c preserves the original upstream code. Use a reviewed revert for Git history and avoid force pushes. A rollback was not performed.

The team confirmed the project had not been submitted. The competition form was not accessed. Freeze the submission once filed.
