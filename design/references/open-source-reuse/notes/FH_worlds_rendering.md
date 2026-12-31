# 方向 F + H 调研笔记：已有开源虚拟世界项目拆用 与 浏览器大世界渲染优化

> 调研日期：2026-12-31。调研代理：WorldSandbox 全流程开源技术复用调研（完整项目与渲染）。
> 证据等级定义：V0 = 仅线索（搜索摘要/二手转述）；V1 = 已读官方文档、README 或许可页；V2 = 已检查源码/许可原文（本轮通过 README 全文抓取与 CHANGELOG/docs 原文核对的条目标注 V1~V2）。
> 上轮已覆盖（不重复收录）：3DTilesRendererJS 基础用法、py3dtiles、pg2b3dm、mago-3d-tiler、CesiumJS。
> WorldSandbox 现状：TS+Vite+Three.js+MapLibre 客户端、Node.js+Colyseus 服务端、Blender+Python 离线加工；已有全球白模瓦片 3x3 邻域加载、阿姆斯特丹远近模型切换、Colyseus 500 米网格广播与角色距离分级显示。

---

## 结论速览（TL;DR）

1. **没有一个"完整开源虚拟世界"值得整体换架构，但有 4 个"模块级金矿"值得拆**：
   - **mmo-city（MIT，V2）**——与我们的技术栈几乎完全同构（Three.js 客户端 + Colyseus 服务端 + shared/ 双端复用 + SQLite），100 人单房间城市 MMO，含载具插值、重连、负载测试脚本。这是方向 F 最大的收获，可直接当"参考实现"逐系统对齐，很多代码可复制改造。
   - **Hubs 的 glTF 扩展约定**（`MOZ_hubs_components`、`MOZ_lightmap`，MPL-2.0）——"把行为/光照贴图写在 glTF 资产里、客户端解析执行"的成熟方案，与我们的 Blender 离线加工管线天然契合，值得抄约定而非抄代码。
   - **Decentraland 的外围工具链**（Apache-2.0）——`dcl-blender-toolkit`（Blender 纹理图集/LOD/碰撞体一键导出）和 `wearable-preview`（独立 avatar 渲染 WebApp）可拆；核心 renderer 是 Unity/Kernel 双仓，与 Three.js 路线不符，不拆。
   - **3DBAG 全家桶**——荷兰全国 1000 万栋 LoD2.2 建筑的离线重建（roofer，GPLv3）+ MapLibre 3D Tiles 在线 viewer，**与"阿姆斯特丹区域"场景几乎量身定做**，其 viewer 架构（Vue+MapLibre+3DTiles）是最接近 WorldSandbox 的真实生产案例。
2. **许可红线**：WorkAdventure = AGPL-3.0 + Commons Clause（禁止商用转售，代码不可拆）；Veloren = GPLv3 代码 + 资产许可混杂（含 CC BY-SA-NC，正在迁 CC-BY）——两者都只能做架构参考，一行代码/一个资产都不能进我们的仓。Hubs（MPL-2.0）文件级 copyleft：拆单个文件可行，修改需开源该文件。
3. **方向 H 关键结论**：
   - **BatchedMesh 已经是"保留逐栋可见性/拾取 + 单 draw call"的现成答案**（perObjectFrustumCulled 默认开、raycast 返回 batchId、three-mesh-bvh 新增 `computeBatchedBoundsTree` 支持），是"逐栋修改 + 高效渲染"矛盾的官方解法之一。
   - **玩家逐栋修改没有现成 delta 更新库**，但存在一条已验证的组合路径：修改的楼单独进"覆盖层"（独立 mesh/小 batch），服务端只广播 buildingId+delta，原始 batch 不动——mmo-city 的"局部插值+全量共享"模式可借鉴。
   - **离线加工+浏览器流式加载的完整先例**：barcelona-drive（OSM+DEM 预烘焙成紧凑二进制边开边流）和 3DBAG（全国级 3D Tiles）证明了我们核心问题 2 的路线可行，不用发明新东西。
   - **降级方案**有现成参数配方：像素率自适应（75 分位帧时长、步进 1→1.25→1.5）、动态分辨率（帧窗滚动、0.6~1.0）、按 hardwareConcurrency/deviceMemory/Save-Data 初始化画质档。

---

# 任务 A（方向 F）：已有开源游戏与虚拟世界项目

## A1. Mozilla Hubs 与 Hubs Community Edition

- **官方链接**：客户端 https://github.com/Hubs-Foundation/hubs （原 mozilla/hubs，已迁移）；后端 Reticulum https://github.com/Hubs-Foundation/reticulum ；部署 https://github.com/Hubs-Foundation/hubs-cloud ；文档 https://docs.hubsfoundation.org ；Blender 导出器 https://github.com/Hubs-Foundation/hubs-blender-exporter ；avatar 资产管线 https://github.com/Hubs-Foundation/hubs-avatar-pipelines ；avatar 编辑器模板 https://github.com/mozilla/hackweek-avatar-maker
- **解决的问题**：浏览器/VR 多人协作虚拟空间（房间、avatar、语音、屏幕共享、场景导入、实体拾取物理）。
- **技术栈**：客户端原 A-Frame，2022-06 起**整体迁移到 bitECS + 直接操作 Three.js**（官方 dev 文档 "Core Concepts for Gameplay Code" 明确记载，V1）；后端 Reticulum（Phoenix/Elixir，管理状态与 presence）；部署用 Kubernetes/Helm（CE）。
- **许可**：客户端与周边仓均为 **MPL-2.0**（GitHub LICENSE 徽章与 README，V1~V2）。avatar-maker 中 3D 模型为 **CC-BY-SA 3.0**（README 原文），代码 MPL-2.0——模型不可直接用于我们（SA 传染 + 署名负担），代码文件级可拆。
- **Mozilla 放弃后的社区现状（V1）**：Hubs Foundation 接手，持续维护（2024-12 更新日志、2024 年终公告：CE 改从 "reticulum" docker 仓库拉镜像、新增自定义镜像 CI 工作流）。2025-07 有 CE 服务迁移重构 issue（hubs-cloud#384）。**社区 alive 但节奏放缓**。
- **可拆模块评估**：
  1. **`MOZ_hubs_components` / `MOZ_lightmap` glTF 扩展**（hubs-blender-exporter，MPL-2.0）：在 Blender 里给对象挂"行为组件/烘焙光照贴图"，导出为 glTF 自定义扩展，客户端解析。**这是对我们最有价值的一块**——与"Blender 离线加工→浏览器加载"管线同构，抄约定（扩展 schema + 解析器思路）比自研组件标注体系省 1-2 人月。
  2. **avatar 管线**（hubs-avatar-pipelines）：统一骨架（源自 High Fidelity 命名习惯）+ 基础 avatar + 动画集。与我们已定的 VRM 路线（见 EK 笔记）重叠，VRM 更标准化，不引入。
  3. **Reticulum/房间系统**：Phoenix + WebSocket + 自己的 presence 协议，与 Colyseus 路线冲突，不拆。
  4. **bitECS 客户端架构**：ECS 体系庞大且绑死其网络层，移植成本 >> 收益，只做阅读参考。
