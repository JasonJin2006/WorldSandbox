# A2 香港旺角 + 清华大学 已建成三维资源深挖调研

> 调研日期：2026-12-31。检索语言：香港（繁体中文+英文）、清华（简体中文）。
> 与上轮调研的关系：上轮已覆盖香港三维可视化地图、3D-BIT00、实景三维中国、GABLE、Google Open Buildings、Overture 等，本文不重复其基础结论，只记录实质新增。
> 证据等级：V0=线索 / V1=已读官方文档与许可 / V2=已检查源码或数据结构。

---

## 一、香港（旺角 / 油尖旺 / 全港）

### 1.1 核心新发现：三维数码地图已于 2025 年 3 月全港完工并免费开放

这是本轮最重要的一条：香港地政总署（Lands Department）的三维数码地图（3D Digital Map）自 2022-12 分阶段发布，**2025 年 3 月正式覆盖全港**，全部以开放格式、开放标准、开放数据形式供公众**免费下载**（依据：立法会发展事务委员会文件 CB(1)1068/2025(04)，2025-06-24，https://www.legco.gov.hk/yr2025/chinese/panels/dev/papers/dev20250624cb1-1068-4-c.pdf ；官方页 https://www.landsd.gov.hk/sc/survey-mapping/mapping/3d-mapping.html ）。截至 2025 年 5 月数据集使用量已超 2.2 亿次。该文件"智慧经济"一节明确写道：**游戏开发商正运用数据集内逼真的三维城市模型打造以香港街景为背景的沉浸式游戏**——即官方在政策层面明确支持游戏化用途。

组成（三个数据集 + 付费增值数据）：

| 数据集 | 覆盖 | 内容 | 格式 | 收费 | 证据 |
|---|---|---|---|---|---|
| 可视化三维地图（单体化模型 Individualised Models） | 全港 | **超过 22 万幢建筑物**及基础设施、植被、场地、水体、地形，逐物体几何+纹理 | OBJ / OSGB / Cesium 3D Tiles（经 CSDI）；API 为 Cesium 3D Tiles（WGS84） | 免费 | V1 |
| 可视化三维地图（无纹理模型） | 全港 | 同上分类、仅几何 | 同上 | 免费 | V1 |
| 可视化三维地图（方格形式模型 Tile-based Models，即摄影测量实景网格，对应任务清单中的 "3DPM" 性质） | 全港 | 倾斜航拍影像制成的实景网格模型 | OBJ / OSGB / Cesium 3D Tiles | 免费 | V1 |
| 三维室内地图（试点） | 1,250 幢（港九新界，含政府/私人建筑及社区设施） | 层数、单位、出入口、兴趣点 | 机器可读 | 免费 | V1 |
| 三维行人道路网 | 全长 **9,100+ 公里** | 人行道、行人天桥、行人隧道、**全部港铁站非付费区**、公园、商场通道、远足径；含路段坡度、长度、沿途障碍物（梯级/树木）、2,000 个政府设施轮椅通行信息、1,300 部公共升降机数据 | CSDI 可预览下载 | 免费 | V1 |
| 3D-BIT00（三维空间数据，上轮已覆盖） | 全港 | 3 大类 7 副类目精细分级 | 3ds / FBX / Max / VRML | **按售价表收费**，经 HKMapService 2.0 订购 | V1 |
| 车载移动测绘（MMS）点云+街景影像 | 港岛/九龙/大屿山/新界，2021 起持续更新 | 点云密度 4–6cm，影像 7000×3500px；绝对精度水平 0.3m / 垂直 0.5m，相对 ~5cm | LAS + JPG | **付费服务（收回成本）**；提供 ~1GB 免费样本 | V1 |

数据页（已实际打开确认下载方式与格式）：
- 单体化模型数据页：https://data.gov.hk/sc-data/dataset/hk-landsd-openmap-3d-visualisation-map-individualised-models/resource/8211e0f3-12ac-4667-b6f4-d68b856e5f7c （发布日期 2025-03-27，入口为 CSDI geoportal datasetId `landsd_rcd_1671676915450_88604`）
- 方格形式模型数据页：https://data.gov.hk/sc-data/dataset/hk-landsd-openmap-3d-visualisation-map-tile-based-models （资源列表明确给出 1×OBJ、1×OSGB、1×Cesium3DTILES 下载）
- 3D Visualisation Map API 文档：https://portal.csdi.gov.hk/csdi-webpage/apidoc/3d-visualisation-map-api —— URL 形如 `https://data.map.gov.hk/api/3d-data/3dtiles/f2/tileset.json?key=[key]`，**API key 免费申请**（联系 3dmap@landsd.gov.hk）；限速 5GB/s 带宽、100 并发。
- 在线预览：Open3Dhk https://3d.map.gov.hk （含"街景360"全景街景影像，覆盖港岛/九龙/大屿山/新界，带量测功能）

