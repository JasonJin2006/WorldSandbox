# 方向B/C 调研笔记：开源城市生成/程序化建模 + 道路街道与交通系统

> WorldSandbox 全流程开源技术复用调研 · 本轮（B/C 方向）
> 上轮已覆盖（不重复收录）：OSM2World、osm2city、3dfier、City3D、BlenderGIS、CARLA、SUMO。
> 证据等级：V0=线索（仅搜索结果/传闻）；V1=已读文档与许可；V2=已检查源码。
> 每条资源包含：名称/链接、解决的问题、技术栈、输入输出、质量与成熟度、许可（条款+依据）、商用/修改/再分发、成本、接入方式（直接采用/离线生产/局部移植/算法参考）、接入难度、节省工作量估计、局限。

---

## 一、方向B：OSM→三维渲染器生态（Web 端实现）

### 1.1 F4 map（F4 Group，法国）— 闭源参考物
- **链接**：https://demo.f4map.com/ ；https://www.f4map.com/ ；OSM wiki: https://wiki.openstreetmap.org/wiki/F4map
- **解决的问题**：WebGL 上对 OSM 做高质量 3D 渲染（建筑、屋顶形态、街道植被、旗帜、广告牌等），是"OSM 上限观感"的行业标杆。
- **技术栈/输入输出**：闭源服务，输入 OSM 标准数据；输出为在线 demo。
- **质量/成熟度**：长期在线运营，渲染质量最高一档。
- **许可**：**闭源商业**。Bellingcat 工具库条目明确其提供者为法国商业公司 F4 Group，demo 不开放地面视角。证据：https://github.com/bellingcat/toolkit/blob/main/gitbook/tools/f4map/README.md （V1）
- **商用/修改/再分发**：不可修改/再分发；商用需联系公司。
- **成本**：demo 免费，商业方案付费。
- **接入方式**：**算法/观感参考**（渲染优先级、屋顶类型映射、街道氛围细节清单）。
- **接入难度**：—。**节省工作量**：不省实现量，但省"设计观感标准"的摸索时间。
- **局限**：无法离线批量生产；空中视角为主，无地面视角。

### 1.2 OSM Buildings（kekscom/osmbuildings 2.5D + OSMBuildings/OSMBuildings WebGL 独立版）
- **链接**：https://github.com/kekscom/osmbuildings ；https://github.com/OSMBuildings/OSMBuildings ；https://osmbuildings.org/
- **解决的问题**：在交互地图上展示建筑几何：footprint 拉伸成体块 + 贴合墙面的程序化窗户纹理；自带服务端 GeoJSON tile 协议（docs/server.md）。
- **技术栈**：JS（2.5D Canvas 与 WebGL 两套）；输入 OSM building 数据 → 内部 GeoJSON tiles → 浏览器渲染。
- **质量/成熟度**：项目已进入维护期（npm 上 `@community-garden/osmbuildings` 4.1.1 为 6 年前发布），但协议与渲染思路稳定。
- **许可**：npm 页面标注 **MIT**（https://www.npmjs.com/package/@community-garden/osmbuildings ）。依据为 npm 元数据，未逐行核对仓库 LICENSE → 建议 merge 前看一眼（V1，接近 V2）。
- **商用/修改/再分发**：MIT 允许全部。
- **成本**：0。
- **接入方式**：**算法参考 / 局部移植**。最有价值的是两点：①"按墙面展开坐标程序化画窗"的做法（无需每栋楼 UV）；②服务端按瓦片切片的 BBox 索引结构。
- **接入难度**：低-中。**节省工作量**：立面程序化纹理部分 2-5 人日（threejs-city 已做得更好，见下）。
- **局限**：无道路/植被/街道设施；LOD 粗；社区不活跃。

### 1.3 three-geo（w3reality）
- **链接**：https://github.com/w3reality/three-geo
- **解决的问题**：给定 GPS 坐标+半径，实时生成卫星贴图 3D 地形（THREE.Mesh），支持经纬度↔WebGL 坐标投影（proj/projInv/unitsPerMeter）。
- **技术栈**：TS/three.js；输入 Mapbox Maps API 的 RGB-DEM（**必须 Mapbox token，在线 API**）。
- **成熟度**：更新缓慢；官方建议 Windows 下用 WSL2 构建。
- **许可**：**MIT**（README badge + LICENSE 文件，V1）。
- **成本**：0（Mapbox 有免费额度，超出付费）。
- **接入方式**：**算法参考**（地形投影与 meters/unit 换算写得干净）；WorldSandbox 服务端离线管线里地形应由 DEM 自产，不宜运行时依赖 Mapbox。
- **接入难度**：低。**节省工作量**：0.5-1 人日（仅坐标换算思路）。
- **局限**：只做地形，不做建筑；依赖在线 API。

### 1.4 geo-three（tentone）
- **链接**：https://github.com/tentone/geo-three ；文档 https://tentone.github.io/geo-three/docs/
- **解决的问题**：three.js 瓦片式全球地图可视化：MapView（PLANAR/SPHERICAL）+ LOD 控制（raycast/radial/frustum 三种）+ 自定义 MapProvider/MapNode 接口；支持 CPU 或 GPU 顶点位移生成地形。
- **技术栈**：TS/three.js，npm 包，活跃维护（FOSSA 徽章，文档站齐全）。
- **许可**：**MIT**（README 明文"MIT license that allow for commercial usage ... without any cost"，V1）。
- **成本**：0；地图服务需各 provider 账号（OSM provider 无需 key）。
- **接入方式**：**直接采用（地形底座）/ 局部移植**。若 WorldSandbox 客户端要"瓦片流式地形 + 自定义建筑层"，MapView 的 LOD 骨架可直接复用，把建筑作为自定义 MapNode 插入。
- **接入难度**：中。**节省工作量**：瓦片 LOD 调度 3-7 人日。
- **局限**：本身不含建筑/道路生成；GPU 位移地形不可 raycast。

