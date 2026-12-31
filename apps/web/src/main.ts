import { showUmbrella } from './umbrella';
import { activeBuff } from '@worldsandbox/world-schema';
import { SocialMenu } from './social';
import { socialRange } from '@worldsandbox/world-schema';
import { addStopSigns,TransitGuide } from './transit';
import { stops, nearestStop, boardingRadius, haversineMeters, type Stop, type GeoPoint } from '@worldsandbox/world-schema';
import { Housing } from './housing';
import { ActivityBoard } from './activities';
import { QuestBoard } from './quests';
import { Exploration } from './exploration';
import { Interactions } from './interactions';
import { CampusBikes } from './campus-bike';
import { TEA,canTakeTea } from '@worldsandbox/world-schema';
import { inMart } from './regions/mongkok-mart';
import { MartShopping } from './mart-shopping';
import { confirmAction, mountControls, showToast } from './ui/components';
import { shibuyaOrigin } from './regions/plateau-sample';
import { AhnElevation } from './tiles/ahn';
import * as THREE from 'three';
import { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js';
import {
  DEFAULT_WORLD,
  GLOBAL_REGION_ID,
  getRegionById,
  isKnownRegionId,
  type AvatarPose,
  type UpdateLifeProfileInput,
} from '@worldsandbox/world-schema';
import { arrayBufferToBase64, parseAndValidateGlb } from './glb';
import {
  DesignDomainSystem,
  domainCenter,
  domainDimensions,
  type OsmDesignDomain,
} from './design-domains';
import {
  extractZipEntries,
  type DomainValidationReport,
  type PackageManifest,
} from './build-package';
import { HandActions,poseHands } from './hand-actions';
import { LocalPhysics } from './local-physics';
import { contactPedestrian,pedestrianSpeech } from './pedestrian-response';
import { resolveDynamicCollisions, type DynamicCollider } from './collision';
import { ALL_HUMAN_VARIANTS, createRealisticHuman, type RealisticHuman } from './human-rig';
import { FirstPersonHands } from './fp-hands';
import { clearLocalLifeData, PlayerLifeStore } from './life';
import { LifeUIController } from './life-ui';
import { WorldAudioManager } from './audio';
import { ChatStore, type ChatChannel } from './chat-store';
import { isTouchCapableDevice, MobileTouchController } from './mobile-controls';
import {
  createInviteOnServer,
  getAuthHeaders,
  initGuestSession,
  resolveInviteOnServer,
  setStoredGuestToken,
  updateProfileOnServer,
} from './auth';
import { getApiBase, getWsUrl } from './config';
import { WorldNetClient, type NetConnectionState, type WelcomePayload } from './net';
import { RemotePlayersManager } from './remote-players';
import { NpcManager } from './npc-manager';
import { NpcUIController } from './npc-ui';
import { AmsterdamRegion, type AmsBuilding } from './regions/amsterdam';
import { TeaCorner, showTea } from './regions/mongkok-tea';
import { MongKokRegion } from './regions/mongkok';
import { TsinghuaRegion } from './regions/tsinghua';
import { createWorldMap, regionName } from './world-map';
import { GlobalWhiteboxRegion } from './regions/global-whitebox';
import { GlobalEarthStream } from './regions/global-earth-stream';
import type { RegionController } from './regions/types';
import { WorldTileScheduler } from './tiles/tile-scheduler';
import { TileBoundaryOverlay, formatTileDebugText } from './tiles/tile-debug';
import { LowPolySky, SKY_PALETTES } from './sky';

const $ = <T extends HTMLElement = HTMLElement>(id: string) => document.getElementById(id) as T;

// ---------- URL Params & Identity ----------
const urlParams = new URLSearchParams(location.search);
let playerRegionId = getRegionById(urlParams.get('region') || 'nl-amsterdam').regionId;
let viewRegionId = playerRegionId; // differs from playerRegionId during 3D remote browse!
const inviteCodeParam = (urlParams.get('invite') || '').trim();
const preferredRoomId = urlParams.get('room') || undefined;
let displayName = localStorage.getItem('ws-nick') || `旅人-${Math.random().toString(36).slice(2, 6).toUpperCase()}`;
let selfPlayerId = '';
let guestToken = '';
let canReview = false;
let lastShareInviteUrl = '';
let selfGeo = { lon: 4.88943, lat: 52.37073, alt: 0 };
const audioManager = new WorldAudioManager();
const chatStore = new ChatStore();

// ---------- Three.js Renderer, Scene, Lights ----------
const canvas = $<HTMLCanvasElement>('app');
const renderer = new THREE.WebGLRenderer({ canvas, antialias: true, powerPreference: 'high-performance' });
renderer.outputColorSpace = THREE.SRGBColorSpace;
renderer.toneMapping = THREE.ACESFilmicToneMapping;
renderer.toneMappingExposure = 1.08;
renderer.shadowMap.enabled = true;
renderer.shadowMap.type = THREE.PCFShadowMap;
renderer.shadowMap.autoUpdate = false;
renderer.shadowMap.needsUpdate = true;

const gl = renderer.getContext() as WebGL2RenderingContext;
const gpuExt = typeof gl.createQuery === 'function' ? gl.getExtension('EXT_disjoint_timer_query_webgl2') : null;
let gpuSamples: number[] = [];
let gpuPending: WebGLQuery[] = [];
let gpuCurrent: WebGLQuery | null = null;
let frameIntervals: number[] = [];
let lastPerfT = 0;

function resetPerf() {
  gpuSamples = [];
  frameIntervals = [];
  lastPerfT = 0;
  gpuPending.forEach((q) => gl.deleteQuery(q));
  gpuPending = [];
  gpuCurrent = null;
}
function beginPerf(now: number) {
  if (lastPerfT) frameIntervals.push(now - lastPerfT);
  lastPerfT = now;
  if (frameIntervals.length > 240) frameIntervals.shift();
  if (!gpuExt) return;
  if (gl.getParameter(gpuExt.GPU_DISJOINT_EXT)) resetPerf();
  while (gpuPending.length && gl.getQueryParameter(gpuPending[0], gl.QUERY_RESULT_AVAILABLE)) {
    const q = gpuPending.shift()!;
    gpuSamples.push(gl.getQueryParameter(q, gl.QUERY_RESULT) / 1e6);
    if (gpuSamples.length > 240) gpuSamples.shift();
    gl.deleteQuery(q);
  }
  if (gpuPending.length < 6) {
    gpuCurrent = gl.createQuery();
    if (gpuCurrent) gl.beginQuery(gpuExt.TIME_ELAPSED_EXT, gpuCurrent);
  }
}
function endPerf() {
  if (!gpuCurrent || !gpuExt) return;
  gl.endQuery(gpuExt.TIME_ELAPSED_EXT);
  gpuPending.push(gpuCurrent);
  gpuCurrent = null;
}
function quantile(arr: number[], p: number): number | null {
  if (!arr.length) return null;
  const s = [...arr].sort((a, b) => a - b);
  return s[Math.min(s.length - 1, Math.floor(p * s.length))];
}

const scene = new THREE.Scene();
scene.background = new THREE.Color(SKY_PALETTES.default.horizon);
scene.fog = new THREE.FogExp2(SKY_PALETTES.default.fog, 0.00065);

// Low-poly faceted sky dome, drifting low-poly clouds, and stylized sun
const lowPolySky = new LowPolySky();
scene.add(lowPolySky.group);

// Bake low-poly sky dome into PMREM IBL so PBR glass, water, and satin stone reflect the sky
scene.environment = lowPolySky.bakeEnvironment(renderer);
scene.environmentIntensity = SKY_PALETTES.default.envIntensity;

const camera = new THREE.PerspectiveCamera(42, innerWidth / innerHeight, 0.5, 3200);
const controls = new OrbitControls(camera, renderer.domElement);
controls.enableDamping = true;
controls.dampingFactor = 0.09;
controls.maxPolarAngle = Math.PI / 2 - 0.008;
controls.minDistance = 2;
controls.maxDistance = 1200;
controls.screenSpacePanning = false;

// Warm sunlight + balanced cool sky fill (now paired with real PMREM sky IBL)
const sun = new THREE.DirectionalLight('#fff1d4', 2.45);
sun.position.set(-140, 185, 110);
sun.castShadow = true;
Object.assign(sun.shadow.camera, { left: -195, right: 195, top: 195, bottom: -195, near: 20, far: 720 });
sun.shadow.camera.updateProjectionMatrix();
sun.shadow.mapSize.set(2048, 2048);
sun.shadow.normalBias = 0.08;
sun.shadow.bias = -0.00045;
const hemi = new THREE.HemisphereLight('#a8d4ff', '#bfa992', 0.88);
scene.add(sun, hemi);

function resize() {
  camera.aspect = innerWidth / innerHeight;
  camera.updateProjectionMatrix();
  renderer.setPixelRatio(Math.min(devicePixelRatio, 1.25));
  renderer.setSize(innerWidth, innerHeight);
}
window.addEventListener('resize', resize);
resize();

// ---------- Unified Tile Scheduler & Regions ----------
const tileScheduler = new WorldTileScheduler();
const tileBoundsOverlay = new TileBoundaryOverlay();
scene.add(tileBoundsOverlay.group);

const amsRegion = new AmsterdamRegion(tileScheduler);
const ahn = new AhnElevation(tileScheduler);
tileScheduler.elevationProvider = ahn;
amsRegion.group.add(ahn.overlay);
const mkRegion = new MongKokRegion(tileScheduler);
let tea: TeaCorner | undefined;
const thuRegion = new TsinghuaRegion();
const globalRegion = new GlobalWhiteboxRegion();
tileScheduler.registerProvider(mkRegion);
tileScheduler.registerProvider(thuRegion);
amsRegion.onShadowDirty = () => {
  renderer.shadowMap.needsUpdate = true;
};
thuRegion.onShadowDirty = () => {
  renderer.shadowMap.needsUpdate = true;
};
globalRegion.onShadowDirty = () => {
  renderer.shadowMap.needsUpdate = true;
};

const regions: Record<string, RegionController> = {
  'cn-bj-tsinghua': thuRegion,
  'nl-amsterdam': amsRegion,
  'cn-hk-mongkok': mkRegion,
  'global-whitebox': globalRegion,
};
Object.values(regions).forEach((r) => {
  r.setVisible(false);
  scene.add(r.group);
});

// Infinite 3x3 rolling global white-box backdrop (embeds refined districts seamlessly into Earth!)
const earthStream = new GlobalEarthStream(tileScheduler);
earthStream.onTilesChanged = () => {
  renderer.shadowMap.needsUpdate = true;
};
scene.add(earthStream.group);

const infiniteFloor = new THREE.Mesh(
  new THREE.PlaneGeometry(24000, 24000),
  new THREE.MeshLambertMaterial({
    color: '#e6e2d8',
    polygonOffset: true,
    polygonOffsetFactor: 4,
    polygonOffsetUnits: 4,
  })
);
infiniteFloor.rotation.x = -Math.PI / 2;
infiniteFloor.position.y = -0.85;
infiniteFloor.receiveShadow = true;
scene.add(infiniteFloor);
renderer.localClippingEnabled = true;
function maskBackdrop(region: string) {
  earthStream.maskGround(infiniteFloor.material, CURATED_PATCHES[region]?.cutout);
}

const getViewRegion = () => regions[viewRegionId];
let globalPreview=false;
const isRemoteBrowsing = () => globalPreview||viewRegionId !== playerRegionId;

// ---------- Players (Local & Remote, Realistic ~7-Head-Tall CC0 Humans) ----------
const playersGroup = new THREE.Group();
scene.add(playersGroup);

const selfPlayer = new THREE.Group();
let selfHuman: RealisticHuman | null = null;
let selfGreetUntil = 0;
let collisionSlowUntil=0;
let reactionRegion='';
let lastPose: AvatarPose = 'idle';
let sentUmbrella:boolean|undefined;
let selfJumpY = 0;
let selfVelY = 0;
let selfGrounded = true;
let selfCrouchToggle = false;
let selfCrouchBlend = 0;
let selfCurrentPose: AvatarPose = 'idle';

function syncPose(pose: AvatarPose) {
  if (pose !== lastPose || pose === 'walk' || pose === 'run' || pose === 'crouch_walk' || pose === 'jump') {
    net.sendMoveGeo(selfGeo.lon, selfGeo.lat, selfGeo.alt, selfPlayer.rotation.y, pose, playerRegionId);
    lastPose = pose;
  }
}
playersGroup.add(selfPlayer);
const fpHands = new FirstPersonHands();
scene.add(fpHands.group);
let lastFpLookYaw = 0;
let lastFpLookPitch = 0;
let hasFpLookPrev = false;

const remotePlayersMgr = new RemotePlayersManager(playersGroup, playerHeight);
let selfChatText = '';
let selfChatAt = 0;

const lifeStore = new PlayerLifeStore('local_guest', displayName);
let selfAvatarBuildSeq = 0;
let currentSelfAppearanceKey = '';

function rebuildSelfAvatar() {
  const av = lifeStore.getState().avatar;
  const safeVariant = (ALL_HUMAN_VARIANTS as readonly string[]).includes(av.variant)
    ? (av.variant as (typeof ALL_HUMAN_VARIANTS)[number])
    : 'man_casual';
  fpHands.setAppearance(safeVariant, {
    tint: av.tint,
    bottomTint: av.bottomTint,
    skinTone: av.skinTone,
    hairColor: av.hairColor,
    browStyle: av.browStyle,
  });
  const appOpts = {
    tint: av.tint,
    bottomTint: av.bottomTint,
    skinTone: av.skinTone,
    hairColor: av.hairColor,
    browStyle: av.browStyle,
    eyeColor: av.eyeColor,
    shoesTint: av.shoesTint,
    hairStyle: av.hairStyle,
    topStyle: av.topStyle,
    bottomStyle: av.bottomStyle,
    shoeStyle: av.shoeStyle,
    accessory: av.accessory,
    morphs: av.morphs,
  };
  const key = JSON.stringify({ v: safeVariant, ...appOpts });
  if (key === currentSelfAppearanceKey && selfHuman) return;
  currentSelfAppearanceKey = key;

  const seq = ++selfAvatarBuildSeq;
  void createRealisticHuman(safeVariant, appOpts).then((h) => {
    if (seq !== selfAvatarBuildSeq) return;
    selfHuman = h;
    selfPlayer.clear();
    selfPlayer.add(h.group);
    h.setFirstPerson(viewMode === 'first' && !isRemoteBrowsing());
    applyCharacterScale();
  });
}

rebuildSelfAvatar();

function getCharacterScale(_regionId = playerRegionId): number {
  return 1.0;
}

function playerEyeOffset(regionId: string) {
  return regionId === 'cn-bj-tsinghua' ? 1.71 : 1.65 * selfPlayer.scale.y;
}

function applyCharacterScale() {
  // RealisticHuman is already normalized to ~1.76m across all 1:1 regions
  const s = getCharacterScale(playerRegionId);
  const heightMul = lifeStore.getState().avatar.heightScale || 1;
  selfPlayer.scale.setScalar(s * heightMul);
  remotePlayersMgr.setCharacterScale(s);
}

function playerHeight(x:number,z:number) {
  if(playerRegionId==='nl-amsterdam') return amsRegion.street.height(x,z);
  if(playerRegionId==='cn-hk-mongkok') return mkRegion.floorHeight(x,z);
  if(playerRegionId===GLOBAL_REGION_ID) return earthStream.plateau?.street.height(x,z) ?? earthStream.groundHeight(x,z);
  return 0;
}

function alignPlayer() {
  const p = selfPlayer.position;
  p.y = playerHeight(p.x, p.z) + selfJumpY;
}

function syncSelfGeoFromLocal() {
  alignPlayer();
  if (isRemoteBrowsing()) return;
  const [lon, lat] = earthStream.localToLonLat(selfPlayer.position.x, selfPlayer.position.z);
  selfGeo = { lon, lat, alt: selfPlayer.position.y };
}

// ---------- Multiplayer & Revisions API ----------
const apiBase = getApiBase();
const wsUrl = getWsUrl();

let netState: NetConnectionState = 'connecting';
let netConnected = false;
let netOnlineCount = 0;
let netRoomId = '';
let netStatusLabel = '连接中…';
const regionRevisions = new Map<string, any[]>();

async function applyAuthoritativeWelcome(welcome: WelcomePayload) {
  selfPlayerId = welcome.playerId;
  displayName = welcome.displayName;
  localStorage.setItem('ws-nick', displayName);
  selfGeo = { lon: welcome.lon, lat: welcome.lat, alt: welcome.alt };

  const targetRegion = isKnownRegionId(welcome.regionId) ? welcome.regionId : 'nl-amsterdam';
  globalPreview=false;
  playerRegionId = targetRegion;

  if (targetRegion === GLOBAL_REGION_ID) {
    globalRegion.currentLat = welcome.lat;
    globalRegion.currentLon = welcome.lon;
    const nearby=nearestStop(welcome,GLOBAL_REGION_ID);
    globalRegion.currentName = nearby&&nearby.distance<1800?nearby.stop.city!:'全球漫游';
    selfPlayer.position.set(0, 0, 0);
    selfPlayer.rotation.y = welcome.yaw;
    applyCharacterScale();
    if (!isRemoteBrowsing() || viewRegionId !== targetRegion) {
      await showRegionInViewport(GLOBAL_REGION_ID, walkMode);
      const [x,z] = earthStream.lonLatToLocal(welcome.lon,welcome.lat);
      selfPlayer.position.set(x,playerHeight(x,z),z);
      camera.position.x+=x; camera.position.z+=z;
      controls.target.x+=x; controls.target.z+=z;
    }
  } else {
    const patch = CURATED_PATCHES[targetRegion];
    if (patch) {
      await showRegionInViewport(targetRegion, walkMode);
      const [lx, lz] = earthStream.lonLatToLocal(welcome.lon, welcome.lat);
      selfPlayer.position.set(lx, 0, lz);
      selfPlayer.rotation.y = welcome.yaw;
      applyCharacterScale();
      if (!isRemoteBrowsing() && walkMode) {
        const eyeH = playerEyeOffset(targetRegion);
        camera.position.set(lx, eyeH, lz);
        controls.target.set(lx + Math.sin(welcome.yaw), eyeH + 0.14, lz + Math.cos(welcome.yaw));
        if (!inTitleScreen) controls.update();
      }
    }
  }

  remotePlayersMgr.rebaseOrigin((lon, lat) => earthStream.lonLatToLocal(lon, lat), getCharacterScale());
  updateTitleUI();
  updateRegionChrome();
  syncUrl();
  updateInviteUI();
}

const net = new WorldNetClient(wsUrl, {
  onStatus(state, text, onlineCount, roomId) {
    netState = state;
    if(state!=='online'){
      if(!loadingTrip&&pendingTrip)clearTrip();
      housing.disconnect();activities.disconnect();
    }
    netConnected = state === 'online';
    if(!netConnected){hands.sync();social.disconnect();bikes.offline();remotePlayersMgr.riders.clear();}
    netOnlineCount = onlineCount;
    netRoomId = roomId;
    netStatusLabel = state === 'online' ? `${text} · ${onlineCount} 人在线` : text;
    updateInviteUI();
  },
  onFleet(fleet){
    bikes.sync(fleet,selfPlayerId);
    remotePlayersMgr.riders=bikes.riders;
  },
  onSocial(notice){social.notice(notice);},
  onTransit(result){
    if(result.error){clearTrip();showToast(result.error);return;}
    const to=stops.find(s=>s.id===result.stopId);
    if(to)void arrive(to);
  },
  onActivity(event){activities.event(event);},
  onHome(event){housing.event(event);},
  onQuest(result){board.result(result);},
  onVisit(result){exploration.result(result);},
  onMartReceipt(receipt){shopping.receipt(receipt);},
  onWelcome(welcome) {
    sentUmbrella=undefined;
    void applyAuthoritativeWelcome(welcome);
    const savedParty = chatStore.getPartyCode();
    if (savedParty) net.setParty(savedParty);
  },
  onPositionCorrection(correction) {
    selfGeo = { lon: correction.lon, lat: correction.lat, alt: correction.alt };
    if (!isRemoteBrowsing()) {
      const [lx, lz] = earthStream.lonLatToLocal(correction.lon, correction.lat);
      selfPlayer.position.set(lx, 0, lz);
    }
  },
  onPlayersChange(players, selfId) {
    if (selfId) selfPlayerId = selfId;
    housing.players(players);
    tea?.setHeld(!!players.get(selfPlayerId)?.tea);
    hands.sync(players.get(selfPlayerId));
    social.sync(players.get(selfPlayerId),yaw=>{selfPlayer.rotation.y=yaw;});
    if (!isRemoteBrowsing()) {
      remotePlayersMgr.syncSnapshots(
        players,
        selfPlayerId,
        (lon, lat) => earthStream.lonLatToLocal(lon, lat),
        getCharacterScale()
      );
    }
  },
  onRevisionsUpdated(regionId, list) {
    regionRevisions.set(regionId, list);
    if (regions[regionId]) {
      void regions[regionId].applyRevisions(list, apiBase);
    }
    if (viewRegionId === regionId) renderPrList();
  },
  onChatMessage(msg) {
    chatStore.pushMessage({
      id: msg.id,
      channel: msg.channel,
      senderId: msg.senderId,
      senderName: msg.senderName,
      text: msg.text,
      cityName: msg.cityName,
      sentAt: msg.sentAt || Date.now(),
      isSelf: Boolean(selfPlayerId && msg.senderId === selfPlayerId),
    });
  },
  onPartyRoster(roster) {
    chatStore.setPartyRoster(roster.code, roster.members);
  },
  onNotice(message, isError) {
    showToast(message, isError ? 3600 : 2400);
  },
});

async function fetchRevisions(regionId: string) {
  try {
    const r = await fetch(`${apiBase}/api/revisions?regionId=${encodeURIComponent(regionId)}`);
    if (!r.ok) return;
    const data = await r.json();
    const list = data.revisions || [];
    regionRevisions.set(regionId, list);
    await regions[regionId].applyRevisions(list, apiBase);
    if (viewRegionId === regionId) renderPrList();
  } catch {
    // offline server fallback
  }
}

// ---------- UI State & Helpers ----------
type AppMode = 'play' | 'edit' | 'debug';
type ViewMode = 'third' | 'first' | 'overview';
type CameraControlMode = 'follow' | 'drag';
let inTitleScreen = urlParams.get('skipTitle') !== '1';
const housing=new Housing(lifeStore,()=>selfPlayerId,msg=>net.home(msg),()=>netConnected,()=>{
  releasePointerLock();keys.clear();togglePhone(false);controls.enabled=false;
  if(!$('mapModal').hidden)worldMap.close();
  lifeUI?.closeCamera();lifeUI?.closeBackpack();lifeUI?.closeWorkbench();
  controls.enabled=false;
  document.body.classList.remove('clean');tea?.leave();
},()=>{controls.enabled=true;keys.clear();revealHud();});
const activities=new ActivityBoard(net,()=>({region:playerRegionId,x:selfPlayer.position.x,z:selfPlayer.position.z}),()=>selfPlayerId,()=>netConnected,scene);
const board=new QuestBoard(lifeStore,net,()=>({region:playerRegionId,x:selfPlayer.position.x,z:selfPlayer.position.z}),()=>netConnected);
const exploration=new Exploration(lifeStore,net,()=>({region:playerRegionId,x:selfPlayer.position.x,z:selfPlayer.position.z}));
const social=new SocialMenu(msg=>net.social(msg),()=>net.worldNow(),()=>netConnected,()=>{
  if(viewMode==='first')applyCameraPreset('third');
});
remotePlayersMgr.worldNow=()=>net.worldNow();
function openGestures(){
  if(bikes.riding){showToast('请先下车');return;}
  if(localPhysics.held){showToast('先按 R 放下物品');return;}
  if(!interactionContext()){showToast('请先回到地面视角');return;}
  keys.clear();releasePointerLock();
  const near=remotePlayersMgr.getVisibleEntries().filter(e=>e.snap.regionId===playerRegionId&&e.snap.connected!==false&&e.group.position.distanceTo(selfPlayer.position)<=socialRange)
    .sort((a,b)=>a.group.position.distanceToSquared(selfPlayer.position)-b.group.position.distanceToSquared(selfPlayer.position))[0];
  social.show(near?{id:near.playerId,name:near.snap.displayName}:undefined);
}
$('btnGestures').onclick=openGestures;
const travelForward=new THREE.Vector3();
const shopping=new MartShopping(lifeStore,net);
let npcUI: NpcUIController | null = null;
function interactionContext(){
  if(social.open||inTitleScreen||mode!=='play'||!walkMode||isRemoteBrowsing()||!selfGrounded||
    !$('menu').hidden||!$('mapModal').hidden||!$('phone').hidden||!$('chatOverlay').hidden||
    !$('titleModalBackdrop').hidden||lifeUI?.isCameraOpen()||lifeUI?.isWorkbenchOpen()||lifeUI?.isBackpackOpen()||
    npcUI?.isOpen()||$<HTMLDialogElement>('playerCard').open)return null;
  const {x,z}=selfPlayer.position;
  return {region:playerRegionId,x,z};
}
const interactions=new Interactions(interactionContext);
const npcManager = new NpcManager(
  scene,
  $('labels'),
  interactions,
  playerHeight,
  (resident) => {
    releasePointerLock();
    void npcUI?.open(resident);
  },
);
npcUI = new NpcUIController($('npcDialogRoot'), {
  getPlayerId: () => selfPlayerId,
  getNowMs: () => net.worldNow(),
  onNpcSpeak: (residentId, text) => npcManager.say(residentId, text),
  onOpenChange: (residentId) => npcManager.setActiveConversation(residentId),
});
const bikes=new CampusBikes(thuRegion.group,selfPlayer,interactions,(id,mount)=>{
  net.sendMoveGeo(selfGeo.lon,selfGeo.lat,selfGeo.alt,selfPlayer.rotation.y,'idle',playerRegionId);
  net.useBike(id,mount);
});
const localPhysics=new LocalPhysics(scene,interactions,selfPlayer,
  zone=>zone.region==='cn-hk-mongkok'?mkRegion.physicsFixtures():[],
  ()=>camera.getWorldDirection(new THREE.Vector3()),()=>bikes.riding);
const hands=new HandActions(localPhysics,net,selfPlayer,camera);
interactions.register({id:TEA.id,region:'cn-hk-mongkok',x:TEA.x,z:TEA.z,radius:Infinity,
  get label(){return tea?.hasCup?'喝完奶茶':'免费取杯';},
  enabled:()=>{
    const {x,z}=selfPlayer.position;
    return !!tea&&!inMart(x,z)&&(tea.hasCup||canTakeTea(x,z,net.worldNow()));
  },
  run:()=>tea?.key('KeyG',selfPlayer.position,net.worldNow(),take=>{
    if(netConnected)net.requestTea(take);else tea?.setHeld(take);
  })
});
let mode: AppMode = 'play';
let viewMode: ViewMode = 'third';
let walkMode = false;
let baseOverviewNear = 0.6;
let quietTimer = 0;
mountControls();
let nearestRemoteName = '';
let maxPixelRatio = Number(localStorage.getItem('ws-dpr') || (isTouchCapableDevice() ? '1.25' : '1.5'));
const savedEntryView = localStorage.getItem('ws-entry-view');
let entryViewPref: ViewMode =
  savedEntryView === 'overview' ? 'overview' : savedEntryView === 'first' ? 'first' : 'third';
let cameraControlMode: CameraControlMode =
  localStorage.getItem('ws-cam-mode') === 'drag' ? 'drag' : 'follow';
let lastPointerLockExitAt = 0;
let pointerLockHintShown = false;

function applyRenderScale() {
  renderer.setPixelRatio(Math.min(devicePixelRatio, maxPixelRatio));
  renderer.setSize(innerWidth, innerHeight);
}

function updateTitleUI() {
  const visited = localStorage.getItem('ws-visited') === '1';
  $('enterWorldText').textContent =
    inviteCodeParam || preferredRoomId ? '加入世界' : visited ? '继续探索' : '进入世界';
  $('titleLoginBtn').title = displayName;
}

function syncSegControl(containerId: string, val: string) {
  $(containerId)
    .querySelectorAll('button')
    .forEach((b) => {
      b.classList.toggle('active', b.dataset.val === val);
      b.setAttribute('aria-pressed', String(b.dataset.val === val));
    });
}

function releasePointerLock() {
  if (document.pointerLockElement === renderer.domElement) {
    document.exitPointerLock?.();
  }
}

function canUseMouseFollow(): boolean {
  if(housing.active)return false;
  return (
    cameraControlMode === 'follow' &&
    !inTitleScreen &&
    mode === 'play' &&
    !isRemoteBrowsing() &&
    (viewMode === 'third' || viewMode === 'first') &&
    $('menu').hidden &&
    $('mapModal').hidden &&
    $('phone').hidden &&
    $('chatOverlay').hidden &&
    $('titleModalBackdrop').hidden &&
    !lifeUI?.isWorkbenchOpen() &&
    !lifeUI?.isBackpackOpen() &&
    !lifeUI?.isCameraOpen() &&
    !$<HTMLDialogElement>('playerCard').open
  );
}

function openTitleModal(which: 'settings' | 'about') {
  releasePointerLock();
  if (inTitleScreen) $('titleScreen').inert = true;
  else controls.enabled = false;
  $('titleModalBackdrop').hidden = false;
  $('btnCloseModal').focus();
  $('modalSettings').hidden = which !== 'settings';
  $('modalAbout').hidden = which !== 'about';
  if (which === 'settings') {
    syncSegControl('segQuality', String(maxPixelRatio));
    syncSegControl('segEntryView', entryViewPref);
    syncSegControl('segCamControl', cameraControlMode);
    syncSegControl('segBgmEnabled', audioManager.isEnabled() ? 'on' : 'off');
    const volPct = Math.round(audioManager.getVolume() * 100);
    const slider = document.getElementById('bgmVolumeSlider') as HTMLInputElement | null;
    const label = document.getElementById('bgmVolumeLabel');
    if (slider) slider.value = String(volPct);
    if (label) label.textContent = `${volPct}%`;
  }
}

function closeTitleModal() {
  $('titleModalBackdrop').hidden = true;
  if (inTitleScreen) {
    $('titleScreen').inert = false;
  } else if ($('menu').hidden && $('mapModal').hidden && !lifeUI?.isWorkbenchOpen() && !lifeUI?.isBackpackOpen()) {
    controls.enabled = true;
  }
}

function enterWorldFromTitle() {
  if (!inTitleScreen) return;
  inTitleScreen = false;
  localStorage.setItem('ws-visited', '1');
  closeTitleModal();
  const ts = $('titleScreen');
  ts.inert = true;
  ts.classList.add('leaving');
  document.body.dataset.mode = 'play';
  controls.enabled = true;
  applyCameraPreset(entryViewPref);
  audioManager.setMode('world');
  audioManager.setScene(playerRegionId);
  revealHud();
  if (cameraControlMode === 'follow' && !pointerLockHintShown && entryViewPref !== 'overview') {
    pointerLockHintShown = true;
    showToast('点击画面即可鼠标跟随视角 · 按 Esc 或 Alt 释放光标', 3000);
  }
  window.setTimeout(() => {
    ts.hidden = true;
    ts.classList.remove('leaving');
  }, 480);
}

const titleButtons = Array.from(document.querySelectorAll<HTMLButtonElement>('.title-nav button'));
$('fullscreen').hidden = !document.fullscreenEnabled;
$('fullscreen').onclick = async () => {
  try {
    if (document.fullscreenElement) await document.exitFullscreen();
    else await document.documentElement.requestFullscreen();
  } catch { console.warn('浏览器未允许切换全屏'); }
};
$('btnEnterWorld').onclick = enterWorldFromTitle;
$('titleLoginBtn').onclick = () => lifeUI?.openWorkbench('outfit');
$('titleSettingsBtn').onclick = () => openTitleModal('settings');
$('titleAboutBtn').onclick = () => openTitleModal('about');
$('btnCloseModal').onclick = closeTitleModal;
$('titleModalBackdrop').addEventListener('click', (e) => {
  if (e.target === $('titleModalBackdrop')) closeTitleModal();
});
$('segQuality').addEventListener('click', (e) => {
  const btn = (e.target as HTMLElement).closest('button[data-val]') as HTMLButtonElement | null;
  if (!btn) return;
  maxPixelRatio = Number(btn.dataset.val) || 1.5;
  localStorage.setItem('ws-dpr', String(maxPixelRatio));
  syncSegControl('segQuality', String(maxPixelRatio));
  applyRenderScale();
});
$('segEntryView').addEventListener('click', (e) => {
  const btn = (e.target as HTMLElement).closest('button[data-val]') as HTMLButtonElement | null;
  if (!btn) return;
  const v = btn.dataset.val;
  entryViewPref = v === 'overview' ? 'overview' : v === 'first' ? 'first' : 'third';
  localStorage.setItem('ws-entry-view', entryViewPref);
  syncSegControl('segEntryView', entryViewPref);
});
$('segCamControl').addEventListener('click', (e) => {
  const btn = (e.target as HTMLElement).closest('button[data-val]') as HTMLButtonElement | null;
  if (!btn) return;
  cameraControlMode = btn.dataset.val === 'drag' ? 'drag' : 'follow';
  localStorage.setItem('ws-cam-mode', cameraControlMode);
  syncSegControl('segCamControl', cameraControlMode);
  if (cameraControlMode === 'drag') {
    releasePointerLock();
    showToast('已切换为按住拖动视角', 1800);
  } else {
    showToast('已切换为跟随鼠标视角（点击画面锁定，Esc / Alt 释放）', 2400);
  }
});
$('segBgmEnabled').addEventListener('click', (e) => {
  const btn = (e.target as HTMLElement).closest('button[data-val]') as HTMLButtonElement | null;
  if (!btn) return;
  const enabled = btn.dataset.val === 'on';
  audioManager.setEnabled(enabled);
  syncSegControl('segBgmEnabled', enabled ? 'on' : 'off');
  showToast(enabled ? '背景音乐已开启' : '背景音乐已静音', 1600);
});
const bgmVolumeSlider = document.getElementById('bgmVolumeSlider') as HTMLInputElement | null;
const bgmVolumeLabel = document.getElementById('bgmVolumeLabel');
bgmVolumeSlider?.addEventListener('input', () => {
  const pct = Number(bgmVolumeSlider.value);
  audioManager.setVolume(pct / 100);
  if (bgmVolumeLabel) bgmVolumeLabel.textContent = `${pct}%`;
});
$('btnResetLocal').onclick = async () => {
  if (!await confirmAction('重置本机数据？', '将清除本机游客身份、昵称、偏好和本地生活数据。', '确认重置')) return;
  localStorage.removeItem('ws-nick');
  localStorage.removeItem('ws-visited');
  localStorage.removeItem('ws-dpr');
  localStorage.removeItem('ws-entry-view');
  localStorage.removeItem('ws-cam-mode');
  clearLocalLifeData();
  setStoredGuestToken(null);
  displayName = `旅人-${Math.random().toString(36).slice(2, 6).toUpperCase()}`;
  updateTitleUI();
  closeTitleModal();
  showToast('已重置本机个人数据（刷新后将生成新游客身份）');
};

// Mouse-follow camera (Pointer Lock) when cameraControlMode === 'follow'
const camSpherical = new THREE.Spherical();
const camOffsetVec = new THREE.Vector3();
renderer.domElement.addEventListener('click', () => {
  if (canUseMouseFollow() && document.pointerLockElement !== renderer.domElement) {
    renderer.domElement.requestPointerLock?.();
  }
});
document.addEventListener('pointerlockchange', () => {
  if (document.pointerLockElement !== renderer.domElement) {
    lastPointerLockExitAt = performance.now();
  }
});
document.addEventListener('mousemove', (e) => {
  if (document.pointerLockElement !== renderer.domElement) return;
  if (!canUseMouseFollow()) {
    releasePointerLock();
    return;
  }
  const sens = 0.0022;
  const dx = Math.max(-180, Math.min(180, e.movementX));
  const dy = Math.max(-180, Math.min(180, e.movementY));
  if (viewMode === 'third') {
    camOffsetVec.copy(camera.position).sub(controls.target);
    camSpherical.setFromVector3(camOffsetVec);
    camSpherical.theta -= dx * sens;
    camSpherical.phi = THREE.MathUtils.clamp(camSpherical.phi - dy * sens, 0.16, Math.PI - 0.24);
    camOffsetVec.setFromSpherical(camSpherical);
    camera.position.copy(controls.target).add(camOffsetVec);
    camera.lookAt(controls.target);
  } else if (viewMode === 'first') {
    camOffsetVec.copy(controls.target).sub(camera.position);
    camSpherical.setFromVector3(camOffsetVec);
    camSpherical.theta -= dx * sens;
    camSpherical.phi = THREE.MathUtils.clamp(camSpherical.phi + dy * sens, 0.12, Math.PI - 0.12);
    camOffsetVec.setFromSpherical(camSpherical);
    controls.target.copy(camera.position).add(camOffsetVec);
    camera.lookAt(controls.target);
  }
});

const mobileControls = new MobileTouchController({
  onLookDelta: (dx, dy) => {
    const sens = 0.0052;
    if (viewMode === 'third') {
      camOffsetVec.copy(camera.position).sub(controls.target);
      camSpherical.setFromVector3(camOffsetVec);
      camSpherical.theta -= dx * sens;
      camSpherical.phi = THREE.MathUtils.clamp(camSpherical.phi - dy * sens, 0.16, Math.PI - 0.24);
      camOffsetVec.setFromSpherical(camSpherical);
      camera.position.copy(controls.target).add(camOffsetVec);
      camera.lookAt(controls.target);
    } else if (viewMode === 'first') {
      camOffsetVec.copy(controls.target).sub(camera.position);
      camSpherical.setFromVector3(camOffsetVec);
      camSpherical.theta -= dx * sens;
      camSpherical.phi = THREE.MathUtils.clamp(camSpherical.phi + dy * sens, 0.12, Math.PI - 0.12);
      camOffsetVec.setFromSpherical(camSpherical);
      controls.target.copy(camera.position).add(camOffsetVec);
      camera.lookAt(controls.target);
    }
  },
  onPinchZoom: (factor) => {
    if (viewMode === 'third') {
      thirdPersonPreferredDist = THREE.MathUtils.clamp(thirdPersonPreferredDist * factor, 1.4, 14);
    }
  },
  onJump: () => {
    if (!isRemoteBrowsing() && $('phone').hidden && selfGrounded) {
      selfVelY = 5.4 * getCharacterScale(playerRegionId);
      selfGrounded = false;
      selfCrouchToggle = false;
    }
  },
  onCrouchToggle: () => {
    if (!isRemoteBrowsing() && $('phone').hidden) {
      selfCrouchToggle = !selfCrouchToggle;
    }
  },
  onOpenPhone: () => togglePhone(true),
  onOpenMap: () => openMap(),
  onOpenBackpack: () => lifeUI?.openBackpack('all'),
  onCycleView: () => cycleViewMode(),
});

function revealHud() {
  if (inTitleScreen) {
    mobileControls.setVisible(false);
    return;
  }
  clearTimeout(quietTimer);
  document.body.classList.remove('quiet');
  const overlayOpen = Boolean(
    lifeUI?.isCameraOpen() || lifeUI?.isWorkbenchOpen() || lifeUI?.isBackpackOpen()
  );
  const showPlay = mode === 'play' && !isRemoteBrowsing() && !overlayOpen;
  const showMobileHud =
    mobileControls.enabled &&
    showPlay &&
    walkMode &&
    $('menu').hidden &&
    $('mapModal').hidden &&
    $('phone').hidden &&
    $('chatOverlay').hidden;
  mobileControls.setVisible(showMobileHud);
  $('place').hidden = !showPlay;
  $('actions').hidden = !showPlay || !$('phone').hidden || showMobileHud;
  $('labels').hidden = overlayOpen;
  controls.enabled =
    !showMobileHud &&
    $('menu').hidden &&
    $('mapModal').hidden &&
    !lifeUI?.isWorkbenchOpen() &&
    !lifeUI?.isBackpackOpen();
  if (showPlay && !showMobileHud && $('menu').hidden && $('mapModal').hidden && $('phone').hidden) {
    quietTimer = window.setTimeout(() => document.body.classList.add('quiet'), 4600);
  }
}

function buildShareUrl(): string {
  if (lastShareInviteUrl) return lastShareInviteUrl;
  const u = new URL(location.origin + location.pathname);
  u.searchParams.set('region', playerRegionId);
  if (netRoomId) u.searchParams.set('room', netRoomId);
  return u.toString();
}

function updateInviteUI() {
  const shareUrl = buildShareUrl();
  $<HTMLInputElement>('inviteUrl').value = shareUrl;
  const cityLabel =
    playerRegionId === GLOBAL_REGION_ID
      ? globalRegion.currentName || '全球漫游'
      : getRegionById(playerRegionId).cityName;
  const idTag = selfPlayerId ? ` · ID ${selfPlayerId.slice(-6)}` : '';
  $('inviteNetInfo').textContent = `当前状态：${cityLabel} · ${netStatusLabel}${idTag}`;
  const phoneOnlineEl = document.getElementById('phoneOnline');
  if (phoneOnlineEl) {
    phoneOnlineEl.textContent =
      netState === 'online'
        ? `${netOnlineCount} 人在线`
        : netState === 'reconnecting'
          ? '重连中…'
          : netState === 'replaced'
            ? '异处登录'
            : '单机预览';
  }
}

function syncUrl() {
  const u = new URL(location.href);
  u.searchParams.set('region', playerRegionId);
  u.searchParams.delete('invite');
  if (netRoomId) u.searchParams.set('room', netRoomId);
  else u.searchParams.delete('room');
  history.replaceState(null, '', u.toString());
}

function updateRegionChrome() {
  const vr =
    viewRegionId === 'global-whitebox'
      ? {
          regionId: 'global-whitebox',
          cityName: globalRegion.currentName,
          districtName: '未竟白模',
          dataSourceAttribution: '© OpenFreeMap · © OpenMapTiles · © OpenStreetMap contributors',
        }
      : getRegionById(viewRegionId);
  const pr =
    playerRegionId === 'global-whitebox'
      ? {
          regionId: 'global-whitebox',
          cityName: globalRegion.currentName || '全球漫游',
          districtName: `${globalRegion.currentLat.toFixed(3)}°, ${globalRegion.currentLon.toFixed(3)}°`,
        }
      : getRegionById(playerRegionId);
  $('placeCity').textContent = pr.cityName;
  $('placeDistrict').textContent = pr.districtName;
  if (!inTitleScreen) audioManager.setScene(pr.regionId);
  const phoneSubEl = document.getElementById('phoneSub');
  if (phoneSubEl) {
    phoneSubEl.textContent = pr.regionId === 'global-whitebox' ? pr.cityName : regionName(pr.regionId);
  }
  $('centerPlaceTitle').textContent = pr.regionId === 'global-whitebox' ? pr.cityName : regionName(pr.regionId);
  const metaSpan = $('centerPlaceMeta').querySelector('span');
  const metaText = pr.regionId === 'nl-amsterdam' ? '荷兰，中心区' : pr.regionId === 'global-whitebox' ? pr.districtName : pr.cityName;
  $('centerHeroImg').parentElement!.hidden = pr.regionId === 'global-whitebox';
  if (metaSpan) metaSpan.textContent = metaText;
  $<HTMLImageElement>('centerHeroImg').src =
    pr.regionId === 'nl-amsterdam'
      ? '/images/amsterdam-card.jpg'
      : pr.regionId === 'cn-bj-tsinghua'
        ? '/images/tsinghua-card.jpg'
        : '/images/mongkok-card.jpg';
  $('attribText').textContent = vr.dataSourceAttribution;

  // Remote browsing visibility (players & live sync stay strictly in playerRegionId per GAME_FORM.md!)
  const remote = isRemoteBrowsing();
  playersGroup.visible = !remote;
  $('remoteBanner').hidden = !remote;
  $('remoteActions').hidden = !remote;
  $('btnTravelHere').hidden = false;
  if (remote) {
    $('remoteTitle').textContent = `正在浏览 ${vr.regionId === 'global-whitebox' ? vr.cityName : regionName(vr.regionId)}`;
  }
  $('debugVariantRow').hidden = viewRegionId !== 'nl-amsterdam';
  revealHud();
}

const VIEW_LABELS: Record<ViewMode, string> = {
  third: '第三人称',
  first: '第一人称',
  overview: '俯瞰全景',
};

function syncViewSwitcherUI() {
  $('viewLabel').textContent = VIEW_LABELS[viewMode];
}

function cycleViewMode() {
  const order: ViewMode[] = ['third', 'first', 'overview'];
  const next = order[(order.indexOf(viewMode) + 1) % order.length];
  applyCameraPreset(next);
  showToast(`已切换至 ${VIEW_LABELS[viewMode]}`, 1500);
}

function applyCameraPreset(target: boolean | ViewMode) {
  const requested: ViewMode =
    typeof target === 'boolean' ? (target ? (viewMode === 'first' ? 'first' : 'third') : 'overview') : target;
  viewMode = isRemoteBrowsing() ? 'overview' : requested;
  walkMode = viewMode !== 'overview' && !isRemoteBrowsing();

  const r = getViewRegion();
  const s = getCharacterScale(playerRegionId);
  const p = selfPlayer.position;

  if (viewMode === 'third' && !isRemoteBrowsing()) {
    camera.fov = 52;
    camera.near = 0.14;
    camera.updateProjectionMatrix();
    controls.minDistance = 1.15 * s;
    controls.maxDistance = 14 * s;
    controls.enablePan = false;
    controls.minPolarAngle = 0.16;
    controls.maxPolarAngle = Math.PI - 0.24;
    const shoulderY = p.y + 1.68 * s;
    const yaw = selfPlayer.rotation.y;
    thirdPersonPreferredDist = 5.4;
    const dist = thirdPersonPreferredDist * s;
    controls.target.set(p.x, shoulderY, p.z);
    camera.position.set(p.x - Math.sin(yaw) * dist, shoulderY + 1.35 * s, p.z - Math.cos(yaw) * dist);
    selfPlayer.visible = true;
    selfHuman?.setFirstPerson(false);
    fpHands.setVisible(false);
    hasFpLookPrev = false;
  } else if (viewMode === 'first' && !isRemoteBrowsing()) {
    camera.fov = 64;
    camera.near = 0.04;
    camera.updateProjectionMatrix();
    controls.minDistance = 0.85;
    controls.maxDistance = 1.15;
    controls.enablePan = false;
    controls.minPolarAngle = 0.12;
    controls.maxPolarAngle = Math.PI - 0.12;
    const eyeH = playerEyeOffset(viewRegionId) + p.y;
    const yaw = selfPlayer.rotation.y;
    const eyeFwd = 0.13 * s;
    camera.position.set(p.x + Math.sin(yaw) * eyeFwd, eyeH, p.z + Math.cos(yaw) * eyeFwd);
    controls.target.set(camera.position.x + Math.sin(yaw), eyeH + 0.04, camera.position.z + Math.cos(yaw));
    selfPlayer.visible = true;
    selfHuman?.setFirstPerson(true);
    fpHands.setVisible(true);
    hasFpLookPrev = false;
  } else {
    const preset = r.views.overview;
    camera.fov = 42;
    camera.near = baseOverviewNear;
    camera.updateProjectionMatrix();
    controls.minDistance = 4;
    controls.maxDistance = viewRegionId === 'nl-amsterdam' ? 580 : 1400;
    controls.enablePan = true;
    controls.minPolarAngle = 0.08;
    controls.maxPolarAngle = Math.PI / 2 - 0.012;
    camera.position.set(...preset.pos);
    controls.target.set(...preset.target);
    selfPlayer.visible = true;
    selfHuman?.setFirstPerson(false);
    fpHands.setVisible(false);
    hasFpLookPrev = false;
  }
  if (!inTitleScreen) controls.update();
  syncViewSwitcherUI();
  const districtLabel =
    playerRegionId === 'global-whitebox'
      ? `${globalRegion.currentLat.toFixed(3)}°, ${globalRegion.currentLon.toFixed(3)}°`
      : getRegionById(playerRegionId).districtName;
  $('placeDistrict').textContent = districtLabel;
  revealHud();
}

async function showRegionInViewport(targetRegionId: string, street: boolean | ViewMode = false) {
  const target = regions[targetRegionId];
  // GlobalEarthStream is the only rendered global provider. Avoid a second, online-only fetch.
  if(targetRegionId!==GLOBAL_REGION_ID)await target.load();
  Object.entries(regions).forEach(([id, reg]) => reg.setVisible(id === targetRegionId));
  viewRegionId = targetRegionId;
  maskBackdrop(viewRegionId);

  const palKey =
    targetRegionId === 'nl-amsterdam'
      ? 'amsterdam'
      : targetRegionId === 'cn-bj-tsinghua'
        ? 'tsinghua'
        : targetRegionId === 'cn-hk-mongkok'
          ? 'mongkok'
          : 'global';
  const pal = SKY_PALETTES[palKey];
  lowPolySky.setPalette(pal);
  scene.background = new THREE.Color(pal.horizon);
  sun.color.set(pal.sunColor);
  sun.intensity = pal.sunIntensity;
  hemi.color.set(pal.hemiSky);
  hemi.groundColor.set(pal.hemiGround);
  hemi.intensity = pal.hemiIntensity;
  scene.environmentIntensity = pal.envIntensity;
  renderer.toneMappingExposure = pal.exposure;
  (scene.fog as THREE.FogExp2).color.set(pal.fog);

  const amsterdam = targetRegionId === 'nl-amsterdam';
  sun.shadow.radius = amsterdam ? 0.72 : 1;
  const b = amsterdam ? 165 : targetRegionId === 'cn-bj-tsinghua' ? 320 : targetRegionId === 'global-whitebox' ? 880 : 420;
  Object.assign(sun.shadow.camera, { left: -b, right: b, top: b, bottom: -b });
  sun.shadow.camera.updateProjectionMatrix();
  if (targetRegionId === 'global-whitebox') {
    baseOverviewNear = 1.5;
    sun.shadow.normalBias = 1.1;
    sun.shadow.bias = -0.0006;
    sun.target.position.set(0, 0, 0);
    sun.position.set(-480, 620, 360);
    (scene.fog as THREE.FogExp2).density = 0.00048;
  } else if (targetRegionId === 'cn-bj-tsinghua') {
    baseOverviewNear = 1.0;
    sun.shadow.normalBias = 0.65;
    sun.shadow.bias = -0.0012;
    sun.target.position.set(160, 0, -210);
    sun.position.set(20, 220, -100);
    (scene.fog as THREE.FogExp2).density = 0.00048;
  } else if (targetRegionId === 'cn-hk-mongkok') {
    baseOverviewNear = 1.0;
    sun.shadow.normalBias = 0.55;
    sun.shadow.bias = -0.0012;
    sun.target.position.set(0, 0, 0);
    sun.position.set(-140, 240, 120);
    (scene.fog as THREE.FogExp2).density = 0.00045;
  } else {
    baseOverviewNear = 0.5;
    sun.shadow.normalBias = 0.045;
    sun.shadow.bias = -0.00016;
    sun.target.position.set(0, 0, 0);
    sun.position.set(-105, 172, 130);
    (scene.fog as THREE.FogExp2).density = 0.00068;
  }
  lowPolySky.setSunDirection(sun.position.clone().sub(sun.target.position));
  scene.add(sun.target);
  camera.near = baseOverviewNear;
  camera.updateProjectionMatrix();
  renderer.shadowMap.needsUpdate = true;

  await fetchRevisions(targetRegionId);
  // Configure infinite 3x3 global earth backdrop seamlessly around EVERY curated patch & global walk
  const patch = CURATED_PATCHES[targetRegionId];
  if (patch) {
    earthStream.group.visible = true;
    infiniteFloor.visible = true;
    earthStream.setOrigin(patch.lat, patch.lon, patch.cutout);
    earthStream.updateAround(0, 0, 1);
  } else if (targetRegionId === 'global-whitebox') {
    globalRegion.setVisible(false); // earthStream renders the seamless 3x3 ring without duplicating center tile
    earthStream.group.visible = true;
    infiniteFloor.visible = true;
    const origin=shibuyaOrigin(globalRegion.currentLat,globalRegion.currentLon);
    earthStream.setOrigin(origin?.lat ?? globalRegion.currentLat, origin?.lon ?? globalRegion.currentLon, null);
    if(loadingTrip)prepared?.attach();
    earthStream.updateAround(0, 0, 1);
  } else {
    earthStream.group.visible = false;
    infiniteFloor.visible = false;
  }
  updateGlobalSigns(earthStream.group,stopLocal,targetRegionId===GLOBAL_REGION_ID);
  applyCameraPreset(street);
  updateRegionChrome();
}

const CURATED_PATCHES: Record<
  string,
  {
    lat: number;
    lon: number;
    cutout: { minX: number; maxX: number; minZ: number; maxZ: number };
    exitRadius: number;
    enterRadius: number;
  }
> = {
  'nl-amsterdam': {
    lat: 52.37073,
    lon: 4.88943,
    cutout: { minX: -124, maxX: 124, minZ: -124, maxZ: 124 },
    exitRadius: 1500,
    enterRadius: 1100,
  },
  'cn-hk-mongkok': {
    lat: 22.325323562660984,
    lon: 114.16335330567503,
    cutout: { minX: -435, maxX: 435, minZ: -325, maxZ: 325 },
    exitRadius: 1800,
    enterRadius: 1350,
  },
  'cn-bj-tsinghua': {
    lat: 40.0024,
    lon: 116.3267,
    cutout: { minX: -1010, maxX: 1745, minZ: -1600, maxZ: 1060 },
    exitRadius: 2400,
    enterRadius: 1950,
  },
};

function geoDeltaMeters(lat1: number, lon1: number, lat2: number, lon2: number): [number, number] {
  const cosL = Math.max(0.15, Math.cos((lat2 * Math.PI) / 180));
  const dEast = (lon1 - lon2) * 111320 * cosL;
  const dSouth = -(lat1 - lat2) * 111320;
  return [dEast, dSouth];
}

let handoffBusy = false;

function seamlessExitCuratedToGlobal() {
  const ox = selfPlayer.position.x;
  const oz = selfPlayer.position.z;
  const [newLon, newLat] = earthStream.localToLonLat(ox, oz);
  selfPlayer.position.x -= ox;
  selfPlayer.position.z -= oz;
  camera.position.x -= ox;
  camera.position.z -= oz;
  controls.target.x -= ox;
  controls.target.z -= oz;
  Object.values(regions).forEach((r) => r.setVisible(false));
  playerRegionId = 'global-whitebox';
  viewRegionId = 'global-whitebox';
  maskBackdrop(viewRegionId);
  globalRegion.currentLat = newLat;
  globalRegion.currentLon = newLon;
  globalRegion.currentName = '全球漫游';
  selfGeo = { lon: newLon, lat: newLat, alt: 0 };
  applyCharacterScale();
  earthStream.setOrigin(newLat, newLon, null);
  earthStream.updateAround(0, 0, 1);
  remotePlayersMgr.rebaseOrigin((lon, lat) => earthStream.lonLatToLocal(lon, lat), getCharacterScale());
  net.sendMoveGeo(newLon, newLat, 0, selfPlayer.rotation.y, 'walk', playerRegionId);
  (scene.fog as THREE.FogExp2).color.set('#d5e6f2');
  (scene.fog as THREE.FogExp2).density = 0.00052;
  updateRegionChrome();
  syncUrl();
  showToast('已进入全球无限漫游');
}

async function seamlessEnterCuratedFromGlobal(targetId: string, curLat: number, curLon: number) {
  const patch = CURATED_PATCHES[targetId];
  if (!patch || handoffBusy) return;
  handoffBusy = true;
  try {
    await regions[targetId].load();
    const [targetLx, targetLz] = geoDeltaMeters(curLat, curLon, patch.lat, patch.lon);
    const dx = targetLx - selfPlayer.position.x;
    const dz = targetLz - selfPlayer.position.z;
    selfPlayer.position.x += dx;
    selfPlayer.position.z += dz;
    camera.position.x += dx;
    camera.position.z += dz;
    controls.target.x += dx;
    controls.target.z += dz;
    Object.entries(regions).forEach(([id, reg]) => reg.setVisible(id === targetId));
    playerRegionId = targetId;
    viewRegionId = targetId;
    maskBackdrop(viewRegionId);
    selfGeo = { lon: curLon, lat: curLat, alt: 0 };
    applyCharacterScale();
    earthStream.setOrigin(patch.lat, patch.lon, patch.cutout);
    earthStream.updateAround(selfPlayer.position.x, selfPlayer.position.z, 1);
    remotePlayersMgr.rebaseOrigin((lon, lat) => earthStream.lonLatToLocal(lon, lat), getCharacterScale());
    net.sendMoveGeo(curLon, curLat, 0, selfPlayer.rotation.y, 'walk', playerRegionId);
    updateRegionChrome();
    syncUrl();
    showToast(`已回到 ${regionName(targetId)}`);
  } finally {
    handoffBusy = false;
  }
}

const transit=new TransitGuide();
const updateGlobalSigns=addStopSigns(regions);
const stopLocal=(lon:number,lat:number)=>earthStream.lonLatToLocal(lon,lat);
let prepared:Awaited<ReturnType<typeof earthStream.prepareLanding>>|undefined;
function clearTrip(){prepared?.discard();prepared=undefined;pendingTrip=undefined;}
let pendingTrip:{to:Stop;goal:GeoPoint}|undefined;
let loadingTrip=false;
async function returnToPlayer(){
  if(isRemoteBrowsing()){
    if(playerRegionId===GLOBAL_REGION_ID){
      globalRegion.currentLat=selfGeo.lat;globalRegion.currentLon=selfGeo.lon;
      const station=nearestStop(selfGeo,GLOBAL_REGION_ID);
      globalRegion.currentName=station&&station.distance<1800?station.stop.city!:'全球漫游';
      selfPlayer.position.set(0,0,0);
    }
    globalPreview=false;
    await showRegionInViewport(playerRegionId,false);
    const [x,z]=earthStream.lonLatToLocal(selfGeo.lon,selfGeo.lat);
    selfPlayer.position.set(x,playerHeight(x,z),z);
    remotePlayersMgr.rebaseOrigin((lon,lat)=>earthStream.lonLatToLocal(lon,lat),getCharacterScale());
  }
  applyCameraPreset(true);
}
async function arrive(to:Stop){
  const goal=pendingTrip?.goal??to;
  loadingTrip=true;
  try{
    globalPreview=false;keys.clear();transit.clear();
    playerRegionId=to.region;selfJumpY=selfVelY=0;selfGrounded=true;
    if(to.city){globalRegion.currentName=to.city;globalRegion.currentLat=to.lat;globalRegion.currentLon=to.lon;}
    selfPlayer.position.set(to.x,0,to.z);selfPlayer.rotation.y=prepared?.heading??Math.PI;
    selfGeo={lat:to.lat,lon:to.lon,alt:0};applyCharacterScale();
    await showRegionInViewport(to.region,true);
    syncSelfGeoFromLocal();applyCameraPreset(true);
    net.sendMoveGeo(selfGeo.lon,selfGeo.lat,selfGeo.alt,selfPlayer.rotation.y,'idle',playerRegionId);
    remotePlayersMgr.rebaseOrigin((lon,lat)=>earthStream.lonLatToLocal(lon,lat),getCharacterScale());
    lastShareInviteUrl='';syncUrl();updateInviteUI();
    const walk=Math.round(haversineMeters(goal,to));
    showToast('已抵达 '+to.name+(walk>5?' · 距目的地约 '+walk+' 米':''));
  }finally{clearTrip();loadingTrip=false;}
}
async function boardTransit(to:Stop,goal:GeoPoint){
  if(pendingTrip||loadingTrip)return;
  if(localPhysics.held){showToast('请先放下手中的物品');return;}
  if(bikes.riding){showToast('请先停车下车');return;}
  if(!selfGrounded||mode!=='play'){showToast('请回到地面游玩模式后乘车');return;}
  const from=nearestStop(selfGeo,playerRegionId);
  if(!from||from.distance>boardingRadius){transit.plan(selfGeo,playerRegionId,to,goal);await returnToPlayer();return;}
  if(from.stop.id===to.id){transit.clear();await returnToPlayer();return;}
  const trip=pendingTrip={to,goal};
  try{
    if(to.city){
      showToast('正在核对 '+to.name+' 周边地面…');
      const landing=await earthStream.prepareLanding(to);
      if(pendingTrip!==trip){landing.discard();return;}
      prepared=landing;
    }else{
      const dest=regions[to.region];await dest.load();
      const point=dest.resolveMove?.(to.x+1,to.z+1,to.x,to.z,.6);
      if(point&&(point.x!==to.x||point.z!==to.z))throw Error('站点暂时无法通行，请改选其他站点');
    }
    if(pendingTrip!==trip)return;
    if(!netConnected){
      if(netState!=='offline')throw Error('连接恢复后请重新乘车');
      await arrive(to);return;
    }
    net.board(to.id);
    window.setTimeout(()=>{if(pendingTrip===trip&&!loadingTrip){clearTrip();showToast('乘车未确认，请重试');}},6000);
  }catch(error){clearTrip();showToast(error instanceof Error?error.message:'站点加载失败');}
}

// ---------- Mode Switching (Play / F2 Edit / F3 Debug) ----------
const designDomains = new DesignDomainSystem(scene);
let preEditViewMode: ViewMode = 'third';
let prScope: 'domain' | 'all' = 'domain';
let previewingRevisionId: string | null = null;

function enterBuildCamera() {
  releasePointerLock();
  walkMode = false;
  camera.fov = 54;
  camera.updateProjectionMatrix();
  controls.enableDamping = true;
  controls.enablePan = true;
  controls.minDistance = 6;
  controls.maxDistance = 680;
  controls.maxPolarAngle = Math.PI * 0.485;
  const p = selfPlayer.position;
  const dist = viewRegionId === 'nl-amsterdam' ? 68 : 115;
  controls.target.set(p.x, Math.max(2, p.y + 4), p.z);
  camera.position.set(p.x - dist * 0.58, p.y + dist * 0.72, p.z + dist * 0.68);
  controls.update();
}

function setMode(next: AppMode) {
  if (isRemoteBrowsing() && next === 'edit') {
    showToast('远程浏览仅支持观看，请先乘车到站再参与共建');
    return;
  }
  const wasEdit = mode === 'edit';
  if (wasEdit) {
    const prevBid = amsRegion.selected?.id;
    amsRegion.selected = null;
    amsRegion.draft = null;
    previewingRevisionId = null;
    amsRegion.setBuildOverlayVisible(false);
    designDomains.deactivate();
    canvas.style.cursor = '';
    if (prevBid) amsRegion.rebuildBuilding(prevBid);
    mkRegion.setBlockGhost(null);
  }
  if (mode === 'debug' && viewRegionId === 'nl-amsterdam') {
    amsRegion.lodMode = 0;
    amsRegion.facade = true;
    $('btnLod').textContent = '自动 LOD';
    tileBoundsOverlay.setEnabled(false);
    $<HTMLInputElement>('btnTileBounds').checked = false;
  }
  mode = next;
  document.body.dataset.mode = next;
  $('debug').hidden = next !== 'debug';
  $('devDrawer').hidden = next !== 'edit';
  $('modebar').hidden = next === 'play';
  $('modeName').textContent = next === 'edit' ? '建造模式' : '渲染调试';
  $('pickHint').hidden = next !== 'edit';
  $('menu').hidden = true;
  $('phone').hidden = true;
  if (!$('mapModal').hidden) worldMap.close();
  controls.enabled = true;
  if (next === 'debug') {
    resetPerf();
    $('perf').textContent = '采样中…';
    updateDebugButtons();
  }
  if (next === 'edit') {
    preEditViewMode = viewMode;
    enterBuildCamera();
    mkRegion.setBlockGhost(null);
    $('devAmsEmpty').hidden = false;
    $('devAmsSelected').hidden = true;
    $('devSubmitBox').hidden = true;
    const domainSummary = document.getElementById('devDomainSummary');
    if (viewRegionId === 'nl-amsterdam') {
      designDomains.deactivate();
      amsRegion.setBuildOverlayVisible(true);
      if (domainSummary) {
        domainSummary.textContent = `已按 OSM / 3DBAG 建筑轮廓划定 ${amsRegion.buildings.length} 个建造域`;
      }
    } else {
      amsRegion.setBuildOverlayVisible(false);
      const regionDomains: OsmDesignDomain[] =
        viewRegionId === 'cn-hk-mongkok'
          ? [...mkRegion.getDesignDomains(), ...earthStream.getDesignDomains(viewRegionId)]
          : viewRegionId === 'cn-bj-tsinghua'
            ? [...thuRegion.getDesignDomains(), ...earthStream.getDesignDomains(viewRegionId)]
            : earthStream.getDesignDomains(viewRegionId);
      designDomains.activate(regionDomains);
      if (domainSummary) {
        domainSummary.textContent = regionDomains.length
          ? `已按 OpenStreetMap 建筑轮廓划定 ${regionDomains.length} 个建造域`
          : '正在加载当前区域 OpenStreetMap 建筑轮廓…';
      }
    }
    void fetchRevisions(viewRegionId);
    renderPrList();
  } else if (wasEdit && !inTitleScreen) {
    applyCameraPreset(preEditViewMode);
  }
  revealHud();
}

function updateDebugButtons() {
  $('btnVariantOrig').classList.toggle('active', amsRegion.variant === 'orig');
  $('btnVariantBlender').classList.toggle('active', amsRegion.variant === 'blender');
  $('btnLod').textContent = ['自动 LOD', '锁定 2.2', '锁定 1.2'][amsRegion.lodMode];
  const facadeInput = $<HTMLInputElement>('btnFacade');
  facadeInput.checked = amsRegion.facade && amsRegion.variant === 'orig';
  facadeInput.disabled = amsRegion.variant === 'blender';
  $<HTMLInputElement>('btnTileBounds').checked = tileBoundsOverlay.isEnabled();
}

$<HTMLInputElement>('btnTileBounds').onchange = () => {
  const next = $<HTMLInputElement>('btnTileBounds').checked;
  tileBoundsOverlay.setEnabled(next);
  if (next) tileBoundsOverlay.update(tileScheduler.getAllDebugBoxes(), performance.now() + 300);
};

// ---------- F2 Build Mode: Design Domain Export/Import & Community Versions ----------
function selectAmsBuilding(b: AmsBuilding | null) {
  const prevId = amsRegion.selected?.id;
  amsRegion.selected = b;
  previewingRevisionId = null;
  amsRegion.setHoveredBuilding(null);
  amsRegion.updateSelectedDomainOverlay(b);
  if (!b) {
    amsRegion.draft = null;
    $('devAmsEmpty').hidden = false;
    $('devAmsSelected').hidden = true;
    $('devSubmitBox').hidden = true;
    if (prevId) amsRegion.rebuildBuilding(prevId);
    renderPrList();
    return;
  }
  const cur = amsRegion.getBuildingCurrentState(b);
  amsRegion.draft = {
    buildingId: b.id,
    heightScale: cur.heightScale,
    roofColor: cur.roofColor,
    note: '',
    parsedGlb: cur.parsedGlb,
  };
  $('devAmsEmpty').hidden = true;
  $('devAmsSelected').hidden = false;
  $('devSubmitBox').hidden = true;
  const shortId = b.id.split('.').at(-1) || b.id;
  $('devBid').textContent = `设计域 #${shortId.slice(-6)}`;
  const dx = Math.round(b.bbox[3] - b.bbox[0]);
  const dz = Math.round(b.bbox[5] - b.bbox[2]);
  $('devBmeta').textContent =
    `${dx}m × ${dz}m · 占地 ${b.area} m² · ${b.year || '—'} 年\n` +
    (cur.author ? `生效版本：${cur.revisionId}（${cur.author}）` : '生效版本：基准模型');
  $<HTMLInputElement>('devNoteAms').value = '';
  $('devStatus').textContent = '';
  lastImportReport = null;
  lastImportBaseRevisionId = null;
  renderValidationChecks(null);
  amsRegion.setViolationOverlay(null, null);
  if (prevId && prevId !== b.id) amsRegion.rebuildBuilding(prevId);
  amsRegion.rebuildBuilding(b.id);
  renderPrList();
}

let lastImportReport: DomainValidationReport | null = null;
let lastImportBaseRevisionId: string | null = null;

function getLatestMergedRevisionId(regionId: string, buildingId: string): string | null {
  const list = regionRevisions.get(regionId) || [];
  const hit = list.find(
    (r: any) =>
      r.status === 'merged' &&
      r.payload?.kind === 'building_glb' &&
      String(r.payload.buildingId) === buildingId
  );
  return hit ? String(hit.revisionId) : null;
}

function renderValidationChecks(report: DomainValidationReport | null) {
  const el = $('devCheckList');
  if (!report || !report.checks.length) {
    el.hidden = true;
    el.innerHTML = '';
    return;
  }
  el.hidden = false;
  el.innerHTML = report.checks
    .map(
      (c) =>
        `<div class="drawer-check-row${c.ok ? '' : ' fail'}">` +
        `<span class="chk-name">${c.ok ? '✓' : '✗'} ${c.label.replace(/</g, '&lt;')}</span>` +
        `<span class="chk-detail">${c.detail.replace(/</g, '&lt;')}</span>` +
        `</div>`
    )
    .join('');
}

function selectGridDomain(d: OsmDesignDomain | null) {
  previewingRevisionId = null;
  lastImportReport = null;
  lastImportBaseRevisionId = null;
  renderValidationChecks(null);
  designDomains.setSelected(d);
  if (!d) {
    $('devAmsEmpty').hidden = false;
    $('devAmsSelected').hidden = true;
    $('devSubmitBox').hidden = true;
    renderPrList();
    return;
  }
  $('devAmsEmpty').hidden = true;
  $('devAmsSelected').hidden = false;
  $('devSubmitBox').hidden = true;
  const dims = domainDimensions(d);
  $('devBid').textContent = d.label;
  $('devBmeta').textContent =
    `轮廓来源：${d.source}\n` +
    `基底尺寸：${dims.width.toFixed(1)}m × ${dims.depth.toFixed(1)}m（约 ${Math.round(dims.area)} m²） · 高 ${d.height.toFixed(1)}m\n` +
    `建造域 ID：${d.id}`;
  $<HTMLInputElement>('devNoteAms').value = '';
  $('devStatus').textContent = '';
  renderPrList();
}

$('btnCloseDevCard').onclick = () => {
  if (viewRegionId === 'nl-amsterdam' && amsRegion.selected) selectAmsBuilding(null);
  else if (viewRegionId !== 'nl-amsterdam' && designDomains.selected) selectGridDomain(null);
  else setMode('play');
};
$('btnDevFocus').onclick = () => {
  if (viewRegionId === 'nl-amsterdam' && amsRegion.selected) {
    const [x, , z] = amsRegion.selected.anchor;
    walkMode = false;
    camera.fov = 50;
    camera.updateProjectionMatrix();
    controls.minDistance = 5;
    controls.maxDistance = 680;
    controls.enablePan = true;
    camera.position.set(x - 24, 32, z + 30);
    controls.target.set(x, 8, z);
    if (!inTitleScreen) controls.update();
  } else if (designDomains.selected) {
    const d = designDomains.selected;
    const [cx, cz] = domainCenter(d);
    const dims = domainDimensions(d);
    const span = Math.max(24, Math.hypot(dims.width, dims.depth) * 1.35);
    walkMode = false;
    camera.fov = 50;
    camera.updateProjectionMatrix();
    controls.minDistance = 6;
    controls.maxDistance = 680;
    controls.enablePan = true;
    camera.position.set(cx - span * 0.72, d.groundY + Math.max(26, d.height + span * 0.68), cz + span * 0.85);
    controls.target.set(cx, d.groundY + Math.min(14, d.height * 0.5), cz);
    if (!inTitleScreen) controls.update();
  }
};
$('btnDevExport').onclick = () => {
  if (viewRegionId === 'nl-amsterdam' && amsRegion.selected) {
    const baseRev = getLatestMergedRevisionId(viewRegionId, amsRegion.selected.id);
    $('devStatus').textContent = '正在打包建造域创作包（模型 + 边界壳 + 邻楼参照 + 约束）…';
    amsRegion
      .exportSelectedPackageZip(baseRev)
      .then((info) => {
        $('devStatus').textContent =
          `✓ 已导出 .zip 创作包（含 ${info.neighborCount} 栋周边参照、${info.seamCount} 条共墙接缝约束与 AI_GUIDE.md）`;
      })
      .catch((e) => ($('devStatus').textContent = `✗ ${e.message}`));
  } else if (designDomains.selected) {
    const baseRev = getLatestMergedRevisionId(viewRegionId, designDomains.selected.id);
    $('devStatus').textContent = '正在打包 OSM 建造域创作包（模型 + 边界壳 + 邻楼参照 + 约束）…';
    designDomains
      .exportPackage(designDomains.selected, baseRev)
      .then((info) => {
        $('devStatus').textContent =
          `✓ 已导出 .zip 创作包（含 ${info.neighborCount} 栋周边参照、${info.seamCount} 条共墙接缝约束与 AI_GUIDE.md）`;
      })
      .catch((e) => ($('devStatus').textContent = `✗ ${e.message}`));
  }
};
$('btnDevUpload').onclick = () => $<HTMLInputElement>('devFileInput').click();
$('btnDevReset').onclick = () => {
  if (viewRegionId === 'nl-amsterdam' && amsRegion.selected) {
    selectAmsBuilding(amsRegion.selected);
    showToast('已放弃本次导入预览');
  } else if (designDomains.selected) {
    selectGridDomain(designDomains.selected);
    showToast('已放弃本次导入预览');
  }
};

async function unpackImportedFile(file: File): Promise<{ glbBuffer: ArrayBuffer; manifest: PackageManifest | null }> {
  const ab = await file.arrayBuffer();
  if (/\.zip$/i.test(file.name)) {
    const entries = await extractZipEntries(ab);
    let modelBytes: Uint8Array | undefined;
    let manifest: PackageManifest | null = null;
    for (const [rawName, data] of entries.entries()) {
      const base = rawName.split('/').pop()?.toLowerCase() || '';
      if (base === 'model.glb') {
        modelBytes = data;
      } else if (base === 'manifest.json') {
        try {
          manifest = JSON.parse(new TextDecoder().decode(data)) as PackageManifest;
        } catch {
          manifest = null;
        }
      }
    }
    if (!modelBytes) {
      for (const [rawName, data] of entries.entries()) {
        const base = rawName.split('/').pop()?.toLowerCase() || '';
        if (base.endsWith('.glb') && base !== 'boundary.glb' && base !== 'context.glb') {
          modelBytes = data;
          break;
        }
      }
    }
    if (!modelBytes) {
      throw new Error('ZIP 包内未找到 model.glb（请确认只导出目标模型）');
    }
    const copy = new Uint8Array(modelBytes.byteLength);
    copy.set(modelBytes);
    return { glbBuffer: copy.buffer, manifest };
  }
  return { glbBuffer: ab, manifest: null };
}

async function importDomainGlbFile(file: File) {
  if (!/\.(glb|zip)$/i.test(file.name)) {
    $('devStatus').textContent = '✗ 请导入 .glb 模型或 .zip 创作包';
    return;
  }
  if (viewRegionId === 'nl-amsterdam') {
    const b = amsRegion.selected;
    if (!b || !amsRegion.draft) return;
    $('devStatus').textContent = '正在执行基底轮廓、贴地、共墙连续性与性能校验…';
    renderValidationChecks(null);
    try {
      const { glbBuffer, manifest } = await unpackImportedFile(file);
      const orig22 = await amsRegion.ensureBuildingOrig22(b);
      const parsed = parseAndValidateGlb(glbBuffer, {
        id: b.id,
        anchor: b.anchor,
        parts: b.parts,
        originalPositions: orig22,
      });
      const currentBaseRev = getLatestMergedRevisionId(viewRegionId, b.id);
      const report = amsRegion.validateImportedGlb(b, parsed, glbBuffer.byteLength, manifest, currentBaseRev);
      previewingRevisionId = null;
      lastImportReport = report;
      lastImportBaseRevisionId = manifest ? manifest.baseRevisionId : currentBaseRev;
      amsRegion.draft.parsedGlb = parsed;
      amsRegion.draft.heightScale = 100;
      amsRegion.draft.glbBuffer = report.ok ? glbBuffer : undefined;
      amsRegion.rebuildBuilding(b.id);
      amsRegion.setViolationOverlay(b, report);
      renderValidationChecks(report);
      $('devSubmitBox').hidden = !report.ok;
      $('devStatus').textContent = report.ok
        ? `✓ 全部安检通过（${report.tris.toLocaleString()} 面 · ${report.sizeText}），可填写说明并发布社区版本`
        : `✗ 存在未通过的边界或连续性约束（已在 3D 视口标红问题点位/接缝），修正后方可发布`;
      renderPrList();
    } catch (err: any) {
      lastImportReport = null;
      renderValidationChecks(null);
      $('devSubmitBox').hidden = true;
      $('devStatus').textContent = `✗ ${err?.message || '模型解析失败'}`;
    }
    return;
  }

  const d = designDomains.selected;
  if (!d) return;
  $('devStatus').textContent = '正在对照 OSM 建筑轮廓校验边界、贴地与共墙连续性…';
  renderValidationChecks(null);
  try {
    const { glbBuffer, manifest } = await unpackImportedFile(file);
    const currentBaseRev = getLatestMergedRevisionId(viewRegionId, d.id);
    const report = await designDomains.previewAndValidateBuffer(d, glbBuffer, manifest, currentBaseRev);
    previewingRevisionId = null;
    lastImportReport = report;
    lastImportBaseRevisionId = manifest ? manifest.baseRevisionId : currentBaseRev;
    renderValidationChecks(report);
    $('devSubmitBox').hidden = !report.ok;
    $('devStatus').textContent = report.ok
      ? `✓ 全部安检通过（${report.tris.toLocaleString()} 面 · ${report.sizeText}），可填写说明并发布社区版本`
      : `✗ 存在未通过的边界或连续性约束（已在 3D 视口标红问题点位/接缝），修正后方可发布`;
    renderPrList();
  } catch (err: any) {
    lastImportReport = null;
    renderValidationChecks(null);
    $('devSubmitBox').hidden = true;
    $('devStatus').textContent = `✗ ${err?.message || '模型解析失败'}`;
  }
}

$<HTMLInputElement>('devFileInput').onchange = async (e) => {
  const input = e.target as HTMLInputElement;
  const f = input.files?.[0];
  input.value = '';
  if (f) await importDomainGlbFile(f);
};

const devDropZone = document.getElementById('devDropZone');
if (devDropZone) {
  devDropZone.addEventListener('dragover', (e) => {
    e.preventDefault();
    devDropZone.classList.add('dragover');
  });
  devDropZone.addEventListener('dragleave', () => {
    devDropZone.classList.remove('dragover');
  });
  devDropZone.addEventListener('drop', (e) => {
    e.preventDefault();
    devDropZone.classList.remove('dragover');
    const f = e.dataTransfer?.files?.[0];
    if (f) void importDomainGlbFile(f);
  });
}

$('btnSubmitAmsPr').onclick = async () => {
  const isAms = viewRegionId === 'nl-amsterdam';
  const targetId = isAms ? amsRegion.selected?.id : designDomains.selected?.id;
  const glbBuf = isAms ? amsRegion.draft?.glbBuffer : designDomains.draftBuffer;
  if (!targetId || !glbBuf || (lastImportReport && !lastImportReport.ok)) {
    $('devStatus').textContent = '请先导入通过全部边界与连续性校验的模型后再发布';
    return;
  }
  $('devStatus').textContent = '正在发布至社区投票池…';
  try {
    const body: any = {
      regionId: viewRegionId,
      buildingId: targetId,
      author: displayName,
      heightScale: isAms ? (amsRegion.draft?.heightScale ?? 100) : 100,
      roofColor: isAms ? (amsRegion.draft?.roofColor ?? '#98594c') : '#98594c',
      note: $<HTMLInputElement>('devNoteAms').value.trim(),
      baseRevisionId: lastImportBaseRevisionId,
      validationChecks: lastImportReport?.checks.map((c) => ({
        rule: c.label,
        ok: c.ok,
        detail: c.detail,
      })),
      glbBase64: arrayBufferToBase64(glbBuf),
    };
    const res = await fetch(`${apiBase}/api/revisions/glb`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', ...getAuthHeaders(guestToken) },
      body: JSON.stringify(body),
    });
    if (!res.ok) throw new Error('发布失败');
    const rec = await res.json();
    $('devStatus').textContent =
      rec.status === 'pending_review'
        ? `✓ 版本 ${rec.revisionId} 已发布，进入社区投票（满 ${rec.voteThreshold ?? 3} 票自动生效）`
        : `✗ 服务端安检未通过，详见下方版本记录`;
    $('devSubmitBox').hidden = true;
    $<HTMLInputElement>('devNoteAms').value = '';
    lastImportReport = null;
    lastImportBaseRevisionId = null;
    renderValidationChecks(null);
    if (isAms && amsRegion.draft) {
      amsRegion.draft.glbBuffer = undefined;
      amsRegion.setViolationOverlay(null, null);
    } else {
      designDomains.draftBuffer = null;
      designDomains.clearViolations();
    }
    await fetchRevisions(viewRegionId);
    renderPrList();
  } catch (err: any) {
    $('devStatus').textContent = `✗ ${err?.message || '无法连接服务端'}`;
  }
};

