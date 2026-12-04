# Windows Server + IIS 部署辉图AI

本方案：Windows Server 2019/2022/2025 x64 + IIS 10 + Node.js 24 LTS + PostgreSQL + WinSW。需要有管理员权限。建议至少 4GB 内存；2GB 机器先将生成并发限制为 1～2，不在服务器构建前端。

此目录提供发布配置和脚本，**尚未在你的远程 Windows Server 上执行**。本机已验证构建、配置文件语法与发布包内容；IIS 模块、证书、数据库和 Windows 服务需在目标服务器验收。

## 1. 部署结构

采用同一域名（以下 `ai.example.com` 必须替换成你的真实域名）：

```text
https://ai.example.com/            IIS 静态托管管理端
https://ai.example.com/api/...     IIS ARR 转发到 http://127.0.0.1:3001/api/...
                                     Node.js + 后台生成任务
                                     PostgreSQL
```

不使用 iisnode，不在 IIS 内运行 npm dev。Node 由 Windows 服务独立运行，IIS 只负责 HTTPS、静态文件和反向代理。IIS 应用池空闲不会停掉 Node worker。

推荐服务器目录：

```text
C:\HuituAI\
  www\                    唯一的 IIS 网站物理目录
    index.html
    runtime-config.js
    web.config
    assets\
  server\                 不放在 IIS 网站目录内
    dist\
    node_modules\
    package.json
    package-lock.json
    .env                  仅服务器本地保存
    .local\               上传文件和应用日志
  logs\                   Windows 服务包装器日志
  HuituAI.Api.exe          WinSW，可执行文件需要单独下载
  HuituAI.Api.xml
  Install-Site.ps1
```

不要把 `C:\HuituAI` 或 `server` 整体设为 IIS 网站根目录，也不要把 `.env`、私钥、数据库文件放入 `www`。

## 2. 本地构建发布包

在项目根目录：

```powershell
npm run package:iis
```

如提示缺少依赖，先在本地运行 `npm ci --prefix server`、`npm ci --prefix admin`。

命令构建 server 和 admin，将发布包输出到 `.local\deploy\iis-时间戳\`。把该目录的**内容**复制到服务器 `C:\HuituAI`。发布包不含本地 `.env`、业务数据、上传作品、依赖和任何密钥。

部署后管理端 `runtime-config.js` 默认使用同源 `/api`，无需将 localhost 地址写进生产浏览器。若以后拆成两个域名，将其改成：

```javascript
window.__HUITUAI_CONFIG__ = { apiBaseUrl: "https://api.example.com" };
```

不要填写 `/api` 后缀。修改后刷新浏览器即可，不需要重新构建；同时设置后端 CORS_ORIGINS 为实际管理端来源。双域名场景需要给 API 单独建立反向代理站点；默认 web.config 是同域方案。

## 3. 安装服务器依赖

1. 安装官方 [Node.js 24 LTS x64](https://nodejs.org/en/download)，确认 `node -v` 和 `npm -v` 正常。
2. 安装 [PostgreSQL Windows](https://www.postgresql.org/download/windows/)。本机数据库仅监听本机，默认 5432 不开放公网。
3. 在管理员 PowerShell 安装 IIS 角色：

```powershell
Install-WindowsFeature Web-Server,Web-Static-Content,Web-Default-Doc,Web-Http-Errors,Web-Stat-Compression,Web-Mgmt-Console -IncludeManagementTools
```

4. 安装微软 [URL Rewrite 2.1](https://www.iis.net/downloads/microsoft/url-rewrite) 和 [Application Request Routing 3.0](https://www.iis.net/downloads/microsoft/application-request-routing)，选择 x64。
5. 下载官方 [WinSW 稳定版](https://github.com/winsw/winsw/releases) x64 可执行文件，按该版本官方校验值校验，将文件命名为 `C:\HuituAI\HuituAI.Api.exe`，与 XML 同名并放在一起。本项目不打包第三方 EXE。

本方案不要求 ASP.NET Core Hosting Bundle，不要求 SQL Server，也不要求 Redis。

安装 API 运行依赖（在目标 Windows 上安装，不复制开发机 node_modules）：

```powershell
cd C:\HuituAI\server
npm ci --omit=dev
```

## 4. 数据库与服务器配置

用 PostgreSQL 管理工具创建登录角色 `huitu` 和数据库 `huitu`，数据库所有者设置为该角色。使用独立强密码，不要让应用使用 postgres 超级用户。

可以运行发布包中的 `Initialize-Config.ps1 -PublicOrigin https://ai.example.com`，它交互读取数据库账号密码，生成随机 JWT、加密密钥和管理员密码，仅写入 `server/.env`，不会覆盖已有文件。微信配置之后再自行填入。

将 `server\.env.example` 复制为 `server\.env`，逐项修改：

