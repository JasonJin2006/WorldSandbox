# 本地 PMTiles 瓦片目录

[瓦片入口](../../src/tile-source.ts)会探测本目录及服务端瓦片目录（默认 `apps/server/data/tiles/`）下的以下文件名。生产环境在构建时复制本目录。

- `world-low.pmtiles`：全球低层级底图（现有包 Z0～6，约 112 MB）
- `amsterdam.pmtiles`、`beijing.pmtiles`、`hongkong.pmtiles`：对应区域包（现有包 Z0～14）
- `regions.pmtiles`：重点城市高层级切片（建议 `z0~z14`，阿姆斯特丹 / 北京 / 香港等）
- `planet.pmtiles`：可选，自托管全量球体档案

也可以通过环境变量 `VITE_PMTILES_URL`（逗号分隔多个 URL）指向自有对象存储（R2 / OSS / S3）上的 `.pmtiles`。

## 用 `pmtiles` CLI 裁切示例

从 OpenMapTiles 兼容的远程或本地 planet `.pmtiles` 裁出全球低清和重点城市：

```bash
# 1. 全球低层级 (z0~z6)
pmtiles extract <PLANET_PMTILES_URL> world-low.pmtiles --maxzoom=6

# 2. 阿姆斯特丹区域示例 (z0~z14)
pmtiles extract <PLANET_PMTILES_URL> amsterdam.pmtiles --bbox=4.72,52.28,5.08,52.43 --maxzoom=14
```

若配置的档案均未命中所需瓦片且未开启仅离线模式，系统会自动回退到 OpenFreeMap 矢量瓦片并做共享内存缓存。
