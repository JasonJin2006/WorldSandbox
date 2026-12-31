import type { AvatarVariantId } from './life.js';

export const RESIDENT_GEN_VERSION = 1;

export type NpcActivityKind = 'home' | 'work' | 'commute' | 'errand' | 'leisure' | 'social';
export type NpcPoseHint = 'idle' | 'walk' | 'seated' | 'wave' | 'talk';
export type NpcCommitmentStatus = 'pending' | 'fulfilled' | 'cancelled' | 'missed';
export type NpcInteractAction = 'greet' | 'directions' | 'chat' | 'invite' | 'fulfill' | 'cancel' | 'free';

export interface NpcScheduleSlot {
  /** Hour of day [0..24) */
  startHour: number;
  endHour: number;
  kind: NpcActivityKind;
  placeLabel: string;
  x: number;
  z: number;
  yaw: number;
  pose: NpcPoseHint;
  /** Whether the resident is rushing/occupied and may decline casual interruption */
  busy?: boolean;
  /** Optional short patrol radius in meters */
  wanderRadius?: number;
}

export interface ResidentProfile {
  id: string;
  genVersion: number;
  regionId: 'nl-amsterdam' | 'cn-bj-tsinghua' | 'cn-hk-mongkok';
  name: string;
  role: string;
  district: string;
  homeLabel: string;
  workLabel: string;
  bio: string;
  traits: string[];
  speechStyle: string;
  avatarVariant: AvatarVariantId;
  avatarTint: string;
  bottomTint: string;
  skinTone: string;
  hairColor: string;
  /** 0..1 baseline inclination to decline unsolicited stops when busy */
  reserveLevel: number;
  schedule: NpcScheduleSlot[];
}

export interface PublicWorldEvent {
  id: string;
  regionId: 'nl-amsterdam' | 'cn-bj-tsinghua' | 'cn-hk-mongkok';
  title: string;
  summary: string;
}

export interface ResidentNeedsSnapshot {
  energy: number;
  food: number;
  social: number;
  mood: number;
}

export interface ResidentRuntimeState {
  residentId: string;
  regionId: string;
  hour: number;
  kind: NpcActivityKind;
  placeLabel: string;
  x: number;
  z: number;
  yaw: number;
  pose: NpcPoseHint;
  busy: boolean;
  wanderRadius: number;
  needs: ResidentNeedsSnapshot;
}

/** Private directed attitude from one resident toward one specific player. Never exposed as RPG grind bar. */
export interface NpcRelationshipRecord {
  playerId: string;
  residentId: string;
  familiarity: number; // 0..100
  affection: number;   // 0..100
  trust: number;       // 0..100
  impressionSummary: string;
  notableMemories: string[];
  lastSpokenAt: number;
  lastUtteranceHash: string;
  updatedAt: number;
}

export interface NpcCommitmentRecord {
  id: string;
  residentId: string;
  playerId: string;
  title: string;
  regionId: string;
  placeLabel: string;
  x: number;
  z: number;
  /** Exclusive time slot key e.g. "2026-12-31T15:00" */
  slotKey: string;
  scheduledFor: number;
  deadlineAt: number;
  status: NpcCommitmentStatus;
  createdAt: number;
  updatedAt: number;
}

export interface NpcInteractRequest {
  residentId: string;
  regionId: string;
  action: NpcInteractAction;
  text?: string;
  slotKey?: string;
  nowMs?: number;
  /** Optional LLM-drafted reply & suggested intent; server/arbiter still decides authoritative outcome */
  proposedReply?: string;
  proposedIntent?: NpcInteractAction;
}

export interface NpcInteractResponse {
  residentId: string;
  accepted: boolean;
  refused: boolean;
  refuseReason?: string;
  reply: string;
  relationLabel: string;
  commitment?: NpcCommitmentRecord;
  settledCommitments?: NpcCommitmentRecord[];
  busySlotKeys: string[];
  authoritativeOutcome: 'ok' | 'refused_busy' | 'refused_trust' | 'slot_taken' | 'commitment_confirmed' | 'commitment_fulfilled' | 'commitment_cancelled' | 'repeated_ignored';
}

export const PUBLIC_WORLD_EVENTS: readonly PublicWorldEvent[] = [
  {
    id: 'evt_ams_canal_market',
    regionId: 'nl-amsterdam',
    title: '绅士运河晨间花市',
    summary: '运河沿岸今天摆出了新鲜郁金香与旧书摊，骑行路过的人比平时多。',
  },
  {
    id: 'evt_ams_bridge_sunset',
    regionId: 'nl-amsterdam',
    title: '运河拱桥光影季',
    summary: '傍晚拱桥两侧路灯会提前点亮，适合沿水岸散步拍照。',
  },
  {
    id: 'evt_thu_ginkgo',
    regionId: 'cn-bj-tsinghua',
    title: '清华学堂路银杏季',
    summary: '二校门到大礼堂一带的银杏叶正黄，不少同学在草坪边写生和骑行。',
  },
  {
    id: 'evt_thu_lecture',
    regionId: 'cn-bj-tsinghua',
    title: '大礼堂建筑史开放讲座',
    summary: '傍晚大礼堂有校园建筑与城市空间主题分享，路过可以听一会儿。',
  },
  {
    id: 'evt_mk_neon_night',
    regionId: 'cn-hk-mongkok',
    title: '荔枝角道街市晚市',
    summary: '傍晚后骑楼下灯牌全亮，街角士多和茶档都很热闹。',
  },
  {
    id: 'evt_mk_mtr_rush',
    regionId: 'cn-hk-mongkok',
    title: '旺角至太子段客流高峰',
    summary: '港铁出口周边傍晚人流密集，走内街骑楼会舒服不少。',
  },
];

