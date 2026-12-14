# 12 月 14 日 · Sites 整合复测与可复制开发提示词

## 版本及测试边界

GitHub main 32a685bdfa9d17eb5c30ca019d9e38fe9c3f2746 → Sites e969b608992f8ddf47a8441f3c36e0c76ab62346，保存版本 9。主项目业务逻辑按原样同步，Sites 增加路由、JSON 菜单、SHA-256、独立演示表、场景事件和进度适配。原有 D1 绑定和正式订单表保持不变。

| 入口 | 当前能力 | 展示注意事项 |
|---|---|---|
| /competition 或 /demo | 英文访客、合成菜单、身份切换、搜索、申请、确认、刷新和重置 | 规则解析，未调用登录版大模型。切换场景会重新初始化数据 |
| / | 登录版助手、要求面板、试算、偏好与多人拼单 | 正式注册仍需要联系方式，不让评委填写真实信息 |
| /admin-demo | 旧版管理员看板 | 不向评委分发管理员权限 |
| 登录后的场景控制台 | 管理员创建空间及触发 10 类事件 | 与公开访客空间分离，访客无法直接触发这些事件 |

## 复测

在项目根目录运行。浏览器用例使用 Chrome、Playwright 和临时合成数据，CAMPUS_BROWSER_HEADLESS=1，CAMPUS_BROWSER_REAL_MODEL=0。

