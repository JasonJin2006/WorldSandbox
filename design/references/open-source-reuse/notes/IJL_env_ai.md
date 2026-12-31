# IJL：环境氛围（方向 I）× 玩家共建（方向 J）× AI 辅助内容生产（方向 L）调研笔记

> 调研日期：2026-12-31。主题：WorldSandbox（浏览器优先、真实地理、风格化低多边形、多人共建沙盘）在【地形/植被/水体/天空/音效】【三维编辑/上传检查/版本回滚/审核署名】【AI 图生 3D/立面解析/点云转建筑/Blender 自动化/文本生场景】三个方向上的开源技术复用调研。
> 证据等级：**V0** = 线索未核实；**V1** = 已读官方页面/许可文档/可信第三方核验；**V2** = 已检查源码或实测。
> 本笔记许可核对方式：GitHub 仓库页 / npm 页 / 官方许可页直接抓取者为 V1；仅搜索摘要提及许可者标注为 V0~V1。未逐项下载实测。
> 关联笔记：资产库与美术管线见 `DG_assets_pipeline.md`；阿姆斯特丹/东京与香港/清华地理数据见 `A1_amsterdam_tokyo.md`、`A2_hk_tsinghua.md`；交通生成见 `BC_generation_traffic.md`；角色玩法见 `EK_characters_gameplay.md`。

---

# 第一部分（方向 I）：地形、植被、水体与环境氛围

## 0. 一张总表：低多边形沙盘里"投入很小、提升很大"的选项排序

| # | 技术 | 成本 | 视觉提升 | 许可 | 判断 |
|---|---|---|---|---|---|
| 1 | three.js Sky 插件 + 太阳方位 + 雾色/光色随昼夜插值 | 极低（ addons 自带） | 极大（昼夜循环氛围） | MIT | **首选** |
| 2 | FogExp2 / Fog 空气透视 | 极低 | 大 | MIT | **首选** |
| 3 | 运河/水面：Water2（含 flow map）或自写低模渐变面片 | 低 | 大 | MIT（Water2） | **首选** |
| 4 | 地形：AWS Terrain Tiles / Mapterhorn 高程瓦片 + three-map-terrain 或自解码 | 低-中 | 大（真实起伏） | MIT | **首选** |
| 5 | 真实树木点位（OSM/市政开放数据）+ 低模树资产实例化 | 低-中 | 大（城市辨识度） | 数据许可逐项核 | **推荐** |
| 6 | 实例化草（InstancedMesh + 风摆 shader） | 中 | 中大（校园/公园） | 各库多为 MIT/未声明 | 推荐（清华场景优先） |
| 7 | 云：2D billboard / 层云面片 | 低 | 中 | 自制 | 推荐；体积云仅研究 |
| 8 | 环境音：Freesound CC0 城市氛围 + GDC 音效包 | 低 | 中（沉浸感） | CC0 / GDC EULA | 推荐，注意 GDC 限制 |

## 1. 地形与 DEM 管线

### 1.1 three-geo —— 指定坐标即时生成贴图地形（小区域烘焙）
- 官方：https://github.com/w3reality/three-geo ；npm 标注 **MIT**（V1，仓库页明示 "NPM MIT licensed"）。
- 解决的问题：输入 GPS 坐标，用 Mapbox Maps API 的 RGB 编码 DEM + 卫星影像，近实时生成 `THREE.Mesh` 地形；几何与纹理数组可直接在 JS 中访问做 GIS 实验。
- 技术栈：three.js + Mapbox API。输入：经纬度+zoom；输出：标准 three.js Mesh（含高程/纹理）。
- 商用/修改/再分发：MIT 全允许。
- 成本：免费；需 Mapbox token（瓦片用量计费）。接入方式：npm 引入；难度低。
- 节省工作量：中（单地块烘焙场景）。局限：**项目久未更新**、依赖 Mapbox、适合小范围离线烘焙而非运行时流式加载；影像风格写实，与低模风格需自处理。
- 证据等级：V1。

### 1.2 three-map-terrain —— 当前最契合的"真实地形+OSM 图层"运行时库（2025-2026 活跃）
- 官方：https://github.com/whidrubeld/three-map-terrain ；文档 https://whidrubeld.github.io/three-map-terrain/ ；仓库页明示 **MIT**（V1）。
- 解决的问题：任意地图瓦片源（AWS Terrain Tiles、Mapterhorn、Mapbox、MapTiler、自有 `{z}/{x}/{y}`）生成真实高程地形；**OSM 建筑立于其上、道路/桥贴合、水体与植被图层**；自带地理定位拾取、底座（diorama）、GLB/glTF/OBJ/STL/USDZ 导出（米制）、大区域流式加载与 LOD、WebGL+WebGPU（`WebGPURenderer`）。
- 技术栈：TypeScript，**零运行时依赖**，three 为 peer dependency；文档自带 llms.txt 与 agent skill。
- 输入输出：瓦片源 URL 模板/TileJSON/自定义 load → 分层 Mesh（terrain/buildings/roads/water/vegetation），`FeatureLayer` 支持自有图层与地形保持贴合。
- 商用/修改/再分发：MIT 全允许；数据侧须展示 `map.attributions` 并遵守各瓦片源条款（文档有 attribution 页）。
- 成本：免费；高程/影像源自选（AWS Terrain Tiles 免费公开）。
- 接入方式：`npm i three three-map-terrain`，十余行起步；难度低-中。
- 节省工作量：**大**——"地形+贴地建筑+贴地道路+水面+植被层"这一整层框架几乎不用自研，且输出可直接导 GLB 给 Blender 离线加工。
- 局限：样式默认写实卫星影像，低模化需用自己的材质/`process`（库明确支持每层替换材质）；建筑仍来自 OSM 简模（与低模风格反而契合）；需实测中国区瓦片源可用性。
- 证据等级：V1（README+文档结构已读；源码未逐行检查）。

### 1.3 geo-three —— 多服务商瓦片地球/地形可视化
- 官方：https://github.com/tentone/geo-three/ ；仓库页明示 **MIT 允许商用**（V1）。
- 解决的问题：基于瓦片分块的全尺度地理可视化，支持 Bing/Google/Here/MapBox/MapTiler/OpenMapTiles/OSM 等多服务商，可由高度数据生成地形几何（CPU 生成瓦片或 GPU 位移贴图）。
- 成本：免费，各服务商需各自账号。接入难度：低-中。
- 节省工作量：中；与 three-map-terrain 二选一即可，geo-three 更偏"地球级预览"，three-map-terrain 更偏"街区级精修+图层"。
- 局限：需服务商 API key；写实施政影像源在国内可达性待测。
- 证据等级：V1。