### 1.5 osm2threejs（PyPI / GitLab，Yusuf Eminoğlu）★离线批量小而美
- **链接**：https://pypi.org/project/osm2threejs/ ；源码 https://gitlab.com/geophilo1/osm2threejs
- **解决的问题**：**纯 Python、零依赖**，把 OSM/GeoJSON 一次性转成交互 three.js HTML 页、校验器干净的 glTF/GLB、OBJ、DXF、3D GeoJSON——一条命令完成"OSM→3D 模型文件"，非常适合离线批量生产与管线粘合。
- **技术栈**：Python ≥3.9；输入 OSM XML/Overpass/GeoJSON → 输出 GLB/OBJ/HTML 等。
- **成熟度**：v0.13.2，较新（活跃），有 CITATION.cff 与文档。
- **许可**：**MIT**（PyPI License 字段 + LICENSE，明确注明 OSM 数据仍受 ODbL 约束）（V1）。
- **成本**：0。
- **接入方式**：**离线生产工具**。适合：快速校验某城市 OSM 数据完整度、生成灰盒底模给美术评审、作为 Node/Python 管线中的"底模哨兵"。最终生产线大概率自写解析（因为要控制 LOD/分块/实例化），但初期验证与美术沟通用它极省事。
- **接入难度**：低。**节省工作量**：3-5 人日（原型与验证阶段）。
- **局限**：无纹理/立面/植被；单文件输出为主，非游戏引擎级分块。

### 1.6 其他 Web 端线索（V0 汇总）
- **glosm**（https://github.com/AMDmi3/glosm ）：C++/OpenGL 3D OSM 渲染框架，明确支持交互与**批量渲染器（tiler）**两种模式——"批量"思路值得参考。许可待核实。C++，接入价值低。
- **three-map-terrain**（https://github.com/whidrubeld/three-map-terrain ）：任意地图瓦片+高程+OSM 建筑/道路/桥梁的 three.js 全家桶，宣称 GLB/STL/USDZ 导出。V0，许可待核实，值得后续读 README。
- **threejs-maplibre**（https://github.com/clement-igonet/threejs-maplibre ）：NLnet 资助的 three.js + MapLibre 互操作引擎（瓦片、矢量样式、3D 对象、导航）。NLnet 项目通常 BSD/MIT，待核实。V0。
- **openstreetmap-racer**（Godot 4）：用 `osmium` 命令行秒级裁剪全国 PBF 再烘瓦片的工程化做法，与 barcelona-drive 的 bake 思路一致（见二.3.2）。V0。

---

## 二、方向B：Blender 系 OSM/城市导入与生成

### 2.1 Blosm（blender-osm）免费版 vs Pro（vvoovv）★离线灰盒首选
- **链接**：https://github.com/vvoovv/blosm （wiki 有 Premium/Pro 功能表）；旧仓库 https://github.com/walney/blender-osm ；Pro 在 Gumroad 购买。
- **解决的问题**：Blender 内一键下载导入 OSM 建筑/道路、SRTM 地形、Google 3D Tiles、GPX。
- **免费版 vs Pro 差异（依据 blosm wiki Premium 页 + blendervisualinvestigation 整理，V1）**：
  - 免费版：OSM 建筑=无纹理体块 mesh；地形 SRTM；Google 3D Tiles 导入；森林=平面多边形。
  - Pro：OSM 建筑**带默认材质+可平铺纹理+UV 映射**；夜景亮窗材质；森林与单树导入为 3D 对象；自定义平铺建筑纹理；多 3D Tiles 纹理一键烘焙；实验性导出带纹理场景。
- **技术栈**：Blender Python add-on；输入 OSM/SRTM/3D Tiles → Blender mesh。
- **成熟度**：长期维护的商业个人项目，社区口碑好。
- **许可**：**免费基础版免费但不开放完整源码（Proprietary freeware，待核实具体 EULA 条款）**；Pro 付费闭源（Gumroad 单许可）。**注意**：`walney/blender-osm` 的 `release` 分支仅为免费版代码的存放处，不等于 Pro 开源。
- **商用**：用它生成的资产用于商业游戏**一般可行**（输出物归用户）；但 **Google 3D Tiles 数据源严禁再分发**，纹理若选 textures.com 等需遵守该站许可。
- **成本**：基础版 0；Pro 约 $24.9-$99 区间（Gumroad，价格随版本浮动，购买前核实）。
- **接入方式**：**离线生产**（美术在 Blender 里拉取目标城市灰盒→手工修→导出 GLB）。作为 WorldSandbox"人工精修重点街区"的工作流。
- **接入难度**：低（Blender 使用即可）。**节省工作量**：每个试点街区 2-4 人日。
- **局限**：Pro 的纹理是通用平铺纹理（非逐楼照片）；OSM 高度缺省时估算规则简单。

