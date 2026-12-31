# 阿姆斯特丹渲染验收

这组脚本用于固定机位比较阿姆斯特丹客户端的建筑立面、地面、运河、街面和鸟瞰，不修改正式场景数据。

## 运行

在项目根目录用 Node 24 运行 `node apps/web/tests/ams-facades.mjs`，检查实际合批包的门板位移、墙裙与窗台净距、立面玻璃 UV。斜屋顶天窗单独计数，不按立面验收。

截图前确保 `pnpm dev:web` 正在本机 5192 端口运行。从项目根目录另开终端执行：

~~~powershell
python apps/web/tests/ams_views.py apps/web/reports/ams/final-check
~~~

脚本需要本机 Chrome 和 Python Playwright。它会启动隔离浏览器页，等待街区资源与三角面加载完成，再生成：

- `window.png`：首层玻璃、墙裙和门板的斜视检查
- `oblique.png`：立面转角与窗框层次
- `road.png`：路面与人行道分层
- `street.png`：出生点街面、树冠避让、路灯和自行车
- `canal.png`：运河反射、桥和沿岸设施
- `aerial.png`：街区整体色彩、LOD 和水域轮廓

`ams_views.py` 注入的 `testView` / `testPerf` 只存在于验收页，不属于正式客户端 API。测试页隔离 2567 端口的联机请求，修订列表为空，模拟行人和船仍在运动。固定视口 1440 × 850，像素比 1。短窗口采样不作性能基准。手动沿街平移观察首层玻璃与墙裙交界，切换 F3 原版、精修、LOD 后再检查。

## 当前验收结果

2026-12-30：

- `pnpm --dir apps/web exec tsc --noEmit` 通过。
- `pnpm --dir apps/web build` 通过。
- 六个固定机位复拍通过；首层黑条、地面条纹和运河水面分层已检查。
- 正式客户端使用 `?region=nl-amsterdam&skipTitle=1` 进入，`V` 切换街面与鸟瞰。