### 1.2 许可条款（V1，已逐条阅读）

依据 DATA.GOV.HK《使用条款及条件》 https://data.gov.hk/sc/terms-and-conditions 及 3D Visualisation Map API 页内嵌条款：

- **允许免费**浏览、下载、分发、复制、列印，**商业与非商业用途均可**。
- 条件三条：
  1. 遵守使用条款；
  2. 在资料及所有复制本上**清楚注明来源**，确认政府及相关机构为知识产权拥有人（工程上即：启动画面/关于页署名"地图资料 © 香港特区政府地政总署"）；
  3. **弥偿条款**：使用者须就因使用/复制/分发资料引起的任何侵权指称向政府作出弥偿（indemnify）。
- 政府保留随时修订/终止提供数据的权利；以香港法律管辖。
- API 另有公平使用政策（限制过度带宽占用）。
- 注意区分：**MMS 点云版权告示明确禁止未授权再分发**（收费服务，条款独立）；3D-BIT00 为收费产品，许可按订购条款——两者都不适合作为游戏底座，游戏用途应绑定免费的三维数码地图数据集。

对 WorldSandbox 的结论：**可商用、可修改、可再分发（衍生作品），玩家共建可行**，义务仅为署名。许可友好度与 CC BY 等价（另加弥偿条款，属政府开放数据常见免责要求）。

### 1.3 旺角 / 油尖旺的覆盖与质量

- 九龙西（含油尖旺区、旺角）的可视化三维地图自 **2024-10** 起发布（立法会文件附件时间表），是较新批次；全港更新计划约每 2 年一轮，港岛/九龙/离岛更新进行中（2026 Q2 完成）。
- 单体化模型 = 每栋建筑独立网格+纹理，天然支持**逐栋编辑、逐栋替换为风格化低模**——这正是 WorldSandbox 需要的工作流：实景网格做底/背街，单体化模型提几何做替换依据。
- 方格形式模型（摄影测量网格）在密集街区（旺角骑楼街、招牌层）会出现倾斜摄影常见的顶部拉花/招牌粘连——不宜直接做街面玩法，适合鸟瞰/远景与作为美术考据来源。
- 目前未发现旺角存在更高精度的官方街区模型（更精细的只有付费 MMS 点云 4–6cm，以及 Open3Dhk 街景 360 影像）。"更高精度街区模型"这一项的结论：**公开层面没有，付费 MMS 点云可按需订购但禁止再分发**（V1）。

### 1.4 香港本地已建成的游戏化/研究项目（可直接复用或参考）

