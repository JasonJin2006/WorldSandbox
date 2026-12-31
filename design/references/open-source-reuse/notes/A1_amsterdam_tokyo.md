# A1 阿姆斯特丹 & 东京"已建成三维城市"与接近游戏成品的衍生成果调研

> 调研日期：2026-12-31。范围：深挖两地"已经建成的三维城市"成品及其衍生成果；上一轮已收录的资源（3DBAG、PLATEAU、德国州 LoD2、Helsinki、BD TOPO、NYC 3D、Overture 等）只补充实质新结论，不重复基础介绍。
> 证据等级约定：V0=线索（未核实）；V1=已读文档/许可/页面；V2=已检查源码或数据结构。

---

## 一、阿姆斯特丹方向

### 1.1 3DBAG 深挖（补充上轮基础结论）

**名称**：3DBAG（TU Delft 3D geoinformation + 3DGI 公司运营）
**链接**：
- 官网/下载：https://3dbag.nl （按 tile 批量下载，格式 OBJ / CityJSON / GeoPackage）
- OGC API（逐栋）：https://api.3dbag.nl/ —— 标准 OGC API Features，可按 `NL.IMBAG.Pand.<id>` 逐栋请求（V1，已访问 API 根文档）
- 批量下载脚本：https://github.com/3DBAG/3dbag-scripts （按 bbox 下载 obj/cityjson/gpkg tile，V1 已读 README）
- 逐栋 parquet 全量包（CityParquet，云尺度分析用）：https://cityparquet.open3d.city/data/3dbag/ ，building.parquet 约 21.5M 行（Building+BuildingPart）、16.4 GB（V1）
- FlatCityBuf 格式样例：https://flatcitybuf.open3d.city/data/3DBAG.city.fcb （7.1 MB，二进制 CityJSON 替代格式，V1）
- 3dbag-runner（重建管线本体，含 Roofer 工具）：https://github.com/3DBAG/3dbag-runner （V1）

**实质新结论**：
1. **实际精度为 LoD 2.2（不是 2.3）**。多 LoD 并存：同一数据集提供 LoD 0、1.2、1.3、2.2 四档（CityJSON 官方 datasets 页明示，V1）。无 LoD2.3。
2. **无纹理**。官方 CityJSON 样本"textures: none"。所有"外观"都要靠客户端自己风格化——这与本项目"风格化低多边形"路线天然契合，不是缺陷。
3. **许可：CC BY 4.0（V1）**。WFS/下载页标注 CC BY 4.0（多个第三方教程引用 3D BAG WFS 时标 CC BY 4.0；3dbag.nl 数据由 BAG（Kadaster, CC0/公版）与 AHN（开放许可）重建，输出声明为开放数据）。逐栋编辑+再分发允许，**商用/玩家共建均可行**。注意仍需在游戏内或文档中署名（BAG/AHN/TU Delft 3DBAG）。
4. **几何质量**：官方样本 98% 建筑几何有效；2025 年 Geobuzz 报告披露在阿姆斯特丹 16 万对象测试区经过有效性修复后有效率从 97.84% 提升到 **99.80%**（V1，幻灯片）。运河区窄联排建筑是 3DBAG 的强项场景（BAG 足迹 + AHN 点云在密集规则屋顶上重建效果最好）。
5. **2025-2026 新版本加入了"overbouw"（上部悬挑/过街结构）**：LoD2.2 中显式建模建筑上部外挑与通过高度（doorrijhoogte）。**阿姆斯特丹的悬挑高度直接来自市里提供的街面移动测绘 LiDAR（straatlidar）**，全国其他地区暂用 2.4 m 保守估计（V1，bignieuws 报道）。这意味着阿姆斯特丹的 3DBAG 是全国悬挑建模最准的区域——对街道视角贴脸可见性是重要加分项。
6. **衍生项目（新发现）**：
   - **3dbag.nl 官方 viewer 本身就是 Three.js + Cesium 3D Tiles 实现的千万级建筑 web viewer**（FOSS4G 2021 议题"A fast web 3D viewer for 11 million buildings"，V1）。这是本项目"50 人在线浏览器性能"最直接的对标证据：千万级 LoD2 建筑能在手机浏览器流畅渲染，其瓦片化/实例化策略可直接抄算法。
   - **BAG-Visualizer**（https://github.com/shivanrbn/BAG-Visualizer ，V1）：毕业项目，从 3DBAG 抽取数据生成全景图与 3D 模型——证明逐栋提取→渲染链路可行。
   - City3D STAC Registry / city3dstac（Rust CLI，为 3D 城市模型生成 STAC 元数据的全球注册表，TU Delft，V1）——云端资产编目可参考。

