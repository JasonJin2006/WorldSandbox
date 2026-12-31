# WORLD_PRODUCTION_REUSE_PLAN — 世界生产技术路线（复用版）

> 本文件是"WorldSandbox 全流程开源技术与资产复用调研"的交付物四。
> 回答核心问题：**从真实地理数据/现成三维城市，到可进、可玩、可共建的浏览器世界，每个环节用什么工具，哪些复用、哪些自写。**
> 依据：`notes/BC_generation_traffic.md`、`notes/DG_assets_pipeline.md`、`notes/A1/A2`、`notes/FH_worlds_rendering.md`、`notes/IJL_env_ai.md`。证据等级 V0–V4。

## 总体判断

自动生产线的**绝大部分环节有成熟开源件可复用**，合计可省约 **25–45 人周**（生成侧 12–25 人周 + 加工管线 2–3 人周 + 多人/渲染/环境各若干）。真正必须自写的是四块"硬骨头"：

1. 真实 OSM→道路网格（路口/斑马线/人行道带/车道线）——无完整开源对等物
2. 街道设施摆放脚本（记录/标签驱动）
3. 地域风格立面模板（东亚商铺/骑楼/中国校园——threejs-city 只有温带等 6 类气候模板）
4. 去重分发器（seed→模板×材质×窗型×附加物，约 200 行）

另有一个核心自研点：**调色板映射（写实→风格化统一美术）**，无现成开源实现。

---

## 生产流水线（对应方案二的十一个环节）

```
真实地理数据 / 现成三维城市
        ↓
[1] 数据获取与坐标统一
        ↓
[2] 地形、道路和建筑恢复（体块层）
        ↓
[3] 街区地块与建筑生成
        ↓
[4] 立面、屋顶与街道空间生成
        ↓
[5] 植被与街道设施布置
        ↓
[6] 统一美术风格（调色板映射）
        ↓
[7] 性能优化与碰撞生成
        ↓
[8] 逐栋可编辑模型与渲染包分离
        ↓
[9] 自动分块和发布
        ↓
[10] 浏览器加载与渲染
        ↓
[11] 玩家持续校对和精修（共建闭环）
```

### [1] 数据获取与坐标统一

| 项 | 内容 |
|---|---|
| 首选 | Geofabrik PBF + `osmium` 命令行裁剪；3DBAG OGC API / tile 下载（阿姆）；PLATEAU CKAN + GIS Converter（东京）；香港 CSDI 单体化模型 + 行人路网 |
| 备选 | osm2threejs（MIT，一键出 GLB 验证数据完整度）；Blosm 免费版（Blender 内灰盒） |
| 输入输出 | PBF/CityJSON/CityGML/OBJ/3D Tiles → 局部坐标（ENU）二进制几何/GeoJSON |
| 自研 | 坐标原点与 EPSG 重投影统一（PLATEAU EPSG:6697 问题，ISPRS 2026 论文有现成做法）；数据包许可清单（assets.yaml） |
| 成本 | 0.5–1 人周/地区。风险：PLATEAU 測量法注记逐集核对；PDOK 条款编号待核 |

### [2] 地形、道路和建筑恢复（体块层）

| 项 | 内容 |
|---|---|
| 建筑 | **3DBAG（CC BY 4.0，LoD2.2）/ PLATEAU LoD2 / 香港单体化模型**——体块层成本≈0，无需生成。OSM-only 地区用 footprint+`building:levels`+`height` 拉伸 |
| 地形 | PDOK 3D Tiles Terreinen（阿姆：地面/道路/水面一体）；香港 5m DTM；PLATEAU 地形图层；其他地区 massif/dem-tiles 切码 + three-map-terrain 式贴合 |
| 水体 | BGT 水面多边形（阿姆运河）；无数据地区 OSM water 多边形 |
| 输入输出 | CityJSON/CityGML/DEM → 二进制几何（项目已有格式）+ 语义属性 |
| 自研 | 地形与建筑底面接缝缝合（一次性） |

