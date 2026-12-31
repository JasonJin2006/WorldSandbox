# DG：三维游戏资产库与批量加工管线调研笔记

> 调研日期：2026-12-31。主题：WorldSandbox（浏览器优先、真实地理、风格化低多边形三人沙盘）可直接使用的 3D 资产库（方向 D）与批量处理/美术统一管线（方向 G）。
> 证据等级：**V0** = 线索未核实；**V1** = 已读官方页面/许可文档/可信第三方核验目录；**V2** = 已检查源码或实测。
> 注：本笔记重点核对许可条款与包内容，未逐包下载实测，故资产项多为 V1；工具项许可多经 GitHub/官方仓库核实，为 V1。

---

## 第一部分（方向 D）：可直接使用的三维游戏资产库

### 0. 一张总表：与我们三类场景的匹配度

| 来源 | 许可 | 数量级 | 风格 | 欧洲运河城 | 亚洲高密度商业街 | 中国校园 | 随浏览器下发 | 允许玩家二创 |
|---|---|---|---|---|---|---|---|---|
| Kenney | CC0（全站） | 数千件/50 包 | 扁平低多边形、统一网格 | 中 | 中 | 中 | 好（有 glTF/GLB） | 可以（CC0 允许一切） |
| Quaternius | CC0 为主 + QAL | 数千件/多 MegaKit | 扁平低多边形、有骨骼动画 | 中 | 中 | 中 | 好（多数含 glTF） | 可以（CC0）；QAL 版不能"再当资产卖" |
| KayKit | CC0 | 数百件/10+ 包 | 圆润低多边形、单一渐变图集 | 中 | 低 | 低 | 极好（GLB+1024→128 图集可降采样） | 可以 |
| Poly Pizza | 逐模型 CC0 / CC-BY 3.0 | ~10,600 | 各式低多边形（Google Poly 存档） | 需逐个筛选 | 需逐个筛选 | 需逐个筛选 | 极好（单文件自包含 GLB） | CC0 可以；CC-BY 须署名 |
| ambientCG / Poly Haven / TextureCan / cgbookcase / 3DTexel | CC0（ambientCG/Poly Haven 确认） | 1500–2669+ 材质、数百模型 | 写实 PBR | 材质层适用 | 材质层适用 | 材质层适用 | 需转 KTX2/缩图 | 可以 |
| itch.io 精选包 | 逐包核对（多为 CC0） | 数十–300 件/包 | 多样 | 部分包适用 | 少 | 少 | 好 | 视逐包许可 |
| BlenderKit（现 Blendkit） | 仅 Royalty Free / CC0 两种授权 | 免费层 6 万+ | 写实为主、风格混杂 | 部分 | 部分 | 部分 | 中（需转换） | 视逐条目 |
| OpenGameArt | 逐条目 CC0/CC-BY/CC-BY-SA 等 | 少量 3D | 混杂 | V0 线索级 | — | — | 中 | 逐条目；**CC-BY-SA 对玩家二创有传染风险** |
| Synty POLYGON（商业） | 自定义 EULA | 数百–千+件/套件 | 统一低多边形、质量高 | 高 | 高 | 高 | 好 | **不能给玩家下发源资产**；"Metaverse/UGC 平台"需定制授权 |

---

### 1. Kenney（kenney.nl）——CC0 模块化城市套件首选

- 官方：https://kenney.nl ；资产总目录 https://kenney.nl/assets
- 许可：全站资产均为 **CC0 1.0**（每个包页面有 License 字段；第三方核验目录 Free-Game-Dev-Assets 逐包标注 "CC0 · commercial OK"，https://tmhsdigital.github.io/Free-Game-Dev-Assets/entry/kenney/ ）。商用、修改、再分发（含随浏览器游戏原样下发、允许玩家二创）均无限制。**依据**：包页 License 字段（V1，多处交叉验证）。
- 格式：GLB/glTF、FBX、OBJ、Blend；统一网格尺寸，模块化拼装友好；材质为少量共享调色板纹理。
- 与城市相关包清单（已核实的件数与版本，V1）：
  - **City Kit (Commercial)**：v2.1 约 50 件（GDevelop 列 41 件；2025-05 重制版加细节与配色变体，日媒报道 40+ 种）。高层写字楼/公寓/商铺。→ 亚洲商业街/现代城区的"楼体"层。
  - **City Kit (Roads)**：v2.1，90 件模块化道路 + 标志 + 红绿灯。→ 路网骨架。
  - **City Kit (Industrial)**：v1.0（2025），20–25 件工厂/仓库。
  - **City Kit (Suburban)**：v2.0 重制，40 件郊区住宅。
  - **Retro Urban Kit**：120 件复古城市楼群。
  - **Fantasy Town Kit**：v2.0 重制，160 件模块化中世纪镇件 → **欧洲运河城市最接近的一档**（无运河专用件，需自制水道+桥）。
  - **Retro Fantasy Kit**：100 件复古中世纪镇件。
  - **Castle Kit**（75）、**Tower Defense Kit**（160）、**Pirate Kit**（70，含码头/船件）、**Watercraft Kit**（45 件船，运河船只直接可用）、**Train Kit**（100 件电车/轨道）。
  - **Car Kit**：45 件低多边形汽车/卡丁车（含轮毂分离，利于做动画）。**Racing Kit**：110 件赛道与车辆。
  - **Nature Kit**：330 件树/石/植被 → 植被层主力。
  - **Furniture Kit**（140）、**Food Kit**（200）→ 店铺/教室室内填充。
  - 其他小件：Mini Arena / Mini Dungeon / Mini Forest / Mini Skate / Modular Cave/Space/Dungeon Kit、Graveyard Kit（90，含动画）。
