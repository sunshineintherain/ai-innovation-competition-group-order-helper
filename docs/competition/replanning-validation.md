# 动态场景与自主重规划 · 验证报告

> **English summary** — The Competition Demo Mode injects *real* business
> disruptions into an isolated demo space (partner leaves, item sold out, price
> up, fee up, window changed, promotion expired, store gone, new partner). Each
> event mutates the business data through the normal member/catalogue layer; the
> agent then detects that its own plan died, invalidates the dead quote, re-runs
> the normal search/optimisation tools under the user's *unchanged* hard
> constraints, and publishes a **Plan updated** card (previous plan → new plan,
> what changed, what stayed the same, what you can do next). It never creates,
> joins, cancels or accepts anything on its own — every transaction still needs
> the user's confirmation. 99 automated tests cover the behaviour; the full
> English operating script is in [dynamic-demo-guide.md](./dynamic-demo-guide.md).

---

## 一、整体链路

```
演示事件（管理员）
   │  demo-scenario.mjs —— 改真实业务数据（transact / 目录 / 请求）
   ▼
空间看板 state.spaces[id].board（与其他空间、正式网站完全隔离）
   │
   ▼
影响分析 replanner.analyzeImpact()      ← 与当前任务无关 → 直接不规划、不通知
   │
   ▼
重新规划 replanner.planReplan()         ← listOptions / crossTime / crossStore
   │      预算、时段、数量、拒绝加购 全部是硬约束，不放宽
   │      每个候选都要 revalidate() 再展示
   ▼
变更卡片（写入对话历史 role:'change'）
   │      原方案 → 新方案 / 变了什么 / 没变什么 / 下一步能做什么
   ▼
用户确认 → 走原有 guardedWrite（报价必须展示过 + 独立授权核验）
```

**为什么不是「前端换字」**：事件改的是看板里的库存、价格、配送费、时段、优惠有效期和成员请求；重规划调用的是 `optimizer.mjs` 的同一套工具；卡片里的每个金额都来自引擎计算。系统里没有任何「按场景编号返回固定推荐」的分支。

---

## 二、九项验证逐条对照

| # | 验证项 | 实现位置 | 自动化断言（文件 → 用例） |
|---|--------|----------|---------------------------|
| 1 | **真实数据变化** | `demo-scenario.mjs`：所有事件经 `board.mjs` 的 `transact`（withdraw / save / catalog）改真实数据 | `test/demo-scenario.test.mjs` → 价格事件后目录价格与重算出的组合总价都变了；售罄事件后 `stock === 0`；`test/dynamic-scenario.test.mjs` 用例 1 → 售罄后断言目录里的 `stock` 真的为 0 |
| 2 | **金额一致** | 变更卡片的金额直接取自 `listOptions` / `revalidate` 的返回值 | `test/dynamic-scenario.test.mjs` 用例 6 → 卡片上的 `newPlan.total` 必须等于当下 `listOptions` 算出的 `pay`；用例 1 → 卡片金额与引擎一致 |
| 3 | **硬约束未放宽** | `replanner.mjs` 的 `admissible()`：预算上限、时段宽度、数量、拒绝加购都只做减法 | `test/dynamic-scenario.test.mjs` 用例 1 → 新方案金额 ≤ RM12、时段仍是 18:30、无加购；用例 5 → 预算 RM7 无解时 `newPlan === null` 且 `nextActions` 含 `no_plan`；`test/replanner.test.mjs` 用例 6 → 预算永不放宽 |
| 4 | **拒绝偏好保留** | 用户原话被识别为拒绝加购 → `prefs.noAddons` → 工具层跳过 `findAddonOptimizations`，重规划层再过滤一次 | `test/dynamic-scenario.test.mjs` 用例 1 → 拒绝后所有新方案都不含加购；`test/replanner.test.mjs` 用例 5 → 拒绝后加购函数根本不会被调用 |
| 5 | **旧卡不可提交** | `natural-assistant.mjs` 的 `guardedWrite`：失效 ref 直接返回 `quote_invalidated` | `test/dynamic-scenario.test.mjs` 用例 1 → 事件后再提交旧卡，步骤结果必须包含 `quote_invalidated`；用例 3 → 旧卡进了 `invalidated` 列表 |
| 6 | **非相关事件不触发规划** | `analyzeImpact()` 先判断影响面，不匹配返回 `affected:false`，`planReplan` 返回 `null` | `test/dynamic-scenario.test.mjs` 用例 2 → 给另一家店涨价，`affected` 必须为 false；`test/replanner.test.mjs` 用例 4 同款断言 |
| 7 | **重复事件不重复通知** | 事件去重（`duplicate_event`）+ `createReplanGuard()` 的 `seen/markSeen` + `summaryFingerprint` 指纹 | `test/dynamic-scenario.test.mjs` 用例 3 → 重复事件被拒且事件序号不变；同一事件再规划返回 `null`，变化卡片数量不变；`test/replanner.test.mjs` 用例 7 → 并发、过期、重复、相同摘要全部被挡 |
| 8 | **不自动产生新交易** | 重规划模块不引用任何写入工具（`memberAction` / `transact` / `start_group` / `join_group` 都不调用） | `test/dynamic-scenario.test.mjs` 用例 1 → 重规划后没有新的成单组合；`test/replanner.test.mjs` 用例 9 → 断言重规划全程不触发交易 |
| 9 | **刷新恢复状态** | 变更卡片写进对话草稿的历史里，页面刷新即从状态重建 | `test/dynamic-scenario.test.mjs` 用例 6 → 重新 `naturalView()` 后变化卡片仍在，金额仍然一致 |
| 10 | **两个演示空间互不干扰** | 每个空间自带看板；事件只写 `state.spaces[id].board`，正式目录与另一个空间完全不动 | `test/dynamic-scenario.test.mjs` 用例 4 → A 空间涨价后 B 空间看板逐字节相同、正式目录逐字节相同 |

