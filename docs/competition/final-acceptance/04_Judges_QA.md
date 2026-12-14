# 04 · Judges Q&A Preparation Guide (12 Tough Questions)

**Format:** 5-minute Q&A immediately following the 10-minute English pitch (Handbook p. 3 rule 7).  
**Rule of Thumb:** Answer in **25–40 seconds**, lead with a direct yes/no or concrete number, cite verified test evidence, and never overclaim synthetic results as live XMUM student data.

---

### Q1. Where is the actual AI Agent if `/competition` runs deterministic rule parsing?
**English Answer:**  
> *"We intentionally separate the two layers for reliability and judge safety. Our logged-in Campus Agent (`/`) runs a real DeepSeek (`deepseek-flash`) tool-calling loop that interprets open-ended bilingual requests, invokes search/optimization/what-if tools, and enforces server-side guardrails. Our public `/competition` sandbox uses a deterministic rule parser over the **exact same pricing, constraint, What-if, and dynamic replanning engine** so any judge can test it anonymously with zero API keys, zero personal data, and ~5 ms latency."*  
*(中文提示：先肯定分工合理性——正式版 `/` 跑真实 DeepSeek 工具调用，公开 `/competition` 为零注册、零密钥、毫秒级复现才用确定性规则解析，底层引擎完全一致。)*

---

### Q2. Have you actually tested with a real LLM, or only mocks? What failed?
**English Answer:**  
> *"Yes — we ran a dedicated 12-task bilingual evaluation against the real `deepseek-flash` API (`https://api.deepseek.com`) on synthetic fixtures: 36 HTTP 200 calls, 183,016 tokens, total cost US\$0.0197 (about 9 sen RM), with 1.55s median latency. It achieved **100% price accuracy (17/17)**, **100% preference retention (12/12)**, **100% replanning success (6/6)**, **94.8% hard-constraint compliance (73/77)**, and **0 unauthorized orders across 34 non-authorized turns**. Honestly, 3 of 12 tasks didn't fully pass: one had DeepSeek mentally compute a RM0.75 difference in prose (caught by our ungrounded-amount detector), one erred on the safe side by asking confirmation instead of joining, and the 12th hit our 36-request safety cap and fell back cleanly to the deterministic engine."*  
*(中文提示：坦诚报 9/12 真实结果与 3 处原因，强调 0 越权下单、100% 计价准确、RM0.088 超低成本。)*

---

### Q3. How do you guarantee the AI never hallucinates a price or places an order without consent?
**English Answer:**  
> *"Two hard architectural boundaries. First, the LLM never calculates prices — every subtotal, discount cap, delivery fee, and largest-remainder cent split is computed in integer `sen` by `engine.mjs`, hashed into a quote `ref`, and revalidated at submission. Second, order writes pass through a server-side `guardedWrite` gate requiring a previously presented `ref`, verbatim user confirmation words, a secondary authorization check, and two-party host confirmation. Across 55 Demo turns, 40 simulated Agent turns, and 34 real DeepSeek turns, unauthorized order count was **zero**."*

---

### Q4. What if prompt injection or a rogue model tries to bypass consent or leak phone numbers?
**English Answer:**  
> *"We explicitly red-teamed this. Even when an administrator injects malicious instructions into the prompt draft to force immediate ordering and leak phone numbers or URLs, our immutable security guardrail layer and server hooks block unauthorized writes and redact phone/URL patterns. Our independent audit also found a defense-in-depth gap we are closing: if the secondary authorizer were ever compromised, certain English hesitation phrases and bare `wa.me/` strings need tighter deterministic regex coverage alongside the authorizer."*

---

### Q5. How is this different from GrabFood or foodpanda's built-in Group Order link?
**English Answer:**  
> *"Grab and foodpanda group links are passive shared carts: you already have to know who you're ordering with, negotiate pickup time and minimum spend manually in WhatsApp, and start over if someone drops out. Our agent handles **pre-checkout discovery and coordination**: it matches strangers across compatible dorm delivery classes and pickup windows, computes cross-time/cross-store/add-on optimizations, supports non-destructive What-if trials, and autonomously replans when a partner leaves or an item sells out."*