- **接入方式**：约定与文档参考为主（hubs-components 扩展 schema）；avatar-maker 可作"玩家捏人页面"的模板（代码 MPL-2.0 可改）。
- **接入难度**：扩展约定低；整体架构不采用。
- **节省工作量**：glTF 组件扩展约定 + lightmap 管线 ≈ 1-2 人月。
- **局限**：MPL-2.0 文件级 copyleft（改了它的文件必须开源该文件）；其渲染管线为 A-Frame 时代遗产，视觉质量不领先。
- **证据等级**：V1（官方 README/docs/更新日志已读；仓库目录级细节未逐文件核对）。

## A2. Vircadia 与 OpenSimulator

### A2.1 Vircadia

- **官方链接**：组织 https://github.com/vircadia/ ；web 客户端 https://github.com/vircadia/vircadia-web （README 标注 **Deprecated → Vircadia World**）
- **技术栈**：vircadia-native-core（C++，"agent-based metaverse ecosystem"）、vircadia-metaverse（TS 服务端）、vircadia-web（TS，Aether）、World（TS 响应层，Apache-2.0，2026-01 仍在更新）。
- **许可**：Apache-2.0（vircadia-world，V1）；其余仓库多为 Apache-2.0（V0，逐仓待核）。
- **评估**：项目长期处于"原型漂移"状态（web 客户端刚被宣布废弃、World 是新的小步重写，star 数低）。**没有可拆的成熟模块**：avatar/资产/房间体系自成一派，架构文档薄，社区小（IEEE 综述提到 Iamus 服务端可 Docker 化，但整体活跃度与 Hubs 不在一个量级）。
- **结论**：**不再投入调研成本，复用价值低**。唯一可留意：其"域服务分层（domain/asset/auth）"概念图可作为我们服务端拆分的对照。
- **证据等级**：V1（GitHub 组织页与 README 已读）。

### A2.2 OpenSimulator

- **官方链接**：http://opensimulator.org （开发者文档 V1）
- **现状（V1）**：生态仍在运行且活跃用户创新高（Hypergrid Business 报道公共网格月活 5 万+，OSgrid 2025 年继续维护，第三方网格 Speculoos 运行 15 年），但这是 Second Life 协议生态，**对我们是负资产**：C#/Mono 服务端、UDP 私有协议、区域模型（region/sim）与我们的浏览器+地图瓦片路线完全正交。
- **结论**：**无现实复用价值，仅作历史架构对照**（其"土地分区+OOB 资产服务"理念早已被 3D Tiles+Colyseus 替代）。
- **证据等级**：V1。

## A3. Decentraland 开源组件

- **官方链接**：
  - 新客户端 kernel：https://github.com/decentraland/explorer （Apache-2.0，README V2）
  - Unity renderer：https://github.com/decentraland/unity-renderer （Apache-2.0）
  - Blender 工具包：https://github.com/decentraland/dcl-blender-toolkit
  - avatar/wearable 预览：https://github.com/decentraland/wearable-preview 、https://github.com/decentraland/aang-renderer
  - 无头场景模拟：`@dcl/hammurabi-server`（npm）
- **架构事实（V2，README 原文）**：explorer 仓 = Kernel（跑 SDK 场景、后端业务、wallet、WebRTC），渲染走 unity-renderer 出的 npm 包；即**渲染层是 Unity 而非 three.js**。avatar 系统规格（body shape/头部分件/wearables 分类）在 docs 仓有正式定义。
- **许可**：全线 Apache-2.0（多个 README 原文 "standard Apache 2 license"，V1~V2）；dcl-blender-toolkit **双许可 GPL-3.0-or-later / Apache-2.0 任选**（README V2）——选 Apache-2.0 分支即可无传染使用。
- **可拆模块评估**：
  1. **dcl-blender-toolkit ★★★**：Blender 扩展，含"场景搭建、材质管理、纹理优化、avatar 开发、emote 管线、碰撞体工作流、**LOD 生成**、**带图集优化的 glTF 导出**"——与我们"Blender+Python 离线加工"管线定位完全一致，LOD/图集导出代码可直接复用或改写，省 1-3 人周~1 人月。
  2. **wearable-preview ★★**：独立 WebApp 渲染 avatar+wearables，iframe 嵌入 + postMessage 控制——若未来做"玩家换装预览"可直接嵌。
  3. **aang-renderer**：WebGPU avatar 预览渲染器（与 Explorer 共享 toon shader），WebGPU 前置依赖，暂不用。
  4. **Kernel**：SDK 场景执行 + protobuf 组件协议，量大且绑死 Decentraland 场景格式；借鉴其"场景 = 可独立加载的实体+脚本单元（parcel 模型）"思路，不搬代码。
  5. **Unity renderer**：不拆（技术栈不符）。
