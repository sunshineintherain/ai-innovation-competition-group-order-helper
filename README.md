# Campus Group Order Assistant

[Open the English competition demo](https://campus-group-order-helper.finitejoy64.chatgpt.site/competition) in a fresh browser profile. Students can compare the cost of ordering alone with a shared order and check whether a partner can collect on time. Judges can switch between fictional students without registering. Use only synthetic menu details. The demo makes no real purchases, payments or external contact.

## Competition quick start

1. Run `node server.mjs` with Node.js 22 or 24. Open the displayed address followed by `/competition`. The `/demo` alias opens the same visitor space. For separate visitors use independent browser profiles.
2. As Alex, type **One Milk Tea at 18:30 under RM12.** Compare the solo and shared costs. Try **What if I increase my budget to RM15?** and select **Keep Original**.
3. Use **Scenario Controls** to remove a partner and inspect the replacement plan. For a fresh approval example reset the first scenario, repeat the first request, ask to join and switch to Emma to confirm. Only a completed simulation records an agreement.
4. Read the last request’s actual mode. In a configured deployment the server can use the existing model to select a read-only operation and explanation focus. The task planner and pricing engine check feasibility and calculate in sen. The rules parser handles supported requests without inference. Both modes need a running server. The Sites Worker persists guest workspaces separately in D1.

See [guest API and isolation](docs/competition/demo-mode.md), [English slides](public/slides.html), [presenter guide](presentation/Presenter%20Guide.md), [rubric audit](docs/competition/HANDBOOK_RUBRIC_AUDIT.md), [validation](VALIDATION.md) and [tools](DISCLOSURE.md). Run `node presentation/compare.mjs` for the synthetic cost comparison.

## Separate member and operator documentation

The bilingual development notes below describe account-based functions and the original admin board. Their registration, private contact, menu and optional local-model instructions do not apply to the judge link.

## 本机启动与首位管理员

支持 Windows 和 macOS，推荐使用 [Node.js](https://nodejs.org/) 22 或 24。网站使用 Node 内置模块，无需执行 `npm install`。如果从 GitHub 下载 ZIP，请先解压整个项目。

1. 如需初始化管理员，在 macOS 双击 **创建管理员.command**，在 Windows 双击 **创建管理员.cmd**，或在项目目录运行 `node create-admin.mjs`。命令创建名为 `admin` 的账号，并在该终端显示一次随机密码。请当场保存。再次运行会提示管理员已存在。网站运行期间也可以初始化。
2. 在 macOS 双击 **启动网站.command**，在 Windows 双击 **启动网站.cmd**。默认浏览器将打开 [本机首页](http://127.0.0.1:4173)。脚本核对正在运行的服务与启动脚本同目录的构建指纹。如果端口被旧服务占用，关闭旧服务窗口后再运行。保留服务窗口，用 Ctrl+C 关闭。也可在项目目录运行 `node launch.mjs`。
3. 用 admin 登录，进入 **管理后台 → 模型接口 → DeepSeek**。已保存密钥时可直接点击 **测试连接 → 设为当前**。首次配置时先进入 **编辑** 并保存。预设地址为 `https://api.deepseek.com`，模型名为 `deepseek-flash`。也可新增兼容 Chat Completions 的接口或切回离线解析。
4. 在 **Agent 提示词** 点某条样例的 **用于试跑 → 保存并试跑**。后台显示原文、提取字段和追问，试跑只返回草稿结果。编辑提示词后可试跑再发布，展开历史版本可回退。升级会保留自定义发布版本。已有独立草稿时，可保存其中的内容后点 **载入内置新版** 试跑新默认。云端模式会发送需求原文、所选菜单、时间及提示词样例。

如果 macOS 提示脚本没有执行权限，在项目目录运行 `chmod +x 启动网站.command 创建管理员.command` 后再双击。

## AI 拼单助手

在首页注册或登录。直接在聊天框里说想拼的商品、预算和取货时间，也可从商品菜单开始。助手会查询目录和等待中的拼单，列出价格、取货点和原因。可继续修改条件，或按编号发起、加入与确认。双方确认完成后，在 **已配对** 或 **我的请求** 中打开订单，查看对方昵称、WhatsApp 号码和 **在 WhatsApp 联系** 链接。旧账号可以在 **个人资料** 补填带国家或地区区号的号码。

### 下单前确认时间和位置

发起、加入或确认成单时，先在确认窗口选择取餐时间和宿舍楼，再提交。输入「算我一个」等同意语句也不会跳过这一步。新拼单可选推荐时段或自定义时间；时间改变时先重新报价，不会自动发布。加入已有拼单时按该单约定的共同时间取餐。


聊天沿用管理后台启用的当前模型接口与密钥。旧配置只有一个启用且已保存密钥的接口时，助手会复用该接口。多个接口可用时，通过管理后台指定当前接口。模型接收本账号的对话与订单上下文，服务端核验它给出的操作。接口失败时可在聊天里重试，也可使用快捷选项。

点击聊天标题旁的 **等待拼单** 可查看当前目录的等待请求，按店铺关系、时段、商品类别和等待状态筛选。点 **查看详情** 会在聊天内显示加入条件和预计应付，随后可单独确认加入。

### 对话行为约定

助手的目标只有一个：让同学尽快把单拼成。服务端和提示词共同保证下面这几条：

- **报价必挂卡**：只要报出价格，就用 `show_refs` 把报价卡摆出来。只写在话里不算「报过价」，下一轮就办不了。
- **同意后核对**：用户说「同意」「算我一个」时，进入时间和位置确认，不由模型代为提交。
- **人话数字也算报价**：助手说「七块五」和说「RM7.50」同样算报了价，服务端会自动把对应的报价卡补出来。
- **内部标注不外泄**：`[报价卡：…]`、`【系统通知】` 这类只给模型看的标注不会出现在给用户的话里。
- **查不完也不晾人**：模型把本轮查询次数用完时，服务端拿这一轮已经查到的报价直接回话，并附上报价卡，而不是回一句「没查到」。
- **查不到就给方向**：服务端保留硬约束和已拒绝的策略，在已允许的范围内比对当前目录和等待订单。超出范围的候选须先批准条件调整，再核对新报价。

### 本次任务要求与重新规划

展开 **我的要求** 可以修改单项条件、撤销拒绝记录，或者在没有待处理拼单时开始新任务。比如「最好 18:30，可以晚十分钟」保留 18:30 为理想时间，允许查到 18:40。「最晚 18:35」会额外限制候选，原来的预算和商品要求继续生效。

主推方案和备选按当前排序重新计算。需要调整条件的卡片先列出更改，再让用户批准并重新报价。有伙伴退出、商品售罄或报价变化时，打开的页面会显示新方案及差异。关闭页面后不会收到更新。已确认的订单可继续从订单页查看。

连续变化演示在 [本地验收步骤](docs/task-planning-demo.md)。

### 18:30 奶茶演示

可以在同一普通浏览器配置文件中打开三个标签页，分别使用测试账号及号码。

1. C 在 **庭院茶屋** 选择 1 杯乌龙奶茶，取货时间选 **18:30**。
2. A 在 **暮色茶铺** 选择 2 杯经典奶茶，取货时间选 **18:30**。点击 **查看推荐** 可以看到庭院茶屋的拼单，再点 **继续等这家**。
3. B 在暮色茶铺选择 1 杯经典奶茶，也选 **18:30**。A 的对话会显示合单离最低起送金额差 **RM2.00**。A 选择 **茶冻 → 确认加购**，随后双方会看到配对成功弹窗。A 预计实付 **RM14.00**，B 预计实付 **RM6.00**。

目录可提供 `pickupSlots`（明确的取货时段）、`items[].stock`（服务日总库存，已成团数量由平台扣减）、`items[].category`（相似商品分类）、`items[].countsTowardMinimum`（是否计入起送金额，默认计入）及 `offers[].type: "fee-waiver"`（免除订单配送费）。已有目录未填写库存的商品可按原规则下单。加购推荐需要明示在库。

### 餐厅配送分类与同楼拼单

- **一类**（目录字段 `deliveryClass: 1`）直送宿舍楼下。
- **二类**（`deliveryClass: 2`）仅送学校门口。发起或加入时选择是否愿意去校门口拿整单，再带回宿舍楼下。成单时优先从愿意的人中安排一位，若全员不愿意，则从组内随机指定一位。取餐人显示在订单详情。取餐安排不改变各成员应付金额。
- 两类都只匹配同一栋宿舍楼。下单时可快捷选择 LY1–LY9 或 D1–D6。旧请求若未登记栋号，请重新提交后再与新请求匹配。
- 管理员可在商家目录的预览里设置配送分类并确认启用。未标记的商家按二类处理。

## 旧版双账号演示

导航中的 **我的请求** 可打开原有的需求发布页。“选择餐厅”下方显示演示商家和真实商家的数量。内置演示目录共 14 家，所有演示商家使用固定演示时钟。

管理员可从 **管理后台 → 管理和生成演示商家 → Generate a demo merchant** 打开网页生成器。展开 **View generation prompt** 可以选中并复制完整提示词。启用云端模型后，在 **Menu theme** 写入主题，例如“马来校园茶饮，合单分摊配送费”，点击 **Generate draft**。网页会校验并预览草稿。核对菜单、价格和规则后点击 **Confirm and activate**，普通用户就能选到新商家。

在同一浏览器配置文件中打开两个普通标签页，分别登录 A、B。每个标签页保留自己的登录身份，刷新同一页可继续使用。系统升级后请在原先使用 Cookie 登录的标签页重新登录。密码至少 10 个字符。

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

**本地数据。** 默认保存在 Git 忽略的 `.local/`。账号密码以独立随机盐和 scrypt 哈希存储。模型密钥及 WhatsApp 号码保存在服务端本机状态文件，具有该文件读取权限的人可以读取这些信息。备份时应保护整个目录，包括 `board.json.admin`。自定义 `CAMPUS_STATE` 时，初始化与启动使用同一路径，每份数据仅启动一个服务进程。旧目录在首次运行时继承，旧版匿名请求保留在管理员的“目录与演示”中。

## 验证命令

在本目录运行。浏览器脚本需要 Playwright 和 Chrome，网站本身无需安装二者。

```powershell
node --test test/*.test.mjs
node test/browser-assistant.cjs
node test/browser-members.cjs
node test/browser-tabs.cjs
node test/browser-group-order.cjs
```

测试使用临时数据和临时账号。`browser-group-order.cjs` 默认验证离线流程。PowerShell 中设置 `$env:CAMPUS_BROWSER_REAL_MODEL='1'` 后再运行该脚本，可用现有配置的模型验证同一流程。该测试只发送预设的合成需求，并使用新的普通 Chrome 配置文件。运行结束后临时数据和浏览器配置会清除。

## 普通账号数据清理

在项目目录运行 `node cleanup-members.mjs` 查看只读预演。命令读取 `CAMPUS_STATE` 指向的存储，默认使用 `.local/board.json`，同时读取对应的 `.admin` 管理员文件。报告列出各类删除数量、混合归属及本次删除范围的 `scopeFingerprint`。清理前确认范围并停止所有使用该数据文件的服务。确认后运行 `node cleanup-members.mjs --apply <scopeFingerprint> --server-stopped`。未知归属、管理员引用、混合拼单或范围变化会阻止执行。

命令在数据文件旁的 `cleanup-backup-*` 目录保存主数据和管理员文件原件。恢复时停止服务，将备份的 `board.json` 与 `board.json.admin` 分别复制回配置的主数据路径及其 `.admin` 路径，再重启网站。备份含账号资料、密码哈希和模型配置，请存放于受控的本机目录。

## 原版英文演示说明

下面的说明描述管理员从“目录与演示”进入的旧版展示工具及其比赛材料。该入口位于 `/admin-demo`，个人账号的请求通过首页管理。
A student leaving class at 12:20 has until 12:50 to collect lunch. A second student wants a meal from the same counter. This local English web app checks whether their pickup windows overlap and whether **each student** would benefit after solo discounts and fees. A request stays on the board so a later arrival can unlock an offer.

## Run the prototype

Use Node.js 22 or 24. From the project directory run:

```sh
node server.mjs
```

Open **http://127.0.0.1:4173** in a browser. The core application needs no installation, network connection, API key or model download. One Node process owns one board. Stop it with Ctrl+C. Set `PORT` to change the port, or `CAMPUS_STATE` to use a different state file. Use a separate state file for each running server. The default store is `.local/board.json`. The local URL works on the computer running the server.

**Demo controls → Reset demo** restores the two fictional students, original menu, simulated offer and frozen 1 December 2026, 12:10 MYT clock. The separate public board uses current Malaysia time. Its directory starts empty. A reset preserves public merchant data and public requests.

## Multi-person orders

Sign in and open **多人拼单 / Multi-person orders**. Add several items to your own basket, enter other participants' draft requirements, or paste the three-person drink example from the [reproducible demo](docs/multi-orders-demo.md) into the assistant. Each participant uses their own account and invitation code to claim a draft and confirm only their own part. The organizer can compare and select plans. Each suborder is submitted separately once its members confirm.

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