### 1.4 takram three-geospatial —— 大气散射与体积云（氛围上限）
- 官方：https://github.com/takram-design-engineering/three-geospatial ；仓库页明示 **MIT**（V1）。
- 组成：`@takram/three-atmosphere`（Precomputed Atmospheric Scattering 实现，Beta）、`@takram/three-clouds`（地理空间体积云，Beer shadow map、投射阴影、 temporal upscaling、体积光/曙暮光，Beta）、core/effects（Alpha）。正在做 WebGPU 版重写（atmosphere/core 已完成，clouds 进行中），当前 shader-chunk 架构未来会被节点式 API 取代（不兼容）。
- 输入输出：经纬度+时间 → 物理大气/云；与 astronomy-engine、3d-tiles-renderer、R3F 配合。
- 成本：免费；性能开销大（体积云 + 多通道后处理），对浏览器低模沙盘偏重。
- 接入难度：中-高；偏 R3F 生态。
- 判断：**研究/演示价值为主**。低模风格化场景用 Sky 插件+雾+光照插值即可达到 80% 效果；体积云在手机/低端浏览器是性能风险。等待其 WebGPU 版稳定后可再评估。
- 证据等级：V1。

### 1.5 DEM 解码/切片工具（GDAL/rasterio 之外的现成件）
- **dem-tiles**（npm）：解码 Mapbox TerrainRGB 与 Terrarium 高程瓦片，按经纬度或瓦片取高程，带 LRU 缓存与中值滤波采样；@watergis/terrain-rgb 的性能改进 fork。许可未在摘要中确认（V0）。用途：浏览器端把高程瓦片喂给自研地形网格（若不想引入整库）。
- **massif**（https://github.com/mapriot/massif/ ）：Rust 编写的快速 terrain-RGB 切片生成器，GeoTIFF/VRT/任意 GDAL 可读高程栅格 → Mapbox/Terrarium 瓦片 → PMTiles/MBTiles，rio-rgbify 的替代品，可直接供 MapLibre/自研地形使用。许可未确认（V0）。用途：离线把官方 AHN/LiDAR DEM 切成瓦片，一次生产、永久自托管。
- **dem2terrain**（https://github.com/FastGIS/dem2terrain ）：NodeJS+GDAL(NodeBinding) 的 DEM→地形切片工具，支持局域网离线自产高程瓦片。许可未确认（V0）。
- **terrain-viewer**（https://github.com/jo-chemla/terrain-viewer ）：MapLibre 上渲染对比 TerrainRGB/Terrarium/COG 全球地形源（hillshade、等高线、坡向等），可直接在浏览器读自家 COG/VRT/WMS。许可未确认（V0）。
- 判断：WorldSandbox 的地形不需要 GDAL 全家桶——**离线用 massif（或 dem2terrain）把 DEM 切成 TerrainRGB/Terrarium PMTiles 自托管，运行时用 dem-tiles/three-map-terrain 解码建网格** 即是完整管线，全部浏览器友好。
- 证据等级：V0~V1（均为搜索摘要级，采用前需核 LICENSE 文件）。

## 2. 真实树木点位 → 低模树

### 2.1 数据源结论（分地区）
- **阿姆斯特丹：数据极好，可直接用。**
  - "Groen in Amsterdam" 数据集（https://onderzoek.amsterdam.nl/dataset/groen-in-amsterdam ）：基于 **AHN5 高程模型+影像** 绘制了全城**每一棵树冠**，并给出每栋建筑可见树木数等派生指标（V1，官方页面已读）。
  - Amsterdam Datapunt API（https://api.data.amsterdam.nl/v1/docs/index.html ）提供"树木"数据集与 BGT 大比例地形（绿地面）数据（V1）。
  - 先例：asrr.nl 的 Alpha 项目演示"**树种+位置来自 Bomenregister，高度来自 AHN 激光数据**，树种决定树冠形状与颜色"，在 Amstelpark 半径 400m 内渲染了 600+ 棵登记在册的真树（https://asrr.nl/nl/news/alpha-bomenregister-ahn-vegetatie ，V1）——**这就是 WorldSandbox 想做的完整方案，且有公开报道佐证可行**。
- **香港：可用的点位数据有，但分散在多个部门。**
  - data.gov.hk "树木"数据集（路政署）：提供路政署管理范围内树木位置与属性，API 格式，每季度更新（https://data.gov.hk/sc-data/dataset/hk-hyd-csdi-tree-hyd ，V1）。
  - 建筑署"人造斜坡树木"数据集：FGDB 格式，走空间数据共享平台 CSDI（https://data.gov.hk/sc-data/dataset/hk-archsd-archsddata-treess ，V1；使用须遵守 CSDI 条款）。
  - 渔护署 2025-2027 开放数据计划含郊野公园场地树木资料（https://www.afcd.gov.hk/tc_chi/publications/caodp/files/Annual_Open_Data_Plan_AFCD_2025-2027_tc.pdf ，V1）。
  - 结论：旺角街道树可由路政署数据覆盖主干道，另用 **OSM `natural=tree`（Overpass API）兜底**；密度感主要靠行道树+盆栽阵列程序化补齐。
- **清华校园：无公开树木点位数据**（线索级结论）。方案：OSM 校园树点（覆盖度未知）+ 按校园照片人工摆放关键树（银杏大道等），再用绿化面（leisure=park/grass）+ 程序化撒点补密度。
- 通用兜底：OSM `natural=tree` / `natural=tree_row` 节点；多款工具已证明此路径（如 witwin-ai/wt_streetmap 的 Trees 层直接取 Overpass 树节点；NVIDIA AODT 亦按 OSM 树点位放置，均为 V1 线索佐证）。