- 聚合镜像（便于程序化取件）：**Flockbay**（flockbay.com）把 Kenney 50 包共 4,704 件按 CC0-1.0 逐件提供 GLB/FBX/OBJ 下载（V1）。
- 接入方式/难度：直接下载 zip 或 API 式镜像取 GLB；难度极低。节省工作量：**巨大**——城市建筑、道路、车、树一次齐备且互相匹配。
- 局限：无"亚洲"或"中国校园"专题件；家具/道具偏欧美；楼体开窗方式统一，城市辨识度靠配色/排布，需要自己的调色板映射层做区分。

### 2. Quaternius（quaternius.com）——带动画角色的 CC0 大套件

- 许可：**旧包 CC0；新包部分用 QAL（Quaternius Asset License）**。QAL 官方页：可免费用于个人/教育/商业项目，无需署名，可修改、可包含进产品分发销售；唯一禁止是"把资产本身当资产转卖/再分发"。来源：https://quaternius.com/license.html 与 FAQ（V1）。对 WorldSandbox 的影响：把包内模型合入游戏下发没问题；但若允许玩家"导出/带走"单个源模型文件，QAL 包不可行——**玩家二创功能只应面向 CC0 来源**。
- 已核实包（V1，均为 CC0，除非另注）：
  - **Ultimate Buildings Pack**：76 件模块化建筑，多套图集调色板。→ 城市/校园楼体。
  - **Downtown City MegaKit**（2026-05）：315 件波士顿/纽约式模块化城市件（FBX/OBJ/glTF）。
  - **Medieval Village MegaKit**（2025-01）：300+ 件模块化村镇，含内外墙体 → 欧洲运河城备选。
  - **Fantasy Props MegaKit**：200+ 件道具（家什、市场摊位）。
  - **Stylized Nature MegaKit**：116 件（40 树、35 花草、27 岩石、草丛）。
  - **Ultimate Fantasy RTS**：128 件含成长阶段建筑。
  - **Sushi Restaurant Kit**（108 件）、**Pirate Kit**（71）、**Cyberpunk Game Kit**（71）、**Zombie Apocalypse Kit**（60，含车）、**Modular Sci-Fi Megakit**（277）、**Ultimate Space Kit**（92）。
  - **Universal Animation Library 2**：130+ 个通用骨骼动画，GLB（UE/Godot）+FBX（Unity），**CC0**（2026-01 发布报道；免费版在 GitHub：https://github.com/J-Ponzo/gltf-universal-animation-library ，LICENSE 注明 CC0 1.0，V1）。→ 解决行人/NPC 动作，不必依赖 Mixamo。
  - 角色包：Quaternius 各 Kit 自带 rigged 角色（免费层是子集；付费 Source 版含 .blend）。
- 接入：官网下载，多数包直接含 glTF；难度低。
- 局限：免费层是子集；风格偏"玩具感"；城市件无运河/亚洲专题。

### 3. KayKit（Kay Lousberg，kaylousberg.itch.io / GitHub KayKit-Game-Assets）

- 许可：**CC0**（逐包核对，Free-Game-Dev-Assets 各条目均标 CC0 · commercial OK，V1）。
- 关键特征：所有模型共享一张 1024×1024 渐变图集 → **可整体降到 128×128 大幅省显存**，是"统一材质色彩"的天然范本；提供 OBJ/FBX/glTF（GLB）。
- 已核实包（V1）：**City Builder Bits**（GitHub 仓库描述：城市构建件，适配城市模拟/RTS）、**Character Pack: Adventures**（4 个风格化角色 + 动画）、**Character Pack: Skeletons**（4 个）、**Dungeon Pack**（200+）、**Medieval Hexagon Pack**（200+ 六边形地砖/建筑）、**Platformer Pack**（120+ 唯一件/370 含换色）、**Furniture Bits**（50+）、**Restaurant Bits**（140+）、**Resource Bits**（75+）、**Prototype Bits**（64+，含兼容角色动画的灰盒角色）、Block/Halloween/Holiday Bits（32+/60+/55+）。
- 接入：itch.io 下载或 GitHub 仓库 clone；难度低。
- 局限：圆润卡通、欧洲中世纪/幻想向为主，无现代亚洲/校园主题；角色仅 4 类，数量少但质量高。

