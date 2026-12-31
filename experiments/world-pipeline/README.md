# Amsterdam · 单街区世界生产管线

独立实验，入口 http://localhost:5199/ 。在本目录运行 `pnpm install --ignore-workspace` 和 `pnpm dev`。已附预处理包，预览不访问远端地理服务。生产构建用 `pnpm build`。

## 当前版本

默认在精修包可用时显示 Blender 版，原版对照用 http://localhost:5199/?v=orig 。[加工规范](../../design/BLENDER_PIPELINE.md)记录当前接口，[实验报告](reports/FINAL_REPORT.md)保留该批次的截图与性能数据。开发和预览服务优先读取 generated/ams，静态构建从 public/ams-blender 打包。更新时核对四个 processed 文件一致。

## 操作与验证

- 默认游玩。Esc 打开玩家中心，V 切换街面与全景，H 隐藏界面。提示淡出后将鼠标移到屏幕底部可再次显示。全景拖动旋转、右键平移、滚轮缩放。街面用 WASD 移动、拖动环视。自由相机不做碰撞。
- F3 进入渲染调试，查看性能、切换原版与精修版及 LOD，原版可调程序窗饰。离开调试自动恢复按距离切换街区精度与默认窗饰。F2 与 F3 模式互斥，Esc 退出。
- F2 进入开发模式后单击建筑，查看 Pand ID、建设年份、轮廓面积与部件数。画面合批后按面区间反查建筑。预览屋顶色、高度，保存到当前站点 localStorage。关闭面板或换楼会放弃未保存修改。回退会移除最近一次本地修订。
- F2 导出基础近景或替换草稿 GLB。完整精修模型在 generated/ams/near。坐标为米，Y 向上，原点是建筑轮廓内一点的地面位置。保留原点、比例和自定义属性，在外部修改后选中同一栋导回。仅支持无压缩静态三角网格，4 MB / 2 万面上限。只取几何，按法线重新配色，不保留自定义贴图或生成窗饰，导入后两档共用模型。检查包围盒、贴地、尺寸和可用的 ID，尚无精确占地与邻楼相交检查。仅用于自己信任的文件。没有公开上传、联网审核或多人服务。
- 本机已有 Chrome 和 Python Playwright 时运行 `python -X utf8 smoke.py`。使用隔离浏览器上下文验证原样导出、重新导入、刷新保留、回退、LOD，生成五张预览到 reports/smoke/。此测试针对默认街区。

## 数据和重建

- [© 3DBAG by tudelft3d and 3DGI](https://docs.3dbag.nl/en/copyright/) · [CC BY 4.0](https://creativecommons.org/licenses/by/4.0/)。原始 API v20250903 的两页快照，EPSG:7415，RD 水平坐标、NAP 高程。查询框 121000,487000 至 121200,487200，保留相交建筑全貌。中心约 52.37073°N, 4.88943°E。
- [BGT / PDOK](https://api.pdok.nl/lv/bgt/ogc/v1/collections) · 6 个图层，EPSG:28992。查询范围外扩 45 m，过滤有结束时间的历史记录，裁到 254 m 方框，简化容差 3.5 cm。建筑边界外只作背景。道路、水面、绿地、桥面、树点来自数据；树冠、窗饰、色彩为示意。
- 原始响应保存在 raw/，manifest.json 保存来源、SHA-256、建筑与部件 ID、地面高程、几何分段和退化面数量。按页解码 CityJSON transform，逐面投影并带孔三角化，建筑相对于各自基底落在平地上，坐标轴为东、上、南。未还原真实地形和桥梁净空。二进制按建筑顺序依次存墙、屋顶、底面的小端 Float32 XYZ，lod 字段是三段的顶点数。
- 在本目录用 `python -m pip install --target .deps numpy shapely mapbox-earcut requests` 安装重建依赖。执行 `python build_pack.py` 从默认快照重建 public/ams。也可用 `python fetch.py 121100 487100` 按 RD 中心点取得另一份 200 m 快照，再用 `python build_pack.py raw-121100-487100` 切换预览包。仅适用于同结构的荷兰样本，未测试其他街区；BGT 单层超过 1000 条中止。换区时使用原版对照入口，旧精修包不适用于其他街区。更换样本前请另存本地作品，修订按 Pand ID 查找，尚无跨版本迁移。
- 本实验全量载入两档几何，验证转换与拾取，不代表整城流式加载或多人性能。