const PR_STATUS: Record<string, string> = {
  pending_review: '投票中',
  merged: '已生效',
  rejected: '未过审',
  reverted: '已回退',
};

function setPrScope(next: 'domain' | 'all') {
  prScope = next;
  document.getElementById('prScopeDomain')?.classList.toggle('active', next === 'domain');
  document.getElementById('prScopeAll')?.classList.toggle('active', next === 'all');
  renderPrList();
}
document.getElementById('prScopeDomain')?.addEventListener('click', () => setPrScope('domain'));
document.getElementById('prScopeAll')?.addEventListener('click', () => setPrScope('all'));

function getLocalVoterKey(): string {
  return lifeStore.getState().playerId || displayName || 'guest';
}

function renderPrList() {
  const all = regionRevisions.get(viewRegionId) || [];
  const selectedBid = viewRegionId === 'nl-amsterdam' ? amsRegion.selected?.id : designDomains.selected?.id;
  const list =
    prScope === 'domain' && selectedBid
      ? all.filter((r: any) => r.payload?.kind === 'building_glb' && r.payload.buildingId === selectedBid)
      : all;
  const el = $('prList');
  if (!list.length) {
    el.innerHTML =
      prScope === 'domain' && selectedBid
        ? '<div class="muted">当前设计域暂无社区版本，可导入 .glb 发起首个提案</div>'
        : '<div class="muted">当前区域暂无社区版本提案</div>';
    return;
  }
  const voterKey = getLocalVoterKey();
  el.innerHTML = list
    .map((r: any) => {
      const fails = (r.checks || []).filter((c: any) => !c.ok);
      const checkHtml = fails.length
        ? fails.map((c: any) => `<div class="check-fail">✗ ${c.rule}: ${c.detail}</div>`).join('')
        : '<div class="check-ok">✓ 边界与网格安检通过</div>';
      const isGlb = r.payload?.kind === 'building_glb';
      const rawBid = isGlb ? String(r.payload.buildingId) : '';
      const shortBid = rawBid.includes('::') ? rawBid.split('::').at(-1) : rawBid.split('.').at(-1)?.slice(-6);
      const detailLine = isGlb
        ? `设计域 ${shortBid} · ${r.payload.tris ? `${Number(r.payload.tris).toLocaleString()} 面 GLB` : `高度 ${r.payload.heightScale}%`}`
        : `(${r.payload?.x}, ${r.payload?.z}) · ${r.payload?.width}×${r.payload?.depth}×${r.payload?.height}m`;

      const votes = Number(r.votes ?? 0);
      const threshold = Math.max(1, Number(r.voteThreshold ?? 3));
      const pct = Math.min(100, Math.round((votes / threshold) * 100));
      const voters: string[] = Array.isArray(r.voters) ? r.voters : [];
      const voted = voters.includes(voterKey) || voters.includes(displayName);
      const isPreviewing = previewingRevisionId === r.revisionId;

      const voteBarHtml =
        r.status === 'pending_review'
          ? `<div class="pr-vote-row">
              <div class="pr-vote-bar"><div class="pr-vote-fill" style="width:${pct}%"></div></div>
              <span class="pr-vote-num">${votes}/${threshold} 票</span>
            </div>`
          : r.status === 'merged'
            ? `<div class="pr-vote-row"><span class="pr-vote-num">社区赞成 ${votes} 票 · 当前生效</span></div>`
            : '';

      const actions: string[] = [];
      if (r.status === 'pending_review') {
        actions.push(
          `<button class="ui-text pr-vote-btn${voted ? ' voted' : ''}" data-act="vote" data-id="${r.revisionId}">${
            voted ? `▲ 已赞成 (${votes})` : `△ 赞成 (${votes})`
          }</button>`
        );
      }
      if (isGlb && r.status !== 'rejected') {
        actions.push(
          `<button class="ui-text${isPreviewing ? ' active' : ''}" data-act="preview" data-id="${r.revisionId}">${
            isPreviewing ? '退出预览' : '3D 预览'
          }</button>`
        );
      }
      if (canReview && r.status === 'pending_review') {
        actions.push(`<button class="ui-action" data-act="merge" data-id="${r.revisionId}">直接生效</button>`);
      } else if (canReview && r.status === 'merged') {
        actions.push(`<button class="ui-text" data-act="revert" data-id="${r.revisionId}">回退版本</button>`);
      }

      return `<div class="pr-item${isPreviewing ? ' previewing' : ''}">
        <div class="pr-head"><b>${r.revisionId} · ${(r.payload?.note || '无说明').replace(/</g, '&lt;')}</b><span class="pr-badge ${r.status}">${PR_STATUS[r.status] || r.status}</span></div>
        <div class="muted">${String(r.author || '旅人').replace(/</g, '&lt;')} · ${detailLine}</div>
        ${checkHtml}
        ${voteBarHtml}
        ${actions.length ? `<div class="pr-actions">${actions.join('')}</div>` : ''}
      </div>`;
    })
    .join('');
}