```dotenv
NODE_ENV=production
HOST=127.0.0.1
PORT=3001
TRUST_LOOPBACK_PROXY=true
PUBLIC_API_URL=https://ai.example.com
CORS_ORIGINS=https://ai.example.com
DATABASE_URL=postgresql://huitu:数据库密码@127.0.0.1:5432/huitu
JWT_SECRET=至少32字符的随机密钥
ENCRYPTION_KEY=另一个至少32字符的随机密钥
ADMIN_USERNAME=admin
ADMIN_PASSWORD=独立强密码至少12字符
PAYMENT_MODE=disabled
WECHAT_APP_ID=你的小程序AppID
WECHAT_APP_SECRET=你的小程序AppSecret
MAX_CONCURRENT_TASKS=2
STORAGE_DIR=.local/uploads
REQUEST_TIMEOUT_MS=240000
UPSTREAM_PROXY_URL=
```

数据库密码含 `@`、`#`、`:`、`/` 等字符时必须 URL 编码。不要沿用本地代理地址，除非服务器自身也有对应代理程序。

可以在管理员终端用 Node 的 `crypto.randomBytes(32).toString('hex')` 生成随机密钥，只将结果保存在服务器配置中，不发到聊天或 Git。

**已有数据库迁移**：本地 SQLite 不能改扩展名直接变成 PostgreSQL。若需保留用户、余额、订单或模型，先做专项迁移并核对流水，不能用空库启动冒充迁移成功。已有加密模型凭证必须保留原 ENCRYPTION_KEY，否则无法解密；换 JWT_SECRET 会让旧登录令牌失效。

仅首次创建**空数据库**时初始化结构。在 server 目录，将 `.env` 的 NODE_ENV 临时改为 `development`，执行：

```powershell
node dist/schema.js
```

成功后立即改回 `production`。此时没有开启 API，不影响公网业务；后续已有数据库升级必须使用审阅过的迁移，不重复自动同步结构。

手工验证后端能启动：

```powershell
node dist/main.js
```

另开终端访问 `http://127.0.0.1:3001/api/health`。成功后按 Ctrl+C 停止手工进程，再安装 Windows 服务，避免重复实例和端口占用。

## 5. 将 API 安装为 Windows 服务

检查 `HuituAI.Api.xml` 的 executable 路径是否与你安装的 Node 一致。服务默认用权限较低的 LocalService 账户，读取 server/.env。

管理员 PowerShell 分配权限：

```powershell
cd C:\HuituAI
icacls C:\HuituAI /grant '*S-1-5-19:(OI)(CI)RX'
icacls C:\HuituAI\server\.local /grant '*S-1-5-19:(OI)(CI)M'
icacls C:\HuituAI\logs /grant '*S-1-5-19:(OI)(CI)M'
icacls C:\HuituAI\server\.env /inheritance:r /grant:r '*S-1-5-32-544:F' '*S-1-5-18:F' '*S-1-5-19:R'
.\HuituAI.Api.exe install
.\HuituAI.Api.exe start
.\HuituAI.Api.exe status
```

LocalService 的 SID 为 S-1-5-19；Administrators 为 S-1-5-32-544，SYSTEM 为 S-1-5-18。不要把数据库、作品目录给 IIS 网站应用池写入权限。

在 Windows 服务管理器确认启动类型为自动，检查 PostgreSQL 也自动启动。API 因启动时数据库尚未就绪而退出时，WinSW 每 10 秒尝试重启。仅运行一份服务，不能再同时执行 npm dev。

## 6. IIS 网站、域名与 HTTPS

### 还没有域名时：先在远程桌面内验证

纯净服务器可以先完成软件安装并创建 PostgreSQL 用户和空数据库，运行：

```powershell
cd C:\HuituAI
.\Initialize-Config.ps1 -LocalPreview
.\Install-Site.ps1 -SiteName HuituAI-Preview -LocalPreview -ConfigureArr
cd server
node dist/main.js
```

`Initialize-Config.ps1` 会让你输入数据库连接信息，并生成随机密钥和管理员密码。打开服务器远程桌面内的浏览器，访问 `http://127.0.0.1:8080`，登录管理端；管理员密码在 `server/.env` 中。Node 与 IIS 都只监听回环接口，外部电脑不能直接访问这个测试站点。

本机验证模式的 NODE_ENV 为 development，连接 PostgreSQL 时会创建空库结构。此模式只用于没有公网用户的初次安装验证。此时先手工运行 Node，不安装带 production 环境变量的 Windows 服务。若 `.env` 已存在，脚本会拒绝覆盖，请手工修改或保存备份后处理。

有域名后，停止手工 Node 进程：将 `.env` 改为 `NODE_ENV=production`，PUBLIC_API_URL 和 CORS_ORIGINS 改为真实 HTTPS 来源，保留既有 JWT_SECRET、ENCRYPTION_KEY 和数据库内容；按第 5 节安装服务。停止本机预览站点，再使用不同站点名按以下步骤新建正式站点；新版安装脚本会在配置了域名与证书时自动加入 HTTPS 跳转。不应把预览站点直接改为公网 HTTP 绑定。

