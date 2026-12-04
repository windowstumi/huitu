# 辉图AI 客户端

独立 uni-app / Vue 3 项目，支持 H5 和微信小程序。需要 Node.js 22.13+、npm。

```powershell
cd E:\huituai\client
npm install
npm run setup
npm run dev
```

后续启动只需 `npm run dev`。H5 地址：http://localhost:5173。

本项目只加载本目录 `.env`，不会读取服务端配置：

```dotenv
PUBLIC_API_URL=http://localhost:3001
WECHAT_APP_ID=
```

API 地址和 AppID 都是公开信息，不要填入供应商密钥或微信 AppSecret。配置变更后重启开发服务，发布版本需要重新构建。界面可以单独启动，登录、充值和生图需要连接运行中的服务器。

```powershell
npm ci
npm run typecheck
npm run build           # H5: dist/build/h5
npm run wechat:config   # 将本项目 .env 中的公开 AppID 写入 manifest
npm run build:mp        # 小程序: dist/build/mp-weixin
npm run dev:mp-weixin   # 小程序监听构建
```

微信开发者工具导入 `dist/build/mp-weixin`。真实微信登录需要在服务端另外配置相同 AppID 和 AppSecret；真机的 `PUBLIC_API_URL` 必须可从手机访问，正式环境使用 HTTPS 并设置合法域名。

本目录可以独立复制、安装和构建，不依赖服务器或管理端的源码与依赖。

模型、报价、余额、作品、订单均读取 API，不提供静态演示图或模拟业务入口。无模型/作品时显示空状态；仅支持真实微信登录。在线支付及视频生成尚未接入，入口禁用。
