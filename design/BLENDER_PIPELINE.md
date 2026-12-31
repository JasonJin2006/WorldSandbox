# Blender 建筑资产规范

[阿姆斯特丹实验](../experiments/world-pipeline/README.md)已完成 114 栋离线加工。下文的导入限制、导出行为和批处理命令适用于该实验。正式工程的目标交付格式见[建造域规范](BUILD_DOMAINS.md)，历史过程和测量结果见[实验报告](../experiments/world-pipeline/reports/FINAL_REPORT.md)。

## 美术取舍

遵循[世界美术基准](GAME_FORM.md)。优先保留实测轮廓、层高关系、屋顶折线、院落和相邻建筑间隙。普通楼先试窗框、入口、檐口和少量轮廓倒角，按街面视距判断收益。不要给所有三角边倒角，也不要在共墙上批量加窗。缺少邻域或立面证据时保留简化墙面，推断装饰与真实校对分开记录。

原始建筑仍可走直接转换路径。近景附加细节应能独立关闭，远景复用原始简化模型。树木、路灯等重复资产优先实例化。

## 已有接口

1. 单栋试验在开发模式 F2 中选楼并导出 GLB。导出的是近景几何，包含当前预览改动。做基线时使用未修改的建筑。批量输入从[包清单](../experiments/world-pipeline/public/ams/manifest.json)和同目录的 `2.2.bin`、`1.2.bin` 生成，不需要手工点选 114 次。
2. 每档文件从零开始，按清单的 buildings 顺序读取。每栋的 lod 对应三个**顶点数**，顺序为墙、屋顶、地面。每顶点为三个小端 Float32，每三个顶点组成一面。每档总字节数必须等于该档所有顶点数之和乘 12。
3. 二进制坐标为街区局部米制，XYZ 分别向东、上、南。街区原点为荷兰 RD 平面坐标 (121100, 487100)，每栋楼已按自身地面归零。导出单栋时减去 anchor，回到街区时只加一次。不要再减 base，或自动把模型原点移到几何中心。
4. Blender 内部 Z 向上。从二进制手动构造时将单栋坐标 (x,y,z) 转为 (x,-z,y)，再用 Y 向上导出。使用 Blender 内置 GLB 导入时由导入器转轴，避免重复旋转。
5. 保留节点 extras 中的 id、parts、anchor、source，开启自定义属性导出，回读检查。id 使用完整 Pand 字符串，保留前导零。来源署名和修改记录同时写入清单。当前 ID 仅用于本样本，跨数据源或版本匹配需另行设计。

### 实验预览器的限制

- [导入器](../experiments/world-pipeline/models.js)接收 GLB 2.0、内嵌未压缩静态三角网格、Float32 POSITION、可选无符号整数索引。避免稀疏访问器、必需扩展和外部依赖。单栋最多 4 MiB、20,000 个三角面。这是拒收上限，不能按上限给每栋分配预算。
- 当前检查原包围盒向外容差 1.5 m，顶部上限为原最大 Y 的 1.4 倍，模型须跨及 Y=1 m。它无法保证真实占地、贴地和邻楼避让，需额外做几何检查。
- [渲染端](../experiments/world-pipeline/main.js)只读取替换模型的几何，重新生成法线和配色，不显示导入材质、纹理、顶点色或默认程序窗饰。替换模型当前两档共用。这只描述玩家替换路径。精修合批包另行读取顶点色与语义属性，近景关闭程序窗饰。


## 离线生产

从项目根目录运行。以下示例使用新的输出目录，不覆盖当前预览包。首次验证可加 --limit 5，指定建筑用 --ids，按需用 --resume 续跑。

~~~powershell
& "C:\Program Files\Blender Foundation\Blender 5.2\blender.exe" --background --factory-startup --python-exit-code 1 --python experiments/world-pipeline/blender/process.py -- --pack experiments/world-pipeline/public/ams --out experiments/world-pipeline/generated/ams-review --mode refine --seed 42
~~~

- [入口脚本](../experiments/world-pipeline/blender/process.py)支持 passthrough 空加工和 refine 精修。记录版本、参数、种子、逐栋结果和回退原因。
- near 下的单栋 GLB 用于外部精修。processed_manifest.json 与 processed_pos.bin、processed_col.bin、processed_sem.bin 组成一组，引用同一批次。验证后再同步开发和发布副本。
- [渲染端](../experiments/world-pipeline/main.js)的 F2 导出走原几何或当前替换草稿。需要带实体窗框和屋顶细节的产物时，取 generated/ams/near 下对应 ID 的文件。

## 验收

单栋空加工回读核对朝向、ID、锚点与尺寸，原几何位置误差建议不超过 1 cm。抽查共墙、屋顶、门窗与邻楼穿插，再核对全包统计。原样本近景 19,899 面，精修后 85,011 面，远景 5,148 面，均仅计建筑。

使用同设备、机位、分辨率、像素比与细节等级对照街面和鸟瞰。预热后记录时间窗口、加载耗时、绘制调用、帧间隔中位数与 P95，能测时另报 GPU 耗时。当前单人样本不代表多人预算。
