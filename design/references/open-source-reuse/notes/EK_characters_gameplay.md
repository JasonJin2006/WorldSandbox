# 方向 E + K 调研笔记：人物/动画/交互 与 首版轻量玩法

> 调研日期：2026-12-31。调研代理：WorldSandbox 全流程开源技术复用调研（角色与玩法）。
> 证据等级定义：V0 = 仅线索（搜索摘要/二手转述）；V1 = 已读官方文档或许可页；V2 = 已检查源码/许可原文。
> 核心问题：基础模型、动画、服饰能否**合法地随游戏客户端下发**；玩家能否二次创作。

---

## 结论速览（TL;DR）

1. **推荐主路线：VRM + VRMA + @pixiv/three-vrm**。VRM 是基于 glTF2.0 的开放人形形象格式（MIT 参考实现），`@pixiv/three-vrm`（MIT）在浏览器加载 VRM0/VRM1 成熟可用，`@pixiv/three-vrm-animation` 加载 VRMA 动画（同一 GLTFLoader）。VRM 文件内嵌 per-model 许可元数据（VRM Public License），天然支持"玩家上传自己的形象 + 服务端校验许可"的二次创作模式。**模型/动画/服饰文件随客户端下发在许可上整体可行，但必须逐素材核对来源许可**。
2. **安全可下发的 CC0/MIT 素材池已找到**：KayKit/Kenney/Quaternius 角色（CC0）、Microsoft Rocketbox 115 个已绑定角色（MIT，且有现成 three.js glTF 转换包 rocketbox-threejs）、Polygonal Mind 100Avatars（CC0，待核实）、ToxSam Grifters Squaddies（CC0）。这些**可以合法地打包进客户端并再分发**。
3. **Mixamo 可用于游戏（royalty-free），但"严禁脱离 End Use 单独分发内容文件"**——嵌入游戏客户端属于 End Use，随游戏下发动画是可行且常见的做法；**不能**把动画文件单独打包提供下载。VRoid Studio 导出的模型可商用（含游戏），pixiv 预设件非 CC0 但许可宽松；禁止用 VRoid 素材做"生成/输出 3D 模型的工具"。
4. **Ready Player Me 已于 2026-01-31 停止服务**（Netflix 收购后关停），从候选中移除。其动画库许可仅限"配 Ready Player Me 形象使用"，也不可用。
5. **角色控制器**：`yomotsu/meshwalk`（轻量、API 完整、第三人称相机避障）与 `norio/vrm-game-starter`（VRM+three-mesh-bvh 无物理引擎，MIT）是最佳起点。
6. **50 人同屏**：骨骼动画烘焙到纹理（VAT）方案已有 three.js 生态实现（three-vat、threeforge 的 bakeAnimationTexture、three.js 官方 webgpu_compute_army PR）。近景用真 SkinnedMesh、远景用 VAT 实例化是首版可行架构。
7. **首版轻量玩法推荐（见文末对比）**：① 地标打卡+合影相册（Boris Bikes 已验证完整闭环，MIT）→ ② 多人骑行/集合漫游（boris-bikes 共享世界 + Colyseus 房间）→ ③ 拾取寻宝（Colyseus 官方示例房间逻辑可复用）。

---

# 任务 A（方向 E）：人物、动画与玩家交互

## A1. VRM 生态（推荐主路线）

### A1.1 VRM 0 / VRM 1.0 规范（VRM Consortium）

- **官方链接**：https://vrm.dev/ 、规范仓库 https://github.com/vrm-c/vrm-specification 、 consortium https://vrm-consortium.org/en/
- **解决的问题**：统一的人形 3D avatar 文件格式（基于 glTF2.0），跨应用携带形象、表情（blendshape）、骨骼归一化（humanoid）、弹簧骨骼（服饰/头发摆动）、注视。
- **技术栈**：glTF2.0 扩展；参考实现 UniVRM（C#/Unity，开源）。
- **许可**：**格式本身"can be freely used by anyone"**（VRM Consortium 官网原文）。VRM 1.0 规范要求 meta 字段内嵌许可文档 URL 与许可设置（https://github.com/vrm-c/vrm-specification/blob/master/specification/VRMC_vrm-1.0/meta.md ）。
- **关键点：VRM Public License 1.0**（https://vrm.dev/licenses/1.0/pdf/en.pdf ）是**面向每个模型的"许可设置"框架**：许可人可在 License Settings 中逐项勾选是否允许：A. 再分发模型数据（Redistribute）；B. 作为 Avatar 使用；C. 制作派生数据；D. 再分发改编数据；E. 其他。**这意味着"能否随客户端下发某 VRM"是逐模型可机读的**——非常适合 WorldSandbox 实现"玩家上传形象 + 服务端读取 meta 校验再分发权"的流程。
- **VRMA（VRM Animation）**：https://vrm.dev/en/vrma/ ——"同一个 VRM 动画文件可以用于任何 VRM 文件"，glTF 格式、跨平台；动画不绑定具体模型骨骼（humanoid 归一化骨骼）。**这正是"统一骨架+动画库复用"诉求的官方答案**。
- **接入方式**：客户端用 @pixiv/three-vrm 加载 .vrm；用 @pixiv/three-vrm-animation 加载 .vrma。
- **接入难度**：低-中（glTF 生态内，无新依赖类型）。
- **节省工作量**：★★★★★（免自建人物规格/表情系统/许可元数据）。
- **局限**：VRM 面向"角色化/anime"风格，写实低模要靠自定义 VRM 制作；VRMA 对表情/非 humanoid 部分支持有限（见 A1.2）。
- **证据等级**：V1（已读 consortium 官网、VPL 1.0 PDF 文本、meta 规范页、vrma 文档页）。