### [3] 街区地块与建筑生成（OSM-only 外围区）

| 项 | 内容 |
|---|---|
| 首选 | **threejs-city（Apache-2.0）**：`extractBlocks/subdivideBlock/roadsideLots/planBuilding` 纯函数离线跑，地块切分+建筑规划直接采用；把 `growRoads` 换成 OSM 路网输入（适配约 1 周） |
| 备选 | osm2city/OSM2World（上轮已评，基线）；Blender 端 Procgen Maps（headless 样板，许可待核） |
| 输入输出 | RoadGraph（OSM 解析）+ 地块属性 → 建筑体块 + 地块 JSON |
| 节省 | 3–5 人周 |

### [4] 立面、屋顶与街道空间生成

| 项 | 内容 |
|---|---|
| 立面 | **threejs-city TSL 程序化立面着色器直接采用**（米制墙面坐标画窗格/橱窗/逐窗夜间亮灯，无贴图资产）；自扩东亚商铺/骑楼/中国校园模板 |
| 屋顶 | threejs-city roofs（gable/hip/skillion/flat）；中国平改坡混合规则需调参；重点街区 Blosm Pro 手工精修 |
| 道路网格 | **必自写**（2–4 周）：OSM 中心线→路口布尔+斑马线+人行道带+车道线；特征映射表抄 RoadForge（OSM way→车道线/路缘/人行道/高架/灯杆）；架构参考 barcelona-drive v7 bake；纵深参考 Valdrada 车道图编译 |
| 摆放 | 记录驱动摆放抄 Valdrada；沿街商铺细节（遮阳篷/招牌/停车/巴士站）抄 barcelona-drive 清单 |
| 照片恢复立面 | 首版不做（数据不齐工程重）；把 OSM `building:facade:material/buildyear` 映射到模板是必做轻量版（路线已被 Precise/SELFPro 验证） |
| 节省 | 6–10 人周（threejs-city 合计） |

### [5] 植被与街道设施

| 项 | 内容 |
|---|---|
| 树点位 | OSM `natural=tree`/forest 自解析（3–5 天）；阿姆斯特丹 Bomenregister+AHN5 树冠（质量极好）；香港路政署 API+OSM 兜底；清华手工 |
| 树资产 | Kenney Nature Kit（330 件 CC0）+ Quaternius Stylized Nature（116）；LOD 用 3D→billboard（barcelona-drive 做法） |
| 程序化树 | 判定为低 ROI，不做（Space Colonization 类工具产出不可控） |
| 街具 | 3dmodelscc0 City Environment Pack（CC0）+ Kenney Roads Kit 信号灯 + KayKit City Builder Bits |
| 音效 | Freesound CC0 城市氛围包 + Sonniss GDC Bundle（**注意其许可禁止音效文件再分发——玩家导出功能必须过滤**） |
| 天空/昼夜 | three.js Sky + 光照雾色插值（性价比最高）；水面 three.js Water2/自写运河 shader |

### [6] 统一美术风格（核心自研点）

| 项 | 内容 |
|---|---|
| 流程 | 源调色板提取（顶点色/纹理采样）→ CIELAB 最近邻映射到 WorldSandbox 调色板 → glTF Transform 重写 baseColorFactor / bpy 重烘单张 1024 图集（xatlas 打包 UV） |
| 参照 | KayKit 单一 1024 渐变图集（可降到 128）是"统一材质"的天然范本；Quaternius Ultimate Buildings 多调色板图集可作映射目标 |
| 估量 | 自写脚本，2–3 人周（与第[7][9]环节合计 1,500–2,500 行） |
| 无现成工具 | 写实→风格化调色板映射没有成熟开源实现 |

### [7] 性能优化与碰撞生成