$('prList').addEventListener('click', async (e) => {
  const btn = (e.target as HTMLElement).closest('button[data-act]') as HTMLButtonElement | null;
  if (!btn) return;
  const { act, id } = btn.dataset;
  if (!act || !id) return;

  if (act === 'preview') {
    const all = regionRevisions.get(viewRegionId) || [];
    const rec = all.find((x: any) => x.revisionId === id);
    if (!rec || rec.payload?.kind !== 'building_glb') return;
    if (previewingRevisionId === id) {
      previewingRevisionId = null;
      if (viewRegionId === 'nl-amsterdam' && amsRegion.selected) selectAmsBuilding(amsRegion.selected);
      else if (designDomains.selected) selectGridDomain(designDomains.selected);
      return;
    }
    if (viewRegionId === 'nl-amsterdam') {
      const targetB = amsRegion.buildings.find((b) => b.id === rec.payload.buildingId) || null;
      if (!targetB) {
        showToast('未在当前场景找到对应设计域');
        return;
      }
      if (amsRegion.selected?.id !== targetB.id) {
        selectAmsBuilding(targetB);
      }
      $('devStatus').textContent = `正在加载版本 ${id} 的 3D 预览…`;
      const parsed = rec.payload.glbFile
        ? await amsRegion.loadRevisionGlb(targetB, rec.payload.glbFile, apiBase)
        : undefined;
      previewingRevisionId = id;
      if (amsRegion.draft) {
        amsRegion.draft.heightScale = rec.payload.heightScale ?? 100;
        amsRegion.draft.roofColor = rec.payload.roofColor ?? amsRegion.draft.roofColor;
        amsRegion.draft.parsedGlb = parsed;
        amsRegion.draft.glbBuffer = undefined;
      }
      $('devSubmitBox').hidden = true;
      amsRegion.rebuildBuilding(targetB.id);
      const [x, , z] = targetB.anchor;
      controls.target.set(x, 8, z);
      camera.position.set(x - 24, 32, z + 30);
      controls.update();
      $('devStatus').textContent = `正在 3D 预览版本 ${id}（by ${rec.author || '旅人'}）`;
      renderPrList();
      return;
    }
    const targetD = designDomains.findById(String(rec.payload.buildingId));
    if (!targetD || !rec.payload.glbFile) {
      showToast('未在当前设计域网格内找到该提案');
      return;
    }
    if (designDomains.selected?.id !== targetD.id) {
      selectGridDomain(targetD);
    }
    $('devStatus').textContent = `正在加载版本 ${id} 的 3D 预览…`;
    try {
      await designDomains.previewGlbUrl(targetD, `${apiBase}/api/uploads/${rec.payload.glbFile}`);
      previewingRevisionId = id;
      $('devSubmitBox').hidden = true;
      const [cx, cz] = domainCenter(targetD);
      controls.target.set(cx, targetD.groundY + Math.min(14, targetD.height * 0.5), cz);
      camera.position.set(cx - 34, targetD.groundY + Math.max(28, targetD.height + 24), cz + 40);
      controls.update();
      $('devStatus').textContent = `正在 3D 预览版本 ${id}（by ${rec.author || '旅人'}）`;
      renderPrList();
    } catch (err: any) {
      $('devStatus').textContent = `✗ ${err?.message || '无法预览该版本'}`;
    }
    return;
  }

  if (act === 'vote') {
    const r = await fetch(`${apiBase}/api/revisions/${id}/vote`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', ...getAuthHeaders(guestToken) },
      body: JSON.stringify({ voter: getLocalVoterKey() }),
    });
    if (r.ok) {
      const updated = await r.json();
      if (updated.status === 'merged') {
        showToast(`${id} 已达社区票数阈值，自动生效并同步全服`);
      } else {
        showToast(`${id} 当前票数 ${updated.votes}/${updated.voteThreshold ?? 3}`);
      }
      await fetchRevisions(viewRegionId);
      if (viewRegionId === 'nl-amsterdam' && amsRegion.selected && updated.status === 'merged') {
        selectAmsBuilding(amsRegion.selected);
      } else {
        renderPrList();
      }
    } else {
      const err = await r.json().catch(() => ({}));
      showToast(err.message || '投票失败', 2600);
    }
    return;
  }

  const r = await fetch(`${apiBase}/api/revisions/${id}/${act}`, {
    method: 'POST',
    headers: { ...getAuthHeaders(guestToken) },
  });
  if (r.ok) {
    showToast(act === 'merge' ? `已生效 ${id} 并同步全服` : `已回退 ${id}`);
    await fetchRevisions(viewRegionId);
    if (viewRegionId === 'nl-amsterdam' && amsRegion.selected) {
      selectAmsBuilding(amsRegion.selected);
    } else {
      renderPrList();
    }
  } else {
    const err = await r.json().catch(() => ({}));
    showToast(err.message || '无权执行此操作', 3200);
  }
});