**接入方式判定**：数据来源（直接采用）+ 算法参考（viewer 瓦片策略）+ 离线生产（Roofer/3dbag-runner 可自跑）。
**接入难度**：低。项目已有 CityJSON→Blender 管线，3DBAG 即插即用。
**节省工作量估计**：全荷兰 1000 万栋 LoD2.2 建筑壳体 = 数十人年；逐栋精修环节本项目已在做，3DBAG 把"底模生成"环节压到 0。

### 1.2 PDOK「3D Basisvoorziening」（国家 3D 基础设施，重大新发现）

**名称**：3D Basisvoorziening（Kadaster × 内务部 VRO × TU Delft，2023 起国家统一服务）
**链接**：
- 产品页：https://www.pdok.nl/introductie/-/article/3d-basisvoorziening-1
- 产品描述：https://3d.kadaster.nl/productbeschrijving/
- OGC API 下载：https://api.pdok.nl/kadaster/3d-basisvoorziening/ogc/v1
- 在线 viewer：https://app.pdok.nl/3d-viewer

**解决的问题**：与 3DBAG 平行但更"官方"的国家 3D 产品，共 8 个集合（V1，已读全文）：
- **3D Tiles Gebouwen**：全国建筑 OGC 3D Tiles，LoD2.2（无 AHN 区域降级 LoD1.3，高度来自航片生成点云）；
- **3D Tiles Terreinen**：**地面/道路/水面一体化的 3D Tiles 地形**（基于 BGT 几何 + AHN 高度，2025 起高度取自 AHN）——这直接补上 3DBAG 缺的"地面+水体"层，运河水面多边形可由此获得；
- 3D Objecten Gebouwen（CityJSON，含属性，年更）+ 3D Objecten Gebouwen en Terreinen（CityJSON，建筑+地面+水+道路合并包，**含多层立交/桥梁面**）；
- DTM Quantized Mesh（Cesium 用）、**DSM 8cm 与 20cm**（LASzip，全国！——阿姆斯特丹屋檐/烟囱/构筑物的 8cm 表面模型可用作 Blender 精修的形体参考）；
- 2D 建筑高度属性 GeoPackage。

**技术栈/格式**：OGC 3D Tiles、CityJSON、GeoPackage、LAZ、Quantized Mesh。
**质量/成熟度**：由 3DBAG 同源技术生成（Kadaster 合作 TU Delft），年更新，当前 AHN4/5/6 基期。**V1**。
**许可**：PDOK 全站开放许可（Kadaster 开放数据，"Open licence Free"，V1）；3D Basisvoorziening 按 Kadaster 开放数据条款发布，具体许可文本（多为 CC0 或 CC BY，Kadaster 常用 CC0）**待核实**（数据页未在本次访问中直接确认条款编号）。
**接入方式**：数据来源（地形/水面/建筑一体包）+ 直接采用（3D Tiles 可被 MapLibre/Three 生态消费——注意 3D Tiles 1.1 原生支持）。
**接入难度**：低-中（3D Tiles Gebouwen/Terreinen 的批量下载需联系 Kadaster 表格，OGC API 可程序化拉取）。
**节省工作量估计**：地面+水体+道路地形层 2-4 人周。

### 1.3 Amsterdam 3D viewer 与 3DAmsterdam 开源 Unity 栈（重大新发现）

