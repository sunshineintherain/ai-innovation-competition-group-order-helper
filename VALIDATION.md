# Competition validation

See the [current acceptance report](docs/competition/FINAL_ACCEPTANCE_REPORT.md), [live model record](docs/competition/REAL_MODEL_VALIDATION.md) and [deployment record](docs/competition/DEPLOYMENT_RECORD.md). The records below this section are historical tests of other entry points.

## Reproducible guest comparison

Run `node presentation/compare.mjs` in the main repository. In a local rules-based run with the Palm Tea menu, the exact 18:30 pair count changed from one to zero and back to one as a partner left and a replacement arrived. Alex’s quote moved from 650 to 950 to 650 sen. All three matched the independent fee-waiver formula. The script checked for zero Alex orders after each event. No hosted inference or student timing is measured here.

The earlier hosted member test used a different drink at RM8.50 with RM2 delivery. Two solo orders cost RM21. Sharing one fee costs RM19 and saves RM2, or 9.52% of RM21. Do not mix this example with the competition slide’s RM6 saving.

The [rubric audit](docs/competition/HANDBOOK_RUBRIC_AUDIT.md) lists the matched comparison protocol, tests and limitations. For a rehearsal use the [ten-minute script](docs/competition/LIVE_DEMO_SCRIPT.md).

## Historical member and board checks

## 双标签页、对话拼单及成单联系人

在 Windows、Node.js 24.22.3 和 Chrome 中，从网站首页使用临时数据和测试账号。两页来自同一个由 Playwright 启动的普通 Chrome 配置文件，后端日志只记录测试账号昵称。

| 验收项 | 实测结果 |
| --- | --- |
| 同浏览器双标签页 | 修复前，两页随后访问 `/api/me` 都得到 B。修复后，两个普通标签页分别登录，网络响应和后端日志分别识别 A、B。刷新保留身份，A 退出和切换账号后 B 仍可访问自己的订单。 |
| 真实模型和业务操作 | 网站用保存的 DeepSeek 配置处理“我想拼一杯奶茶，预算 12 块，晚上七点取”“换成无糖，七点半也可以”“就选第二个，帮我发起”。重查推荐出现 19:30 的无糖备选，后端保存了宿舍茶摊的一笔请求和 RM12.00 上限。B 通过对话查询、选择并确认加入。相同消息重放后各一次请求，形成同一笔成单。 |
| 双方成单详情 | A、B 各看到对方的昵称、号码和对应 `wa.me` 链接。刷新与从“我的请求”打开均一致。候选拼单、无关账号响应中没有号码。 |
| 私有数据与边界 | 两页刷新后只显示本账号的对话。第三账号提交他人会话或撤回请求被拒绝，订单与成单联系人查询为空。HTTP 回归确认过时加入不会创建订单，旧账号补填号码后已有订单可显示更新。 |

真实 DeepSeek 浏览器端到端与离线浏览器端到端均完成。旧版快捷选项的模型测试另用本机模拟服务。[真实模型浏览器日志](docs/acceptance-2026-11-29.txt) 和这份记录省略测试号码、认证令牌和密钥。

| 命令 | 实测结果 |
| --- | --- |
| `node --test test/*.test.mjs` | 49 通过，0 失败，0 跳过。 |
| `node test/browser-group-order.cjs` | 离线端到端通过。 |
| `$env:CAMPUS_BROWSER_REAL_MODEL='1'; node test/browser-group-order.cjs` | 真实 DeepSeek 端到端通过。 |
| `node test/browser-tabs.cjs` | 同一普通 Chrome 配置文件、双页登录与刷新、退出和换号通过。 |
| `node test/browser-assistant.cjs` | 模拟模型的快捷选项、配对、联系人和历史订单通过。 |
| `node test/browser-members.cjs`、`node test/browser.cjs`、`node test/browser-import.cjs` | 旧版成员与管理员入口、演示和目录导入通过。 |

本机正式数据在确认更新后的范围后完成清理。4 条普通账号请求、2 个等待条目、1 笔成单和 2 个 AI 会话及其关联数据已清除，重查目标计数均为 0。正式账号资料、密码哈希、管理员内容和目录已与清理前备份逐项比对。临时管理员和普通账号在清理与重启后仍可用原测试密码登录。正式账号的明文密码未提供。

启动脚本已改为按构建指纹验证 4173 上的服务。验证覆盖旧协议服务占用端口时拒绝复用、临时端口冷启动，以及正式清理后用脚本重启并获得首页 HTTP 200。