### A1.2 @pixiv/three-vrm（浏览器加载 VRM 的标准库）

- **官方链接**：https://github.com/pixiv/three-vrm ；文档 https://pixiv.github.io/three-vrm/docs/modules/three-vrm
- **解决的问题**：在 three.js 中加载/渲染 VRM0.x 与 VRM1.0（MToon 卡通着色、表情、lookAt、弹簧骨骼、VRMA 播放）。
- **技术栈**：TypeScript，three.js 生态，npm 包 `@pixiv/three-vrm`、`@pixiv/three-vrm-animation`。
- **许可**：**MIT**（GitHub LICENSE 段，已读）。
- **成熟度**：npm 129 个版本、77 个依赖包；v3 起**支持 WebGPURenderer**（MToonNodeMaterial，需 three r174+）；活跃维护中。Webaverse 等项目曾 fork 使用。
- **接入方式**：`GLTFLoader` + `VRMLoaderPlugin`；VRMA 用 `VRMAnimationLoaderPlugin`，共用同一个 GLTFLoader。
- **接入难度**：低（有官方示例与 starter 模板，见 A4.2）。
- **节省工作量**：★★★★★（自研等价加载器约 2-4 人月）。
- **局限**：VRMA 侧重 humanoid 骨骼动画；MToonNodeMaterial 的 WebGPU 兼容相对新；需要为 VRM 模型自配动画资产（见 A5/A6 动捕源）。
- **证据等级**：V1（已读 GitHub README/LICENSE、npm 版本页、官方 docs）。

### A1.3 VRoid Studio 与其导出模型的许可（重点核实项）

- **官方链接**：https://vroid.com/en/studio/guidelines （2023-12-21 版，已全文读取）；利用条件设定 FAQ：https://vroid.pixiv.help/hc/en-us/articles/360012475013
- **解决的问题**：免费可视化捏人（发型/服饰/体型），导出 VRM。
- **许可要点（V1，原文已读）**：
  - pixiv 提供的所有内容（基础模型、服装/发型预设、贴图）**不是 CC0**，pixiv 保留版权，但按 VRoid Studio 条款**授予宽泛使用许可**。
  - **无特殊条款时：任何个人或公司可将 VRoid 预设件（模型、服装、饰品）用于商业用途，包括游戏**。官方示例原文明确列出"games, applications, software, collections of materials, websites, icons for SNS"。
  - 可以在 VRoid Studio 之外编辑导出的模型；可以出售修改后的预设件衍生品。
  - **限制 1**：部分素材带"特殊条款"（页面有标注），须逐项遵守；官方示例模型 VRoidPreset A/B/C 另有条件（https://vroid.pixiv.help/hc/en-us/articles/4402394424089 ）。
  - **限制 2（对 WorldSandbox 关键）**：**不得制作"能生成/输出由 VRoid 网格与贴图变形组合而成的 3D 模型/形象/物品"的应用**，除非另获 pixiv 许可。即：**我们可以在游戏里直接使用 VRoid 制作的形象文件；但不能做一个"在 WorldSandbox 内用 VRoid 素材自动生成新人物"的捏人工具**。玩家"上传自己用 VRoid Studio 做的 VRM"不在此限制内。
  - 模型内嵌的再分发/改变许可是**模型登记者逐模型设置**的（VRM0.x 用 `allowedUserName / violentUsage / sexualUsage / commercialUssage` 等字段；VRM1 用 meta License Settings，含 CC 选项）。
- **结论**：**官方/自制的 VRoid 导出模型随游戏客户端下发 = 允许（前提：所用预设件无特殊条款标注）**；玩家自创模型由玩家持有版权、通过 VRM meta 声明许可。
- **接入难度**：低（美术用 VRoid Studio 制作风格化人物，零建模代码成本）。
- **节省工作量**：★★★★★（人物+服饰制作外包费数千至数万；VRoid 免费产出风格化低模形象）。
- **局限**：VRoid 默认风格偏"动画/卡通"，与"现实比例风格化低多边形"需在体型/材质上校准；生成式工具限制如上。
- **证据等级**：V1（官方 guidelines 全文 + FAQ 页）。

### A1.4 社区开源 VRM 角色（可直接随客户端下发）

