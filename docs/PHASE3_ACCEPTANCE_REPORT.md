# 第三阶段 · 局部回归，未验收

仅实现荷兰样区母数据转换和正式客户端桥面二维碰撞源分离。未发布。输入为已有快照，未改写模型、基线和玩家版本。

## 复现

在工程根目录使用 Python 3.12，依赖 numpy、shapely 2.2.0。此机隔离模式 -I 找不到用户级 numpy。按顺序运行：

```powershell
python tools/world-production/produce.py --emit-deck
python tools/world-production/test_produce.py
pnpm build
```

省略 --emit-deck 只生成离线内容寻址 JSON。原始八个文件 SHA-256 全部匹配。母数据 6c47f7d7dd9cb2b7aadf96f7ec66ed0e0639e587850a9085b739fa34315abf69，114 栋、352 个现行 BGT 面，含 220 个道路面。专项 3/3：重放与轮廓、错误哈希拒绝、桥面几何与客户端一致性。桥面 190.275 平方米，三块上层路面各自超出不到 0.001 平方米；两座桥墩不作为桥面输入。不是桥面高度或步行实测。

构建通过，有大分块告警。用临时 WS_DATA_DIR、WS_DB_PATH 运行 tools/test-phase2-tiles.py，仅在内存把结果文件名换成 [phase3-tile-tests.json](evidence/phase3-tile-tests.json)。正式构建 Chromium 1280×760，9/9：114 栋、13 瓦片，重试、调试开关、单瓦片重建、跨区切换等通过。淘汰断言虽通过但 freed=0 B，不能证明内存回收。未做桥面定点浏览器断言。

## 首轮结束时未验收（后续结果见下）

未完成必读材料全文复核、其余工具和许可核验。未接入真实 DTM、全球/垂直基准转换、地形调度、分层行走和多人同步。未完成路网、路口、入口、坡地地基、地域建筑生成、建造域接缝、玩家修订重放验证、涩谷与其他地区接入。其余联机、负载、真实浏览器套件未跑；无同视角前后截图、下载/加载、绘制、内存与帧间隔对照，不沿用第二阶段数值。


## 第二轮 · AHN 接入正式客户端，仍未整体验收

使用 PDOK WCS 1.0.0 dtm_05m，原始文件 tools/world-production/ahn-raw/dtm.tif；[URL、SHA、控制点、缺测、派生切片](../apps/web/public/regions/nl-amsterdam/ahn/manifest.json)。以 Python 3.12、Pillow 12.3、pyproj 3.8.0 运行 `python -I tools/world-production/terrain.py`，再 `pnpm build`、`python tools/test-phase3-terrain.py`。原图 513×513，像元中心范围 RD 120972–121228、486972–487228，半米间距。103570 个有效点，159599 个缺测，有效范围 -0.469 至 2.120 m。毫米编码不等于毫米测量精度。水平变换取 PROJ 三点局部线性近似；按 AHN 的 NAP 高程保存，未做大地水准面换算或独立测量精度核验。

四块共享边缘，0.5 / 2 m 两档（粗档抽样），八条共享边检查通过。正式客户端经调度器加载；F3 开启瓦片边框可见[真实高程调试网格](evidence/phase3-ahn-debug.png)。显示按 NAP 零点，正常游玩仍为原有平面，不能用调试网格证明行走贴地。缺测返回 null（经纬度接口 NaN）。切城清除缓存，LOD 切换仍会重载。

构建通过（大分块警告），[正式浏览器瓦片与地形](evidence/phase3-terrain-tests.json) 12/12，含 4096 个格点与缺测比对、粗档、离区缓存归零。协议 E2E 8/8，[双浏览器](evidence/phase3-real-browser.json) 5/5，[本机协议模拟](evidence/phase3-load.json) 10/30/50/80/100 人各 15 秒均零掉线；后三者在调试网格延迟构建优化之前运行。不是坡地联机验证。未运行扩展基准的编辑场景。

### 同机对照（仅 AHN 接入前后，不是整阶段）

Edge 无头 WebGL2，AMD Radeon 610M，1440×850，固定相机，每视角 36 帧，单轮，前后均无页面报错。[前](evidence/phase3-before.json) / [后](evidence/phase3-final.json)。首次可见 1546.4 → 1158.9 ms，联网可交互 1718.2 → 1463.5 ms；脚本初始总字节 183351091 → 183917877，地区字节 440645 → 1002837。增加了两档数据下载；不可据此认定提速。road 尾帧明显恶化，需重复采样定位。内存为调度器估计，不是进程或显存实测。

