# 只部署 API（与前端完全分开）

本包仅含 Windows x64 Node API、生产依赖、Node 运行环境、官方 WinSW 服务包装程序和独立配置。没有管理端、客户端或前端 www 文件夹。无需在目标服务器运行 npm install 或 npm run dev。

目标系统：Windows Server 2019/2022/2025 x64，自带或已安装 .NET Framework 4.6.1 以上（WinSW.NET461 使用）；数据库使用你已安装的 PostgreSQL。包内 HuituAI.Api.exe 是 WinSW 服务包装器，runtime/node.exe 是官方 Node 运行环境，不是把 TypeScript 编译成了原生单文件 EXE。

## 第一步：部署文件

在服务器新建 `C:\HuituAI-API`，把本包内容完整解压进去。

```text
C:\HuituAI-API\
  HuituAI.Api.exe
  HuituAI.Api.xml
  Install-API.cmd
  Restart-API.cmd
  runtime\node.exe
  dist\main.js
  node_modules\
  .env.example
  .env                  自行复制或配置，不随发布包提供
  .local\              本机日志和图片，不随发布包提供业务数据
  iis-api\web.config   可选，仅 API 的独立 IIS 转发站点
```

只复制发布包内容，不要把整个项目当成 IIS 目录。

## 第二步：保留已有 API 配置

你之前的 `http://127.0.0.1:3001/api/health` 已能返回正常结果，因此优先把已经配置成功的 `C:\HuituAI\server\.env` 复制到 `C:\HuituAI-API\.env`。不要改动已正确的数据库用户名、密码、数据库名和 ENCRYPTION_KEY。

现阶段只验证 API，在这个 .env 内设：

```dotenv
HOST=127.0.0.1
PORT=3001
PUBLIC_API_URL=http://127.0.0.1:3001
```

无 HTTPS 域名时保留当前本机验证用的 `NODE_ENV=development`。这只供服务器本机验证，不直接开放为公网生产服务。生产模式仍要求 PostgreSQL 和 HTTPS PUBLIC_API_URL。

如果从未配置成功，复制本包 .env.example 为 .env，填写真实数据库连接、随机密钥及管理员密码。不要直接使用占位值。

旧上传文件不随本包迁移。如需保留旧作品，服务停止后把旧 `server\.local\uploads` 复制到新目录 `.local\uploads`（保留文件名）。PostgreSQL 数据保持在原数据库中；如果过去使用 SQLite，切换数据库需另外迁移，不能用新空库替代旧数据。

## 第三步：安装 Windows 服务

先停止旧终端中的 API，避免占用 3001。若已安装名为 `HuituAI.Api` 的旧 Windows 服务，先在“服务”停止，并在旧安装目录使用旧包装器的 `uninstall` 命令移除注册。该命令只移除服务注册，不应删除数据库或上传文件；先确认旧服务名称和路径确实属于本项目。新安装脚本检测到同名服务会退出，不覆盖已有服务。

右键 `Install-API.cmd` → **以管理员身份运行**。它会检查配置、分配 LocalService 读写权限、安装服务并启动。完成后可以关闭安装窗口。

打开 Windows“服务”，确认 `HuituAI API` 状态为“正在运行”，启动类型为“自动”。不要再同时手工运行 node 或 npm dev。

## 第四步：只验收 API

在服务器远程桌面内打开浏览器：

```text
http://127.0.0.1:3001/api/health
```

应返回 `{"ok":true,"app":"辉图AI"}`。这就是这一阶段的完成标准，不涉及 8080、不涉及管理员登录页面、不需要 IIS。

如果失败，在 Windows 服务管理器确认服务状态，查看 `.local/service-logs` 和 `.local/logs`。服务安装成功不等于数据库连接成功。必要时可用包内 `runtime\node.exe dist\main.js` 手工排错，但先停止服务避免重复进程。

## 之后：独立的 API IIS 站点

需要接入 HTTPS、公网或小程序时，**为 API 单独创建 IIS 站点**，使用 `api.你的域名`，不要指向管理端目录：

```text
API 域名 → API 专用 IIS 站点 → http://127.0.0.1:3001
管理端域名 → 独立的静态网站（之后再部署）
```

API IIS 站点物理目录只指向 `C:\HuituAI-API\iis-api`。这个目录中只有转发配置，没有前端页面。安装 URL Rewrite 和 ARR，并开启 ARR 代理。API 域名绑定 HTTPS 证书，修改 `.env` 的 PUBLIC_API_URL 为 `https://api.你的域名`，TRUST_LOOPBACK_PROXY=true，NODE_ENV=production。CORS_ORIGINS 后续填写管理端的实际来源。重启 API 服务后访问 `https://api.你的域名/api/health`。

如果 API 域名根路径返回 JSON 404，这是正常的：API 没有首页。健康检查路径是 `/api/health`。

当前无需重新配置 IIS，也不要更改前端站点。待第 4 步完成后再做公网 API 发布。任何 .env、node_modules、runtime、dist 和数据目录都不作为 IIS 的静态网站根目录。

## 后续更新

开发机在项目根目录执行 `npm run package:api` 产生 API 独立包。若仅更新代码：等待生成任务完成，停止 HuituAI API 服务，替换 dist，启动服务。若依赖也变更：同时替换 node_modules 和对应 package.json/package-lock.json，按发布包整体更新。不要覆盖现有 .env、.local 或数据库。

先保留上一版文件以便回滚。数据库结构变化必须另做迁移。点击 Restart-API.cmd 可在确认后重启服务；也可直接通过 Windows“服务”操作。不需要重新安装服务，不需要重新部署前端。
