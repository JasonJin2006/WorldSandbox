export const AVATAR_VARIANT_CATALOG = [
  { id: 'man_casual', label: '休闲男装 A', style: '卫衣 · 街区漫步' },
  { id: 'woman_casual', label: '休闲女装', style: '针织 · 轻便出行' },
  { id: 'man_casual2', label: '休闲男装 B', style: '夹克 · 校园日常' },
  { id: 'woman_formal', label: '简约通勤女装', style: '风衣 · 城市探索' },
  { id: 'man_suit', label: '利落正装男', style: '西装 · 商务街区' },
  { id: 'woman_suit', label: '利落正装女', style: '西装 · 都市漫游' },
] as const;

export type AvatarVariantId = (typeof AVATAR_VARIANT_CATALOG)[number]['id'];

export const ALL_AVATAR_VARIANT_IDS: readonly AvatarVariantId[] = AVATAR_VARIANT_CATALOG.map((v) => v.id);

export const AVATAR_EYE_PALETTE = [
  { hex: '#2c1e16', name: '深咖棕' },
  { hex: '#4a3525', name: '琥珀棕' },
  { hex: '#3b5a75', name: '海雾蓝' },
  { hex: '#3e6252', name: '森绿' },
  { hex: '#555c66', name: '冷岩灰' },
] as const;

export const AVATAR_SHOES_PALETTE = [
  { hex: '#e8e8e6', name: '纯白' },
  { hex: '#282b30', name: '炭黑' },
  { hex: '#6c4d3b', name: '复古棕' },
  { hex: '#3a4f66', name: '靛蓝' },
  { hex: '#9e473b', name: '酒红' },
] as const;

export const HAIRCUTS = [
  ['default', '随套装'], ['hair_06', '长刘海'], ['short_messy', '蓬松碎发'], ['Male', '侧分短发'],
  ['Female', '披肩长发'], ['straight_bangs', '齐刘海'], ['bob_inverted_bangs', '短波波'], ['bob_blunt', '中分短发'],
  ['hair_bun_brown', '低发髻'], ['rev_fr_braidbun1', '编发盘髻'], ['strawberry_cloud', '云朵卷'], ['woman_formal', '高马尾'],
  ['man_casual2', '低马尾'], ['man_suit', '利落短发'], ['woman_casual', '原女款'], ['man_casual', '原男款'],
] as const;
export type Haircut = (typeof HAIRCUTS)[number][0];
export function isHaircut(value: unknown): value is Haircut {
  return HAIRCUTS.some(([id]) => id === value);
}

export const MPFB_HAIR_STYLES = [
  { id: 'hair_short', label: '清爽短发' },
  { id: 'hair_bob', label: '齐耳波波' },
  { id: 'hair_long', label: '披肩长发' },
  { id: 'hair_ponytail', label: '高马尾' },
  { id: 'hair_buzz', label: '极简寸头' },
  { id: 'hair_curly', label: '蓬松卷发' },
] as const;
export type MpfbHairStyleId = (typeof MPFB_HAIR_STYLES)[number]['id'];

export const MPFB_TOP_STYLES = [
  { id: 'top_tee', label: '圆领 T 恤' },
  { id: 'top_hoodie', label: '连帽卫衣' },
  { id: 'top_jacket', label: '街头夹克' },
  { id: 'top_shirt', label: '修身衬衫' },
] as const;
export type MpfbTopStyleId = (typeof MPFB_TOP_STYLES)[number]['id'];

export const MPFB_BOTTOM_STYLES = [
  { id: 'bottom_jeans', label: '修身牛仔' },
  { id: 'bottom_trousers', label: '阔腿长裤' },
  { id: 'bottom_shorts', label: '休闲短裤' },
  { id: 'bottom_skirt', label: 'A 字半裙' },
] as const;
export type MpfbBottomStyleId = (typeof MPFB_BOTTOM_STYLES)[number]['id'];

export const MPFB_SHOE_STYLES = [
  { id: 'shoes_sneakers', label: '低帮板鞋' },
  { id: 'shoes_boots', label: '切尔西靴' },
  { id: 'shoes_loafers', label: '乐福鞋' },
] as const;
export type MpfbShoeStyleId = (typeof MPFB_SHOE_STYLES)[number]['id'];