### 2.2 放置管线（复用判断）
- **Blosm（Blender-OSM）**：https://github.com/vvoovv/blosm 。基础版**免费且源码 GPL**（官方 README 明示，V1）：导入 OSM 建筑、30m 级真实地形、GPX、河湖森林植被多边形并投影到地形；**Pro 版**（付费 Gumroad，买断后源码同样 GPL）才支持"森林与单棵树导入为 3D 物体"。判断：免费版足以拿 OSM 树点+地形做 Blender 离线撒树；买 Pro（一次性小几十美元）可省"树点→树实例"的自研脚本。注意 GPL：Blender 插件形态不传染游戏客户端代码，仅用于离线加工完全安全。
- 运行时放置无需专门库：树点 GeoJSON → 世界坐标 → `InstancedMesh` 按树种分桶 + 尺寸/旋转扰动，几十行即可（结合 DG 笔记中的 Kenney Nature Kit 330 件 / Quaternius Stylized Nature 116 件 CC0 低模树资产）。
- 证据等级：V1。

## 3. 程序化低模树生成（Space Colonization 等）

- **tree-gen（罗马 Sapienza）**：https://github.com/dsforza96/tree-gen 。并行 C++ 空间殖民算法工具，基于 Yocto/GL+Voro++，按 Runions 等的 "Modeling Trees with a Space Colonization Algorithm" 论文实现；输入树冠形状（CONE/DOME/CYLINDER/BEZIER）+ 吸引点数等参数，输出模型。**注意：README 未声明许可（V0，需查 LICENSE）；且其示例贴图来自 textures.com（非 CC0，不可随游戏分发）**——若采用须替换纹理并确认代码许可。证据：V1（README 已读）。
- **procedural_tree_generator（bebbo203）**：tree-gen 同路线的 Yocto/GL 实现。V0~V1。
- **spacetree（varkenvarken）**：https://github.com/varkenvarken/spacetree/ 。Blender 空间殖民树插件，曾入 Blender contrib（随 Blender 分发，Blender 插件 ⇒ **GPL**），另有商业版在 Blender Market。适合在 Blender 里手工生成少数"地标树"。证据：V1。
- **Sapling Tree Gen**：Blender 自带插件（GPL），参数化树，低模化需手动减面。
- **awesome-trees-generation**：https://github.com/tommaso-r/awesome-trees-generation ——数字树木开源项目精选列表（含上面几项），作为后续挖掘入口。V1。
- **判断（重要）**：空间殖民算法产出的是"真实感枝干树"，离风格化低模很远（枝干圆柱+减面+叶片卡通常更贵）；WorldSandbox 的树 95% 应来自 **CC0 低模资产包 + 实例化**（见 DG 笔记），空间殖民只用于少量"标志性巨树"。**不要为低模树自研生成器**——投入产出比低。
- 证据等级：V1。

## 4. 草地/公园/行道树的低成本方案

- **three-stylized**（https://github.com/Steve245270533/three-stylized ）：风格化 three.js 草地：实例化草+风；覆盖度可用 UV 贴图 / 几何属性 / 回调三种来源（0~1），有明确 GPU 资源所有权管理与幂等清理（中文 README）。许可未确认（V0）。**覆盖率贴图驱动**与我们"绿化面决定草地范围"的需求完全吻合，值得作为首选参考实现。证据：V1（README）。
- **threejs-grass**（npm）：带 R3F 集成、玩家交互（踩踏扰动 interactors）的草渲染器；许可未确认（V0）。
- **threejs-field-grass**（https://github.com/matthew-kissinger/threejs-field-grass/ ）：TSL 草，确定性散布+身体扰动尾迹，单材质路径覆盖 WebGPU/WebGL2。许可未确认（V0）。
- **grafs / threejs-grass-water-shaders**（https://github.com/boona13/threejs-grass-water-shaders/ ）：风格化草+水面 GLSL，可拆 raw GLSL 字符串。许可未确认（V0）。
- 通用做法（无需引库）：`InstancedMesh` + 每实例风摆（顶点着色器相位偏移）+ 玩家附近衰减；草叶用 2-3 顶点交叉面片。参考上述任一 MIT/GLSL 实现即可。
- 判断：清华场景草坪与公园是"草地"主要受益者；旺角可用**盆栽/花坛实例阵列**代替草地；阿姆斯特丹运河边行道树+稀疏草带即可。草的密度控制在"覆盖贴图"层，避免全城撒草。
- 证据等级：V1（功能）/V0（许可）。

## 5. 低成本水面（含运河特殊需求）

- **three.js Water（Water.js，官方 addons）**：大平面+法线贴图+太阳方向+time uniform 推进；配 Sky 插件与 PMREM 环境反射。MIT（three.js 仓库许可；`waternormals.jpg` 属仓库内资产，同许可）。偏"海面"，用于阿姆斯特丹外海/艾湾可用。证据：V1（官方教程页 shanebrumback.com 与官方示例佐证）。
- **three.js Water2（Water2.js，官方 addons）**：支持**flow map（流向图）** 的水面，官方示例即含"河流"用法；法线动画+反射。MIT。**运河首选**：静态运河做一张流向贴图（顺河道方向）即可获得顺流水感；旺角无大水面、清华荷花池小面片直接用。证据：V1。
- **运河更省的方案**：低模风格下运河水面本质是"半透明深色面片+沿岸泡沫线+微弱法线扰动"，完全可自写 20 行 shader；配合桥洞倒影用 SSR/屏幕空间反射或不做（低模容忍）。**建议先自写，效果不够再上 Water2**。
- **threejs-water（npm）**：WebGPU/TSL 的海湖河实现，与 threejs-biomes 配合，可挂 R3F；许可未确认（V0）。
- **Tidewater**（gettidewater.com）：功能全（多水体、海底、湖泊独立高度/波浪/水底）但**为商业授权产品，非开源**，仅作效果对标。V1。
- **stylized-water（9 种风格化水面，日文报道）**：单 shader 覆盖卡通/浮世绘/熔岩/冰等 9 种，源码 **MIT 公开**（3dnchu 报道确认，https://3dnchu.com/archives/stylized-water/ ，V1；需找到仓库链接并核对"使用素材各自许可"）。适合直接抄成运河/池塘风格化 shader。
- 运河特别需求小结：①水面高程固定（阿姆斯特丹约海平面，无需 DEM 投影）；②需"河岸线"几何（BGT/OSM waterway 面即可）；③桥下遮挡与倒影取舍；④船只尾迹可省。
- 证据等级：V1（官方 addons）/V0（npm 新库许可）。

## 6. 天空、云、太阳、昼夜循环、雾、天气

