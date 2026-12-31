import type { GeoCoord } from './coords.js';

export type WorldKind = 'real-earth' | 'parallel-earth' | 'fictional-planet';

export interface WorldRules {
  allowFastTravel: boolean;
  allowPvP: boolean;
  allowDestruction: boolean;
  allowPlayerBuildPR: boolean;
  clockScale: number; // 1 = real-time, 24 = 1 real hour = 1 game day
}

export interface WorldDefinition {
  worldId: string;
  name: string;
  kind: WorldKind;
  paletteId: 'spring' | 'autumn' | 'twilight';
  rules: WorldRules;
  inheritsCanonicalGeometry: boolean;
}

export interface RegionAnchor {
  regionId: string;
  cityName: string;
  districtName: string;
  countryName: string;
  origin: GeoCoord;
  spawn: [number, number, number];
  tilesetUrl?: string;
  dataSourceAttribution: string;
  supportsGlbBuildingEdit?: boolean;
}

export type RevisionStatus = 'draft' | 'checking' | 'pending_review' | 'merged' | 'rejected' | 'reverted';

/** Lightweight Git-PR-like revision for canonical buildings */
export interface BuildingRevision {
  revisionId: string;
  buildingId: string;
  parentRevisionId?: string;
  authorAccountId: string;
  status: RevisionStatus;
  source: 'params' | 'blender_glb' | 'ai_glb';
  createdAt: string;
}

export const DEFAULT_WORLD: WorldDefinition = {
  worldId: 'earth-lowpoly-main',
  name: '地球 · Low Poly 主世界',
  kind: 'real-earth',
  paletteId: 'spring',
  rules: {
    allowFastTravel: true,
    allowPvP: false,
    allowDestruction: false,
    allowPlayerBuildPR: true,
    clockScale: 1,
  },
  inheritsCanonicalGeometry: true,
};

export const NL_AMSTERDAM_REGION: RegionAnchor = {
  regionId: 'nl-amsterdam',
  cityName: '阿姆斯特丹',
  districtName: '中心区',
  countryName: '荷兰',
  origin: { lon: 4.88943, lat: 52.37073, alt: 0 },
  spawn: [-21, 0, 29],
  dataSourceAttribution: '© 3DBAG by tudelft3d and 3DGI (CC BY 4.0) · BGT / PDOK · Blender 离线精修',
  supportsGlbBuildingEdit: true,
};

export const HK_MONGKOK_REGION: RegionAnchor = {
  regionId: 'cn-hk-mongkok',
  cityName: '香港',
  districtName: '旺角',
  countryName: '中国香港',
  origin: { lon: 114.16335330567503, lat: 22.325323562660984, alt: 4 },
  spawn: [0, 0, 80],
  tilesetUrl: 'https://huggingface.co/buckets/milleleaf/hk-building-textures/resolve/bake3dsd/11-NW-14C/tileset.json',
  dataSourceAttribution: '© Lands Department, HKSAR Government (CSDI terms) · OpenStreetMap',
  supportsGlbBuildingEdit: false,
};

// Fictional stall beside entrance 3dsd_B348682071201062D0. Local +Z faces the pavement.
export const TEA = { id: 'mk-rain-tea', x: 21.164, z: 45.939, yaw: Math.atan2(.383,.325) };
export function teaLocal(x:number,z:number) {
  const c=Math.cos(TEA.yaw), s=Math.sin(TEA.yaw);
  return {u:(x-TEA.x)*c-(z-TEA.z)*s, v:(x-TEA.x)*s+(z-TEA.z)*c};
}
export function teaTime(ms:number) {
  const t=(ms/1000)%240;
  const night=Math.max(0,Math.min(1,(t-15)/50,(240-t)/28));
  const rain=Math.max(0,Math.min(1,(t-48)/12,(196-t)/16));
  return {night,rain,open:t<205||t>=232};
}
export function canTakeTea(x:number,z:number,ms:number) {
  const {u,v}=teaLocal(x,z);
  return teaTime(ms).open && v>.2 && v<2.6 && Math.abs(u)<2.3;
}

export const CN_BJ_TSINGHUA_REGION: RegionAnchor = {
  regionId: 'cn-bj-tsinghua',
  cityName: '北京',
  districtName: '清华园',
  countryName: '中国北京',
  origin: { lon: 116.3267, lat: 40.0024, alt: 50 },
  spawn: [0, 0, -26], // Wide open central avenue between 二校门 and 大礼堂
  dataSourceAttribution: 'Tsinghua_Campus_WIP.blend · WorldSandbox Low Poly 风格化合批',
  supportsGlbBuildingEdit: false,
};

export const GLOBAL_REGION_ID = 'global-whitebox';

export const REGIONS: RegionAnchor[] = [CN_BJ_TSINGHUA_REGION, NL_AMSTERDAM_REGION, HK_MONGKOK_REGION];

export function getRegionById(regionId: string): RegionAnchor {
  return REGIONS.find((r) => r.regionId === regionId) ?? NL_AMSTERDAM_REGION;
}

export function isKnownRegionId(regionId: string): boolean {
  return regionId === GLOBAL_REGION_ID || REGIONS.some((r) => r.regionId === regionId);
}

// Session-scoped campus fleet. Positions are local metres, not avatar scale units.
export interface CampusBike {id:string;x:number;z:number;yaw:number;rider:string}
export const BIKE_REACH=3.2;
export function campusFleet():CampusBike[]{
  return [[2,-26],[-2,-26],[32,-130],[32,-132],[21,-312],[21,-310]].map(([x,z],i)=>({
    id:'campus-'+i,x,z,yaw:Math.PI,rider:''
  }));
}