| 名称 | 链接 | 许可 | 数量/形态 | 证据 |
|---|---|---|---|---|
| Polygonal Mind 100Avatars | https://github.com/PolygonalMind/100Avatars | CC0（Shapeweld 目录标注 CC0；**README 附带"不得未经大改直接转售"的请求**——待核实仓库 LICENSE 文件原文） | ~100 个，Mixamo 绑定+viseme，低多边形 | V1（已读 README 全文；license 文件待核） |
| ToxSam open-source-avatars / Grifters Squaddies | https://github.com/ToxSam/open-source-avatars | CC0（约 800 个变体/20 个身体） | VRM 注册目录 opensourceavatars.com | V0（README 摘要） |
| Microsoft Rocketbox → VRM/glTF | 见 A3.4 | MIT | 115 个写实人物 | V1 |
| VTubeMe 免费 VRM | https://vtubeme.com/free-vrm-avatars | CC BY 4.0（需署名） | 4 个写实 + 链接 300 个 CC0 | V0 |
| pixiv VRoid 官方示例 | https://vroid.pixiv.help/hc/en-us/articles/4402394424089-VRoidPreset-A-B-C | 有各自使用条件 | 11 个 anime 示例（Shapeweld 标注 CC0，**与 pixiv 条件矛盾，待核实**） | V0 |

- **注意**：Shapeweld（https://shapeweld.com/free-vrm-models ）是一个把 CC0/MIT VRM 聚合可下载的目录站（含 KayKit/Quaternius 转 VRM 版），可作素材集散地，但**逐个回源核实许可**后再打包。
- **VRMA 现成动作**：tk256ailab/vrm-viewer（https://github.com/tk256ailab/vrm-viewer ）自带 11 个 VRMA 示例动作，**含鼓掌（Clapping）、挥手告别（Goodbye）、跳跃、环视**——正好覆盖"打招呼/表情/鼓掌"首版需求（该仓库动作文件本身的许可**待核实**）；Kirakun0328/text-to-vrma 可文本生成 VRMA（Web 应用，许可待核实）。更稳妥的正式来源是 Mixamo 动作转 VRMA（Blender VRM add-on 支持烘焙导出 VRMA）。
- **证据等级**：见各行。

## A2. Mixamo（动画库主力）

- **官方链接**：https://www.mixamo.com ；FAQ/条款：https://helpx.adobe.com/mixamo/help/using-mixamo-terms.html （本次抓取返回空，依据 Adobe FAQ 内容的多方转述）
- **解决的问题**：免费自动绑定（上传任意人形网格自动 rig）+ 数百个人形动画（走/跑/跳/挥手/鼓掌/跳舞/骑车姿态等），支持 FBX 下载与"无皮肤（without skin）"选项以便改绑。
- **许可（V1，多方一致的 Adobe FAQ 原文转述）**：
  - "Characters and animations can be used royalty free in personal, commercial and non-profit projects"，Adobe 官方示例包含 **video games**（https://geturna.com/en/guides/mixamo-blender 、https://starterloot.com/guides/mixamo-vs-accurig-for-rigging-game-characters/ ，均注明核对日期 2026-12）。
  - **关键限制**：Adobe 条款 "under no circumstances can you distribute the Content Files on a stand-alone basis, outside of the End Use"（https://news.sulat.com/2026/12/29/opengame-character-database/ 引用原文）——**动画文件不能作为独立文件再分发/单独下载**；嵌入游戏客户端（End Use）是允许的。**含义**：WorldSandbox 把 Mixamo 动画烘焙进随游戏下发的资源包 = 属于 End Use，可行；但**不能**做一个"动画文件下载页/素材站"。
  - 仅 Adobe ID 登录即可免费使用（不支持 Enterprise/Federated ID）。
- **与 Blender 工作流**：FBX 下载 → Blender 内置 FBX 导入；改绑用免费 Blender 插件 Rokoko（见 A5）或 Mixaify（Rigify 专用）。CMU 等 BVH 也可经 Blender 导 Mixamo 骨架。
- **接入方式**：美术侧一次性把 Mixamo 动画重定向/烘焙到统一骨骼（如 VRM humanoid 骨架），导出 GLB 内嵌或 VRMA，随客户端下发。
- **接入难度**：低（业界最成熟路径）。
- **节省工作量**：★★★★★（相当于免费获得专业动捕动画库）。
- **局限**：自动绑定仅限双足人形；重表情/手指动画需手工；文件"不可单独分发"限制需写入内部素材规范。
- **证据等级**：V1（许可条款经多个 2026 年核对过的二手源交叉验证；Adobe 官方页抓取失败，**最终以官方 FAQ 原文复核为'待核实'建议项**）。

## A3. MakeHuman / MPFB2 / Ready Player Me

### A3.1 MakeHuman

- **官方链接**：https://github.com/makehumancommunity/makehuman/blob/master/LICENSE.md （已读）
- **解决的问题**：参数化生成写实人体（体型/年龄/种族），导出网格。
- **许可**：**代码 AGPL；捆绑资产（base mesh、targets、贴图、衣服 MHCLO、姿势）= CC0 1.0**。官方 LICENSE.md 原文："As the assets have been released under CC0, there is no limitation on what you can do with this combined output."——**生成的人物网格可商用、可随游戏下发、可再分发（含修改版）**。
- **接入难度**：中（导出为人形网格后仍需绑定+动画；写实风格与低多边形美术方向需减面）。
- **节省工作量**：★★★（做 NPC 群众或写实玩家底模有用）。
- **局限**：写实默认风格、面数偏高；衣服系统较老。
- **证据等级**：V1（许可原文已读）。