export const REGION_DIRECTION_LANDMARKS: Record<string, Array<{ name: string; x: number; z: number; hint: string }>> = {
  'nl-amsterdam': [
    { name: '主运河石桥', x: 8, z: -12, hint: '沿着水面石岸直走就能看见弧形石桥。' },
    { name: '运河街角咖啡座', x: -24, z: 18, hint: '顺着红砖山墙往西走两段就到。' },
    { name: '中心广场', x: 32, z: 24, hint: '过桥后往东南方向拐进宽阔的石板广场。' },
  ],
  'cn-bj-tsinghua': [
    { name: '二校门', x: 0, z: 32, hint: '沿主轴林荫道往南直行就是白石二校门。' },
    { name: '大礼堂与大草坪', x: 0, z: -48, hint: '过了二校门一直向北走，穿过草坪就是大礼堂。' },
    { name: '清华学堂', x: 52, z: 14, hint: '二校门东侧不远处的红砖老楼。' },
  ],
  'cn-hk-mongkok': [
    { name: '荔枝角道骑楼长街', x: 122, z: -38, hint: '往东走过两个路口就能看到成排霓虹招牌和骑楼。' },
    { name: '界限街林荫道', x: -50, z: -88, hint: '一路向北走，树荫变多、路面变宽就是界限街。' },
    { name: '街角士多便利店', x: 18, z: 14, hint: '就在主街拐角处，门口有暖色灯箱。' },
  ],
};

/**
 * Stable, deterministic logical resident catalog (v1).
 * Unloading/reloading regions never re-rolls IDs, names, jobs, or appearances.
 */