### 2.2 Gorani（Blender 扩展，日本 PLATEAU + 韩国公共数据）★PLATEAU 生态"生成侧"代表
- **链接**：https://extensions.blender.org/add-ons/gorani/ ；https://gorani.site/en ；issue 仓库 https://github.com/969flash/gorani-plugin/issues
- **解决的问题**：在 Blender 中按行政区划一键导入日本 MLIT **PLATEAU 三维城市模型**（实测层高/层数，306 个自治体，OSM 补全）+ 国交省 GSI 5m DEM 地形；韩国为地籍/分区/建筑+1:5000 等高线；另有 Rhino/SketchUp/Archicad 版本（作者 Woojin Cho 站点）。每地区数据本地缓存，支持离线重放。
- **技术栈**：Blender Python；输入 PLATEAU CityGML/GSI 栅格/韩国公共数据 → Blender mesh+材质。
- **成熟度**：v0.4.0（2026-10 发布，3 周前仍在更新），下载 2029，活跃。
- **许可**：Blender Extensions 页列出 **GPL-3.0-or-later + BSD-2-Clause**（V1）。GPL 对 Blender 插件输出物（模型文件）通常不传染——同 blender-driving-scenario-creator 的 GPLv3 例外逻辑，但**建议再核实其输出物条款**。
- **商用/修改/再分发**：代码 GPL（改了要开源）；产出模型归用户，但受 PLATEAU 数据本身条款约束（PLATEAU 数据 CC BY 4.0，可商用需署名）。
- **成本**：0；数据免费。
- **接入方式**：**离线生产 + 管线参考**。对 WorldSandbox 的中国城市无直接数据价值，但其"官方 CityGML→Blender、OSM 兜底补全、地形配准"的工程路径与 PLATEAU GIS Converter 互补，可作为"若未来接入中国城市三维数据（如各地 CIM 平台）"的模板。
- **接入难度**：低。**节省工作量**：对 PLATEAU 覆盖城市 3-5 人日；对中国城市为方法论参考。
- **局限**：仅日本/韩国数据源；Blender 手工工作流，非 headless。

### 2.3 PLATEAU 官方工具链（"生成"侧盘点）
- **PLATEAU GIS Converter**（开源，见 https://www.mlit.go.jp/plateau/learning/plateau-development-chart/ ）：CityGML→GeoPackage/GeoJSON/3D Tiles/MVT/CZML/KML/**glTF**/Shapefile/OBJ 等 10 种格式批量转换，速度快、支持多文件合并（V1）。
- **PLATEAU SDK for Unity / Unreal**：官方导入+范围选择+LOD 工具；**PLATEAU Utilties** 提供按名称等条件批量选择（https://www.mlit.go.jp/plateau/learning/supporttool/ ，V1）。
- 结论：PLATEAU 生态里属于"生成"的第三方工具极少，Gorani 是最佳代表；其余多为数据转换/导入。WorldSandbox 若做日本城市可直接用 GIS Converter→glTF→Blender 加工。

### 2.4 Blender 程序化城市生成 add-on（小项目精选）
- **Procgen Maps**（https://github.com/Beneking102/bene-proggen-maps ，V0→V1 待读源码）：Blender add-on，秒级生成"街道+建筑+公园+河流+地形+ dungeons"整图，**纯程序化、按 seed 确定性、支持 headless**，导出 glTF（带碰撞/LOD/可行走地面）、FBX、USDZ、SVG、JSON。目标 Blender 4.2+，有 CI 测试。许可待核实。价值：headless Blender 批量产出的工程样板；虚构城市灰盒可选。
- **Villevite**（https://github.com/burghain/villevite ，V0）：面向"合成训练数据"的 Blender 城市生成器，特色是**变宽度道路+智能交叉口计算+植被**，资产驱动架构。许可待核实。
- **IRCSS/Blender-Geometry-Node-French-Houses**（https://github.com/IRCSS/Blender-Geometry-Node-French-Houses ，V0）：北欧/法国民居风格的 Geometry Nodes 全流程资产（blend 文件+demo 场景），是"**地域建筑风格做成 GN 节点组**"的完整范例——WorldSandbox 要做"欧洲运河房/中国校园/骑楼"时，这就是可照抄的制作模板。许可待核实。
- **AxiDreamdragon/city-generator**（V0）：Blender 4.2 GN 城市生成器，简单参数化。
- **Cellscape**（Superhive 付费，非开源）：MarkovJunior/WFC 城市生成器（16 个 WFC tileset）。**算法参考**：用 WFC 拼接"街道 tile"保证连通性，是对"大规模重复建筑去重"的一种思路（见四.2）。
- **Roadscape**（Superhive 付费，非开源）：GN 道路生成套件 4.x，"OSM Lazy mode"自动从 OSM 路径生成带高程与自动交叉口的道路——**再次证明"OSM 中心线→自动交叉口的 GN 道路"是可行且稀缺的**（开源端没有对等物）。

---

## 三、方向B：CityEngine 替代 / Shape Grammar 开源实现

### 3.1 三个小型 CGA 引擎（低 star 但解决具体难题）
| 项目 | 链接 | 内容 | 许可 | 证据 |
|---|---|---|---|---|
| **symbios-shape** | https://github.com/TheJanusStream/symbios-shape | **纯 Rust 的 CGA derivation 引擎**：文本或 Rust 写规则（`Lot --> Extrude(...) Split(Y) {3: Ground \| ~1: Body \| 2: Roof}`），输出带朝向的 mesh 实例列表供任意渲染器使用 | 待核实 | V0 |
| **ShapeML / ShapeMaker** | https://github.com/stefalie/shapeml | 受 CGA/G² 启发的规则建模框架：解析器/解释器+交互预览器，学术血统（TU Berlin 系） | 待核实 | V0 |
| **edifice** | https://github.com/DonBeleren/edifice | Flex/Bison 解析的自定义 DSL shape grammar（split/group/color/texture），Qt+OpenGL 查看器，含"沿街两排混合风格塔楼"示例 | 待核实 | V0 |

- **共同价值**：CGA 语法子集（Extrude/Split/Repeat/Component）的参考实现。若 WorldSandbox 走"**少量立面规则模板 × OSM 属性参数**"路线，可从 symbios-shape 抄 derivation 逻辑（Rust→TS 移植量约 1-2 周）。
- **接入建议**：不整体采用；取"规则求值器"的算法。**接入难度**：中。