| 项 | 内容 |
|---|---|
| 简化/压缩 | gltfpack（MIT，`-si` 简化+量化+合并降 draw call）；glTF Transform `optimize`（dedup+weld+simplify+KTX2/meshopt） |
| 重拓扑 | Instant Meshes（BSD-3，CLI 批量）处理写实源/摄影测量 |
| LOD | 主路线 gltfpack `-si` 2–3 级；写实源先 Instant Meshes 重铺 |
| 碰撞 | V-HACD（凸分解）+ trimesh（凸包/盒）；glTF 用 `-col`/`-colonly` 命名约定；PLATEAU 路线另有 ISPRS 论文的自动碰撞体流程 |
| Blender 批处理 | bpy headless 为主；烘焙队列复用 BakeNexus（GLB/FBX/USD 导出） |

### [8] 逐栋可编辑模型与渲染包分离

| 项 | 内容 |
|---|---|
| 方案 | 原始合批渲染包 + 逐栋 GLB（精修源）；玩家修改 = 原 batch 摘除该栋 → 覆盖层小 batch + 服务端 buildingId delta 表（无需重建大 batch） |
| 借鉴 | Hubs `MOZ_hubs_components`/`MOZ_lightmap` glTF 扩展约定（MPL-2.0，行为/烘焙光照写进资产）；glb-buildings-skill 的"楼层 JSON 文档与几何解耦"设计 |
| 现状 | 项目已有逐栋导出 GLB + 客户端替换链路，此项主要是渲染包/覆盖层的分层整理 |

### [9] 自动分块和发布

| 项 | 内容 |
|---|---|
| 首选 | 自写"网格分块 + 每块 gltfpack 优化 + 增量下发清单"（贴合自有格式，不采用 3D Tiles 主干——b3dm 内 Draco 网格不可二次编辑） |
| 备选 | py3dtilers/3d-tiles-tools（接外部 CityGML/3D Tiles 数据时用）；barcelona-drive v7 二进制瓦片格式与分帧构建帧预算值得逐文件读 |
| 参照 | 3DBAG 官方 viewer（Three.js 千万级建筑 web 渲染）与 3DAmsterdam 1km 瓦片四档 LOD 架构（EUPL，只参考架构不拷代码） |

### [10] 浏览器加载与渲染

| 项 | 内容 |
|---|---|
| 合批 | **BatchedMesh + three-mesh-bvh（新增 computeBatchedBoundsTree）**：逐栋显隐/拾取/剔除+单 draw call 的官方解 |
| 大规模建筑 | BatchedMesh（远处）+ InstancedMesh（重复街具/树木） |
| 纹理 | KTX2 全链路（KTX2Loader + gltf-transform etc1s/uastc） |
| 裁剪 | three-mesh-bvh 拾取/碰撞；视锥剔除内置 |
| 降级 | 像素率 75 分位自适应 / 动态分辨率 0.6–1.0 / 按 hardwareConcurrency 分档（FH 笔记配方） |
| 远期 | three-virtual-geometry（WebGPU）作储备 |
| 案例对照 | barcelona-drive（瓦片环形流式+分帧构建）、3DBAG viewer、mmo-city（100 bots 仅 ~7% 单核 CPU） |

### [11] 玩家校对与精修（共建闭环）

| 项 | 内容 |
|---|---|
| 编辑 | three.js TransformControls（直接采用）+ 建筑选择高亮/信息查看 |
| 上传检查 | gltf-transform inspect + gltf-budget/judg3d 几何与性能预算；边界检查 |
| 预览 | model-viewer（Apache-2.0） |
| 版本管理 | **按编辑 delta（changeset JSON）而非 GLB 二进制**；polymerge（MIT）的 3D 模型结构化 diff+三方 merge 思路；借鉴 OSM iD 的 error/warning 校验闸门与 changeset 模式（只借模式不拷 GPL 代码）；编辑协同 Yjs，玩法仍走 Colyseus |
| 署名 | 修订关联作者 ID（已有实现） |

---

## 交通与人群子系统（服务端/浏览器分工）

