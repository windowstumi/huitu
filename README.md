# 辉图AI — AI 创作平台

项目分为三个独立 npm 工程，使用 Node.js 22.13+。各端有自己的依赖、锁文件和配置。

产品名称统一为“辉图AI”，npm 包名使用 `@huituai/*`。改名前的本地登录缓存和 JWT 令牌保持兼容，退出登录会清除新旧缓存。微信 AppID 与 uni-app 应用身份标识沿用原值；它们标识已有应用，不是展示名称。收费联调脚本使用 `HUITUAI_USER_TOKEN`，也兼容旧变量 `LUMEN_USER_TOKEN`。

| 工程 | 技术 | 默认地址 |
| --- | --- | --- |
| server | NestJS / TypeORM | http://localhost:3001 |
| client | uni-app / Vue 3 | http://localhost:5173 |
| admin | Vue 3 / Element Plus | http://localhost:5174 |

## 分别启动

也支持在**仓库根目录**执行以下命令，无需先进入子目录：

```powershell
npm run dev          # 一次启动 API、客户端和管理端
npm run dev:server   # 仅启动 API
npm run dev:client   # 仅启动客户端
npm run dev:admin    # 仅启动管理端
npm run check:dev    # 检查 Node、依赖和端口，不启动服务
```

根目录仅提供启动器，三个工程依然独立维护自己的 npm 依赖和锁文件。首次运行会按各端锁文件安装依赖，并执行 setup；已有配置不会覆盖。旧版 `apps/`、根目录 `.env` 和根目录 `node_modules` 不再是新版本使用的配置或依赖目录。管理员配置请查看 `server/.env`。

推荐 Node.js 24 LTS，最低 22.13。本机若存在 Codex 自带的 Node 24，根目录启动器会自动选择它；其他机器请安装新版 Node，或将 `HUITUAI_NODE` 设置为新版本 node 可执行文件的完整路径。若 npm 命令本身无法运行，需要先修复 Node/npm 安装或 PATH。

Windows 上若 `npm` 本身报错或无输出，可在仓库根目录执行 `./start-dev.ps1`，脚本会选择可用的新版本 Node 并绕过旧的 npm.cmd。仅启动一端可用 `./start-dev.ps1 -Target server`（也支持 client / admin）。本机已安装 nvm 的话，可安装并切换到 Node.js 24 LTS 后再使用常规 npm 命令。

如果提示端口占用，先关闭此前启动的相同服务，再重新运行；默认 API 是 **3001**，不是旧版的 3000。退出使用 Ctrl+C，启动器只停止本次创建的进程。

在三个终端里分别进入对应目录。首次运行执行安装和初始化，后续仅需 npm run dev。

服务器：

```powershell
cd E:\huituai\server
npm install
npm run setup
npm run dev
```

客户端：

```powershell
cd E:\huituai\client
npm install
npm run setup
npm run dev
```

管理端：

```powershell
cd E:\huituai\admin
npm install
npm run setup
npm run dev
```

## 数据与真实接口

客户端的模型、价格、账户、作品、订单和流水均读取服务器 API；管理端统计读取数据库实际记录。没有静态示例作品、演示生图、体验登录或模拟充值接口。

首次启动仅创建管理员和数据库结构，不生成示例模型、套餐、用户或订单。管理员凭证见 server/.env 的 ADMIN_USERNAME 和 ADMIN_PASSWORD。

在管理端“模型与接口”添加真实供应商：填写模型标识、HTTPS API 地址、密钥、支持尺寸、售价及成本，然后上架。仅配置了密钥的真实模型对用户开放。密钥加密保存在数据库中，前端无法读取。修改 server/.env 不会覆盖数据库模型。

图片请求使用兼容 OpenAI 的 /images/generations；带参考图使用 /images/edits。提交时冻结点数，返回图片后按实际数量结算。可确认失败释放冻结额度，上游费用或结果不确定时进入待核实，管理员核对后处理。真实请求消耗供应商余额，单价成本由管理员配置，并非供应商账单自动对账。

凡人 API 的基础地址应填写 `https://fanrenapi.com/v1`，只填网站首页会请求到错误路由并可能返回 HTTP 405。系统对该供应商遗漏的 `/v1` 自动补全；其他供应商的地址和版本前缀仍按其文档填写。