### 3.2 gylleus/citygen（Unity，split grammar + 逆程序化立面）★论文级参考
- **链接**：https://github.com/gylleus/citygen （GitHub Pages 完整方法文档）
- **解决的问题**：硕士论文：①split/repeat/decompose/protrude/replace 规则集的程序化生成器（含街道+街区切分）；②**逆程序化**：给一张立面照片+终端区域标注图，自动求出 split/repeat 规则（基于 TU Delft 引用的《Inverse Procedural Modeling of Facade Layouts》），可把规则迁移到不同尺寸楼体。
- **技术栈**：Unity3D/C#。
- **成熟度**：2017 前后论文项目，文档完整，无持续维护。
- **许可**：**待核实**（README 未显式声明）。
- **成本**：0。
- **接入方式**：**算法参考**。逆程序化的 repeat-area 检测伪代码（重叠区间消解、对称性搜索）写得清楚，未来做"从街景/照片恢复立面模板"时直接照抄流程。
- **接入难度**：中。**节省工作量**：研究期省 2-4 周文献复现时间。
- **局限**：平面立面（无 protrude 输出）、输入照片要求苛刻（无车无树、透视校正难）。

### 3.3 Esri 官方系（许可红线清单）
- **PyPRT**（https://pypi.org/project/pyprt/ ）：CityEngine Procedural RunTime 的 Python 绑定，可直接跑 CGA 规则批量产 3D。**非开源**；运行需 CityEngine 许可。**算法参考/小规模试验**，不可作生产线底座。
- **Vitruvio（UE 插件）**（https://github.com/Esri/vitruvio ）：UE5 内运行 CGA 规则生成程序化建筑，建筑保持参数化。许可：个人/教育/非商业免费；**商业使用要求组织内至少 1 份最新版 CityEngine 商业许可**；Example 目录 Apache-2.0（V1）。WorldSandbox 商业化前不可白嫖。
- 结论：**商用路线必须避开 PRT**，用三.1/3.2 的开源 grammar 或自写规则求值器。

---

## 四、方向B：three.js 生态的程序化建筑/立面（★本轮最高价值发现群）

### 4.1 threejs-city（AskAlice/threejs-worldgen）★ Apache-2.0，整套"道路→街区→建筑→立面→路面"管线
- **链接**：npm https://www.npmjs.com/package/threejs-city ；源码 https://github.com/AskAlice/threejs-worldgen ；demo https://askalice.github.io/threejs-worldgen/demo/city.html ；API 文档 https://askalice.github.io/threejs-worldgen/docs/
- **解决的问题**：从 seed 生成聚落：①选址（平坦×临水×气候×排除 biome）；②**道路生长**（arterial→collector→local，Parish & Müller 2001 分段算法 + Chen et al. 2008 张量场，避水避陡坡、吸附路口、拒绝锐角、跨小河架桥，输出平面 RoadGraph）；③街区→地块（half-edge 遍历取面、按路半宽+人行道内缩、保持临街面的 OBB 递归切分；空旷路侧也有地块）；④分区（downtown/residential/industrial/park/farmland）；⑤建筑（塔楼 podium/shaft/crown、公寓带阳台、坡屋顶民居带 L 翼/烟囱/高脚）；⑥**TSL 程序化立面与路面着色器**：按"墙面米制坐标"画窗格/窗框/橱窗/逐窗哈希点亮的夜间灯，程序化灰泥/砖/木/石/混凝土/玻璃/土坯/金属；屋顶瓦/板岩/木瓦/金属/茅草；路面车道线、磨损车辙、裂缝、补丁、卵石、土路、路缘——**全部无贴图资产**；⑦地形沿路整平（FlattenPath）；⑧渲染：BatchedMesh+LOD 换几何+8 种共享单元几何实例化阳台栏杆水箱天线等；⑨**`city.data()` 导出 JSON**：道路节点边（等级/路面/宽度/人行道/车道/限速）、地块（分区/多边形/临街信息）、建筑（风格/材质/屋顶/高度/footprint/入口），并带 `pointOnEdge/laneOffset/roadAnchors/shortestPath`（自行车/汽车路由）等查询 API——**这正是 WorldSandbox 需要的"世界描述数据层"**。
- **技术栈**：TS + three.js（WebGPU/TSL，核心也可纯函数离线跑：`planCity/growRoads/extractBlocks/subdivideBlock/roadsideLots/planBuilding/gradeRoads/buildingGeometry/roadGeometry/cityData` 全部导出且无 DOM/GPU 依赖）。
- **成熟度**：v0.1.0，2 个月前首次发布；性能口径：600m 半径小镇（200-300 栋）规划 0.1s；1.5km 城市（3600 栋/6000 路边）<1s；有 progressive 分帧模式。**新项目，API 可能变动**。
- **许可**：**Apache-2.0**（npm License 字段，V1）。商用/修改/再分发全部允许，保留 NOTICE 即可。
- **成本**：0。
- **接入方式**：**直接采用（虚构/半真实城市底座）+ 局部移植（把真实 OSM 道路数据喂进 `extractBlocks` 之后的阶段）**。它的张量场路网是给虚构世界的；WorldSandbox 用真实 OSM 时，可用其"地块切分+建筑规划+立面+路面着色器"，把 `growRoads` 换成 OSM 解析。
- **接入难度**：中（需要适配 OSM 输入→RoadGraph 结构）。**节省工作量**：**道路网格+街区地块+建筑体块+程序化立面+路面细节合计约 6-10 人周**——这是本轮全部资源中对 WorldSandbox 价值密度最高的一项。
- **局限**：WebGPU/TSL（需 fallback 考量）；无行人/车辆模拟（traffic 仅数据）；建筑风格为温带/寒带/干旱/地中海/热带/湿地 6 类气候模板，**无东亚/中国风格**（需自加模板）；无街道设施摆放。