export const MPFB_ACCESSORY_STYLES = [
  { id: 'acc_none', label: '无配饰' },
  { id: 'acc_glasses', label: '细框眼镜' },
  { id: 'acc_sunglasses', label: '经典墨镜' },
  { id: 'acc_cap', label: '棒球帽' },
] as const;
export type MpfbAccessoryId = (typeof MPFB_ACCESSORY_STYLES)[number]['id'];

export const MPFB_MORPH_KEYS = [
  'female',
  'male',
  'weight_plus',
  'weight_minus',
  'muscle_plus',
  'shoulder_wide',
  'waist_slim',
  'hips_wide',
  'head_large',
  'face_round',
  'jaw_wide',
  'nose_large',
  'eyes_large',
  'mouth_smile',
] as const;
export type MpfbMorphKey = (typeof MPFB_MORPH_KEYS)[number];

export const DEFAULT_MPFB_MORPHS: Record<string, number> = {
  female: 0,
  male: 0.55,
  weight_plus: 0,
  weight_minus: 0.15,
  muscle_plus: 0.2,
  shoulder_wide: 0.15,
  waist_slim: 0.15,
  hips_wide: 0,
  head_large: 0.05,
  face_round: 0.1,
  jaw_wide: 0.1,
  nose_large: 0,
  eyes_large: 0.15,
  mouth_smile: 0.25,
};

export function sanitizeMorphs(raw: unknown): Record<string, number> {
  const out: Record<string, number> = { ...DEFAULT_MPFB_MORPHS };
  if (!raw || typeof raw !== 'object') return out;
  const allowed = new Set<string>(MPFB_MORPH_KEYS);
  for (const [k, v] of Object.entries(raw as Record<string, unknown>)) {
    if (!allowed.has(k)) continue;
    const n = typeof v === 'number' && Number.isFinite(v) ? v : 0;
    out[k] = Math.round(Math.max(0, Math.min(1, n)) * 100) / 100;
  }
  return out;
}

export const AVATAR_TINT_PALETTE = [
  { hex: '#3b658f', name: '运河靛蓝' },
  { hex: '#b85c43', name: '红砖陶土' },
  { hex: '#4b7a62', name: '林荫松绿' },
  { hex: '#a8834d', name: '暖沙卡其' },
  { hex: '#8c4b52', name: '暮色酒红' },
  { hex: '#5f6f8a', name: '雾蓝灰' },
  { hex: '#d8dbe2', name: '云雾浅白' },
  { hex: '#3a3f4a', name: '夜幕炭灰' },
] as const;

export const AVATAR_BOTTOM_PALETTE = [
  { hex: '#2d3848', name: '深牛仔蓝' },
  { hex: '#4f6b8a', name: '浅丹宁蓝' },
  { hex: '#34373d', name: '深炭黑' },
  { hex: '#8c7d6b', name: '暖卡其' },
  { hex: '#5c5f66', name: '石板灰' },
  { hex: '#6b4f41', name: '胡桃棕' },
] as const;

export const AVATAR_SKIN_PALETTE = [
  { hex: '#f5d6c3', name: '瓷白' },
  { hex: '#eac0a4', name: '暖白' },
  { hex: '#deb08c', name: '自然米' },
  { hex: '#c9936d', name: '暖麦' },
  { hex: '#9e6b4a', name: '焦糖棕' },
  { hex: '#6d4632', name: '深可可' },
] as const;

export const AVATAR_HAIR_PALETTE = [
  { hex: '#24201f', name: '曜石黑' },
  { hex: '#4c3526', name: '深栗棕' },
  { hex: '#7a5338', name: '焦糖棕' },
  { hex: '#c79f66', name: '亚麻金' },
  { hex: '#9c3f34', name: '枫叶红' },
  { hex: '#4e5968', name: '雾灰蓝' },
  { hex: '#dcdde2', name: '银白' },
] as const;

export const AVATAR_BROW_STYLES = [
  { id: 'natural', label: '自然眉', desc: '柔和弧度' },
  { id: 'straight', label: '平直眉', desc: '利落平顺' },
  { id: 'thick', label: '浓密眉', desc: '厚重立体' },
  { id: 'arched', label: '微挑眉', desc: '眉峰上扬' },
] as const;