### A3.2 MPFB2（Blender 内的 MakeHuman）

- **官方链接**：https://extensions.blender.org/add-ons/mpfb/ ；https://github.com/makehumancommunity/mpfb2
- **解决的问题**：在 Blender 内参数化生成人体并直接绑定（含 Rigify 兼容），省去导出往返。
- **许可**：**代码 GPLv3**（Blender 扩展平台标注，已读）；**核心资产 CC0**（MakeHuman FAQ/许可证，二手转述 V0）。**注意**：GPv3 代码意味着**不要把 MPFB2 代码打进客户端**；只用它离线生成模型，产出模型（基于 CC0 资产）归我们自由使用。当前版本 2.0.18（2026-10），需 Blender 4.2+。
- **证据等级**：V1（Blender 平台许可页）/ V0（资产 CC0）。

### A3.3 Ready Player Me —— ❌ 已停止服务

- **官方链接**：https://readyplayer.me
- **事实**：Netflix 于 2025-12-19 收购（TechCrunch：https://techcrunch.com/2025/12/19/netflix-acquires-gaming-avatar-maker-ready-player-me/ ，V1 已读新闻页）；**独立服务（含 PlayerZero 头像生成器）于 2026-01-31 关停**（Variety/新闻多方确认）；GitHub 官方 SDK 已归档。
- **许可面（供存档参考）**：其 animation-library LICENSE.md 原文："The Animations are licensed for use with Ready Player Me Avatars"，用于其他角色"prohibited"（https://github.com/readyplayerme/animation-library/blob/master/LICENSE.md ，V1）。GLB 经 models.readyplayer.me URL 下发的模式本已不适合自托管。
- **结论**：**从技术选型中移除**。若需要"自拍生成头像"替代，VRM 生态（如 VRoid/VRMA 路线）是当前社区共识替代方向。
- **证据等级**：V1（两则主流新闻+许可原文）。

## A4. 开源模块化角色系统（低多边形美术方向最契合）

### A4.1 KayKit Character Packs（Kay Lousberg）

- **官方链接**：https://kaylousberg.com （KayKit Complete Collection）/ itch.io 页面
- **解决的问题**：风格化低多边形角色（Adventurers/Skeletons/等），**模块化**：同一骨架下的身体+可换装配件（背包/武器/帽），带动画集（walk/run/jump/attack…）。
- **许可**：**CC0 1.0**（聚合仓库 series-ai/jam-ready-assets 将 Kay Lousberg 22 个包全部标 CC0-1.0，V0；KayKit 官网 FAQ 长期声明 CC0——**建议逐包在官网核对'待核实'**）。
- **形态**：GLB/gltf，开箱即用 three.js。
- **接入方式**：直接随客户端下发；Shapeweld 提供 KayKit 9 个 chibi 角色的 VRM 转换版（CC0）。
- **节省工作量**：★★★★。
- **局限**：chibi（Q 版比例）与"现实比例"美术目标有偏差，可作 NPC/装饰或缩放改造。
- **证据等级**：V0-V1。

### A4.2 Kenney characters

- **官方链接**：https://kenney.nl
- **许可**：**CC0**（全站资产，"Kenney 241 packs CC0-1.0"聚合标注 + 官方长期政策；V1 通用认知，逐包核对成本低）。
- **相关包**：Animated Characters Protagonists（滑板少年/赛博等，带动画）、Mini Characters（**Female A 单个 GLB 内嵌 32 个动作、280KB**——"小体积+全动画随客户端下发"的理想样本）、Blocky Characters。
- **节省工作量**：★★★★。**局限**：块状风格；动作基础。
- **证据等级**：V1（Cinevva 评测实测 + 官方政策）。

### A4.3 Quaternius characters

- **官方链接**：https://quaternius.com/faq.html （已读 FAQ）
- **许可**：**"each kit uses either CC0 or the QAL License"，QAL 仅禁止直接转售资产本身**（FAQ 原文）——游戏内使用与随客户端下发均允许（嵌入=非转售资产本体；**稳妥起见优先选 CC0 标注的包**）。
- **相关包**：Universal Animation Library / Animated Humans 等（五动作 idle/walk/jog/sprint/backflip 实测 CC0，V1）。
- **节省工作量**：★★★★。**局限**：风格化低模、需要统一骨骼做换装。
- **证据等级**：V1（官方 FAQ 原文）。

### A4.4 Microsoft Rocketbox（写实全绑定 115 人，MIT）★ 重要发现

- **官方链接（转换版）**：https://github.com/ch-bas/rocketbox-threejs （MIT，npm: rocketbox-threejs）
- **解决的问题**：115 个**完全绑定（含面部 blendshape）+ 纹理可混搭（ Modular：换贴图=换外观）**的写实低模人物；微软 2020 开源，原 FBX 约 10GB，该项目已转成优化 glTF + three.js loader（LOD、表情、共享动画），115 个全部转换通过，有在线 demo。
- **许可**：**MIT**（原库 2020 开源为 MIT，"free for research and academic purposes"表述之后被 MIT 覆盖；ch-bas 转换库 README 明示 MIT）。
- **含义**：**写实路线下"统一骨架+共享动画+贴图换装"的最完整合法底座**，且明确可随客户端再分发（保留 MIT 声明）。 rocketbox-threejs 还带道具挂手（phone/cup/newspaper）API。
- **接入难度**：低（npm 包+glb）。**节省工作量**：★★★★★。
- **局限**：写实风偏研究用途；面数中等；动画需另配（Mixamo/CMU）。
- **证据等级**：V1（README/npm 已读；原库 MIT 许可**建议下载包内核对 LICENSE 原文——待核实**）。

