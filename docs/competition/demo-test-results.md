# Competition Demo 本地验证记录

2026-12-13，基于 origin/main 66a22fa，Node 26.12.0，macOS。本轮未发布。

| 检查 | 结果 |
| --- | --- |
| npm test | 99/99，通过核心、HTTP、Worker SQL 与原有回归 |
| node .agents/skills/campus-agent-eval/scripts/evaluate-agent-quality.mjs | 5/5，原 Agent 基线 |
| node .agents/skills/campus-e2e-regression/scripts/pre-delivery-audit.mjs | 通过 |
| 现有 8 个 test/browser*.cjs | 无头 Chrome 全部通过，含正式账号、原管理员目录、双标签、多订单及移动端 |
| node test/browser-competition.cjs | Chrome 1366×850 和 375×850 两个独立上下文通过，覆盖首页、免注册、中英文、加入、确认、刷新、三个身份、切场景、重置和返回 |
| node test/worker-competition.cjs | esbuild 打包后在 Miniflare 4 本地 workerd 与 D1 上完成真实接口询价、加入、切换、确认 |
| git diff --check | 通过 |

浏览器脚本依赖 Playwright 与 Chrome，可指定 CHROME_PATH。Worker 测试额外依赖 miniflare@4 和 esbuild，本次安装在临时目录。业务启动不依赖这些包。

入口测试修改前匿名请求返回 401，修复后 /competition 和 /demo 均返回 200。HTTP 测试验证两份 Cookie、重启恢复、非法身份、正式账号及管理员接口拒绝、重置前后正式存档一致。核心测试覆盖三个场景、库存、拒绝第三人抢占、联系方式拦截、历史隔离。Worker 路由另用 SQLite 验证过期与并发冲突。

未验证真实 Sites 站点的静态资源绑定、访问策略和正式 Worker 集成，未进行公网负载测试或比赛手册逐条审计。详见 [操作与接口](demo-mode.md)。