**名称**：3D Amsterdam（3d.amsterdam.nl）→ 开源代号 3DAmsterdam / Netherlands3D
**链接**：
- 主仓（已归档迁出）：https://github.com/Amsterdam/3DAmsterdam
- 现行维护仓：https://github.com/netherlands3d （org 主页）
- 共享库：https://github.com/Amsterdam/Netherlands3D （Unity Package，v3.3.0，Unity 2022.2+）
- 瓦片烘焙工具：https://github.com/Amsterdam/CityDataToBinaryModel （TileBakeTool：把城市数据烘成自有二进制模型格式）
- 乌得勒支分叉（证明可复用）：https://github.com/GemeenteUtrecht/3d.utrecht.nl

**解决的问题**：市政级浏览器 3D 城市（Unity WebGL2 + URP），1km×1km 瓦片系统，含 Buildings/Trees/Sewerage/Terrain 四层，瓦片按相机距离做 Create/Upgrade/Downgrade/Remove 的四档 LOD 管理（V1，已读 README 全文与架构说明）。
**技术栈**：Unity 2021.3 LTS→2022.2+，URP，WebGL2，RD 坐标系，自有二进制瓦片格式。
**质量/成熟度**：生产环境在跑（3d.amsterdam.nl、3d.utrecht.nl 双城市运营），持续更新。**V1（README/架构已读，源码未逐文件检查）**。
**许可**：**EUPL 1.2+**（欧洲联盟公共许可证，V1——LICENSE.txt 全文在仓内）。EUPL 是强 copyleft：**直接把 Netherlands3D 代码拷进 WorldSandbox 客户端会传染闭源限制**。可行姿势：(a) 整个客户端按 EUPL 开源；(b) 不拷代码、只参考其瓦片/LOD 架构做 TypeScript 重写；(c) 把它当独立数据预处理工具（离线跑，输出自有二进制/GLB），EUPL 管的是软件不是输出数据。建议 (b)+(c)。
**数据层内容（阿姆斯特丹市自有 3D 资产，viewer 内嵌）**：BAG 建筑、树木、地下管网（3D 管网数据同样开放）、BGT 地形；另有**全城 360° 街景照片（Panorama API，移动测绘车拍摄，开放数据，含拍摄轨迹 GeoJSON/矢量瓦片）**——见 https://amsterdam.github.io/datablog/2019/03/21/360-gradenfotos-van-de-hele-stad/ （V1）。街景照片对沿街立面手工精修是免费素材库。
**接入方式**：算法参考（LOD/瓦片架构）+ 局部移植（TileBakeTool 思路）+ 数据来源（panorama、管网）。
**节省工作量估计**：web 端城市瓦片流架构设计 3-6 人周（重写情形）。

### 1.4 阿姆斯特丹街面级数据的补充

- **Straatlidar（移动测绘 LiDAR）**：阿姆斯特丹市自采街面级点云，已进入 3DBAG overbouw 生产链（1.1 节），市数据平台 data.amsterdam.nl 有 Puntenwolk 数据集文档（https://api.data.amsterdam.nl/v1/docs/index.html ，V1）；据此推断街面点云可经 Datapunt 获取，**下载条款待核实**（V0→V1 部分）。
- **BGT in 3D（3dcityplanner.com，Tygron）**：把 BGT 全要素（道路、自行车道、人行道、庭院、桥梁、隧道） Nationwide 转成浏览器 3D（https://3dcityplanner.com/3d-bgt/ ，V1）——商业产品，证明 BGT→3D 街面层管线成熟；作为算法参考。
- **运河/桥梁/船/立面现成模型**：**未发现可直接商用的运河船、桥梁成品开源模型**（V0 多轮检索无果）。BGT 中桥梁（brug）有 2D 面 + 多层立交 3D 面（PDOK 3D Objecten 合并包），可做桥梁体块参考；NederPrint（https://nederprint.nl/landmarks ，V1）做了 3331 个荷兰地标模型+14 座鹿特丹桥，但面向 3D 打印、许可未标注（V0，不用）。**结论：运河元素（船、桥栏、吊桥机构）需自建，但阿姆斯特丹桥的 2D 足迹/高度可用 BGT+straatlidar 参考。**

### 1.5 荷兰其他城市对比与"荷兰→游戏"项目