- **接入方式**：dcl-blender-toolkit 直接采用（Apache-2.0 选项）；wearable-preview 备用；其余算法/协议参考。
- **接入难度**：toolkit 低（Blender 扩展即装即用）。
- **节省工作量**：toolkit 0.5-1 人月；avatar 规格文档可省 0.5 人月设计。
- **局限**：Decentraland 场景语义（parcel 坐标系、wearable 分类）是它家游戏设定，搬内容需重命名与裁剪。
- **证据等级**：V2（explorer / unity-renderer / dcl-blender-toolkit / wearable-preview README 原文已抓取）。

## A4. WorkAdventure（2D，架构参考）

- **官方链接**：https://github.com/workadventure/workadventure ；地图模板 https://github.com/workadventure/map-starter-kit
- **解决的问题**：虚拟办公室/协作虚拟世界，走近即开视频（proximity bubble）、内置地图编辑器、房间系统。
- **技术栈（V2，README 结构章节）**：monorepo —— `play/`（Svelte+Phaser 前端 + pusher + Room API）、`back/`（房间与 proximity 分组服务）、`map-storage/`（地图存储与在线编辑服务）；容器化（Traefik+Redis+Matrix 等）。
- **许可（V2，README License 章节）**：**主体 AGPL-3.0 + Commons Clause**；"Enterprise edition 与管理面板另行商业许可"；仅 `libs/room-api-clients/room-api-client-js` 是 MIT。**Commons Clause 明确禁止"出售该软件或其服务"——对商业向的 WorldSandbox，代码级复用基本被堵死**。
- **可借鉴架构点（算法/模式参考，合法）**：
  1. **proximity bubble = 我们 500 米网格广播的 2D 前身**：按位置动态分组、组内才有音视频/消息——与我们 Colyseus 分级广播同构，可对照其"房间内动态小组"的状态同步设计。
  2. **`.wam` 内联编辑持久化**：玩家/管理员在地图上的实体与区域改动存进 map-storage、按 URL 键控写回 `.wam` 文件（issue #5523/5527 讨论证实）——这正是"UGC 修改持久化在独立覆盖文件里"的先例，与我们"逐栋修改 delta 存服务端"思路一致。
  3. 地图 = 数据文件（Tiled .tmj）+ 编辑器独立服务，**内容与代码分离**的模式值得对齐。
- **接入方式**：仅架构参考，不用代码。
- **证据等级**：V2（README 全文已抓取，license 段原文引用）。

## A5. Veloren

- **官方链接**：https://veloren.net ；代码 https://gitlab.com/veloren/veloren （GitHub 仅镜像）
- **技术栈**：Rust 多人 voxel RPG，自研 ECS、区块流式加载、服务器权威网关。
- **许可（V1，libregamewiki + 官方 FAQ + devblog-206）**：**代码 GPLv3**（官方 FAQ 原文）；**媒体资产许可混杂：GPLv3 + CC BY-SA-NC 4.0 + CC BY 4.0 + MIT**（libregamewiki 表格，NC 条款对商用直接排除）；社区正在做资产重授权（devblog-206：倾向 CC-BY 非 SA 以便直播/再利用，但**已贡献文件维持 GPLv3**，重授权仍在进行）。
- **评估**：Rust 代码无法进 TS 客户端；资产许可在彻底完成重授权前不可安全使用。可借鉴的是**设计**：区块 LOD 流式、气候/城镇程序化生成、服务器兴趣管理的工程化报告（周报体系）。
- **结论**：**算法参考/设计参考，零代码零资产引入**。
- **证据等级**：V1。

## A6. Luanti（原 Minetest）与城市/建筑 mod 生态

- **官方链接**：https://github.com/luanti-org/luanti ；结构说明 https://www.minetest.net/get-involved/
- **技术栈**：C++ 引擎 + Lua Modding API；游戏=mod 集合（节点/实体/网格/贴图全由 mod 定义）。
- **许可**：引擎 LGPL-2.1-or-later（README 版权段，V1）；内容游戏各异（minetest_game 系 CC-BY-SA 3.0 为主，V0）。
- **城市/建筑 mod 生态（V0~V1）**：本轮直接检索未见"真实城市/OSM"向成熟 mod；检索到的代表是 **WorldEdit**（https://github.com/Uberi/Minetest-WorldEdit ，游戏内批量建造/修复工具，V1）与教育/学习场景用法（德国 Blockalot 等 PDF 案例证明"学生共建城镇"玩法成立）。**对 WorldSandbox 的启示是交互模式**：世界编辑的粒度（单方块/选区/蓝图）与权限模型，而不是代码或资产。
- **结论**：玩法与编辑器交互参考；引擎不采用（voxel 与我们的 mesh 建筑模型不符）。
- **证据等级**：V1（引擎/WorldEdit README）；mod 生态 V0。

## A7. three.js + Colyseus 真实开源多人项目（重点）

### A7.1 smadrom/mmo-city ★★★（本轮最高价值发现）

- **官方链接**：https://github.com/smadrom/mmo-city ；**许可：MIT**（README badge + LICENSE 链接，V2）
- **是什么**：浏览器 3D MMO，**100 人共享城市**：公寓租赁、战斗、车辆、警察通缉系统、僵尸、短信手机、昼夜循环、小地图/全图 POI、触屏支持。
- **技术栈（V2，README 原文）**：
  - `shared/` —— **常量、城市地图、物理，服务端与客户端共用**（与我们"双端共享世界定义"的架构完全一致）；
  - `server/` —— Node.js + **Colyseus room** + 游戏系统 + **SQLite(WAL)** 持久化；
  - `client/` —— **Three.js** 渲染、输入、HUD，Vite 构建；
  - TypeScript 全仓 strict，46+234 个测试，Docker/nginx/Let's Encrypt 部署方案齐全。