- **three.js Sky（官方 addons，MIT）**：单 mesh 大气散射近似天空球，配合太阳方位随时间旋转 + 平行光色/强度、环境光、雾色做同调插值，即是完整昼夜循环。**成本极低、提升极大，首选**。太阳方位可配 astronomy-engine（MIT，精确到任意经纬度时刻——三个候选地区的"真实时刻天空"直接可得）。证据：V1。
- **雾与空气透视**：`FogExp2` + 距离渐变天空色即可；远山/远城轮廓融入天色是低模场景氛围性价比最高的一笔。无需额外库。
- **云**：低模场景建议 2D 层云 billboard / 大面片+噪声 shader（自写或取自 PCG World https://github.com/new-tonAA/PCG ——实时程序化城市+天气+昼夜 demo，许可未确认 V0）。体积云（takram three-clouds，MIT，Beta）效果顶级但性能重，仅研究。
- **一体式方案**：**metaverse-sky**（https://github.com/richardanaya/metaverse-sky/ ）：WebGPU/TSL 天空+大气穹顶+太阳 helpers+IBL 强度同步+2.5D 天空体积云+**降水（雨/雪/雹）**+可选天空编辑面板，一个 facade 类（MetaverseSky）接管全部状态。许可未确认（V0）。若走 WebGPU 管线，这是"天空+天气"一站式候选；但依赖 TSL/WebGPU，与现有 WebGL 客户端需评估。
- **轻量天气效果（雨/雪）**：GPU 粒子（几千个 instanced 点精灵+下落+风）即可，无需库；上述库均可参考。雪建议只在"未来北京/北方城市"扩展时考虑。
- 昼夜循环的推荐实现栈（零新依赖）：Sky + 太阳方位插值 + 光色/雾色/天空环境贴图（PMREM 每 N 帧更新）+ 夜间窗光（自发光贴图开关）+ 路灯点光预算。证据等级：V1（均为官方 addons）。

## 7. 环境音与空间音效资源

- **Freesound**（https://freesound.org ）：逐音轨许可分 CC0 / CC-BY / CC-BY-NC。**策略：仅取 CC0 过滤结果**（CC-BY 需逐条署名，CC-BY-NC 不能进商业游戏）；CC0 城市氛围（运河水声、市集人声、电车、蝉鸣、校园钟声）库存充足。许可页：freesound.org/help/licenses（V1）。
- **Sonniss GDC Game Audio Bundle**（https://sonniss.com/gameaudiogdc ，许可全文 https://sonniss.com/gdc-bundle-license/ 已完整阅读，V1）：
  - 权利：无限项目、终身使用；**商用+可修改+无需署名**；仅限"同步进 Licensee 项目"（游戏/视频/播客/App/交互项目）。
  - **关键限制（v2.0，2026-08-27 生效）**：①不得将音效**作为音效文件本身再分发**（无论原样/修改/打包成 asset pack/SDK/模板——即使重组也算授权素材）；②**禁止用于任何 AI 训练**（含训练生成音效模型）；③不得宣称原始录音作者身份；④条款按"下载当日版本"锁定，各年版本可能不同。
  - **对 WorldSandbox 的直接影响**：音效打进游戏客户端正常；但**玩家"导出世界/素材包"功能不得携带 GDC 音效文件**（素材导出白名单须按许可过滤——与 DG 笔记 QAL 结论同一条原则）；也不可用这些音频做任何 AI 音频处理训练/微调。
  - 成本：免费（每年 GDC 期发放，7GB+ 级）。证据等级：V1（官方许可页全文）。
- **Pixabay / Mixkit 音效**：免费商用免署名（站点条款），适合补量；逐条条款以站点为准（V0~V1）。
- 空间音频实现：three.js `AudioListener`+`PositionalAudio`（官方，MIT），无需额外库；环境氛围层用 2D loop，兴趣点（运河边、市场、电车轨道）用 3D 定位源。
- 接入难度：低。节省工作量：中-大（氛围音频自录制不现实）。局限：GDC 再分发限制见上；Freesound CC-BY 条目署名清单需构建管线维护（建议资产清单里加 license 字段）。
- 证据等级：V1。

---

# 第二部分（方向 J）：玩家共建、地图编辑与内容管理

## 0. 总判断
WorldSandbox 的共建规则（审核、回滚、署名、预算）必须自研，但**周边工具几乎全部可复用**：上传检查（gltf-transform/judg3d）、diff 与合并（polymerge）、预览（model-viewer）、对比展示（自制 clip-plane + 网页对比组件）、协同（Yjs）、版本模型（借 OSM changeset 概念）。**唯一要小心的是许可传染**：AGPL/GPL 的编辑器代码不能进入专有客户端；GPL/AGPL 项目作为"独立部署的周边工具/模式参考"则安全。

## 1. 浏览器内三维编辑：现成开源编辑器的可拆用性

- **three.js 官方 editor**（mrdoob/three.js 的 editor/ 目录，MIT）：场景树、变换、材质、灯光、脚本、导入导出俱全。已被多次 fork 定制（如 dglogik/threejs-editor，MIT+Apache；kangdazhi/three-editor，**Apache-2.0**，中文汉化优化，V1）。
  - 判断：**不整体内嵌，按模块拆**——Viewport 渲染循环、Inspector 面板、History（undo/redo 命令栈）与 TransformControls 封装是可直接搬的部分，全是 MIT。
- **vis-three scene-editor**（https://github.com/Daudxu/scene-editor-threejs ，fork 自 vis-three/scene-editor，**AGPL-3.0**，V1）：全自定义 Web 3D 场景编辑器，功能较完整。
  - 判断：AGPL 传染——**不可把其代码并入 WorldSandbox 专有客户端**；若部署为"独立可访问的在线编辑器服务"（服务整体开源满足 AGPL）则可用，否则只作架构参考（它的 plugin 化引擎-编辑器分离设计值得学）。
- **TransformControls**（three.js addons，MIT）：玩家编辑 Gizmo 的基座，配合 snap/吸附逻辑自研。证据：V1。
- **model-viewer**（google/model-viewer，**Apache-2.0**，V1）：`<model-viewer>` web component，一行 HTML 渲染 GLB+AR+相机预设。**玩家上传后的"我的模型预览"直接用它**（勿重造查看器）；也可用于审核后台的快速预览页。难度极低。
- 推荐组合：自研薄编辑器（three.js + TransformControls + 自研 undo 栈 + Yjs 同步，见下）+ model-viewer 做上传预览 + 官方 editor 作参考实现。节省工作量：中-大。
- 证据等级：V1。