// Canvas hover & click in F2 Build Mode (All Regions)
const raycaster = new THREE.Raycaster();
const pointerNDC = new THREE.Vector2();
let ptrDown: [number, number] | null = null;
let lastHoverPickAt = 0;
canvas.addEventListener('pointerdown', (e) => {
  ptrDown = [e.clientX, e.clientY];
});
canvas.addEventListener('pointermove', (e) => {
  if (mode !== 'edit' || e.buttons !== 0) return;
  const now = performance.now();
  if (now - lastHoverPickAt < 45) return;
  lastHoverPickAt = now;
  pointerNDC.set((e.clientX / innerWidth) * 2 - 1, -(e.clientY / innerHeight) * 2 + 1);
  camera.updateMatrixWorld();
  raycaster.setFromCamera(pointerNDC, camera);
  if (viewRegionId === 'nl-amsterdam') {
    const hitB = amsRegion.pickBuilding(raycaster);
    amsRegion.setHoveredBuilding(hitB);
    canvas.style.cursor = hitB ? 'pointer' : '';
  } else {
    const hitD = designDomains.pick(raycaster);
    designDomains.setHovered(hitD);
    canvas.style.cursor = hitD ? 'pointer' : '';
  }
});
canvas.addEventListener('pointerup', (e) => {
  if (mode !== 'edit' || !ptrDown || e.button !== 0) return;
  if (Math.hypot(e.clientX - ptrDown[0], e.clientY - ptrDown[1]) > 5) return;
  pointerNDC.set((e.clientX / innerWidth) * 2 - 1, -(e.clientY / innerHeight) * 2 + 1);
  camera.updateMatrixWorld();
  raycaster.setFromCamera(pointerNDC, camera);
  if (viewRegionId === 'nl-amsterdam') {
    const hitB = amsRegion.pickBuilding(raycaster);
    selectAmsBuilding(hitB);
  } else {
    const hitD = designDomains.pick(raycaster);
    selectGridDomain(hitD);
  }
});

