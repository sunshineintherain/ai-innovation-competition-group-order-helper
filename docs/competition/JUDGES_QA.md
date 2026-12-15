# Questions from judges

The Q&A lasts five minutes. Answer the question asked, then use one example. If the live model failed, identify the fallback before discussing what ran.

1. **Why does this problem need an AI agent?**
   A calculator can price a known basket. Alex starts with a sentence, a deadline and a budget. The agent translates the request into a search, checks alternatives and repeats the calculation when a partner leaves. A form remains a reasonable option for a fixed menu.

2. **How does this differ from a group chat?**
   Someone in chat must recheck the price after a withdrawal. In the demonstration Alex’s share changes automatically from RM6.50 to a solo estimate of RM9.50, while the RM12 cap remains.

3. **What is distinctive about the design?**
   We link a student’s standing requirements to the current quote and the approval it needs. A new candidate can replace an invalid proposal without carrying forward consent. We make no claim that every competing product lacks these features.

4. **What decisions can the agent make autonomously?**
   It can interpret menu requests, compare options, run previews and recommend a new plan. Students choose whether to change their requirements, start an order, join or approve someone.

5. **What exactly does the language model do?**
   The guest path sends filtered vocabulary and a small task summary to the server-configured model. It can map an item, select a read-only tool and choose an explanation focus. The server checks that selection and constructs an answer from the results. Scenario buttons run deterministic actions.

6. **How do you prevent hallucinated prices?**
   The pricing engine calculates amounts in integer sen from the synthetic menu and applicable rules. Guest model prose cannot set the price. The server checks a selected quote again before accepting it.

7. **What if the model becomes unavailable?**
   We identify the failed turn and use the rules parser for supported inputs. We can retry or continue in rules mode. That still needs a working application server. A prestarted local server is a separate backup for a network outage.

8. **How do you protect user privacy?**
   We require no registration for judges. Each visitor gets a synthetic workspace, a session cookie and a reset control. We restrict model inputs and block common personal details. Filters cannot detect every possible disclosure. Use fictional examples only.

9. **Can a judge see someone else’s data?**
   Switching roles displays fictional perspectives within one workspace. Separate browser profiles receive separate guest sessions. Tabs sharing a cookie can share a workspace. The guest cookie grants no member or administrator privileges.

10. **How do you handle incompatible preferences?**
    We check hard limits before ranking. With an RM1 cap, even a qualifying RM6.50 share is RM5.50 too expensive. An earlier collection can still meet the deadline. Changing the cap requires a separate decision.

11. **What happens when a partner leaves?**
    During planning, the old join quote expires. We check the remaining options and show the change. A later compatible partner can restore the discount. Completed agreements remain in history.

12. **When is an order confirmed?**
    Asking for a price produces a quote. A join request records the applicant’s agreement. The host still has to approve. Completion in this prototype means a simulated agreement. It does not mean a shop accepted or delivered anything.

13. **How do you prevent duplicate orders?**
    The client limits repeat actions, and the guest API recognises recent request identifiers. The server also checks state revisions and current quotes. After losing a response, inspect the restored state before retrying.

14. **How do you calculate the saving?**
    The two separate drinks cost RM19 including two delivery fees. Together they cost RM13 and qualify for free delivery. The difference is RM6, or 31.58% of RM19. Both students receive the same drink in this example.

15. **What evidence supports the practical value?**
    The three prices in our synthetic comparison match an independent worksheet calculation. We have yet to measure real adoption, time saved or actual pickup reliability. The next step is a controlled comparison with the same tasks in both conditions.

16. **What are the operating costs?**
    Model requests, Worker execution, database access and menu maintenance all have costs. We limit public inference and can keep using the rules path. We would divide observed operating spend by confirmed groups over the same period. We cannot quote an actual unit cost without billing records.

17. **How could this scale across a university?**
    Start with one pickup point, group searches by shop and time, then load-test concurrent updates and storage limits. Add menus only when someone owns stock, price and offer updates. Campus-wide capacity remains unverified.

18. **What are the current limitations?**
    Fixed examples have fewer ambiguities than a live menu. A constrained vocabulary can miss unusual requests. The application cannot guarantee inventory at a real shop, collect money or verify pickup. The guest demonstration uses simulated events.

19. **Which parts were developed with AI assistance?**
    OpenAI Codex assisted with design, code, tests, documentation and slides. The configured model serves a different role during live interaction. The [tool disclosure](../../DISCLOSURE.md) separates those uses. The team remains responsible for explaining and verifying the work.

20. **Could this work beyond drinks?**
    A club arranging shared supplies could compare a minimum order with collection limits. That would need its own authorised catalogue, approval process and cost test. We have not run that pilot.

21. **How do you know a model actually ran?**
    Look at the server result for the free-text request, including the mode, tool and call count. The label alone cannot establish that. A planner test, rule-based response or button click is separate evidence. Use the [model record](REAL_MODEL_VALIDATION.md) for measured results.
