# BUILD_VS_REUSE — 自主开发与复用决策表

> 本文件是"WorldSandbox 全流程开源技术与资产复用调研"的交付物六。
> 覆盖项目主要生产环节，回答：哪些功能完全没有必要从零开发，哪些值得保留/重评，哪些必须自研。
> 现有实现依据项目文档（WORLD_PIPELINE / BLENDER_PIPELINE / WORLD_RENDERING / MULTIPLAYER）与实验目录；可复用成果依据本轮调研笔记与资源总表（174 项）。
> 预计收益为区间估计（1 名主程+AI 助手口径），可信度中等。

## 决策总表

| 功能或环节 | 现有实现 | 可复用成果 | 建议决策 | 原因 | 预计收益 |
|---|---|---|---|---|---|
| 地理数据接入（阿姆/东京/香港） | 3DBAG/BGT 接入已验证；PLATEAU 接入实验；香港未接 | 3DBAG OGC API/tile、PLATEAU GIS Converter+Blender 导入器、香港 CSDI 单体化模型+行人路网 | **直接采用** | 体块层数据本身免费且质量高于任何自生成 | 每地区省数十人年当量；接地区 0.5–1 人周 |
| 建筑体块生成（OSM 外围区） | 全球白模（低精度拉伸） | threejs-city（Apache-2.0）extractBlocks/planBuilding；osm2threejs 验证工具 | **直接采用+适配** | OSM 路网喂入需约 1 周适配 | 3–5 人周 |
| 建筑立面/窗户/楼层生成 | 精修管线有近景细节，无程序化立面 | threejs-city TSL 程序化立面（无贴图、逐窗夜间亮灯）；OSM Buildings 程序化窗纹思路 | **直接采用+自扩地域模板** | 温带等 6 类模板无东亚/骑楼/中国校园，需自加 | 6–10 人周（含路面） |
| 道路网格生成（路口/斑马线/人行道/车道线） | 待核查（WORLD_PIPELINE 标记验收未完成） | 无完整开源对等物；RoadForge 特征映射表、barcelona-drive v7 bake 架构、Valdrada 车道图编译可参考 | **自主开发**（唯一无对等物的核心环节之一） | 路口布尔+斑马线摆放+sidewalk 带是硬骨头 | 自写 2–4 周；参考物节省设计摸索 |
| 屋顶生成 | 精修管线已覆盖 | threejs-city roofs + Blosm Pro 手工精修 | **直接采用+调参** | 中国平改坡混合规则需调参 | 1–2 人周 |
| 街道设施（路灯/长椅/垃圾桶/交通灯） | 待核查 | 3dmodelscc0 City Environment Pack（CC0）+ Kenney Roads Kit + KayKit City Builder Bits；摆放脚本参考 Valdrada 记录驱动 | **资产直接采用 + 摆放自写（~1 周）** | 资产现成，分布逻辑需接 OSM/市政记录 | 1–2 人周 |
| 交通模拟（背景车流） | 无 | 近景 IDM 车道图（Valdrada，MIT）+ 远景循环车流（barcelona-drive）；可选 CityFlow（Apache-2.0）服务端 | **局部移植** | 首版"看起来合理"优先于物理正确 | 4–8 人周 |
| 行人寻路与人群 | 无 | recast-navigation-js（MIT，NavMesh+crowd）+ ~100 行社会力 + game-crowd 过街规则 | **直接采用** | 成熟 WASM 移植，文档示例齐全 | 2–4 人周 |
| 玩家车辆/自行车控制 | 待核查 | cannon-es RaycastVehicle（barcelona-drive 结构）；自行车=车辆控制+行人寻路混合 | **自写（成熟套路）** | 无官方 three.js 车辆控制器，但 cannon-es 方案成熟 | 1–2 周；抄参数与结构 |
| 多人角色同步 | Colyseus 500m 网格广播+距离分级已实现 | mmo-city（MIT，同构技术栈：Three.js+Colyseus+SQLite；自己预测+他人 catmull-rom 插值+10 秒透明重连+100 bots 压测脚本） | **保留现有实现，抄 mmo-city 补短板** | 现有架构正确，mmо-city 补"服务端距离筛选/断网恢复/压测"缺口 | 1–2 人月（对齐服务端筛选与重连） |
| 角色形象与换装 | 基础形象 | VRM+@pixiv/three-vrm（MIT）+VRMA 动画；CC0 角色池（KayKit/Kenney/Quaternius）；Rocketbox 115 角色（MIT，有 three.js glTF 转换包） | **直接采用 VRM 主线** | 统一 humanoid 骨架+逐模型机读许可（VRM Public License），天然支持玩家上传形象+服务端校验；RPM 已停服（2026-01 Netflix 收购） | 2–4 人周（含许可校验链） |
| 动画库 | 无 | CMU Mocap 2605 段（可商用嵌入）；Quaternius UAL2（CC0 130+ 动画）；Mixamo（royalty-free 嵌游戏可以，**禁单独分发**，且不对中国大陆账号开放——只作离线借用） | **直接采用** | 统一骨架+VRMA 后动作不绑定模型 | 1–2 人周 |
| 角色控制器（第三人称/相机遮挡/楼梯） | 待核查 | meshwalk（yomotsu，API 完整）或 norio/vrm-game-starter（MIT，VRM+BVH） | **直接采用/移植** | 无需自研控制器核心 | 2–3 人周 |
| 大量角色同屏优化 | 距离分级显示已有 | VAT 方案（three-vat、three.js webgpu_compute_army PR）：近景真骨骼+远景烘焙贴图实例化 | **保留分级+引入 VAT** | 与现有分级显示正交互补 | 1–2 人周 |
| 大规模建筑渲染/合批 | 白模 3x3 邻域+远近切换已实现 | **BatchedMesh+three-mesh-bvh（computeBatchedBoundsTree）**：逐栋显隐/拾取+单 draw call；KTX2 全链路；降级配方（像素率 75 分位/动态分辨率/hardwareConcurrency 分档） | **直接引入 BatchedMesh+bvh，保留现有分块调度** | 官方解，与现有系统互补不冲突 | 2–4 人周 |
| 逐栋修改后的局部更新 | 单栋 GLB 替换已验证 | 原 batch 摘除→覆盖层小 batch+buildingId delta 表（无现成库，拼图齐全：WorkAdventure 覆盖文件模式+mmo-city 同步模式）；Hubs glTF 扩展约定（MPL-2.0） | **自主开发（轻）+模式借鉴** | delta 更新无现成库，但方案清晰 | 1–2 周 |
| 地形贴合/DEM | PMTiles 瓦片源已有 | three-map-terrain（MIT，高程瓦片+OSM 层贴合+GLB 导出）；massif/dem-tiles 切码 | **直接采用** | 无需 GDAL 重型栈 | 1–2 人周 |
| 植被分布 | 无 | OSM 树点自解析（3–5 天）+ 阿姆 Bomenregister/AHN5、香港路政署 API；Kenney Nature 330+Quaternius 116；3D→billboard LOD | **自写轻量层+CC0 资产** | 无现成"OSM 树→实例化 LOD"完整件 | 1 人周 |
| 水面/天空/昼夜 | 无 | three.js Water2/Sky（官方示例）+ ambientCG caustics；光照雾色插值昼夜 | **直接采用** | 低多边形水面是 shader 不是资产 | 3–5 人日 |
| 环境音 | 无 | Freesound CC0 城市氛围+Sonniss GDC（**禁音效文件再分发，玩家导出须过滤**） | **直接采用** | 许可已核 | 2–3 人日 |
| 玩家共建（编辑/替换/对比/回滚） | 单栋替换+服务端 GLB 修订已有 | TransformControls、model-viewer（Apache-2.0）、gltf-transform inspect+gltf-budget 预算检查、polymerge（MIT，diff/merge 思路）、OSM iD 校验闸门模式（只借模式）、Yjs 协同 | **保留自有规则与数据结构；周边工具复用** | 共建规则是核心价值不可外包；校验/预览/对比是通用件 | 2–4 人周 |
| 资产加工管线 | Blender headless+二进制几何已跑通 | glTF Transform（MIT）+gltfpack（MIT）+KTX2+Instant Meshes（BSD）+V-HACD+trimesh；Blender 端 BakeNexus 烘焙队列 | **保留自研骨架+接入现成工具链** | bpy 主干已验证；现成工具覆盖简化/压缩/重拓扑/碰撞 | 70% 环节零开发 |
| 美术统一（调色板映射/图集/比例校准） | 部分手工 | **无现成开源实现**；xatlas 打 UV、KayKit 单图集范式、bpy 重烘 | **自主开发**（核心自研点） | 写实→风格化映射是差异化能力 | 2–3 人周（1,500–2,500 行中占比最大） |
| 资产库 | 依赖上轮清单 | Kenney（全站 CC0，城市系列≈1,400 件）+ Quaternius（CC0 为主，注意新包 QAL 禁"源资产转卖"）+ KayKit（CC0 单图集）+ Poly Pizza CC0 子集（API 抓取）+ ambientCG/Poly Haven 材质 | **直接采用** | 3,000–4,000 件互相匹配的 CC0 主线；玩家二创必须建在 CC0 上 | 数十人年当量，接入 1 周 |
| 程序化城市生成（虚构扩张区） | 无 | threejs-city 全管线（路网→地块→建筑→立面→`city.data()` 世界描述 JSON） | **直接采用** | 世界描述数据层与查询 API 正是需要的 | 已计入立面/建筑条目 |
| 建筑语法引擎（CityEngine 替代） | 无 | symbios-shape（Rust CGA）等小型实现；**Vitruvio/PyPRT 商用有许可红线必须避开** | **算法参考** | 少量立面规则模板×OSM 属性即可，不必引完整 CGA | 规避 3–5 周误区 |
| 世界编辑器（浏览器内） | 无完整编辑器 | three.js TransformControls+自研面板；ThreeEditor 类项目可拆 | **自研轻量编辑** | 共建体验是产品差异化，不宜整体外包 | 见共建条目 |
| AI 辅助内容生产 | 无 | TRELLIS/TripoSR（MIT，需实验，补缺件/玩家照片玩法）；geoflow/3dfier 点云→LoD2（唯一稳定生产级，地理准确）；Hunyuan3D 社区许可限制多（MAU<100 万免费、排除 EU/UK/KR） | **谨慎实验** | 地理真实感来自 GIS 数据；AI 只做加速器，不因标签提优先级 | 视实验结果 |
| 版本管理/回滚 | SQLite 存档已有 | 编辑 delta（changeset JSON）而非 GLB 二进制 diff；polymerge 思路 | **自研数据模型+借鉴模式** | 三维资产二进制版本化无好开源方案 | 1–2 周 |
| 游戏引擎/架构 | TS+Vite+Three.js+Colyseus | 无值得整体更换的项目（Hubs/Vircadia/OpenSimulator/Decentraland renderer 均不迁移） | **保留现有架构** | mmo-city 证明同构栈可行且性能充分 | 避免架构重写风险 |

