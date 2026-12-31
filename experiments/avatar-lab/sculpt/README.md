# 人物塑造实验

从项目根目录启动 `python -I experiments/avatar-lab/sculpt/serve.py`，访问 http://127.0.0.1:5265/ 。页面依赖 apps/web 已安装的 Three.js，不读取正式角色和存档。两套预设各有一个浏览器本地存档，刷新后点读取恢复，不自动覆盖。拖动旋转，滚轮缩放，双击复位视角；点数字单项归零。

## 来源与重建

- Blender 5.2.2 / MPFB 20261010。运行 Blender 后台脚本 `export.py` 重新生成 data，脚本重置场景，不在未保存工程运行。
- 使用同级 preset-comparison 的 parameters.json 和 system-cc0。预设 #866、#1760 的作者、CC0 声明与原文件散列见 ../preset-comparison/credits.json。服装和鞋取自 [MakeHuman 系统包](https://static.makehumancommunity.org/assets/assetpacks/makehuman_system_assets.html) 中的 female_casualsuit01、male_casualsuit06、shoes05。实验未确定正式资产选型，分发前另核对 MPFB 原生目标数据许可。
- 保留未减面的原始人体和辅助点索引，按服装遮挡组裁去不可见表面。95 个滑块对应 186 组原生增量（左右对称项联动）；零位为社区起点，非 MPFB 绝对零值。采用稀疏位置叠加，配件沿 MHCLO 加权顶点位移跟随，保留原始拟合偏移，不重算极端比例下的缩放。未实现完整宏观参数重算、动作绑定和换装，极值叠加可能穿插。

## 验证

Edge 独立浏览器：A 起点 → 脸宽最大 → 撤销/重做 → 眼睛最大、鼻宽最小 → 存到本机 → 重置 → 读取 → 重置 → 随机微调躯干 → C 四肢微调 → 脸部。review.jpg 为这次检查的局部截图。静态检查两模型的 186 组增量均覆盖可见或配件绑定点，不代表所有参数组合均已视觉验收。

## 发型与低模对照

从项目根运行 `python -I experiments/avatar-lab/sculpt/serve.py 5266` 打开 http://127.0.0.1:5266/ 。5265 仍使用原实验数据。5266 的实验存档与原页分开，保存形变、发型和发色，不保存视角和精度。按住原貌恢复同档默认造型。

从同一 CC0 系统包的 hair 目录提取 10 套发型到 hair-source/hair。用 Blender 执行 export.py 产出两套 *-styles.json，再执行 `node experiments/avatar-lab/sculpt/lod.mjs` 生成简化索引。data/dye_*.png 为对应 diffuse 贴图保留透明度、缩到 512 像素以内的灰度染色底图。原始指未减面的网格，不代表未加工的贴图。切换档位不改变原始形变和服装绑定，背头保留原面数以免额前破洞。统计为当前显示网格索引数除三，非 CPU、显存或帧率节省实测。

Edge 验证两套基底的发型选择、四档面数、发色、脸宽、存取与撤销，见 hair-comparison.jpg、styles-comparison.jpg。极简近景可见眉眼失真；尚未穷举极端参数下的穿插，也未接入动画。