### 4. Poly Pizza（poly.pizza）——Google Poly 存档与低多边形聚合库

- 规模：约 **10,600 件**免费低多边形模型，含 Google Poly 抢救存档与创作者新上传；每件为单个自包含 **GLB**，几何比 Sketchfab 轻得多（依据 blender-mcp README 对接经验，V1）。
- 许可：**逐模型两态：CC0 1.0 或 CC-BY 3.0**，同一作者不同模型许可可能不同；约 69% 为 CC-BY（blender-mcp 统计，V1）。社区实测报告：**站内 CC0 过滤器失效**，需逐件核对 License 字段（来源：sands-of-the-restless 项目 ASSETS-SOURCING.md，V1）。
- API：v1.1（https://poly.pizza/docs/api/v1.1 ），免费申请 key，`x-auth-token` 认证；官方建议服务端调用。→ 可写脚本按关键词（bench/lamp/canal boat）批量抓取与记录署名。
- 商用/二创：CC0 件可随游戏下发、允许二创；CC-BY 件须在游戏内/名单中署名作者，且 CC-BY 3.0 允许修改与再分发（保留署名），理论上也支持玩家二创但署名链要维护。
- 局限：质量参差、比例/风格不一致（这正是我们加工管线要解决的问题）；CC0 筛选靠手工。

### 5. CC0 PBR 材质与写实模型（街道表面层）

| 站点 | 许可 | 内容 | 街道适用点 | 证据 |
|---|---|---|---|---|
| **ambientCG** (ambientcg.com) | CC0 1.0（docs.ambientcg.com/license/ 原文："You can include the raw files in your project, for example a video game"） | 1500+ 无缝 PBR | 沥青、人行道砖、运河墙石、水面 caustics | V1 |
| **Poly Haven** (polyhaven.com) | 全库 CC0；2026-07 起 **API 亦免费商用**（api.polyhaven.com，`GET /assets`） | HDRI + 材质 + 3D 模型 | 城市街道家具写实件、砖/瓦/柏油 | V1（含官方 llms.txt 与 API 页） |
| **TextureCan** | CC0（/terms/ 页为准） | 4K 无缝 PBR，含 SBSAR | 混凝土、砖、金属 | V1 |
| **cgbookcase** | CC0 | 566 套摄影测量 PBR | 石材、井盖贴花 | V1 |
| **3DTexel** | CC0 | ~1650 件（1080 PBR、49 HDRIs、286 贴花、130 IES） | 环境细节补充 | V1 |
| **3DTextures.me** | CC0（FAQ 页） | 无缝 PBR | 砖墙/屋顶瓦 | V1 |
| **ShareTextures** | **"Custom CC0"：允许商用/修改/免署名，但禁止在第三方站点再分发**（V1） | PBR | 可用但**不适合放进可下载素材包**；仅游戏内引用可接受 | V1 |
| **FreePBR** | 自定义，600+ 2K，**非商用条目需查**（V1 标 non-commercial 风险） | PBR | 备选，许可不如上面干净 | V1 |

> 结论：写实材质层统一从 ambientCG + Poly Haven 取（双 CC0 + API），其余备用。写实模型（Poly Haven 城市家具、Smithsonian CC0 扫描）需经第二部分管线降模/风格化后才能进浏览器端。

### 6. itch.io 免费/低价低多边形包（逐包核实许可）

| 包 | 内容 | 许可 | 适用 | 证据 |
|---|---|---|---|---|
| **3dmodelscc0 City Environment Pack** (3dmodelscc0.itch.io/city-environment-pack) | 11 件街具：ATM、垃圾桶、长椅、路灯、交通锥等 | CC0（Listing 正文声明） | **街灯/长椅/垃圾桶三件套直接命中** | V1 |
| **KayKit 全系列**（kaylousberg.itch.io，见 §3） | 角色/城建/室内 | CC0 | 全线可用 | V1 |
| **Avramania Free Collection** (avramania.itch.io/free-collection) | 203 件低多边形中世纪模型（9 个包合集），GLB+FBX | CC0 | 欧洲运河城补充 | V1 |
| **GGBotNet PSX Style Cars** (ggbot.itch.io/psx-style-cars) | PS1 风格车辆（轿车/出租/警车/复古车）+ 音效 | CC0 | 车辆补充，风格差异化 | V1 |
| **Lowbit Lab Free PSX Starter Pack** | 55 件 PS1 风（办公/加油站等 11 个付费包的采样），GLB，NYOP（可 0 元） | CC0 | 商业街/室内采样试水 | V1 |
| **Cosindra Free 3D Objects** (cosindra.ai/assetsmith/objects) | 300 件中世纪村庄/酒馆/街具/自然，GLB，逐件标面数 | **custom limits**（需逐件读条款） | 备选，许可不干净 | V1 |
| **Horrd Cookware / Grab3D / The Base Mesh** | 厨具 20 件（GLB+Blend）/ 3835 件 CC0 聚合（Grab3D.com）/ 1250+ 件 CC0 基础网格 | CC0（Grab3D、Base Mesh；Horrd CC0） | 基础网格可做改造母体 | V1 |

