# Campus Group Order Assistant · 校园拼单

## 本机启动与首位管理员

运行环境为 Windows 和 Node.js 22 或 24。网站本身使用 Node 内置模块。请使用与本文同目录的脚本。

1. 双击 **创建管理员.cmd**，或运行 `node create-admin.mjs`。命令创建名为 `admin` 的账号，并在该终端显示一次随机密码。请当场保存。再次运行会提示管理员已存在。网站运行期间也可以初始化。
2. 双击 **启动网站.cmd**。浏览器将打开 [本机首页](http://127.0.0.1:4173)。保留服务窗口，用 Ctrl+C 关闭。也可在本目录运行 `node server.mjs`。
3. 用 admin 登录，进入 **管理后台 → 模型接口 → DeepSeek**。已保存密钥时可直接点击 **测试连接 → 设为当前**。首次配置时先进入 **编辑** 并保存。预设地址为 `https://api.deepseek.com`，模型名为 `deepseek-flash`。也可新增兼容 Chat Completions 的接口或切回离线解析。
4. 在 **Agent 提示词** 点某条样例的 **用于试跑 → 保存并试跑**。后台显示原文、提取字段和追问，试跑只返回草稿结果。编辑提示词后可试跑再发布，展开历史版本可回退。升级会保留自定义发布版本。已有独立草稿时，可保存其中的内容后点 **载入内置新版** 试跑新默认。云端模式会发送需求原文、所选菜单、时间及提示词样例。

## 双账号演示

“选择餐厅”下方显示演示商家和真实商家的数量。新版首次启动时会补齐内置商家。内置演示目录共 10 家，包括马来椰浆饭、南印度素食、面点、烘焙、冷饮和融合烤串。所有演示商家使用固定演示时钟。

管理员可从 **管理后台 → 管理和生成演示商家 → Generate a demo merchant** 打开网页生成器。展开 **View generation prompt** 可以选中并复制完整提示词。启用云端模型后，在 **Menu theme** 写入主题，例如“马来校园茶饮，合单分摊配送费”，点击 **Generate draft**。网页会校验并预览草稿。核对菜单、价格和规则后点击 **Confirm and activate**，普通用户就能选到新商家。

管理员退出后，在普通窗口注册 A 账号，例如 `demo-a`，在无痕窗口或另一款浏览器注册 B 账号，例如 `demo-b`。两个普通标签页共用登录状态。密码至少 10 个字符。

| 步骤 | 操作 | 可观察结果 |
| --- | --- | --- |
| A 发布 | 选择下方表格中的一家商户，复制 A 的需求。点“解析需求”，核对数量与时段后确认发布。 | A 进入等待。 |
| B 加入 | 在独立会话中选择同一家商户，复制 B 的需求并发布。 | 无需搜索或刷新，两人看到同一方案、共同取餐时段、各自应付和适用的预计节省。 |
| 分别确认 | A、B 各点一次“确认我的方案”。 | 第一次确认后可以看到另一位仍待确认。第二次确认后双方显示“全员已确认”。 |
| 重启 | 关闭服务，重新双击启动脚本，两边重新登录。 | 已确认方案、账号、模型配置和已发布提示词仍在。 |
| 修改和撤回 | B 将时段改为 12:55–13:10，保存；再改回并撤回。 | 时段错开时双方恢复等待。改回后生成需要重新确认的方案，撤回后 A 的请求继续等待。 |

### 可复制的演示输入

每组用两条独立请求，从空白开始或先撤回上一组的请求。所有演示商户采用固定的 **2026-12-01 12:10 MYT**。三组成功方案的共同窗口均为 **12:40–12:50 MYT**。

| 商户与规则 | A 的需求 | B 的需求 | 预期结果 |
| --- | --- | --- | --- |
| **Fern Table** · 合资格商品满 RM20 减 RM5 | 我要 1 份 Ginger Chicken Rice，12:30 到 12:50 取，每份不超过 RM15。 | One Sesame Tofu Bowl, pickup between 12:40 and 13:00. Whole order budget RM10. | RM12 + RM8 刚好达标。A 付 **RM9.00**、省 **RM3.00**。B 付 **RM6.00**、省 **RM2.00**。 |
| **Fern Table** · 未达满减 | 我要 1 份 Ginger Chicken Rice，12:30 到 12:50 取，每份不超过 RM15。 | 我要 1 份 Sweet Corn Noodles，12:40 到 13:00 取。 | RM12 + RM7 = RM19，距离优惠还差 RM1。双方继续等待。 |
| **Orbit Kitchen** · 每单配送费 RM5 | 我要 1 份 Black Pepper Wrap，12:30 到 12:50 取。 | One Roasted Pumpkin Rice, pickup between 12:40 and 13:00. | 合单只收一次配送费。A 付 **RM15.00**、省 **RM2.00**。B 付 **RM10.00**、省 **RM3.00**。 |
| **Lantern Courier Kitchen** · 商品小计满 RM20 起送，配送费 RM5 | 我要 1 份 Basil Chicken Rice，12:30 到 12:50 取。 | One Mushroom Noodles, pickup between 12:40 and 13:00. | 两人各自低于起送门槛，合单小计 RM20 可以成团。A 付 **RM15.00**，B 付 **RM10.00**，两人节省均显示 **不适用**。 |

**今日取餐。** 普通账号的新请求采用所选商户的服务日。真实商户采用服务器的马来西亚日期，表单只填写最早和最晚两个时刻。原文要求其他日期时，页面会要求改写原文并重新确认时间。跨过午夜时，旧表单提交会要求查看新日期并重填取餐时间。历史请求使用原日期。每个目录最多 12 条请求，每条可选一道菜、1 至 20 份。

**起送与节省。** 目录中的可选 `minimumSubtotal` 只看折扣和配送费之前的商品小计。配送费 `fee` 和满减门槛 `offers[].threshold` 分别生效。低于起送门槛仍可发布等待请求，合单小计达标后才会显示可确认的配送方案。单点不可行时，系统不计算该成员的差价，也无法满足该成员填报的正数最低节省要求。多个方案可行时，优先让更多原本无法起送的成员成团，再比较有基准的节省额。

**模型故障。** 超时、鉴权失败或响应格式错误时，页面保留输入并标明离线解析和错误原因。点“重新解析”重试；也可选“手动填写”，或直接补齐草稿后确认发布。预算可填每份上限和整单上限，最低节省金额按该用户整条请求计算。表单金额为 RM，后台以整数 sen 校验。

**本地数据。** 默认保存在 Git 忽略的 `.local/`。账号密码以独立随机盐和 scrypt 哈希存储。模型密钥由服务端保存在本机状态文件，具有该文件读取权限的人可以读取密钥。后台仅显示掩码。备份时应保护整个目录，包括 `board.json.admin`。自定义 `CAMPUS_STATE` 时，初始化与启动使用同一路径，每份数据仅启动一个服务进程。旧目录在首次运行时继承，旧版匿名请求保留在管理员的“目录与演示”中。

## 验证命令

在本目录运行。浏览器脚本需要 Playwright 和 Chrome，网站本身无需安装二者。

```powershell
node --test test/*.test.mjs
node test/browser-members.cjs
```

测试使用临时数据、临时账号和模拟模型。真实 DeepSeek 连接、账号额度及实际中文解析表现请用自己的 Key 在“测试连接”和“试跑草稿”中验证。

## 原版英文演示说明

下面的说明描述管理员从“目录与演示”进入的旧版展示工具及其比赛材料。该入口位于 `/demo`，个人账号的请求通过首页管理。
A student leaving class at 12:20 has until 12:50 to collect lunch. A second student wants a meal from the same counter. This local English web app checks whether their pickup windows overlap and whether **each student** would benefit after solo discounts and fees. A request stays on the board so a later arrival can unlock an offer.

## Run the prototype

Use Node.js 22 or 24. From the project directory run:

```sh
node server.mjs
```

Open **http://127.0.0.1:4173** in a browser. The core application needs no installation, network connection, API key or model download. One Node process owns one board. Stop it with Ctrl+C. Set `PORT` to change the port, or `CAMPUS_STATE` to use a different state file. Use a separate state file for each running server. The default store is `.local/board.json`. The local URL works on the computer running the server.

**Demo controls → Reset demo** restores the two fictional students, original menu, simulated offer and frozen 1 December 2026, 12:10 MYT clock. The separate public board uses current Malaysia time. Its directory starts empty. A reset preserves public merchant data and public requests.

## Five-minute product walkthrough

1. On **Board**, inspect Demo Café. Aster's RM12 Lunch Set and Birch's RM10 Rice Bowl qualify for RM4 off RM20. Their shared pickup window is **12:35–12:50**, with pickup proposed at **12:35**. Confirm by **12:25** to allow ten minutes of preparation. The merchant's order cutoff is **13:40**.
2. Compare best solo with group pay. Aster saves RM2.18 and Birch saves RM1.82. Confirm for each alias to produce a summary. Refresh. The agreement is still there.
3. Choose **Edit Birch** and set earliest pickup to **12:55**. Save. Both original requests remain visible with the time-conflict explanation.
4. Choose **New request**. Use Clover and enter *“I want the RM10 rice bowl from Demo Café. I can pick it up between 12:30 and 12:45 today.”* Click **Read my request**, review the fields and publish. Aster and Clover now share a 12:30–12:45 window. Both confirm the new terms. Try withdrawing Clover to see the board release the group.
5. Open **Merchant catalog** and upload `fixtures/needs-review.json` or choose **Load review example**. Two fields need review. For this fictional exercise the verified threshold counts eligible items before fees, and the offer ends at **2026-12-01T14:00**. Apply the corrections, check the preview and activate. Source paths identify each rule in the JSON.
6. Return to **Demo controls → Reset demo** for the next judge. The English slides are available from Demo controls or at **/slides.html**.

## Architecture and decision rules

| Component | Responsibility |
| --- | --- |
| Browser | Editable English draft, member actions, catalog review, match and summary cards. Polls the board every four seconds. |
| Intent tool (`intent.mjs`) | Grounds item names, amounts, quantities, dates and pickup windows in the active catalog. Returns fields and targeted questions. An optional local model can propose draft fields. |
| Catalog tool (`catalog.mjs`) | Validates one structured merchant JSON file and reports field paths. Human review gates activation. |
| Matching and pricing tools (`engine.mjs`) | Check service date, pickup point, opening hours, order cutoff, prep and intersection. Enumerate candidate baskets, price solo and shared alternatives, then select compatible disjoint groups. |
| Coordinator (`board.mjs`) | Handles request, catalog, clock and consent events. Chooses between waiting, proposing, invalidating consent and producing a summary. Uses tool results for English activity and reasons. |
| Local HTTP service (`server.mjs`) | Serializes mutations within one process and atomically replaces the local JSON file. A timer and incoming requests check real-time changes on the live board. Raw student sentences are processed in memory. |

The demo clock advances through the controls. Live mode evaluates current order placement at minute precision. Offers include both their start and end minutes. Future-dated requests wait until their service day. A proposal's deadline is the earliest of the merchant cutoff, the proposed pickup minus prep, and an applied offer's end. Passing a deadline can produce a later feasible pickup with fresh consent.

Each merchant has one public pickup point and a same-day opening interval. Every basket includes a flat fee once. Fixed discounts use the eligible subtotal before fees and each offer's cap. The engine compares exclusive offers with compatible stackable offers. Stacked discounts cannot consume the same item's value twice. Solo-only promotions affect the baseline. The allocation splits the final total in proportion to original item subtotals using integer sen. Remaining sen go to the largest fractional remainders, then to ascending request ID for ties.

Members with a feasible solo order must meet their minimum saving and pay no more than their best solo price. A group can qualify through positive net savings or by reaching a delivery minimum that a member cannot meet alone. A member without a solo price has no savings comparison and cannot meet a positive minimum-saving condition. The board first maximizes the number of members enabled by a shared minimum, then comparable savings across disjoint groups, then prefers earlier pickup times. Enumeration is bounded to **12 requests per board**. Each request contains one menu item and quantity, up to 20 units. Withdraw old requests to free an alias and board slot.

A changed proposal receives a new confirmation key. The server checks the current key and member ID on every confirmation. A completed summary records an agreement at that moment. It stays available through clock changes and new arrivals. Editing or withdrawing a member or activating changed terms for that merchant reopens the decision. Identity controls are intentionally limited to fictional aliases on a shared presenter-operated board.

## Import the next merchant

Start with `fixtures/demo.json`. Prices, thresholds, discount amounts, caps and fees are integer sen. The supported input is UTF-8 JSON, one catalog per file, under 128 KB. `demo: true` routes to the demo directory; `false` routes to the reviewed public directory. Give each directory its own merchant IDs. Edit and reactivate the same ID to revise terms. Include explicit local validity timestamps and the applied item IDs. The fixed discount can be its own cap. Unknown terms, ambiguous threshold basis, missing dates and unrecognized fields block activation.

Use the approved public merchant's own published menu and rules, with a designated reviewer and a source update schedule. Resolve every material ambiguity against the source. The prototype preserves field locations within the uploaded JSON. Converting a PDF, photo, percentage discount, delivery tariff or overnight trading interval requires translation into supported rules or a separate parser and tests. Keep personal, non-public and confidential material out of project inputs, logs and presentation materials. Use only fictional aliases. No real merchant data was supplied for this build.

## Language mode

The default **Local English parser** handles catalog-grounded English requests offline. Inspect every draft before publishing. For an existing Ollama installation with a locally available model, set `CAMPUS_MODEL` to that model's tag before starting the server. The optional adapter calls only the local Ollama generation endpoint on port 11434, with a six-second timeout. Model output can populate the editable form. All eligibility, amounts and consent remain in deterministic code. A connection failure or unusable model response falls back to the parser and displays the mode. This build was demonstrated with the offline parser; an actual model installation and its accuracy have not been evaluated.

## Tests and competition materials

```sh
node --test test/*.test.mjs
node test/browser.cjs
node test/browser-import.cjs
```

The browser tests require Playwright and an installed Chrome browser. In a standalone development checkout, use `npm install --no-save playwright` if needed. The core app has no third-party runtime dependencies. In the Codex desktop runtime, set `NODE_PATH` to the bundled Node package directory for the import test. Each browser test uses an isolated temporary server and state file. See [validation evidence](VALIDATION.md), [tool disclosure](DISCLOSURE.md), the [browser slides](public/slides.html), and the presentation folder for the offline deck and speaking notes.

The team should rehearse on the actual venue computer, review the English artifacts, confirm team originality and tool disclosure, and decide whether an approved public catalog is ready for a pilot. The measured outcomes are simulated. Adoption, collection reliability, real spending and coordination time require a pilot. The submission deadline is **16 December 2026**. Submission and final sign-off belong to the team. The handbook prohibits amendments or resubmission after submitting.
