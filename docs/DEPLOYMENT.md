# WorldSandbox 第一阶段部署与运维指南

本文档面向路演现场局域网部署与公网单机 HTTPS/WSS 部署，覆盖构建、启动、配置、SQLite 持久化、备份恢复及审核员权限管理。

---

## 1. 运行环境要求

- **Node.js**：v24.x（项目使用 Node 24 内置 `node:sqlite`，无需额外数据库服务或原生 C++ 编译工具链）
- **pnpm**：v10.x
- **磁盘空间**：建议预留 ≥ 2 GB（静态构建产物 + 离线 PMTiles 地图包 + SQLite 与 GLB 共建上传）
- **端口**：默认监听 `2567`（单端口同时承载 HTTP 静态前端、REST API 与 Colyseus WebSocket）

---

## 2. 生产构建与单机启动

生产模式下，`apps/server` 会自动同源托管 `apps/web/dist`，前端自动使用 `location.origin` 与同源 `ws/wss`，**不再依赖 `localhost` 或硬编码 `:2567` 开发端口**。

```bash
# 1. 安装依赖（首次）
pnpm install

# 2. 全量类型检查与生产构建（world-schema + server + web）
pnpm build

# 3. 启动生产单机服务（监听 0.0.0.0:2567）
pnpm start
```

Windows PowerShell 启动示例（带路演审核员密钥与容量配置）：

```powershell
$env:PORT = "2567"
$env:HOST = "0.0.0.0"
$env:WS_MAX_SHARD_CLIENTS = "120"
$env:WS_PATCH_RATE_MS = "50"
$env:WS_ADMIN_TOKEN = "replace-with-strong-roadshow-secret"
pnpm start
```

Linux / macOS 启动示例：

```bash
PORT=2567 HOST=0.0.0.0 WS_MAX_SHARD_CLIENTS=120 WS_ADMIN_TOKEN="replace-with-strong-roadshow-secret" pnpm start
```

健康检查与运行指标：
- `GET /health`：服务状态、在线人数、活跃分线数
- `GET /api/shards`：各分线在线人数、容量与活跃空间网格数
- `GET /api/metrics`：内存（RSS/Heap）、CPU 累计耗时、消息吞吐、SQLite 玩家总数

---

## 3. 环境变量说明

| 变量名 | 默认值 | 说明 |
| --- | --- | --- |
| `PORT` | `2567` | HTTP / WebSocket 监听端口 |
| `HOST` | `0.0.0.0` | 监听网卡地址 |
| `WS_DATA_DIR` | `apps/server/data` | 共建修订 `revisions.json` 与 `uploads/` 存储目录 |
| `WS_DB_PATH` | `apps/server/data/worldsandbox.sqlite` | 游客身份、位置存档与邀请码 SQLite 数据库路径 |
| `WS_TILES_DIR` | `apps/server/data/tiles` | 服务端离线 PMTiles 目录（`/api/tiles/*.pmtiles`） |
| `WS_STATIC_WEB_DIR` | `apps/web/dist` | 生产静态前端目录 |
| `WS_SERVE_WEB` | `1`（非 `0` 即开启） | 是否由服务端同源托管前端静态资源 |
| `WS_MAX_SHARD_CLIENTS` | `120` | 单分线连接数硬上限，现场稳定人数须另测 |
| `WS_SOFT_SHARD_CAPACITY` | `80` | 软容量参考阈值 |
| `WS_PATCH_RATE_MS` | `50` | Colyseus 状态广播周期（50ms = 20Hz） |
| `WS_RECONNECT_GRACE_SEC` | `45` | 断线重连宽限期（秒） |
| `WS_PERSIST_THROTTLE_MS` | `2000` | 位置写入 SQLite 节流间隔（毫秒） |
| `WS_CELL_SIZE_M` | `500` | 空间网格边长（米） |
| `WS_SYNC_RADIUS_M` | `300` | 预留同步半径（米）。当前全房间广播，客户端显示距离另见 [config.ts](../apps/web/src/config.ts) |
| `WS_MAX_MOVE_SPEED_MPS` | `45` | 服务端步行移动速度校验基准（m/s，含延迟宽容） |
| `WS_CHAT_RATE_LIMIT_MS` | `700` | 聊天消息最小间隔（毫秒） |
| `WS_INVITE_TTL_SEC` | `86400` | 邀请链接有效期（秒，默认 24 小时） |
| `WS_ADMIN_TOKEN` | 空（默认禁止） | 审核员/管理员口令，用于 `/api/revisions/:id/merge` 与 `/revert` |