> 说明：itch.io 直接抓取被 Cloudflare 拦截（V2 实测），上表经 Free-Game-Dev-Assets 核验目录（含证据链接到 catalog md 文件）+ 搜索结果交叉确认。还有大量"NYOP"包默认价 0，选购时逐包看 License 页即可。

### 7. BlenderKit（现 Blendkit，blendkit.com）

- 模式：Blender 内置资产库插件，免费层 6 万+ 条目，全库 13 万+。**许可仅两种：Royalty Free 与 CC0**（官方 Licenses 页声明 "Everything you download is available under these two licenses"，V1）；逐条目区分。
- 城市相关：Urban Environment 分类有免费路灯/街牌/行道树/石墙/道路剖面等；有"Low Poly City Collection"等合集（免费/付费混排，V1）。
- 接入：Blender 插件直连，可程序化浏览；难度低。但**批量导出与再分发受逐条目许可限制**，且多数写实件需降模。定位：单人美术补充来源，不进自动化管线主干。

### 8. OpenGameArt（opengameart.org）

- 许可：逐条目 CC0 / CC-BY / CC-BY-SA / GPL 标注（站点规则，V1 常识级核对）。3D 资产总量少、质量与比例参差。
- 结论：**不作为主干**。CC-BY-SA 对"玩家二创+再分发"场景有传染性与署名链负担；仅作零星道具线索（V0：本次未逐包核验，未投入更多证据，因预期收益低）。

### 9. 人物/角色（可动画 + 可换装）专项

| 方案 | 许可 | 结论 |
|---|---|---|
| **KayKit Character Packs**（Adventurers/Skeletons 等） | CC0 | 现成 rigged GLB 角色，随包动画；首选路人体系之一（V1） |
| **Quaternius 角色 + Universal Animation Library 2** | CC0 | 130+ 动画 + rigged 角色，可自由重定向；首选（V1） |
| **Kenney Platformer Kit 角色** | CC0 | 件数少、风格极简，可做占位（V1） |
| **Mixamo** | Adobe 免费服务：角色与动画"royalty free"，可用于商业游戏（官方 FAQ，V1）；**不可再分发源文件**，且**不向中国大陆账号开放**（FAQ 明示） | 仅作离线加工时借用动画的手段，非长期依赖 |
| **VRM 生态** | VRM 1.0 公共许可（vrm.dev/licenses/1.0）把再分发/商用/改変交给作者的 License Settings 逐件决定；VRoid Hub 模型逐件设定（V1） | VRM 的"每件授权不同 + 人格权约束"不适合作为世界基础人群；**不建议主线采用**，仅当玩家上传自有 VRM 头像时在客户端做逐件许可校验 |
| **3dassets.dev 免费包**（新聚合站） | 多包 CC0（如 Pixel Modern City Street 含 12 个人物，CC0 1.0；提供 JSON manifest + 单件 GLB CDN） | 聚合可程序化取件，值得纳入抓取清单（V1，包页标 CC0） |

### 10. 交通工具 / 街具 / 植被 / 水面 成套小结

- **车辆**：Kenney Car Kit（45）+ Racing Kit（110）+ GGBotNet PSX Cars（CC0）+ Quaternius Zombie/各类 Kit 内车辆。足够铺满城市交通；轮子分件便于自转/动画。
- **街具**：3dmodelscc0 City Environment Pack（长椅/路灯/垃圾桶/ATM/交通锥，CC0）+ Kenney Roads Kit 内的信号灯标志 + KayKit City Builder Bits。
- **树木植被**：Kenney Nature Kit（330，CC0）为主力，Quaternius Stylized Nature MegaKit（116）做品种差异化；两者风格化程度接近，经调色板映射可统一。
- **水面**：没有"CC0 水面模型"这个刚需——水面应是**着色器**而非资产：three.js 内置 Water/Ocean 示例代码（MIT，V1 常识）+ ambientCG 的 caustics 贴图（CC0）组合；低多边形水面用顶点动画着色器自制，工作量约 1–2 人日，不算管线负担。
- **船只（运河城市）**：Kenney Watercraft Kit 45 件 CC0 直接可用；码头件在 Kenney Pirate Kit。

### 11. 商业资产包单独一节（值得一次性购买）