### 4.2 大规模重复建筑的变化与去重
现有开源没有专门"去重系统"，实践方案分散在四处，建议组合：
1. **参数哈希变化**（threejs-city）：`variation` 参数 + 逐窗哈希（同模板不同材质/窗型/夜间亮灯模式），成本最低，首选。
2. **材质槽池**（brandybrawler/Intelligent-Building-Generator-Documentation，UE，V0）：每建筑类型暴露材质槽，生成时每槽随机抽池——思路通用。
3. **WFC/MarkovJunior tile 拼接**（Cellscape，付费非开源，算法参考）：保证变化块拼起来连通合理。
4. **立面程序化着色器**（threejs-city TSL / OSM Buildings）：同几何不同像素级外观，观感"去重"效果最好且零内存增量。
结论：**去重不需要专门工具，是世界生成分发逻辑的一部分，自写 ~200 行分发器（seed→模板+材质+窗型+附加物）即可**。

### 4.3 单体建筑生成器（小而老但能抄）
- **Aljullu/threejs-procedural-building-generator**（https://github.com/Aljullu/threejs-procedural-building-generator ，**MIT**，46 stars，2018 停更，V1）：three.js 参数化建筑配置器：墙面/屋顶纹理切换、门窗排布、高度层数，纹理驱动。价值：最小可读样本，1-2 小时读完"窗格 UV 摆放"的做法。
- **glb-buildings-skill**（https://github.com/hec-ovi/glb-buildings-skill ，V0）：**"建筑=楼层带 JSON 文档而非 mesh"**：改一层重建全楼、其余不动；产出校验过的低多边形 GLB（Unreal/Unity/three.js 通用）+ three.js 蓝图编辑器 + agent CLI。许可待核实。这个"JSON→GLB、楼层数据与几何解耦"的设计对 WorldSandbox 的建筑数据模型有直接借鉴意义。
- **BasicProceduralBuilding**（https://github.com/achrefelouafi/BasicProceduralBuilding ，V0）：把 Blender Geometry Nodes 建筑图移植成 three.js 配置器（立面=1×1 网格）——GN→JS 的移植方法论样本。

### 4.4 立面恢复研究（照片/开放数据→立面结构）
- **gylleus/citygen 逆程序化**（见三.2，V1）：标注图+照片→split/repeat 规则。
- **SELFPro**（arXiv 2612.25137，V0）：单图→元素级可编辑 facade program（层级布局+窗/阳台/凸窗 DSL），利用建筑重复性与对称性。代码是否放出待核实——先作论文追踪。
- **Precise**（https://github.com/ikh-innovation/Precise ，V0）：单张立面照→语义分割（SegFormer/SEEM 后端可选）+**楼层高/层数+墙体材质+结构化 JSON**。许可待核实。若 OSM 立面数据不足，这是"街景→立面参数"的现实路径。
- **glassscan**（V0）：街景全景+3D footprint 反算真位姿、立面边缘投影、矫正条带分割，估窗墙比——方法学参考。
- **LSAA dataset**（https://github.com/ZPdesu/lsaa-dataset ，IEEE TVCG 2020，V0）：20 万张全景立面资产数据集，可作训练/模板来源。
- 结论：首版**不用**照片恢复（数据不齐、工程重）；但把 "OSM building:levels +building:facade:material + buildyear" 映射到立面模板是必做的轻量版，路线已被 Precise/SELFPro 验证可行。

### 4.5 引擎系城市生成插件
- **citygen-godot**（https://github.com/t-mw/citygen-godot ，GDScript，V0）：经典 segment-based 城市生成（人口热图驱动密度）的 Godot 3 移植，站点 t-mw.github.io/citygen-godot。许可待核实。仅算法参考（L-System 路网）。
- **CityCrafter3D**（Godot Asset Library #4188，V0）：槽位网格+分区类型（noise/随机）分配建筑的 4.4 社区插件。许可待核实。
- **KenneyNL/Starter-Kit-City-Builder**（Godot 4.6，**CC0**，V0）：摆房子模板而非生成器；Kenney 资产可当街道设施素材库。
- **RoadForge**（https://github.com/YuuhenR/roadforge-osm-ue5-procedural-city ，UE5.7 C++，V0）：**OSM way→spline→程序化道路网格+车道线+路缘+人行道+高架桥面+简易建筑+实例化路灯**，运行时 C++ 网格生成（非预制资产库），中英双语 README。许可待核实。**其道路特征清单（车道线/路缘/人行道/高架/灯杆）与 OSM way 的映射表值得整表抄**。
- **HoudiniEngineForUnreal 重制版**（V0）：个人重写、更快 I/O，许可情况复杂，不建议依赖。
- **symbios-ground-lab / symbios-tensor**（Rust+Bevy，V0）：张量场路网（RK2 积分、空间哈希吸附 T 型/十字路口、等高线主路+梯度次路）开源实现——若需要"非格网真实感路网"的算法细节，读这个比读论文快。
- **CityStack / citypy**（TU Delft 论文配套，https://github.com/OliverJPost/CityStack ，V1）：城市形态分析→typology grid 编码→按目标类型分布生成"合理城市"的开源 CLI，学术论文级可复现。算法参考（做"按中国城市形态分布生成街区"时的理论框架）。

---

## 五、方向C：道路、街道空间与交通系统