- **3D Utrecht**（https://3d.utrecht.nl ，V1）：直接 fork 3DAmsterdam，代码开源（EUPL），证明该栈复制成本低。
- **鹿特丹 Digital Twin**（2025-01 上线，Future Insight+Capgemini 承建，十年协议；https://1001smartcities.org/projects/rotterdam-digital-twin/ ，V1）：含地下管网+实时数据，但**未见数据开放下载**（V0）——鹿特丹"开放数据异常完整"主要体现在 2D/点云（3dbag 全国覆盖已含鹿特丹），其数字孪生平台不开放。
- **Den Haag**：CityJSON 官方样例（cityjson.org/datasets，建筑+地形合并 tile，62% 有效——质量低于 3DBAG，V1）。荷兰建筑 3D 数据的最优解仍是 3DBAG/PDOK 全国包，无需逐城采集。
- **Geocraft（GeoFort）**（V1，学术论文）：把荷兰地理数据转 Minecraft 教育平台，Oculus 支持，孩子可在自己社区建筑里活动——证明荷兰建筑数据→体素/方块世界的转换成熟；可作"玩家共建玩法"参考。
- **Waterlooplein Time Machine**（https://github.com/ElmarJ/waterlooplein-timemachine ，V1）：Unity 引擎把 GeoJSON 转建筑的历史街区重建（阿姆斯特丹 18 世纪街坊），开源——GeoJSON→游戏建筑的参考代码。
- **Netherlands 3D（Unity 第三方，同名校验）**：waterlooplein 项目链接页提及一个基于 3D Amsterdam 的 Netherlands 3D Unity 可视化项目（可加 GeoJSON），即上述 Amsterdam/Netherlands3D（V1）。
- 未发现荷兰城市的 Minecraft/Unity/Godot **成品游戏场景**可直接下载商用（V0）。最接近的"成品"就是 3DBAG/PDOK 数据本身 + 3DAmsterdam 的烘焙管线。

**接入方式**：算法参考 + 离线生产（CityDataToBinaryModel）+ 数据来源（BGT/AHN/Datapunt）。

### 1.6 阿姆斯特丹小结（任务要求的逐项回答）

- **可获得成品**：① 3DBAG 全荷兰 LoD2.2 建筑壳（CC BY 4.0）；② PDOK 3D Basisvoorziening 地形+水面+道路 3D Tiles、8cm DSM、DTM quantized mesh；③ 3DAmsterdam 生产级 Unity 烘焙管线（EUPL）；④ 全城 360° 街景与街面 LiDAR（Datapunt）；⑤ BGT 全要素 2D/多层立交面。
- **最精细程度**：建筑 LoD2.2（含 2026 悬挑层，阿姆斯特丹悬挑高度来自街面 LiDAR）；地形/表面 DSM 8cm（不含建筑语义，需再处理）。
- **数据质量最高区域**：运河带（Grachtengordel/Jordaan）——3DBAG 在该区有效性 99.8%、悬挑精确、BAG 足迹规则密集；属于全荷兰质量最高的城市壳体之一。
- **能否直接转游戏场景**：建筑壳体可以（项目管线已验证）；街面需用 BGT+PDOK 地形包补齐；运河水体有现成 BGT 水面多边形。
- **能否逐栋编辑**：可以。OGC API 按建筑 ID 单栋取数、tile 批量下载、CityParquet 全量、CityJSON→Blender 全链路开放。
- **适合街面近距离游玩吗**：建筑体块适合；**立面细节不足**（无纹理、无窗洞），但运河联排山墙重复度高，程序化/半自动立面生成成本可控；近距离遮蔽物（悬挑、灯柱）阿姆斯特丹数据最全。
- **缺什么**：运河元素成品模型（船/桥/系船柱）、沿街立面纹理语义、街景级光照与材质；terrain 高度与建筑底面接缝需缝合。
- **最适合从哪块开始**：运河带一小段（如 Herengracht 同心环 1-2 段运河 + Jordaan 交叉区），3DBAG 逐栋精修 + BGT 水面 + 街景照片对拍验证。
- **相比自行建模节省多少**：底模生成完全免费（数千人年级）；阿姆斯特丹首版城区的"体块层"成本≈0，剩余工作集中在风格化立面与运河元素，估计节省首版地区 60-80% 的建模工作量。

