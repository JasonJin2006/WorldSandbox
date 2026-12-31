# 原低模发型试戴（独立实验）

从项目根目录用 `python -I experiments/avatar-lab/hair-fit/serve.py` 启动，打开 http://127.0.0.1:5268/ 。只读绑定姿态，不含正式角色注册、动作和存档。脸、眉眼、衣服取自原始 woman_casual 和 man_casual，统一试色；5 套原版发型供对照，沿用项目原资产授权。

- `extract.py` 读取原模型以及 [Quaternius Universal Base Characters Standard](https://quaternius.itch.io/universal-base-characters) 的两款头发（CC0，许可见 ../open-character-review/standard/License_Standard.txt）。
- `extras.py` 仅读取 [Hair 01](https://static.makehumancommunity.org/assets/assetpacks/hair01.html) CC0 资源包 download/hair01.zip 内八个独立 OBJ，来自 Cortu、Toigo、Rehmanpolanski、Elvaerwyn、Culturalibre。不加载 MPFB2 人体、参数或插件。用 `python -I` 运行两个提取脚本，再运行 `node experiments/avatar-lab/hair-fit/reduce.mjs` 简化较密网格。
- `index.html` 以款式和男女头围分别定位；基于头部表面射线外移穿入顶点，部分款式增加内层发片覆盖原模型鬓角开口。`check.py` 在独立 Edge 上采集男女正侧背面（check.jpg），gallery.jpg 为八款节选。静态试戴不能保证所有角度、动态姿态或其他头型均无穿插。

## 混合适配

默认按男女基模和发型分别缓存遮罩。头皮三角面的顶点、边中点、中心都采样到外层发片才隐藏；边界局部内收并限制发型外移。查看裁切时橙色标出隐藏面，不表示全部都是穿模。旧版外撑恢复原头部。静态射线采样不能保证发片间隙、动态姿势及任意脸型下都没有破洞。

验证：check.py 检查 15 款 × 两个基模 × 正侧背三视图；男款短波波侧面依次切换旧版、查看裁切、混合、旧版，首尾截图像素一致。示例见 hybrid.jpg。