### 5.1 离线道路生产工具
| # | 工具 | 链接 | 许可 | 解决的问题 | 接入建议 | 证据 |
|---|---|---|---|---|---|---|
| 1 | **libOpenDRIVE** | https://github.com/grepthat/libOpenDRIVE （原 pageldev） | **Apache-2.0**（repo 徽章+FreePorts 记录 APACHE20，V1） | 轻量无依赖 C++：解析 OpenDRIVE 1.4 → `RoadNetworkMesh`（可直接导 OBJ），可编 WASM 带 web viewer | **离线生产**：若未来从 OpenDRIVE（政府/车厂/PLATEAU 邻接数据）入库道路，一条命令出网格。真实 OSM 城市暂不需要 | V1 |
| 2 | **esmini** | https://github.com/esmini/esmini | **MPL-2.0**（org 页明示，V1） | OpenSCENARIO 播放器+`odrviewer`（可视化 OpenDRIVE 路网，可撒随机交通验证路网） | **算法参考/验证工具**：验证自制路网拓扑连通性 | V1 |
| 3 | **blender-driving-scenario-creator** | https://github.com/johschmitz/blender-driving-scenario-creator （Persival-GmbH） | **GPL-3.0**；**0.40.0（2026-12-24）起对"程序化生成输出"加了例外**，并区分用户静态场景与自带实体模型的署名（V1） | Blender 内交互创建 OpenDRIVE/OpenSCENARIO 场景，内置车辆/行人/半挂车模型目录，esmini 实时预览（转向/滚轮），三回旋线布点采样 | **离线生产（重点街区手工路段）+ 资产来源**：其内置 OpenMATERIAL 3D 车辆/行人模型许可需单独核实再引用 | V1 |
| 4 | **Lanelet2** | https://github.com/fzi-forschungszentrum-informatik/Lanelet2 | **BSD**（ROS index 列 License: BSD，V1） | 自动驾驶 HD 地图库：lanelet 语义（车道/右行/人行道/自行车道分离路由）、通行规则、Python 绑定（`pip install lanelet2`） | **算法参考**：WorldSandbox 的"人行道图/自行车道图分离路由"数据模型可直接对标 lanelet2 的 area/lanlet 划分，**格式本身不必采用**（重） | V1 |
| 5 | RoadForge（UE5） | 见四.5 | 待核实 | OSM 中心线→完整道路网格特征 | **映射表参考** | V0 |
| 6 | batFINGER RoadNetwork gist | https://gist.github.com/batFINGER/4c267146a5b7996e46e47985d77b546d | 公共代码 gist | Blender 中 OSM 路网生成道路的 bmesh 代码片段 | 局部移植（几十行核心） | V0 |

**复杂路口/人行道/斑马线/车道线的结论**：开源端没有"OSM→游戏级路口网格"的完整成熟方案；OSM2World/3dfier（上轮）给出基线，Roadscape（付费 GN）证明自动交叉口可行，RoadForge 给出特征清单。**这条必须自写**（估 2-4 周），核心难点是：①交叉口多边形布尔与斑马线摆放；②OSM `sidewalk=both/left/right` 拉出的沿路人行道带；③路面标线从 `lanes/lane:forward` 标签推导。

### 5.2 服务端交通模拟（SUMO 之外）
- **CityFlow**（https://github.com/cityflow-project/CityFlow ；官网 https://cityflow-project.github.io/ ，V1）
  - 微观交通模拟器（逐车模拟），**比 SUMO 快 20 倍以上**（官方性能对比图），C++ 多线程，Python/RL 接口，支持自定义路网+车流定义，可模拟全市规模。
  - 许可：**Apache-2.0**（官网明示；LibSignal 论文附录亦证）。
  - 接入方式：**服务端交通模拟（首选）**。WorldSandbox 的玩法：用 OSM 导出路网（含信号灯相位近似）→CityFlow 离线/服务端跑→把车辆状态广播给客户端渲染，比在浏览器里模拟 50 人×几千车便宜得多。
  - 局限：输出偏"信号控制/RL"场景，渲染需自己做；对中国路况语义（机非混行）建模一般。
  - 接入难度：中。节省工作量：替代自写微观模拟约 4-8 人周。
- **LibSignal**（GPL-3，含 CityFlow/SUMO 环境与基线，V0）：信号控制研究框架，仅作参考。
- **esmini**：轻量场景级（非城市级），用于剧本化交通片段调试。

### 5.3 浏览器实时运行模块

#### 5.3.1 Valdrada（mkturkcan）★★本轮最重要发现：整条"公共数据→数字孪生→浏览器交通"管线，MIT
- **链接**：https://github.com/mkturkcan/valdrada ；文档 https://mkturkcan.github.io/valdrada/ ；在线 demo（HuggingFace Space）
- **解决的问题**：纽约五区 108.6 万栋楼的实时数字孪生：Node.js 编译器把 NYC Open Data（建筑 footprint+PLUTO 用途/层数+立面巡检材质）+OSM 兜底 编成 512m 二进制瓦片；街道中心线 CSCL→**车行道/路缘/人行道/标线+可路由车道图与人行道图**；街道设施从市政记录逐件摆放（树/消防栓/候车亭/单车架/地铁口），信号灯由路网推导；客户端 three.js WebGL2 流式渲染+**IDM 跟车+相位/转向规划**、**人行道图上信号感知的行人过街**、完整 NYC 车辆构成（出租车/公交/校车/邮车等）；立面按 typology 加程序化细节；perception 管线（语义/实例分割+深度）可选；**CARLA 式 TCP API + Python client**；可导 OpenUSD 给 Blender/UE 离线渲染。
- **技术栈**：three.js（client）+ Node.js 编译器 + Electron 模拟服务器 + UE5 客户端（可选）。
- **成熟度**：v0.7.1（2026），有预编译 Windows 服务器发布、教程、BUILDING.md；单人维护但工程化程度极高。
- **许可（README Licensing 节，V1）**：
  - 代码：**MIT**；文档/图：CC BY 4.0；**编译城市数据：ODbL 1.0**（含 OSM 衍生，渲染图可任意用但需 OSM 署名）；车辆/道具/行人模型：CC BY 4.0（源自 CARLA；Rocketbox 行人 MIT）；纹理天空 CC0；UE5 客户端源码 MIT 但打包物受 UE EULA；MetaHuman 行人有"禁止用于训练 AI 数据库"条款，数据集用途需 `--pedestrians procedural`。