### 实现参考

- Vercel AI SDK 的多步工具调用示例把模型决策、服务端执行和基于工具结果的解释分开。这里沿用现有 Chat Completions 适配器传递结构化操作，复用本项目的目录、权限和定价引擎。未复制源码或引入 SDK。 [Vercel AI SDK 多步工具调用](https://ai-sdk.dev/docs/ai-sdk-core/tools-and-tool-calling#example)
- express-session 的 `Session options` 说明了客户端凭据和服务端会话记录的关系。本项目保留 Node HTTP 和服务端会话表，由标签页的 `sessionStorage` 持有独立令牌。未复制源码或引入 Express。 [express-session README](https://github.com/expressjs/session#sessionoptions)
- Playwright 的页面文档和 `launchPersistentContext` API 用于启动真实 Chrome 配置文件，并通过同一个上下文创建普通标签页。 [Playwright 页面](https://playwright.dev/docs/pages) · [持久化 Chrome 上下文](https://playwright.dev/docs/api/class-browsertype#browser-type-launch-persistent-context)

## 扩充演示商家

本机原有进程仍在运行旧版目录，普通用户只能看到 Demo Café。重启新版服务后，现场确认同一本机状态加载了 10 家演示商家。新增 6 家实际由 DeepSeek 生成，共 39 道菜。每家菜单均通过目录校验和不同菜品的双人匹配校验。

- `node --test test/*.test.mjs` 通过 40 项。新增检查包括演示菜价和规则、普通账号无权生成、无效输出和重复确认启用被拒绝，以及已启用商家在重启后仍可选择。
- `node test/browser-members.cjs` 通过。模拟模型草稿经管理员确认启用后，已打开的普通用户页面自动从 10 家更新为 11 家。
- `node test/browser.cjs` 和 `node test/browser-import.cjs` 通过。

本轮在 Windows、Node.js 24.22.1 和无头 Chrome 上执行。使用临时数据目录、本机模拟模型、一个管理员和两个独立普通账号。双账号输入与预期金额见 [README](README.md#可复制的演示输入)。

原有功能包括普通账号隔离、自动配对与页面轮询、分别确认、编辑与撤回重算、版本发布与回退，以及基于菜单的解析和定价。本轮增加了跨午夜核对、可直接试跑的新版内置提示词和三类演示商户，并验证了两个不同菜单项也能成团。

| 执行命令 | 实测结果 |
| --- | --- |
| `node --test test/*.test.mjs` | 39 项通过，0 失败、0 跳过。覆盖拒配与越权、三种计价规则、马来西亚午夜、历史日期、模型异常、提示词迁移与回退。 |
| `node test/browser-members.cjs` | 通过。两普通账号用不同原文、不同菜品和不同取餐时段调用模拟模型；自动看到 12:40–12:50 的同一方案，分别确认。验证了表单日期保护、起送不可比较的节省、重启和错误重试。 |
| `node test/browser.cjs` | 管理员英文演示在 1366 和 390 像素宽度下通过。 |
| `node test/browser-import.cjs` | 导入目录、修复不完整条款、改价后的旧确认失效，以及新方案分别确认均通过。 |

真实 DeepSeek 已用本机保存的密钥通过官方接口连通测试，并成功解析两条 Fern Table 演示输入，核对菜品 ID、数量、时段、每份与整单预算。将实际响应交给隔离的内存匹配引擎后，两个普通成员得到同一方案并分别确认。全量浏览器回归使用模拟模型。待用本机 API Key 执行的项目是在正式浏览器会话中启用 DeepSeek 并复跑完整演示及全部澄清样例。

## 原版英文演示的历史验收记录
Verified on Windows using Node.js 24.22.3, Playwright and Google Chrome in an English locale. The scenarios below use synthetic catalog and student data. MYT is UTC+8. The demo has a reproducible clock independent of the venue computer's date.

## Executed checks

| Command | Observed outcome |
| --- | --- |
| `node --test test/*.test.mjs` | 24 passed, 0 failed, 0 skipped. Includes real local HTTP requests and restarting the test server. |
| `node test/browser.cjs` | Passed the normal browser entry at 1366 × 880 and 390 × 880. Both completed the initial summary, edited Birch, published Clover from English input, confirmed the replacement group, withdrew Clover and visited the catalog. |
| `node test/browser-import.cjs` | Passed actual file upload, blocked activation, two human corrections, price revision after partial consent, refresh and final summary. Used the bundled Playwright package via NODE_PATH. |
| `node server.mjs` | Opened the local prototype at http://127.0.0.1:4173. |

The browser checks used temporary state and a fresh server. The main test asserted zero horizontal page overflow, an English document and no visible CJK characters on the sampled board, request, summary and catalog views. Both scripts checked for browser page errors. The English interface strings, activity messages and simulated catalog were also inspected during integration. This is desktop-browser mobile emulation; physical handset testing remains open.

## Acceptance evidence

| Input or change | Expected decision | Observed result |
| --- | --- | --- |
| RM12 + RM10 at 12:20–12:50 and 12:35–13:00; threshold RM20, discount RM4, fee RM0 | Positive savings with common pickup | 12:35–12:50, confirm by 12:25. RM9.82 + RM8.18 = RM18.00. One simulated match, RM4.00 net saving. |
| Change Birch to 12:55 earliest | Withdraw the original match | No match. Both requests show “Your pickup windows do not overlap.” |
| Add Clover, RM10, 12:35–12:50, using English | Reuse Aster's standing request | Aster and Clover match; Birch waits. Both confirm successfully. Withdrawal releases the group. |
| RM22.00 threshold and exactly RM22.00; then reduce an item by one sen | Inclusive threshold; explain shortfall | RM18 total at equality. RM0.01 short after the edit. |
| Only the RM12 item qualifies for a RM20 threshold | Count only eligible goods | RM8.00 short. |
| Increase threshold to RM30, then add a third RM10 request to RM12 + RM10 | Pair waits; triple qualifies | One group of three, RM32.00 before discount, RM28.00 payable. |
| Solo RM3 off Aster's item; shared offer RM4 | Protect a member who would lose money | No proposal. Aster would pay RM0.82 more than ordering alone. |
| Fee RM1 per order with no discount | Compare two solo fees with one group fee | RM22 gross, RM23 shared total, RM1 net saving. Shares RM12.55 and RM10.45. |
| Overlapping stackable rules limited to the same goods | Cap discounts at eligible value | Stacked same-item discounts leave RM10.00 payable. Exclusive alternative leaves RM13.00. |
| Offer ends 12:18; clock changes to 12:19 | Recheck eligibility | Eligible at 12:18; expired on the next minute. Separate assertions cover merchant cutoff and insufficient preparation time. |
| Four compatible requests with an offer reusable per order | Compare disjoint alternatives | Two separate pairs save RM8 total. Reversing request arrival order yields the same assignment. |
| One member confirms, then Lunch Set increases to RM14 | Invalidate old consent and reprice | New proposal key, zero confirmations. RM11.67 + RM8.33 = RM20.00. |
| Parallel and repeated confirmations for Aster and Birch; restart service | One durable summary and each consent recorded once | HTTP test returned one complete group with the two unique IDs, total RM18 and one completion event. |
| Upload `fixtures/needs-review.json` | Point to ambiguous threshold basis and missing validity end | Activation disabled. Browser displayed both JSON paths. Corrected basis and end produced a valid preview and activation. |
| Turn off the optional local model endpoint | Keep a usable draft and show fallback | Mocked endpoint failure returned an editable catalog item and an explicit unavailable-model status. |

## Reproduce the three-member case in the browser

Reset the demo. In Merchant catalog, select **Review terms for Demo Café**. Change `offers[0].threshold` from 2000 to 3000, check the terms, then activate. Aster and Birch now lack RM8. Publish Clover's RM10 Rice Bowl with the same date and a 12:35–12:45 window. All three can collect at 12:35; their combined RM32 basket triggers the RM4 discount. Reset the demo to restore the original offer.

## Evidence by judging category

| Category | Where to look |
| --- | --- |
| Problem identification and relevance · 20% | Slides 1–2 and the two fictional lunch schedules. |
| Innovation and creativity · 20% | Move Birch's window, publish Clover once, and inspect the automatic new match. Use the three-member threshold walkthrough to show a combination missed by pair-only matching. |
| Functionality and technical implementation · 25% | Editable parsing, source-linked catalog decisions, computed activity, API/state tests, browser workflow and README decision rules. |
| Practical application and potential impact · 20% | Per-member and total net savings, merchant onboarding path, current limits and proposed pilot measures. All reported savings are simulated. |
| Presentation and demonstration · 15% | Seven English slides, timed ten-minute presenter guide, five-minute Q&A and resettable browser demo. |