- **对我们直接可抄的实现细节（V1-V2）**：
  1. **服务端权威 + 自己车辆客户端预测 + 他人车辆 catmull-rom 自适应插值**——我们角色/载具移动同步可直接套用；
  2. **10 秒透明重连窗口**（掉线不重登继续游戏）——比我们现有实现细；
  3. **100 bots 负载测试脚本**（`npm run loadtest`，实测 100 人单房间 ~7% 单核 CPU、115MB 内存）——可直接改造成我们的压测基准；
  4. scrypt 账号、房间内经济/银行离线入账等系统结构。
- **已知局限（README 自述）**：僵尸不绕建筑寻路；单房间架构（无跨服分片）——与我们 500 米网格广播面临同一问题，其"单房间扛 100 人"数据说明首版规模下 Colyseus 单房间足够。
- **接入方式**：**参考实现 + 逐模块复制改造**（MIT 允许闭源使用，保留版权声明即可）。
- **接入难度**：低-中（栈同构，读代码即可移植）。
- **节省工作量**：★★★★★，网关/插值/重连/压测合计估计 1-2 人月。
- **证据等级**：V2（README 全文已抓取）。

### A7.2 其他 Colyseus 官方/社区项目

| 项目 | 链接 | 内容 | 许可 | 证据 |
|---|---|---|---|---|
| TankClash | https://github.com/nalbam/TankClash | 双人对战火炮：可破坏地形（craters 持久化）、物理弹道、风场，Colyseus 服务端权威 | 待核（V0） | V1 |
| Savoria | https://github.com/naticorrea-03/savoria | 双人协作平台跳跃：Colyseus 私有房间、服务端权威模拟、无构建步骤 | 待核（V0） | V1 |
| Realtime Tanks（Colyseus 官方 demo） | https://colyseus.io/blog/new-demos-realtime-tanks-turnbased-cards/ | 12 人坦克战：**全权威服务端 + "空间聚类使碰撞检测随人数保持廉价"**（官方原话）——与我们 500 米网格分桶思路互证 | 官方 demo 仓 | V1 |
| ColyStrike（Colyseus 付费 demo） | https://docs.colyseus.io/learn | FPS：**预测移动+和解、服务端校验 hitscan+延迟补偿**——付费（不宜抄代码，但文档级技术路线公开可参考） | 付费 | V1 |

- **结论**：mmo-city 为主要参考；官方 demo 佐证"权威服务端+空间聚类"是我们现有网格广播的正确延长线；Colyseus 学习中心已把 Three.js 列为一等客户端。
- **证据等级**：V1（各 README/博客页）。

## A8. 基于 OSM 的可游玩世界/地理探索项目 ★★★

| 项目 | 链接 | 许可 | 核心做法 | 对 WorldSandbox 的价值 | 证据 |
|---|---|---|---|---|---|
| barcelona-drive | https://github.com/anmolbhardwaj17/barcelona-drive | 待核（README 未标注，V0） | **整个巴塞罗那从 OSM 几何 + DEM 高程预烘焙成紧凑二进制，边开边流式加载**；Three.js+cannon-es+Vite | **核心问题 2 的完整先例**：离线烘焙→紧凑格式→流式。与我们的瓦片管线互证，二进制分块格式设计可对照 | V1 |
| google-maps-fps | https://github.com/sumitaich1998/google-maps-fps | MIT | 贴 Google Maps 链接→任意地点生成 FPS 战场：真实 OSM 建筑+地形+天气，Three.js | OSM→可玩世界的通用管线（MIT），其"坐标→场景"构建流程可借鉴 | V1 |
| svrljig-auto-theft | https://github.com/comanjoni/svrljig-auto-theft | 开源（具体许可待核，V0） | 整座塞尔维亚小镇街道级开放世界驾驶，Three.js+**Rapier 物理**，无后端 | 小规模"真实城镇全量加载"样本；Rapier（WASM）可作我们浏览器物理备选 | V1 |
| Veilway | https://github.com/balug87/Veilway | 待核（V0） | OSM 真实街道夜景驾驶+战争迷雾+路名导航，OSRM 评分 | "迷雾+按需加载"体验设计参考；离线练习街区做法 | V1 |
| HakoniwaCity | three.js 论坛 https://discourse.threejs.org/t/98376 | 开源（V0） | 输入地名→生成可行走 3D 小镇（WASD 跑跳） | 地名→场景的 UX 参考 | V0 |

- **共性结论**：这一批项目全部采用"**离线预处理 + 浏览器流式/按需加载**"，无一例在浏览器端做实时 OSM 解析——再次验证我们"离线完成绝大部分计算"的路线是社区共识做法。
- **证据等级**：V1（各仓库 README）；许可多数待逐仓核对（若决定引用代码必须补核）。

## A9. 开源校园/城市漫游项目

| 项目 | 链接 | 许可 | 做法 | 证据 |
|---|---|---|---|---|
| gxu-campus-3d（广西大学） | https://github.com/wcqqq1214/gxu-campus-3d | 待核（V0） | OSM 底图 + Blender 手工建模主要建筑 + Three.js/React；搜索、视角切换、按站游览 | V1 |
| bjut-pingleyuan-3d（北工大） | https://github.com/zhangdedao/bjut-pingleyuan-3d | 待核（V0） | **离线游览、季节切换、模型路网导航** | V1 |
| uludag-campus-tour-webgl | https://github.com/umutseve4/uludag-campus-tour-webgl | 待核（V0） | 单文件无依赖体验；**700 棵树只有 4 个 draw call**（README 原文）——程序化建筑+树全部代码生成 | V1 |
| TIU Campus Navigation | https://github.com/zanyarrrrrr/tiu-campus-navigation | 待核（V0） | 1:1 建筑室内寻路+第一人称+无障碍模式 | V1 |

- **结论**：与我们的"阿姆斯特丹区域漫游"同量级；gxu-campus-3d 的"OSM 底图+Blender 地标"与我们做法一致，可当同类实现对照；uludag 的极简 draw call 数字提示"程序化建筑全并批"上限很高。
- **证据等级**：V1（README 摘要级）。

## A10. 开源 UGC 世界与三维地图编辑器