## 完全没有必要从零开发的清单（重点）

1. **建筑体块与地理底座**：3DBAG/PLATEAU/香港单体化模型直接就是"别人建好的世界"。
2. **程序化立面、屋顶、地块切分、世界描述数据层**：threejs-city 一套解决。
3. **行人寻路/人群**：recast-navigation-js。
4. **通用三维资产**：Kenney/Quaternius/KayKit 约 3,000–4,000 件 CC0。
5. **资产轻量化与压缩**：gltfpack/glTF Transform/KTX2/Instant Meshes。
6. **碰撞体**：V-HACD+trimesh。
7. **动画**：CMU Mocap+UAL2（CC0），无需自做动作库。
8. **材质**：ambientCG+Poly Haven（双 CC0+API）。

## 值得重新评估的现有实现

- **全球白模生成**：候选地区有官方三维数据后，白模仅作外围承接层，投入优先级下调。
- **OSM→体块的自有生成逻辑**（若有）：改用 threejs-city 主体，自有逻辑收缩为"OSM 路网→RoadGraph 适配层"。
- **地形处理**：three-map-terrain 可能替代部分自研地形贴合代码，接入后按实际效果取舍。

## 真正需要自主解决的核心问题（充分利用现成成果后所剩）

1. **OSM→游戏级道路网格**（路口/斑马线/人行道带/车道线）——全球开源空白，2–4 周。
2. **调色板映射与美术统一管线**——无现成实现，是风格化的核心资产，2–3 周。
3. **地域建筑模板**（东亚商铺/骑楼/中国校园立面）——开源没有，需自建模板库，与精修管线联动。
4. **逐栋 delta 更新的渲染层**（batch 摘除+覆盖层）——方案清晰但需自实现，1–2 周。
5. **玩家共建的规则、审核与版本数据模型**——产品核心价值，必须自持。
6. **多人负载与 50 人在线的实测调优**——mmо-city 提供模式，验证靠自己。

## 决策依据的许可底线（一票否决项）

- 玩家可下载/编辑/回传的资产体系**只建在 CC0 上**。
- Synty 等商业包仅限官方内置内容（UGC 平台条款风险）。
- EUPL/AGPL/GPL 项目（Netherlands3D/WorkAdventure/hongkong-sandbox/Gorani 等）只参考不拷码。
- Google 3D Tiles、MMS 点云、3D-BIT00：禁再分发或收费，不进底座。
- barcelona-drive 无 LICENSE：只读不合码。