|截图|Draw calls|三角面|估计内存 B|P50/P95/P99 ms|
|---|---:|---:|---:|---|
|[before window](evidence/phase3-before/screenshots/window.png)|89|574688|73361844|24.4/85.1/103.3|
|[before oblique](evidence/phase3-before/screenshots/oblique.png)|103|658782|75135636|18.2/48.6/60.8|
|[before road](evidence/phase3-before/screenshots/road.png)|99|580818|75135636|18.2/24.4/24.4|
|[before street](evidence/phase3-before/screenshots/street.png)|149|653731|75135636|18.2/24.3/24.4|
|[before canal](evidence/phase3-before/screenshots/canal.png)|125|567564|75135636|18.4/48.6/91.1|
|[before aerial](evidence/phase3-before/screenshots/aerial.png)|57|468198|75135636|18.2/24.4/24.4|
|[final window](evidence/phase3-final/screenshots/window.png)|89|574688|73890236|18.2/30.4/30.4|
|[final oblique](evidence/phase3-final/screenshots/oblique.png)|103|658782|75664028|18.3/24.3/24.5|
|[final road](evidence/phase3-final/screenshots/road.png)|99|580818|75664028|30.4/72.9/85|
|[final street](evidence/phase3-final/screenshots/street.png)|149|653731|75664028|12.3/18.3/18.3|
|[final canal](evidence/phase3-final/screenshots/canal.png)|88|526329|75664028|18.1/24.1/24.6|
|[final aerial](evidence/phase3-final/screenshots/aerial.png)|57|468198|75169436|18.1/18.2/18.3|

尚未通过：调研全文与逐包许可、真实可行走表面、跨缝步行、坡地地基、桥隧分层、岸线与路口、入口到对街、建筑 A/B/C 自动生成、玩家覆盖重放、坡地多人、涩谷及跨地域生产。没有把现有平面表现算作完成。


## 第三轮 · 正式街面与双端贴地（部分通过，取代前述平面状态）

`python tools/world-production/street.py`（numpy / scipy / shapely）在 AHN 切片之后运行。两次输出 street.json、foundations.bin 哈希相同。裸地保留，派生层用归一化高斯滤波、低支持区最近有效邻域和二次平滑，场景零点 NAP 0.65 m，外圈 12 m 收敛到旧场景。此为工程推算，不是对缺测区的实测。桥面依然用同一推算场，水面为旧美术高度 -2.15 m。街面和角色用同一场，但渲染存在材质分层偏移和三角插值近似。最大地基高差 1.25 m，需要入口处理。地基是独立整区合批，非单栋拾取对象。未改动导出的原始局部顶点。

[正式客户端 14/14](evidence/phase3-terrain-tests.json)：键盘 W 从 (-21,2) 跨越 z=0，落脚与地表一致。(-91,59) 查询桥面 1.3245 m、水面 -2.15 m，旁边水域不可步行。没有验证桥下陆路、船体净空或隧道。`WS_PHASE3_TEST=1` 环境下运行 tools/test-real-browsers.py [7/7](evidence/phase3-feet.json)：原经纬度自动编码出现约 5.6 cm 偏差，改 float64 后坡段和桥面各两个静止角色互见误差小于 3 cm。未测运动延迟。pnpm build、pnpm test:e2e 8/8 通过，有大分块及未注册消息警告。14 项和扩展基准运行在双精度修正前；五档负载未在新协议重跑。

[正式街面基准](evidence/phase3-street.json)，对照 phase3-before。扩展测试初次 enteredGlobal=false，测试瞬移从普通移动改用已有出行消息后进入和返回均 true；不是连续步行 1650 m 的证明。合并/回退各重建一瓦片。下载 185219395 B，地区 1392370 B，首显/联网 1387.6/1762.2 ms。细分优化前街景 897296 面，优化后 747133 面，仍比平面多 93402 面。街景帧间隔明显恶化，不判性能通过。调度估计未包含常驻地基及道路 GPU 占用。