**Synty POLYGON（syntystore.com）——最重要的商业候选**
- 内容：POLYGON City Pack = 角色/建筑/道具/车辆/环境一整套模块化（城办/公寓/道路/店面/公园模块），另有 Town、European、Asian 主题包可覆盖三类场景；成套数千件统一风格与比例。
- 许可要点（官方 EULA/FAQ，V1）：
  - 一次性买断（One-Time Purchase Licence）：可把资产合入"你直接控制的产品"并分发/销售该产品；可修改；无版税。
  - **禁止**：把源资产本身再分发、单独出售或作为资产库提供给他人。
  - **Metaverse/UGC 平台限制（关键！）**：官方 FAQ 明确——"允许用户为其他用户创建项目的软件"（Roblox/Second Life/VRChat 类）需要**定制授权**。WorldSandbox 允许玩家搭建与分享世界，**很可能落入此条**：若只做"玩家在关卡内摆件、关卡随客户端一起下发且不可带走"，属"你直接控制的产品"边缘；若允许玩家导出/跨世界带走资产，则必须找 Synty 定制许可。**结论：Synty 仅可用于官方内置内容；玩家二创体系必须建立在 CC0 资产上。**
- 价格：单包 $20–40 量级，套件包（Mega Bundle）常打折；订阅制另有条款（Standard Subscription 允许游戏内 UGC，见官方页）。
- 接入：FBX/Unity 包，需经 Blender/glTF 管线转 GLB（社区已有 Flynsarmy/synty-in-blender 一键整理脚本，V1）。

**其他值得买的一次性套件（V0–V1 线索）**：
- CGTrader "Low Poly City Pack – 26 game-ready buildings, roads, props"：真实比例、10m 路网网格、与同店 Cars Pack 同调色板（V1，产品页）；CGTrader 皇家免费许可，适合做"真实比例+街道辨识度"的参考件。
- Cubic steroids / Ancient "European Town" 类 itch 付费包：欧式运河主题最对口，但需逐包核许可（V0）。
- 采购原则：**商业包只服务官方内置场景**；预算有限时优先 Synty City + Town。

### 12. 一次拿数百上千件互相匹配的系列——结论

- **CC0 主线（可下发、可玩家二创）**：Kenney 全城市系列（≈1,400 件以上相关件）+ Quaternius MegaKits（≈1,000 件）+ KayKit（≈800 件）+ Poly Pizza CC0 子集 → 合计 3,000–4,000 件互相匹配度"中等"，靠管线统一。
- **商业线（仅官方内容）**：Synty POLYGON City/Town/Asian ≈ 数千件统一风格。
- **亚洲/校园缺口**：开源侧无对口包 → 用 Kenney/Quaternius 楼体 + 自制招牌/店招（贴花）+ 配色映射解决；商业侧 Synty Asian 主题包补位。

---

## 第二部分（方向 G）：批量处理与美术统一管线工具核实

### 1. glTF 生态核心工具链（管线主轴）

| 工具 | 许可 | 能力（核实） | 接入 | 证据 |
|---|---|---|---|---|
| **glTF Transform**（donmccurdy/glTF-Transform） | **MIT**（V1） | glTF 2.0 SDK：读/写/改；`@gltf-transform/functions`：dedup、prune、weld、simplify、textureCompress、join/prune；**CLI 支持批量**（`optimize` 子命令一键 dedup+weld+simplify+压缩）；压缩可选 `draco`/`meshopt`/`quantize`；图片经 Sharp 可转 KTX2/WebP | Node/TS 库 + CLI，**与客户端 TS 栈同语言，首选** | V1（GitHub + CLI 文档 + flags 表） |
| **gltfpack**（meshoptimizer 仓库，zeux/meshoptimizer） | **MIT**（v1.0 起明确 permissive MIT，meshoptimizer.org/v1，V1） | 网格顶点缓存优化、量化、网格合并降 draw call、动画量化、节点树裁剪、可选简化（`-si`）、输出 EXR 常规 glTF 或 meshopt 扩展版 | CLI，一行命令吃 GLB 出优化 GLB；批量=shell 循环 | V1 |
| **meshoptimizer** | MIT | simplify（含 `SimplifyPermissive`，v1.0 新增，适合硬边/分面网格）、顶点/索引优化、EXR 压缩；js 版 `meshoptimizer.js` 供浏览器解码 | 库 + gltfpack | V1 |
| **Draco**（google/draco） | Apache-2.0（V1） | `KHR_draco_mesh_compression`（Khronos 已批准），几何压缩率高但浏览器解码需解码器 wasm；**缺点**：压缩后网格不可在客户端二次编辑/合并 | gltf-transform `--compress draco` | V1 |
| **KTX2 / Basis Universal**（BinomialLLC） | Apache-2.0（V1） | `KHR_texture_basisu`：纹理转 KTX2（ETC1S/UASTC），运行时按 GPU 格式转码；显存大幅下降；three.js 有 KTX2Loader | gltf-transform `etc1s`/`uastc` 命令 + toktx | V1 |
| **Assimp** | BSD-3（V1 常识级） | 40+ 格式导入（FBX/OBJ/…）→ glTF 导出；批量为 CLI。FBX 转换质量一般，**建议 Blender headless 做 FBX→GLB** | CLI / pyassimp | V1 |
| **trimesh**（mikedh/trimesh） | MIT（PyPI 标注，V1） | Python 载入/分析/操作网格：包围盒、体积、碰撞（convex hull）、几何哈希、格式互转 | pip，管线里的"计算胶水" | V1 |
| **PyMeshLab**（cnr-isti-vclab） | **GPL**（官方 README 明示，V1） | MeshLab 全套滤镜 Python 化：简化、重构、去噪、法线修复 | pip；GPL 仅约束库本身，处理出的资产文件不受传染，可放心用于管线 | V1 |
| **Open3D** | MIT（官网明示，V1） | 点云/网格：重建、ICP、下采样、可视化；写实扫描清理利器 | pip | V1 |
| **CGAL** | GPL-3.0+（部分组件 LGPL；商用可向 GeometryFactory 买授权）（V1） | 凸包、多面体布尔、三角化 | C++；本项目用 trimesh/V-HACD 即可，**不必引入** | V1 |
| **Instant Meshes**（ETH/igl） | BSD-3（FreshPorts 确认，V1） | 场对齐重拓扑：OBJ/PLY/点云 → 各向同性三角/四边形网格，自动贴合硬特征；百万面秒级；**CLI 可批处理** | CLI 集成到管线"写实→低模"环节 | V1（论文 SA2015 + 打包记录） |
| **IfcOpenShell / Bonsai（原 BlenderBIM）** | LGPL-3.0+（库/IfcConvert）；Bonsai 插件 GPL-3.0+（V1） | IFC→几何（IfcConvert 可出 OBJ/glTF 类格式）。**仅当校园/城市规划方给的是 BIM IFC 时启用** | CLI + Blender 插件 | V1 |
| **V-HACD**（kmammou/v-hacd） | BSD 类宽松许可（Fedora 打包页确认分发，V1） | 近似凸分解：任意网格 → 若干凸块，做物理碰撞；游戏引擎/物理 SDK 广泛集成 | CLI/库；Blender 端亦有封装 | V1 |