### 有域名和证书后：正式发布

将真实域名 A 记录指向云服务器公网 IP。在云安全组和 Windows 防火墙允许公网 TCP 80、443；3001、5432 保持不对公网开放。远程桌面 3389 仅允许你的管理来源。

将真实域名的 HTTPS 证书连同私钥导入“本地计算机 → 个人”证书存储。证书应覆盖网站域名，记录其指纹。续期后需更新 IIS 绑定。

以下脚本创建一个新站点，不覆盖现有网站。`-ConfigureArr` 会在**整台 IIS**启用 ARR 代理并将代理超时设为 5 分钟；如果服务器有其他网站，应先评估此全局影响，也可在 IIS 管理器中自行配置后不传该开关。

```powershell
cd C:\HuituAI
.\Install-Site.ps1 -HostName ai.example.com -CertificateThumbprint 你的证书指纹 -ConfigureArr
```

默认新建 `HuituAI` 网站和 `HuituAI-Pool` 应用池，物理目录仅为 `C:\HuituAI\www`，无托管代码。脚本只绑定你的域名，不修改默认站点。

若手工操作：在 IIS 服务器节点打开“Application Request Routing Cache → Server Proxy Settings”，勾选 Enable proxy，Time-out 设置 300 秒。创建无托管代码应用池、静态网站，添加域名的 80/443 绑定和证书。发布包 web.config 仅包含 `/api` 代理和首页规则；手工发布 HTTPS 时另外在 URL Rewrite 中添加 HTTP 转 HTTPS 规则，或使用安装脚本自动生成。

精简版 web.config 支持带查询参数的签名图片下载，不再声明 modules、handlers、requestFiltering、httpErrors 等可能受服务器委派锁定影响的配置节。上传大小及错误响应沿用 IIS 服务器设置（应用限制参考图 10MB）。如需调整 IIS 限额、错误透传或禁用已安装的 WebDAV，在 IIS 管理器中按站点处理。若改 Node 端口，必须同时修改 `.env` 和 `www/web.config` 中的代理目标。

不要用 IIS 的 Basic/Windows 身份验证保护整个网站，否则微信回调和小程序也会被拦截。API 自身采用令牌鉴权；后续接入支付时，支付通知路由必须按支付验签规则处理。

## 7. 验收

1. 本机 `http://127.0.0.1:3001/api/health` 返回正常 JSON。
2. 公网 `https://ai.example.com/api/health` 返回相同 JSON；HTTP 地址跳转到 HTTPS。
3. 公网域名首页打开管理端，能登录并读取模型列表。
4. 浏览器开发者工具确认请求目标为域名 `/api/...`，没有请求访问者的 localhost，也没有混合内容或跨域错误。
5. 小程序 `client/.env` 的 PUBLIC_API_URL 改为该域名，重新构建，配置微信 request / uploadFile / downloadFile 合法域名。
6. 新建一条经授权的真实生成任务，验证上传、状态轮询、作品预览及签名下载；此步骤可能消耗供应商额度。
7. 在没有生成任务执行时重启 Windows，确认数据库、API 服务及 IIS 自动恢复。运行中的生成任务遇到服务重启会进入待核实，不会盲目重试。

故障定位：

| 现象 | 优先检查 |
| --- | --- |
| IIS 500.19 | URL Rewrite / ARR 未安装；配置节被锁；web.config 是否损坏 |
| IIS 502.3 | Node 服务未启动、3001 端口不一致或 ARR 超时 |
| 登录后空白 / 请求 localhost | 使用了旧前端；runtime-config.js 未部署或被缓存 |
| API 启动报 production 配置 | DATABASE_URL、HTTPS PUBLIC_API_URL、强密钥是否齐全 |
| PG relation 不存在 | 新空库尚未执行结构初始化，或已有库缺少迁移 |
| 无法保存图片 / 写日志 | LocalService 对 server/.local 和 logs 是否有写入权限 |
| 生成能完成但下载失败 | PUBLIC_API_URL、DNS、证书及签名查询参数是否保留 |

日志：应用日志在 `server/.local/logs`，Windows 服务日志在 `logs`，IIS 日志在其默认日志目录。

## 8. 更新与回滚

每次本地构建新的发布包，先备份服务端 `.env`、数据库和上传文件；等待进行中任务完成后执行 `HuituAI.Api.exe stop`。替换 server/dist 与 www 静态文件，保留 `.env`、server/.local 和 logs；依赖有变更时在 server 运行 `npm ci --omit=dev`。确认数据库迁移后启动服务，再做健康与登录检查。

不要将发布包整体覆盖数据库目录，不删除上传作品。保留上一版 dist 和 www 以便回滚；有数据库迁移时，代码回滚也必须评估数据库兼容性。