export const RESIDENT_CATALOG: readonly ResidentProfile[] = [
  // --- Amsterdam (nl-amsterdam) ---
  {
    id: 'npc_ams_01',
    genVersion: RESIDENT_GEN_VERSION,
    regionId: 'nl-amsterdam',
    name: '布拉姆 · 范德梅尔',
    role: '运河旧书店主',
    district: '绅士运河西岸',
    homeLabel: '运河阁楼公寓',
    workLabel: '水岸旧书铺',
    bio: '在运河边守着一家二手建筑与地图书店，习惯清晨骑车买面包，下午在门口晒太阳。',
    traits: ['温和', '健谈', '熟知老街历史'],
    speechStyle: '从容礼貌，喜欢顺带聊起运河桥和老建筑',
    avatarVariant: 'man_casual2',
    avatarTint: '#6c584c',
    bottomTint: '#2d3848',
    skinTone: '#f5d6c3',
    hairColor: '#7a5338',
    reserveLevel: 0.2,
    schedule: [
      { startHour: 0, endHour: 8, kind: 'home', placeLabel: '运河西岸公寓门口', x: -16, z: 14, yaw: 0.6, pose: 'idle', busy: true },
      { startHour: 8, endHour: 12, kind: 'work', placeLabel: '水岸旧书铺前', x: -12, z: 6, yaw: 1.1, pose: 'idle', wanderRadius: 2.2 },
      { startHour: 12, endHour: 14, kind: 'leisure', placeLabel: '运河石桥旁', x: 6, z: -8, yaw: -0.4, pose: 'walk', wanderRadius: 4.0 },
      { startHour: 14, endHour: 19, kind: 'work', placeLabel: '水岸旧书铺前', x: -12, z: 6, yaw: 1.1, pose: 'idle', wanderRadius: 2.5 },
      { startHour: 19, endHour: 24, kind: 'leisure', placeLabel: '运河晚风步栈', x: -6, z: 18, yaw: 0.2, pose: 'seated' },
    ],
  },
  {
    id: 'npc_ams_02',
    genVersion: RESIDENT_GEN_VERSION,
    regionId: 'nl-amsterdam',
    name: '苏菲 · 德弗里斯',
    role: '自由建筑摄影师',
    district: '运河中心桥区',
    homeLabel: '红砖顶层画室',
    workLabel: '运河沿岸采风',
    bio: '常背着胶片机记录阿姆斯特丹的山墙立面和清晨倒影，赶光线时不太喜欢被打断。',
    traits: ['专注', '直爽', '热爱光影'],
    speechStyle: '利落干脆，聊到构图和光线会明显热络起来',
    avatarVariant: 'woman_casual',
    avatarTint: '#b85c43',
    bottomTint: '#34373d',
    skinTone: '#eac0a4',
    hairColor: '#4c3526',
    reserveLevel: 0.45,
    schedule: [
      { startHour: 0, endHour: 7, kind: 'home', placeLabel: '红砖画室楼下', x: 18, z: 16, yaw: -1.2, pose: 'idle', busy: true },
      { startHour: 7, endHour: 10, kind: 'commute', placeLabel: '主运河石桥', x: 10, z: -10, yaw: -0.8, pose: 'walk', busy: true, wanderRadius: 5.0 },
      { startHour: 10, endHour: 16, kind: 'work', placeLabel: '运河东岸采风点', x: 16, z: 4, yaw: -1.5, pose: 'idle', wanderRadius: 3.5 },
      { startHour: 16, endHour: 20, kind: 'leisure', placeLabel: '桥畔咖啡座', x: 4, z: 14, yaw: 2.4, pose: 'seated' },
      { startHour: 20, endHour: 24, kind: 'home', placeLabel: '红砖画室楼下', x: 18, z: 16, yaw: -1.2, pose: 'idle', busy: true },
    ],
  },
  {
    id: 'npc_ams_03',
    genVersion: RESIDENT_GEN_VERSION,
    regionId: 'nl-amsterdam',
    name: '亨德里克 · 扬森',
    role: '市政水务工程师',
    district: '运河闸口北段',
    homeLabel: '北岸联排住宅',
    workLabel: '运河驳岸巡检',
    bio: '负责运河水位与古桥维护，说话务实有条理，巡检赶工时会直接婉拒闲聊。',
    traits: ['务实', '守时', '略显严肃'],
    speechStyle: '简短准确，重视约定和时间观念',
    avatarVariant: 'man_suit',
    avatarTint: '#3b658f',
    bottomTint: '#34373d',
    skinTone: '#f5d6c3',
    hairColor: '#4e5968',
    reserveLevel: 0.65,
    schedule: [
      { startHour: 0, endHour: 8, kind: 'home', placeLabel: '北岸住宅门前', x: -4, z: -26, yaw: 0.1, pose: 'idle', busy: true },
      { startHour: 8, endHour: 11, kind: 'work', placeLabel: '北段石桥巡检', x: 2, z: -20, yaw: 0.4, pose: 'walk', busy: true, wanderRadius: 4.0 },
      { startHour: 11, endHour: 17, kind: 'work', placeLabel: '运河中段水岸', x: -8, z: -12, yaw: 1.3, pose: 'idle', wanderRadius: 2.5 },
      { startHour: 17, endHour: 21, kind: 'social', placeLabel: '广场长椅', x: 12, z: 10, yaw: -2.1, pose: 'seated' },
      { startHour: 21, endHour: 24, kind: 'home', placeLabel: '北岸住宅门前', x: -4, z: -26, yaw: 0.1, pose: 'idle', busy: true },
    ],
  },

  // --- Tsinghua (cn-bj-tsinghua) ---
  {
    id: 'npc_thu_01',
    genVersion: RESIDENT_GEN_VERSION,
    regionId: 'cn-bj-tsinghua',
    name: '林知远',
    role: '建筑学院研究生',
    district: '二校门与大礼堂中轴',
    homeLabel: '紫荆学生公寓',
    workLabel: '建筑馆绘图室',
    bio: '正在做校园历史建筑测绘，经常在二校门和清华学堂附近拿着速写本观察立面比例。',
    traits: ['友善', '细致', '乐于指路'],
    speechStyle: '自然随和的校园口吻，熟悉每栋老建筑的位置',
    avatarVariant: 'man_casual',
    avatarTint: '#4b7a62',
    bottomTint: '#2d3848',
    skinTone: '#eac0a4',
    hairColor: '#24201f',
    reserveLevel: 0.2,
    schedule: [
      { startHour: 0, endHour: 8, kind: 'home', placeLabel: '林荫道北口', x: -12, z: -16, yaw: 0.3, pose: 'idle', busy: true },
      { startHour: 8, endHour: 12, kind: 'work', placeLabel: '二校门东侧草坪', x: 10, z: 22, yaw: -0.6, pose: 'idle', wanderRadius: 3.0 },
      { startHour: 12, endHour: 14, kind: 'errand', placeLabel: '学堂路银杏道', x: 18, z: 10, yaw: 1.4, pose: 'walk', wanderRadius: 4.5 },
      { startHour: 14, endHour: 19, kind: 'work', placeLabel: '大礼堂前草坪', x: -8, z: -22, yaw: 0.4, pose: 'idle', wanderRadius: 3.0 },
      { startHour: 19, endHour: 24, kind: 'leisure', placeLabel: '二校门广场长椅', x: -10, z: 26, yaw: 0.8, pose: 'seated' },
    ],
  },
  {
    id: 'npc_thu_02',
    genVersion: RESIDENT_GEN_VERSION,
    regionId: 'cn-bj-tsinghua',
    name: '周明月',
    role: '自动化系博士生',
    district: '大礼堂西侧',
    homeLabel: '校内研究生宿舍',
    workLabel: '中央主楼实验室',
    bio: '平时忙着调实验和赶组会，赶路时步子很快，但下午茶歇在草坪边放松时很健谈。',
    traits: ['效率至上', '真诚', '喜欢咖啡'],
    speechStyle: '简洁明了，忙的时候会直接说明赶时间',
    avatarVariant: 'woman_formal',
    avatarTint: '#5f6f8a',
    bottomTint: '#34373d',
    skinTone: '#f5d6c3',
    hairColor: '#24201f',
    reserveLevel: 0.55,
    schedule: [
      { startHour: 0, endHour: 8, kind: 'home', placeLabel: '西侧林荫路', x: -24, z: 8, yaw: 1.0, pose: 'idle', busy: true },
      { startHour: 8, endHour: 11, kind: 'commute', placeLabel: '中轴主干道', x: -6, z: 10, yaw: 0.0, pose: 'walk', busy: true, wanderRadius: 4.0 },
      { startHour: 11, endHour: 15, kind: 'work', placeLabel: '学堂路西侧', x: -16, z: -8, yaw: 0.9, pose: 'idle', wanderRadius: 2.5 },
      { startHour: 15, endHour: 19, kind: 'leisure', placeLabel: '大草坪树荫下', x: 12, z: -12, yaw: -0.7, pose: 'seated' },
      { startHour: 19, endHour: 24, kind: 'work', placeLabel: '西侧林荫路', x: -24, z: 8, yaw: 1.0, pose: 'idle', busy: true },
    ],
  },
  {
    id: 'npc_thu_03',
    genVersion: RESIDENT_GEN_VERSION,
    regionId: 'cn-bj-tsinghua',
    name: '陈伯',
    role: '老校门园林养护员',
    district: '二校门周边',
    homeLabel: '校内老家属区',
    workLabel: '校园绿地养护',
    bio: '在园子里照看银杏和草坪二十多年，认得每一条近路，对有礼貌的访客很热情。',
    traits: ['热心', '慢节奏', '念旧'],
    speechStyle: '亲切朴实，喜欢提醒人注意天气和季节变化',
    avatarVariant: 'man_casual2',
    avatarTint: '#a8834d',
    bottomTint: '#5c5f66',
    skinTone: '#deb08c',
    hairColor: '#dcdde2',
    reserveLevel: 0.15,
    schedule: [
      { startHour: 0, endHour: 6, kind: 'home', placeLabel: '家属区路口', x: 26, z: 24, yaw: -1.5, pose: 'idle', busy: true },
      { startHour: 6, endHour: 12, kind: 'work', placeLabel: '二校门前绿地', x: -6, z: 28, yaw: 0.5, pose: 'walk', wanderRadius: 3.5 },
      { startHour: 12, endHour: 15, kind: 'leisure', placeLabel: '银杏树下石凳', x: 14, z: 18, yaw: -1.2, pose: 'seated' },
      { startHour: 15, endHour: 19, kind: 'work', placeLabel: '清华学堂前花坛', x: 22, z: 6, yaw: -0.9, pose: 'idle', wanderRadius: 3.0 },
      { startHour: 19, endHour: 24, kind: 'home', placeLabel: '家属区路口', x: 26, z: 24, yaw: -1.5, pose: 'idle' },
    ],
  },

  // --- Hong Kong Mong Kok (cn-hk-mongkok) ---
  {
    id: 'npc_mk_01',
    genVersion: RESIDENT_GEN_VERSION,
    regionId: 'cn-hk-mongkok',
    name: '阿杰（梁志杰）',
    role: '街角茶档与士多帮手',
    district: '旺角街角',
    homeLabel: '唐楼三楼单位',
    workLabel: '街角士多',
    bio: '从小在旺角长大，熟透附近每条横街窄巷和港铁出口，说话爽朗带点港式烟火气。',
    traits: ['爽朗', '熟路', '讲义气'],
    speechStyle: '利落热络，爱推荐街角冻柠茶和近路',
    avatarVariant: 'man_casual',
    avatarTint: '#b85c43',
    bottomTint: '#2d3848',
    skinTone: '#deb08c',
    hairColor: '#24201f',
    reserveLevel: 0.2,
    schedule: [
      { startHour: 0, endHour: 7, kind: 'home', placeLabel: '唐楼骑楼口', x: 12, z: 8, yaw: -0.5, pose: 'idle', busy: true },
      { startHour: 7, endHour: 13, kind: 'work', placeLabel: '街角士多门口', x: 16, z: 12, yaw: -0.8, pose: 'idle', wanderRadius: 2.2 },
      { startHour: 13, endHour: 16, kind: 'errand', placeLabel: '旺角主街人行道', x: 26, z: -6, yaw: 0.6, pose: 'walk', wanderRadius: 4.5 },
      { startHour: 16, endHour: 22, kind: 'work', placeLabel: '街角士多门口', x: 16, z: 12, yaw: -0.8, pose: 'idle', wanderRadius: 2.5 },
      { startHour: 22, endHour: 24, kind: 'leisure', placeLabel: '霓虹骑楼下', x: 8, z: -4, yaw: 0.3, pose: 'idle' },
    ],
  },
  {
    id: 'npc_mk_02',
    genVersion: RESIDENT_GEN_VERSION,
    regionId: 'cn-hk-mongkok',
    name: '许嘉欣',
    role: '平面设计师',
    district: '荔枝角道一带',
    homeLabel: '太子旧楼工作室',
    workLabel: '霓虹招牌与视觉设计',
    bio: '沉迷研究香港霓虹字体与旧式招牌排版，上下班高峰匆匆忙忙，晚间逛市集时很愿意聊设计。',
    traits: ['敏锐', '独立', '节奏快'],
    speechStyle: '干练礼貌，忙的时候会礼貌致歉先走一步',
    avatarVariant: 'woman_suit',
    avatarTint: '#3a3f4a',
    bottomTint: '#34373d',
    skinTone: '#f5d6c3',
    hairColor: '#4c3526',
    reserveLevel: 0.5,
    schedule: [
      { startHour: 0, endHour: 8, kind: 'home', placeLabel: '太子街口', x: -14, z: -18, yaw: 0.5, pose: 'idle', busy: true },
      { startHour: 8, endHour: 11, kind: 'commute', placeLabel: '港铁站外人行道', x: -4, z: -6, yaw: 1.1, pose: 'walk', busy: true, wanderRadius: 4.0 },
      { startHour: 11, endHour: 18, kind: 'work', placeLabel: '荔枝角道骑楼', x: 24, z: -14, yaw: -1.1, pose: 'idle', wanderRadius: 3.0 },
      { startHour: 18, endHour: 22, kind: 'leisure', placeLabel: '旺角街市口', x: 4, z: 10, yaw: 0.2, pose: 'walk', wanderRadius: 3.5 },
      { startHour: 22, endHour: 24, kind: 'home', placeLabel: '太子街口', x: -14, z: -18, yaw: 0.5, pose: 'idle', busy: true },
    ],
  },
  {
    id: 'npc_mk_03',
    genVersion: RESIDENT_GEN_VERSION,
    regionId: 'cn-hk-mongkok',
    name: '黄阿姨',
    role: '花墟与街市熟客',
    district: '界限街南侧',
    homeLabel: '界限街唐楼',
    workLabel: '街市采买与邻里联络',
    bio: '每天上午去街市挑新鲜蔬果和鲜花，最清楚附近哪家烧腊排队短、哪条街风大。',
    traits: ['热心肠', '细心', '重人情'],
    speechStyle: '家常亲切，聊熟了会主动关心你吃没吃饭',
    avatarVariant: 'woman_casual',
    avatarTint: '#8c4b52',
    bottomTint: '#5c5f66',
    skinTone: '#eac0a4',
    hairColor: '#4e5968',
    reserveLevel: 0.25,
    schedule: [
      { startHour: 0, endHour: 7, kind: 'home', placeLabel: '界限街路口', x: -22, z: -26, yaw: 0.4, pose: 'idle', busy: true },
      { startHour: 7, endHour: 12, kind: 'errand', placeLabel: '街市骑楼旁', x: -6, z: 12, yaw: 0.9, pose: 'walk', wanderRadius: 3.5 },
      { startHour: 12, endHour: 16, kind: 'leisure', placeLabel: '骑楼阴凉处', x: -12, z: 2, yaw: 0.2, pose: 'seated' },
      { startHour: 16, endHour: 20, kind: 'social', placeLabel: '旺角街角', x: 6, z: 18, yaw: -0.6, pose: 'idle', wanderRadius: 2.5 },
      { startHour: 20, endHour: 24, kind: 'home', placeLabel: '界限街路口', x: -22, z: -26, yaw: 0.4, pose: 'idle' },
    ],
  },
];