### A4.5 其他 GitHub 模块化换装系统

- **jam-ready-assets**（https://github.com/series-ai/jam-ready-assets ）：CC0 资产聚合索引（Kenney 241 包/KayKit 22 包/Isa Lousberg），便于批量合规拉取。V0。
- **ToxSam Grifters Squaddies**（CC0，~800 变体）与 Polygonal Mind 100Avatars：见 A1.4。
- 自建"模块化换装"参考：Rocketbox 的贴图混搭机制（texture atlas per body part）是可直接借鉴的换装实现模式。
- **结论**：**首版换装系统建议 = VRM humanoid 统一骨架 + 服饰作为骨骼附着 mesh/skinned mesh + VRoid/KayKit 配件**；Rocketbox 供写实 NPC。

## A5. 动画重定向与自动绑定（Blender 开源方案）

| 工具 | 许可 | 作用 | 证据 |
|---|---|---|---|
| **Rigify** | Blender 内置（GPLv2+，随 Blender） | 生成控制骨架（metarig）；**本身无重定向器**，需配 Mixaify（Rigify 专用、开源）等 | V1（多源一致） |
| **Rokoko Blender add-on** | **免费**（官方插件，retarget 面板：源/目标骨架→Build Bone List→重定向；可选 Mixamo/Unreal/Rigify 骨骼名预设） | BVH/FBX mocap → 自有骨架 | V1（官方文档 https://support.rokoko.com/hc/en-us/articles/4410463481489 已读摘要） |
| **Auto-Rig Pro** | **付费闭源**（非开源；Superhive 售价约 $40） | 自动绑定+Remap 重定向（内置 Mixamo 骨骼名预设） | V1 |
| **Blender VRM add-on**（vrm-c/VRM_Addon_for_Blender 等） | 开源（MIT/GPL 视版本，待核实） | VRM 导入导出、VRMA 烘焙 | V0 |
| **Diffeomorphic retarget_bvh** | 开源 | BVH → Blender 骨架重定向，wiki 维护 BVH 来源清单 | V0 |

- **成本**：Rokoko 免费版足以完成 Mixamo/CMU → VRM 骨架重定向；Auto-Rig Pro 仅在批量生产效率不足时考虑。
- **工作流建议**：CMU/Mixamo → Blender（Rokoko 重定向到统一 VRM humanoid 骨架）→ 导出 GLB 动画 clip 或 VRMA → 随客户端下发。
- **证据等级**：V1。

## A6. 开放动捕数据库（表情/挥手/鼓掌/跳舞的现成来源）

### A6.1 CMU Graphics Lab Motion Capture Database

- **官方链接**：http://mocap.cs.cmu.edu （已读首页与 FAQ）
- **规模**：2,605 段动捕（BVH 转换版由 cgspeed 提供，2,552 clips），含 walking/running/dancing/waving/clapping/日常动作大类。
- **许可（V1 原文）**：主页："This dataset of motions is free for all uses… You may include this data in commercially-sold products, **but you may not resell this data directly, even in converted form**." FAQ："The motion capture data may be copied, modified, or **redistributed without permission**."（FAQ 允许再分发，主页禁止"直接转卖数据"——组合解读：**可修改后嵌入游戏随客户端下发；不可单独出售该数据集**）。
- **接入**：BVH → Blender → 重定向 → GLB/VRMA。
- **节省工作量**：★★★★★（150+ 类动作免费）。**局限**：原始数据噪声大需清理；动作偏"研究感"，需美术润色。
- **证据等级**：V1（官网原文）。

### A6.2 其他开放动捕源

- **HDM05**（https://audiolabs-erlangen.com ，~1,500 clips，70 类动作）：面向研究免费，**商用许可待核实**。
- **SFU Mocap**（https://mocap.cs.sfu.ca/ ）：含舞蹈/转身 BVH/FBX，**许可待核实**（学术用途声明）。
- **Rokoko 免费动捕包**：263 clips+主题包（FBX、Mixamo 骨架含手指），邮箱注册即得；**许可条款待核实**（其免费包常限"Rokoko 生态使用"）。
- **结论**：**挥手/鼓掌/表情类首选 Mixamo + CMU**；跳舞用 CMU dance 类或 Mixamo dance。
- **证据等级**：V0-V1。

## A7. 骑自行车动画与载具控制