| 项目 | 链接 | 是什么 | 技术栈 | 许可 | 对 WorldSandbox 的价值 | 证据 |
|---|---|---|---|---|---|---|
| **UrbanGround** | https://github.com/UrbanGround/UrbanGround （项目页 https://urbanground.github.io/ ，论文 arXiv 2608.27456） | **以香港全港三维地理数据构建的真实比例城市沙盒**：第一人称行走、建筑/地形碰撞、时钟控制、雨雾、在行人路网上移动的动画行人；并暴露 HTTP 接口供多模态智能体操控。Web 版 + macOS/Win/Linux 原生包 | Unity（IL2CPP 打包）+ 直接流式加载地政总署 3D Visualisation Map 的 Cesium 3D Tiles（tileset 树：`f2`（地形网格）、`building`（单体化建筑）、`infrastructure`）+ 三维行人道路网对齐到 WGS84 作连通图 | **MIT** | **近乎 WorldSandbox 香港侧的完整原型**。其 `sandbox.cfg` 本地瓦片镜像方案（自建 HTTP 镜像 `f2/building/infrastructure` 三棵 3D Tiles 树）直接解决了"全港流式太慢"的问题，可原样搬用；行人路网图 + 碰撞 + 第一人称的管线可整体参考 | V2 |
| **hongkong-sandbox（香港沙盘）** | https://github.com/wiiiimm/hongkong-sandbox （在线 https://hongkong-sandbox.wiiiimm.codes ） | 可把玩的互动 3D 香港：真实 LiDAR 地形（轨道/飞行/步行/观星）、天文台实时天气与潮汐、完整台风模拟（1–10 号风球）、实时气象站与雨区雷达、OSM/卫星底图，中英双语 | **纯静态 HTML + ES Modules + Three.js，零构建零框架**；DEM 用 Python 离线切片成精简 JSON；HK1980↔WGS84↔WebMercator 投影全部在浏览器 JS 内完成；部署就是复制文件（Vercel/CF Pages） | 代码 **AGPL-3.0**；数据按各来源许可 | 证明"Three.js + 离线预处理 + 纯静态"在香港地形层完全可行；其 `source-scripts/` 离线管线与投影代码是**算法参考**（AGPL 注意：参考思路即可，不宜直接拷代码进闭源/非 AGPL 项目） | V2 |
| **hkneon3d（Hong Kong Neon in 3D）** | https://hkneon3d.com/ | 用 3D Gaussian Splatting 对香港霓虹招牌（**油尖旺 + 上环**）做日夜双态三维存档，2026-08 数据 | 3DGS（Kerbl et al. + LichtFeld Studio），富士 X-T30 II + Insta360 X6 采集 | **未标注许可，待核实**（个人项目） | 油尖旺霓虹的**美术参考/素材来源候选**；若联系作者可谈授权。亦示范了"招牌"这一香港街面灵魂元素的重建工艺 | V1 |
| HKUST(广州) 康复应用 | 立法会文件第 8(c) 段 | 以可视化三维地图为底座做虚拟社区游历康复训练 | 未公开 | 非开源 | 佐证数据可支撑长期在线应用 | V1 |
| HKU MARS SpaRV | https://github.com/hku-mars/SpaRV | 校园级 LiDAR-视觉大规模重建与渲染（63,582 张图）研究，代码承诺开源 | 学术 | 未发布完成 | 算法参考（大场景重建），与港大校园无关本项目需求 | V1 |

### 1.5 香港特色元素现成模型（招牌/骑楼/大排档/怪兽大厦）

Sketchfab 检索（经 API 核实许可标签，V1）：

| 模型 | 许可 | 备注 |
|---|---|---|
| Procedural Hong Kong building（8.2 万浏览 / 1920 赞） | **CC BY** | 程序化唐楼/骑楼群，低多边形，风格与 WorldSandbox 最契合 |
| Hong Kong signs pack | **CC BY** | 招牌包，街面氛围核心素材 |
| Hong Kong night street scene free-game ready | **CC BY** | 夜景街景，自称 game ready |
| Evening（1029 赞） | CC BY | 香港夜景场景 |
| Old Hong Kong Buildings | CC BY | 老式唐楼 |
| Hong Kong monster building ×3（怪兽大厦/益昌大厦） | CC BY / Free Standard | 地标物 |
| Hong Kong food stall | Free Standard | 大排档；Standard License 允许游戏内使用但不得再分发资产本体 |

商业付费但可作美术参考（非开源）：RenderHub《Hong Kong Tenement Street - Neon Signs, Bamboo Scaffold》（ATLAS KITS，含霓虹/竹棚/大排档/空调外机，Unreal/Unity/Blender 格式）、DZENDOR《Hong Kong 1993 - Modular Asian City Streets and Interiors》（模块化街景+室内，glTF/OBJ/uasset）。仅作**美术参考**（构图、招牌密度、色板）。

### 1.6 香港两地结论块