// ---------- Map & 3D remote browsing ----------
const worldMap = createWorldMap({
  regions, globalRegion,
  chooseHome:unit=>{housing.preferred=unit;togglePhone(true,'house');},
  player: () => {
    if (!isRemoteBrowsing()) syncSelfGeoFromLocal();
    return { region: playerRegionId, x: selfPlayer.position.x, z: selfPlayer.position.z, lat: selfGeo.lat, lon: selfGeo.lon };
  },
  others: () => remotePlayersMgr.getVisiblePositions(),
  revisions: id => regionRevisions.get(id) ?? [],
  loadRevisions: fetchRevisions,
  notify: showToast,
  close: () => { controls.enabled=true; revealHud(); },
  async browse(id, place, geo) {
    globalPreview=id===GLOBAL_REGION_ID&&playerRegionId===GLOBAL_REGION_ID;
    if (id === 'global-whitebox' && geo) {
      globalRegion.currentName = geo.name;
      globalRegion.currentLat = geo.lat;
      globalRegion.currentLon = geo.lon;
    }
    await showRegionInViewport(id, false);
    if (place) {
      const distance = id === 'nl-amsterdam' ? 28 : 95;
      controls.target.set(place.x, 3, place.z);
      camera.position.set(place.x-distance*.45, distance, place.z+distance*.65);
      controls.update();
    }
  },
  travel:boardTransit,
  async guide(_from,to,goal){
    transit.plan(selfGeo,playerRegionId,to,goal);await returnToPlayer();
  },
  returnToPlayer:async()=>{transit.clear();await returnToPlayer();},
});

function openMap(initialRegionId = viewRegionId) {
  $('phone').hidden = $('menu').hidden = true;
  controls.enabled = false;
  keys.clear();
  worldMap.open(initialRegionId, initialRegionId !== viewRegionId);
  if(transit.route){
    const {to,goal}=transit.route;
    worldMap.selectStop(to.id,goal);
    transit.clear();
  }
}

// Remote browse buttons
$('btnReturnChar').onclick = () => void returnToPlayer();
$('btnTravelHere').onclick = () => {
  const [lon,lat]=earthStream.localToLonLat(controls.target.x,controls.target.z);
  openMap(viewRegionId);worldMap.selectCoordinates(lat,lon);
};

// ---------- Phase 1 Player Life UI (Customizer / Phone / Camera) ----------
function captureCameraFrame(): string | null {
  try {
    renderer.render(scene, camera);
    const src = renderer.domElement;
    const maxW = 1280;
    const scale = src.width > maxW ? maxW / src.width : 1;
    const w = Math.max(1, Math.round(src.width * scale));
    const h = Math.max(1, Math.round(src.height * scale));
    const out = document.createElement('canvas');
    out.width = w;
    out.height = h;
    const ctx = out.getContext('2d');
    if (!ctx) return null;
    ctx.drawImage(src, 0, 0, w, h);
    return out.toDataURL('image/jpeg', 0.84);
  } catch {
    return null;
  }
}

let lifeUI: LifeUIController | null = null;
lifeUI = new LifeUIController({
  activities,
  housing,openHouse:()=>togglePhone(true,'house'),
  board,
  exploration,
  lifeStore,
  chatStore,
  audioManager,
  getSelfIdentity: () => ({
    playerId: selfPlayerId || 'local',
    displayName,
    cityName: $('placeCity').textContent || '世界某处',
    online: netConnected,
  }),
  getNearbyTravelers: () => {
    const out: Array<{ playerId: string; displayName: string; distanceM: number }> = [];
    remotePlayersMgr.getVisibleEntries().forEach((p) => {
      const dist = p.group.position.distanceTo(selfPlayer.position);
      if (dist <= 80) {
        out.push({ playerId: p.playerId, displayName: p.snap.displayName || '旅人', distanceM: dist });
      }
    });
    out.sort((a, b) => a.distanceM - b.distanceM);
    return out;
  },
  onSendChat: (channel, text) => sendChannelChat(channel, text),
  onSetParty: (code) => {
    if (!code) {
      const prev = chatStore.getPartyCode();
      chatStore.setPartyCode('');
      net.setParty(null);
      if (prev) chatStore.pushSystem('party', `已退出小队 #${prev}`);
      showToast('已退出当前小队', 1600);
      return;
    }
    const clean = code.toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, 8);
    if (!clean) return;
    chatStore.setPartyCode(clean);
    net.setParty(clean);
    chatStore.pushSystem('party', `已加入小队 #${clean}`);
    showToast(`已加入小队 #${clean}`, 1800);
  },
  onApplyProfile: async (patch: UpdateLifeProfileInput, toastMsg?: string) => {
    const next = await lifeStore.updateProfile(patch);
    if (patch.displayName) {
      displayName = next.displayName;
      localStorage.setItem('ws-nick', displayName);
      net.sendRename(displayName);
      void updateProfileOnServer(apiBase, { displayName });
      updateTitleUI();
    }
    if (
      patch.avatarVariant ||
      patch.avatarTint ||
      patch.bottomTint ||
      patch.skinTone ||
      patch.hairColor ||
      patch.browStyle ||
      patch.eyeColor ||
      patch.shoesTint ||
      patch.hairStyle ||
      patch.topStyle ||
      patch.bottomStyle ||
      patch.shoeStyle ||
      patch.accessory ||
      patch.morphs
    ) {
      rebuildSelfAvatar();
    }
    if (patch.heightScale !== undefined) {
      applyCharacterScale();
    }
    if (toastMsg) showToast(toastMsg);
  },
  onCaptureFrame: captureCameraFrame,
  getLocationMeta: () => ({
    regionId: playerRegionId,
    cityName: $('placeCity').textContent || '世界某处',
    districtName: tea?.photoLabel(selfPlayer.position) || $('placeDistrict').textContent || '',
    lon: selfGeo.lon,
    lat: selfGeo.lat,
  }),
  onOverlayStateChange: () => {
    const overlayOpen = Boolean(lifeUI?.isWorkbenchOpen() || lifeUI?.isBackpackOpen());
    audioManager.setDucked(overlayOpen);
    if (inTitleScreen) {
      $('titleScreen').inert = overlayOpen;
      return;
    }
    revealHud();
  },
  onOpenMap: () => openMap(),
  playerGeo:()=>({lon:selfGeo.lon,lat:selfGeo.lat}),
  locatePlace:p=>{openMap(playerRegionId);worldMap.selectPoi(p);},
  onToast: showToast,
  onClosePhone: () => togglePhone(false),
  onCloseSystemMenu: () => closeCenter(),
});

