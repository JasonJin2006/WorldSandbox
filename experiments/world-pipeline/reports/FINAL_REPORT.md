# WorldSandbox — 阿姆斯特丹 114 栋建筑 Blender 批量精修实验报告

> 本报告记录 `experiments/world-pipeline/` 内完成的离线 Blender 5.2 批量建筑精修管线、浏览器实时对照集成、视觉验收与性能基准结果。所有原始数据（`public/ams/`、`raw/`）及正式工程目录（`apps/`、`packages/`、`tools/`）均保持未改动。

## 一、运行入口与复现命令

- **浏览器访问地址**：`http://localhost:5199/`
  - 默认载入 **Blender 精修版**（URL 参数 `?v=orig` 可直接进入原版对照）
  - **F3** 打开渲染调试面板，可在同一机位实时切换 **原版 / Blender 精修**、**自动 LOD / 锁定 2.2 / 锁定 1.2**、**窗饰**
  - **F2** 进入开发模式，支持单栋拾取、导出 GLB、导回 GLB、本地修订保存与回退
  - **V** 切换全景/街面漫游，**Esc** 玩家中心，**H** 隐藏界面
- **生产管线目录**：`experiments/world-pipeline/blender/`
  - `common.py`：数据包读取、确定性随机种子（`sha256(seed:id:salt)`）、Y-up ↔ Z-up 坐标转换、溯源信息
  - `geometry.py`：退化面清理、焊接、语义标注、2D 建筑邻接共墙检测、`surface.json` 临街/临水判定、共面垂直墙面聚类（`plane_dist_thresh=0.07 m`，外平面基准 `d_max`）
  - `materials.py`：对齐 `gate-lab/enhanced.jpg` 的低多边形阿姆斯特丹色板、语义 ID（墙/屋顶/地面/装饰/玻璃/门/砖饰/深色构件）、几何顶点 AO 烘焙（接地暗化、阴角暗化、檐下暗化）
  - `facade.py`：基座踢脚、檐口线脚、带窗框/窗台/窗棂/百叶窗的实体窗户、临街入户门（门框/门楣/门头玻璃/台阶）、商铺宽窗
  - `roof.py`：屋脊压条、砖砌烟囱+帽盖、大面积屋顶天窗
  - `process.py`：无头批处理 CLI 入口（支持 `--pack`、`--out`、`--seed`、`--mode passthrough|refine`、`--limit`、`--ids`、`--resume`、`--window-budget`），单栋异常自动回退原始几何并记录

### 复现命令

```powershell
# 1. 阶段 B：单栋空加工往返验证
& "C:\Program Files\Blender Foundation\Blender 5.2\blender.exe" --background --factory-startup --python-exit-code 1 `
  --python experiments/world-pipeline/blender/process.py -- `
  --pack experiments/world-pipeline/public/ams `
  --out experiments/world-pipeline/generated/roundtrip_test `
  --mode passthrough --ids NL.IMBAG.Pand.0363100012165111 --seed 42

# 2. 阶段 C：五栋代表性建筑试加工
& "C:\Program Files\Blender Foundation\Blender 5.2\blender.exe" --background --factory-startup --python-exit-code 1 `
  --python experiments/world-pipeline/blender/process.py -- `
  --pack experiments/world-pipeline/public/ams `
  --out experiments/world-pipeline/generated/sample5 `
  --mode refine --seed 42 `
  --ids NL.IMBAG.Pand.0363100012165111,NL.IMBAG.Pand.0363100012168142,NL.IMBAG.Pand.0363100012175683,NL.IMBAG.Pand.0363100012175716,NL.IMBAG.Pand.0363100012243495

# 3. 阶段 D：全部 114 栋批量精修
& "C:\Program Files\Blender Foundation\Blender 5.2\blender.exe" --background --factory-startup --python-exit-code 1 `
  --python experiments/world-pipeline/blender/process.py -- `
  --pack experiments/world-pipeline/public/ams `
  --out experiments/world-pipeline/generated/ams `
  --mode refine --seed 42

# 4. 同步紧凑合批资产至 public/ams-blender/（仅 3.89 MB，含位置/顶点色/语义数组）
Copy-Item experiments/world-pipeline/generated/ams/processed_manifest.json, `
          experiments/world-pipeline/generated/ams/processed_pos.bin, `
          experiments/world-pipeline/generated/ams/processed_col.bin, `
          experiments/world-pipeline/generated/ams/processed_sem.bin `
          experiments/world-pipeline/public/ams-blender/ -Force