| 项目 | 链接 | 许可 | 内容 | 价值 | 证据 |
|---|---|---|---|---|---|
| theprototype-app/core | https://github.com/theprototype-app/core | MIT | **浏览器协作 3D 原型编辑器**：Svelte5+three.js+WebXR，**P2P 实时共编、无后端**，节点图行为+物理 | **协同编辑器参考**：其"共享场景状态最小同步"思路与玩家逐栋修改同步同源 | V1 |
| StemStudio | https://github.com/mvromanov/Engine | MIT | 浏览器 3D 沙盘编辑器+运行时：场景编辑、JS 行为脚本、物理、多人、IndexedDB/FS 存档 | "编辑器+运行时一体"的工程结构参考 | V1 |
| AiWorldEd | https://github.com/Henry00IS/AiWorldEd | MIT | 浏览器 3D 关卡编辑器：**CSG 笔刷+精确工具** | CSG 笔刷交互可借鉴到"玩家改造建筑"编辑器 | V1 |
| ForkBuild | https://github.com/bowo-prasetyo/forkbuild | 待核（V0） | 积木搭建+发布链接+他人 remix+协同漫步——**UGC 转化链完整**（造→发→remix→一起逛） | UGC 闭环玩法设计参考 | V1 |
| open-threed/studio | https://github.com/open-threed/studio | 待核（V0） | three.js 场景动画编辑器 | 一般参考 | V1 |

- **结论**：首版"逐栋修改"不需要完整编辑器，先做"选楼→改参数/换皮/挂物件"；theprototype（MIT）的共编同步与 AiWorldEd 的笔刷交互是后续 UGC 编辑器的两个可拆起点。
- **证据等级**：V1（README 摘要级）。

---

# 任务 B（方向 H）：浏览器大世界渲染与性能优化

## B1. 3DTilesRendererJS 最新能力与局限（增量于上轮）

- **官方链接**：https://github.com/NASA-AMMOS/3DTilesRendererJS ；许可 **Apache-2.0**（README License 段，V2）；npm `3d-tiles-renderer`。
- **本轮新增事实（V2：README/CHANGELOG 原文）**：
  1. **多引擎支持**：同一核心有 Three.js / **Babylon.js / PlayCanvas** 三套绑定与独立插件包（core/plugins、three/plugins…），说明其调度核心（LOD 选择、tile 状态机、缓存）与渲染端解耦——我们未来若做 WebGPU 后端可以只换渲染插件层。
  2. **插件表（截至本轮读取）**：Metadata、Fade Transition（LOD 淡入淡出）、Deep Zoom、Potree 点云、TMS/XYZ/WMTS/WMS 地图瓦片、Quantized Mesh、**Load Region（区域/遮罩加载，Region 构造改为 options 对象，支持 mask 形状只加载区域内 tile）**、GeoJSON、**Vector Tiles（PMTiles/Protomap）**。
  3. **Cesium Ecosystem Grant 注资**后的增强（Cesium 社区帖）：持续维护中，React Three Fiber 官方支持。
  4. **Google Photorealistic 3D Tiles / Cesium Ion 数据源需要各自 API Key**（README 注释），商用条款另计——用官方白模+自有瓦片不受影响。
  5. **生态对照项目（README Community Resources，价值高）**：`three-geospatial`（takram：云/大气 + 3DTilesRendererJS）、**MapLibre 官方 3D Tiles 同步渲染示例**（https://maplibre.org/maplibre-gl-js/docs/examples/add-3d-tiles-3d-objects-and-models-using-threejs/ ——与我们 MapLibre+Three 同屏需求直接对应）、Giro3D、iTowns、threepipe 插件、**3DBAG Viewer**（见 B2）。
- **已知局限**： Feature Complete Milestone 仍有未实现项；对"游戏级交互"（拾取单个建筑、运行时改几何）不是设计目标——需我们自建覆盖层（见 B8）。
- **接入方式**：继续直接采用（已在用）；本轮建议补上 **TilesFadePlugin**（LOD 切换不跳变）与 **LoadRegionPlugin 的 mask**（限制阿姆斯特丹区域加载范围，防白模瓦片越界加载）。
- **证据等级**：V2（README/CHANGELOG 原文抓取）。

## B2. 3DBAG 全家桶：荷兰全国 LoD2.2 建筑的离线重建与在线 viewer ★★★

- **官方链接**：viewer 仓 https://github.com/3DBAG/3dbag-viewer （在线 https://3dbag.nl ）；重建器 **roofer** https://github.com/rafdouglas/roofer ；组织 https://github.com/3DBAG （含 3dbag-pipeline、CityBuf、geodepot）
- **解决的问题**：从点云+建筑底面多边形**全自动重建 LoD2.2 建筑**，产出覆盖荷兰约 **1000 万栋**建筑的 3D 数据集与网页 viewer。
- **技术栈**：roofer = C++（TU Delft 3D geoinformation 组研发，3DGI 维护）；viewer = Vue + MapLibre + 3D Tiles（经 `vimoc/maplibre/3dtiles` 同步层）。
- **许可**：roofer **GPLv3**（README 原文，V2）→ **代码不可链接进我们的客户端/服务端（强 copyleft），只能当独立命令行工具用**（离线生成瓦片属于"独立程序"用法，输出数据无传染，但要确认其输出无额外条款）；3DBAG 数据本身公开开放（EuroSDR 论文称软件混合 MIT/Apache/GPL；**数据集许可待核实，V0**）。viewer 仓许可待核（V0）。
- **对 WorldSandbox 的意义**：
  1. **阿姆斯特丹区域可以直接用 3DBAG 现成 LoD2.2 数据**（比我们从 OSM 生成白模+手工精细模型精细得多且真实）——这可能是"阿姆斯特丹远近模型切换"的中层 LOD 免费来源；需核对数据许可（3DBAG 官网 docs 页为 CC-BY 4.0 说法待核）。
  2. roofer 是"离线批量建筑重建"的成熟开源答案，若我们扩到其他城市可复用（独立工具用法不传染）。
  3. viewer 证明 **MapLibre + 3D Tiles + Vue 大规模建筑在线渲染**是生产可行路径——与我们的架构选择一致。
