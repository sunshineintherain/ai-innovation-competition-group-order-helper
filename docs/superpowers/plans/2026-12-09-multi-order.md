# Multi-person Ordering Implementation Plan

> **For agentic workers:** Execute inline against the active workspace. The request authorizes implementation and verification in this session.

**Goal:** Compare shared and split orders under individual constraints and allow each account to confirm its own part.

**Architecture:** Keep collaborative tasks separate from the legacy request and chat formats. Use the existing catalog, pricing engine and shared board stock calculation. Persist confirmed suborders and stock together in the existing Node state commit or Sites revision transaction.

**Tech Stack:** Node, browser ES modules, Sites Worker and D1-compatible local SQLite tests.

**Spec:** The 2026-12-09 multi-person ordering request in this chat.

- [x] Implement `planMultiOrder(members, merchants, now)` and locked-quote validation. Exercise quantities, windows, price reconciliation, shared stock, per-person budget and missing solo baselines.
- [x] Implement `multiView(state, user, taskId)` and `multiAction(state, user, body)`. Exercise invitations, version-scoped confirmations, residual replan, concurrent settlement and scoped receipts.
- [x] Wire the workspace into the normal UI, chat handoff and orders page. Exercise desktop, mobile, both languages and account refresh.
- [x] Run the project verification skill, local Sites build and regressions. Record mock and real-model results separately and provide a repeatable demo.