---

## 三、连续比赛场景（自动化）

`test/dynamic-scenario.test.mjs` 用例 1 完整跑完评委演示的那条线：

1. `One milk tea, under RM12, preferably at 6:30 PM and no later than 6:45 PM.`
   → 引擎给出多个真实方案（庭院茶屋 Oolong Milk Tea 单人 RM9.50、Jasmine RM10.00）。
2. `No add-ons please, I do not want to buy extra stuff.` → 拒绝被记录。
3. `It has to be 6:30 PM exactly, nothing later.` → 取餐时间收紧到 18:30。
4. 事件「新伙伴加入等待列表」→ 真实等待请求进入空间。
5. 用户看到可加入的报价（RM8.00）并确认 → 成组。
6. 事件「伙伴退出」→ 重新规划：旧卡失效、生成变更卡片、原方案（RM8.00 拼单）→ 新方案（RM9.50 独自拼），预算与时段没变。
7. 事件「备选商品售罄」→ 再次规划，售罄商品从方案里消失。
8. 事件「新伙伴加入」→ 再次规划，方案变回有伙伴的 RM8.00。
9. 用户明确确认 → 成单。

无解版本（用例 5）：预算 RM7 + 18:30 + 商店涨价后无任何方案满足，Agent 如实报告无解并给出「放宽哪一条」的选择，而不是硬凑一个。

---

## 四、测试运行结果

```
node --test test/*.test.mjs
→ tests 157 / pass 157 / fail 0
```

| 测试文件 | 用例数 | 覆盖 |
|---|---|---|
| `test/dynamic-scenario.test.mjs` | 6 | 连续比赛场景、无关事件、重复事件与旧卡失效、空间隔离、无解场景、金额一致与刷新恢复 |
| `test/demo-scenario.test.mjs` | 12 | 十种事件的真实状态变更、隔离、去重、版本、锁定单 |
| `test/replanner.test.mjs` | 12 | 影响分析、重新规划、排序、护栏、比较、双语 |
| `test/browser-scenario.cjs` | 浏览器端到端 | 控制台渲染与十种事件、真实改价、变化卡片、旧卡失效、无自动下单、无脚本报错 |
| 既有测试 | 126 | 引擎、看板、优化器、任务规划、what-if、运行时钩子、提示词版本、HTTP 全链路、取餐人 |

浏览器端到端（真实 Edge/Chrome，无头模式，七个套件全部通过）：

| 套件 | 覆盖 |
|---|---|
| `test/browser-scenario.cjs` | 控制台渲染十种事件、真实改价、变化卡片、旧卡失效、无自动下单、刷新恢复 |
| `test/browser-group-order.cjs` | 双账号身份隔离、模型降级与重试、改条件比价、犹豫不写入、授权建单与幂等重放 |
| `test/browser-assistant.cjs` | 对话 Agent 提示词沙盒、表单解析、演示商家生成、双账号匹配确认 |
| `test/browser-members.cjs` | 成员看板与拼单流转 |
| `test/browser.cjs` | 首页主流程 |
| `test/browser-import.cjs` | 文件导入、条款澄清、签名与汇总 |
| `test/browser-tabs.cjs` | 同一浏览器配置下多标签页身份保持与切换 |

交付前另跑仓库自带的两条技能流程：
`.agents/skills/campus-e2e-regression/scripts/pre-delivery-audit.mjs` 与
`.agents/skills/campus-agent-eval/scripts/evaluate-agent-quality.mjs`。

---

## 五、关键设计决策

1. **空间隔离用「换看板」而不是「给每个函数加参数」**。
   `scopedState(state, spaceId)` 把 `state.members.demo` 换成该空间的看板、`live` 置空，
   于是 `listOptions` / `revalidate` / `orderStatus` / `memberAction` 这些既有函数
   一行不用改就自动只看得到这个空间。写入时再把看板换回去。