| 名称 | 链接 | 内容 | 许可 | 证据 |
|---|---|---|---|---|
| **Boris Bikes** | https://github.com/terminum-labs/boris-bikes | **完整的浏览器骑行游戏**：伦敦真实街道（OSM+Overture，ODbL）、407 个真实租赁点、骑行物理、共享多人世界、地标拍照相册、测试套件 | 代码 MIT（LICENSE 已读 credits 段）；地图数据 ODbL | V1（README 全文已读） |
| **sunbreak-downhill-3D-game** | https://github.com/Imirushik/sunbreak-downhill-3D-game | Three.js 程序化 BMX 速降：4 骑手、自行车物理、特技、2.3km 赛道，全代码生成无外部资产 | 待核实（未读 LICENSE） | V1（README） |
| **threejs-vehicles** | https://www.npmjs.com/package/threejs-vehicles | 程序化生成含**自行车**在内的载具族，低多边形、少量 draw call，可接 threejs-city 路网 | npm 页未载明——待核实 | V0 |
| **Sumonity-BicycleModel**（TUM） | https://github.com/TUM-VT/Sumonity-BicycleModel | 运动学自行车模型：转向动力学、踩踏/转向/倾斜全套动画、PID 路径跟随 | 研究用途（TUM）——**待核实**，作物理参考 | V1（README） |
| **fremorie/wind** | https://github.com/fremorie/wind | R3F 程序化骑行场景（shader 草树风动） | 待核实 | V0 |

- **动画来源**：骑行动作 Mixamo 有 cycling 姿态；CMU 有 cycling 类目；蒸汽朋克方案是程序化踩踏（Sumonity 的 pedal animation 逻辑可借鉴）。
- **证据等级**：见各行。

## A8. three.js 角色控制器开源实现（3-5 个实际仓库评价）

| 仓库 | 链接 | 许可 | 完成度评价 | 证据 |
|---|---|---|---|---|
| **yomotsu/meshwalk** ★推荐 | https://github.com/yomotsu/meshwalk/ | MIT（yomotsu 一贯许可；LICENSE 文件读取失败，**待核实**） | **高**：胶囊体角色控制器（斜坡限制/0.3m 自动上台阶/落地锁/跳跃弧）、移动平台、梯子攀爬、固定步长模拟、10+ 带注释示例、事件驱动动画切换、**第三人称相机（ThirdPersonCameraControls）基于 camera-controls，带球面扫掠避障（相当于 SpringArm）**、可选 recast-navigation 寻路。API 干净、无物理引擎依赖、文档极全 | V2（README 全文含 API 已读） |
| **norio/vrm-game-starter** ★推荐 | https://github.com/norio/vrm-game-starter/ | **MIT（LICENSE 原文已读，含 BVHEcctrl 来源署名）** | **高**：VRM0/1 加载+运行时拖拽换装、three-mesh-bvh 三角级碰撞、无物理引擎、WebGPU、walkable 角色开箱即用——与本项目技术栈（TS+Three+VRM）最贴合的起点模板 | V2（LICENSE+README 已读） |
| **Byongho96/three-game-controls** | https://github.com/Byongho96/three-game-controls | 待核实 | 中：轻量控制库（重力/碰撞/多输入），ThirdPersonControls 需世界网格+骨骼角色+动画；文档较简 | V0 |
| **m2-md/third-person-camera-rig-threejs** | https://github.com/m2-md/third-person-camera-rig-threejs | 待核实 | 中-高：生产级第三人称相机（球坐标+PointerLock+弹簧跟随+射线避障），仅相机部分，可与 meshwalk 拼装 | V0 |
| **2600th/Kinema** | https://github.com/2600th/Kinema | 待核实 | 高：浏览器第三人称玩法实验场（移动/交互/载具/收集品+关卡编辑器，TS+Three+Rapier）——**交互与载具参考实现** | V1（README） |

- **选型建议**：**meshwalk（控制器+相机避障）或 vrm-game-starter（VRM+BVH 碰撞）二选一起步**；如果用 Rapier 物理则参考 Kinema。楼梯/地形适配：meshwalk stepOffset/slopeLimit 开箱即用。
- **证据等级**：见各行。

## A9. 多人角色动画同步（Colyseus + three.js 实际案例）

| 仓库 | 链接 | 内容 | 许可 | 证据 |
|---|---|---|---|---|
| **smadrom/mmo-city** ★ | https://github.com/smadrom/mmo-city | **100 人浏览器 MMO**：Three.js 客户端 + Colyseus 服务端 + SQLite；可驾车、警察通缉系统、公寓。与 WorldSandbox 架构同构度最高的开源参照 | **MIT（README 明示 license: MIT）** | V1 |
| **Colyseus 官方示例** | https://github.com/colyseus/colyseus-examples | 官方多房间示例集（聊天/状态同步/房间机制），在线 demo examples.colyseus.dev | **MIT（README License 段已读）** | V2（README） |
| **Colyseus Learn/Open-Source Demos** | https://docs.colyseus.io/learn | 官方"每个 demo 均 MIT 可克隆"，Air Hockey（含 Three.js 客户端+客户端预测）、CollyStrike(FPS 预测+滞后补偿)、Fable of War(50 人单房间+视野裁剪，付费 demo 但模式可参考) | MIT | V1 |
| **KZ Climbing** | https://github.com/BabylonJSGames/BabylonJS-Platformer-Game-Prototype | Babylon+Colyseus 多人平台跳跃样板（服务端权威，文档好）——房间逻辑可移植 | 待核实 | V1 |
| **TankClash** | https://github.com/nalbam/TankClash | Three.js+Colyseus 服务端权威炮击对战 | 待核实 | V0 |

