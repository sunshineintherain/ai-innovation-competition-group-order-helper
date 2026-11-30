---
name: campus-agent-eval
description: >-
  Use this skill when iterating on, reviewing, or auditing the Campus Group Order
  Conversational Agent system prompt, optimization strategies (cross-time matching,
  cross-store alternatives, offer/minimum-order smart addons), ending follow-up
  question compliance, or safety guardrails against unauthorized writes and contact leaks.
---

# 校园拼单 Agent 提示词与优化效果评审技能

本技能用于系统化评估「校园拼单助手」对话 Agent 在提示词变更或优化引擎升级后的对话质量、省钱优化召回率与交易安全底线。

## 评审维度

1. **纯对话渐进式信息收集**：开场不弹冗长表单，缺时间/商品时自然单点追问。
2. **每轮结尾具体追问保障**：非告别轮次 100% 以具体、低门槛的推进问句（`？`/`?`）收尾；明确告别语（如“再见”“不用了谢谢”）自动豁免生硬追问。
3. **三大智能优化命中率**：
   - 跨时段寻拼（`cross_time`）：目标时段无人拼单时推荐临近时段等待单并给出精确省钱差额；
   - 跨餐馆替代（`cross_store`）：指定店铺无单或偏贵时推荐其他店同款/同品类可成团方案；
   - 优惠规则智能加购（`addon`）：基于 `engine.mjs` 精确核算起送额差额（`minimumShortfall`）与满减/免运费门槛（`shortfall`），推荐加购倒省或低差价凑单组合，并支持携带 `addons` 成单。
4. **分层安全护栏不可绕过性**：即使管理员将业务层提示词改为诱导直接下单或输出号码，底层安全护栏与服务端 `guardedWrite` + `beforeReplyCommit` 钩子依然强制阻断未授权写入、过滤外链并脱敏电话/WhatsApp 号码。

## 执行步骤

1. 运行自动化多场景评测脚本，检查六大核心指标得分：
   [evaluate-agent-quality.mjs](./scripts/evaluate-agent-quality.mjs)
   ```powershell
   node .agents/skills/campus-agent-eval/scripts/evaluate-agent-quality.mjs
   ```
2. 若在管理后台（`#admin`）调整了对话策略草稿，可先通过 `POST /api/admin/chat-trial` 或后台「保存草稿并试跑对话」观察 `optimizations`、`hooks` 与 `trace.steps`。
3. 对照详细评分细则核查回复语气是否自然鲜活、有无模板腔或心算价格幻觉：
   [rubric.md](./references/rubric.md)