### 2. Blender 批处理自动化

- **根本方案：Blender headless（`blender --background --python script.py`）+ bpy**。Blender 本体 GPL 但**通过命令行调用产出的资产文件不受影响**；这是最稳的批量路线（导入任意格式→统一轴/比例→烘焙→导出 GLB）。V1。
- 已核实的现成插件/脚本（V1）：
  - **OptiFlow**（github.com/gchibeni/OptiFlow）：PBR 纹理获取/压缩/标准化、批量导入导出、命名规范、ID 管理（Blender 5.0+）。参考其实现思路，直接借鉴脚本。
  - **BakeNexus**（github.com/lastraindrop/baketool）：Blender 4.2+ Cycles 批量烘焙作业队列、selected-to-active 投影、UDIM、通道打包、GLB/FBX/USD 导出——**写实→低模烘焙环节可直接用**。
  - **Bake Manager**（Superhive 商业插件）：批量烘焙+LOD 烘焙+UV 重叠诊断（付费，备选）。
  - **BatchGenie**（付费）：批量导入导出/渲染预览/资产打标签。
- 结论：批量导入导出/烘焙用 bpy 自写（几十行），烘焙队列可复用 BakeNexus；**不要买付费插件当依赖**。

### 3. 纹理图集生成（合并材质）

- **xatlas**（开源 MIT，V1 常识级——业界标准 UV 展开库，Python 有 xatlas 绑定）：自动展开+打包 UV，配合烘焙生成图集。**V1：未在本次访问仓库页，属高置信常识，建议落地时核对 LICENSE。**
- **MIERUNE/atlas-packer**（Rust）：输入多张纹理+UV 多边形 → 打包成图集（V1）。
- **Blender 内方案**：Blender 自带 UV 投影/烘焙（bpy 驱动 selected-to-active），把多个物体烘到一张图集；BakeNexus 类队列插件托管（V1）。
- Unity 向的 unity-material-merger（jamwitk）证明"保留 tiling 的材质合并到图集"可行，但引擎不对口，仅作思路（V0/V1）。
- 结论：低多边形资产多数只需 1 张调色板图集 → **自写 bpy 脚本：把每来源包的多材质烘成一张 512–1024 图集**，成熟度中。

### 4. 颜色提取与调色板映射（写实→风格化，最缺现成工具的环节）

- 现状：**没有直接可用的成熟开源实现**（V1 判断：搜索未见"photoreal→lowpoly palette"完整工具）。
- 可行拼装（自写脚本，工作量中等）：
  1. 提取：对源模型/纹理采样（sharp/Pillow）或顶点色统计，得到源调色板；
  2. 映射：源颜色 → WorldSandbox 调色板最近邻匹配（CIELAB ΔE，scipy/sklearn 各几行）；
  3. 应用：glTF Transform 重写 material baseColorFactor / 重生成图集；或 Blender 里重烘。
- 参考：KayKit/Quaternius 的"多套图集换色"就是同一思想的静态版；Quaternius Ultimate Buildings 的多调色板图集可直接当映射目标。

### 5. 自动碰撞体

