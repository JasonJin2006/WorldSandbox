# 低模发型与头部遮罩

`styles.json` 为试戴通过的绑定姿态几何快照，正式构建不读取 experiments。保留原有六套 GLB，不改骨骼或材质。5 个本项目发型取自 man_casual、man_casual2、man_suit、woman_casual、woman_formal，沿用原模型授权。另有两款 [Quaternius Standard](https://quaternius.itch.io/universal-base-characters) 的 Female / Male 发型（CC0），八款来自 [Hair 01 CC0](https://static.makehumancommunity.org/assets/assetpacks/hair01.html)：Cortu 的 short_messy、straight_bangs、strawberry_cloud，Toigo 的 bob_inverted_bangs、bob_blunt，Rehmanpolanski 的 hair_bun_brown，Elvaerwyn 的 rev_fr_braidbun1，Culturalibre 的 hair_06。仅使用发型网格，部分已减面，无 MPFB2 运行依赖。

更新任何基模或发型后，从根目录运行 `node tools/world-builder/hair/bake.mjs`，随客户端分发 `apps/web/public/models/humans/hair/`。按六个基模 × 15 款生成二进制：四个 uint32（头部顶点数、发型坐标长度、内收记录长度、头部保留索引数），随后 float32 坐标及内收记录（顶点编号和 xyz），uint16 头部及头发索引。保留原头皮的蒙皮权重，头发单独绑定头骨。切换时复用缓存，不更改源几何。发型选择保存至本地和角色档案 avatar_meta_json，由服务端同步给同线角色与同住宅访客。

验收：工作台 → 外貌 → 切换发型、发色、性别和套装，检查正侧背、撤销/恢复、重进和随套装。检查待机、走、跑、挥手及第一人称，留意发际线、后脑和衣领。极端动作和长发与衣领的碰撞仍须人工复核。新服务端和共享 schema 需一起部署。