前端可选构建期变量（前后端分离部署时使用，同源单机部署无需设置）：
- `VITE_API_BASE`：显式指定后端 HTTP 地址
- `VITE_WS_URL`：显式指定后端 WebSocket 地址（`ws://` 或 `wss://`）

---

## 4. 审核员权限与路演安全

- 普通游客首次访问自动获得 `role = 'guest'` 身份，可漫游、聊天、邀请、提交建筑共建提案，但**无法审核合并或回退**。
- 服务端在 `POST /api/revisions/:id/merge` 与 `POST /api/revisions/:id/revert` 强制校验权限，普通游客请求固定返回 `403 Forbidden`。
- 路演现场如需在演示机上执行审核合并/回退，在启动服务端时设置 `WS_ADMIN_TOKEN`，并在审核员浏览器控制台写入：
  ```js
  localStorage.setItem('ws-admin-token', '你的WS_ADMIN_TOKEN');
  location.reload();
  ```

---

## 5. 现场局域网部署方案（路演推荐）

1. 将主机接入路演现场稳定有线/5GHz Wi-Fi 局域网，获取局域网 IP（例如 `192.168.10.20`）。
2. 在 Windows 防火墙放行 TCP `2567` 入站规则。
3. 运行 `pnpm build` 后设置环境变量并执行 `pnpm start`。
4. 先用 PC 浏览器访问 `http://192.168.10.20:2567`。由邀请者复制含 `?invite=<code>` 的链接，其他电脑打开该链接并核对分线与落点。手机端不在首版验收范围内。
5. 若现场无外网，按[瓦片目录说明](../apps/web/public/tiles/README.md)提前放好目标区域包。使用前端 public 目录时须在构建前放入。断网检查目标街区、地图文字和三维背景，全球低层级包无法提供 Z14 街景。

---

## 6. 公网单机 HTTPS / WSS 部署方案（Nginx / Caddy 反向代理）

生产公网部署建议使用 **Caddy**（自动申请 Let's Encrypt 证书）或 **Nginx** 终结 TLS，将 HTTP 与 WebSocket 一并反向代理至本机 `127.0.0.1:2567`。

### Caddyfile 示例（最简）

```caddyfile
world.example.com {
    reverse_proxy 127.0.0.1:2567
}
```

### Nginx 示例

```nginx
server {
    listen 443 ssl http2;
    server_name world.example.com;

    ssl_certificate     /etc/letsencrypt/live/world.example.com/fullchain.pem;
    ssl_certificate_key /etc/letsencrypt/live/world.example.com/privkey.pem;

    client_max_body_size 10m;

    location / {
        proxy_pass http://127.0.0.1:2567;
        proxy_http_version 1.1;
        proxy_set_header Upgrade $http_upgrade;
        proxy_set_header Connection "upgrade";
        proxy_set_header Host $host;
        proxy_set_header X-Real-IP $remote_addr;
        proxy_set_header X-Forwarded-For $proxy_add_x_forwarded_for;
        proxy_set_header X-Forwarded-Proto $scheme;
        proxy_read_timeout 3600s;
        proxy_send_timeout 3600s;
    }
}
```

前端在 `https://world.example.com` 访问时会自动使用 `https://world.example.com` 与 `wss://world.example.com`，无需额外修改前端代码。

---

## 7. 数据持久化、备份与恢复

需要定期备份的文件均位于 `apps/server/data/`（或 `WS_DATA_DIR`）：
- `worldsandbox.sqlite`（以及同目录 `-wal` / `-shm`）：游客身份、位置、外观、账号绑定预留表、邀请记录
- `revisions.json`：建筑共建提案与合并/回退历史
- `uploads/*.glb`：玩家上传并通过安检的建筑 GLB 模型

### 安全热备份（SQLite WAL 模式）

建议停服冷备，或使用 Node 执行 SQLite `VACUUM INTO` 热备：

```bash
node -e "const { DatabaseSync } = require('node:sqlite'); const db = new DatabaseSync('apps/server/data/worldsandbox.sqlite'); db.exec(\"VACUUM INTO 'backups/worldsandbox-' + new Date().toISOString().slice(0,10) + '.sqlite'\"); db.close();"
```

同时备份 `apps/server/data/revisions.json` 与 `apps/server/data/uploads/` 目录。

### 恢复步骤

1. 停止正在运行的 `worldsandbox-server` 进程。
2. 删除旧的 `worldsandbox.sqlite-wal`、`worldsandbox.sqlite-shm`。
3. 将备份的 `worldsandbox.sqlite`、`revisions.json` 与 `uploads/` 拷贝回 `apps/server/data/`。
4. 重新执行 `pnpm start` 并检查 `/health` 与 `/api/metrics`。
