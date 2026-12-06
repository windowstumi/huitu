# 辉图AI 管理端

独立 Vue 3 / Element Plus / Vite 项目。需要 Node.js 22.13+、npm。

```powershell
cd E:\huituai\admin
npm install
npm run setup
npm run dev
```

后续启动只需 `npm run dev`。访问：http://localhost:5174。

本项目只加载本目录 `.env`：

```dotenv
PUBLIC_API_URL=http://localhost:3001
```

修改地址后重启开发服务，发布版本需要重新构建。管理员凭证查看服务端 `.env`，不写入前端配置。登录和管理操作需要连接运行中的服务器。

开发模式下浏览器调用本地 `/api`，Vite 按 `PUBLIC_API_URL` 将请求代理到后端，所以本地调试远程 API 不依赖远端允许 localhost 跨域。生产构建仍使用配置的 API 地址，或由 `runtime-config.js` 覆盖；独立部署到另一个域名时，服务端 `CORS_ORIGINS` 必须包含管理端的实际来源（协议、主机、端口，不含路径和末尾斜线）。浏览器能直接打开健康检查不代表跨域请求已获允许。

```powershell
npm ci
npm run typecheck
npm test
npm run build           # 输出 dist/
```

测试工具属于本项目，不借用服务端依赖。本目录可以独立复制、安装和构建，不依赖客户端或服务端的源码与依赖。

模型配置只支持真实 API，必须填写供应商密钥。概览中的价格与成本来自模型配置；可新增套餐，但在线收款尚未接入。