2. **`pickupIncentive` 这类「服务端专属字段」的教训被沿用**：事件层永远不直接改报价卡，
   只改它背后的业务数据，报价由工具重新算出来。
3. **失效与提示分离**：`invalidated`（refs + 原因）负责「旧卡不能再提交」，
   `change`（历史项）负责「把变化讲清楚」，两者独立，页面刷新后都还在。
4. **取餐时间宽度由用户原话决定**：用户说「6:30 到 6:45」时窗口是 15 分钟，
   说「只能 6:30」时窗口归零；重新规划不会偷偷把 18:30 换成 19:00。
5. **重规划永远不写数据**：它只能读、算、排、解释。所有可能产生交易的动作都变成
   `nextActions`，由用户点确认后才走原有的 `guardedWrite`（含「必须先展示过报价」
   与独立授权核验）。
6. **浏览器端到端抓到过两个纯代码审查看不出来的 UI 缺陷**：① 控制台每次重渲染都把 `<details>` 重新建成收起状态，事件一触发面板就自己合上；② 渲染后那句「忙碌时禁用线程内所有按钮」把失效报价卡的 `disabled` 覆盖掉了，旧报价卡在页面上仍然可以点「确认发起」。两者都已修复并写成断言。
9. **任务模型是唯一真相，重新规划不再自己实现一套偏好**。
   主仓把用户要求收敛成了 `draft.task`（constraints 带 hard/soft 等级 + rejections），
   助手自己的判定器是 `assessOption(task, option, state)`。重规划器因此直接复用它：
   用户拒绝过的策略（拒绝加购、拒绝某店某商品）永远不会再冒出来，硬约束（预算、最晚取货、
   「只能 18:30」）也不会被重规划偷偷放宽。取餐时间宽度同样从任务约束推导：说死就是 0 分钟，
   说了区间就用区间宽度。**凡是「兜底 / 补牌」类规则，匹配条件必须和它要保护的那个维度对齐。**
10. **品类归一要跟着目录语言走**。服务端原来把任何 “milk tea” 都记成「奶茶」，
   英文目录（比赛演示用的就是英文店名）因此永远匹配不上，助手只会报 *product unknown*。
   现在的规则是：目录里有中文商品名才归一成「奶茶」，否则保留英文原词。
11. **同步草稿也要按空间作用域**。`syncNatural` 会在每次提交后给所有对话重算方案，
   如果它用全局看板重算，演示空间里的方案会被正式看板的方案覆盖（浏览器端到端抓到的真实缺陷）。
   现在同步时按人取「他能看到的看板」，演示空间与正式站点互不干扰。
12. **演示空间的合成伙伴住在 LY1**。主仓的配送规则要求同一栋宿舍楼才配对，
   所以演示空间固定一栋楼，事件造出的伙伴请求也带上班楼与取餐意愿；
   评委在确认面板选 LY1 即可成团，流程与正式站点一致。
7. **提示词用 `defaultsVersion` 平滑升级**：新增「用户用英文就英文回复」「拒绝加购后不再推」
   两条规则时，旧默认提示词登记进 `supersededChatPrompts`，老实例自动升级，
   用户自己改写过的提示词不会被覆盖。
8. **「同一家店同一个价位」不等于「用户看到过这个方案」**（本轮修掉的真实缺陷）。
   为了让「模型只在话里报了价、忘了挂卡」时用户仍能下单，服务端会把回复里同时出现店名与金额的卡
   记为已展示（`quoted`）。这条规则最初只比对店名和金额，于是回复里说的是 19:30 的无糖茶，
   却把同店 19:00 的两张卡也一起算成已展示：它们被排进「当前方案」列表，用户点下去拿到的是
   一个自己从没见过的取餐时段。修法是给 `quoted` 补上取餐时间匹配——时段对不上、回复正文里
   也没提这个时段的一律不算，与同函数里 `mentioned` 的口径保持一致。
   **教训：凡是「补牌 / 兜底」类规则，匹配条件必须和它要保护的那个维度对齐**，否则兜底会反过来
   污染状态。这个缺陷只有浏览器端到端（按用户真实点击路径走）才暴露，单测全绿时它一直躲着。

---

## 六、已知边界

* 演示空间使用固定的比赛目录（`fixtures/competition-demo.json`）与固定时钟
  （2026-12-01 12:10 MYT），保证评委看到的结果可复现；正式网站不受影响。
* 「伙伴退出」等事件作用在**尚未成单**的请求上；已成单的组合被锁定，事件会被拒绝
  （`locked_order`），已确认的金额永远不会被改写。
* 重新规划每轮最多 8 次工具调用、4 秒超时；超预算时如实返回已算出的结果或无解结论。
* 事件控制台只对管理员开放；普通同学只能看到空间代码与事件日志，看不到任何事件按钮。
* 未做自动部署；仓库仍按原流程走 PR 评审后合入 main。