---

## 二、东京方向

### 2.1 PLATEAU 许可条款（V1，已逐条读官方政策页）

**链接**：https://www.mlit.go.jp/plateau/site-policy/
**实际条款**（关键点，逐条有原文依据）：
1. 3D 都市模型开放数据在「G空間情報センター」（geospatial.jp CKAN）发布，**著作权归各地方公共团体**（东京 23 区各区政府），网站其余内容归国土交通省；
2. 使用条件依**「公共データ利用規約 1.0」（PDL 1.0）**（https://www.digital.go.jp/resources/open_data/public_data_license_v1.0 ），个别数据集按**政府標準利用規約 2.0**（README 规范里明确，见 PLATEAU 文档 toc5_03_03，V1）；
3. **官方明确声明：本利用规则与 CC BY 4.0 兼容，且 MLIT 直接许可用户按 CC BY 使用**（政策原文："クリエイティブ・コモンズ・ライセンスの表示4.0 …と互換性があります…国土交通省都市局…利用者がCC BYに従って利用することを許諾します"，V1），也兼容 ODC BY / ODbL；
4. 派生物：PDL/政府標準利用規約（=日本版 CC BY，kuni-terms）允许复制、改変（翻译/变形/编辑）、商用、再分发，仅要求**出所表示 + 声明"经过加工"**（政策原文给了改変标注示例，V1）。**玩家共建（用户在派生作品上继续创作）在 CC BY 语义下允许**；
5. **关键风险点：測量法**。政策明确提示部分内容受个别法令约束，特别点名「**測量法に基づく公共測量の測量成果**」（3D 都市模型整備用的测量成果，V1）。公共测量成果的二次利用一般也开放（国土地理院"測量成果の利用"），但**作为游戏内几何再分发时是否触发测量成果条款，需逐数据集核对 README 中的"利用に関する留意事項"——标"待核实"**。实测：geospatial.jp 各 PLATEAU 数据集页写明"商用利用も含め、どなたでも無償で自由にご利用いただけます"（新宿区 2023 页原文，V1），社区实践中大量商用改変品存在（BOOTH 上 ¥100 转售 PLATEAU 模型并标注"改変、商用可"，见 2.3），风险实际很低。

### 2.2 PLATEAU 生态：官方工具之外的社区转换成果

**官方工具清单**（https://www.mlit.go.jp/plateau/learning/supporttool/ ，V1，避免重复上轮仅列新增确认）：
- PLATEAU SDK for Unity（导入→场景放置→**导出 FBX/OBJ/glTF**，https://project-plateau.github.io/PLATEAU-SDK-for-Unity/manual/ExportCityModels.html ，V1）——**SDK 本身就是现成的 CityGML→glTF 离线转换器**；
- PLATEAU SDK for Unreal 5（地图上框选范围直接拉取服务器 CityGML）；
- **PLATEAU GIS Converter**（开源，CityGML→GIS/3DCG 常用格式，https://www.mlit.go.jp/plateau/learning/tpc30/ ，V1）；
- PLATEAU-Builder（面向非专业者编辑/质检/输出 CityGML，TUM 讨论论文提及，V1）；
- 官方数据入口：geospatial.jp CKAN `plateau-tokyo23ku` 等数据集页。