- **同步模式建议**：位置/朝向/动作状态走 Colyseus Schema（`Player { x,y,z,rotY,animState }`），客户端插值 + 远端动画状态机（meshwalk 事件名作 animState）；0.18 版内置客户端预测可后期启用。
- **证据等级**：见各行。

## A10. 大量角色同屏优化（实例化骨骼 / 动画烘焙贴图 VAT）

| 名称 | 链接 | 内容 | 许可 | 证据 |
|---|---|---|---|---|
| **three-vat** | https://www.npmjs.com/package/three-vat | 把 glTF AnimationClip 烘焙进 GPU 纹理，数百-数千实例化角色**零 CPU 动画、每材质 1 个 draw call**，WebGL 与 WebGPU 同源；demo 可拉到 500+ | 待核实（npm 页未见） | V1 |
| **threeforge 的 bakeAnimationTexture / AnimatedInstances** | https://github.com/tallslab/threeforge | 同 VAT 思路：每实例独立 clip/时间偏移/速度，无 mixer 无 CPU skeleton | 待核实 | V1 |
| **three.js 官方 webgpu_compute_army（PR #35954）** | https://github.com/mrdoob/three.js/pull/35954 | compute pass 放置/剔除/排序 + 烘焙骨矩阵贴图 + MeshoptSimplifier 三级 LOD，CPU 零逐兵工作——**官方背书的 50 人级做法范式** | MIT（three.js） | V1 |
| **agargaro/instanced-mesh** | https://github.com/agargaro/instanced-mesh | 增强 InstancedMesh（BVH 射线拾取/排序/LOD/皮肤化实例） | 待核实 | V0 |

- **建议架构**：近景（<30m）真 SkinnedMesh + AnimationMixer；中远景共享 VAT 实例化；50 人同屏 + 密集区 NPC 路人完全够用。VAT 需每个动画集一次烘焙，**动画必须与角色共用统一骨架**——再次强化"统一 humanoid 骨架"决策。
- **证据等级**：见各行。

## A11. 素材"能否随客户端合法下发"总判定表

| 素材 | 随客户端下发 | 玩家二次创作/上传 | 依据 |
|---|---|---|---|
| VRM 模型（官方自制/CC0/MIT 池） | ✅ | ✅（VRM meta 逐模型许可，服务端可机读校验） | VRM VPL1.0 + 各库许可 |
| VRoid Studio 导出模型 | ✅（无特殊条款预设件） | 玩家自制上传✅；**我方不能做"生成器"类工具** | VRoid Guidelines 原文 |
| Mixamo 动画 | ✅（嵌入 End Use） | ❌不可单独提供动画文件下载 | Adobe 条款原文 |
| CMU 动捕 | ✅（修改后嵌入；不可单独转卖数据） | ✅ | 官网原文 |
| KayKit/Kenney/Quaternius | ✅（CC0） | ✅ | 官方 FAQ/政策 |
| Rocketbox 115 人 | ✅（MIT，保留声明） | ✅ | MIT |
| HDM05/SFU/Rokoko 包 | ❓待核实 | ❓ | 未读到明确商用条款 |
| Ready Player Me 全系 | ❌（服务已关停+许可限定） | ❌ | 新闻+LICENSE 原文 |

---

# 任务 B（方向 K）：首版轻量玩法

## B1. 自行车骑行与朋友竞速

- **Boris Bikes**（https://github.com/terminum-labs/boris-bikes ，MIT，V1 已读全文）——**最接近 WorldSandbox 首版玩法的开源参照**：真实城市（伦敦 OSM 地图 ODbL）、真实租赁点取车、骑行控制（W 踩踏/Shift 冲刺/AD 转向/S 刹车/地图 M）、地标相册（photo album of London symbols）、金色铃铛收集、共享多人世界（Docker 自带 world 小服务 + src/together.js 前端部分）、真实光照天气、Jolt 物理与 meshoptimizer 全 MIT。**直接移植价值：骑行控制手感、地图打包（tools/zip.mjs 压缩地图数据）、多人共享世界服务、地标拍照系统。**注意：地图数据衍生品需遵守 ODbL 署名与 share-alike。
- **Colyseus 竞速房间逻辑**：官方 docs.colyseus.io/learn 的开放 demo（MIT）展示"服务端权威 + 每房间状态 + 预测回滚"，竞速只需加 `checkpointIndex/finishTime` 字段与排序。
- **sunbreak-downhill-3D-game**：纯代码生成的 BMX 速降（4 骑手、特技、天气特效）——竞速感参考，许可待核实。

## B2. 城市寻宝 / 地标打卡 / 合影 / 集合点