- **商用/修改/再分发**：MIT 代码随便改；注意**模型资产 CC BY 需署名、编译数据 ODbL 传染、MetaHuman 禁条款**——抄管线代码没问题，直接搬纽约城市数据则受 ODbL。
- **成本**：0。
- **接入方式**：**架构级参考 + 局部移植**。优先抄：①街道中心线→车道图/人行道图的编译逻辑（Node.js）；②IDM+信号相位+转向规划的 traffic 代码（client/src/traffic）；③行人 sidewalk graph 过街逻辑；④立面 typology→程序化细节的分发器。WorldSandbox 与其差异只在数据源（OSM vs CSCL）与城市（中国 vs 纽约）。
- **接入难度**：中-高（代码量大，需精读 client/src 与 tools/pipeline）。**节省工作量**：车道图编译+车辆行为+行人过街合计 **8-15 人周**。
- **局限**：纽约专用编译器；资源占用高；perception/UE 部分对 WorldSandbox 无用。

#### 5.3.2 barcelona-drive（anmolbhardwaj17）★★"OSM PBF→二进制瓦片→浏览器 AI 车流+人群"完整开源样板
- **链接**：https://github.com/anmolbhardwaj17/barcelona-drive ；在线体验需自跑（frontend :4040 / backend :4041）
- **解决的问题**：巴塞罗那全城（Eixample 切角街区等）离线烘焙：`buildRegion.js` 读 **OSM PBF + Copernicus GLO-30 DEM**→紧凑二进制 v7 瓦片（道路折线、footprint+高度、降采样高程网格、分类要素表）；前端瓦片环形流式（500m×500m，分阶段构建+每帧预算）+Web Worker 几何卸载；**AI 车流跟车道、串行过路口、夜灯**；**实例化人群走上人行道、避让对向车、被撞倒**；遮阳伞咖啡座/店招牌/停车车辆/街具/巴士站按商铺类型沿街生成；树 3D→billboard LOD；cannon-es RaycastVehicle 车辆物理+手刹漂移；自绘矢量 minimap（0.5MB 单文件）。
- **技术栈**：原生 JS+three.js（无框架）+cannon-es+Vite+Express 静态瓦片服务；可纯 CDN 部署。
- **成熟度**：活跃（由 Delhi 版迁移，docs/context/ 有完整架构文档，CLAUDE.md 索引），但个人项目、结构随 AI 协作快速变动。
- **许可**：**README 未声明 LICENSE 文件 → 待核实（截至本笔记未能确认）**。Credits 明示 OSM ODbL、Copernicus DEM、Kenney/Poly Pizza 模型需逐个核查。**在作者补充许可前，只能当架构与算法参考，不能合码**。
- **接入方式**：**算法参考/管线蓝本**。其 v7 瓦片格式设计、分阶段瓦片构建帧预算、车流过路口逻辑、行人实例化渲染都值得逐文件读。
- **接入难度**：低（读懂即可）。**节省工作量**：流式加载+背景交通+人群约 **4-8 人周**。
- **局限**：物理 X 轴镜像的坐标约定是历史包袱；无多人；许可悬置。

#### 5.3.3 recast-navigation-js（isaac-mason）★ NavMesh/寻路/人群直接采用
- **链接**：https://github.com/isaac-mason/recast-navigation-js ；npm `recast-navigation`（v0.44.0，2 个月前发布）；示例站 https://recast-navigation-js.isaacmason.com/ ；navmesh 网页版生成器 https://navmesh.isaacmason.com/
- **解决的问题**：Recast/Detour 的 WebAssembly 移植：运行时或离线生成 NavMesh、Detour 寻路/空间查询、**内置 crowd 模拟**、临时障碍（TileCache）、GLTF 导出 NavMesh、@recast-navigation/three 桥接包；另推荐新项目 **navcat**（纯 JS 同算法，可减小包体）。
- **技术栈**：TS+WASM（也支持 Node）；与 three-pathfinding 组合可省 WASM 体积。
- **成熟度**：86 个版本、20 个依赖方、文档与示例齐全、持续维护。
- **许可**：**MIT**（npm 页 License 字段 + README 链 LICENSE，V1）。
- **接入方式**：**直接采用**。WorldSandbox 客户端行人寻路首选：服务端只需广播"行人意图+关键状态"，本地用 Detour crowd 走人行道 NavMesh；离线管线可用网页生成器/glTF-Transform Recast 命令预烘 NavMesh。
- **接入难度**：低。**节省工作量**：行人 NavMesh+寻路约 **2-4 人周**。
- **局限**：WASM 包体（可用 navcat 替代）；crowd 质量是"游戏级"非"社会力学术级"。

#### 5.3.4 轻量人群模拟（社会力模型等）
- **~100 行 JS 社会力（Helbing DFM）教程**（https://www.mysimulator.uk/content/tutorials/abm-crowd-evacuation-tutorial.html ，V1）：desired force + 排斥力 + 摩擦的极简实现，含完整 JS 代码——**自写社会力 0.5-1 人日**。
- **Pulindu1/procedural-graphics-engine**（V0）：纯 three.js instancing+quadtree/空间哈希+自适应 LOD，3400 agents@60fps——性能结构参考。
- **@adatechnology/game-crowd**（npm，V0）：行人过街（沿边/横穿/对角）、前瞻避让（视线+最近接近时间）、分心概率、碰撞踉跄——**"行人过马路"行为树细节参考**。
- 结论：街道人群 = recast crowd（移动）+ 轻量社会力/避让规则（行为），不必上重型人群库。

#### 5.3.5 背景交通的低成本方案对比（结论）
| 方案 | 来源 | 适用 | 工作量 |
|---|---|---|---|
| **IDM 跟车 on 车道图**（信号相位+转向规划） | Valdrada（MIT）/ markleary/highway-traffic-simulator（IDM 实现，three.js 无构建，V0） | 主推：物理不精确但"看起来合理" | 移植 1-2 周 |
| 预排轨迹循环车流 | barcelona-drive 式 | 背景区块，最便宜 | 2-3 天 |
| esmini 随机交通 | odrviewer `--density` | 路网连通性调试 | — |
| CityFlow 服务端模拟→回放 | 见 5.2 | 主干道高保真车流 | 1-2 周 |
首版建议：**近景 IDM+远景循环车流**混合，50 人在线下行成本最低。