## 2. 模型上传预览、边界检查与性能预算

- **glTF-Transform**（donmccurdy/glTF-Transform，**MIT**，CLI 文档已读 V1）：`inspect`（几何/材质/纹理/扩展报告）、`validate`（Khronos glTF Validator 集成）、`optimize`（一键 draco/meshopt+webp/ktx2 压缩）。Node 库+CLI 双形态，**接入服务端上传管线零障碍**。第三方实测：TRELLIS 输出 11.8MB GLB 经 optimize 默认档→2.9MB、轻量档→836KB（starterloot.com，V1）——同时是 AI 生成物（见 L 部分）进入管线的标准后处理。
- **gltf-budget**（npm）：按预算（三角形/drawcall/材质/纹理内存/文件大小/骨骼/形变目标）检查 GLB/GLTF，内置 web/mobile/VR 预设，CI 友好（exit code+JSON），零运行时依赖。许可未确认（V0）。**WorldSandbox "上传通过/拒绝"的预算闸门可直接用**。
- **judg3d**（https://github.com/victorsodre/judg3d ）：确定性 GLB/GLTF 验收检查：资产+版本化预算 profile → 结论+可操作违规项+指标+哈希，官方 Khronos Validator 校验格式，CLI+本地 UI+**MCP**+GitHub Action。许可未确认（V0）。概念与 gltf-budget 重合，亮点是"版本化预算 profile"（随版本收紧）。
- **建筑边界检查**：无现成专库，组合现成件即可——玩家提交时把模型包围盒/占据体素与"地块多边形+限高"做相交测试；多边形运算用 turf.js（MIT）/ polygon-clipping（MIT），地块与限高来自自家地块数据+OSM building footprint。自研量约百行。证据：V1（组件许可）。
- 判断：上传管线 = gltf-transform（消毒/压缩）→ gltf-budget/judg3d（预算）→ 自研边界+预算策略。节省工作量：大。
- 证据等级：V1（许可已核）/V0（个别 npm 许可）。

## 3. 修改前后对比展示（透明叠加/滑动对比/版本切换）

- 网页图片对比组件（用于快照对比页）：
  - **img-comparison-slider**（npm，web component，滑动对比）；许可未确认（V0）。
  - **before-after**（ruthlessfish/before-after，**MIT**，V1）：wipe 对比 web component，支持键盘操作。
  - **markpbaggett/before-after**：滑动+透明度混合双组件（`<before-after>`/`<opacity-compare>`），零依赖；许可未确认（V0）。
  - **scaleflex/cloudimage-before-after**：缩放平移+无障碍，<12KB gzip，零依赖；许可未确认（V0）。
- **三维场景内对比（关键）**：无现成专库，但**用渲染层 clip 实现极简单**——两个版本作为两个 Group（或两个场景渲染两次），用裁剪平面（WebGL `clippingPlanes`）以一条可拖动屏幕线分割，即"滑动对比"的 3D 版；透明叠加=旧版本 `opacity 0.5` ghost 材质；版本切换=UI 直接换 Group。**推荐自研（半天级工作量）**，图片组件只用于宣传截图/审核后台。
- 判断：图片组件复用（选 MIT 的 ruthlessfish/before-after），3D 对比自研。证据等级：V1。

## 4. 版本管理与回滚：三维资产版本化的开源方案

- **polymerge**（@joshuahurley/polymerge，**MIT**，npm README 全文已读 V1；作者 repo Joshua080/polymerge）——**本次调研最有价值的发现之一**：
  - 能力：STL/OBJ/glTF/GLB 的**结构化 diff 与三方 merge**。三层顶点对应（ID→几何传播→ICP+最近面），能识别"重排序/单位换算/整体移动/局部移动"而非误报全量改动；diff 输出每个顶点/面的增删改；**glTF/GLB 还合并材质属性、面材质、UV 岛、纹理字节**；冲突按区域标出，浏览器里点选 ours/theirs/base 解决；带 **git diff/merge driver**（`.gitattributes` 配好即把 GLB 当文本 diff）、**GitHub Action 给 PR 自动贴前后渲染图**、`polymerge-core` 库可在 Node/浏览器用。
  - 规模：实测 10 万顶点 diff 0.3~2.5s、merge ~1.2s。
  - 局限（官方明示）：不支持 Draco/meshopt 压缩输入；不支持动画/蒙皮合并（按静态写回）；重网格化两侧无法逐顶点 merge（报 lineage 冲突）；viewer 仅显示几何不显示纹理。
  - **对 WorldSandbox 的用法**：①玩家上传模型审核流里，"同一模型的修订版"用 polymerge 生成可视 diff 给审核员；②git 仓库存 GLB 时配 driver，PR 评论自动出对比图；③不要指望它做多人实时合并——重网格化/压缩输入的局限决定了它只适合"有意准备的提交"。
- **@three-ws/glb-diff**（npm）：glTF/GLB 结构 diff（几何/材质/纹理/骨架/动画，git 式重命名移动检测）；定位"发货前知道什么会坏"。许可未确认（V0）。polymerge 的轻量替代（只 diff 不 merge）。
- **judg3d**（见上）：版本化预算+哈希，可作"版本快照指纹"。
- **ForgeHub**（ForgeHubProject）：面向"3D 模型等 git 视为二进制文件"的语义 diff/merge/review 版本控制产品；非传统开源，仅作方向参考（V0）。
- **判断（核心结论）**：**沙盘世界的版本化不要按 GLB 文件 diff，而要按"编辑操作/场景状态 JSON"做版本化**——WorldSandbox 的建筑修改、摆放、材质替换本质是参数化编辑，存 JSON delta（类似 OSM 的 changeset）天然支持回滚（逆 delta）、作者署名、部分采纳；**GLB 层面**只对"玩家上传的模型资产"用 polymerge/three-ws/glb-diff 做审核对比与 git 历史证据等级：V1。

## 5. 多人地图编辑、审核流、作者署名的开源参考