- **接入方式**：数据直接采用（待许可核对）；roofer 独立工具参考；viewer 架构参考。
- **节省工作量**：阿姆斯特丹精细建筑建模 3-6 人周；全国级管线自研 6+ 人月。
- **证据等级**：V2（roofer/3dbag-viewer/3DBAG 组织 README 原文 + EuroSDR 论文页）；数据许可 V0 待核。

## B3. Three.js BatchedMesh：能力、取舍与 API 变动（★★★）

- **官方链接**：官方文档 https://threejs.org/docs/pages/BatchedMesh.html ；选型指南 https://threejsresources.com/techniques/batched-mesh 、paprika3d 两篇 https://paprika3d.com/docs/guides/threejs-too-many-meshes-merge-or-instance 、 https://paprika3d.com/docs/guides/threejs-instancedmesh-disappears-frustum-culling ；实战博客 https://zubin.dev/blog/batchedmesh-draw-calls/
- **能力清单（V1~V2，官方 docs 与多篇指南互证）**：
  - `BatchedMesh(maxInstances, maxVertices, maxIndices, material)`：**预先保留大缓冲**，`addGeometry(geo, reservedVertexCount, reservedIndexCount)` 收录形状 → `addInstance(geometryId)` 生成实例 → `setMatrixAt/setColorAt` 逐实例摆放/着色；
  - **逐对象能力**：per-instance matrix、可见性开关（`setVisibleAt`）、**`perObjectFrustumCulled` 默认开启（逐实例视锥剔除）**、`sortObjects` 排序控制；
  - **raycast 支持**：命中返回 `batchId`，可反查具体建筑（Cientos 文档确认指针事件可落到单个实例）；
  - **draw call**：支持 `WEBGL_multi_draw` 时整批一次 multi-draw；不支持时回退为逐实例循环（仍省 scene graph/program bind）；
  - **硬约束**：**所有实例共享一个材质**；缓冲大小预分配（满了要重建）。
- **与 InstancedMesh 取舍（paprika 指南原表，V1）**：完全相同几何→InstancedMesh（复制单一形状）；不同形状+需要逐个移动/隐藏/剔除→BatchedMesh；不同形状+永不单独动→merge 成单 mesh。**InstancedMesh 的经典坑**：整体一个包围球，散布大范围实例会被整体误剔除（Voxel Paris 等案例用 `frustumCulled=false` 或分块解决）——BatchedMesh 按实例剔除，无此坑。
- **API 变动警告（CSDN 案例 + 官方变更史，V1）**：r160 `applyGeometry`→`addGeometry`；**r166 起 addGeometry 后必须再 addInstance 才显示**——升级 three 版本时注意。
- **对 WorldSandbox 的落点**：城市建筑按"材质种类"（如 白模/精细/树/街道设施）各建一个 BatchedMesh；每栋楼 = 一个 instance，天然支持逐栋显隐（角色距离分级）、逐栋剔除、逐栋拾取（玩家点击选楼改造）。**这直接服务核心问题 2 的"逐栋修改 + 高效渲染"**。
- **接入难度**：低（官方 API，无需新依赖）。
- **节省工作量**：★★★★（替代自研 per-building batching/剔除体系，估 1-2 人月）。
- **局限**：单材质限制（多层材质需拆多 BatchedMesh）；缓冲预分配需估算；动态增删频繁时碎片化。
- **证据等级**：V2（官方 docs 页片段 + 多源互证）。

## B4. three-mesh-bvh：拾取/碰撞/裁剪

- **官方链接**：https://github.com/gkjohnson/three-mesh-bvh ；API 文档 https://github.com/gkjohnson/three-mesh-bvh/blob/master/API.md ；许可 MIT（README，V1）。
- **用法（V1~V2）**：
  - 拾取：`BufferGeometry.prototype.computeBoundsTree` + `Mesh.prototype.raycast = acceleratedRaycast`，加速 GLTFLoader 场景 raycast；
  - **新增 BatchedMesh 支持**：`BatchedMesh.prototype.computeBoundsTree = computeBatchedBoundsTree`（npm 页原文）——B3 的 BatchedMesh 方案拾取性能可继续加速；
  - 碰撞：`shapecast`（角色 AABB/胶囊对建筑做粗碰撞）、`raycast/raycastFirst`（地面贴合、视线检测）；还有 **PointsBVH / LineBVH / LineLoopBVH** 特化实现与 WebGPU（wgslTagFn）进展；
  - 最近邻查询（`closestPointToGeometry` 等）可用于"吸附到最近建筑边"类交互。
- **与 meshwalk/VRM 控制器路线（EK 笔记）一致**：无物理引擎方案下用 BVH 做碰撞是既定选择。
- **接入方式**：直接采用（MIT）。
- **接入难度**：低；**注意 BVH 是静态几何的索引**——建筑被玩家修改后**需局部重建受影响子树**（three-mesh-bvh 支持从已有 BVH 迭代构建与部分重建，成本远小于全量）。
- **节省工作量**：★★★★。
- **证据等级**：V1（README/API.md 原文片段）。

## B5. GPU instancing 大规模建筑+树木实战方案

