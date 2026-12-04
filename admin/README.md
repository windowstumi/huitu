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

```powershell
npm ci
npm run typecheck
npm test
npm run build           # 输出 dist/
```

测试工具属于本项目，不借用服务端依赖。本目录可以独立复制、安装和构建，不依赖客户端或服务端的源码与依赖。

模型配置只支持真实 API，必须填写供应商密钥。概览中的价格与成本来自模型配置；可新增套餐，但在线收款尚未接入。