- **Yjs（MIT，官方仓库页 V1）**：CRDT 共享数据类型；生态含 y-websocket、y-webrtc、各类持久化 provider。三维协同编辑的现成拼图：
  - **VoxelParty**（Igor-Streiff/VoxelParty）：多人实时 3D 建模室（浏览器、无服务器），Yjs+y-webrtc 同步 `Y.Map` 对象+房间+awareness（V0 demo 级）。
  - **adicraft**（ddalcu/adicraft）：three.js 体素 Minecraft + Yjs CRDT 多人 + **世界分叉（git 式 fork 世界）**（V0 demo 级）——"世界可 fork"正是沙盘共建有价值的概念。
  - 判断：**编辑模式（自由建造/编辑器）用 Yjs 做场景状态同步**；运行时玩法状态继续走 Colyseus（权威服务端），两者分工明确。Yjs 文档快照可作为"编辑会话→审核提交"的载体。
- **审核流**：无直接对口的开源"3D 内容审核后台"，可借鉴：
  - **Discourse Reviewables 系统**：统一审核队列抽象（待审项、approve/reject、skip、打分、事后学习），社区插件实践丰富（zhaimingyou/discourse-ai-moderator 展示"本地 LLM 预审，拿不准留人工"的安全默认，V0）。借鉴其**队列+动作+安全默认**模型；Discourse 本体 GPL，不并代码。
  - **iD 编辑器校验模型**（openstreetmap/iD 的 ARCHITECTURE.md 已读，V1）：coreValidator 把问题分 **error（红，必须解决才能上传）/warning（黄，可忽略）** 两级，error 要求"几乎无假阳性"。**直接照搬为上传闸门 UX**：边界越界/预算超标=error；贴图过大/风格不符=warning。
  - **MapComplete**（source.mapcomplete.org 官方镜像，**GPL**，V1）：changeset 保持打开、变更随做随入 changeset、失败自动重开——"**批量提交而非碎片提交**"的实践；其主题化（thematic map）设计也适合"每个城市的编辑规则包"概念。借鉴模式，不并代码。
- **作者署名**：OSM 模式的启示——每个 changeset 带作者与时间戳，要素级历史可追溯（depth of history）。WorldSandbox：编辑 delta 记 author_id+时间+来源会话；场景内署名牌/作者墙由 delta 聚合生成。无需外部库，纯设计。
- 证据等级：V1（Yjs/iD/MapComplete/polymerge）/V0（demo 项目）。

## 6. GIS/地图编辑器（iD、MapComplete）可借鉴的"数据修订分离"模式

- **iD**（openstreetmap/iD，ISC 类宽松许可（仓库名义 V0，需最终核对其 LICENSE 文件））：核心模式可移植——**编辑在本地事务里进行，上传时打包成一个 changeset（含 created/modified/deleted 三类实体）**；校验错误阻断上传、警告放行；冲突（他人先改）进入"退回重排"流程。WorldSandbox 对应：编辑会话→changeset→服务端冲突检测→审核队列→apply/rollback。
- **MapComplete**（GPL，V1）：①主题化地图（每个主题=一套要素类型+标签+渲染），对应"每个城市的编辑规则/审核规则包"；②changeset 复用策略（见上）；③素材图标逐条 license_info.json 记录许可——**资产许可清单制度**值得全项目推广（与 DG 笔记、音效部分的结论一致）。
- **判断**：两者都**只借鉴模式，不移植代码**（GPL）。"changeset 三分类+两级校验+批量提交+许可清单"四件套直接进入自研共建系统设计。证据等级：V1。

## 7. Blender 与游戏引擎之间的资产交换现成方案

- **glTF 2.0 单一交换格式路线**（结论性）：Blender 内置 glTF 导出器（GPL，随 Blender 分发，离线加工无传染问题）→ GLB；服务端/客户端用 gltf-transform 做后处理（压缩/预算）；编辑器与客户端原生 three.js GLTFLoader。USD 仅在未来需要复杂场景组装时再评估。已有大量实证（polymerge、gltf-budget、three-map-terrain 导出均围绕 GLB 生态）。
- **Blosm**（见 I-2.2）：地理数据（OSM 建筑/地形/树）进 Blender 的现成通道，免费版 GPL——阿姆斯特丹/香港离线加工管线的入口件。
- **three-map-terrain 的 GLB 导出**（见 I-1.2）：反方向通道——把真实地形+图层导出成米制 GLB 给 Blender 做底座。
- **判断**：资产交换不需要新工具，缺的只是"GLB 规范约定"（单位米、Y-up 或统一约定、命名规则、纹理 KTX2），写进美术管线文档（与 DG 笔记 G 部分衔接）。证据等级：V1。

---

# 第三部分（方向 L）：AI 辅助与自动化内容生产

## 0. 判断框架（先说结论）
- **权重许可 ≠ 生成物许可**：MIT/Apache 权重 → 生成物无附加限制，可商用可再分发；社区许可（Hunyuan/Stability）→ 生成物归用户（Hunyuan 明文 "Tencent claims no rights in Outputs"），但**模型使用**受 MAU/地域/条款限制，且**权重本身不可再分发进玩家端**（模型只能跑在自家服务器）。
- **地理准确性：所有图生 3D 模型均为 0**——它们生成"一个物体"，不知道任何地理位置。地理位置准确性只能来自 GIS/点云管线（见 L-3），AI 只负责"风格化外壳"。
- **低多边形目标下的根本矛盾**：图生 3D 输出高模+顶点色/UV 贴图，不是低模；要进 WorldSandbox 必须减面+重拓扑+风格化重绘，加工成本常超过直接用 CC0 资产+手工改造。**AI 在本项目的主要价值：快速凑齐 CC0 资产库里没有的"特定物件"（如港式招牌、运河吊桥、清华二校门），以及给玩家的"上传自己照片生成模型"玩法（需解决低模化）。**
- 分级：能稳定生产=CC0 资产库检索+gltf-transform 管线（非 AI）；需实验=图生 3D 做道具、blender-mcp 生成 bpy 脚本；仅研究价值=立面解析、文本生场景、AI 分类资产。

## 1. 开源权重图生 3D 模型横向对比

（汇总自 2dto3d.app 对比页（2026-11-06 核查，V1）+ 各官方仓库 V1 + Hunyuan LICENSE 原文已读 V1）