- **vincentchalamon/scavenger-hunt**（https://github.com/vincentchalamon/scavenger-hunt ）：Next.js+React Leaflet+OSM 的移动端寻宝（线索/挑战/收集关键词），逻辑可抄，许可待核实。V1。
- **moodle-mod_treasurehunt**（GPL，PHP/Moodle）：地理+QR 打卡的阶段/线索/乱序完成逻辑参考（非 JS 不可直接移植）。V1。
- **Boris Bikes 的"photo album + golden bells"**：打卡=到达地标触发拍摄位，照片存档进相册——**合影**可扩展为"多人同框拍照"：three.js `renderer.domElement.toDataURL` 截图 + Colyseus 广播集合点状态，无现成开源库但实现成本低（1-3 天）。
- **集合点**：mmocity 的公寓/社交点与 Boris Bikes 的停靠点（dock）逻辑可参考；Colyseus Schema 加 `meetupPoint` 消息即可。

## B3. Colyseus 官方示例与社区小游戏可复用房间逻辑

- **colyseus-examples**（MIT，V2）：join/create/rejoin/房间过滤/monitor 面板基础。
- **Colyseus 0.18**（https://colyseus.io/blog/colyseus-018-is-here/ ，V1）：内置客户端预测、请求/响应消息、Schema 5——**拾取/球类/竞速所需的权威+预测栈开箱即用**；Air Hockey demo 含 Three.js 客户端（官方开放 demo，MIT）。
- **mmo-city**（MIT）：玩家状态、载具搭乘、城市级 100 人房间划分的实战代码。
- **Savoria**（https://github.com/naticorrea-03/savoria ）：双人私密房间+服务端权威模拟+关卡=12 行配方——"轻量活动=数据定义"模式值得借鉴。V1。

## B4. 可交互座椅 / 物品拾取放置 / 地图标记

- **threejs-sittingfunction**（https://github.com/asharjahangir/threejs-sittingfunction ）：点击→寻路到座椅→自动入座动画的单文件实现（不活跃维护，作逻辑参考）。V1。
- **Kinema**（https://github.com/2600th/Kinema ）：浏览器第三人称的交互/收集品/载具 + 关卡编辑器——"交互点配置化"参考。V1。
- **地图标记共享目的地**：无直接命中现成开源实现（在真实地理 3D 上共享 waypoint 的场景少见）；建议自建：Colyseus 消息 `placeMarker(pos,label)` + 全员客户端渲染浮动标记（1-2 天）。VRoid/meshwalk 附带交互事件可直接驱动。
- **物品拾取放置**：three.js 官方示例（grab/drag）+ Kinema collectibles + Colyseus Schema `item { owner }` 权威转移，成本低。

## B5. 首版轻量活动推荐（1-3 个）

比较维度：开发成本 / 多人参与感 / 真实地理利用 / 展示效果。

| 候选 | 开发成本 | 多人参与感 | 真实地理利用 | 展示效果 | 依据/复用 |
|---|---|---|---|---|---|
| **① 地标打卡+合影相册（城市观光挑战赛）** | 低（截图+到达检测+相册 UI，1-2 周） | 中-高（合影必须多人同框；相册可分享） | **极高**（地标=真实地理数据天然产物） | 高（照片即传播素材） | Boris Bikes photo album 模式（MIT）；截图=three.js 原生 |
| **② 多人骑行漫游/环城竞速** | 中（骑行控制器+载具取还+计时房间，2-4 周） | 高（同行+竞速天然社交） | 极高（沿真实街道骑行） | 高（速度感+城市俯瞰） | Boris Bikes（MIT）+ Sumonity 物理 + Colyseus 竞速房间 |
| **③ 城市寻宝（藏宝点+拾取+关键词收集）** | 低-中（点位配置+拾取同步，1-2 周） | 中（可组队分头找） | 高（宝藏绑真实地标/历史文本） | 中-高 | scavenger-hunt 逻辑 + Colyseus item schema |
| （备选）表情舞会/集合点快闪 | 低 | 高 | 低 | 中（展示人物系统） | Mixamo/VRMA 动作直接复用 |

**最终推荐：首版做 ①+②**（打卡合影为主展示、骑行漫游为主活动，两者共享"真实地理 POI 配置+到达检测+集合点"基建），**③ 作为第二批**（与 ① 共享点位系统）。理由：①② 都以"真实地理"为核心卖点、开源参照（Boris Bikes MIT）覆盖了全部难点闭环、且与人物系统（骑行动画+挥手合影）自然联动。

---

## 附录：本次调研待核实清单

1. PolygonalMind/100Avatars 仓库 LICENSE 文件原文（README 有"不得直接转售"措辞，与 CC0 标注并存）。
2. Adobe Mixamo 官方 FAQ/条款页面（本次抓取失败，许可结论基于 2026-12 多个交叉核对过的二手源）。
3. KayKit 官网逐包 CC0 声明原文；Quaternius 各包 CC0/QAL 标注逐包核对。
4. rocketbox-threejs 发行包内 Rocketbox 原 MIT LICENSE 原文。
5. meshwalk LICENSE 文件（README 未含许可段；yomotsu 其他库均 MIT）。
6. sunbreak-downhill-3D-game、threejs-vehicles、HDM05、SFU Mocap、Rokoko 免费动捕包的许可条款。
7. tk256ailab/vrm-viewer 内置 VRMA 示例动作文件的许可（若采用其鼓掌/挥手动作）。