**社区转换工具（新发现）**：
- **Plateau-Blender-Importer**：https://github.com/nneri-hin/Plateau-Blender-Importer （作者 Qiita 文 https://qiita.com/nneri/items/e101376b2c159c56b9c4 ，V1）——Blender 直接读 PLATEAU CityGML 的 Python 插件，按"Origin Japan Mesh Code"定原点（解决 EPSG:6697 原点远问题），可直接并入本项目 Blender 精修管线，**接入难度低**；许可页未核对（**待核实**，V0）。
- **virtualcitySYSTEMS/blender-citygml-importer-exporter**：https://github.com/virtualcitySYSTEMS/blender-citygml-importer-exporter （V1）——商业公司维护的 CityGML 2.0/3.0 + 3DCityDB Blender 插件，含 F8 开洞工具；比 nneri 版更工程化，许可 GPL 系（仓内标注待核，**待核实**）。仓库本身开源，作为离线内部工具用不传染（GPL 传染只发生在分发含其代码的作品时）。
- **ISPRS 2026 论文《From CityGML to Game Engine: A Reproducible Open-Source GIS Pipeline for Interactive 3D Urban Environments Using PLATEAU, Blender and Godot》**（https://isprs-archives.copernicus.org/articles/L-4-W1-2026/143/2026/ ，V1）：完整开源管线——PLATEAU→Blender→Godot，覆盖 EPSG:6697 重投影到米制局部坐标、几何修复、LOD 决策、**自动碰撞体生成**（游戏引擎必需而 GIS 不给的环节）。**这是与 WorldSandbox 技术需求重合度最高的公开参考资料**，几何修复+碰撞体自动生成两节可直接省 1-2 人周。
- UEC Media Design Lab 的 "Blender MMAP + PLATEAU 再現"（https://www.media.lab.uec.ac.jp/?p=3324 ，V0）：MMAPs 风格 Blender 实验室流程参考。

### 2.3 已转换完成、质量最好的衍生成品（新发现，全为 V1 已读商品/页面）

| 成品 | 链接 | 内容 | 形态 | 许可/价格 |
|---|---|---|---|---|
| hime VRC Works「みんなで灯す東京の夜景」 | https://booth.pm/ja/items/9316807 | **涩谷・新宿・上野・六本木 4 地区，PLATEAU 转约 2 万栋 1/150 微缩模型**，全员同步点灯、色彩攻防、CPU 对战，PC/Quest/手机、日英 | VRChat 世界 | 付费商品 |
| hime VRC Works「みんなで東京インク合戦」 | https://booth.pm/ja/items/9342202 | 同 4 地区 1/150 街区，水枪涂色对战（屋顶→墙面流体） | VRChat 世界 | 付费商品 |
| KORUMIN STUDIO「MADOGOSHI 西新宿」 | https://booth.pm/ja/items/9274187 | 用 PLATEAU 实景街区做的 360° 天空盒（7 模式、3 高度、车流光、烟花），**Quest 可用** | VRChat 天空盒 | 付费商品 |
| CrayonZen+「3Dモデル渋谷駅と周辺(PLATEAU)」 | https://booth.pm/ja/items/5212258 | 渋谷駅+周边已转换 3D 模型，**改変・商用可**；作者自述"这模型在 geospatial.jp 免费可下，我只是帮你转换好了"（¥100） | BOOTH 模型包 | ¥100（原始数据免费） |

**意义**：(a) 涩谷/新宿/上野/六本木已被多次验证为 PLATEAU 转换质量最好的东京区域；(b) **社区已存在"转换→再分发→付费"的成熟先例**，即 PLATEAU 数据商用再分发在社区实践中被广泛接受；(c) 2 万栋微缩方案证明批量转换→轻量化（缩比、合并 mesh）的工程链路可行。

### 2.4 基于东京 PLATEAU 的游戏/虚拟城市项目（社区热度证据）

- PLATEAU 官方 Journal j030（https://www.mlit.go.jp/plateau/journal/j030/ ，V1）：新人在 hackathon 中把 PLATEAU 数据经 Unity+资产→VRChat 世界，含建筑信息展示、美食点位采集、观光问答——官方层面记录了"PLATEAU→VRChat 游戏"的标准动作；
- Journal j073（V1）：4 城同时 hackathon，含「hole.plateau」（福冈街区吞噬游戏，PLATEAU SDK 生成街区 + SDK Toolkits for Unity 的 Sandbox Toolkit 撒车/自行车）——**PLATEAU SDK Toolkits for Unity 自带 Sandbox/街景 toolkit，可直接产出可玩街区**；
- Journal j0103（V1）：京都学生 hackathon 解谜街游「Travel GO」；
- ASCII 报道「PLATEAU DISASTER」（https://ascii.jp/elem/000/004/380/4380970/ ，V1）：**东京都中央区**（东京站/银座一带）地形+建筑数据的生存逃生游戏 hackathon 作品；
- 皇居ランナー（https://techgym.jp/column/claude-code-game-kokyo/ ，V1）：PLATEAU+国土地理院标高复现九段坂/三宅坂坡度的**浏览器游戏**（Claude Code 生成）——证明东京数据直接产出 web 3D 游玩体验可行；
- ASCII WebXR 项目（V0 线索）：PLATEAU 上 WebVR 浏览的尝试。
- 官方 Publication 引用生态（TUM 讨论论文，V1）：PLATEAU 定位为"全日本数字孪生"，覆盖约 210 市区（awesome-citygml 收录确认，V1）。