|视角|调用|三角面|调度内存 B|P50/P95/P99 ms|
|---|---:|---:|---:|---|
|[window](evidence/phase3-street/screenshots/window.png)|90|668090|73890236|24.2/24.5/24.5|
|[oblique](evidence/phase3-street/screenshots/oblique.png)|104|752184|75664028|24.3/30.4/48.6|
|[road](evidence/phase3-street/screenshots/road.png)|100|674220|75664028|30.3/109.3/115.3|
|[street](evidence/phase3-street/screenshots/street.png)|150|747133|75664028|48.6/78.9/164|
|[canal](evidence/phase3-street/screenshots/canal.png)|87|617087|75664028|36.4/79/133.5|
|[aerial](evidence/phase3-street/screenshots/aerial.png)|58|562045|75169436|24.4/48.6/72.9|

未完成：全文复核与许可、第二坡区和涩谷、通行拓扑及入口过街、B/C 级与地域生成、玩家修订跨版本重放、多层通行和性能收敛。

## 第四轮 · 街面网格成本

同机 1440×850、六固定视角、每视角 36 帧。上一轮街景 P95 78.9 ms 在未改代码时复跑即降至 30.4 ms，不能把全部变化归因于网格优化。试验性按高度误差选边的版本在等待联网时超时，已弃用；最终固定最长边二分，道路上限 3.5 m、底板 4 m，共享同层顶点和法线，水面不变。

|街景|三角面|调用|P50/P95/P99 ms|首显/联网 ms|
|---|---:|---:|---|---|
|[优化前复测](evidence/phase3-preindex.json)|747133|150|24.3/30.4/30.4|1092.4/1336.9|
|[索引化](evidence/phase3-index-fixed.json)|737603|150|18.2/24.3/24.4|1376.6/1392.7|
|[索引化复测](evidence/phase3-index-repeat.json)|737603|150|18.3/24.3/34.9|1198.6/1444.6|

[前截图](evidence/phase3-preindex/screenshots/street.png) / [后截图](evidence/phase3-index-repeat/screenshots/street.png)。扩展测试全球往返成功，合并回退总共重建两次。三轮页面错误均为空。首显和联网未改善，短样本不代表长时间尾帧稳定。

Node 24 执行 `node tools/test-street-mesh.mjs`：非水 BGT 层 39882 个三角面，逐层投影面积变化小于 0.01%。同一细分结果的索引缓冲及顶点属性 967044 B，若展开为三角汤则 3729528 B，不代表整个应用的内存。159528 个三角形中点/重心对 StreetField 插值误差 P99 5.71 mm，最大 40.33 mm 以内，不含各材质的固定高度偏移，也不是测绘精度。构建通过，瓦片地形 14/14、双浏览器 7/7 通过；本轮未重跑协议和负载。其余第三阶段缺口沿用第三轮。

## 第五轮 · 六处入口外过街、参数与 GLB 回放

构建后在项目根目录运行 `python tools/test-phase3-access.py`（Python 3.12，NumPy、SciPy、Shapely、Playwright、Edge）。重算荷兰母数据、街面、地基及邻接图，使用独立临时存档和本地生产服务。[17/17](evidence/phase3-access-tests.json)：9 个既有瓦片检查、6 个 W 键步行检查、2 个修订检查。已有大分块告警，未在本轮重跑负载。

- 150 个同类通行面节点、107 条同层共享边连接。没有从二维交叉推断跨层连接。没有方向与转向限制证据，字段为空；尚非完整导航图。
- 从精修模型语义 5 门板下沿向外 0.7 m 出发，沿法线通过至少 2 m 车行道，在另一端深入人行道 1.1 m 处设目标。避开建筑，按 W 行走，逐条检查终点在 BGT 人行道内。路径 10.21–17.01 m；六处全通过。不是实测门址、法定过街点或室内出门测试；没有生成坡道、台阶或斑马线。
- 同一 Pand 分别提交高度参数与正式客户端导出的真实 GLB，经服务器审核合并，重跑 street.py、access.py。核验修订记录、上传文件字节、邻接包一致；刷新时 Playwright 将街面、地基请求指向重新生成的本地文件，客户端须确认原修订 ID，GLB 还须解析成功。两轮均回退到无修订。仅验证同源重放，未覆盖建筑拆并、换源和跨版本几何冲突。

未整体验收：跨地区与涩谷、独立坡区、B/C 级建筑、交通规则与路口、桥下通行、附属设施、完整许可和最终性能回归仍缺证据。

