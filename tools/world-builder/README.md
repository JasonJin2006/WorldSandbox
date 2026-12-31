# 旺角离线构建工具

本目录服务于正式工程的旺角样板区。bake-hk-mongkok.mjs 对应 package.json 中的 bake:mongkok，bake-hk-mongkok-osm.mjs 处理 OSM 数据。两者都引用 .cache/11-NW-14C，清理时保留该输入及查询快照。运行前核对输出路径，避免重写正式样板。

荷兰样本的转换与 Blender 生产脚本另见[世界生产管线](../../design/WORLD_PIPELINE.md)。

### 旺角平地预览的墙脚修补

在 Blender 输出以后从根目录运行 `python tools/world-builder/ground-mongkok.py`（NumPy、SciPy）。保留 `.cache/hk-mongkok-pack` 的源清单与 raw.bin；地区原点、排序或精修墙脚不匹配时中断。生成独立的 `mongkok_foundations.bin` 和按源 ID 的 `mongkok-grounding.json`。本快照只对最低点介于 -0.02 和 2 m 的对象，沿最低点附近 8 cm 内的竖墙底边补到 -0.14 m，避免误封高架与裙楼。不能替代香港真实 DTM、建筑分部关系或逐门槛检查。构建后用 `python tools/test-street-polish.py` 拍摄旺角墙脚和阿姆斯特丹汽车；前图留作基线。

## 旺角街道重建与双精度包

需要 NumPy、SciPy、Shapely 2.1+ 及原有 .cache/11-NW-14C、.cache/hk-mongkok-pack、.cache/mongkok_overpass.json。保留原始精修文件和 OSM 来源。先将 WS_HK_STAGING 环境变量指向 tools/world-builder/.cache/hk-index-v1 的绝对路径，用 Blender 5.2.2 后台执行 blender_hk_mongkok.py；**不设变量会写正式模型，不用于索引重建**。暂存三份二进制必须与正式包逐字节一致。根目录依次运行：

```powershell
python tools/world-builder/ground-mongkok.py
python tools/world-builder/hk_streets.py
python tools/world-builder/hk_paving.py
python tools/world-builder/hk_tiles.py
python tools/world-builder/test_hk_pack.py
pnpm build
python tools/test-hk-streets.py
python tools/test-mongkok-scale.py
```

道路依赖同一版 OSM 快照和原顺序。`domains.json` 是源对象剖面与面索引，非可直接发布的玩家建造域；`paving.json` 保留道路 ID、类型属性、推断宽度、过街降坡和候选门口。来源：香港地政总署 3D Spatial Data 11-NW-14C；© OpenStreetMap contributors，ODbL 1.0。道路加工与楼体许可分别复核，不将无明确权限的混合包外发。新增内容和限制见 docs/MONGKOK_STREET_ACCEPTANCE.md。
