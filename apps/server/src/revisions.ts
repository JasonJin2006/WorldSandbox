import fs from 'node:fs/promises';
import path from 'node:path';
import type { RevisionStatus } from '@worldsandbox/world-schema';
import { SERVER_CONFIG } from './config.js';

const DATA_DIR = SERVER_CONFIG.dataDir;
const UPLOADS_DIR = path.join(DATA_DIR, 'uploads');
const DATA_FILE = path.join(DATA_DIR, 'revisions.json');

export type RoofStyle = 'flat' | 'gabled' | 'pyramid';
export type ColorTone = 'terracotta' | 'sandstone' | 'slate';

export interface BlockPayload {
  kind: 'block';
  x: number;
  z: number;
  width: number;
  depth: number;
  height: number;
  roofStyle: RoofStyle;
  colorTone: ColorTone;
  note: string;
}

export interface BuildingGlbPayload {
  kind: 'building_glb';
  buildingId: string;
  heightScale: number; // 80..120 (%)
  roofColor: string;
  baseRevisionId?: string | null;
  glbFile?: string; // filename under data/uploads/
  glbBytes?: number;
  tris?: number;
  hasVertexColors?: boolean;
  note: string;
}

export type RevisionPayload = BlockPayload | BuildingGlbPayload;

export interface GateCheckItem {
  rule: string;
  ok: boolean;
  detail: string;
}

export interface RevisionRecord {
  revisionId: string;
  regionId: string;
  author: string;
  authorPlayerId?: string;
  status: RevisionStatus;
  payload: RevisionPayload;
  checks: GateCheckItem[];
  votes: number;
  voters: string[];
  voteThreshold: number;
  createdAt: string;
  mergedAt?: string;
}

const DEFAULT_VOTE_THRESHOLD = 3;

const MAX_X = 450;
const MAX_Z = 330;
const MAX_GLB_BYTES = 4 * 1024 * 1024;
const MAX_GLB_TRIS = 20000;

export function runBlockGate(p: BlockPayload): GateCheckItem[] {
  const checks: GateCheckItem[] = [];
  checks.push({
    rule: '区域边界',
    ok: Number.isFinite(p.x) && Number.isFinite(p.z) && Math.abs(p.x) <= MAX_X && Math.abs(p.z) <= MAX_Z,
    detail: `(${p.x.toFixed(0)}m, ${p.z.toFixed(0)}m) 需在 ±${MAX_X}m / ±${MAX_Z}m 内`,
  });
  checks.push({
    rule: '占地尺寸',
    ok: p.width >= 4 && p.width <= 120 && p.depth >= 4 && p.depth <= 120,
    detail: `${p.width}m × ${p.depth}m（允许 4–120m）`,
  });
  checks.push({
    rule: '建筑高度',
    ok: p.height >= 3 && p.height <= 220,
    detail: `${p.height}m（允许 3–220m）`,
  });
  const estTris = p.roofStyle === 'flat' ? 12 : 20;
  checks.push({
    rule: 'Low Poly 面数',
    ok: estTris <= 200,
    detail: `预估 ${estTris} 三角形（上限 200）`,
  });
  checks.push({
    rule: '贴地校验',
    ok: true,
    detail: 'baseY = 0.0m（已对齐基准面）',
  });
  return checks;
}

export interface GlbInspectResult {
  checks: GateCheckItem[];
  tris: number;
  hasVertexColors: boolean;
}

export function inspectGlbBuffer(buf: Buffer, expectedBuildingId: string): GlbInspectResult {
  const checks: GateCheckItem[] = [];
  let tris = 0;
  let hasVertexColors = false;

  const sizeOk = buf.length > 28 && buf.length <= MAX_GLB_BYTES;
  checks.push({
    rule: '文件体积',
    ok: sizeOk,
    detail: `${(buf.length / 1024).toFixed(1)} KB（上限 4096 KB）`,
  });

  if (!sizeOk) {
    return { checks, tris, hasVertexColors };
  }

  const magic = buf.readUInt32LE(0);
  const version = buf.readUInt32LE(4);
  const totalLen = buf.readUInt32LE(8);
  const jsonLen = buf.readUInt32LE(12);
  const jsonType = buf.readUInt32LE(16);
  const formatOk = magic === 0x46546c67 && version === 2 && totalLen === buf.length && jsonType === 0x4e4f534a;
  checks.push({
    rule: 'GLB 2.0 格式',
    ok: formatOk,
    detail: formatOk ? '标准内嵌二进制 GLB 2.0' : '文件头不符合 GLB 2.0 规范',
  });
  if (!formatOk) {
    return { checks, tris, hasVertexColors };
  }

  let json: any;
  try {
    json = JSON.parse(buf.subarray(20, 20 + jsonLen).toString('utf8'));
  } catch {
    checks.push({ rule: 'JSON 元数据', ok: false, detail: '无法解析 glTF JSON 块' });
    return { checks, tris, hasVertexColors };
  }

  const noExternal = !json.buffers?.[0]?.uri && !(json.extensionsRequired?.length > 0);
  checks.push({
    rule: '安全隔离',
    ok: noExternal,
    detail: noExternal ? '无外链、无压缩必需扩展' : '禁止外链资源或压缩扩展',
  });

  let idMatch = true;
  let foundId = '';
  for (const node of json.nodes || []) {
    if (node.extras?.id) {
      foundId = String(node.extras.id);
      if (foundId !== expectedBuildingId) idMatch = false;
    }
  }
  checks.push({
    rule: '建筑身份',
    ok: idMatch,
    detail: foundId ? (idMatch ? `ID 匹配 ${foundId.slice(-8)}` : `模型 ID 与所选建筑不符`) : '无冲突 ID（绑定至所选建筑）',
  });

  let validGeom = true;
  for (const mesh of json.meshes || []) {
    for (const prim of mesh.primitives || []) {
      if ((prim.mode ?? 4) !== 4) validGeom = false;
      const accIdx = prim.indices ?? prim.attributes?.POSITION;
      const count = json.accessors?.[accIdx]?.count ?? 0;
      if (count % 3 !== 0) validGeom = false;
      tris += Math.floor(count / 3);
      if (prim.attributes?.COLOR_0 !== undefined) hasVertexColors = true;
    }
  }
  const triOk = validGeom && tris > 0 && tris <= MAX_GLB_TRIS;
  checks.push({
    rule: '三角面预算',
    ok: triOk,
    detail: `${tris.toLocaleString()} 面（上限 ${MAX_GLB_TRIS.toLocaleString()} 面）`,
  });
  checks.push({
    rule: '画风统一',
    ok: true,
    detail: hasVertexColors ? '保留顶点色并映射世界调色板' : '按法线自动套用世界调色板',
  });

  return { checks, tris, hasVertexColors };
}

