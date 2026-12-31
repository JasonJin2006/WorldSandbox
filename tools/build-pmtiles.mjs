#!/usr/bin/env node
/**
 * Build local PMTiles extracts for WorldSandbox (global low-zoom + curated regions).
 *
 * Prerequisites:
 *   Install go-pmtiles CLI (`pmtiles`) and make sure it is on PATH:
 *   https://github.com/protomaps/go-pmtiles/releases
 *
 * Usage:
 *   node tools/build-pmtiles.mjs --source <OPENMAPTILES_PLANET_PMTILES_URL_OR_FILE>
 *   node tools/build-pmtiles.mjs --source ./planet.pmtiles --only amsterdam,beijing
 *   node tools/build-pmtiles.mjs --source ./planet.pmtiles --out apps/server/data/tiles
 *   node tools/build-pmtiles.mjs --dry-run --source https://example.com/planet.pmtiles
 */

import fs from 'node:fs';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const repoRoot = path.resolve(__dirname, '..');

const TARGETS = [
  {
    id: 'world-low',
    file: 'world-low.pmtiles',
    desc: '全球低层级底图 (z0~z6)',
    maxzoom: 6,
    bbox: null,
  },
  {
    id: 'amsterdam',
    file: 'amsterdam.pmtiles',
    desc: '阿姆斯特丹大区 (z0~z14)',
    maxzoom: 14,
    bbox: '4.72,52.28,5.08,52.43',
  },
  {
    id: 'beijing',
    file: 'beijing.pmtiles',
    desc: '北京城区与清华园 (z0~z14)',
    maxzoom: 14,
    bbox: '116.18,39.82,116.56,40.10',
  },
  {
    id: 'hongkong',
    file: 'hongkong.pmtiles',
    desc: '香港与旺角 (z0~z14)',
    maxzoom: 14,
    bbox: '114.08,22.22,114.28,22.40',
  },
];

function parseArgs(argv) {
  const args = {
    source: process.env.PMTILES_SOURCE || '',
    out: path.join(repoRoot, 'apps', 'web', 'public', 'tiles'),
    only: null,
    dryRun: false,
    force: false,
  };
  for (let i = 0; i < argv.length; i++) {
    const k = argv[i];
    if (k === '--source' && argv[i + 1]) args.source = argv[++i];
    else if (k === '--out' && argv[i + 1]) args.out = path.resolve(repoRoot, argv[++i]);
    else if (k === '--only' && argv[i + 1]) args.only = new Set(argv[++i].split(',').map((s) => s.trim()).filter(Boolean));
    else if (k === '--dry-run') args.dryRun = true;
    else if (k === '--force') args.force = true;
    else if (k === '--help' || k === '-h') {
      console.log(`用法:
  node tools/build-pmtiles.mjs --source <OpenMapTiles planet.pmtiles URL 或本地路径> [选项]

选项:
  --out <目录>        输出目录（默认: apps/web/public/tiles）
  --only <列表>       仅裁切指定目标，逗号分隔: ${TARGETS.map((t) => t.id).join(',')}
  --force             覆盖已存在的 .pmtiles 文件
  --dry-run           仅打印将要执行的 pmtiles extract 命令`);
      process.exit(0);
    }
  }
  return args;
}

const OPENFREEMAP_INDEX = 'https://btrfs.openfreemap.com/files.txt';
const LOCAL_PMTILES_BIN = path.join(repoRoot, 'tools', '.bin', process.platform === 'win32' ? 'pmtiles.exe' : 'pmtiles');

function resolvePmtilesBin() {
  if (fs.existsSync(LOCAL_PMTILES_BIN)) return LOCAL_PMTILES_BIN;
  return 'pmtiles';
}

function checkPmtilesCli(bin) {
  const res = spawnSync(bin, ['version'], { encoding: 'utf8', shell: process.platform === 'win32' });
  return res.status === 0;
}

async function resolveDefaultSource() {
  const resp = await fetch(OPENFREEMAP_INDEX);
  if (!resp.ok) throw new Error(`读取 OpenFreeMap 索引失败: HTTP ${resp.status}`);
  const text = await resp.text();
  const lines = text
    .split(/\r?\n/)
    .map((s) => s.trim())
    .filter((s) => /^areas\/planet\/[^/]+\/tiles\.pmtiles$/.test(s))
    .sort();
  const latest = lines.at(-1);
  if (!latest) throw new Error('OpenFreeMap 索引中未找到 planet/tiles.pmtiles');
  return `https://btrfs.openfreemap.com/${latest}`;
}

async function main() {
  const opts = parseArgs(process.argv.slice(2));
  if (!opts.source) {
    console.log('未指定 --source，自动获取 OpenFreeMap 最新 planet tiles.pmtiles 地址…');
    opts.source = await resolveDefaultSource();
    console.log(`源地址: ${opts.source}`);
  }

  const selected = opts.only ? TARGETS.filter((t) => opts.only.has(t.id)) : TARGETS;
  if (!selected.length) {
    console.error(`未匹配任何目标，可选值: ${TARGETS.map((t) => t.id).join(', ')}`);
    process.exit(1);
  }

  const pmtilesBin = resolvePmtilesBin();
  if (!opts.dryRun && !checkPmtilesCli(pmtilesBin)) {
    console.error('未找到 `pmtiles` CLI（tools/.bin/pmtiles.exe 或 PATH）。');
    process.exit(1);
  }

  fs.mkdirSync(opts.out, { recursive: true });

  for (const target of selected) {
    const outFile = path.join(opts.out, target.file);
    if (!opts.dryRun && !opts.force && fs.existsSync(outFile)) {
      console.log(`[跳过] ${target.file} 已存在（如需重切请加 --force）`);
      continue;
    }

    const cmdArgs = ['extract', opts.source, outFile, `--maxzoom=${target.maxzoom}`];
    if (target.bbox) cmdArgs.push(`--bbox=${target.bbox}`);

    console.log(`\n==> [${target.id}] ${target.desc}`);
    console.log(`    ${pmtilesBin} ${cmdArgs.join(' ')}`);

    if (opts.dryRun) continue;

    const res = spawnSync(pmtilesBin, cmdArgs, {
      stdio: 'inherit',
      shell: process.platform === 'win32',
    });
    if (res.status !== 0) {
      console.error(`裁切 ${target.id} 失败（exit ${res.status}）`);
      process.exit(res.status ?? 1);
    }
  }

  console.log(`\n完成！输出目录: ${opts.out}`);
}

main().catch((err) => {
  console.error(err?.message || err);
  process.exit(1);
});