export function getResidentById(id: string): ResidentProfile | undefined {
  return RESIDENT_CATALOG.find((r) => r.id === id);
}

export function getResidentsByRegion(regionId: string): ResidentProfile[] {
  return RESIDENT_CATALOG.filter((r) => r.regionId === regionId);
}

export function getPublicEventsByRegion(regionId: string): PublicWorldEvent[] {
  return PUBLIC_WORLD_EVENTS.filter((e) => e.regionId === regionId);
}

/**
 * Analytical state evaluation at decision timestamp `nowMs`.
 * Supports multi-month jumps with zero day-by-day replay and zero hunger debt accumulation.
 */
export function evaluateResidentState(
  resident: ResidentProfile,
  nowMs: number,
  activeCommitments: readonly NpcCommitmentRecord[] = [],
): ResidentRuntimeState {
  const d = new Date(nowMs);
  const hour = d.getHours() + d.getMinutes() / 60;

  // Check if there is an active pending commitment right now (within 30 min before to deadline)
  const activeCommit = activeCommitments.find(
    (c) =>
      c.residentId === resident.id &&
      c.status === 'pending' &&
      nowMs >= c.scheduledFor - 30 * 60 * 1000 &&
      nowMs <= c.deadlineAt,
  );

  const slot =
    resident.schedule.find((s) => hour >= s.startHour && hour < s.endHour) ||
    resident.schedule[0];

  // Analytical daily needs curve (bounded 35..95, never accumulates offline debt)
  const wakePhase = Math.sin(((hour - 7) / 24) * Math.PI * 2);
  const mealCycle = Math.cos(((hour - 12.5) / 6) * Math.PI * 2);
  const needs: ResidentNeedsSnapshot = {
    energy: Math.round(68 + 22 * Math.max(-0.8, wakePhase)),
    food: Math.round(72 + 18 * mealCycle),
    social: Math.round(64 + 14 * Math.sin(((hour - 15) / 12) * Math.PI)),
    mood: Math.round(74 + 12 * Math.cos(((hour - 16) / 24) * Math.PI * 2)),
  };

  if (activeCommit) {
    return {
      residentId: resident.id,
      regionId: resident.regionId,
      hour,
      kind: 'social',
      placeLabel: activeCommit.placeLabel,
      x: activeCommit.x,
      z: activeCommit.z,
      yaw: slot.yaw,
      pose: 'idle',
      busy: false,
      wanderRadius: 0.8,
      needs,
    };
  }

  return {
    residentId: resident.id,
    regionId: resident.regionId,
    hour,
    kind: slot.kind,
    placeLabel: slot.placeLabel,
    x: slot.x,
    z: slot.z,
    yaw: slot.yaw,
    pose: slot.pose,
    busy: Boolean(slot.busy),
    wanderRadius: slot.wanderRadius ?? 0,
    needs,
  };
}