- **Voxel Paris（博客）**：https://htmlhub.org/blog/how-voxel-paris-renders-a-city-in-a-few-hundred-draw-calls/ ——体素化巴黎全城压到**几百个 draw call**：按颜色分桶，每桶一个 `InstancedMesh`（共享 box geometry + 按色取材质），整组 flush 一次；`frustumCulled=false` 规避整体包围球误剔除。**技巧可整体搬到白模城市**（同色建筑批量实例化）。（V1）
- **folimesh 森林博客**：https://folimesh.hashnode.dev/trees-and-forests-in-three-js-lod-instancing-ktx2-and-wind ——树木三大件：**按 chunk × LOD 级 × 材质拆 InstancedMesh**（解决无 LOD/整体剔除问题）、KTX2 压缩纹理、GPU 风 shader。这套"分块实例化+距离选 LOD"公式与我们"3x3 邻域瓦片"可直接叠加。（V1）
- **three-virtual-geometry**：https://github.com/elad12390/three-virtual-geometry （demo https://elad12390.github.io/three-virtual-geometry/ ）——WebGPU 虚拟几何：meshoptimizer 建簇层级、GPU 端簇选择+剔除、一次 indirect draw 兼容 three 材质/光照/阴影；**数百种 mesh 同每帧成本**；植被等简化困难的网格自动生成体素粗层级。**WebGPU 门槛高，作 2-3 年后路线储备，不进首版**。（V1）
- **threejsresources instancing 指南**：https://threejsresources.com/techniques/instancing ——何时用 InstancedMesh 的判据表（同形复制、CPU 瓶颈、draw call 多）。（V1）
- **r3f Scaling Performance**：https://r3f.docs.pmnd.rs/advanced/scaling-performance ——**draw call 上限经验值：≤1000 硬上限，理想几百以内**；万级对象用 instancing 后单 draw call 可达。（V1）
- **证据等级**：V1（均为正式发布的博客/文档）。

## B6. 空间索引与视锥/遮挡剔除的开源实现

- **视锥剔除**：BatchedMesh `perObjectFrustumCulled`（B3）+ chunk 化 InstancedMesh（B5）已覆盖我们 90% 需求；不必自研场景图八叉树。
- **遮挡剔除**：
  - `ebeaufay/threedtiles`（https://github.com/ebeaufay/threedtiles ，three.js 3DTiles 查看器，许可待核 V0）内置 **`occlusionCullingService`**：GPU 渲染深度/掩码，逐帧 `update(scene, renderer, camera)` 后指导 tile/对象剔除——**three.js 生态里少有的可直接用的遮挡剔除实现**，可作为阿姆斯特丹密集街区的第二级剔除（V1）。
  - `gkjohnson/threejs-octree`（视锥剔除+raycast 八叉树，作者自注 **unmaintained/unfinished**，只当参考，V1）。
  - WebGPU 下 three-virtual-geometry 的 GPU 簇剔除是远期答案（B5）。
- **结论**：视锥剔除用现成 API；遮挡剔除引入 threedtiles 的 service 思路（或读其源码后自写精简版），不引入完整依赖。
- **证据等级**：V1。

## B7. KTX2 纹理流式加载管线

- **官方链接**：three.js KTX2Loader 文档 https://threejs.org/docs/pages/KTX2Loader.html ；Basis Universal v3 wiki https://github.com/binomialLLC/basis_universal/wiki/
- **要点（V1~V2）**：KTX2Loader 解析 KTX2 容器、**WASM 转码器在 worker 池中按设备 GPU 能力转码**（ETC1S/UASTC→ASTC/BC7/ETC2…）；`setTranscoderPath` 指向 `examples/jsm/libs/basis`（或自托管）；Basis v3 新增 XUASTC/XUBC7 等更高质压缩格式与 DDS 直读；离线编码用 `basisu` CLI 或 toktx/glTF-Transform 的 ktx2 函数。
- **对 WorldSandbox**：离线加工管线最终一步统一 `--texture-compress ktx2`（glTF-Transform 支持），客户端 KTX2Loader 直载，显存/下载双降。folimesh 森林案例（B5）给出"KTX2+分块实例化"组合实战。
- **接入难度**：低（glTF-Transform 离线 + 官方 Loader）。
- **证据等级**：V1（官方文档与 wiki）。

## B8. Worker/WASM 几何处理现成方案

- **glTF-Transform**（https://github.com/donmccurdy/glTF-Transform ，MIT 仓，V1）：**"Web 与 Node 同一套 API"**（README 原文）——`weld/simplify/join/prune/quantize` 等函数皆为纯数据变换，可直接在 Web Worker 里 import 运行，用于"玩家上传模型→浏览器端预处理"或"大模型边加载边优化"。
- 一键管线：`gltf-transform optimize in.glb out.glb`（dedupe/实例化/join/weld/simplify/prune/纹理封顶/Meshopt 压缩，见 https://compress-glb.com/blog/gltf-transform-optimize/ ，V1）——直接纳入我们的离线加工脚本。
- 在线浏览器优化样本：grab3d GLB Optimizer（全浏览器端合并/简化/KTX2/LOD 链导出，证明浏览器端可行）；`@vctrl/hooks`（npm，V1）明确说明其 glTF-Transform 流水线**在主线程跑、未开 worker**——反证：worker 化需要自己做（数据结构可序列化，成本可控）。
- **结论**：离线全量优化用 glTF-Transform CLI；浏览器端轻量处理（玩家上传件）用库函数 + Worker 封装；不做 WASM 自研。
- **证据等级**：V1。

## B9. 玩家逐栋修改后的局部更新（delta 更新/局部重建 batch）——无现成库，但拼图齐了

- **检索结论（本轮多组查询）**：**没有找到"建筑级 delta 更新"的开箱即用实现**——这是我们的自建点。但各部件齐备：
  1. **BatchedMesh 官方支持实例增删**（`addInstance` 及配套实例管理 API，官方 docs，V1）：被修改的楼从原 batch 摘除（`setVisibleAt(false)`），以新 geometry 进"玩家修改覆盖 batch"——**原大 batch 不重建，代价 O(1)**；
  2. **新增几何进 batch**：预分配保留空间（`addGeometry` 的 reserved 参数），玩家建筑多为体量小的改造件，预留在预算内可行；缓冲不足才整批重建（低频）；
  3. **BVH 局部重建**：three-mesh-bvh 支持基于既有 BVH 的增量构建（B4）；
  4. **覆盖层持久化先例**：WorkAdventure `.wam` 覆盖文件按 URL 键控存内联编辑（A4）——"基线不可变 + 覆盖 delta 单独存储"模式可直接映射为"3D Tiles 基线 + buildingId→修改记录表（服务端 SQLite，参考 mmo-city）"；
  5. **同步粒度先例**：mmo-city 的 shared/ 双端一致 + 服务端权威（A7.1）保证修改后客户端按 buildingId 定向重建，广播走既有 500 米网格。
