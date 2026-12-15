# Tools, platforms and data disclosure

## Runtime and services

| Platform or tool | Role and limits |
|---|---|
| OpenAI Sites, Cloudflare Workers and D1 | The hosted application uses a Worker and database. Guest sessions use a separate table from member state. The local Node server uses separate files. |
| Administrator-selected Chat Completions provider | The hosted member review on 15 December 2026 identified DeepSeek. Guest chat in the updated source can reuse the server-side provider. The specific deployed revision, successful calls, fallback and available cost evidence belong in the [model record](docs/competition/REAL_MODEL_VALIDATION.md). |
| Node.js, JavaScript, HTML and CSS | The application implements task planning, comparison, integer-sen pricing, scenario events, confirmation and the bilingual interface. The guest rules parser can continue without inference. |
| Optional Ollama adapter | The original administrative board supports a separate local adapter. The competition demonstration does not depend on local model weights. |
| Optional WhatsApp links | The separate member service supports links after a confirmed match. The competition guest workspace sends no messages and requires no contact details. |

In live guest mode the server sends filtered menu language and limited synthetic context to the provider. It requests a read-only tool choice, item and explanation focus. The application checks requirements, calculates prices and constructs explanations from the returned business facts. A server-reported live free-text turn, a rules fallback, an automated mock and a scenario button are four different kinds of evidence. The member workspace has separate account and model context. It is outside the judge walkthrough.

## Development and verification

| Tool | Use |
|---|---|
| OpenAI Codex desktop, GPT-6-based development agent and delegated agents | Assisted with architecture, interface text, implementation, debugging, tests, review, documentation and presentation revisions. |
| Git, GitHub, PowerShell, ripgrep and the Codex workspace runtime | Version control, source comparison, build commands and checks. |
| Project agent-evaluation and browser-regression skills, systematic debugging, test-driven development and verification workflows | Reproduction of failures, targeted checks and integration testing. |
| Node test runner, local SQLite, Playwright and Chrome | Isolated fixtures, Worker and API tests, desktop and mobile browser checks. Simulated provider outputs test failure handling. |
| PDF skill, Python and pypdf | Extraction of the supplied competition handbook and evaluation weights. |
| Presentations skill and OpenAI Artifact Tool | Editable PowerPoint updates, rendered review and file validation. |
| Sites skill and Sites tooling | Hosted project inspection, version and deployment workflows. Consult the [release record](docs/competition/DEPLOYMENT_RECORD.md) for actual deployment status. |

## Scope and responsibility

The project uses the supplied handbook for rules and scoring. Student aliases, pickup points, shops, prices and orders in the judge demo are fictional. No survey, merchant endorsement, real purchase or measured campus-wide saving is claimed. The team must review AI-assisted contributions for accuracy and originality and disclose any additional tools it uses before submission.

Only use synthetic input in the competition workspace. The system blocks common personal details and limits model inputs. Filtering cannot guarantee detection of every sensitive phrase. Do not include real identities, private menus, contact details, credentials, raw provider logs or administrative screenshots in competition materials. No payment or merchant fulfilment is part of this demonstration.
