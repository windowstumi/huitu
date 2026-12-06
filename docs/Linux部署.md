# Linux 独立部署

2026-12-06 部署环境：Alibaba Cloud Linux 4、Node.js 24、PostgreSQL 15、宝塔及其 Nginx。机器实际约 2 核、1.7GB 内存，生成并发暂设为 2。

API 与管理端是两个独立服务，共用服务器和 Nginx：

| 服务 | 访问入口 | 程序位置 | 管理方式 |
| --- | --- | --- | --- |
| API | https://123.57.203.216:8443/api/health | `/opt/huitu-api` | `systemctl restart huitu-api` |
| 管理端 | https://123.57.203.216 | `/www/wwwroot/huitu-admin` | 宝塔 → 网站 → `123.57.203.216` |
| 宝塔 | HTTPS 18888，完整入口见私密资料 | `/www/server/panel` | 宝塔面板 |
| PostgreSQL | 仅 `127.0.0.1:5432` | `/var/lib/pgsql/data` | `systemctl restart postgresql` |

管理员和宝塔密码保存在本机 `.local/linux-deploy/服务器登录资料.md`，已被 Git 忽略。API 配置和密钥保存在服务器 `/opt/huitu-api/.env`，不要上传到静态网站目录或 Git。

API 由非 root 用户 `huitu` 运行，监听 `127.0.0.1:3001`，由独立 Nginx 站点在 8443 提供 HTTPS。管理端只发布静态文件，通过 `runtime-config.js` 访问 API。

阿里云安全组与服务器防火墙均需允许 TCP 80、443、8443、18888，保留 SSH 22。不要对外开放 PostgreSQL 5432 或内部 Node 3001；宝塔端口建议仅允许你的管理 IP。

## 修改 API

在本地项目根目录执行：

```powershell
npm run build --prefix server
```

将 `server/dist` 上传覆盖到服务器 `/opt/huitu-api/dist`。不要覆盖服务器 `.env`、`.local` 或从 Windows 上传 `node_modules`。

若修改了依赖，同时上传 `server/package.json`、`server/package-lock.json`、`server/.npmrc`，在服务器执行：

```bash
cd /opt/huitu-api
npm ci --omit=dev --no-audit --no-fund
chown -R huitu:huitu /opt/huitu-api
systemctl restart huitu-api
curl -fsS http://127.0.0.1:3001/api/health
```

仅修改代码时，重启服务即可。每次覆盖前备份上一版 `dist`；更新失败时恢复旧版并重启。修改数据库实体需要先备份数据库、检查并执行 SQL 迁移，生产模式不会自动修改表结构，不能重新运行初始化脚本代替升级。

## 修改管理端

```powershell
npm run build --prefix admin
```

在宝塔文件管理中，将 `admin/dist` 内的文件上传到 `/www/wwwroot/huitu-admin`，保留服务器上的 `runtime-config.js`，内容应为：

```javascript
window.__HUITUAI_CONFIG__ = { apiBaseUrl: 'https://123.57.203.216:8443' };
```

刷新浏览器即可。不需要安装前端 Node 依赖或重启 API。修改 API 域名后，同时更新此文件和 API `.env` 中的 `PUBLIC_API_URL`、`CORS_ORIGINS`；客户端的 `client/.env` 也要随之修改并重新构建。

## 排查与证书

```bash
systemctl status huitu-api postgresql --no-pager
journalctl -u huitu-api -n 100 --no-pager
/www/server/nginx/sbin/nginx -t
systemctl list-timers huitu-sync-tls.timer
```

当前使用 Let's Encrypt 公网 IP 短期证书。宝塔自带每小时续期检查，`huitu-sync-tls.timer` 每 15 分钟验证并同步证书到 `/etc/huitu/tls`，变更后重载 Nginx。80 端口需保持可访问用于验证。不要关闭宝塔后台任务。IP 证书适合当前浏览器调试；微信小程序正式上线仍需已备案的 HTTPS 域名和微信后台合法域名配置。

作品保存在 `/opt/huitu-api/.local/uploads`，暂不清理；该目录不能随着代码更新被替换。备份和恢复时保留数据库、作品及服务器 `.env`，否则原模型密钥无法解密。

支付尚未接入，视频仅有前端页面；部署不会开启收款或导入旧用户数据。