| 模型 | 许可（权重） | 商用 | 显存 | 输出 | 生成物 | 判定 |
|---|---|---|---|---|---|---|
| **TRELLIS.2**（微软，4B） | **MIT** | 全允许 | 24GB（一代 TRELLIS 16GB） | 网格+PBR 材质（含透明） | 无限制 | **首选**（若 24GB 卡） |
| TRELLIS（1.2B image-large；另有 text 系） | **MIT**（官方仓库） | 全允许 | ~16GB | RF/3DGS/Mesh | 无限制 | 16GB 卡首选 |
| **Hunyuan3D-2 / 2.1**（腾讯） | Tencent Hunyuan Community License（2.0 LICENSE 原文已读） | **MAU<100 万免费**；**地域排除 EU/UK/韩国**；>100 万 MAU 需书面授权；分布须附协议文本+Notice；禁止用 Output 训练其他 AI；Output 归用户 | 2.1：10GB（形状）/29GB（含贴图）；2 系实测 5.7~6.7GB（PVT 分支） | 网格（2.1 含 PBR） | 用户所有 | 备选：卡只有 8GB 且面向非 EU/UK/KR 市场时 |
| **TripoSR**（Stability+Tripo） | **MIT**（官方新闻页明示"commercialized, personal, research use"，V1） | 全允许 | ~6GB（可 CPU） | 顶点色网格 | 无限制 | 低配机器/大批量草图 |
| TripoSG（VAST） | MIT | 全允许 | ≥8GB | 仅形状 | 无限制 | 只要几何时 |
| **Stable Fast 3D** | Stability AI Community License | **年收入<$1M 组织免费（需注册）**；以上需联系 | ~6GB（实测峰值 8.1GiB） | UV 展开+材质参数（delight，利于进游戏） | 视条款 | 小团队可用；先注册 |
| InstantMesh（腾讯 ARC） | **Apache-2.0**（对比页明示） | 全允许 | 作者未标注（社区实测约 10GB 级） | 顶点色网格/贴图 | 无限制 | 备选 |
| SAM 3D Objects（Meta） | SAM License（条款自读） | 未明示，须读 | 32GB | Gaussian splat（需转网格） | 须读 | **不推荐**（splat→网格+模糊许可） |

- **批量能力**：官方 repo 均为单进程 Python 推理，批量=脚本循环+显存管理；第三方 **gen3dhub**（agustinruatta/gen3dhub，许可 V0）提供隔离 venv+流式 JSON+面向 agent 的控制台 hub（hunyuan3d-2.1 条目标注 6/8GB、1-2 分钟/资产、FlashVDM），可作批量编排起点。
- **能否本地跑**：全部可本地跑；**trellis.cpp**（pwilkin，GGML C++/CUDA+Vulkan，含背景移除→GLB 全流程，发布 Windows/Linux 预编译）证明 TRELLIS.2 可脱离 Python 部署（V1）。
- **结果可编辑性**：全部输出标准 GLB/OBJ，可进 Blender/gltf-transform；但拓扑差（Marching Cubes 类），减面后细节损失大——"可编辑"≠"好编辑"。
- **结论分级**：
  - **需实验**：TRELLIS/Hunyuan 做"资产库缺件"的道具补齐（招牌、路灯、长椅变体）；产出必须过 gltf-transform optimize（11.8MB→836KB 有实测）+ 人工减面。
  - **需实验（玩法向）**："玩家上传照片→生成模型"功能，模型跑服务端（许可无障碍：MIT 输出随便用；Hunyuan 需守住 MAU 红线），前端 model-viewer 预览。
  - **仅研究价值**：text-to-3D（质量低于 image 条件）、SAM 3D。
- 证据等级：V1（许可页/官方页/对比页均已读）；显存数字以 2dto3d.app 与日文实测（ban.com RTX3060 实测）交叉。

## 2. 建筑照片转立面/结构（facade parsing、window detection）

- **Precise**（ikh-innovation/Precise，许可未确认 V0）：单张立面照片 → 语义分割（SegFormer/SEEM 可选后端）+ 层数/高度 + 墙材与力学属性 → 标注图+结构化 JSON。三模块+编排器，模块后端可换（零样本灵活性 vs 训练精度）。**方向最对口**，但项目较新、未实测（V0）。
- **win_det_heatmaps**（lck1201/win_det_heatmaps，许可未确认 V0）：热图关键点+分组做窗户检测（CVPR/ICCV 系工作）。老但经典，可用于"低模楼体贴窗"自动化。
- **LSAA 数据集**（ZPdesu/lsaa-dataset，许可标注 CC，V1）：78K 全景图+200K 立面图，含窗/门/阳台及属性——若自训立面模型的数据源。
- **论文级**：SELFPro（单图→可编辑元素级立面程序，arXiv 2026-12）；Facade R-CNN（斜视角立面解析，附 Oxford RobotCar Facade 数据集）。代码可得性未核实（V0）。
- **判断：仅研究价值**。低模建筑本来就靠"楼体盒子+贴图/格栅+程序化窗排布"表达，手工/程序化立面已够；照片转立面投入大、失败模式多（透视/遮挡/风格漂移）。若未来做"玩家上传自家楼照片生成模型"玩法再回来评估 Precise。
- 证据等级：V0~V1。

## 3. 点云转建筑、遥感转建筑（AI/非 AI 方案）

- **3dfier**（TU Delft tudelft3d，文档已读 V1）：2D 地形数据（SHP/GML 等 OGR 格式）+ LAS/LAZ 点云 → 自动"抬升"为语义化 3D 建筑/地形（LoD0/1/1.3/2.2），屋顶高度取点云分位数，多语义类（道路/水面/森林同时抬升）。老牌、稳定、批量友好（命令行）。许可未在本次页面确认（V0；TU Delft 系一般 BSD-3，需查 LICENSE）。开源对比研究（UCL ISPRS 2022）将其列为 LoD 生成标准工具（V1）。
- **geoflow-bundle**（geoflow3d，许可未确认 V0）：**比 3dfier 更高细节**——输入点云+单个建筑 2D 轮廓 → 全自动 LoD1.2/1.3/2.2 模型，可调参数适配数据质量。自动 3D 建筑重建的当前开源旗舰（V1）。
- **建筑足迹底图**：Microsoft GlobalMLBuildingFootprints / Overture Buildings（开放数据）可给三个候选地区提供建筑轮廓；荷兰另有 AHN 点云全覆盖。HK LiDAR 可得性待查（A2 笔记衔接）。
- **判断：这是 L 方向里唯一接近"稳定生产"的管线，且与低模风格天然契合——LoD1/LoD2 建筑本身就是低多边形**。阿姆斯特丹：AHN3/5 点云+BAG 足迹 → geoflow/3dfier → LoD2 白模 → 低模化贴色，位置高度全真。香港/清华：无全国点云时退化为 OSM footprint+高度标签抬升（LoD1，约等于 wt_streetmap 的 buildings 层做法）。**产出白模供 AI 贴图/手工贴色，而不是让 AI 凭空生成建筑**——这才是"地理位置准确"的唯一路径。
- 分级：**已能稳定生产（阿姆斯特丹）；需实验（HK/清华的点云获取与质量）**。
- 证据等级：V1（文档/论文）/V0（许可）。