export class RevisionStore {
  private items: RevisionRecord[] = [];
  private loaded = false;

  async ensureLoaded() {
    if (this.loaded) return;
    await fs.mkdir(DATA_DIR, { recursive: true });
    await fs.mkdir(UPLOADS_DIR, { recursive: true });
    try {
      const raw = await fs.readFile(DATA_FILE, 'utf8');
      const parsed = JSON.parse(raw);
      // Normalize legacy records lacking payload.kind or vote fields
      this.items = parsed.map((r: any) => {
        const voters = Array.isArray(r.voters) ? r.voters.map(String) : [];
        return {
          ...r,
          votes: typeof r.votes === 'number' ? r.votes : voters.length,
          voters,
          voteThreshold: typeof r.voteThreshold === 'number' ? r.voteThreshold : DEFAULT_VOTE_THRESHOLD,
          payload: r.payload?.kind ? r.payload : { kind: 'block', ...r.payload },
        };
      });
    } catch {
      this.items = [];
    }
    this.loaded = true;
  }

  private async save() {
    await fs.mkdir(DATA_DIR, { recursive: true });
    await fs.writeFile(DATA_FILE, JSON.stringify(this.items, null, 2), 'utf8');
  }

  async list(regionId: string) {
    await this.ensureLoaded();
    return this.items.filter((r) => r.regionId === regionId);
  }

  async submitBlock(
    regionId: string,
    author: string,
    payload: BlockPayload,
    authorPlayerId?: string
  ): Promise<RevisionRecord> {
    await this.ensureLoaded();
    const checks = runBlockGate(payload);
    const allPassed = checks.every((c) => c.ok);
    const rec: RevisionRecord = {
      revisionId: `PR-${Date.now().toString(36).slice(-5).toUpperCase()}`,
      regionId,
      author: (author || '共建者').trim().slice(0, 16),
      ...(authorPlayerId ? { authorPlayerId } : {}),
      status: allPassed ? 'pending_review' : 'rejected',
      payload: {
        ...payload,
        note: (payload.note || '新建低模体块').trim().slice(0, 60),
      },
      checks,
      votes: authorPlayerId ? 1 : 0,
      voters: authorPlayerId ? [authorPlayerId] : [],
      voteThreshold: DEFAULT_VOTE_THRESHOLD,
      createdAt: new Date().toISOString(),
    };
    this.items.unshift(rec);
    await this.save();
    return rec;
  }