- **可获得成品**：全港单体化带纹理三维模型（22 万+ 幢）+ 全港摄影测量网格 + 9100km 三维行人路网 + 1250 幢室内地图 + 5m LiDAR DTM（hongkong-sandbox 引证 HK 5m DTM 经 CSDI/DATA.GOV.HK 开放，EPSG:2326）——全部免费。
- **最精细程度**：单体化模型逐栋纹理约在"看清楼层窗框"量级；付费 MMS 点云 4–6cm 但不可再分发；街景 360 影像可作街面贴图考据。
- **质量最高区域**：全港统一标准，无公开的"旺角特别精细版"；旺角数据属 2024-10 九龙西批次，较新。
- **能否直接转游戏场景**：Cesium 3D Tiles 可直接接 Three.js/Cesium 流式渲染（UrbanGround 已验证 Unity 侧、hongkong-sandbox 验证 Three.js 侧）；但摄影测量网格不满足 50 人在线的风格化低模目标，**正确用法是：以单体化模型提取几何/位置 → 重拓扑+风格化重绘 → 网格做占位/远景**。
- **能否逐栋编辑**：单体化模型本身就是逐栋对象，天然可逐栋编辑/替换（V1，数据描述明确"单体化"）。
- **适合街面游玩吗**：摄影测量网格的招牌层与天桥底部不干净，街面需要美术重构；但三维行人路网（含天桥/隧道/港铁站/商场通道+坡度+障碍物+无障碍数据）为街面玩法提供了现成的**玩法数据层**，价值极高。
- **缺什么**：风格化低模本体（需离线加工流水线）、室内场景（1250 幢室内地图是几何分割而非美术）、人物/载具、招牌的夜景发光资产。
- **从哪块开始**：旺角（弥敦道–花园街–女人街一带）先做 2–3 个街区垂直切片：CSDI 下载该区单体化模型 OBJ + 行人路网 GeoPackage + 街景 360 截图作贴图考据，配 Sketchfab CC BY 招牌包。
- **节省多少**：建筑体量、位置、高度、道路网、行人路网、地形（5m DTM）、地名全部省去重建，估计节省**香港侧 60–70% 场景生产工作量**；剩余工作集中在风格化重绘与街面细节。

---

## 二、清华大学

### 2.1 核心发现：ericz-lab/tsinghua-campus-3d（本轮补充实质细节）

- 链接：https://github.com/ericz-lab/tsinghua-campus-3d ；在线版 https://tsinghua.ai-space.me
- 是什么：**照公开照片、卫星图与 OpenStreetMap 做的清华大学整个校园**，网页内可行走、骑车、轮滑，换季节与昼夜，可进部分室内。作者明确声明为个人非官方作品。
- 技术栈（V2，已读 README 全文）：建筑/树/雕塑/车/人由 `blender/` 内 Python 脚本在 Blender（需 5.2 + numpy/pillow/shapely）程序化生成；`web/` 用 Three.js 展示、Bun 服务；碰撞数据由 `bun web/walls_make.ts` 生成；`data/` 存校园轮廓/地面/树/物件位置/雕塑网格；`research/` 存逐栋楼考证笔记与照片索引。
- 许可（README 明确分项，V1）：
  - 代码、脚本、程序生成贴图、文档：**MIT**；
  - `data/` 建筑轮廓/道路/水面：来自 OSM，**ODbL 1.0**（再分发衍生数据须继续 ODbL）；
  - 参考照片不在仓库，作者/许可在 `ref/**/CREDITS.txt`；
  - **校名、校徽、题字、雕塑与建筑设计权利属各权利人，MIT 不覆盖**；README 特别提示商用 `data/sculpt/` 雕塑模型前自行确认授权。
- 可复现性声明：整套生成步骤"没有在一份全新克隆上从头跑过"；部分招牌文字依赖 macOS 字体。**即：直接 fork 后重建全校园有一定跑通风险，但各脚本模块独立可跑。**
- 对 WorldSandbox 的价值：这是国内唯一已知的"全校园 + 浏览器 + Three.js + 程序化生成 + 考据笔记"完整项目。其最大价值不是直接拿模型（贴图与建模风格是个人手作，量级未知），而是**方法论与管线模板**：分区脚本约定（z_* 分区建筑 / b_* 重点建筑 / in_* 室内 / a_* 物件 / sc_* 雕塑 / lay_* 地面）、逐栋考据流程、碰撞生成、季节系统。接入方式 = **算法参考 + 管线参考**；雕塑/重点建筑局部可谈**局部移植**（MIT 部分明确，雕塑部分待核实）。

### 2.2 官方渠道（均不构成可用三维资产）

