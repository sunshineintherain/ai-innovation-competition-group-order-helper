# Today and Group Order Implementation Plan

**Goal** — Verify two-account matching and make same-day ordering, Agent trials, and three demo pricing models reproducible.

**Architecture** — Member actions enforce the service date at the server boundary. Catalog data and the shared engine determine feasibility and prices. Prompt migration retains published versions and administrator drafts.

**Tech stack** — Node.js, the existing browser UI, and Playwright.

- [x] Validate the optional catalog minimum, price feasible groups, and represent unavailable solo quotes with null monetary comparisons. Verify the inclusive discount and minimum thresholds, fee splitting, and minimum-saving rejection.
- [x] Seed new demo shops on first use and migrate saved installations without replacing catalog entries. Keep the member demo clock fixed.
- [x] Check the service date shown on the new-request form against the server date and preserve stored dates on edits. Exercise local midnight, explicit other-date text, historical requests, and the fixed demo day.
- [x] Update the Agent default and runnable examples. Exercise cloud and offline parsing, draft-only trials, migration, and rollback with mocked responses.
- [x] Run two isolated browser sessions with different meals, overlapping windows, independent confirmation, and automatic updates. Run existing and expanded regression checks and document demo input and prices.