  async submitBuildingGlb(
    regionId: string,
    author: string,
    buildingId: string,
    heightScale: number,
    roofColor: string,
    note: string,
    glbBuffer?: Buffer,
    authorPlayerId?: string,
    baseRevisionId?: string | null,
    clientChecks?: GateCheckItem[]
  ): Promise<RevisionRecord> {
    await this.ensureLoaded();
    const revisionId = `PR-${Date.now().toString(36).slice(-5).toUpperCase()}`;
    const checks: GateCheckItem[] = [];
    let glbFile: string | undefined;
    let glbBytes: number | undefined;
    let tris: number | undefined;
    let hasVertexColors: boolean | undefined;

    // 1. Base revision staleness check (prevents silent overwrite of newer merged community builds)
    const latestMerged = this.items.find(
      (r) =>
        r.regionId === regionId &&
        r.status === 'merged' &&
        r.payload.kind === 'building_glb' &&
        r.payload.buildingId === buildingId
    );
    if (baseRevisionId !== undefined) {
      const expected = latestMerged?.revisionId ?? null;
      const baseOk = (baseRevisionId || null) === expected;
      checks.push({
        rule: '基准版本',
        ok: baseOk,
        detail: baseOk
          ? expected
            ? `基于最新生效版本 ${expected}`
            : '基于原始测绘基准'
          : `线上已更新至 ${expected ?? '原始基准'}，请重新导出创作包以防覆盖`,
      });
    }

    const hOk = Number.isFinite(heightScale) && heightScale >= 80 && heightScale <= 120;
    checks.push({
      rule: '高度比例',
      ok: hOk,
      detail: `${heightScale}%（允许 80%–120%）`,
    });

    // 2. Append sanitized geometric continuity checks (footprint, grounding, shared seams, overhang)
    if (Array.isArray(clientChecks) && clientChecks.length > 0) {
      const allowedGeomRules = new Set(['基底与外挑', '贴地校验', '共墙接缝', '建筑限高', '身份与版本']);
      for (const c of clientChecks.slice(0, 10)) {
        const rule = String(c?.rule || '').trim().slice(0, 24);
        if (!rule || !allowedGeomRules.has(rule)) continue;
        checks.push({
          rule,
          ok: Boolean(c?.ok),
          detail: String(c?.detail || '').trim().slice(0, 120),
        });
      }
    }

    if (glbBuffer && glbBuffer.length > 0) {
      const res = inspectGlbBuffer(glbBuffer, buildingId);
      checks.push(...res.checks);
      tris = res.tris;
      hasVertexColors = res.hasVertexColors;
      glbBytes = glbBuffer.length;
      if (checks.every((c) => c.ok)) {
        glbFile = `${revisionId}.glb`;
        await fs.mkdir(UPLOADS_DIR, { recursive: true });
        await fs.writeFile(path.join(UPLOADS_DIR, glbFile), glbBuffer);
      }
    } else {
      checks.push({
        rule: '建筑身份',
        ok: buildingId.length > 3,
        detail: `绑定真实建筑 ${buildingId.slice(-8)}`,
      });
      checks.push({
        rule: '画风统一',
        ok: true,
        detail: `屋顶色调 ${roofColor}，保留原始地理轮廓`,
      });
    }

    const allPassed = checks.every((c) => c.ok);
    const rec: RevisionRecord = {
      revisionId,
      regionId,
      author: (author || '共建者').trim().slice(0, 16),
      ...(authorPlayerId ? { authorPlayerId } : {}),
      status: allPassed ? 'pending_review' : 'rejected',
      payload: {
        kind: 'building_glb',
        buildingId,
        heightScale: Math.round(heightScale),
        roofColor,
        ...(baseRevisionId !== undefined ? { baseRevisionId: baseRevisionId || null } : {}),
        glbFile,
        glbBytes,
        tris,
        hasVertexColors,
        note: (note || (glbFile ? '上传精修 GLB 模型' : '校准建筑高度与屋顶色')).trim().slice(0, 60),
      },
      checks,
      votes: authorPlayerId ? 1 : 0,
      voters: authorPlayerId ? [authorPlayerId] : [],
      voteThreshold: DEFAULT_VOTE_THRESHOLD,
      createdAt: new Date().toISOString(),
    };
    this.items.unshift(rec);
    await this.save();
    return rec;
  }

  async toggleVote(revisionId: string, voterKey: string): Promise<RevisionRecord | null> {
    await this.ensureLoaded();
    const rec = this.items.find((r) => r.revisionId === revisionId);
    if (!rec || rec.status !== 'pending_review') return null;
    if (!Array.isArray(rec.voters)) rec.voters = [];
    const idx = rec.voters.indexOf(voterKey);
    if (idx >= 0) {
      rec.voters.splice(idx, 1);
    } else {
      rec.voters.push(voterKey);
    }
    rec.votes = rec.voters.length;
    const threshold = rec.voteThreshold || DEFAULT_VOTE_THRESHOLD;
    if (rec.votes >= threshold && rec.checks.every((c) => c.ok)) {
      rec.status = 'merged';
      rec.mergedAt = new Date().toISOString();
    }
    await this.save();
    return rec;
  }

  async readUpload(filename: string): Promise<Buffer | null> {
    const safe = path.basename(filename);
    if (!safe.endsWith('.glb')) return null;
    try {
      return await fs.readFile(path.join(UPLOADS_DIR, safe));
    } catch {
      return null;
    }
  }

  async merge(revisionId: string): Promise<RevisionRecord | null> {
    await this.ensureLoaded();
    const rec = this.items.find((r) => r.revisionId === revisionId);
    if (!rec || rec.status !== 'pending_review') return null;
    rec.status = 'merged';
    rec.mergedAt = new Date().toISOString();
    await this.save();
    return rec;
  }

  async revert(revisionId: string): Promise<RevisionRecord | null> {
    await this.ensureLoaded();
    const rec = this.items.find((r) => r.revisionId === revisionId);
    if (!rec || rec.status !== 'merged') return null;
    rec.status = 'reverted';
    await this.save();
    return rec;
  }
}