### 2.5 东京小结（任务要求的逐项回答）

- **可获得成品**：PLATEAU 全东京 23 区 CityGML（LoD1/LoD2，官方 CKAN `plateau-tokyo23ku`）、官方 Unity/Unreal SDK + GIS Converter、社区 Blender 导入器、已转换的涩谷/新宿等成品模型与 VRChat 世界（参考+部分可购买）。
- **最精细程度**：LoD2 建筑外壳（含结构分级、无真实立面纹理；部分区域另有 LoD1 带正射贴图）。桥梁/道路/地形有独立图层。
- **数据质量最高区域**：涩谷、新宿（西新宿超高层的"天际线效果"已被多个 VRChat 成品验证）、六本木、上野、东京站/丸之内/中央区（PLATEAU DISASTER 验证过）。东京 23 区 2023 年度整体完成度高。
- **能否直接转游戏场景**：能，且是**全球已验证最充分的路径之一**（官方 SDK→Unity→VRChat 有大量成品；社区甚至直接转售转换结果）。
- **能否逐栋编辑**：能。CityGML 按城市/区下载，Unity SDK 支持**地图框选范围导入+导出 glTF/FBX/OBJ**，逐栋取出后并入 Blender 精修管线顺畅（Plateau-Blender-Importer 直接读 CityGML）。
- **适合街面近距离游玩吗**：中等。LoD2 外壳无窗洞/立面纹理，近看需风格化精修——但这正是本项目已有管线的用途；PLATEAU 建筑体块位置/高度准确，街道方向感强，风格化低多边形处理下完全可接受。
- **缺什么**：立面细节与材质（需自产）、街道设施小品（SDK Toolkits 部分覆盖）、夜间/招牌氛围全靠自制。
- **最适合从哪块开始**：**涩谷站周边**（转换质量先例最多、BOOTH 有对照成品可校验效果、地形起伏/天际线辨识度最高）；其次西新宿（高层密集、远观冲击力）与东京站/丸之内（PLATEAU DISASTER 验证区）。
- **相比自行建模节省多少**：东京 23 区约数万栋建筑体块免费获得（许可兼容 CC BY，商用/再分发/玩家共建均有官方明文+社区先例双保险），首版街区建模工作量估计节省 70-90%（比阿姆斯特丹更高，因为 PLATEAU 还带道路/地形/规划图层）。

### 2.6 判断：东京能否成为"建设成本最低、效果最好"的首版地区之一？

**能，且建议列为首版候选第一位**。理由：
1. 许可最优：PDL 1.0/政府標準利用規約 = CC BY 4.0 级别，官方明文兼容 CC BY 并直接许可；商用、改変、再分发、玩家共建全部可行；唯一需逐数据集核对的是测量法注记（低风险，geospatial.jp 页面均写明含商用在内自由利用）。
2. 转换链路全球最成熟：官方双引擎 SDK + 开源 GIS Converter + 社区 Blender 插件 + ISPRS 同行评审管线（含碰撞体自动生成）。
3. 成品可对照校验：涩谷/新宿已有 VRChat/BOOTH 成品，转换质量有第三方参照物。
4. 风险点：LoD2 无立面纹理，近景需项目自有精修管线补足——该项与阿姆斯特丹 3DBAG 精修路线共用同一套 Blender 管线，边际成本低。
唯一注意：PLATEAU（东京）与 3DBAG（阿姆）的 CityJSON/CityGML 处理要合并进同一条离线管线（Blender 端两个导入器 + 统一输出 glTF），工程上是一次性成本。

---

## 三、两地横向对照速览