## 第六轮 · 涩谷同场测试，局部通过

`pnpm build` 后运行 `python -X utf8 tools/test-phase3-plateau.py`，需要已有两个本地快照、Python 3.12、DracoPy 2.2.0、NumPy、Shapely、pyproj、Playwright 和 Edge。[配置](../tools/world-production/shibuya.json) / [来源与限制](WORLD_PIPELINE_TECH_SELECTION.md)。本地正式构建，Playwright 只为该浏览器映射两个未发布文件。通过全球浏览入口定位涩谷，不是新增正式出行城市。第一次路由参数错误已修正；曾遇并发构建锁，待锁释放后正常构建，未绕过。仍有分块警告。

[回归 13/13](evidence/phase3-plateau-tests.json)，[截图](evidence/phase3-shibuya.png)。原始 535400 字节，派生 mesh.bin 191160、manifest.json 8661 字节，两次生成字节一致。30 个唯一源 ID，5310 面。每栋最大水平投影面中心垂直射线命中对应 ID，30/30；不是玩家编辑 UI 验收。返回荷兰后样本引用清除。可见瓦片中轮廓分组按高度证据计数 B 1、C 4、仅 render_height 91441；是瓦片分组数，不是去重建筑数，也不代表均在屏幕内。按轮廓中心做局部避让，未证明消除全部重叠。`node tools/test-building-rules.mjs`、街面网格测试通过。

仍缺：涩谷可玩坡地与真实路面、正式分发许可、建筑立面/共墙/入口生成与跨源稳定建造域、桥隧和路口、独立坡区、新版全量回归及性能数据。本轮不判整阶段通过。

## 第七轮 · 涩谷坡地与正式客户端实际出行

构建后运行 `python -X utf8 tools/test-phase3-plateau.py`，另需 Pillow、SciPy、mapbox-vector-tile 2.3.0，使用第六轮及第七轮固定原始快照。两次生成地表和地基字节一致。256 m 样区双线性重采样到 2 m；重采样标高 14.310–24.188 m，场景减 13 m，外圈 16 m 过渡到全球平面。31 个道路来源 ID，裁切去重后 274 个原始三角面。30 栋按投影外边界最高地面整体抬升，地基 3870 面。楼体最低点归一再定位，不等同绝对垂直基准转换；外边界是模型投影，不是法定基底。

[正式构建本地验证 15/15](evidence/phase3-shibuya-ground-tests.json)；[俯视](evidence/phase3-shibuya-terrain.png) / [街段](evidence/phase3-shibuya-slope.png)。首次出行测试超时，发现 global-whitebox 走静态地区查询会退回荷兰，现与地图共用经纬度出行函数。按 W 从 (76,-100) 到 (99.659,-100)，实际升高 2.135 m；24 m 目标线升高 2.176 m，约 9.07%。49 个垂直射线均命中渲染道路，半米间隔相邻高差小于 0.1 m。路径由道路面内缩并避开这 30 栋投影后筛选，排除突跳较大的候选；不是整个城区验收。摄像机初次被步行距离上限和邻楼遮挡，已校正调试视角。荷兰街面网格与双端测试通过。构建仍有分块告警。

限制：只在本机验证入口加载四个派生资源；未通过涩谷双机重连、全栋可视接缝、白模与官方路面完整冲突检查。全球背景白模不是共建域。未完成完整许可、道路交通约束和桥隧、立面自动生成、跨源更新、最新负载及全量性能验收。

## 第八轮 · 涩谷双端重进和底面接缝（本地验证）

第七轮以外轮廓水平封边；本轮改为从固定 LoD2 网格取最低点以上 2 m 范围的朝下三角面，去掉内部边，按 0.5 m 以内分段，再对整栋做一次刚性平移。13113-bldg-1314 的低面高差约 1.70 m，存在四条边共点，允许闭合环共点，拒绝奇数度端点。这个高度带只核对过本包，不是通用基底识别规则。

构建后先 `python -X utf8 tools/test-phase3-plateau.py`，再 `python -I tools/test-shibuya-seams.py`。读取真实二进制产物检验 30 栋、7848 个地基三角面，上沿到模型最近三角边的最大端点距离 0.00000461 m，最小上沿离场高度 0.03002 m，下沿埋深均超过 0.24 m。[逐栋记录](evidence/phase3-shibuya-seams.json)。仅为数值接缝检查，不是测绘精度，也不证明立面无穿插或全部投影边均为墙脚。