- 清华信息化技术中心（https://www.itc.tsinghua.edu.cn/ggfwsd/jxzykf.htm ）：具备三维激光扫描、VR 资源建模全流程能力，已完成全校 400 余间教室**全景 VR 扫描**并提供线上全景导览——这是全景影像而非三维模型，且为校内服务，无公开下载。授权渠道 = 校内合作，不面向公众（V1）。
- "数字孪生高校"仍停留在 CERNET 专访中的**愿景表述**（http://edu.cn/info/zt/szh/202309/t20230906_2459833.shtml ），未发现已发布的官方校园三维数据产品（V1）。
- 结论：**官方不存在可获取的全校园三维模型**。

### 2.3 Sketchfab 逐个核查（经 API，V1）

检索 "tsinghua" 仅 2 个结果：
- **Sundail of Tsinghua University（清华日晷）**：摄影测量（Canon 5D III + Photoscan，2016），28.9k 面，可下载，**CC BY-NC——禁止商用**。https://sketchfab.com/3d-models/none-636eacaa081b41e5ba35601626893a51
- **The Ornamental Column of Tsinghua High School**：注意是**清华附中**装饰柱而非大学校园，110 万面，CC BY。https://sketchfab.com/3d-models/none-692b3413d5b94408ba008d37c54a47f9

**结论：Sketchfab 上不存在二校门、大礼堂、图书馆的可下载三维模型**（此前常见"Sketchfab 有清华建筑"的说法不成立）。

### 2.4 中文互联网流传成果

- B 站《为了庆祝 108 周年校庆，我们把清华大学建成了模型！》（2019，BV1g4411h77h）：学生团队 C4D 制作的校庆短片，**无模型发布、无授权声明**，仅可作美术参考（V1）。
- B 站大二建模课作业（新清华学堂/校史馆改造，SketchUp+Twinmotion，BV1nz4y1B7Jh）：作业存档，无分发（V1）。
- MakerWorld《清华园_清华大学二校门》免费 3D 打印模型（https://makerworld.com.cn/zh/models/487008 ）：可下载、高还原，用于打印场景；**许可按 MakerWorld 平台条款，商用前待核实**，可作重点建筑的**美术参考**或经作者授权后局部移植（V1）。
- 2026 年流行的"Blender MCP 1:1 还原清华"提示词（B 站 opus）说明社区有强需求，但产出物均为视频展示，无开源模型。
- **知乎/CSDN：未检索到可下载的全校园三维成果**（检索于 2026-12-31）。

### 2.5 国内高校横向对比（北大/浙大等）

检索（GitHub/Gitee/官网）未发现北大、浙大存在比清华 ericz-lab 项目**更开放**的校园三维项目；国内高校三维校园普遍以①校内 VR 全景、②商业数字孪生采购、③学生课程作业三种形态存在，均无开放数据。**没有更开放的替代高校**——清华项目就是国内校园三维的开放性天花板。

另注：国家基础学科公共科学数据中心有 ShapeNet 类语义模型库，与校园重建无关。

### 2.6 拼接评估：能否多个独立成果拼出完整校园？

- 现状：唯一完整覆盖者是 ericz-lab 项目（全校园）；其余碎片（日晷摄影测量 NC、二校门打印模型、C4D 短片）许可不一致或无授权，**不能拼合商用**。
- 可行路径：以 ericz-lab 的 MIT 代码+OSM 轮廓为骨架（保留 ODbL 义务），重点建筑（二校门/大礼堂/图书馆）自行以照片考据重建或联系 MakerWorld/B 站作者授权；雕塑层逐件核查。**可拼，但商用拼合的许可清洁度取决于雕塑与校徽处理**。
- 若采用清华场景，建议参照 WorldSandbox 已定的处理原则：校名/校徽/题字做通用化替换或规避。

### 2.7 清华两地结论块

- **可获得成品**：仅 ericz-lab/tsinghua-campus-3d 一个完整品（MIT+ODbL，非官方）。
- **最精细程度**：个人程序化+手工建模，量级为"校园级漫游/短片"而非游戏资产；无官方高精度模型。
- **质量最高区域**：重点建筑（据 README 有 b_* 重点建筑专类与逐栋考据笔记）。
- **能否直接转游戏场景**：部分可以——生成脚本可改参数重出低模，但整体面数/贴图风格需评估；不适合直接并入，适合**作为管线与方法参考** + 重点建筑局部移植。
- **能否逐栋编辑**：程序化生成架构天然逐栋（每栋一个脚本模块），编辑友好度极高。
- **适合街面/步行游玩吗**：作为校园漫游合适；作为"街道视角辨识度"的美术标准不足，需自行风格化。
- **缺什么**：官方数据缺位是根本——若要"真实地理"，清华场景本质只能靠 OSM 轮廓 + 照片考据自建（工作量约等于一个中型街区）。另缺：许可清洁的雕塑/校徽处理、室内、夜景。
- **从哪块开始**：二校门–大礼堂–清华学堂轴线（考据材料最丰富），先做垂直切片。
- **节省多少**：若复用 ericz-lab 管线与考据笔记，可省**约 40–50% 的考据与流程搭建**；建模本体省不了多少（风格化重做）。相比香港（60–70%），清华是"省流程不省建模"。