---

### Q6. Why should we believe XMUM students actually have this problem if you haven't run a campus survey yet?
**English Answer:**  
> *"We are transparent in our Evidence Register: we have not yet collected an XMUM-specific survey or live pilot transactions. Our problem framing is grounded in published Malaysian university food-delivery research (Eu & Sameeha, 2021) and verified Grab/foodpanda small-order and delivery fee mechanics (RM3–RM5 per order), paired with our own dorm experience. Our next milestone after the competition is a small opt-in pilot in one XMUM dorm block (e.g., LY1) to measure real match density and actual RM savings."*

---

### Q7. How do you handle the cold-start problem on Day 1 when nobody is waiting on the board?
**English Answer:**  
> *"Three mechanisms. First, we target high-density peak windows (lunch 12:00–13:30 and dinner 18:00–19:30) in a single dorm block rather than campus-wide scatter. Second, our optimizer actively bridges sparse boards using cross-time matching (e.g., shifting 18:00 to 18:30 to join an existing waiter) and smart add-on/cross-store suggestions. Third, if no partner exists, a student can publish a standing request and get automatically replanned the moment a compatible newcomer appears."*

---

### Q8. How do you protect student privacy and comply with PNC / PDPA rules?
**English Answer:**  
> *"On `/competition`, there is zero registration, zero personal data storage, and an input filter that blocked 6/6 tested PII patterns (phone, email, WhatsApp, student ID, personal names) with HTTP 400 while persisting only catalog-derived tokens. In the member app, dorm buildings stay private until two-party confirmation, and contact details are only revealed to confirmed group partners. For a real XMUM pilot, we would replace WhatsApp phone sign-up with XMUM student SSO, explicit PDPA consent, and encrypted D1 storage."*

---

### Q9. What happens if 100+ judges or students open `/competition` at the same time?
**English Answer:**  
> *"We stress-tested the actual bundled Cloudflare/Sites Worker against D1 SQLite. Each guest gets an isolated `HttpOnly` cookie workspace with a 2-hour TTL and optimistic concurrency revisions. At the 100-workspace cap, the 101st guest receives a clean HTTP 429 (`capacity_reached`) with clear English recovery instructions, existing workspaces stay 100% unaffected, and expired workspaces automatically free slots."*

---

### Q10. What happens if an item's price or stock changes in real life? Grab doesn't give you a public API.
**English Answer:**  
> *"That is a real operational constraint we document explicitly. Rather than scraping unauthorized merchant APIs, our architecture uses a human-reviewed merchant catalog import with strict schema validation (`validateCatalog`), rejecting ambiguous discounts, missing fees, or unverified terms before activation. If a merchant updates price or stock mid-session, our quote hash `ref` immediately invalidates stale cards (HTTP 409) and triggers re-quoting so nobody pays a stale price."*

---

### Q11. What is the operating cost at campus scale? Is it sustainable for students?
**English Answer:**  
> *"Very low. In our real DeepSeek benchmark, 12 full multi-turn tasks (36 API calls, 183k tokens with ~72% prompt-cache hit rate) cost **US\$0.0197 (~RM 0.088)** — less than 1 sen per task. Combined with lightweight Worker/SQLite hosting, our cost model estimates ~US\$12–15/month for a campus pilot, and deterministic offline fallback keeps core quoting working even if the LLM API is temporarily unavailable."*

---

### Q12. What happens after two students match — who pays the merchant, and what about no-shows?
**English Answer:**  
> *"Our MVP deliberately stops at verified pre-checkout matching and explicit two-party consent — it does not process payments or act as a financial intermediary, which keeps compliance simple for a student prototype. After both parties confirm, the designated runner places the order and settles via standard campus methods (DuitNow / Touch 'n Go). In a future campus pilot, we would add simple reliability badges and cancellation cool-downs to deter no-shows."*