/**
 * Settle any pending commitments whose deadline has passed (works across offline days/months).
 */
export function settleCommitments(
  commitments: readonly NpcCommitmentRecord[],
  nowMs: number,
): { updated: NpcCommitmentRecord[]; newlyMissed: NpcCommitmentRecord[] } {
  const newlyMissed: NpcCommitmentRecord[] = [];
  const updated = commitments.map((c) => {
    if (c.status === 'pending' && nowMs > c.deadlineAt) {
      const settled: NpcCommitmentRecord = { ...c, status: 'missed', updatedAt: nowMs };
      newlyMissed.push(settled);
      return settled;
    }
    return c;
  });
  return { updated, newlyMissed };
}

export function createDefaultRelationship(playerId: string, residentId: string, nowMs: number): NpcRelationshipRecord {
  return {
    playerId,
    residentId,
    familiarity: 0,
    affection: 45,
    trust: 30,
    impressionSummary: '初次打照面。',
    notableMemories: [],
    lastSpokenAt: 0,
    lastUtteranceHash: '',
    updatedAt: nowMs,
  };
}

/** Qualitative relation label only — never exposes RPG numeric grind progress */
export function relationshipQualitativeLabel(rel: NpcRelationshipRecord): string {
  if (rel.familiarity < 8) return '陌生居民';
  if (rel.affection < 32) return '略有隔阂';
  if (rel.familiarity >= 55 && rel.trust >= 62 && rel.affection >= 68) return '信赖的朋友';
  if (rel.familiarity >= 30 && rel.affection >= 58) return '熟络的街坊';
  if (rel.familiarity >= 15) return '眼熟的居民';
  return '初识居民';
}