---

## 三、备选城市（新增亮点，首尔/台北/新加坡/苏黎世之外）

### 3.1 荷兰 3D BAG（TU Delft）——最强逐栋几何底座

- 官方：https://3dbag.nl （TU Delft 3D Geoinformation research group）
- 是什么：**荷兰全国约 1000 万栋建筑**的多细节层次三维模型（LoD1.2 / 2.2），由 BAG 建筑注册数据 + AHN 高程数据自动生成，定期（月度级）更新；自带网页查看器与 API。
- 格式：**CityJSON、GeoPackage、OBJ**；输出含每栋楼的高度与质量指标属性。
- 许可：**CC BY 4.0**（数据页与技术文档一致标注，V1）；配套 AHN DSM 0.5m 为 **CC0**。
- 为什么值得：①全世界最大的"逐栋对象+真实高度+语义属性"开放数据集之一；②CityJSON 对 TS 离线管线极其友好；③**无纹理正是优点**——风格化重绘从干净几何开始比改摄影测量网格快得多；④可作算法参考：如何从注册数据+高程自动生成 LoD2 的完整流水线（开源），对自建中国城市 LoD2 有直接借鉴意义。
- 局限：仅几何无纹理；仅荷兰。接入方式：数据来源 + 算法参考。接入难度低。节省：若做荷兰城市，约省 70% 几何生产。

### 3.2 赫尔辛基（芬兰）——许可最干净的"摄影测量+矢量+点云"全家桶

- 官方：https://www.hel.fi/en/decision-making/information-on-helsinki/maps-and-geospatial-data/helsinki-3d
- 内容（V1，已读官方页）：
  - **实景网格模型**：夏季航摄制成，点位精度 **20cm**，OBJ 格式，**CC BY 4.0**，提供分区下载与 Stadi3D 下载工具；
  - 详细三维城市模型（矢量）、地形模型、**点云公开**（Zenodo，LAS，CC BY 4.0，https://zenodo.org/records/5578198 ）；
  - 社区已有 Blender 导入模板：https://github.com/kinotus/hki-3d-blender （含 3D Tiles 数据集接线与城市原点约定）；
  - Kalasatama 区 3000 万面摄影测量研究数据集（Zenodo 7599228）。
- 为什么值得：北欧城市中许可链最清晰（CC BY 4.0 全家桶）、城市规模适中（约 65 万人口，全城数据体量可控）、**已有 Blender 工作流**——离线加工起步成本最低；20cm 网格精度高于香港公开网格。
- 局限：城市小、亚洲风格无关联；作为"第二城市/扩展城市"测试离线生产流水线的理想试验田。接入方式：数据来源 + 离线生产。接入难度低。节省：试点项目省 60%+。

### 3.3 韩国（首尔 S-Map / 空间信息安心区）——亚洲高 LoD 备选

- S-Map(Virtual Seoul)：首尔全境 605.23km² 数字孪生，**60 万栋建筑** + 桥梁/高架/天桥设施物 + 地形（官方 https://news.seoul.go.kr/gov/archives/528155 ，V1）。
- 국토정보 공간정보 안심구역（https://www.datafreezone.or.kr/center_01.do ，V1）列明免费提供：**LoD1 全国**、LoD2 京畿始兴、**LoD3 大邱**、**LoD4 首尔/京畿/忠清/江原部分地区**——LoD4 意味着含门窗/立面细节的公开三维模型，亚洲罕见。
- 许可背景：韩国 KOGL Type 1（署名后可商用/修改/再分发）覆盖国家地理院（NGII）标注作品；**但 S-Map 逐数据集的下载页与许可条款未逐项核实，标"待核实"**。
- 为什么值得：亚洲街景风格与香港/中国城市可迁移性最高，LoD4 精度可作为"更精细亚洲街区"的对照样本。
- 局限：门户需实名/法人流程的传闻较多，获取流程摩擦大于香港 CSDI；语言门槛。接入方式：数据来源（待核实许可）。接入难度中。