## 4. 自动识别分类三维资产、AI 辅助低模建模

- 没有成熟开源"自动低模化并保持风格"工具：现有路径 = gltf-transform `simplify`（meshoptimizer）+ `weld/dedup` + 顶点色烘焙，配合人工检查；商业 AI（Meshy/Tripo 的 quad/retopo）不开权重、按量付费，不满足"可复现批量+本地"标准。
- 资产自动分类：可行 DIY = 渲染多角度快照 → CLIP/开放词汇模型打标签入库（自研，无现成开源专库，V0）；对"数千件 CC0 资产"的检索排序有中等价值。
- **判断：仅研究价值/低优先级**。资产规模在数千件时人工+规范命名更省。证据等级：V0。

## 5. blender-mcp 与 Blender 自动化 AI 工具

- **blender-mcp**（ahujasid/blender-mcp，原版）：MCP server + Blender addon，通过 socket 执行 bpy 脚本、取截图迭代。社区生态已分化出：
  - **ceeyang/blender_mcp**：本地 MCP server+Blender 5.2 扩展，**159 个工具**（建模、材质、骨架/Rigify、check_rig 校验等）（V0~V1）。
  - **mcp-for-blender**（PyPI）：带**安全模式**（拦截文件/网络/子进程的脚本，放行正常建模操作）（V1）。
- 实际能力评估（多方证据）：
  - BlenderArena 基准（arXiv 2612.19785，V1）：前沿模型在 Blender 专业管线任务上，布局/LOD 尚可，**骨架绑定、刚体装配、跨骨架重定向对所有模型仍未解决**；聚合分数 43~71/100 区间。
  - 实践博客共识（foreverwebs，中文，V1）：长指令易超时/半途失败，须"一次一件事、截图确认"；角色绑定/权重刷制达不到产品级。
  - 正确用法（visions.joaoqueiros 工作流，V1）：Blender 保持确定性场景，模型写 bpy 脚本并执行、看渲染迭代。
- **判断：需实验，且用途要收敛**——AI 交互驱动 Blender 不可复现，**让它产出 bpy 脚本并入库**（脚本可版本化、可复现、可人工审）才是和"批量生产"兼容的形态。适合：批量变体生成（同一运河桥的 20 个种子变体）、资产包预处理脚本。证据等级：V1。

## 6. 文本驱动程序化场景生成的开源项目

- **Holodeck**（CVPR 2024，语言生成 3D 具身环境；多个镜像仓库，如 auraml/Holodeck；许可未确认 V0）：LLM（GPT-4 级）→ 设计程序 → 调 OBJ 资产库布局室内场景，输出 Habitat 环境。**室内向**，强依赖 OpenAI API 与 Habitat 资产库。
- **Holodeck 2.0**（bzx20/Holodeck2.0，V0）：管道扩展——场景 JSON+参考渲染、无缝地板纹理、子组件剪枝、空间约束、**DFS 布局求解器**、Hunyuan3D 贴色导出、Blender 最终渲染、可选人在环编辑。室内生成+AI 资产贴色的完整开源管线雏形。
- **EmbodiedGen**（HorizonRobotics，V0）：语言/图像/编辑指令 → 可部署到主流仿真器的 3D 世界；V2 主打"3D vibe coding"。新项目，产能未验证。
- **libsg**（smartscenes，Stanford 系）：老牌程序化室内场景合成（语言→布局），学术代码，依赖重（V0~V1）。
- **判断：仅研究价值**。三个候选场景（运河街、旺角、校园）都是**室外+地理真实**，现有文本生场景全部是室内/无地理约束，直接不适用；室外城市布局的"程序化生成"已有传统工具（CityEngine 类闭源、 misc 开源骨架）+ GIS 数据，比 LLM 更准。结论：**地理位置准确性永远来自 GIS 数据，文本生成只可能用于"室内/庭院级"内容，且是远期**。证据等级：V0~V1。

## 7. 汇总：AI 各项按"是否真的比传统工具高效"排序

| 项目 | 分级 | 理由 |
|---|---|---|
| 点云/足迹→LoD1/2 建筑（3dfier/geoflow） | **已能稳定生产**（阿姆斯特丹） | 非炫技 AI，输出即低模，位置全真 |
| 图生 3D 补缺件道具（TRELLIS/Hunyuan+gltf-transform） | **需实验** | 便宜地凑齐资产库缺件；低模化成本是主要风险 |
| 玩家照片→模型玩法（服务端推理+model-viewer） | **需实验** | 玩法价值真实存在，许可可解，管线要自建 |
| blender-mcp→bpy 脚本生成 | **需实验** | 收敛为"可复现脚本工厂"才有效 |
| 资产自动分类（CLIP 快照） | 仅研究价值 | 数千件规模下人工更快 |
| 立面照片解析（Precise 等） | 仅研究价值 | 低模立面不需要 |
| 文本生成室外场景（Holodeck 系） | 仅研究价值 | 无地理约束，方向不匹配 |
| 音频/图像 AI 生成 | 未纳入 | Sonniss v2.0 明禁 AI 训练用途；生成许可链条复杂 |

---

# 附：跨方向的三条一致性结论

1. **许可清单制度化**（DG 笔记 + J-MapComplete + I-音效一致）：每一份进入游戏的资产（模型/纹理/音频/数据瓦片）都带 license 字段；GDC 音效与 QAL 资产禁止进入"玩家导出/下载"通道；CC-BY 条目自动生成署名页。
2. **版本化按 delta，不按二进制**：共建系统存编辑 changeset（JSON），GLB 只在上传审核时用 polymerge 生成 diff 证据。
3. **地理真实感来自数据，风格化来自程序化+资产包，AI 只补缺口**——按此分工，三个候选地区（阿姆斯特丹/旺角/清华）的基线内容可以全部用非 AI 管线稳定产出，AI 作为加速器逐步引入。
