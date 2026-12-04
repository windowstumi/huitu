# 辉图AI 服务器

独立 NestJS 项目，提供登录鉴权、图片生成、任务队列、算力计费、订单和管理 API。需要 Node.js 22.13+、npm。

```powershell
cd E:\huituai\server
npm install
npm run setup
npm run dev
```

后续启动只需 `npm run dev`。健康检查：http://localhost:3001/api/health。

`npm run setup` 从本目录 `.env.example` 创建 `.env`，生成随机密钥及管理员密码，已有配置不会覆盖。管理员凭证见本目录 `.env` 的 `ADMIN_USERNAME`、`ADMIN_PASSWORD`。

配置、数据库和上传文件都在本项目内部：`.env`、`.local/database.sqlite`、`.local/uploads/`。本地默认 SQLite，无需 PostgreSQL 或 Redis；初次启动仅建库及创建管理员；模型和套餐由管理员通过 API 配置，不写入示例业务数据。

在管理后台配置真实模型的标识、HTTPS 地址、密钥、尺寸及价格。已配置模型的真实请求会产生供应商费用。微信 AppID/AppSecret 仅在本项目配置；H5 登录暂未接入。更换前端地址时同步更新 CORS_ORIGINS；更换服务器地址时更新 PUBLIC_API_URL。

```powershell
npm ci                  # 使用锁定版本干净安装
npm run typecheck
npm test
npm run build
npm start               # 运行 dist/main.js
npm run smoke           # 服务启动后检查认证和真实接口配置
```

`npm run smoke` 不提交生图或充值请求。`npm run check:reference` 会产生供应商费用，需要 HUITUAI_USER_TOKEN（真实用户令牌）及已有 .local/live-generation.png，仅供人工联调。

生产模式需要 PostgreSQL、HTTPS，使用真实模型，PAYMENT_MODE 保持 disabled。首次空库结构初始化在受控开发配置下设置 `DATABASE_URL` 后执行 `npm run db:init`；后续生产变更使用审阅过的迁移。当前仅支持单个 API/worker 进程，真实微信支付未实现。

备份时一并保存数据库、上传文件和用于解密的 `.env`。本目录可以独立复制、安装、构建和运行，不依赖客户端或管理端的源码与依赖。

## 运行日志

管理后台“生成任务 → 详情”会显示任务错误、底层网络错误码、请求阶段、耗时和该任务的脱敏日志。列表也提供“异常原因”列。详情接口为 `GET /api/admin/tasks/:id`，仅管理员可访问。

API 同时向终端和 `.local/logs/server-YYYY-MM-DD.jsonl` 写入结构化日志，每天一个文件，日期及 timestamp 使用 UTC。日志不依赖额外启动命令，开发和构建后运行均生效。

每个生成任务以 `taskId` 关联：`task.started` → `provider.request_started` → `provider.response_received` → `provider.request_completed` → `task.completed`。异常对应 `provider.request_failed` 和 `task.failed`。

日志包含调用阶段 stage、接口地址（去掉查询参数）、模型与尺寸、请求超时设置、耗时 elapsedMs、HTTP 状态、供应商 requestId 和底层 error.cause。网络错误可查看 code、syscall、address、port 和嵌套异常。图片下载、保存和结算阶段分别记录，便于区分生成失败与本地保存失败。

不记录请求体、完整提示词、图片内容、Authorization、API Key、微信凭证或上游响应正文。只记录提示词长度、参考图数量和图片字节数。日志仅供服务器管理员查看。

在服务器目录实时查看最新日志：

```powershell
$log = Get-ChildItem .\.local\logs\server-*.jsonl | Sort-Object Name | Select-Object -Last 1
Get-Content -LiteralPath $log.FullName -Tail 30 -Wait
```

按任务编号查询：

```powershell
Select-String -Path .\.local\logs\server-*.jsonl -SimpleMatch '任务完整编号'
```

旧任务已丢失的底层异常无法补录；新增日志仅覆盖更新后的请求。待核实任务仍需先核对供应商结果和计费，系统不会自动重试或自动退回冻结点数。

## 本地代理

Node.js 不会自动使用 Windows 系统代理。如果浏览器能访问供应商但服务器出现 `UND_ERR_CONNECT_TIMEOUT`，可在 `.env` 设置：

```dotenv
UPSTREAM_PROXY_URL=http://127.0.0.1:7890
```

此功能使用 Node.js 内置 `http.setGlobalProxyFromEnv`，需要支持该方法的新版 Node.js（当前机器 Node.js 24 可用）。服务器启动时生效，用于供应商请求、图片下载和微信等外部 HTTP 请求；localhost 流量绕过代理。代理程序必须保持运行。无代理的部署环境将该项留空，或填写该服务器实际可访问的代理，不要沿用本机回环地址。

连接阶段的默认 10 秒超时与 `REQUEST_TIMEOUT_MS` 的整体请求超时不同。增加整体超时不能修复不可达的直连网络；先检查代理、DNS 和网络连通性。不要关闭 TLS 证书校验。

## 移除历史模拟数据

旧版本升级时，先停止 API，再执行 node scripts/remove-demo.mjs。脚本先备份本地 SQLite，移除演示用户、模拟任务和充值，冲销其对真实账户的影响，保留真实用户和管理员调账。历史演示模型有密钥时改为真实模式，无密钥时下架。此脚本只支持本地 SQLite，PostgreSQL 需单独审阅迁移。