### 3.4 备选城市结论

新增三个亮点按"低成本扩展"排序：**赫尔辛基（最快跑通全流程）→ 3D BAG（最大规模几何底座+生成算法开源）→ 首尔（亚洲风格对照，许可待核实）**。三者均不影响香港作为首发城市的结论；若 WorldSandbox 需要第二个城市验证"多城市架构"，建议用赫尔辛基做流水线试车。

---

## 四、总表（本轮新增资源）

| # | 名称 | 链接 | 解决的问题 | 格式 | 许可 | 接入方式 | 难度 | 节省 | 证据 |
|---|---|---|---|---|---|---|---|---|---|
| 1 | 香港三维数码地图·单体化模型 | data.gov.hk / portal.csdi.gov.hk | 22万+ 幢逐栋建筑几何+纹理 | OBJ/OSGB/3D Tiles | 免费商用+署名+弥偿 | 数据来源→风格化重绘 | 中 | 香港侧 60–70% | V1 |
| 2 | 香港三维数码地图·方格形式模型(3DPM) | 同上 | 全港实景网格 | OBJ/OSGB/3D Tiles | 同上 | 远景底图+美术考据 | 低 | 30%（远景） | V1 |
| 3 | 三维行人道路网 | data.gov.hk (hk-landsd-openmap-3d-pedestrian-network) | 9100km 步行路网+无障碍属性 | 机器可读(CSDI) | 同上 | 玩法数据层直接采用 | 低 | 40% 路网工作 | V1 |
| 4 | 5m LiDAR DTM | CSDI/DATA.GOV.HK | 全港地形 | DEM(EPSG:2326) | 同上 | 地形直接采用 | 低 | 全部地形 | V1 |
| 5 | UrbanGround | github.com/UrbanGround/UrbanGround | 香港真实比例沙盒完整原型 | Unity/3D Tiles | MIT | 算法+管线参考（镜像方案） | 低 | 管线搭建 1–2 月 | V2 |
| 6 | hongkong-sandbox | github.com/wiiiimm/hongkong-sandbox | Three.js 纯静态香港地形沙盒 | Three.js/DEM JSON | AGPL-3.0(代码) | 算法参考（勿拷代码） | 低 | 投影/切片管线 2–4 周 | V2 |
| 7 | hkneon3d | hkneon3d.com | 油尖旺霓虹 3DGS 存档 | 3DGS | 待核实 | 美术参考/联系作者 | 低 | 招牌考据 | V1 |
| 8 | Sketchfab 香港素材包 | sketchfab.com（见 1.5 清单） | 招牌/骑楼/大排档低模 | glTF | CC BY / Standard | 局部移植 | 低 | 街面氛围资产 2–4 周 | V1 |
| 9 | ericz-lab/tsinghua-campus-3d | github.com/ericz-lab/tsinghua-campus-3d | 清华全校园程序化重建 | Blender Py/Three.js | MIT(代码)+ODbL(OSM 数据)；雕塑/校徽待核实 | 管线参考+局部移植 | 中 | 清华考据与流程 40–50% | V1/V2 |
| 10 | 清华日晷(Sketchfab) | sketchfab.com/...636eacaa… | 日晷摄影测量 | glTF | CC BY-NC（禁商用） | 美术参考 | 低 | — | V1 |
| 11 | 3D BAG | 3dbag.nl | 荷兰 1000 万栋 LoD2 几何 | CityJSON/GPKG/OBJ | CC BY 4.0 | 数据来源+生成算法参考 | 低 | 荷兰侧 70% | V1 |
| 12 | 赫尔辛基 3D | hel.fi → helsinki-3d | 20cm 实景网格+点云+矢量 | OBJ/LAS | CC BY 4.0 | 数据来源+流水线试车场 | 低 | 试点 60%+ | V1 |
| 13 | 韩国 LoD3/LoD4 | datafreezone.or.kr; S-Map | 大邱 LoD3、首尔部分地区 LoD4 | 未逐项核实 | KOGL Type 1 部分，S-Map 待核实 | 数据来源（备选） | 中 | — | V1 |