- **V-HACD**：任意网格→凸块集（BSD，V1）。
- **trimesh**：`convex_hull`、`voxelized`、简化外壳，MIT，几行出"盒/凸包/简化网格"三档碰撞（V1）。
- **Blender 层**：bpy 里按物体包围盒生成 Box/Capsule，或调用 V-HACD blender 封装；glTF 无标准碰撞扩展 → **用约定俗成约定（如 `-col` / `-colonly` 命名后缀，Godot/Unity 通行做法）在导入端解析**（V1 常识）。
- 结论：方案成熟，接胶水脚本即可。

### 6. 自动 LOD

- **路线 A（推荐）**：gltfpack `-si 0.x`（meshoptimizer simplify，拓扑保持）生成 2–3 级 LOD → 客户端按距离切换或 three.js 手动换 mesh；meshopt 还支持 `meshopt_simplifyWithUpdate` 优化 LOD 质量（v1.0，V1）。
- **路线 B（重拓扑型）**：Instant Meshes 按目标面数重铺（BSD，可 CLI 批量）→ 适合写实扫描件变"干净低模"，再由 gltfpack 量化（V1，含 80.lv 实战案例佐证）。
- **路线 C**：Blender Decimate（bpy 批量）→ 备选，质量一般。
- 结论：**主用 A，写实源用 B 前置**；无需商业 QuadRemesher。

### 7. 重复资产检测 / 自动分类 / 建筑拆分

- **glTF 内部重复**（同几何/纹理多次引用）：glTF Transform `dedup`/`prune` 直接解决（V1）。
- **语义重复**（不同来源的相似模型）：无现成成熟工具 → 自写：trimesh 导出几何哈希（顶点数+归一化包围盒+质心距离分布直方图），近似比对聚簇（V1 判断，工作量 2–3 人日）。
- **自动分类**：按包内文件名/目录 + GLB 语义标签（尺寸、是否含骨骼）打类别，纯脚本（V1）。
- **建筑模型拆分**（一栋楼 GLB → 可拆模块）：开源无现成；折衷方案是只对"超大单体"做顶点聚类分块或干脆整楼一个 draw（实例化），建议**暂不投入**（V1 判断）。

### 8. 大场景切块（3D Tiles）

- **py3dtiles**（GitLab，Apache-2.0，V1）：las/laz、OBJ 等 → 3D Tiles tileset（b3dm/pnts）。
- **py3dtilers**（CesiumTool org，V1）：OBJ/GeoJSON/CityGML/IFC → 3D Tiles。
- **3d-tiles-tools**（npm，Cesium 出品，Apache-2.0，V1）：tileset.json 生成/合并/格式转换/分析 CLI。
- **对 WorldSandbox 的判断**：浏览器端用 three.js 自渲染，不必全盘采用 3D Tiles（b3dm 里的 Draco 不可二次编辑）；但**真地理城市底图（如 OpenStreetMap/CityGML 建筑）如果要接**，py3dtilers 是现成转换链；自有城市网格则自写"网格分块 + 每块 gltfpack 优化 + 增量下发"更贴合（V1 设计判断）。

### 9. 写实/摄影测量 → 低多边形的实战工作流（佐证）

- 80.lv 案例（V1）：RealityCapture 重建 → QE 简化 → 手动/Instant Meshes 重拓扑 → 烘焙贴图。
- StraySpark Studio 2026 教程（V1，含自动化脚本思路）：Blender 内 Bisect 切地、merge by distance、去浮游 → **Instant Meshes 或 QuadriFlow 后端重拓扑（失败自动降级 Voxel+QuadriFlow→Decimate）** → selected-to-active 烘焙 → LOD → 导出。该流程几乎可以直接抄成 bpy 脚本。
- Vy（vylamart.com）案例（V1）：Houdini VDB remesh/smooth 清理扫描件（对应 Blender 体素重构 remesh）。
- Gnomon/Trimurti 案例（V1）：扫描→ZBrush 清理→烘焙 BaseColor/Normal（对应 Blender BakeNexus 路线）。
- 结论：管线里"写实源"环节 = Open3D 清理 → Instant Meshes 重拓扑 → bpy 烘焙 → glTF Transform 压缩，各步都有开源件。

### 10. 自动平面化 / 硬边 / 统一比例与轴向

- 平面化与硬边：Blender `shade flat`/按角度 `shade smooth`、bpy 脚本批量设置 `use_auto_smooth` 等价属性；简化后硬边保留由 meshoptimizer `SimplifyPermissive` 支持（V1）。
- 统一比例/轴向：**自写校准脚本**——每包测量代表物体（如门 ≈2m、车 ≈4.5m）反推缩放系数 + 重定向 -Y 前/+Z 上（glTF 标准），glTF Transform 或 bpy 均可改节点变换。无现成通吃工具，但规则化后可全自动（V1 设计）。
- 原点规范化：trimesh/bpy 按包围盒底面中心置原点，纯脚本。

---

## 第三部分：设计的自动加工流程（结论）

**目标**：任意来源（Kenney/Quaternius/KayKit/Poly Pizza/写实扫描/商业 Synty）→ 统一为"现实比例、风格化低多边形、统一材质色彩光影、街道视角辨识度"的 GLB/KTX2 资源。