// ---------- Virtual Phone & System Menu ----------
function togglePhone(force?: boolean, initialView: 'home' | 'album' | 'wallet' | 'chat' | 'music' | 'house' | 'quests' = 'home') {
  const phone = $('phone');
  const show = force !== undefined ? force : phone.hidden;
  if (show) {
    releasePointerLock();
    lifeUI?.closeCamera();
    lifeUI?.closeWorkbench();
    lifeUI?.closeBackpack();
    $('menu').hidden = true;
    if (!$('mapModal').hidden) worldMap.close();
    updatePhoneClock();
    phone.hidden = false;
    lifeUI?.openPhoneView(initialView);
  } else {
    phone.hidden = true;
  }
  lifeUI?.onPhoneVisibilityChange(show);
  revealHud();
}

function updatePhoneClock() {
  const d = new Date();
  const s = `${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`;
  $('hudTime').textContent = s;
  $('phoneClock').textContent = s;
  $('phoneBigTime').textContent = s;
}
setInterval(updatePhoneClock, 15000);
updatePhoneClock();

function openCenter(tab: 'place' | 'invite' = 'place') {
  releasePointerLock();
  $('phone').hidden = true;
  lifeUI?.closeWorkbench();
  lifeUI?.closeBackpack();
  if (!$('mapModal').hidden) worldMap.close();
  $('menu').hidden = false;
  controls.enabled = false;
  updateInviteUI();
  selectCenterTab(tab);
}
function closeCenter() {
  $('menu').hidden = true;
  controls.enabled = true;
  revealHud();
}
function selectCenterTab(tab: 'place' | 'invite') {
  document.querySelectorAll('.center-nav button[data-tab]').forEach((b) => {
    b.classList.toggle('active', (b as HTMLElement).dataset.tab === tab);
  });
  if ($('tabPlace')) $('tabPlace').hidden = tab !== 'place';
  if ($('tabInvite')) $('tabInvite').hidden = tab !== 'invite';
}

document.querySelectorAll('.center-nav button[data-tab]').forEach((b) => {
  b.addEventListener('click', () => selectCenterTab((b as HTMLElement).dataset.tab as any));
});

$('btnMap').onclick = () => openMap();
$('btnChat').onclick = openChat;
$('btnCard').onclick = () => {
  if (!nearestRemoteName) return;
  keys.clear();
  $('cardName').textContent = nearestRemoteName;
  $('cardLocation').textContent = [$('placeCity').textContent, $('placeDistrict').textContent].join(' · ');
  $<HTMLDialogElement>('playerCard').showModal();
};
$('btnPhone').onclick = () => togglePhone();
$('btnClosePhone').onclick = () => togglePhone(false);
$('btnView').onclick = () => cycleViewMode();
$('btnCenter').onclick = () => openCenter('place');
$('btnAttrib').onclick = (e) => {
  e.stopPropagation();
  const open = $('attrib').classList.toggle('open');
  $('btnAttrib').setAttribute('aria-expanded', String(open));
};
$('btnExitMode').onclick = () => setMode('play');
$('menuResume').onclick = closeCenter;
$('menuWorkbench').onclick = () => {
  closeCenter();
  lifeUI?.openWorkbench('outfit');
};
$('menuBackpack').onclick = () => {
  closeCenter();
  lifeUI?.openBackpack('all');
};
$('menuSettings').onclick = () => {
  closeCenter();
  openTitleModal('settings');
};
$('menuEdit').onclick = () => setMode('edit');
$('menuDebug').onclick = () => setMode('debug');
$('menuHide').onclick = () => {
  closeCenter();
  document.body.classList.toggle('clean');
};
$('centerOpenMap').onclick = () => openMap();
$('centerToggleView').onclick = () => {
  closeCenter();
  cycleViewMode();
};

$('appMap').onclick = () => openMap();
const appViewBtn = document.getElementById('appView');
if (appViewBtn) {
  appViewBtn.onclick = () => {
    togglePhone(false);
    cycleViewMode();
  };
}
const appShareBtn = document.getElementById('appShare');
if (appShareBtn) {
  appShareBtn.onclick = async () => {
    togglePhone(false);
    await copyInviteLink();
  };
}

async function copyInviteLink() {
  if (!netConnected || !guestToken) {
    showToast('当前未连接联机服务器，无法生成邀请链接', 3000);
    openCenter('invite');
    return;
  }
  if (!isRemoteBrowsing()) syncSelfGeoFromLocal();
  const invite = await createInviteOnServer(apiBase, {
    shardId: netRoomId,
    regionId: playerRegionId,
    lon: selfGeo.lon,
    lat: selfGeo.lat,
    alt: selfGeo.alt,
  });
  if (!invite) {
    showToast('生成邀请链接失败，请稍后重试', 3000);
    openCenter('invite');
    return;
  }
  const u = new URL(location.origin + location.pathname);
  u.searchParams.set('invite', invite.inviteCode);
  lastShareInviteUrl = u.toString();
  updateInviteUI();
  try {
    await navigator.clipboard.writeText(lastShareInviteUrl);
    showToast('已复制同分线邀请链接');
  } catch {
    openCenter('invite');
    showToast('已生成邀请链接，请手动复制');
  }
}
$('btnCopyInvite').onclick = copyInviteLink;

// Debug controls
$('btnVariantOrig').onclick = () => {
  amsRegion.variant = 'orig';
  resetPerf();
  amsRegion.rebuild();
  updateDebugButtons();
};
$('btnVariantBlender').onclick = () => {
  amsRegion.variant = 'blender';
  resetPerf();
  amsRegion.rebuild();
  updateDebugButtons();
};
$('btnLod').onclick = () => {
  amsRegion.lodMode = ((amsRegion.lodMode + 1) % 3) as 0 | 1 | 2;
  amsRegion.update(0, controls.getDistance());
  updateDebugButtons();
};
$<HTMLInputElement>('btnFacade').onchange = () => {
  amsRegion.facade = $<HTMLInputElement>('btnFacade').checked;
  amsRegion.rebuild();
  updateDebugButtons();
};

// Chat & Greet
function openChat() {
  keys.clear();
  closeChat();
  togglePhone(true, 'chat');
}
function closeChat() {
  $('chatOverlay').hidden = true;
  $<HTMLInputElement>('chatInput').blur();
}
function sendChannelChat(channel: ChatChannel, text: string) {
  const trimmed = text.trim().slice(0, 120);
  if (!trimmed) return;
  const now = Date.now();
  const cityName = $('placeCity').textContent || '世界某处';
  if (channel === 'nearby') {
    selfChatText = trimmed.slice(0, 80);
    selfChatAt = now;
  }
  chatStore.pushMessage({
    id: `local-${now}-${Math.random().toString(36).slice(2, 6)}`,
    channel,
    senderId: selfPlayerId || 'local',
    senderName: displayName,
    text: trimmed,
    cityName,
    sentAt: now,
    isSelf: true,
  });
  net.sendChat(trimmed, channel, cityName);
}
function sendBubble(text: string) {
  sendChannelChat('nearby', text);
}
$('chatOverlay').addEventListener('submit', (e) => {
  e.preventDefault();
  const inp = $<HTMLInputElement>('chatInput');
  sendBubble(inp.value);
  inp.value = '';
  closeChat();
});
$('btnGreet').onclick = () => {
  if (nearestRemoteName) {
    sendBubble(`你好，${nearestRemoteName}！`);
    selfGreetUntil = performance.now() + 1800;
  }
};

// ---------- Keyboard Controls ----------
const keys = new Set<string>();
window.addEventListener('pointermove', (e) => {
  if (mode === 'play' && $('menu').hidden && $('mapModal').hidden && (document.body.classList.contains('quiet') || e.clientY > innerHeight - 100)) {
    revealHud();
  }
});

window.addEventListener('keydown', (e) => {
  const activeTag = document.activeElement?.tagName;
  const typing = activeTag === 'INPUT' || activeTag === 'SELECT' || activeTag === 'TEXTAREA';

  if (document.querySelector('dialog[open]')) return;
  if ((e.code === 'AltLeft' || e.code === 'AltRight') && document.pointerLockElement === renderer.domElement) {
    e.preventDefault();
    releasePointerLock();
    return;
  }
  if (e.code === 'Escape') {
    if (npcUI?.isOpen()) {
      npcUI.close();
      return;
    }
    if (document.pointerLockElement === renderer.domElement || performance.now() - lastPointerLockExitAt < 180) {
      releasePointerLock();
      return;
    }
    if (lifeUI?.isWorkbenchOpen()) {
      lifeUI.closeWorkbench();
      return;
    }
    if (lifeUI?.isBackpackOpen()) {
      lifeUI.closeBackpack();
      return;
    }
    if (lifeUI?.isCameraOpen()) {
      lifeUI.closeCamera();
      return;
    }
    if (!$('titleModalBackdrop').hidden) {
      closeTitleModal();
      return;
    }
    if (inTitleScreen) return;
    if (!$('chatOverlay').hidden) {
      closeChat();
      return;
    }
    if (document.body.classList.contains('clean')) {
      document.body.classList.remove('clean');
      return;
    }
    if (!$('mapModal').hidden) {
      worldMap.escape();
      return;
    }
    if (!$('phone').hidden) {
      togglePhone(false);
      return;
    }
    if (!$('menu').hidden) {
      closeCenter();
      return;
    }
    if (mode !== 'play') {
      setMode('play');
      return;
    }
    openCenter('place');
    return;
  }

  if (typing && !(e.code === 'KeyM' && document.activeElement?.classList.contains('ui-switch'))) return;
  if (inTitleScreen) {
    if (!$('titleModalBackdrop').hidden || lifeUI?.isWorkbenchOpen() || lifeUI?.isBackpackOpen()) return;
    if (e.code === 'ArrowDown' || e.code === 'ArrowUp') {
      e.preventDefault();
      const i = Math.max(0, titleButtons.indexOf(document.activeElement as HTMLButtonElement));
      titleButtons[(i + (e.code === 'ArrowDown' ? 1 : -1) + titleButtons.length) % titleButtons.length].focus();
    } else if (activeTag !== 'BUTTON' && (e.code === 'Enter' || e.code === 'Space')) {
      e.preventDefault();
      enterWorldFromTitle();
    }
    return;
  }
  if ((e.code === 'ControlLeft' || e.code === 'ControlRight') && !e.altKey && !e.metaKey) {
    if ($('menu').hidden && $('mapModal').hidden && $('phone').hidden &&
        !lifeUI?.isWorkbenchOpen() && !lifeUI?.isBackpackOpen() && !isRemoteBrowsing()) {
      keys.add(e.code);
    }
    return;
  }
  if (e.altKey || e.ctrlKey || e.metaKey) return;
  if (e.code === 'F2' || e.code === 'F3') {
    e.preventDefault();
    if (!e.repeat) {
      const target = e.code === 'F2' ? 'edit' : 'debug';
      setMode(mode === target ? 'play' : target);
    }
    return;
  }
  if (e.repeat) return;
  if(e.code==='KeyQ'&&mode==='play'&&!inTitleScreen&&$('menu').hidden&&$('phone').hidden&&$('mapModal').hidden&&!lifeUI?.isCameraOpen()&&!lifeUI?.isBackpackOpen()&&!lifeUI?.isWorkbenchOpen()){
    e.preventDefault();openGestures();return;
  }
  if(e.code==='KeyR'&&interactionContext()&&playerRegionId==='cn-hk-mongkok'&&inMart(selfPlayer.position.x,selfPlayer.position.z)){
    shopping.key(e.code,selfPlayer.position,netConnected);return;
  }
  if(interactionContext()&&!bikes.riding&&(['KeyR','KeyL','KeyI'].includes(e.code)||e.code==='KeyX'&&hands.practice)){
    e.preventDefault();
    if(social.current)social.stop();
    if(e.code==='KeyI'){if(!localPhysics.held)keys.add(e.code);return;}
    const reg=regions[playerRegionId],p=selfPlayer.position;
    hands.act(e.code,reg.getDynamicColliders?.()??[],(x,z)=>{
      const test=reg.resolveMove?.(p.x,p.z,x,z,.36);
      return (!test||test.x===x&&test.z===z)&&(!earthStream.group.visible||!earthStream.isBlocked(x,z,.36))&&Math.abs(playerHeight(x,z)-p.y)<.35;
    });
    reactionRegion=playerRegionId;return;
  }
  if((e.code==='KeyY'||e.code==='KeyX')&&interactionContext()){
    if(social.reply(e.code==='KeyY'))return;
    if(e.code==='KeyX'&&social.current){social.stop();return;}
  }

  if (e.code === 'Space' && lifeUI?.isCameraOpen()) {
    e.preventDefault();
    void lifeUI.takePhoto();
    return;
  }
  if (e.code === 'KeyC' && mode === 'play' && $('mapModal').hidden && $('menu').hidden && !lifeUI?.isCameraOpen()) {
    releasePointerLock();
    if (lifeUI?.isWorkbenchOpen()) lifeUI.closeWorkbench();
    else lifeUI?.openWorkbench('outfit');
    return;
  }
  if (e.code === 'KeyB' && mode === 'play' && $('mapModal').hidden && $('menu').hidden && !lifeUI?.isCameraOpen()) {
    releasePointerLock();
    if (lifeUI?.isBackpackOpen()) lifeUI.closeBackpack();
    else lifeUI?.openBackpack('all');
    return;
  }
  if (lifeUI?.isWorkbenchOpen() || lifeUI?.isBackpackOpen()) return;
  if (e.code === 'KeyH') {
    document.body.classList.toggle('clean');
    return;
  }
  if (e.code === 'KeyN') {
    const on = audioManager.toggleEnabled();
    syncSegControl('segBgmEnabled', on ? 'on' : 'off');
    showToast(on ? '背景音乐已开启' : '背景音乐已静音', 1600);
    return;
  }
  if (e.code === 'KeyM') {
    releasePointerLock();
    if ($('mapModal').hidden) openMap();
    else worldMap.close();
    return;
  }
  if (e.code === 'KeyP' || (e.code === 'Tab' && !e.shiftKey && mode === 'play' &&
      $('mapModal').hidden && $('menu').hidden && !isRemoteBrowsing() && !document.activeElement?.matches('button:focus-visible'))) {
    e.preventDefault();
    togglePhone();
    return;
  }
  if (e.code === 'Enter' && $('menu').hidden && $('mapModal').hidden && $('phone').hidden) {
    e.preventDefault();
    releasePointerLock();
    openChat();
    return;
  }
  if (!$('menu').hidden || !$('mapModal').hidden) return;
  if (mode==='play' && walkMode && !isRemoteBrowsing() && playerRegionId==='cn-hk-mongkok' && $('phone').hidden && $('chatOverlay').hidden && !lifeUI?.isCameraOpen() && !inTitleScreen) {
    if(shopping.key(e.code,selfPlayer.position,netConnected))return;
    if(e.code==='KeyU')tea?.key('KeyU',selfPlayer.position,net.worldNow(),()=>{});
  }
  if(e.code==='KeyK'&&interactionContext()){e.preventDefault();activities.collect();return;}
  if(e.code==='KeyT'&&interactionContext()){
    e.preventDefault();if(board.advance())togglePhone(true,'quests');return;
  }
  if(e.code==='KeyJ'&&interactionContext()){
    e.preventDefault();exploration.stamp(netConnected);return;
  }
  if(e.code==='KeyG'&&(hands.guard||localPhysics.held)){showToast('请先腾出双手');return;}
  if(e.code==='KeyG'&&interactions.use()){e.preventDefault();return;}
  if (e.code === 'KeyV') {
    cycleViewMode();
    return;
  }
  if ((e.code === 'KeyE' || e.code === 'KeyF') && !$('nearby').hidden) {
    $(e.code === 'KeyE' ? 'btnGreet' : 'btnCard').click();
    return;
  }
  if (e.code === 'Space' && !isRemoteBrowsing() && $('phone').hidden) {
    e.preventDefault();
    if(bikes.riding){keys.add('Space');return;}
    if (selfGrounded) {
      selfVelY = 5.4 * getCharacterScale(playerRegionId);
      selfGrounded = false;
      selfCrouchToggle = false;
    }
    return;
  }
  keys.add(e.code);
});
window.addEventListener('keyup', (e) => keys.delete(e.code));
window.addEventListener('blur', () => keys.clear());

// ---------- Name Tags & Proximity Greet ----------
const proj = new THREE.Vector3();
let lastLabelsHtml = '';

function updateLabels() {
  if (isRemoteBrowsing() || inTitleScreen || mode !== 'play' || !$('phone').hidden ||
      !$('mapModal').hidden || !$('menu').hidden || lifeUI?.isWorkbenchOpen() ||
      lifeUI?.isBackpackOpen() || lifeUI?.isCameraOpen() || document.body.classList.contains('clean')) {
    if (lastLabelsHtml !== '') {
      $('labels').innerHTML = '';
      lastLabelsHtml = '';
    }
    if (!$('nearby').hidden) $('nearby').hidden = true;
    nearestRemoteName = '';
    return;
  }
  const now = Date.now();
  const items: { x: number; y: number; name: string; chat?: string; opacity: number }[] = [];
  const headOffset = (2.06 - 0.36 * selfCrouchBlend) * getCharacterScale();

  const project = (pos: THREE.Vector3, name: string, chat?: string, chatAt = 0, opacity = 1) => {
    proj.copy(pos);
    proj.y += headOffset;
    proj.project(camera);
    if (proj.z > 1 || proj.z < -1) return;
    const sx = (proj.x * 0.5 + 0.5) * innerWidth;
    const sy = (-proj.y * 0.5 + 0.5) * innerHeight;
    if (sx < 0 || sx > innerWidth || sy < 0 || sy > innerHeight) return;
    items.push({ x: sx, y: sy, name, chat: chat && now - chatAt < 8000 ? chat : undefined, opacity });
    return { sx, sy };
  };

  const speech=pedestrianSpeech();
  if(speech&&reactionRegion===playerRegionId&&speech.position.distanceTo(selfPlayer.position)<14){
    const visible=project(speech.position,'路人',speech.line,now,speech.opacity);
    if(!visible&&viewMode==='first'&&speech.position.distanceTo(selfPlayer.position)<4){
      items.push({x:innerWidth*.5,y:innerHeight*.74,name:'路人',chat:speech.line,opacity:speech.opacity});
    }
  }
  if (selfChatText && now - selfChatAt < 8000) {
    project(selfPlayer.position, displayName, selfChatText, selfChatAt);
  }

  let bestDist = Infinity;
  let bestName = '';
  let anchor: { sx: number; sy: number } | undefined;
  const greetRange = 14 * getCharacterScale();
  remotePlayersMgr.getVisibleEntries().forEach((p) => {
    const d = p.group.position.distanceTo(selfPlayer.position);
    const snap = p.snap;
    const speaking = snap.chatText && now - (snap.chatUpdatedAt ?? 0) < 8000;
    const opacity = speaking ? 1 : Math.min(1, 3 - d / greetRange);
    if (opacity <= 0) return;
    const point = project(p.group.position, snap.displayName, snap.chatText, snap.chatUpdatedAt ?? 0, opacity);
    if (point && d < greetRange && d < bestDist) {
      bestDist = d;
      bestName = snap.displayName;
      anchor = point;
    }
  });

  nearestRemoteName = bestName;
  const prompt = $('nearby');
  const hide = !anchor || !$('chatOverlay').hidden;
  if (prompt.hidden !== hide) prompt.hidden = hide;
  if (anchor && !hide) {
    prompt.style.left = Math.round(anchor.sx) + 'px';
    prompt.style.top = Math.min(innerHeight - 148, Math.round(anchor.sy)) + 'px';
    prompt.classList.toggle('flip', anchor.sx > innerWidth - 320);
  }

  const nextHtml = items
    .map(
      (it) =>
        `<div class="name-tag" style="opacity:${it.opacity.toFixed(2)};left:${it.x.toFixed(0)}px;top:${it.y.toFixed(0)}px">${
          it.chat ? `<div class="bubble">${it.chat.replace(/</g, '&lt;')}</div>` : ''
        }<div class="nick">${it.name.replace(/</g, '&lt;')}</div></div>`
    )
    .join('');
  if (nextHtml !== lastLabelsHtml) {
    $('labels').innerHTML = nextHtml;
    lastLabelsHtml = nextHtml;
  }
}