- **推荐架构（无代码，方案结论）**：基线城市 = 不可变 BatchedMesh 集（离线烘焙）；玩家改动 = 覆盖层（独立 mesh/小 batch + 服务端 delta 表）；加载时按区域内 delta 差量恢复。**无需引入虚拟几何等重型方案。**
- **证据等级**：结论 V1（各部件官方文档已核，组合为本笔记推断）。

## B10. 低性能设备降级方案（现成参数配方）

- **画质初始化分档**：dark-moon.org 案例博客（https://www.dark-moon.org/blog/webgl-performance-low-end-devices/ ，V1）——**按 `hardwareConcurrency ≤4`、`deviceMemory ≤4GB`、Save-Data 头 判低配**；像素率封顶：桌面 1.5 / 手机 1.3。
- **动态分辨率**：Mars Rally 案例博客（V1）——**每秒统计 60 帧滚动窗口：>19ms 降 0.1（下限 0.6），<13ms 回升**；后处理三档预设。
- **自适应像素率**：three.js 论坛帖（V1）——**1→1.25→1.5 步进尝试、45 帧测量窗、变更后 30 帧静默、取 75 分位 rAF 间隔**，不超过 devicePixelRatio。
- **对象级降级**：r3f 指南（draw call 预算）+ folimesh（chunk×LOD 距离选级）+ 我们已有"角色距离分级显示"——合并为"距离分档 × 像素率 × 对象密度"三轴。
- **接入难度**：低（纯客户端策略，无新依赖）。
- **证据等级**：V1（三个独立实战来源互证）。

## B11. "浏览器渲染大规模城市"真实案例提炼（5+ 个）

| # | 案例 | 链接 | 可复用技巧 | 证据 |
|---|---|---|---|---|
| 1 | Voxel Paris | https://htmlhub.org/blog/how-voxel-paris-renders-a-city-in-a-few-hundred-draw-calls/ | 全城几百 draw call：按色分桶 InstancedMesh、共享几何、整组 flush | V1 |
| 2 | 3DBAG Viewer | https://github.com/3DBAG/3dbag-viewer | 全国 1000 万栋：3D Tiles 分级流式 + MapLibre 底图同步（Vue） | V1 |
| 3 | barcelona-drive | https://github.com/anmolbhardwaj17/barcelona-drive | OSM+DEM 离线烘焙紧凑二进制、边开边流 | V1 |
| 4 | uludag-campus-tour | https://github.com/umutseve4/uludag-campus-tour-webgl | 程序化生成全部几何：700 树仅 4 draw call、单文件零依赖 | V1 |
| 5 | three-virtual-geometry | https://elad12390.github.io/three-virtual-geometry/ | WebGPU 虚拟几何：簇层级+GPU 剔除+indirect draw，成本与场景规模无关 | V1 |
| 6 | mmo-city | https://github.com/smadrom/mmo-city | 100 人城市 MMO 渲染+同步+压测闭环（MIT） | V2 |
| 7 | folimesh 森林博客 | https://folimesh.hashnode.dev/trees-and-forests-in-three-js-lod-instancing-ktx2-and-wind | chunk×LOD×材质 实例化矩阵 + KTX2 + GPU 风 | V1 |

- **共性技巧排序（对我们性价比从高到低）**：① draw call 预算思维（≤1000，理想几百）；② 同材质合并（Batched/Instanced）+ 分块剔除；③ 离线烘焙到紧凑格式 + 流式；④ KTX2 全链路；⑤ LOD 淡入淡出；⑥ 动态分辨率兜底。

---

# 与现有系统的对照：引入/重复/放弃清单

| 候选 | 判定 | 理由 |
|---|---|---|
| mmo-city（MIT） | **引入（参考+局部移植）** | 栈同构；插值/重连/压测直接抄 |
| Hubs glTF 扩展约定（MPL-2.0） | **引入约定** | 组件标注+lightmap 写进资产，接 Blender 管线 |
| dcl-blender-toolkit（Apache-2.0 选项） | **引入** | LOD/图集/碰撞导出，补离线加工链 |
| 3DBAG 数据 + roofer | **数据采用（许可待核）；roofer 独立工具** | 阿姆斯特丹 LoD2.2 现成 |
| 3DTilesRendererJS Fade/LoadRegion 插件 | **引入** | 已在用库的官方插件，零成本 |
| BatchedMesh + three-mesh-bvh（Batched 支持） | **引入** | 逐栋显隐/拾取/剔除的官方解 |
| KTX2 管线 + glTF-Transform optimize | **引入** | 官方生态，接现有 Blender→glTF 链 |
| 降级配方（像素率/动态分辨率/分档） | **引入** | 纯策略，参数现成 |
| threedtiles 遮挡剔除 service | **算法参考** | 密集街区再评估，先不做 |
| three-virtual-geometry | **暂缓** | WebGPU 前置，远期储备 |
| WorkAdventure / Veloren 代码与资产 | **放弃（仅架构阅读）** | AGPL+Commons Clause / GPLv3+NC 资产 |
| Vircadia / OpenSimulator / Luanti 引擎 | **放弃** | 栈/协议正交或成熟度不足 |
| Hubs ECS 客户端、Decentraland Kernel | **放弃** | 移植成本 >> 收益 |
| 玩家修改 delta 更新库 | **自建（部件齐全）** | 见 B9 组合方案 |

## 待补核实项（下次跟进）

1. barcelona-drive / google-maps-fps 之外的 OSM 项目逐仓 LICENSE 文件核对（V1→V2）。
2. 3DBAG 数据集许可（疑似 CC-BY 4.0，需官网确认）与 viewer 仓许可。
3. mmo-city 源码级抽查（shared/ 目录与插值实现细节，V2→V3）。
4. three.js BatchedMesh `deleteInstance`/`clearInstances` 当前版本 API 细节（用于 B9 覆盖层摘除）。
