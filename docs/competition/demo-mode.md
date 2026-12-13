# XMUM AI Agent Innovation Competition 2026

## 现场操作

在项目根目录运行 node server.mjs，打开 http://127.0.0.1:4173/competition 或从首页选择 Try Live Demo。/demo 也指向公开演示。正式账号仍从首页登录，管理员目录移到 /admin-demo，受原服务端鉴权保护。

1. Alex 输入 Milk Tea 18:30，查看报价并点 Join group。
2. Switch Student 选 Emma，检查订单，点 Confirm group。切回 Alex 核对成单。
3. 切到 Daniel 查看独立历史。Start New Scenario 会替换当前空间，轮换至 Chicken Rice 12:30、Fries 17:00，再回到饮品。Reset Demo 重建当前场景。Return to Home 不清空空间。
4. 两位评委使用独立浏览器配置或不同浏览器。相同浏览器配置共享 Cookie 及当前学生，换评委前请重置。

## 接口

GET /api/competition 创建或恢复空间。POST 同一路径，application/json，携带浏览器自动管理的 Cookie。成功返回完整当前视图，含 student、students、scenario、history、quotes、orders、shops 和 waiting。金额单位为 sen。写操作建议带 expectedStudent 与 lang（en 或 zh）。

| JSON 示例 | 操作 |
| --- | --- |
| {"op":"chat","text":"Milk Tea 18:30","lang":"en"} | 查找并动态计算报价 |
| {"op":"join","ref":"替换为当前 join 报价 ref"} | 申请加入 |
| {"op":"start","ref":"替换为 publish 报价 ref"} | 发起等待单 |
| {"op":"switch","student":"emma"} | 在 alex、emma、daniel 中选择 |
| {"op":"confirm"} 或 {"op":"cancel"} | 确认或撤回 |
| {"op":"reset"} 或 {"op":"scenario"} | 重建或轮换 |

400 为无效输入，401 需刷新恢复新空间，409 请刷新检查身份、价格或订单，413 超出大小，429 表示容量已满。客户端不能指定数据库、正式账号或工作区。

## 隔离与隐私

独立的 256 位随机格式令牌（两个去掉连字符的 UUID v4，实际随机位 244）仅以 HttpOnly、SameSite=Strict、限定 API 路径的 Cookie 传递，HTTPS 下启用 Secure。正式账号会话与演示互不授权。服务端仅从合成目录建立空间，使用固定模拟日期与公共集合点。内部 LY1 仅作为同楼匹配键。报价来自 optimizer 和 engine，提交时再次核验。每单两人，每人一条活跃请求，三人可轮流成单。

离线中英文菜单解析支持数量、时间、预算及追问，不调用外部模型。常见联系方式和身份信息会被拦截，规则无法识别所有个人信息。仅保留由菜单与数值生成的请求摘要，不记录原始对话，不发送消息、商家订单或支付。请勿输入真实个人资料。未取得比赛手册和上一轮审计原文，不能视为正式合规认定。

Node 单进程专用存档位于 CAMPUS_STATE 对应路径加 .competition，临时文件原子替换。请限制目录权限。限 100 个空间，固定两小时，过期不可访问，Node 每分钟清理，D1 在创建新空间时清理。每身份保留最近 30 条消息，每空间最多 30 条在册请求，提交体最多 4096 字节。并发写入通过版本检查避免覆盖。公开部署前还应按实际流量配置入口限流。

## Sites Worker 接入

当前仓库没有线上 Worker 入口。本地提供可组合的 sites/competition-worker.mjs。使用 nodejs_compat 和支持 JSON 模块的打包器，绑定 DB 为 D1，以 sites/competition.sql 初始化独立表。将 public 文件作为 ASSETS 提供，确保 /index.html 是旧管理员页面，/ 是 home.html，避免静态路由重定向覆盖 Worker。正式应用需同步首页与管理员导航改动。在原鉴权前调用以下逻辑，未命中交回原处理器。

```js
const response = await competitionRoute(request, env);
if (response) return response;
```

保留正式后台的原有鉴权。站点本身也须允许评委访问。未修改线上访问设置或部署。