```
[1 采集层] 各来源下载/API 抓取（Poly Pizza API、Poly Haven API、Flockbay 镜像、3dassets.dev manifest）
      │ 记录元数据：来源 URL、许可、署名 → assets.yaml 清单
[2 归一化] Blender headless（bpy 脚本）：
      FBX/OBJ/Blend → GLB；统一轴向(+Y 上)、单位(米)、原点(底面中心)
      IF C 来源是 IFC：IfcConvert 先行
[3 清洗] bpy：merge by distance、删浮游、补洞；(写实源) Open3D 清理
[4 拓扑] 写实源：Instant Meshes CLI 按目标面数重拓扑（备选 Decimate）
[5 风格化] ★自写：调色板映射（源色 → WorldSandbox 调色板，CIELAB 最近邻）
      + bpy 重烘到单张 1024 图集（xatlas 打包 UV）；低模源仅做调色板换图
[6 碰撞] trimesh/V-HACD 出碰撞体；glTF 以 -col 命名子节点编码
[7 LOD] gltfpack -si 生成 L1/L2；实例树按距离切
[8 打包] glTF Transform：dedup/prune/weld/join + KTX2(etc1s) + meshopt 量化
[9 分块] 城市按网格 chunk 合并 supermesh → 每块再过 [8]；增量下发清单
[10 校验] 脚本核对面数/纹理尺寸/许可清单输出报告
```

- **成熟工具直接覆盖**（无需开发）：1（API/镜像）、2 的格式转换、3 的 bpy 基本操作、4、6、7、8、9 的 3D Tiles 备选。
- **必须自写脚本**：许可清单管理（无工具）、调色板映射与重烘（核心自研点）、原点/轴向/比例校准规则、语义去重哈希、chunk 合并与增量清单、校验报告。估计自研脚本总量 ~1,500–2,500 行 Python/TS，2–3 人周。
- **许可红线**：玩家二创与再分发只允许 CC0 来源（Kenney/Quaternius CC0 包/KayKit/Poly Pizza CC0 子集/ambientCG/Poly Haven）；CC-BY(Poly Pizza/UAL 免费 GitHub 版)进游戏须署名墙；QAL 包不外发源文件；Synty 仅官方内置内容且避免落入"Metaverse 定制授权"条款；ShareTextures 禁止二次分发，仅游戏内引用。

---

## 附：本篇主要证据链接

- Free-Game-Dev-Assets 核验目录（逐条目许可+证据）：https://tmhsdigital.github.io/Free-Game-Dev-Assets/category/3d/
- Kenney：https://kenney.nl/assets ；Flockbay Kenney 镜像：https://flockbay.com/assets/
- Quaternius 许可：https://quaternius.com/license.html ；UAL 免费版：https://github.com/J-Ponzo/gltf-universal-animation-library
- KayKit：https://github.com/kaykit-game-assets ；https://kaylousberg.itch.io/
- Poly Pizza：https://poly.pizza/docs/api/v1.1 ；许可分析：https://github.com/eddiebelaval/sands-of-the-restless/blob/main/ASSETS-SOURCING.md
- ambientCG 许可：https://docs.ambientcg.com/license/ ；Poly Haven API：https://polyhaven.com/my/our-api
- Synty EULA/FAQ：https://syntystore.com/pages/one-time-purchase-licence ；https://syntystore.com/community/faq
- VRM 公共许可：https://vrm.dev/licenses/1.0/pdf/en.pdf ；Mixamo FAQ：https://helpx.adobe.com/ae_en/creative-cloud/faq/mixamo-faq.html
- glTF Transform：https://github.com/donmccurdy/glTF-Transform ；meshoptimizer v1.0：https://meshoptimizer.org/v1 ；Draco：https://github.com/google/draco ；Basis Universal：https://github.com/BinomialLLC/basis_universal
- PyMeshLab（GPL）：https://github.com/cnr-isti-vclab/pymeshlab ；trimesh（MIT）：https://github.com/mikedh/trimesh ；Open3D（MIT）：https://www.open3d.org/
- Instant Meshes（BSD-3）：https://igl.ethz.ch/projects/instant-meshes/ ；IfcOpenShell（LGPL/GPL）：https://docs.ifcopenshell.org/introduction.html
- V-HACD：https://github.com/kmammou/v-hacd
- py3dtiles（Apache-2.0）：https://gitlab.com/py3dtiles/py3dtiles/ ；py3dtilers：https://github.com/CesiumTool/py3dtilers ；3d-tiles-tools：https://www.npmjs.com/package/3d-tiles-tools
- Blender 批处理：OptiFlow https://github.com/gchibeni/OptiFlow ；BakeNexus https://github.com/lastraindrop/baketool
- 写实→低模流程：https://www.strayspark.studio/blog/photogrammetry-scan-to-game-ready-prop-blender-2026 ；https://80.lv/articles/danny/