export type EyebrowStyleId = (typeof AVATAR_BROW_STYLES)[number]['id'];

export const ALL_BROW_STYLE_IDS: readonly EyebrowStyleId[] = AVATAR_BROW_STYLES.map((b) => b.id);

export const INTEREST_TAG_OPTIONS = [
  '城市漫步',
  '建筑摄影',
  '校园骑行',
  '咖啡馆探索',
  '街区共建',
  '夜景收藏',
  '旅行打卡',
  '室内布置',
] as const;

export type SkillKey = 'exploration' | 'photography' | 'cycling';

export interface PlayerSkillProgress {
  xp: number;
  level: number;
}

export interface PlayerAvatarConfig {
  variant: AvatarVariantId;
  tint: string;
  bottomTint: string;
  skinTone: string;
  hairColor: string;
  browStyle: EyebrowStyleId;
  heightScale: number;
  eyeColor?: string;
  shoesTint?: string;
  hairStyle?: Haircut | MpfbHairStyleId;
  topStyle?: MpfbTopStyleId;
  bottomStyle?: MpfbBottomStyleId;
  shoeStyle?: MpfbShoeStyleId;
  accessory?: MpfbAccessoryId;
  morphs?: Record<string, number>;
}

export interface PlayerBuff {
  id: string;
  label: string;
  expiresAt: string;
}

export type InventoryCategory = 'tool' | 'voucher' | 'outfit' | 'consumable' | 'souvenir';

export interface InventoryItem {
  id: string;
  name: string;
  category: InventoryCategory;
  quantity: number;
  description: string;
  equipped?: boolean;
}

export interface WalletTransaction {
  id: string;
  amount: number;
  reason: string;
  createdAt: string;
}

export interface PlayerPhotoRecord {
  photoId: string;
  playerId: string;
  title: string;
  regionId: string;
  cityName: string;
  districtName: string;
  lon: number;
  lat: number;
  takenAt: string;
  dataUrl: string;
}

export interface PlayerLifeState {
  home?:import('./home.js').Home;
  quests?: import('./quests.js').QuestProgress[];
  visits?: import('./exploration.js').Visit[];
  playerId: string;
  displayName: string;
  avatar: PlayerAvatarConfig;
  interests: string[];
  coins: number;
  skills: Record<SkillKey, PlayerSkillProgress>;
  buffs: PlayerBuff[];
  inventory: InventoryItem[];
  transactions: WalletTransaction[];
  photosCount: number;
  updatedAt: string;
}

export interface UpdateLifeProfileInput {
  displayName?: string;
  avatarVariant?: string;
  avatarTint?: string;
  bottomTint?: string;
  skinTone?: string;
  hairColor?: string;
  browStyle?: string;
  heightScale?: number;
  eyeColor?: string;
  shoesTint?: string;
  hairStyle?: string;
  topStyle?: string;
  bottomStyle?: string;
  shoeStyle?: string;
  accessory?: string;
  morphs?: Record<string, number>;
  interests?: string[];
}

export interface CreatePhotoInput {
  title?: string;
  regionId: string;
  cityName: string;
  districtName: string;
  lon: number;
  lat: number;
  dataUrl: string;
}

export const STARTER_COINS = 500;
export const PHOTO_REWARD_COINS = 20;
export const PHOTO_REWARD_XP = 15;
export const MAX_PLAYER_PHOTOS = 36;

export function isValidAvatarVariant(v: unknown): v is AvatarVariantId {
  return typeof v === 'string' && (ALL_AVATAR_VARIANT_IDS as readonly string[]).includes(v);
}

export function isValidBrowStyle(v: unknown): v is EyebrowStyleId {
  return typeof v === 'string' && (ALL_BROW_STYLE_IDS as readonly string[]).includes(v);
}

export function isValidHexTint(v: unknown): v is string {
  return typeof v === 'string' && /^#[0-9a-fA-F]{6}$/.test(v);
}

export function clampHeightScale(v: unknown): number {
  const n = typeof v === 'number' && Number.isFinite(v) ? v : 1;
  return Math.round(Math.max(0.92, Math.min(1.08, n)) * 100) / 100;
}

