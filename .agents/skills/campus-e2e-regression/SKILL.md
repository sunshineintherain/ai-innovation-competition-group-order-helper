---
name: campus-e2e-regression
description: >-
  Use this skill before completing feature changes or releases to run full-stack
  static verification, build fingerprint checks, unit tests, HTTP integration tests,
  and headless Playwright browser E2E regressions for Campus Group Order Assistant.
---

# 拼单对话端到端回归验证技能

本技能封装了「校园拼单助手」交付前的全链路自动化校验与端到端回归流程，避免遗漏构建哈希注册、静态白名单、CSP 违规或跨页面回归问题。

## 验证流程

### 第一步：运行交付前静态与安全基线审计
执行审计脚本，自动检查全部 `.mjs`/`.cjs` 语法、`release.mjs` 构建指纹完整性、`server.mjs` 静态资源白名单、无残留旧版快捷模式死代码、无内联事件违反 CSP 以及无敏感密钥泄露：
[pre-delivery-audit.mjs](./scripts/pre-delivery-audit.mjs)
```powershell
node .agents/skills/campus-e2e-regression/scripts/pre-delivery-audit.mjs
```

### 第二步：运行全量单元与 HTTP 集成测试
运行 `test/*.test.mjs`（涵盖 `engine`、`optimizer`、运行时钩子、`agent` 双提示词版本管理、`member-board`、`http` 全链路对话与沙盒试跑）：
```powershell
node --test test/*.test.mjs
```

### 第三步：运行无头浏览器端到端回归测试
依次验证核心浏览器测试套件（注意为 `browser-group-order.cjs` 设置 `CAMPUS_BROWSER_HEADLESS=1`）：
1. `CAMPUS_BROWSER_HEADLESS=1 node test/browser-group-order.cjs`：纯对话寻拼、降级重试、跨时段/加购/成单与 WhatsApp 联系弹窗；
2. `node test/browser-assistant.cjs`：纯对话模式下菜单联动、等待单抽屉、优化推荐、加购成团与历史联系人；
3. `node test/browser-members.cjs`：管理员后台配置、对话提示词试跑/发布/回退与传统选单页回归；
4. `node test/browser-tabs.cjs`：同浏览器 Profile 多标签页独立身份隔离；
5. `node test/browser.cjs` 与 `node test/browser-import.cjs`：`/demo` 英文目录与响应式无溢出校验。