[正式客户端 17/17](evidence/phase3-shibuya-ground-tests.json)。同机两个独立浏览器上下文，以邀请加入全球区域，坡段两端静止足点互见误差均小于 3 cm，刷新后同一身份恢复到局部 (90,5.646,-100)，再次双向检查通过。只测刷新重进，未测真正断网。先前一次互见超时，后改为等待两端可见再采样，并按水平插值后的实际脚下位置取高。另一次跨区测试出现 14 个 Unexpected token W 的 JSON 解析错误，复跑未复现，根因未定。并行编辑期间曾因 BuiltTile.colliders 缺失构建失败，后续构建通过。荷兰双浏览器 7/7，但本轮 P95 达 382.6 ms，[原始记录](evidence/phase3-feet.json)，不判性能通过。

仍缺：全面许可复核、完整道路桥隧与建筑分级生产、跨版本冲突、正式分发及稳定全量性能验收。未修改日本样本的本地隔离策略。


## 第九轮 · 轮廓立面、接缝预检及隔离回归（尚未整体验收）

涩谷固定 LoD1 来源新增 7 栋，和原 30 栋 ID 不重复；从真实几何取得高度，不能作为纯 C 级推算实证。746 个窗面，5 个候选入口，1 段阻挡边跳过开窗。商业招牌色带、雨棚、阳台和空调面板为规则推算，不是实景复刻，未验证门槛可达。另两栋未找到临街入口。[截图](evidence/phase3-shibuya-facades.png)。`python -I tools/test-facade-pack.py` 核验重放一致、分段连续、屋顶高度、37 个唯一 ID。`python tools/world-production/test_domains.py` 用荷兰真实档案派生 5 种受控变化，标出缺失、部件、基底、边界和规则变化；109 条不变。这是离线预检，不是自动迁移或服务端约束。

`python -X utf8 tools/phase3-snapshot.py` 支持按 feet、terrain、access、tokyo、bench 分组复跑。一次后台组合任务非零退出，未留下最终基准报告，原因未确认；随后分组重跑，不声称一次连续全通过。[荷兰双端](evidence/phase3-feet.json) 7/7，刷新期 P95 75 ms，稳定期 120 个间隔 P50/95/99 33.4/40.2/41.7 ms，无页面错误。服务器缺失静态文件改为 404 no-store，并有断言；原 14 次异常的具体 URL 未查明。[地形](evidence/phase3-terrain-tests.json) 14/14，[过街及回放](evidence/phase3-access-tests.json) 17/17，[涩谷](evidence/phase3-shibuya-ground-tests.json) 21/21（含 7 栋远近屋顶射线身份），各自包含相同的 9 项瓦片测试，不能相加。既有立面、街面、规则、快照、地基和协议 8/8 通过，协议有未注册消息警告。[负载](evidence/phase3-load.json) 每档 15 秒，10/30/50/80/100 全连接、零掉线，不代表百人同屏。

[六视角扩展基准](evidence/phase3-isolated.json)，1440×850，首显 1372.2 ms、联网 1404.9 ms、初始总字节 184344425、地区 1392370。无页面错误，全球往返和局部重建两次成功。不同轮次存在其他工作区改动，不能单独归因于本轮。

|视角|调用|三角面|调度估计 B|帧间隔 P50/95/99 ms|
|---|---:|---:|---:|---|
|[window](evidence/phase3-isolated/screenshots/window.png)|91|673280|73890236|18.3/30.4/30.4|
|[oblique](evidence/phase3-isolated/screenshots/oblique.png)|105|757374|75664028|18.2/24.4/30.4|
|[road](evidence/phase3-isolated/screenshots/road.png)|101|679410|75664028|18.3/24.4/24.5|
|[street](evidence/phase3-isolated/screenshots/street.png)|151|752323|75664028|18.2/24.3/24.3|
|[canal](evidence/phase3-isolated/screenshots/canal.png)|106|629031|75664028|12.2/18.3/18.4|
|[aerial](evidence/phase3-isolated/screenshots/aerial.png)|59|567185|75169436|18.2/18.3/18.3|

仍未完成：开源逐项全文与许可复核、中心线路口和完整桥隧通行、纯轮廓 C 级离线生产、跨来源冲突处理、公开分发及长时间性能稳定性。