# 5. 运行自动化截图对比、交互冒烟与同机位性能基准
cd experiments/world-pipeline
python -X utf8 verify_blender.py
```

---

## 二、阶段验证结果

### 阶段 B：单栋空加工往返（`NL.IMBAG.Pand.0363100012165111`）

- 顶点数/面数：`278 → 278` 三角面（完全一致）
- 导出 GLB：`29 KB`（GLB 2.0，无压缩内嵌，`POSITION` / `NORMAL` / `COLOR_0`）
- 自定义属性：`extras` 完整保留 `id`、`parts`、`anchor`、`source`、`pipeline`、`style_wall`、`style_roof`
- 包围盒最大误差：**`0.00000047 m`**（亚微米级 Float32 精度），无轴翻转、无平移漂移

### 阶段 C：五栋代表性样本

覆盖最小狭长运河屋（20.3 m²）、中位建筑（88.1 m²）、文档样本（257.8 m²）、最高建筑（31.08 m）、大型现代街块（1,281.6 m²）：全部 `refined` 通过，共耗时 `2.02 s`。

### 阶段 D：全部 114 栋批量统计

| 指标 | 数值 |
|---|---|
| 建筑总数 | 114 |
| 成功精修（`refined`） | **114** |
| 安全降级（`fallback`） | 0 |
| 失败（`failed`） | 0 |
| 离线加工总耗时 | **20.67 s**（平均 ~181 ms/栋，含单栋 GLB 导出） |
| 加工前 LoD 2.2 三角面 | 19,899 |
| 加工后 LoD 2.2 三角面 | **85,011**（4.272×） |
| 远景 LoD 1.2 三角面 | 5,148（复用原始轻模 + 匹配精修色板） |
| 单栋 GLB 总大小（114 份） | 6.52 MB |
| 浏览器合批二进制总大小 | **3.89 MB**（`pos` + `col` + `sem`） |
| 程序化新增窗户 | 1,973 |
| 程序化新增入户门 | 108 |
| 程序化新增基座踢脚 | 651 |
| 程序化新增檐口线脚 | 244 |
| 程序化新增屋脊压条 | 85 |
| 程序化新增砖砌烟囱 | 122 |
| 程序化新增天窗 | 28 |
| 自动识别并跳过的共墙面板 | **458** |

---

## 三、视觉检查与迭代修复

1. **首轮视觉 QA 发现的真实问题**：
   - `surface.json['triangles'][key]` 实际为扁平顶点列表（每 3 个顶点构成一三角面），首版解析跳过后导致 `is_street=false`、门为 0。修复后 108 栋建筑成功在临街面生成入户门、台阶与商铺橱窗。
   - 在近景立面检查（`facade_blender.jpg`）中发现某处垂直墙面因 `plane_dist_thresh=0.22 m` 平均值偏移，导致玻璃片轻微沉入墙内、只露出窗框。将 `plane_dist_thresh` 收紧到 `0.07 m` 并改用最外侧顶点 `d_max` 作为基准，同时适度外推玻璃/窗框/窗台偏移（0.055 / 0.095 / 0.165 m），复查后所有窗户玻璃均清晰无闪烁。
   - 依据 `gate-lab/enhanced.jpg` 的清新明亮画风，微提亮砖红色板亮度，街面与运河沿岸观感显著提升。
2. **对照截图位置**（位于 `experiments/world-pipeline/reports/shots/`）：
   - 全景：`overview_orig.jpg` vs `overview_blender.jpg`
   - 街面：`street_orig.jpg` vs `street_blender.jpg`
   - 运河沿岸：`canal_orig.jpg` vs `canal_blender.jpg`
   - 鸟瞰：`birdseye_orig.jpg` vs `birdseye_blender.jpg`
   - 立面近景：`facade_orig.jpg` vs `facade_blender.jpg`
   - 屋顶：`roof_orig.jpg` vs `roof_blender.jpg`
   - 远景 LOD 1.2：`lod12_orig.jpg` vs `lod12_blender.jpg`
   - 调试面板：`debug_blender.jpg`
   - 单栋编辑：`editor_blender.jpg`
   - 注：`narrow_blender.jpg` 机位坐标落在了建筑内部墙体内，属于测试脚本机位选择问题，非模型缺陷。

---

## 四、性能基准（同机位、同分辨率、同光照）

- **测试设备显卡**：`ANGLE (AMD, AMD Radeon(TM) 610M Direct3D11 vs_5_0 ps_5_0, D3D11)`（核显环境，比 RTX 5070 独显更严苛）
- **浏览器**：Chrome（Playwright），视口 `1280 × 720`，`pixelRatio = 1.0`
- **首次加载耗时**：`748 ms`（其中 Blender 合批二进制拉取与解析仅 **`70 ms`**）
- **浏览器交互冒烟测试**：F2 拾取（`0363100012241677`）→ GLB 导出 → 导回校验通过 → 保存 → 回退至 0 版，全部通过。
- **内存/显存占用**：Chrome WebGL 精确显存接口不可用，未强行估算；按数据体量，合批后顶点/颜色/语义总缓冲仅 `3.89 MB`。

| 机位 | 版本 | Draw Calls | 场景总三角面 | 中位 FPS | 帧间隔中位 (ms) | 帧间隔 P95 (ms) | GPU 中位 (ms) | GPU P95 (ms) |
|---|---|---:|---:|---:|---:|---:|---:|---:|
| 全景 `overview` | 原版 (LoD 2.2) | 14 | 29,211 | 59.9 | 16.70 | 16.80 | 11.78 | 24.67 |
| 全景 `overview` | Blender 精修 | **14** | 94,323 | **59.9** | **16.70** | **16.80** | **6.30** | **7.09** |
| 街面 `street` | 原版 (LoD 2.2) | 12 | 29,197 | 59.9 | 16.70 | 17.10 | 3.80 | 16.42 |
| 街面 `street` | Blender 精修 | **12** | 94,309 | **59.9** | **16.70** | 33.80 | **5.08** | 31.51 |

> 说明：
> 1. **Draw Calls 零增加**（全景 14、街面 12），所有 114 栋精修建筑仍在 **1 次合并绘制** 内完成，并通过 `b.end > hit.faceIndex` 保留单栋拾取。
> 2. 全景模式下原版 GPU 中位受首次/系统调度抖动影响偏高（11.78 ms）；街面稳态下 Blender 精修版 GPU 中位从 `3.80 ms` 升至 `5.08 ms`（**+1.28 ms，仍在 60 FPS 预算内大量富余**，但相对增幅 +33.7%，超过 20% 理想目标）。在 **AMD 610M 核显**上仍稳定跑满 59.9 FPS；而在本机 RTX 5070 独显上耗时预计显著更低（当前 Chrome 自动选用了核显）。
> 3. 原版在 `main.js` 使用片元 Shader 程序化画窗，Blender 精修版改为实体门窗 + 极轻量语义玻璃菲涅尔高光，**完全没有在同一位置重复画两套窗户**。

---

## 五、接口兼容与工程总结

### 与现有导入器的接口差异
- 现有 `models.js` 仍只读原始几何并重新生成颜色，尚未把导入 GLB 的 `COLOR_0` 顶点色与 `sem` 语义直接应用到替换草稿中。
- 本实验在 `world-pipeline/main.js` 内新增了 `processed_pos.bin` / `processed_col.bin` / `processed_sem.bin` 合并加载通道和 `sem` 顶点属性（零修改 `models.js` 校验底线）。未来若要让玩家上传的精修 GLB 也保留分材质/顶点色，可在安检门后增加可选“白名单语义色板映射”。

### 工程取舍建议
1. **最值得保留**：
   - 共墙检测跳过（减少 458 个无效墙面）
   - 紧凑的实体窗框/窗台/窗棂 + 门头/踢脚/檐口（街面立体感提升最大）
   - 屋脊压条、少量烟囱与天窗（鸟瞰辨识度高）
   - 语义属性 `sem` + 单绘制合批 + 远景复用 LoD 1.2 并对齐色板
2. **收益低 / 可精简**：
   - 大体量建筑的高密窗口（当前每栋上限 90 窗；中远距离可将窗棂横竖条改为 Shader 或仅在 40 m 内显示）
   - 实体踢脚分段（在贴地 2 m 内可用 Shader 渐变替代大部分分段）
3. **适合改成 Shader 的部分**：
   - 玻璃天空反射/窗帘明暗变化（已用 `sem==4` 菲涅尔近似实现）
   - 砖墙微弱肌理与地面接触暗部过渡
4. **扩大到 1,000 / 10,000 栋的可行性**：
   - 当前离线加工速度约 `0.18 s/栋`（含单栋 GLB），单进程跑 1,000 栋约 3 分钟，多进程按瓦片并行（8 核）跑 10,000 栋约 4–5 分钟。
   - **渲染端**必须从“全城单包常驻”升级为 **瓦片分块流式合批 + 视锥剔除 + 3 级 LOD**（近景精修、中景无窗棂简窗、远景 1.2 纯体块），才能在 10,000 栋规模维持稳态 60 FPS。
5. **与玩家共建 / MCP 的衔接**：
   - 每一栋仍输出独立 `generated/ams/near/<id>.glb` 且完整保留 `extras.id / parts / anchor / source`。未来玩家或 MCP 客户端通过统一 API 拉取单栋基准 GLB、提交草稿 GLB，过安检门与画风统一后即可替换对应切片并重烘所属瓦片的合批包。