| 层 | 方案 | 来源 |
|---|---|---|
| 主干道高保真车流（可选） | CityFlow（Apache-2.0）服务端模拟 → 回放广播 | BC 笔记 |
| 近景车辆行为 | IDM 跟车 + 信号相位 + 转向规划（车道图） | Valdrada client/src/traffic（MIT） |
| 远景背景车流 | 预排轨迹循环车流 | barcelona-drive |
| 玩家车辆 | cannon-es RaycastVehicle | barcelona-drive 结构参考（无 LICENSE，只抄参数与结构） |
| 玩家自行车 | 车辆控制+行人寻路混合 | 组合方案 |
| 行人寻路 | **recast-navigation-js（MIT）直接采用**：离线预烘 NavMesh + 运行时 Detour crowd；包体敏感时用 navcat（纯 JS） | BC 笔记 |
| 行为细节 | 轻量社会力（~100 行 Helbing DFM 教程）+ 行人过街规则（@adatechnology/game-crowd 参考） | BC 笔记 |
| 多人 | Colyseus 广播意图+关键状态；mmo-city 的"自己预测+他人插值+10 秒透明重连+100 bots 压测"模式直接复制改造（MIT） | FH 笔记 |

首版建议：**近景 IDM + 远景循环车流**混合，50 人在线成本最低；首版无需 CityFlow。

## 三套落地路线

### 方案一：最快建成首版可玩世界（对应 REGION_RESOURCE_PLAN 东京方案）
PLATEAU 涩谷（SDK 框选导出 glTF）+ 项目精修管线 + Kenney/Quaternius/KayKit CC0 资产 + threejs-city 路面/立面（换日本模板）+ recast 行人 + BatchedMesh 渲染。约 3–5 人周出"可进、可探索、可骑行、可多人活动、可见建筑共建"的世界。

### 方案二：长期可扩展的自动化生产线
即上文 [1]–[11]。复用占比约 70%；自研集中在四个硬骨头+调色板映射，合计 1,500–2,500 行脚本、4–7 人周一次性投入，此后扩区边际成本≈换数据集。

### 方案三：重点区域高质量精修
- 人工：地标建筑逐栋精修（已有管线）+ Blosm Pro 灰盒/纹理辅助。
- 程序化：threejs-city 立面模板 + 地域模板扩展；运河山墙/骑楼的高重复度适合"模板+参数变化"。
- 现成组件：CC0 资产主线 + 地域缺件自制贴花（招牌/校徽通用化）。
- AI 辅助：TRELLIS/TripoSR（MIT，仅"需实验"级）用于补资产缺件与玩家照片玩法；**地理真实感来自 GIS 数据，AI 只做加速器**；点云→LoD2 建筑（geoflow/3dfier）是唯一"稳定生产"级 AI 管线（产出天然低模且地理准确）。
- 分工原则：程序化打底 → 现成组件填缺 → 人工点睛 → AI 补件。

## 许可红线汇总（生产线视角）

1. **玩家二创与再分发只允许 CC0 来源**：Kenney/Quaternius CC0 包/KayKit/Poly Pizza CC0 子集/ambientCG/Poly Haven。CC-BY 进游戏须署名墙；QAL 包不外发源文件。
2. **Synty 仅限官方内置内容**：其 EULA 明确"Metaverse/UGC 平台需定制授权"——WorldSandbox 允许玩家搭建分享世界，很可能落入此条。
3. Google 3D Tiles 数据源严禁再分发（Blosm 引入时注意）。
4. Netherlands3D（EUPL 强 copyleft）、WorkAdventure（AGPL+Commons Clause）、Veloren 资产（CC BY-SA-NC）、hongkong-sandbox（AGPL）：只参考架构/算法，不拷代码。
5. Vitruvio/PyPRT（CityEngine 商业许可）商用不可白嫖；barcelona-drive 无 LICENSE，只读不合码。
6. MetaHuman 行人"禁止用于训练 AI 数据库"条款；Sonniss 禁止音效文件再分发。
7. 待核实清单（merge 决策前逐个补 V2）：见 CSV 总表"验证状态"列与 BC 笔记文末清单。