export function sanitizeInterests(raw: unknown): string[] {
  if (!Array.isArray(raw)) return [];
  const allowed = new Set<string>(INTEREST_TAG_OPTIONS);
  const out: string[] = [];
  for (const item of raw) {
    if (typeof item === 'string' && allowed.has(item) && !out.includes(item)) {
      out.push(item);
      if (out.length >= 3) break;
    }
  }
  return out;
}

export function xpToSkillLevel(xp: number): number {
  const safe = Math.max(0, Math.floor(Number.isFinite(xp) ? xp : 0));
  return Math.min(50, Math.floor(safe / 100) + 1);
}

import { umbrella } from './daily.js';
export function createStarterInventory(): InventoryItem[] {
  return [
    {...umbrella},
    {
      id: 'starter_phone',
      name: '随身手机',
      category: 'tool',
      quantity: 1,
      description: '随时查看世界地图、拍照留影、管理相册与日常账本。',
      equipped: true,
    },
    {
      id: 'starter_camera',
      name: '街景相机',
      category: 'tool',
      quantity: 1,
      description: '记录旅途风景与建筑瞬间，每次留影可获得摄影经验与生活币。',
      equipped: true,
    },
    {
      id: 'starter_wardrobe',
      name: '基础衣库通行证',
      category: 'outfit',
      quantity: 1,
      description: '已解锁 6 套基础版型与全套日常配色，可在角色工作台随时更换。',
      equipped: true,
    },
    {
      id: 'starter_home_voucher',
      name: '初始住所兑换券',
      category: 'voucher',
      quantity: 1,
      description: '可在手机「家园」中免费兑换一套私人住宅并布置家具。',
    },
    {
      id: 'starter_city_notebook',
      name: '旅人手账本',
      category: 'souvenir',
      quantity: 1,
      description: '记录你走过的城市、街区打卡与街景留影的随身纪念册。',
    },
  ];
}

export function createStarterLifeState(
  playerId: string,
  displayName: string,
  avatarVariant?: string,
  avatarTint?: string
): PlayerLifeState {
  const now = new Date().toISOString();
  return {
    playerId,
    displayName,
    avatar: {
      variant: isValidAvatarVariant(avatarVariant) ? avatarVariant : 'man_casual',
      tint: isValidHexTint(avatarTint) ? avatarTint : AVATAR_TINT_PALETTE[0].hex,
      bottomTint: AVATAR_BOTTOM_PALETTE[0].hex,
      skinTone: AVATAR_SKIN_PALETTE[1].hex,
      hairColor: AVATAR_HAIR_PALETTE[1].hex,
      browStyle: 'natural',
      heightScale: 1,
      eyeColor: AVATAR_EYE_PALETTE[0].hex,
      shoesTint: AVATAR_SHOES_PALETTE[0].hex,
      hairStyle: 'default',
      topStyle: 'top_hoodie',
      bottomStyle: 'bottom_jeans',
      shoeStyle: 'shoes_sneakers',
      accessory: 'acc_none',
      morphs: { ...DEFAULT_MPFB_MORPHS },
    },
    interests: ['城市漫步', '建筑摄影'],
    visits: [],
    coins: STARTER_COINS,
    skills: {
      exploration: { xp: 0, level: 1 },
      photography: { xp: 0, level: 1 },
      cycling: { xp: 0, level: 1 },
    },
    buffs: [],
    inventory: createStarterInventory(),
    transactions: [
      {
        id: 'tx_starter',
        amount: STARTER_COINS,
        reason: '新旅人启动生活金',
        createdAt: now,
      },
    ],
    photosCount: 0,
    updatedAt: now,
  };
}

export function randomAvatarConfig(): PlayerAvatarConfig {
  const pick = <T>(arr: readonly T[]): T => arr[Math.floor(Math.random() * arr.length)];
  return {
    variant: pick(ALL_AVATAR_VARIANT_IDS),
    tint: pick(AVATAR_TINT_PALETTE).hex,
    bottomTint: pick(AVATAR_BOTTOM_PALETTE).hex,
    skinTone: pick(AVATAR_SKIN_PALETTE).hex,
    hairColor: pick(AVATAR_HAIR_PALETTE).hex,
    browStyle: pick(ALL_BROW_STYLE_IDS),
    heightScale: clampHeightScale(0.95 + Math.random() * 0.1),
  };
}