- node --test test/*.test.mjs，157 通过，0 跳过。
- node .agents/skills/campus-e2e-regression/scripts/pre-delivery-audit.mjs，通过。
- node .agents/skills/campus-agent-eval/scripts/evaluate-agent-quality.mjs，模拟模型 5/5。
- 逐个执行 test/browser*.cjs，13 组日志均报告通过。browser-competition-sites 是离线回放，与下列部署包测试分开。
- 进入 sites-campus 运行 node sync-upstream.mjs --check、node build.mjs、node --check dist/server/index.js、node --test test-worker.mjs，103 个文件一致，4/4 通过。
- 进入 sites-campus 运行 node test-competition.cjs、node test-mobile.mjs。前者首次启动预览路径错误，已修正并要求 PASS 标记。复测覆盖 1366 和 375 像素、切换身份、完成拼单、双工作区隔离、刷新和重置。后者覆盖 390 像素正式账号和管理员表单。两组均通过。
- 未运行付费模型评测。未操作生产账号及正式订单。浏览器与 Worker 通过不代表自然语言理解全覆盖。

## 额外复现

在根目录运行 node docs/competition/probe-guest-dec14.mjs。原始结果见 outputs/dec14-guest-probe.jsonl。金额单位为 sen。每组重建访客状态。下列 6 组均没有提交订单。

| 编号 | 操作 | 本地实测 | 优先级 |
|---|---|---|---|
| A | One Milk Tea at 18:30 under RM1 → No add-ons this time | 首轮无解，次轮商品和预算字段消失，出现 RM6.50 报价 | P0 |
| B | One Milk Tea at 18:30 under RM12 → Change the budget to RM8 | 正确保留奶茶、时间和数量，预算更新为 800 | 保留该回归 |
| C | One Milk Tea at 18:30, no later than 18:45, under RM12 | 返回 5 张卡，包括 19:00 | P0 |
| D | One Milk Tea at 18:30 under RM12 → What if I increase my budget to RM15? | 原预算直接变为 1500 | P0 |
| E | 同样的 RM12 首轮 → No store changes | 商品和预算丢失 | P0 |
| F | 一杯奶茶，18:30，预算1元 → 这次不加购 | 与 A 一致 | P0 |

## 如何用下列提示词

依次执行 1–3，再按时间选择 4–6。每次把公共要求与对应段落一起发给 Codex。后两轮可在代码稳定后执行。

### 公共要求

在 D:\ai innovation competition 基于当前实际版本开发。先检查 Git 状态、适用 AGENTS.md、项目测试和主项目与 sites-campus 的同步关系。直接实现、写回归并复测。使用 campus-agent-eval、campus-e2e-regression、verification-before-completion，定位缺陷时用 systematic-debugging 和 tdd。授权按需创建两个 Subagent，一个独立设计失败用例，一个审查业务边界与回归，主 Agent 负责实现和集成。先分配文件，避免互相覆盖。共享业务逻辑改主项目，不手改 upstream 镜像。用合成数据验证 Node 及实际构建后的 Worker。保护未提交改动，不动归档、真实数据、密钥或线上版本。本轮只做本地修改。汇报复现、根因、改动、命令和失败项，模拟与真实模型结果分开。

### 1 · P0 保留访客条件并强制截止时间

请先执行 docs/competition/probe-guest-dec14.mjs，将 A、C、E、F 转为先失败的自动化测试，B 作为正向对照。检查 competition-core.mjs 中 search 对 previous、clock 和 session.prefs 的处理。复用 task-planner.mjs 中适合访客的结构化约束和增量编辑逻辑。未明确修改的字段保留原值，分别识别理想时间、截止时间和允许窗口。明确拒绝加购或换店不应清空预算或商品。不知道指哪家店时只问一个具体问题。过滤和提交核验必须同时满足预算及截止，过期旧卡不可提交。验收要求 RM1 仍无解，18:45 后无可提交报价；换序、中英文、刷新和新任务重置均有测试。访客只持久化菜单派生字段，不保留原始个人信息。

### 2 · P0 将假设试算与正式修改分开

请把 D 转为回归测试，检查 what-if.mjs、competition-api.mjs、competition-core.mjs 和 public/competition.mjs。对 What if、假如、如果等试算使用独立候选和状态快照。试算期间原预算保持 1200，正式订单及有效报价不变。展示差额和可行性，明确应用后才更新到 1500，放弃则完全恢复。正式要求或库存改变后旧试算不可应用。覆盖重复点击、并发切换身份、刷新和旧报价。全程不得自动发布或加入。

### 3 · P0 让评委体验动态事件

请比较 competition-core.mjs、demo-space.mjs、demo-scenario.mjs、replanner.mjs 和公开演示页面。兼容现有合成数据的前提下，优先复用共享规划器和事件校验。给访客提供仅限本人工作区的伙伴退出、商品售罄、新伙伴出现按钮。不得开放管理员路由、写正式表或转发真实联系方式。每次真实修改合成状态并按最新版本重算，展示原方案与新方案差异及无解原因。重复事件不得重复通知或产生交易。测试两个独立浏览器互不影响、刷新恢复、旧卡封禁和用户确认。保留一键重置。区分本地规则与实际模型调用，不伪造模型进度。

### 4 · P1 精简访客报价和英文界面

请针对 C 中五张候选和 public/competition.mjs 的 quote 渲染复用 decision-comparison.mjs，选择一个主推和最多两个有明显差异的备选。加入保留要求、尽快成团、优先低价三种真实排序。服务端提供原价、实付、节省、等待时间和匹配状态。增加可编辑 My Requirements，并为无解提供一个待批准的最小调整。用有差异的合成数据验证首选确实变化。在 375、390、1366 像素检查英文长文案、中文切换、键盘与失效卡。避免把跨店替代写成合并结算。

### 5 · P1 确保多实例和连续演示可靠

请检查 sites-campus/build.mjs 的字符串抽取、worker.mjs 的进程内进度、sites/competition-worker.mjs 的 100 个工作区上限和 competition-api.mjs 的两小时到期机制。用本地 SQLite 和多 Worker 实例复现跨实例进度缺失、过期、并发写冲突及第 101 个新会话的行为。对无法获取的阶段提供诚实降级。容量耗尽时给出明确英文恢复指引，不丢弃活跃工作区。对构建抽取标记变化增加失败保护，验证共享文件及迁移一致。不要在生产做压力测试或清理数据。

### 6 · P1 真实模型评测与比赛证据

请基于已修复的访客流程和登录版 Agent 分别评测。先检测可用模型配置及已有费用授权，不输出任何凭据。用至少 12 组中英文合成任务覆盖预算、拒绝、时间收紧、试算、失效和无解。分别报告规则解析、模拟模型、真实模型、打包 Worker 的通过数及分母，检查订单写入数、硬约束、金额、延迟和失败原因。没有真实模型授权时只运行非付费部分并说明缺口。生成英文验收表和 3 分钟现场演示稿，明确每一步用哪个入口、是否调用模型、哪些数据为合成。不得把访客规则解析说成云端模型。用实际截图和数字更新材料，禁止编造用户反馈。

## 线上复核

Sites 第 9 版部署状态 succeeded。https://campus-group-order-helper.finitejoy64.chatgpt.site/competition 已能直接进入英文合成场景。线上输入 C，生成 5 张卡，包含 19:00、RM9.50 的超时方案。刷新后报价仍在，改用 /demo 保留相同工作区，未跳转到管理员登录。订单区始终显示 No orders yet。其余 A、B、D、E、F 仅在本地运行。