// ---------- Animation Loop ----------
const fwd = new THREE.Vector3();
const right = new THREE.Vector3();
const moveVec = new THREE.Vector3();
const camRay = new THREE.Raycaster();
const camAnchor = new THREE.Vector3();
const camDir = new THREE.Vector3();
let last = performance.now();
let perfStart = last;
let perfFrames = 0;

let thirdPersonPreferredDist = 5.4;
renderer.domElement.addEventListener(
  'wheel',
  (e) => {
    if (viewMode === 'third' && !inTitleScreen && !isRemoteBrowsing() && controls.enabled) {
      thirdPersonPreferredDist = THREE.MathUtils.clamp(
        thirdPersonPreferredDist * (e.deltaY > 0 ? 1.09 : 0.92),
        1.4,
        14
      );
    }
  },
  { passive: true }
);

function clampThirdPersonCamera() {
  const s = getCharacterScale(playerRegionId);
  const p = selfPlayer.position;
  const shoulderY = p.y + (1.68 - 0.46 * selfCrouchBlend) * s;
  camAnchor.set(p.x, shoulderY, p.z);
  camDir.subVectors(camera.position, camAnchor);
  const currentDist = camDir.length();
  if (currentDist < 0.05) return;
  camDir.divideScalar(currentDist);

  const desiredDist = Math.max(currentDist, thirdPersonPreferredDist * s);

  // Prevent camera from clipping through nearby building walls
  camRay.set(camAnchor, camDir);
  camRay.near = 0.15;
  camRay.far = desiredDist + 0.35 * s;
  const targets: THREE.Object3D[] = [getViewRegion().group];
  if (earthStream.group.visible) targets.push(earthStream.group);
  const hits = camRay.intersectObjects(targets, true);
  let safeDist = desiredDist;
  for (const h of hits) {
    // Ignore flat horizontal ground faces so low camera angles don't false-trigger on the floor
    if (h.face && Math.abs(h.face.normal.y) > 0.85 && h.point.y < p.y + 0.35 * s) continue;
    safeDist = Math.max(0.65 * s, h.distance - 0.42 * s);
    break;
  }

  // When looking up toward the sky (camDir.y < 0), slide camera smoothly closer along the look ray
  // so it stays above ground while preserving the full upward look angle.
  const minCamY = p.y + 0.26 * s;
  if (camDir.y < -0.02 && shoulderY + camDir.y * safeDist < minCamY) {
    const groundDist = Math.max(0.75 * s, (minCamY - shoulderY) / camDir.y);
    safeDist = Math.min(safeDist, groundDist);
  }

  const nextDist = safeDist < currentDist ? safeDist : currentDist + (safeDist - currentDist) * 0.18;
  camera.position.copy(camAnchor).addScaledVector(camDir, nextDist);
  if (camera.position.y < minCamY) camera.position.y = minCamY;
}

renderer.setAnimationLoop((now) => {
  const dt = Math.min(0.05, (now - last) / 1000);
  last = now;

  const physicsActive=!housing.active&&!inTitleScreen&&!isRemoteBrowsing()&&mode==='play'&&walkMode;
  localPhysics.select(playerRegionId,physicsActive);
  hands.setGuard(physicsActive&&!!interactionContext()&&!bikes.riding&&!localPhysics.held&&keys.has('KeyI'));
  if(housing.active){housing.frame(renderer,dt,now);return;}
  // Pause 3D WebGL rendering while the full-screen 2D MapLibre modal is open
  // so Three.js and MapLibre never compete for GPU/main-thread resources.
  if(loadingTrip||pendingTrip)return;
  if (!$('mapModal').hidden) {
    syncPose('idle');
    return;
  }

  let selfMoving = false;
  let selfRunning = false;
  let selfCrouching = false;
  let selfMoveSpeed = 0;
  const sScale = getCharacterScale(playerRegionId);
  const activeReg = regions[playerRegionId];
  if(playerRegionId!=='cn-bj-tsinghua')bikes.leaveCampus();
  const riding=bikes.riding;
  if(riding&&!interactionContext())bikes.speed=0;

  // Vertical jump physics (gravity + landing)
  if (!inTitleScreen && !isRemoteBrowsing()) {
    if (!selfGrounded || selfVelY > 0 || selfJumpY > 0) {
      const gravity = 14.5 * sScale;
      selfJumpY += selfVelY * dt;
      selfVelY -= gravity * dt;
      if (selfJumpY <= 0) {
        selfJumpY = 0;
        selfVelY = 0;
        selfGrounded = true;
      }
    }
  }

  if (inTitleScreen) {
    // Gentle cinematic canal promenade breathing camera behind Title Screen
    const t = now * 0.00022;
    if (viewRegionId === 'nl-amsterdam') {
      camera.fov = 48;
      camera.updateProjectionMatrix();
      camera.position.set(-102 + Math.sin(t) * 1.4, 5.5 + Math.cos(t * .8) * .25, 85 + Math.cos(t) * 1.7);
      camera.lookAt(-78, 5.6, 48);
    } else {
      camera.position.set(320 + Math.sin(t) * 28, 220, 400 + Math.cos(t) * 24);
      camera.lookAt(0, 32, 0);
    }
  } else if (mode === 'edit' && $('menu').hidden && $('mapModal').hidden) {
    const iz = (keys.has('KeyW') || keys.has('ArrowUp') ? 1 : 0) - (keys.has('KeyS') || keys.has('ArrowDown') ? 1 : 0);
    const ix = (keys.has('KeyD') || keys.has('ArrowRight') ? 1 : 0) - (keys.has('KeyA') || keys.has('ArrowLeft') ? 1 : 0);
    if (iz !== 0 || ix !== 0) {
      camera.getWorldDirection(fwd);
      fwd.y = 0;
      if (fwd.lengthSq() < 1e-6) fwd.set(0, 0, -1);
      fwd.normalize();
      right.crossVectors(fwd, camera.up).normalize();
      moveVec.set(0, 0, 0).addScaledVector(fwd, iz).addScaledVector(right, ix).normalize();
      const shiftBoost = keys.has('ShiftLeft') || keys.has('ShiftRight') ? 2.2 : 1;
      const panSpeed = Math.max(18, camera.position.y * 0.85) * shiftBoost;
      const dx = moveVec.x * panSpeed * dt;
      const dz = moveVec.z * panSpeed * dt;
      camera.position.x += dx;
      camera.position.z += dz;
      controls.target.x += dx;
      controls.target.z += dz;
    }
  } else if (!isRemoteBrowsing() && $('menu').hidden && $('mapModal').hidden) {
    const iz = (keys.has('KeyW') || keys.has('ArrowUp') ? 1 : 0) - (keys.has('KeyS') || keys.has('ArrowDown') ? 1 : 0);
    const ix = (keys.has('KeyD') || keys.has('ArrowRight') ? 1 : 0) - (keys.has('KeyA') || keys.has('ArrowLeft') ? 1 : 0);
    const shiftHeld = keys.has('ShiftLeft') || keys.has('ShiftRight');
    const ctrlHeld = keys.has('ControlLeft') || keys.has('ControlRight');
    if (shiftHeld && (iz !== 0 || ix !== 0)) {
      selfCrouchToggle = false;
    }
    selfCrouching = !riding && (selfCrouchToggle || ctrlHeld) && selfGrounded && !shiftHeld;
    selfRunning = !riding && !hands.guard && localPhysics.held!=='box' && shiftHeld && !selfCrouching;
    if(riding&&interactionContext()){
      const turn=bikes.advance(dt,iz,ix,keys.has('Space'),shiftHeld);
      if(turn){
        if(viewMode==='third')camera.position.sub(controls.target).applyAxisAngle(camera.up,turn).add(controls.target);
        else controls.target.sub(camera.position).applyAxisAngle(camera.up,turn).add(camera.position);
      }
    }

    // Collect dynamic colliders (NPC pedestrians, vehicles, remote players)
    const dynColliders: DynamicCollider[] = [
      ...(activeReg.getDynamicColliders?.() ?? []),
      ...remotePlayersMgr.getColliders(sScale),
    ];
    const staticColR = (riding ? .85 : .56) * sScale;
    const dynColR = (riding ? .67 : .42) * sScale;
    const prevX = selfPlayer.position.x;
    const prevZ = selfPlayer.position.z;

    if (riding ? bikes.speed>0 : iz !== 0 || ix !== 0) {
      camera.getWorldDirection(fwd);
      fwd.y = 0;
      fwd.normalize();
      right.crossVectors(fwd, camera.up).normalize();
      moveVec.set(0, 0, 0).addScaledVector(fwd, iz).addScaledVector(right, ix).normalize();
      const baseSpeed = earthStream.plateau ? 5 : activeReg.moveSpeed;
      const speedMul = hands.guard ? .44 : localPhysics.held==='box' ? .58 : selfCrouching ? .52 : selfRunning ? 1.8 : 1;
      if(riding)moveVec.set(Math.sin(selfPlayer.rotation.y),0,Math.cos(selfPlayer.rotation.y));
      const boost=!selfCrouching&&activeBuff(lifeStore.getState().buffs,selfRunning?'energy':'full',net.worldNow());
      const drag=selfGrounded?localPhysics.resistance(prevX,prevZ,moveVec.x,moveVec.z):1;
      if(riding&&drag<1)bikes.speed=Math.min(bikes.speed,3);
      const speed = riding?bikes.speed:baseSpeed * speedMul * (boost?1.1:1)*(now < collisionSlowUntil ? .48 : 1)*drag;
      const candX = prevX + moveVec.x * speed * dt;
      const candZ = prevZ + moveVec.z * speed * dt;
      let next = earthStream.plateau?.covers(candX, candZ)
        ? { x: prevX, z: prevZ }
        : activeReg.resolveMove
          ? activeReg.resolveMove(prevX, prevZ, candX, candZ, staticColR)
          : { x: candX, z: candZ };
      if (earthStream.group.visible) {
        next = earthStream.resolveMove(prevX, prevZ, next.x, next.z, staticColR);
      }
      if (dynColliders.length > 0) {
        if(mode==='play'&&selfJumpY<1.55){
          const impact=contactPedestrian({x:prevX,z:prevZ},next,dt,dynColR,dynColliders,riding,(x,z)=>{
            const test=activeReg.resolveMove?.(prevX,prevZ,x,z,.36);
            return (!test||test.x===x&&test.z===z)&&(!earthStream.group.visible||!earthStream.isBlocked(x,z,.36))&&Math.abs(playerHeight(x,z)-playerHeight(prevX,prevZ))<.35;
          });
          if(impact>0){
            reactionRegion=playerRegionId;
            if(riding)bikes.speed*=impact >= 6 ? .08 : .52;
            else if(impact>=2)collisionSlowUntil=now+(impact>=6?420:225);
          }
        }
        const dynRes = resolveDynamicCollisions(next.x, next.z, dynColR, dynColliders, selfJumpY);
        if (dynRes.collided) {
          next = activeReg.resolveMove
            ? activeReg.resolveMove(prevX, prevZ, dynRes.x, dynRes.z, staticColR)
            : { x: dynRes.x, z: dynRes.z };
          if (earthStream.group.visible) {
            next = earthStream.resolveMove(prevX, prevZ, next.x, next.z, staticColR);
          }
        }
      }
      const dx = next.x - prevX;
      const dz = next.z - prevZ;
      selfPlayer.position.x = next.x;
      selfPlayer.position.z = next.z;
      const turn = Math.atan2(moveVec.x, moveVec.z) - selfPlayer.rotation.y;
      selfPlayer.rotation.y += Math.atan2(Math.sin(turn), Math.cos(turn)) * (1 - Math.exp(-18 * dt));
      if(riding && Math.hypot(dx,dz)<speed*dt*.55)bikes.speed=0;
      selfMoving = Math.abs(dx) > 1e-5 || Math.abs(dz) > 1e-5;
      if (selfMoving) {
        selfMoveSpeed = Math.hypot(dx, dz) / (Math.max(dt, 1e-4) * sScale);
      }
      if (walkMode && selfMoving) {
        camera.position.x += dx;
        camera.position.z += dz;
        controls.target.x += dx;
        controls.target.z += dz;
      }
      if (selfMoving) syncSelfGeoFromLocal();
    } else if (dynColliders.length > 0) {
      // Also resolve dynamic collisions when standing still so moving vehicles/NPCs never clip through the player
      const dynRes = resolveDynamicCollisions(prevX, prevZ, dynColR, dynColliders, selfJumpY);
      if (dynRes.collided) {
        let next = activeReg.resolveMove
          ? activeReg.resolveMove(prevX, prevZ, dynRes.x, dynRes.z, staticColR)
          : { x: dynRes.x, z: dynRes.z };
        if (earthStream.group.visible) {
          next = earthStream.resolveMove(prevX, prevZ, next.x, next.z, staticColR);
        }
        const dx = next.x - prevX;
        const dz = next.z - prevZ;
        if (Math.abs(dx) > 1e-5 || Math.abs(dz) > 1e-5) {
          selfPlayer.position.x = next.x;
          selfPlayer.position.z = next.z;
          if (walkMode) {
            camera.position.x += dx;
            camera.position.z += dz;
            controls.target.x += dx;
            controls.target.z += dz;
          }
          syncSelfGeoFromLocal();
        }
      }
    }
    activeReg.setPlayerPosition?.(selfPlayer.position.x, selfPlayer.position.z);
  }

  selfCrouchBlend += ((selfCrouching ? 1 : 0) - selfCrouchBlend) * (1 - Math.exp(-12 * dt));
  if (!isRemoteBrowsing()) alignPlayer();
  if(physicsActive&&$('menu').hidden)localPhysics.step(dt,riding,hands.guard);
  // Drive local realistic-proportion character skeletal animation matched to actual ground speed
  const pose: AvatarPose = !selfGrounded
    ? 'jump'
    : selfCrouching
      ? selfMoving
        ? 'crouch_walk'
        : 'crouch'
      : selfMoving
        ? selfRunning
          ? 'run'
          : 'walk'
        : now < selfGreetUntil
          ? 'wave'
          : 'idle';
  selfCurrentPose = pose;
  if(bikes.justParked&&playerRegionId==='cn-bj-tsinghua'&&!isRemoteBrowsing()){
    const p=selfPlayer.position;
    for(const side of [1,-1]){
      const dx=side*.92*Math.cos(selfPlayer.rotation.y),dz=-side*.92*Math.sin(selfPlayer.rotation.y);
      const dest=thuRegion.resolveMove(p.x,p.z,p.x+dx,p.z+dz,.55);
      if(dest.x!==p.x+dx||dest.z!==p.z+dz)continue;
      p.x+=dx;p.z+=dz;
      if(walkMode){camera.position.x+=dx;camera.position.z+=dz;controls.target.x+=dx;controls.target.z+=dz;}
      syncSelfGeoFromLocal();
      net.sendMoveGeo(selfGeo.lon,selfGeo.lat,selfGeo.alt,selfPlayer.rotation.y,'idle',playerRegionId);
      break;
    }
  }
  bikes.justParked=false;
  bikes.draw(selfHuman?.group);
  const gesture=social.update(!!interactionContext()&&!riding,riding||selfMoving||!selfGrounded||selfCrouching||mode!=='play');
  selfHuman?.update(dt,riding?'seated':gesture??pose,selfMoving?selfMoveSpeed:0,gesture?social.elapsed:undefined);
  const arms=hands.pose;
  const busy=!!arms.hold||arms.guard||arms.push>0||arms.recoil>0;
  if(busy){
    camera.getWorldDirection(travelForward);
    selfPlayer.rotation.y=Math.atan2(travelForward.x,travelForward.z);
  }
  poseHands(selfHuman,arms);
  hands.update(!!interactionContext()&&!riding);
  const teaSound=playerRegionId==='cn-hk-mongkok'&&Math.hypot(selfPlayer.position.x-TEA.x,selfPlayer.position.z-TEA.z)<5?tea?.soundHint??'':'';
  if (!inTitleScreen && !isRemoteBrowsing()) {
    npcManager.setRegion(playerRegionId, getCharacterScale(playerRegionId), net.worldNow());
    npcManager.update(dt, selfPlayer.position.x, selfPlayer.position.z, camera, innerWidth, innerHeight, net.worldNow());
  }
  interactions.update(riding?'W 加速 · A/D 转向 · S / 空格刹车':teaSound,riding?Math.round(bikes.speed*3.6)+' km/h':'');
  if(hands.guard||localPhysics.held)$('interactionHint').hidden=true;
  syncPose(pose);

  if (!inTitleScreen) controls.update();
  if (walkMode && !isRemoteBrowsing()) {
    const s = getCharacterScale(playerRegionId);
    const p = selfPlayer.position;
    if (viewMode === 'first') {
      // Lock camera to player eye position (slightly forward of neck) while preserving look direction
      const baseEye = playerEyeOffset(playerRegionId);
      const eyeH = p.y + baseEye - 0.52 * s * selfCrouchBlend;
      camDir.subVectors(controls.target, camera.position);
      if (camDir.lengthSq() < 1e-5) camDir.set(Math.sin(selfPlayer.rotation.y), 0, Math.cos(selfPlayer.rotation.y));
      else camDir.normalize();

      const lookYaw = Math.atan2(camDir.x, camDir.z);
      const lookPitch = Math.asin(THREE.MathUtils.clamp(camDir.y, -0.99, 0.99));
      // Keep first-person body aligned with horizontal look yaw so torso/legs face forward naturally
      let yawErr = lookYaw - selfPlayer.rotation.y;
      while (yawErr > Math.PI) yawErr -= Math.PI * 2;
      while (yawErr < -Math.PI) yawErr += Math.PI * 2;
      if(!riding)selfPlayer.rotation.y += yawErr * (1 - Math.exp(-18 * dt));

      const eyeFwd = 0.13 * s;
      camera.position.set(
        p.x + Math.sin(selfPlayer.rotation.y) * eyeFwd,
        eyeH,
        p.z + Math.cos(selfPlayer.rotation.y) * eyeFwd
      );
      controls.target.copy(camera.position).add(camDir);
      camera.lookAt(controls.target);

      let dYaw = 0;
      let dPitch = 0;
      if (hasFpLookPrev) {
        dYaw = lookYaw - lastFpLookYaw;
        while (dYaw > Math.PI) dYaw -= Math.PI * 2;
        while (dYaw < -Math.PI) dYaw += Math.PI * 2;
        dPitch = lookPitch - lastFpLookPitch;
      }
      lastFpLookYaw = lookYaw;
      lastFpLookPitch = lookPitch;
      hasFpLookPrev = true;

      const showHands = !riding && !inTitleScreen && !isRemoteBrowsing();
      fpHands.setVisible(showHands);
      if (showHands) {
        fpHands.handPose=arms;
        fpHands.update(
          dt,
          camera,
          pose,
          selfMoving ? selfMoveSpeed : 0,
          selfCrouchBlend,
          selfJumpY,
          dYaw,
          dPitch
        );
      }
    } else if (viewMode === 'third') {
      const shoulderY = p.y + (1.68 - 0.46 * selfCrouchBlend) * s;
      const dy = shoulderY - controls.target.y;
      controls.target.set(p.x, shoulderY, p.z);
      camera.position.y += dy;
      clampThirdPersonCamera();
    }
  } else if (!inTitleScreen && viewMode === 'overview') {
    const dist = controls.getDistance();
    const nextNear = Math.min(5.0, Math.max(baseOverviewNear, dist * 0.012));
    if (Math.abs(camera.near - nextNear) > 0.06) {
      camera.near = nextNear;
      camera.updateProjectionMatrix();
    }
  }

  const underRoof=playerRegionId==='cn-hk-mongkok'&&(inMart(selfPlayer.position.x,selfPlayer.position.z)||!!tea?.hasCup);
  const umbrellaOpen=!busy&&!gesture&&!riding&&!underRoof&&lifeStore.getState().inventory.some(item=>item.id==='starter_umbrella'&&item.equipped);
  if(netConnected&&sentUmbrella!==umbrellaOpen){net.setUmbrella(umbrellaOpen);sentUmbrella=umbrellaOpen;}
  showUmbrella(selfHuman,umbrellaOpen,viewMode==='first');
  if (viewRegionId==='cn-hk-mongkok' && mkRegion.street) {
    tea ??= new TeaCorner(mkRegion.group);
    const street = walkMode && !isRemoteBrowsing() && !inTitleScreen && mode==='play';
    const hud = street && $('menu').hidden && $('phone').hidden && $('chatOverlay').hidden && $('mapModal').hidden && !lifeUI?.isCameraOpen() && !lifeUI?.isWorkbenchOpen() && !lifeUI?.isBackpackOpen();
    shopping.update(selfPlayer.position,playerRegionId==='cn-hk-mongkok',hud,netConnected);
    tea.update(net.worldNow(),dt,selfPlayer.position,camera,street,lowPolySky,scene,sun,hemi,umbrellaOpen);
    mkRegion.setEvening(tea.night);
  } else {
    shopping.update(selfPlayer.position,playerRegionId==='cn-hk-mongkok',false,netConnected);
    tea?.leave();
  }
  showTea(selfHuman,!busy&&!gesture&&playerRegionId==='cn-hk-mongkok' && !!tea?.hasCup);
  camera.getWorldDirection(travelForward);
  const heading=Math.atan2(travelForward.x,travelForward.z);
  const playing=activities.update(!!interactionContext(),heading,riding,playerHeight);
  const freeHud=!playing&&!!interactionContext();
  exploration.update(freeHud,netConnected,heading);
  board.update(freeHud,heading,riding);
  transit.update(playerRegionId,selfPlayer.position,heading,freeHud,riding,selfGeo,stopLocal);
  lowPolySky.update(dt, camera.position);

  // Smooth remote player interpolation + WGS-84 distance-tiered LOD & culling
  if (!isRemoteBrowsing()) {
    remotePlayersMgr.update(dt, selfGeo.lon, selfGeo.lat, (lon, lat) => earthStream.lonLatToLocal(lon, lat));
  }

  getViewRegion().update(now * 0.001, controls.getDistance(), camera);
  ahn.update(viewRegionId === 'nl-amsterdam', controls.getDistance(), mode === 'debug' && tileBoundsOverlay.isEnabled());
  tileScheduler.tick();
  if (mode === 'debug' && tileBoundsOverlay.isEnabled()) {
    tileBoundsOverlay.update(tileScheduler.getAllDebugBoxes(), now);
  }

  // Stream 3x3 global white-box ring continuously around player/camera + Floating Origin & Curated Handoff
  if (earthStream.group.visible) {
    const refX = isRemoteBrowsing() ? controls.target.x : selfPlayer.position.x;
    const refZ = isRemoteBrowsing() ? controls.target.z : selfPlayer.position.z;
    earthStream.updateAround(refX, refZ, 1);
    earthStream.plateau?.update(camera);
    infiniteFloor.position.set(refX,viewRegionId===GLOBAL_REGION_ID?-.015:-.85,refZ);

    if (!isRemoteBrowsing()) {
      const activePatch = CURATED_PATCHES[viewRegionId];
      if (activePatch && Math.hypot(selfPlayer.position.x, selfPlayer.position.z) > activePatch.exitRadius) {
        seamlessExitCuratedToGlobal();
      } else if (viewRegionId === 'global-whitebox') {
        const [curLon, curLat] = earthStream.localToLonLat(selfPlayer.position.x, selfPlayer.position.z);
        // Check if player walked back near any curated patch
        let entered = false;
        if (!handoffBusy) {
          for (const [id, p] of Object.entries(CURATED_PATCHES)) {
            const [de, ds] = geoDeltaMeters(curLat, curLon, p.lat, p.lon);
            if (Math.hypot(de, ds) < p.enterRadius) {
              entered = true;
              void seamlessEnterCuratedFromGlobal(id, curLat, curLon);
              break;
            }
          }
        }
        // Floating-origin rebase when walking > 1500m from local origin (zero float32 jitter around Earth!)
        if (!entered && Math.hypot(selfPlayer.position.x, selfPlayer.position.z) > 1500) {
          const ox = selfPlayer.position.x;
          const oz = selfPlayer.position.z;
          selfPlayer.position.x -= ox;
          selfPlayer.position.z -= oz;
          camera.position.x -= ox;
          camera.position.z -= oz;
          controls.target.x -= ox;
          controls.target.z -= oz;
          globalRegion.currentLat = curLat;
          globalRegion.currentLon = curLon;
          selfGeo = { lon: curLon, lat: curLat, alt: 0 };
          earthStream.setOrigin(curLat, curLon, null);
          updateGlobalSigns(earthStream.group,stopLocal,true);
          earthStream.updateAround(0, 0, 1);
          remotePlayersMgr.rebaseOrigin((lon, lat) => earthStream.lonLatToLocal(lon, lat), getCharacterScale());
        }
      }
    }
  }

  beginPerf(now);
  renderer.render(scene, camera);
  endPerf();
  if (playerRegionId === 'cn-bj-tsinghua' && !isRemoteBrowsing()) {
    const gate = Math.hypot(selfPlayer.position.x, selfPlayer.position.z) < 45;
    const district = gate ? '二校门' : '清华园';
    if ($('placeDistrict').textContent !== district) {
      $('placeCity').textContent = gate ? '清华大学' : '北京';
      $('placeDistrict').textContent = district;
    }
  }
  updateLabels();
  perfFrames++;

  if (mode === 'debug' && now - perfStart > 600) {
    const info = renderer.info.render;
    const p50 = quantile(frameIntervals, 0.5);
    const p95 = quantile(frameIntervals, 0.95);
    const gmed = quantile(gpuSamples, 0.5);
    const label =
      viewRegionId === 'nl-amsterdam'
        ? `${amsRegion.variant === 'blender' ? 'Blender' : '原版'} · 分瓦片 LOD`
        : viewRegionId === 'cn-bj-tsinghua'
          ? '北京清华园 · 统一调度'
          : viewRegionId === 'cn-hk-mongkok'
            ? '香港旺角 · 统一调度'
            : '全球白模 · 统一调度';
    $('perf').textContent =
      `${label}　${Math.round((perfFrames * 1000) / (now - perfStart))} FPS\n` +
      `${info.calls} 绘制　${info.triangles.toLocaleString()} 面\n` +
      `帧 P50 ${p50 !== null ? p50.toFixed(1) : '—'} / P95 ${p95 !== null ? p95.toFixed(1) : '—'} ms · GPU ${gmed !== null ? gmed.toFixed(2) : '—'} ms`;
    $('debugMeta').textContent = `${getRegionById(viewRegionId).cityName} · ${netStatusLabel}`;
    const tileStats = tileScheduler.getStats();
    $('tileDebug').textContent = formatTileDebugText(
      tileStats,
      { lon: selfGeo.lon, lat: selfGeo.lat },
      { lon: earthStream.originLon, lat: earthStream.originLat }
    );
    perfFrames = 0;
    perfStart = now;
  }
});