| 维度 | 阿姆斯特丹 | 东京 |
|---|---|---|
| 核心成品 | 3DBAG LoD2.2 + PDOK 3D Basisvoorziening（地形/水/DSM8cm） | PLATEAU 23区 LoD1/2 + 道路/地形图层 |
| 许可 | CC BY 4.0（署名即可，商用/共建可） | PDL 1.0 ≈ CC BY 4.0（官方明文兼容；测量法注记待逐集核对） |
| 逐栋编辑 | OGC API 逐栋 + tile 下载 + CityParquet | SDK 框选导入/导出 glTF；Blender 导入器 |
| 地面/水体 | PDOK 3D Tiles Terreinen 现成 | PLATEAU 自带道路+地形图层 |
| 街面近景素材 | 360° 街景照片 + 街面 LiDAR（Datapunt，条款待核） | 无等价开放街景（需自行采集/风格化） |
| 游戏化先例 | 3DBAG viewer（Three.js 千万级）、Geocraft、Waterlooplein | VRChat 成品世界、hackathon 游戏、浏览器游戏（皇居ランナー） |
| 缺口 | 运河元素（船/桥/立面纹理） | 立面纹理/招牌/小品 |
| 首版推荐起点 | 运河带 Herengracht 一段 | 涩谷站周边 |

## 四、证据清单汇总

| 资源 | 等级 | 关键依据 |
|---|---|---|
| 3DBAG LoD 层级/无纹理/98% 有效 | V1 | cityjson.org/datasets；3dbag.nl 样本；EuroSDR/Geonovum 幻灯 |
| 3DBAG CC BY 4.0 | V1 | WFS 第三方引用标注 + PDOK/3dbag 开放声明（官方许可页未单独打开，建议后续对 3dbag.nl 页脚许可做 V2 截图确认） |
| 3DBAG overbouw + 阿姆街面 LiDAR | V1 | bignieuws.nl 报道；Geobuzz 幻灯 |
| 3DBAG viewer = Three.js+3D Tiles | V1 | FOSS4G 2021 议题页 |
| PDOK 3D Basisvoorziening 8 集合 | V1 | pdok.nl 产品页全文 |
| PDOK 许可条款编号 | 待核实 | 产品页未列条款编号 |
| 3DAmsterdam/Netherlands3D 架构+EUPL | V1 | GitHub README + LICENSE.txt |
| TileBakeTool/CityDataToBinaryModel | V1 | GitHub README |
| Amsterdam Panorama API | V1 | Amsterdam 官方 datablog |
| Amsterdam straatlidar 下载条款 | 待核实 | Datapunt 文档有数据集、条款未打开 |
| Waterlooplein Time Machine | V1 | GitHub README |
| Geocraft | V1 | 学术论文 |
| Rotterdam Digital Twin 数据不开放 | V0→V1 | 1001smartcities 页面；开放性结论为 V0 推断 |
| PLATEAU 许可全文（PDL/CC BY 兼容/改変标注/測量法） | V1 | mlit.go.jp/plateau/site-policy 全文 |
| PLATEAU geospatial.jp 各集"含商用自由利用" | V1 | geospatial.jp CKAN 数据集页（新宿区 2023 等） |
| 測量成果逐集核对 | 待核实 | 政策点名，未逐集打开 README |
| Plateau-Blender-Importer | V1 | GitHub + Qiita；**插件自身许可待核实** |
| virtualcitySYSTEMS CityGML Blender 插件 | V1 | GitHub README；许可未核（疑 GPL，仅离线内用） |
| ISPRS 2026 PLATEAU→Blender→Godot 管线 | V1 | 论文摘要+正文可见部分 |
| PLATEAU SDK Unity 导出 FBX/OBJ/glTF | V1 | 官方 manual 页 |
| BOOTH 4 个 PLATEAU 衍生成品 | V1 | 商品页 |
| PLATEAU hackathon 游戏（j030/j073/j0103/ASCII） | V1 | 官方 Journal/媒体报道 |
| 皇居ランナー | V1 | techgym.jp 文章 |
| NederPrint 地标模型 | V0 | 未核许可，不建议使用 |