管理端“网络与代理”可选择直连或 HTTP/HTTPS 代理，例如 `http://127.0.0.1:7890`（FlClash 的 HTTP / 混合端口，非 SOCKS 端口）。本机指运行 server 的机器，代理程序需保持运行。代理功能需 Node.js 24，不支持代理账号密码。设置保存到数据库，对新请求立即生效，重启后保留并优先于 `server/.env` 的 `UPSTREAM_PROXY_URL`；尚未保存时使用该环境变量。设置影响生图、图片下载、微信登录等服务器外部请求，本机 API 绕过代理。“测试已保存配置”向选定模型的供应商发送 HEAD 请求，不发起生图、不扣点；收到 HTTP 响应仅表示网络可达，不能证明密钥和生图权限有效。

目前支持每次 1～4 张图片、1 张参考图，允许的尺寸来自模型配置。结果验证后保存为 PNG，签名下载链接默认一小时有效，刷新作品列表会重新生成链接。

客户端“我的作品”支持删除整条作品卡片（一次生成任务及其全部结果）。删除只记录 `Task.deletedAt`，不删除数据库记录或图片文件；用户列表、最近作品与详情不再显示该任务，管理员仍可在“生成任务”查看图片、生成状态、作品状态（正常 / 已删除）及删除时间。删除不取消正在执行的生成任务，不改变算力冻结、扣费或结算，已发出的签名图片链接在原有效期内仍有效。

在线支付尚未接入，PAYMENT_MODE 必须为 disabled，无法创建充值订单。管理员可按实际业务通过带审计的调账接口分配算力；套餐可在管理端新增和编辑。视频生成尚未接入，入口保持禁用。

下一步接入微信支付的主体资格、证书密钥和域名准备见 [微信支付接入准备](docs/微信支付接入准备.md)。

## 微信登录与小程序

server/.env 配置 WECHAT_APP_ID、WECHAT_APP_SECRET；client/.env 配置相同的公开 WECHAT_APP_ID 和 PUBLIC_API_URL。微信 AppSecret 仅留在服务器。真实微信登录自动建立用户及零余额账户；H5 登录暂未接入。

```powershell
cd E:\huituai\client
npm run wechat:config
npm run build:mp
```

微信开发者工具导入 client/dist/build/mp-weixin。持续开发执行 npm run dev:mp-weixin 并导入 client/dist/dev/mp-weixin。小程序使用原生导航栏处理顶部安全区。

真机使用手机可访问的 API 地址，同时更新 server/.env 与 client/.env 的 PUBLIC_API_URL。正式环境要求 HTTPS，并配置小程序 request / uploadFile / downloadFile 合法域名。

## 检查与部署

当前 Linux 服务器的独立 API、宝塔管理端、地址与更新方法见 [Linux 部署说明](docs/Linux部署.md)。

API 独立部署优先看 [API独立部署](docs/API独立部署.md)。根目录 `npm run package:api` 生成仅 API 的 Windows 发布包，包含 Node 运行环境、生产依赖和服务安装入口；与管理端、客户端完全分开。

Windows Server + IIS 部署请看 [专门部署说明](docs/Windows%20Server%20IIS部署.md)。在根目录运行 `npm run package:iis` 可生成 API、管理端和 IIS/Windows 服务配置组成的发布包；不包含本地密钥或业务数据。

各端执行 npm run typecheck、npm run build。服务器和管理端执行 npm test，服务器执行 npm run smoke 检查实际 API 配置；这些检查不提交真实生成请求。server 的 npm run check:reference 是收费联调脚本，需要 HUITUAI_USER_TOKEN 及已有参考图，不应作为自动化测试运行。

本地使用 server/.local/database.sqlite，无需 Redis 或外部数据库。生产设置 DATABASE_URL 使用 PostgreSQL，先在受控初始化环境执行 server 的 npm run db:init，后续通过审阅过的迁移更新。当前队列与 API 同进程，仅支持单实例；重启时未结束的供应商请求转为待核实。

server/.env、数据库和上传目录应整体备份；不要提交密钥、个人数据和图片。正式发布还需要完成隐私政策、服务协议、内容审核和 AI 内容标识等要求。

历史开发规划保存在 docs，当前能力以本文件和各端代码为准。