#### 5.3.6 车辆/自行车控制现成实现
- **barcelona-drive**：CANNON.RaycastVehicle（变速箱/重量转移/下压力/防侧翻辅助/手刹漂移）——玩家驾驶首选参考（许可待核实，先抄参数与结构）。
- **san_verde**（https://github.com/ryanfitzpatrickio/san_verde ，V0）：WebGPU three.js 开放世界驾驶（程序化城市+OSM 环境+无限高速），许可待核实。
- **jaywalk**（https://github.com/nuwandavek/jaywalk ，V0）：真实纽约/旧金山街道驾驶 sim，带 Python API 供程序接管——"agent 可驾驶城市"的同类物，许可待核实。
- 结论：three.js 生态无官方车辆控制器；**玩家车=cannon-es RaycastVehicle（成熟做法），NPC 车=车道图运动学（无需物理）**。自行车可复用车辆控制+行人寻路混合。

---

## 六、最终结论：自动化生产线逐环节首选工具与必写清单

| 环节 | 首选工具/路线 | 直接采用? | 说明 |
|---|---|---|---|
| ① 数据获取（OSM） | Geofabrik PBF + `osmium` 命令行裁剪（barcelona-drive/openstreetmap-racer 模式）；验证用 osm2threejs 一键出 GLB | 部分 | osmium 是现成二进制；验证工具直接用 |
| ② 道路（网格化） | **自写 OSM 中心线→道路网格脚本**；架构参考 barcelona-drive v7 bake + RoadForge 特征表；若引入 OpenDRIVE 数据用 libOpenDrive | ❌ 必写 | 路口/斑马线/人行道带/车道线无完整开源物，估 2-4 周 |
| ③ 街区地块+建筑体块 | **threejs-city 管线**（extractBlocks/subdivideBlock/planBuilding，Apache-2.0 直接采用）；真实 OSM 高度用 building:levels+height 拉伸（osm2threejs/Blosm 同款规则可抄） | ✅ 主体直接采用 | 喂 OSM 路网需适配 RoadGraph 输入（约 1 周） |
| ④ 立面/窗/门/楼层 | **threejs-city TSL 立面着色器**直接采用；风格扩展（东亚商铺/骑楼/中国校园）自加模板；OSM Buildings/Valdrada typology 作分发参考 | ✅ + 自扩风格 | 照片恢复立面（SELFPro/Precise）首版不做 |
| ⑤ 屋顶 | threejs-city roofs（gable/hip/skillion/flat + 材质）+ Blosm Pro 手工精修重点街区 | ✅ + 少量手修 | 中国城市平改坡混合规则需调参 |
| ⑥ 植被 | 树点位 OSM `natural=tree`/forest 自解析（简单）；资产 Kenney(CC0)/Poly Pizza；LOD 做 3D→billboard（barcelona-drive 做法）；Blosm Pro 可给 Blender 侧批量 3D 树 | ❌ 半自写 | 无现成"OSM 树→实例化 LOD"完整件，估 3-5 天 |
| ⑦ 街道设施 | **Valdrada 的"记录驱动摆放"思路** + barcelona-drive 沿街生成清单（遮阳篷/招牌/停车/巴士站）；资产 Kenney(CC0) | ❌ 必写 | placement 脚本 ~1 周；素材整理另计 |
| ⑧ 变化/去重 | 自写 seed→（模板×材质×窗型×附加物）分发器；参考 threejs-city variation+逐窗哈希 | ❌ 自写（轻） | ~200 行，无现成工具 |
| ⑨ 服务端交通 | **CityFlow（Apache-2.0）**跑主干道；或首版直接客户端 IDM 车道图 | ✅/❌ 二选一 | 首版推荐客户端 IDM（近景）+循环车流（远景） |
| ⑩ 浏览器行人/寻路 | **recast-navigation-js（MIT）直接采用** + 轻量社会力（~100 行教程）+ 行人过街规则（game-crowd 细节参考） | ✅ | |
| ⑪ 玩家车辆/自行车 | cannon-es RaycastVehicle（barcelona-drive 结构参考） | ❌ 自写（成熟套路） | |
| ⑫ 多人同步 | Colyseus 广播车辆/行人意图+客户端 Detour crowd 推演（本调研外） | — | |
| 精修重点街区 | Blender + Blosm（免费版灰盒/Pro 纹理树）+ blender-driving-scenario-creator 做手工路段 | ✅ 离线人工流 | Google 3D Tiles 禁再分发 |

**必须自写的四个硬骨头**（无开源对等物）：真实 OSM→道路网格（含路口/斑马线/人行道）、街道设施摆放脚本、地域风格立面模板（东亚/骑楼/中国校园）、去重分发器。其余环节均有可复用开源件，合计可省约 12-25 人周。

**许可红线**：Vitruvio/PyPRT（CityEngine 商业许可）、Google 3D Tiles 再分发、MetaHuman 禁 AI 训练、Gorani/blender-driving-scenario-creator 的 GPL（注意输出物例外）、barcelona-drive/san_verde/jaywalk/RoadForge/Procgen Maps/Villevite/glosm/gylleus-citygen/iso-building-generator 许可待核实。

**License 待核实清单（merge 决策前逐个补 V2）**：barcelona-drive、jaywalk、san_verde、RoadForge、Procgen Maps、Villevite、gylleus/citygen、glosm、citygen-godot、CityCrafter3D、Blosm 免费版 EULA、glb-buildings-skill、@adatechnology/game-crowd、Precise、symbios-shape、ShapeML、edifice、SELFPro 是否开源。
