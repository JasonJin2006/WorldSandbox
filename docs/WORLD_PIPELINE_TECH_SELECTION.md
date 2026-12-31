# 第三阶段选型记录 · 首轮，未定版

174 行 CSV 已解析，四份调研按章节和关键词检查，未完成全文逐项复核。下表不是分发授权。四权顺序为运行展示、加工、再分发、玩家编辑导出；问号均不放行新增外发。

|来源|实查与决定|四权|
|---|---|---|
|[3DBAG](https://docs.3dbag.nl/en/copyright/) v20250903|本地两页 100+14，逐页变换，Pand、部件及基底与正式包核对。沿用现有体量，避免重新建模。© 3DBAG by tudelft3d and 3DGI|项目记录 CC BY 4.0，四项均须保留署名、许可与变更说明；本轮未在线复核|
|PDOK BGT|本地六层校验，使用已有桥面来源在本地编译碰撞；不是 PDOK 3D。来源 URL、哈希随母数据保存|? / ? / ? / ?，本地验证，不发布|
|PDOK 3D、AHN|尝试 api.pdok.nl/rws/ahn/ogc/v1/collections 返回 404，仅说明这个路径不可用。未取得裸地样本|各项待核|
|PLATEAU、香港三维地图/DTM/行人网|本地东京实验 URL 为 13104 新宿，不是涩谷；未取得指定数据包|各项待核|
|[three-map-terrain](https://github.com/whidrubeld/three-map-terrain)|main 的 package.json 为 3.5.7、MIT，src/index.ts 导出 terrain、sources、layers、geo、export 等。尚不能证明支持 NAP、稳定 ID 或与现有调度器共存|代码声明 MIT，数据四权另核|
|[threejs-worldgen](https://github.com/AskAlice/threejs-worldgen)|根包声明 Apache-2.0，packages/city/src/index.ts 导出 tensor-field、roads、lots、buildings 等。程序化路网与地形整平不替换真实骨架；未验证单模块离线复用和 TSL 在 WebGLRenderer 下兼容性|未引入，子包与资产另核|

客户端依赖 three ^0.188.0，未换渲染器。离线用现有 Shapely 2.2.0 / GEOS 3.14.1 约束三角化，不在客户端增加几何库。道路工具、转换与压缩工具尚未逐库验证，无工时或性能结论。

## 第二轮更新：AHN DTM 采用为本地裸地数据源

前述 404 是错误路径。[PDOK 官方服务](https://service.pdok.nl/rws/ahn/wcs/v1_0?service=WCS&request=GetCapabilities) 实际返回 WCS，AccessConstraints 为 Geen beperkingen、CC0 1.0，Fees NONE。1.0.0 目录区分 dtm_05m 与 dsm_05m。选择前者，实取浮点 GeoTIFF、核实像元中心及 RD New。仅此 AHN 数据展示、加工、再分发、玩家导出均按 CC0；不推及 BGT、建筑或组合包。来源与派生哈希见 [manifest](../apps/web/public/regions/nl-amsterdam/ahn/manifest.json)。运行时只用二进制网格，不加入 GIS 引擎。未锁定测次、实地误差或垂直转换网格。

## 第六轮：涩谷，非新宿

[国土交通省 PLATEAU 目录](https://api.plateauview.mlit.go.jp/datacatalog/plateau-datasets) 13113_bldg_lod2_no_texture，2025，JGD2011，3D Tiles 1.0。[样包来源及固定哈希](../tools/world-production/shibuya.json)，同级目录的 tileset.json 保存在 shibuya-catalog，data/data503.b3dm 保存在 shibuya-503。仅本地验证，署名：国土交通省 Project PLATEAU 渋谷区 2025 建築物 LoD2（加工）。[站点政策](https://www.mlit.go.jp/plateau/site-policy/) 与具体包测量成果条件未完成逐条核对；运行展示、加工、再分发、玩家下载与编辑导出均未批准对外发布。原始、派生数据在 tools 下，不进 public。DracoPy 2.2.0 仅离线用，不在 Three.js 内加载解码器。

当前解码器只接受固定哈希和单 primitive，处理 KHR_draco_mesh_compression、CESIUM_RTC、glTF Y-up 到 ECEF Z-up、EPSG:4978 到 4979、局部墨卡托缩放。按包围盒核验，不声称验证 JGD2011 历元、正高或地面误差。逐栋保存原始椭球最低点及 GML、buildingID；展示按各自最低点归零。此方案不代表日本全域选型。

## 第七轮 · 日本地表样本（仅本机核验）

[国土地理院标高瓦片目录](https://maps.gsi.go.jp/development/ichiran.html)，dem5a_png，XYZ 14/14549–14550/6452，24 位有符号厘米、0x800000 缺测。源为 DEM5A 产品，实际 z14 像元在此纬度约 7.76 m，不是 2 m 实测。道路来源为[国土交通省 PLATEAU 涩谷区 2025 道路 TileJSON](https://api.plateauview.mlit.go.jp/datacatalog/mvt/13113-tran-lod1-2025/tilejson.json)，Road 层 16/58199–58200/25811，extent 65536。四个 URL 与 SHA-256 见 [转换脚本](../tools/world-production/shibuya_ground.py) 和本地生成的 street.json。署名：国土地理院 標高タイル DEM5A・国土交通省 PLATEAU 渋谷区 2025 道路（加工）。两者展示、加工、再分发和编辑导出仍需逐包核实；没有打入 public/dist。未把 PLATEAU 椭球高直接减去 GSI 标高，未核实日本高程成果历元及大地水准面转换。

## 第九轮 · 涩谷 LoD1 轮廓补充

[国土交通省目录](https://api.plateauview.mlit.go.jp/datacatalog/plateau-datasets) 13113_bldg_lod1，东京涩谷区 2025，data151.b3dm，788056 字节。URL 和快照 SHA-256 见 [tokyo-facades.json](../tools/world-production/tokyo-facades.json)。使用同一离线 Draco 解码器，读取建筑 ID、用途、层数及几何；不复制源纹理。保留 LoD2 优先级。111 个批次对象，排除已有 ID 后 81 个候选，仅 7 个通过样区、单面轮廓、面积和相交筛选。不是整个涩谷区的覆盖率。署名：国土交通省 Project PLATEAU 渋谷区 2025 建築物 LoD1（加工）。同样限本地验证，未确认四类对外使用权限，未进入正式静态包。