export function computeUtteranceHash(action: NpcInteractAction, text = ''): string {
  const norm = `${action}:${text.trim().toLowerCase().replace(/[\s，。！？,.!?]+/g, '')}`;
  let h = 2166136261;
  for (let i = 0; i < norm.length; i++) {
    h ^= norm.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return (h >>> 0).toString(16);
}

/**
 * Compress ordinary impressions across long time gaps while keeping notable shared memories intact.
 */
export function compressRelationshipForElapsedTime(
  rel: NpcRelationshipRecord,
  nowMs: number,
  missedCount: number,
): NpcRelationshipRecord {
  const next: NpcRelationshipRecord = {
    ...rel,
    notableMemories: [...rel.notableMemories],
  };
  if (rel.lastSpokenAt > 0) {
    const daysAway = (nowMs - rel.lastSpokenAt) / (24 * 60 * 60 * 1000);
    if (daysAway >= 14) {
      // Ordinary recency cools gently toward baseline, never erasing notable shared experiences
      next.familiarity = Math.max(8, Math.round(next.familiarity * 0.92));
      next.impressionSummary =
        next.notableMemories.length > 0
          ? `隔了${Math.floor(daysAway)}天再见，仍记得之前的共同经历。`
          : `隔了一阵子没在街上碰面，模模糊糊有点眼熟。`;
    }
  }
  if (missedCount > 0) {
    next.trust = Math.max(5, next.trust - 12 * missedCount);
    next.affection = Math.max(15, next.affection - 5 * missedCount);
    const note = `有一次约定没能按时赴约`;
    if (!next.notableMemories.includes(note)) {
      next.notableMemories = [note, ...next.notableMemories].slice(0, 8);
    }
    next.impressionSummary = '上次约好的时间没见到人，心里有点介意。';
  }
  return next;
}

export function buildSlotKey(nowMs: number, hoursAhead = 1): { slotKey: string; scheduledFor: number; deadlineAt: number; label: string } {
  const target = new Date(nowMs + hoursAhead * 60 * 60 * 1000);
  target.setMinutes(0, 0, 0);
  const y = target.getFullYear();
  const m = String(target.getMonth() + 1).padStart(2, '0');
  const d = String(target.getDate()).padStart(2, '0');
  const hh = String(target.getHours()).padStart(2, '0');
  return {
    slotKey: `${y}-${m}-${d}T${hh}:00`,
    scheduledFor: target.getTime(),
    deadlineAt: target.getTime() + 45 * 60 * 1000,
    label: `${hh}:00`,
  };
}

export function inferActionFromText(action: NpcInteractAction, text = ''): NpcInteractAction {
  if (action !== 'free') return action;
  const t = text.trim();
  if (/怎么走|在哪|路|方向|怎么去|近路|地铁/.test(t)) return 'directions';
  if (/取消|不去了|改天|鸽/.test(t)) return 'cancel';
  if (/我来了|赴约|到了|按约/.test(t)) return 'fulfill';
  if (/约|一起|见面|喝一杯|喝茶|逛|同行/.test(t)) return 'invite';
  if (/你好|嗨|早|晚上好|打招呼|认识/.test(t)) return 'greet';
  return 'chat';
}

export interface ArbitrateNpcInteractionInput {
  resident: ResidentProfile;
  state: ResidentRuntimeState;
  relationship: NpcRelationshipRecord;
  playerCommitments: NpcCommitmentRecord[];
  /** All pending slot keys for this resident across ALL players (ids hidden) */
  allOccupiedSlotKeys: string[];
  request: NpcInteractRequest;
  nowMs: number;
}

export interface ArbitrateNpcInteractionResult {
  response: NpcInteractResponse;
  nextRelationship: NpcRelationshipRecord;
  createdCommitment?: NpcCommitmentRecord;
  updatedCommitment?: NpcCommitmentRecord;
}

/**
 * Authoritative native + BYOK-compatible NPC interaction arbiter.
 * - Works 100% natively without any LLM.
 * - When BYOK provides `proposedReply` / `proposedIntent`, validates willingness,
 *   dedup, and exclusive commitment slots before accepting or overriding!
 */
export function arbitrateNpcInteraction(
  input: ArbitrateNpcInteractionInput,
): ArbitrateNpcInteractionResult {
  const { resident, state, allOccupiedSlotKeys, request, nowMs } = input;
  const { updated: settledList, newlyMissed } = settleCommitments(input.playerCommitments, nowMs);
  let rel = compressRelationshipForElapsedTime(input.relationship, nowMs, newlyMissed.length);

  const effectiveAction = inferActionFromText(request.proposedIntent || request.action, request.text);
  const uttHash = computeUtteranceHash(effectiveAction, request.text || '');
  const isRepeated =
    rel.lastUtteranceHash === uttHash && nowMs - rel.lastSpokenAt < 5 * 60 * 1000;

  const pendingOwn = settledList.find((c) => c.residentId === resident.id && c.status === 'pending');
  const publicEvents = getPublicEventsByRegion(resident.regionId);
  const landmarks = REGION_DIRECTION_LANDMARKS[resident.regionId] || [];

  const finalize = (
    outcome: NpcInteractResponse['authoritativeOutcome'],
    reply: string,
    opts?: {
      accepted?: boolean;
      refused?: boolean;
      refuseReason?: string;
      createdCommitment?: NpcCommitmentRecord;
      updatedCommitment?: NpcCommitmentRecord;
    },
  ): ArbitrateNpcInteractionResult => {
    rel.lastSpokenAt = nowMs;
    rel.lastUtteranceHash = uttHash;
    rel.updatedAt = nowMs;
    const busySlotKeys = Array.from(
      new Set([
        ...allOccupiedSlotKeys,
        ...(opts?.createdCommitment ? [opts.createdCommitment.slotKey] : []),
      ]),
    );
    return {
      response: {
        residentId: resident.id,
        accepted: opts?.accepted ?? true,
        refused: opts?.refused ?? false,
        refuseReason: opts?.refuseReason,
        reply,
        relationLabel: relationshipQualitativeLabel(rel),
        commitment: opts?.createdCommitment || opts?.updatedCommitment || pendingOwn,
        settledCommitments: newlyMissed.length ? newlyMissed : undefined,
        busySlotKeys,
        authoritativeOutcome: outcome,
      },
      nextRelationship: rel,
      createdCommitment: opts?.createdCommitment,
      updatedCommitment: opts?.updatedCommitment,
    };
  };

  // 1) Busy / rushing refusal check (except fulfilling/cancelling an existing commitment)
  if (
    state.busy &&
    effectiveAction !== 'fulfill' &&
    effectiveAction !== 'cancel' &&
    rel.familiarity < 35
  ) {
    const busyReply =
      resident.reserveLevel >= 0.5
        ? `抱歉，我这会儿正赶着处理手头的事（${state.placeLabel}），晚点有空再聊吧。`
        : `不好意思呀，我现在有点赶时间，等我忙完这阵在街上遇到再聊。`;
    return finalize('refused_busy', busyReply, {
      accepted: false,
      refused: true,
      refuseReason: 'busy',
    });
  }

  // 2) Fulfill pending commitment
  if (effectiveAction === 'fulfill' && pendingOwn) {
    const done: NpcCommitmentRecord = { ...pendingOwn, status: 'fulfilled', updatedAt: nowMs };
    rel.familiarity = Math.min(100, rel.familiarity + 12);
    rel.affection = Math.min(100, rel.affection + 10);
    rel.trust = Math.min(100, rel.trust + 14);
    const mem = `按约在${done.placeLabel}见了面`;
    if (!rel.notableMemories.includes(mem)) {
      rel.notableMemories = [mem, ...rel.notableMemories].slice(0, 8);
    }
    rel.impressionSummary = `很守信用，按约在${done.placeLabel}碰了面。`;
    const reply =
      request.proposedReply?.trim() ||
      `你来得正好！我就在${done.placeLabel}这边等你，真高兴你按约过来了。`;
    return finalize('commitment_fulfilled', reply, { updatedCommitment: done });
  }

  // 3) Cancel pending commitment
  if (effectiveAction === 'cancel' && pendingOwn) {
    const cancelled: NpcCommitmentRecord = { ...pendingOwn, status: 'cancelled', updatedAt: nowMs };
    rel.trust = Math.max(10, rel.trust - 3);
    rel.impressionSummary = '提前告知取消了约定，虽然有点可惜，但还算有交代。';
    const reply =
      request.proposedReply?.trim() ||
      `没关系，提前说一声就好。我先忙自己的安排，改天有空再约。`;
    return finalize('commitment_cancelled', reply, { updatedCommitment: cancelled });
  }

  // 4) Invite to schedule an exclusive meetup commitment
  if (effectiveAction === 'invite') {
    const slotInfo = request.slotKey
      ? {
          slotKey: request.slotKey,
          scheduledFor: Date.parse(request.slotKey) || nowMs + 60 * 60 * 1000,
          deadlineAt: (Date.parse(request.slotKey) || nowMs + 60 * 60 * 1000) + 45 * 60 * 1000,
          label: request.slotKey.slice(11, 16) || '稍后',
        }
      : buildSlotKey(nowMs, 1);

    // Check exclusive slot conflict across ALL players (without revealing who booked it!)
    if (allOccupiedSlotKeys.includes(slotInfo.slotKey)) {
      return finalize(
        'slot_taken',
        `真不巧，${slotInfo.label} 这个时段我已经另有安排了，没法再约，要不换个时间？`,
        { accepted: false, refused: true, refuseReason: 'slot_taken' },
      );
    }

    // Check willingness / trust threshold for strangers with high reserve
    if (resident.reserveLevel >= 0.6 && rel.familiarity < 10 && rel.trust < 35) {
      return finalize(
        'refused_trust',
        `我们刚打照面，我平时行程比较固定，先多聊几回熟络些再约吧。`,
        { accepted: false, refused: true, refuseReason: 'low_trust' },
      );
    }

    const created: NpcCommitmentRecord = {
      id: `cmt_${resident.id}_${nowMs.toString(36)}`,
      residentId: resident.id,
      playerId: rel.playerId,
      title: `与${resident.name}在${state.placeLabel}碰面`,
      regionId: resident.regionId,
      placeLabel: state.placeLabel,
      x: state.x,
      z: state.z,
      slotKey: slotInfo.slotKey,
      scheduledFor: slotInfo.scheduledFor,
      deadlineAt: slotInfo.deadlineAt,
      status: 'pending',
      createdAt: nowMs,
      updatedAt: nowMs,
    };
    if (!isRepeated) {
      rel.familiarity = Math.min(100, rel.familiarity + 6);
      rel.trust = Math.min(100, rel.trust + 4);
    }
    const mem = `约好 ${slotInfo.label} 在${state.placeLabel}碰面`;
    if (!rel.notableMemories.includes(mem)) {
      rel.notableMemories = [mem, ...rel.notableMemories].slice(0, 8);
    }
    rel.impressionSummary = `刚约好 ${slotInfo.label} 在${state.placeLabel}见。`;
    const reply =
      request.proposedReply?.trim() ||
      `好啊，那就说定了，${slotInfo.label} 我在${state.placeLabel}这边等你。`;
    return finalize('commitment_confirmed', reply, { createdCommitment: created });
  }

  // 5) Repeated same utterance: never farm relationship points!
  if (isRepeated) {
    return finalize(
      'repeated_ignored',
      request.proposedReply?.trim() || `刚才好像聊过这句啦，还有别的想问的吗？`,
    );
  }

  // 6) Directions (grounded in real region landmarks!)
  if (effectiveAction === 'directions') {
    rel.familiarity = Math.min(100, rel.familiarity + 4);
    rel.affection = Math.min(100, rel.affection + 2);
    const q = (request.text || '').trim();
    const matched = landmarks.find((l) => q && l.name.includes(q)) || landmarks[0];
    const dirLine = matched
      ? `想去「${matched.name}」的话，${matched.hint}我在${resident.district}这边常走，挺好认的。`
      : `沿着主街顺着路标走就行，这边街区不算绕。`;
    return finalize('ok', request.proposedReply?.trim() || dirLine);
  }

  // 7) Greeting or general chat (grounded in persona + public region events + private memory)
  rel.familiarity = Math.min(100, rel.familiarity + 5);
  rel.affection = Math.min(100, rel.affection + 3);
  if (rel.familiarity >= 15) {
    rel.trust = Math.min(100, rel.trust + 2);
  }

  const evt = publicEvents.length > 0 ? publicEvents[Math.floor(state.hour) % publicEvents.length] : null;
  const userText = (request.text || '').trim();
  if (userText.length >= 4 && effectiveAction === 'chat') {
    const shortNote = `聊起过「${userText.slice(0, 18)}」`;
    if (!rel.notableMemories.includes(shortNote)) {
      rel.notableMemories = [shortNote, ...rel.notableMemories].slice(0, 8);
    }
    rel.impressionSummary = `最近在${state.placeLabel}聊过天，话题挺合拍。`;
  }

  let nativeReply = '';
  if (effectiveAction === 'greet') {
    if (newlyMissed.length > 0) {
      nativeReply = `好久不见……上次约好的时间我等了一阵没见着你。我是${resident.name}，今天在${state.placeLabel}这边。`;
    } else if (rel.familiarity >= 20) {
      nativeReply = `又碰面啦！我刚在${state.placeLabel}附近转悠。${evt ? `听说最近有「${evt.title}」，${evt.summary}` : ''}`;
    } else {
      nativeReply = `你好，我是${resident.name}，平时在${resident.workLabel}一带当${resident.role}。有什么想打听的吗？`;
    }
  } else {
    nativeReply = evt
      ? `我平时主要在${resident.workLabel}忙活（${resident.role}）。说到最近街上的事，「${evt.title}」挺热闹的——${evt.summary}`
      : `我平时在${resident.workLabel}一带当${resident.role}，今天正好在${state.placeLabel}这边歇会儿。`;
  }

  return finalize('ok', request.proposedReply?.trim() || nativeReply);
}