// Expose lightweight debug hook for E2E verification
(window as any).__wsApp = {
  remoteFeet: () => remotePlayersMgr.getVisiblePositions().map(p=>p.toArray()),
  surfaceAt: (x:number,z:number,layer:'walk'|'water')=>amsRegion.querySurface(x,z,layer),
  sampleTerrain: (x: number, z: number) => ahn.sampleLocal(x,z),
  getState: () => ({
    terrain: ahn.stats(),
    selfPlayerId,
    displayName,
    canReview,
    playerRegionId,
    viewRegionId,
    remoteBrowsing: isRemoteBrowsing(),
    mode,
    walkMode,
    netState,
    netConnected,
    netOnlineCount,
    netRoomId,
    remoteCount: remotePlayersMgr.getTotalCount(),
    remoteVisibleCount: remotePlayersMgr.getVisibleCount(),
    shareUrl: buildShareUrl(),
    selfGeo: { ...selfGeo },
    calls: renderer.info.render.calls,
    triangles: renderer.info.render.triangles,
    frameIntervalP50Ms: quantile(frameIntervals, 0.5),
    frameIntervalP95Ms: quantile(frameIntervals, 0.95),
    earthTiles: earthStream.getActiveTileCount(),
    tiles: tileScheduler.getStats(),
  }),
  getRebuildStats: () => amsRegion.getRebuildStats(),
  getActiveRevision: (id: string, requireMesh = false) => {
    const building = amsRegion.buildings.find(b => b.id === id);
    if (!building) return null;
    const revision = amsRegion.getBuildingCurrentState(building);
    if (requireMesh && !revision.parsedGlb) return null;
    return revision.revisionId ?? null;
  },
  getFirstBuildingId: () => amsRegion.buildings[0]?.id || '',
  getBuildingTileId: (id: string) => amsRegion.buildings.find((x) => x.id === id)?.tileId || '',
  browseShibuya: async () => {
    globalRegion.currentLat=35.6595;
    globalRegion.currentLon=139.7016;
    globalRegion.currentName='东京 涩谷';
    await showRegionInViewport(GLOBAL_REGION_ID,false);
  },
  globalBlockedAt: (x:number,z:number)=>earthStream.isBlocked(x,z,.72),
  plateauRoadAt: (x:number,z:number) => earthStream.plateau?.roadAt(x,z) ?? null,
  pickGeneratedAt: (x:number,z:number) => earthStream.plateau?.pickGenerated(
    new THREE.Raycaster(new THREE.Vector3(x,350,z),new THREE.Vector3(0,-1,0))),
  facadeStats: () => earthStream.plateau?.facadeStats(),
  plateauInfo: () => {
    const sample=earthStream.plateau;
    if(!sample) return null;
    const ray=new THREE.Raycaster();
    const hits=new Set<string>();
    // Target a roof triangle per feature instead of a coarse grid that misses narrow roofs.
    const pos=sample.mesh.geometry.getAttribute('position');
    const a=new THREE.Vector3(), b=new THREE.Vector3(), c=new THREE.Vector3();
    for(const item of sample.items){
      let area=0;
      const center=new THREE.Vector3();
      for(let i=item.first*3;i<(item.first+item.count)*3;i+=3){
        a.fromBufferAttribute(pos,i);
        b.fromBufferAttribute(pos,i+1);
        c.fromBufferAttribute(pos,i+2);
        const projected=Math.abs((b.x-a.x)*(c.z-a.z)-(b.z-a.z)*(c.x-a.x));
        if(projected>area){
          area=projected;
          center.copy(a).add(b).add(c).multiplyScalar(1/3);
        }
      }
      center.y=350;
      ray.set(center,new THREE.Vector3(0,-1,0));
      if(sample.pick(ray)===item.id) hits.add(item.id);
    }
    return {grades:earthStream.getBuildingGrades(), count:sample.items.length, picked:hits.size, triangles:sample.mesh.geometry.getAttribute('position').count/3};
  },
  getAmsTileCount: () => amsRegion.getTileCount(),
  getAmsBuildingCount: () => amsRegion.buildings.length,
  evictAmsTileNear: (tileId: string) => amsRegion.evictTileNear(tileId),
  setTileBoundsVisible: (on: boolean) => {
    tileBoundsOverlay.setEnabled(on);
    $('btnTileBounds')?.classList.toggle('on', on);
    if (on) tileBoundsOverlay.update(tileScheduler.getAllDebugBoxes(), performance.now() + 300);
  },
  openMap,
  setCamera: (pos: [number, number, number], target: [number, number, number], fov = 42) => {
    walkMode = false;
    camera.position.set(...pos);
    camera.fov = fov;
    camera.updateProjectionMatrix();
    controls.target.set(...target);
    controls.minDistance = 0.1;
    controls.maxDistance = 1400;
    controls.update();
    resetPerf();
  },
  setMapView: (lat: number, lon: number, z: number) => worldMap.setView(lat, lon, z),
  travelToRegion: async (id:string)=>{
    const station=stops.find(v=>v.region===id);if(station)await boardTransit(station,station);
  },
  showRegionInViewport,
  copyInviteLink,
  sendChat: (text: string) => sendBubble(text),
  rename: (name: string) => {
    const v = name.trim().slice(0, 16);
    if (!v) return;
    displayName = v;
    localStorage.setItem('ws-nick', displayName);
    net.sendRename(displayName);
    void updateProfileOnServer(apiBase, { displayName });
  },
  teleportLocal: (x: number, z: number) => {
    if(!import.meta.env.DEV)return;
    const dx = x - selfPlayer.position.x;
    const dz = z - selfPlayer.position.z;
    selfPlayer.position.x = x;
    selfPlayer.position.z = z;
    camera.position.x += dx;
    camera.position.z += dz;
    controls.target.x += dx;
    controls.target.z += dz;
    syncSelfGeoFromLocal();
    // Dev-only placement is never a map travel request.
    net.sendTravelGeo(selfGeo.lon, selfGeo.lat, selfGeo.alt, selfPlayer.rotation.y, playerRegionId);
  },
  firstPersonFacing: (dx:number,dz:number) => {
    selfPlayer.rotation.y=Math.atan2(dx,dz);
    applyCameraPreset('first');
  },
  hkStreetStats: () => mkRegion.streetStats(),
  hkTiles: () => mkRegion.getProviderSummary(),
  hkSample: (x:number,z:number) => ({height:mkRegion.floorHeight(x,z), blocked:mkRegion.hitsBuilding(x,z)}),
  hkPick: (x:number,z:number) => mkRegion.pickBuilding(new THREE.Raycaster(new THREE.Vector3(x,300,z),new THREE.Vector3(0,-1,0))),
  avatarMetrics: () => ({
    viewMode, scale: selfPlayer.scale.y, cameraAboveFeet: camera.position.y-selfPlayer.position.y,
    height: selfHuman ? new THREE.Box3().setFromObject(selfHuman.group,true).getSize(new THREE.Vector3()).y : null,
  }),
  getGeoPos: () => ({
    lat: selfGeo.lat,
    lon: selfGeo.lon,
    x: selfPlayer.position.x,
    y: selfPlayer.position.y,
    z: selfPlayer.position.z,
  }),
  physics:()=>localPhysics.stats(),
  getPlayerState: () => ({
    handPose:hands.pose,practice:hands.practice,
    riding:bikes.riding, bikeSpeed:bikes.speed,
    gesture:social.current,
    pose: selfCurrentPose,
    grounded: selfGrounded,
    jumpY: selfJumpY,
    crouching: selfCrouchToggle || keys.has('ControlLeft') || keys.has('ControlRight'),
    crouchBlend: selfCrouchBlend,
    dynamicColliders: (regions[playerRegionId].getDynamicColliders?.() ?? []).length + remotePlayersMgr.getColliders(getCharacterScale(playerRegionId)).length,
    pedestrians: (regions[playerRegionId].getDynamicColliders?.() ?? []).filter(c=>c.kind==='person').map(c=>[c.x,c.z]),
    sampleColliders: (regions[playerRegionId].getDynamicColliders?.() ?? []).slice(0, 5),
  }),
  selectBuildingById: (id: string) => {
    const b = amsRegion.buildings.find((x) => x.id === id) || null;
    selectAmsBuilding(b);
    return !!b;
  },
};

// ---------- Boot ----------
(async () => {
  updateTitleUI();
  if (!inTitleScreen) {
    $('titleScreen').hidden = true;
    document.body.dataset.mode = 'play';
  } else {
    document.body.dataset.mode = 'title';
    controls.enabled = false;
  }

  // 1. Render initial region immediately so the viewport is never blank
  const initialInfo = getRegionById(playerRegionId);
  selfPlayer.position.set(...initialInfo.spawn);
  applyCharacterScale();
  await showRegionInViewport(playerRegionId, false);
  syncSelfGeoFromLocal();

  // 2. Initialize or restore persistent guest identity from SQLite-backed server
  const session = await initGuestSession(apiBase, {
    displayName: localStorage.getItem('ws-nick') || undefined,
    regionId: urlParams.get('region') || undefined,
    worldId: DEFAULT_WORLD.worldId,
  });

  if (!session.online || !session.player || !session.token) {
    netState = 'offline';
    netConnected = false;
    netStatusLabel = '单机预览（未连接服务器）';
    updateInviteUI();
    if (inviteCodeParam) {
      showToast('无法连接联机服务器，邀请链接未能加入（当前为单机预览）', 4000);
    }
    return;
  }

  guestToken = session.token;
  selfPlayerId = session.player.playerId;
  displayName = session.player.displayName;
  canReview = session.canReview;
  localStorage.setItem('ws-nick', displayName);
  updateTitleUI();
  void lifeStore.syncWithServer(guestToken, selfPlayerId, displayName).then(() => {
    rebuildSelfAvatar();
    applyCharacterScale();
  });

  // 3. If opened via ?invite=<code>, strictly validate & join inviter's shard
  if (inviteCodeParam) {
    const resolved = await resolveInviteOnServer(apiBase, inviteCodeParam);
    if (!resolved.ok) {
      netState = 'offline';
      netConnected = false;
      netStatusLabel = '单机预览（邀请无效）';
      updateInviteUI();
      showToast(resolved.message || '邀请链接无效或已过期', 4200);
      return;
    }
    if (resolved.shardFull) {
      netState = 'offline';
      netConnected = false;
      netStatusLabel = '单机预览（目标分线已满）';
      updateInviteUI();
      showToast('邀请目标分线已满，暂时无法加入，请稍后重试', 4200);
      return;
    }
    if (!resolved.creatorOnline) {
      showToast('邀请者当前已离线，已为你前往其上次所在位置', 3600);
    }
    await net.joinWorld({
      worldId: resolved.invite?.worldId || DEFAULT_WORLD.worldId,
      token: guestToken,
      displayName,
      inviteCode: inviteCodeParam,
      preferredShardId: resolved.shardId || undefined,
      strictShard: Boolean(resolved.shardId),
    });
    return;
  }

  // 4. Normal join: restores persisted location, region & shard from SQLite
  await net.joinWorld({
    worldId: session.player.worldId || DEFAULT_WORLD.worldId,
    token: guestToken,
    displayName,
    preferredShardId: preferredRoomId || session.player.lastShardId || undefined,
    strictShard: false,
  });
})();
