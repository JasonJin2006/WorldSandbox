import { confirmAction, dismissToast } from './ui/components';
import { inventoryArt } from './ui/inventory-art';
import {
  AVATAR_BOTTOM_PALETTE,
  AVATAR_BROW_STYLES,
  AVATAR_HAIR_PALETTE,
  HAIRCUTS, isHaircut,
  AVATAR_SKIN_PALETTE,
  AVATAR_TINT_PALETTE,
  AVATAR_VARIANT_CATALOG,
  INTEREST_TAG_OPTIONS,
  PHOTO_REWARD_COINS,
  dailyStates, foods, activeBuff, type DailyState,
  randomAvatarConfig,
  type InventoryCategory,
  type InventoryItem,
  type PlayerAvatarConfig,
  type PlayerLifeState,
  type PlayerPhotoRecord,
  type UpdateLifeProfileInput,
} from '@worldsandbox/world-schema';
import type { PlayerLifeStore } from './life';
import {
  CharacterWorkbenchStage,
  renderOutfitThumbnail,
  type OutfitThumbCrop,
} from './character-workbench';
import type { HumanVariant } from './human-rig';
import type { ChatChannel, ChatStore } from './chat-store';
import type { PlayMode, WorldAudioManager } from './audio';

import {showNearby} from './nearby-places';
export type PhoneSubApp = 'nearby' | 'home' | 'album' | 'wallet' | 'chat' | 'music' | 'travel' | 'quests' | 'house' | 'activities';
export type WorkbenchTab = 'appearance' | 'outfit' | 'profile';
export type OutfitSubTab = 'set' | 'top' | 'bottom' | 'shoes' | 'accessory';
export type BackpackFilter = 'all' | InventoryCategory;

export interface LifeUIHooks {
  activities:import('./activities').ActivityBoard;
  housing:import('./housing').Housing;
  openHouse:()=>void;
  board:import('./quests').QuestBoard;
  exploration:import('./exploration').Exploration;
  lifeStore: PlayerLifeStore;
  chatStore: ChatStore;
  audioManager: WorldAudioManager;
  getSelfIdentity: () => {
    playerId: string;
    displayName: string;
    cityName: string;
    online: boolean;
  };
  getNearbyTravelers: () => Array<{
    playerId: string;
    displayName: string;
    distanceM: number;
  }>;
  onSendChat: (channel: ChatChannel, text: string) => void;
  onSetParty: (code: string | null) => void;
  onApplyProfile: (patch: UpdateLifeProfileInput, toastMsg?: string) => Promise<void>;
  onCaptureFrame: () => string | null;
  getLocationMeta: () => {
    regionId: string;
    cityName: string;
    districtName: string;
    lon: number;
    lat: number;
  };
  onOverlayStateChange: () => void;
  onOpenMap: () => void;
  playerGeo:()=>{lat:number;lon:number};
  locatePlace:(p:import('./tiles/place-data').TilePlace)=>void;
  onToast: (msg: string, ms?: number) => void;
  onClosePhone: () => void;
  onCloseSystemMenu: () => void;
}

const $ = <T extends HTMLElement = HTMLElement>(id: string) => document.getElementById(id) as T;

const CATEGORY_LABELS: Record<BackpackFilter, string> = {
  all: '全部',
  tool: '随身工具',
  outfit: '服饰',
  voucher: '凭证',
  consumable: '消耗品',
  souvenir: '纪念品',
};

const GENDER_SWAP_MAP: Record<string, string> = {
  man_casual: 'woman_casual',
  man_casual2: 'woman_formal',
  man_suit: 'woman_suit',
  woman_casual: 'man_casual',
  woman_formal: 'man_casual2',
  woman_suit: 'man_suit',
};

const BROW_GLYPHS: Record<string, { short: string; path: string }> = {
  natural: { short: '自然', path: 'M3 10.5 Q12 6 21 9.5' },
  straight: { short: '平直', path: 'M3 9.5 L21 9.5' },
  thick: { short: '浓密', path: 'M3 10 Q12 7.2 21 9.5' },
  arched: { short: '微挑', path: 'M3 11 Q13.5 5 21 10.5' },
};

function isFemaleVariant(variant: string): boolean {
  return variant.startsWith('woman_');
}

function esc(s: string): string {
  return s
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

function fmtShortTime(iso: string): string {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '';
  const m = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  const hh = String(d.getHours()).padStart(2, '0');
  const mm = String(d.getMinutes()).padStart(2, '0');
  return `${m}/${day} ${hh}:${mm}`;
}

function fmtAudioTime(sec: number): string {
  if (!Number.isFinite(sec) || sec < 0) return '00:00';
  const total = Math.floor(sec);
  const m = Math.floor(total / 60);
  const s = total % 60;
  return `${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}`;
}

const PLAY_MODE_LABELS: Record<PlayMode, string> = {
  list: '列表循环',
  single: '单曲循环',
  shuffle: '随机播放',
};

export class LifeUIController {
  private currentPhoneView: PhoneSubApp = 'home';
  private selectedPhotoId: string | null = null;
  private lastMusicRenderKey = '';
  private musicSeeking = false;
  private cameraActive = false;
  private capturing = false;

  private workbenchOpen = false;
  private workbenchTab: WorkbenchTab = 'outfit';
  private outfitSubTab: OutfitSubTab = 'top';
  private stage: CharacterWorkbenchStage | null = null;
  private lastStageKey = '';
  private undoStack: PlayerAvatarConfig[] = [];
  private redoStack: PlayerAvatarConfig[] = [];
  private thumbRenderSeq = 0;

  private backpackOpen = false;
  private backpackFilter: BackpackFilter = 'all';
  private selectedItemId: string | null = null;

  constructor(private readonly hooks: LifeUIHooks) {
    this.bindStaticEvents();
    this.hooks.lifeStore.subscribe(() => this.refreshAll());
    setInterval(()=>{
      if(this.backpackOpen||this.currentPhoneView==='wallet'&&!$('phone').hidden)this.refreshDaily();
    },1000);
    this.hooks.chatStore.subscribe(() => this.refreshChatUI());
    this.hooks.audioManager.subscribe(() => this.refreshMusicUI());
    this.refreshAll();
    this.refreshChatUI();
    this.refreshMusicUI();

    window.addEventListener('resize', () => {
      if (this.workbenchOpen) this.stage?.resize();
    });
  }

  isCameraOpen(): boolean {
    return this.cameraActive;
  }

  isWorkbenchOpen(): boolean {
    return this.workbenchOpen;
  }

  isBackpackOpen(): boolean {
    return this.backpackOpen;
  }

  openWorkbench(tab: WorkbenchTab = 'outfit') {
    this.closeCamera();
    this.closeBackpack();
    this.hooks.onClosePhone();
    this.hooks.onCloseSystemMenu();

    this.workbenchTab = tab;
    dismissToast();
    this.workbenchOpen = true;
    $('characterWorkbench').hidden = false;

    if (!this.stage) {
      const canvas = $<HTMLCanvasElement>('workbenchCanvas');
      this.stage = new CharacterWorkbenchStage(canvas);
    }
    if (tab === 'appearance') {
      this.stage.setCameraMode('portrait');
      $('btnWbCamPortrait')?.classList.add('active');
      $('btnWbCamFull')?.classList.remove('active');
    } else {
      this.stage.setCameraMode('full');
      $('btnWbCamFull')?.classList.add('active');
      $('btnWbCamPortrait')?.classList.remove('active');
    }
    this.syncWorkbenchStage(true);
    this.stage.start();
    this.renderWorkbenchPanel();
    this.hooks.onOverlayStateChange();
  }

  closeWorkbench() {
    if (!this.workbenchOpen) return;
    this.workbenchOpen = false;
    $('characterWorkbench').hidden = true;
    this.stage?.stop();
    this.hooks.onOverlayStateChange();
  }

  openBackpack(filter: BackpackFilter = 'all') {
    this.closeCamera();
    this.closeWorkbench();
    this.hooks.onClosePhone();
    this.hooks.onCloseSystemMenu();

    this.backpackFilter = filter;
    dismissToast();
    this.backpackOpen = true;
    $('backpackModal').hidden = false;
    this.renderBackpack();
    this.hooks.onOverlayStateChange();
  }

  closeBackpack() {
    if (!this.backpackOpen) return;
    this.backpackOpen = false;
    $('backpackModal').hidden = true;
    this.hooks.onOverlayStateChange();
  }

  openPhoneView(view: PhoneSubApp) {
    this.currentPhoneView = view;
    if (view !== 'album') this.selectedPhotoId = null;
    if (view === 'music') {
      this.lastMusicRenderKey = '';
      void this.hooks.audioManager.probeLibrary();
    }
    const isHome = view === 'home';
    $('phoneHomeView').hidden = !isHome;
    $('phoneSubView').hidden = isHome;
    this.hooks.chatStore.setChatOpen(view === 'chat' && !$('phone').hidden);

    if (!isHome) {
      const titles: Record<Exclude<PhoneSubApp, 'home'>, string> = {
        album: '相册',
        activities: '多人活动',
        house: '家园',
        quests: '地方委托',
        nearby: '附近地点',
        travel: '旅行足迹',
        wallet: '钱包与成长',
        chat: '消息',
        music: '音乐库',
      };
      $('phoneSubTitle').textContent = titles[view];
      this.renderPhoneSubView();
    } else {
      this.refreshMusicUI();
    }
  }

  onPhoneVisibilityChange(open: boolean) {
    this.hooks.chatStore.setChatOpen(open && this.currentPhoneView === 'chat');
    if (open && this.currentPhoneView === 'chat') {
      this.renderPhoneSubView();
    }
    if (open && this.currentPhoneView === 'music') {
      this.renderMusic($('phoneSubBody'), true);
    }
    if (open) {
      this.refreshMusicUI();
    }
  }

  openCamera() {
    this.closeWorkbench();
    this.closeBackpack();
    this.hooks.onClosePhone();
    this.hooks.onCloseSystemMenu();
    this.cameraActive = true;
    const loc = this.hooks.getLocationMeta();
    $('cameraLocText').textContent = loc.districtName
      ? `${loc.cityName} · ${loc.districtName}`
      : loc.cityName;
    $('cameraOverlay').hidden = false;
    this.hooks.onOverlayStateChange();
  }

  closeCamera() {
    if (!this.cameraActive) return;
    this.cameraActive = false;
    $('cameraOverlay').hidden = true;
    this.hooks.onOverlayStateChange();
  }

  async takePhoto() {
    if (!this.cameraActive || this.capturing) return;
    this.capturing = true;
    const flash = $('cameraFlash');
    flash.classList.remove('pop');
    void flash.offsetWidth;
    flash.classList.add('pop');

    try {
      const dataUrl = this.hooks.onCaptureFrame();
      if (!dataUrl) {
        this.hooks.onToast('拍照失败，请稍后重试');
        return;
      }
      const loc = this.hooks.getLocationMeta();
      const oldXp=this.hooks.lifeStore.getState().skills.photography.xp;
      const { photo, life } = await this.hooks.lifeStore.savePhoto({
        regionId: loc.regionId,
        cityName: loc.cityName,
        districtName: loc.districtName,
        lon: loc.lon,
        lat: loc.lat,
        dataUrl,
      });
      this.hooks.onToast(
        `已留影「${photo.title}」· 生活币 +${PHOTO_REWARD_COINS} · 摄影经验 +${life.skills.photography.xp-oldXp}`,
        3000
      );
    } finally {
      this.capturing = false;
    }
  }

  refreshAll() {
    const life = this.hooks.lifeStore.getState();
    this.renderPhoneStatusStrip(life);
    if (this.workbenchOpen) {
      this.syncWorkbenchStage(false);
      this.renderWorkbenchPanel();
    }
    if (this.backpackOpen) {
      this.renderBackpack();
    }
    if (this.currentPhoneView !== 'home') {
      this.renderPhoneSubView();
    }
  }

  private syncWorkbenchStage(force: boolean) {
    if (!this.stage) return;
    const av = this.hooks.lifeStore.getState().avatar;
    const key = JSON.stringify(av);
    if (!force && key === this.lastStageKey) return;
    this.lastStageKey = key;
    void this.stage.setAppearance(av);
  }

  private bindStaticEvents() {
    $('phoneSubBack').onclick = () => {
      if (this.currentPhoneView === 'album' && this.selectedPhotoId) {
        this.selectedPhotoId = null;
        this.renderPhoneSubView();
        return;
      }
      this.openPhoneView('home');
    };

    $('appCamera').onclick = () => this.openCamera();
    $('appChat').onclick = () => this.openPhoneView('chat');
    $('appAlbum').onclick = () => this.openPhoneView('album');
    $('appActivities').onclick=()=>{this.openPhoneView('activities');this.hooks.activities.refresh();};
    $('appHouse').onclick=()=>this.openPhoneView('house');
    $('appQuests').onclick=()=>this.openPhoneView('quests');
    $('appTravel').onclick=()=>this.openPhoneView('travel');
    $('appWallet').onclick = () => this.openPhoneView('wallet');
    const appWorkbenchBtn = document.getElementById('appWorkbench');
    if (appWorkbenchBtn) appWorkbenchBtn.onclick = () => this.openWorkbench('outfit');
    const appBackpackBtn = document.getElementById('appBackpack');
    if (appBackpackBtn) appBackpackBtn.onclick = () => this.openBackpack('all');
    const appMusicBtn = document.getElementById('appMusic');
    if (appMusicBtn) appMusicBtn.onclick = () => this.openPhoneView('music');
    const hudBackpackBtn = document.getElementById('btnBackpack');
    if (hudBackpackBtn) {
      hudBackpackBtn.onclick = () => {
        if (this.backpackOpen) this.closeBackpack();
        else this.openBackpack('all');
      };
    }

    $('btnCameraClose').onclick = () => this.closeCamera();
    $('btnCameraShutter').onclick = () => void this.takePhoto();
    $('btnCameraAlbum').onclick = () => {
      this.closeCamera();
      $('phone').hidden = false;
      this.openPhoneView('album');
    };

    // Character Workbench static controls
    $('btnWorkbenchClose').onclick = () => this.closeWorkbench();
    const escBtn = document.getElementById('btnWorkbenchEsc');
    if (escBtn) escBtn.onclick = () => this.closeWorkbench();
    const saveOutfitBtn = document.getElementById('btnWbSaveOutfit');
    if (saveOutfitBtn) {
      saveOutfitBtn.onclick = () => {
        const av = this.hooks.lifeStore.getState().avatar;
        try {
          const key = 'ws_saved_outfits_v1';
          const raw = localStorage.getItem(key);
          const list = raw ? (JSON.parse(raw) as unknown[]) : [];
          list.unshift({ ...av, savedAt: new Date().toISOString() });
          localStorage.setItem(key, JSON.stringify(list.slice(0, 12)));
        } catch {
          this.hooks.onToast('无法保存穿搭，请检查浏览器存储空间');
          return;
        }
        this.hooks.onToast('已保存当前穿搭方案');
      };
    }
    $('btnWbCamFull').onclick = () => {
      this.stage?.setCameraMode('full');
      $('btnWbCamFull').classList.add('active');
      $('btnWbCamPortrait').classList.remove('active');
    };
    $('btnWbCamPortrait').onclick = () => {
      this.stage?.setCameraMode('portrait');
      $('btnWbCamPortrait').classList.add('active');
      $('btnWbCamFull').classList.remove('active');
    };
    $('btnWbResetRot').onclick = () => this.stage?.resetRotation();
    $('btnWbRandomize').onclick = () => {
      const rnd = randomAvatarConfig();
      void this.applyAvatarPatchWithHistory(
        {
          avatarVariant: rnd.variant,
          avatarTint: rnd.tint,
          bottomTint: rnd.bottomTint,
          skinTone: rnd.skinTone,
          hairColor: rnd.hairColor,
          browStyle: rnd.browStyle,
          heightScale: rnd.heightScale,
        },
        '已随机生成角色形象'
      );
    };

    document.querySelectorAll<HTMLButtonElement>('#wbTabs button[data-wb-tab]').forEach((btn) => {
      btn.onclick = () => {
        const tab = btn.dataset.wbTab as WorkbenchTab;
        if (!tab) return;
        this.workbenchTab = tab;
        if (tab === 'appearance') {
          this.stage?.setCameraMode('portrait');
          $('btnWbCamPortrait').classList.add('active');
          $('btnWbCamFull').classList.remove('active');
        } else if (tab === 'outfit') {
          this.stage?.setCameraMode('full');
          $('btnWbCamFull').classList.add('active');
          $('btnWbCamPortrait').classList.remove('active');
        }
        this.renderWorkbenchPanel();
      };
    });

    // Standalone Backpack static controls
    $('btnBackpackClose').onclick = () => this.closeBackpack();
    $('backpackModal').addEventListener('click', (e) => {
      if (e.target === $('backpackModal')) this.closeBackpack();
    });
  }

  private renderPhoneStatusStrip(life: PlayerLifeState) {
    const el = $('phoneLifeStrip');
    if (!el) return;
    el.innerHTML = `
      <span><b>${life.coins}</b> 生活币</span>
      <span>摄影 Lv.${life.skills.photography.level}</span>
      <span>${life.photosCount} 张留影</span>
    `;
  }

  private applyAvatarPatchWithHistory(patch: UpdateLifeProfileInput, toastMsg?: string) {
    const cur = this.hooks.lifeStore.getState().avatar;
    const prev: PlayerAvatarConfig = { ...cur, morphs: cur.morphs ? { ...cur.morphs } : undefined };
    this.undoStack.push(prev);
    if (this.undoStack.length > 30) this.undoStack.shift();
    this.redoStack = [];
    return this.hooks.onApplyProfile(patch, toastMsg);
  }

  private toProfilePatch(av: PlayerAvatarConfig): UpdateLifeProfileInput {
    return {
      avatarVariant: av.variant,
      avatarTint: av.tint,
      bottomTint: av.bottomTint,
      skinTone: av.skinTone,
      hairColor: av.hairColor,
      browStyle: av.browStyle,
      heightScale: av.heightScale,
      eyeColor: av.eyeColor,
      shoesTint: av.shoesTint,
      hairStyle: isHaircut(av.hairStyle) ? av.hairStyle : 'default',
      topStyle: av.topStyle,
      bottomStyle: av.bottomStyle,
      shoeStyle: av.shoeStyle,
      accessory: av.accessory,
      morphs: av.morphs ? { ...av.morphs } : undefined,
    };
  }

  private undoAvatarEdit() {
    const prev = this.undoStack.pop();
    if (!prev) return;
    const cur = this.hooks.lifeStore.getState().avatar;
    this.redoStack.push({ ...cur, morphs: cur.morphs ? { ...cur.morphs } : undefined });
    void this.hooks.onApplyProfile(this.toProfilePatch(prev));
  }

  private redoAvatarEdit() {
    const next = this.redoStack.pop();
    if (!next) return;
    const cur = this.hooks.lifeStore.getState().avatar;
    this.undoStack.push({ ...cur, morphs: cur.morphs ? { ...cur.morphs } : undefined });
    void this.hooks.onApplyProfile(this.toProfilePatch(next));
  }

  private renderUndoRedoMarkup(): string {
    return `
      <div class="wb-history-row">
        <button type="button" class="wb-hist-btn ui-text" id="btnWbUndo" ${this.undoStack.length === 0 ? 'disabled' : ''}>
          <svg width="14" height="14" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.4" stroke-linecap="round" stroke-linejoin="round">
            <path d="M5.5 4.5L2.5 7.5l3 3" />
            <path d="M3 7.5h6.5a3.5 3.5 0 1 1 0 7H7.5" />
          </svg>
          撤销
        </button>
        <button type="button" class="wb-hist-btn ui-text" id="btnWbRedo" ${this.redoStack.length === 0 ? 'disabled' : ''}>
          <svg width="14" height="14" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.4" stroke-linecap="round" stroke-linejoin="round">
            <path d="M10.5 4.5l3 3-3 3" />
            <path d="M13 7.5H6.5a3.5 3.5 0 1 0 0 7h2" />
          </svg>
          恢复
        </button>
      </div>
    `;
  }

  private bindUndoRedo(root: HTMLElement) {
    root.querySelector<HTMLButtonElement>('#btnWbUndo')?.addEventListener('click', () => this.undoAvatarEdit());
    root.querySelector<HTMLButtonElement>('#btnWbRedo')?.addEventListener('click', () => this.redoAvatarEdit());
  }

  private renderWorkbenchPanel() {
    const life = this.hooks.lifeStore.getState();
    $('wbNameBadge').textContent = life.displayName;
    document.querySelectorAll<HTMLButtonElement>('#wbTabs button[data-wb-tab]').forEach((btn) => {
      btn.classList.toggle('active', btn.dataset.wbTab === this.workbenchTab);
    });

    const body = $('wbPanelBody');
    const av = life.avatar;

    if (this.workbenchTab === 'appearance') {
      const haircut = isHaircut(av.hairStyle) ? av.hairStyle : 'default';
      const heightPct = Math.round(av.heightScale * 100);
      const female = isFemaleVariant(av.variant);
      body.innerHTML = `
        <div class="wb-section">
          <div class="wb-sec-head"><span>性别体态</span></div>
          <div class="wb-seg-row ui-choice" role="radiogroup" aria-label="性别">
              <button type="button" class="wb-seg-item ${!female ? 'active' : ''}" data-gender="male">男</button>
              <button type="button" class="wb-seg-item ${female ? 'active' : ''}" data-gender="female">女</button>
          </div>
        </div>

        <div class="wb-section">
          <div class="wb-sec-head"><span>肤色</span><small>${esc(AVATAR_SKIN_PALETTE.find((s) => s.hex.toLowerCase() === av.skinTone.toLowerCase())?.name || '')}</small></div>
          <div class="wb-swatch-row">
            ${AVATAR_SKIN_PALETTE.map(
              (c) => `
              <button type="button" class="ui-swatch ${av.skinTone.toLowerCase() === c.hex.toLowerCase() ? 'active' : ''}"
                data-skin="${c.hex}" title="${esc(c.name)}" style="--swatch:${c.hex}"></button>`
            ).join('')}
          </div>
        </div>

        <div class="wb-section">
          <div class="wb-sec-head"><span>发型</span><small>${HAIRCUTS.find(([id]) => id === haircut)?.[1]}</small></div>
          <div class="wb-haircuts" role="group" aria-label="发型">
            ${HAIRCUTS.map(([id, label]) => `<button type="button" data-haircut="${id}" aria-pressed="${haircut === id}">${label}</button>`).join('')}
          </div>
        </div>
        <div class="wb-section">
          <div class="wb-sec-head"><span>发色</span><small>${esc(AVATAR_HAIR_PALETTE.find((s) => s.hex.toLowerCase() === av.hairColor.toLowerCase())?.name || '')}</small></div>
          <div class="wb-swatch-row">
            ${AVATAR_HAIR_PALETTE.map(
              (c) => `
              <button type="button" class="ui-swatch ${av.hairColor.toLowerCase() === c.hex.toLowerCase() ? 'active' : ''}"
                data-hair="${c.hex}" title="${esc(c.name)}" style="--swatch:${c.hex}"></button>`
            ).join('')}
          </div>
        </div>

        <div class="wb-section">
          <div class="wb-sec-head"><span>眉形</span></div>
          <div class="wb-brow-row ui-choice">
            ${AVATAR_BROW_STYLES.map((b) => {
              const g = BROW_GLYPHS[b.id] || { short: b.label, path: 'M3 9.5 L21 9.5' };
              const sw = b.id === 'thick' ? '2.6' : '1.5';
              return `
              <button type="button" class="wb-brow-item ${av.browStyle === b.id ? 'active' : ''}" data-brow="${b.id}" title="${esc(b.label)} · ${esc(b.desc)}">
                <svg width="24" height="16" viewBox="0 0 24 16" fill="none" stroke="currentColor" stroke-width="${sw}" stroke-linecap="round">
                  <path d="${g.path}" />
                </svg>
                <span>${esc(g.short)}</span>
              </button>`;
            }).join('')}
          </div>
        </div>

        <div class="wb-section">
          <div class="wb-sec-head"><span>身高</span><em id="wbHeightOut">${heightPct}%</em></div>
          <input type="range" aria-label="身高" id="wbHeightSlider" class="ui-range" min="92" max="108" step="1" value="${heightPct}" />
        </div>

        ${this.renderUndoRedoMarkup()}
      `;

      body.querySelectorAll<HTMLButtonElement>('[data-gender]').forEach((btn) => {
        btn.onclick = () => {
          const targetFemale = btn.dataset.gender === 'female';
          if (targetFemale === isFemaleVariant(av.variant)) return;
          const swapped = GENDER_SWAP_MAP[av.variant] || (targetFemale ? 'woman_casual' : 'man_casual');
          void this.applyAvatarPatchWithHistory({ avatarVariant: swapped });
        };
      });
      body.querySelectorAll<HTMLButtonElement>('[data-skin]').forEach((btn) => {
        btn.onclick = () => {
          const skinTone = btn.dataset.skin;
          if (skinTone) void this.applyAvatarPatchWithHistory({ skinTone });
        };
      });
      body.querySelectorAll<HTMLButtonElement>('[data-haircut]').forEach(btn => {
        btn.onclick = () => {
          const hairStyle = btn.dataset.haircut;
          if (isHaircut(hairStyle) && hairStyle !== haircut) void this.applyAvatarPatchWithHistory({ hairStyle });
        };
      });
      body.querySelectorAll<HTMLButtonElement>('[data-hair]').forEach((btn) => {
        btn.onclick = () => {
          const hairColor = btn.dataset.hair;
          if (hairColor) void this.applyAvatarPatchWithHistory({ hairColor });
        };
      });
      body.querySelectorAll<HTMLButtonElement>('[data-brow]').forEach((btn) => {
        btn.onclick = () => {
          const browStyle = btn.dataset.brow;
          if (browStyle) void this.applyAvatarPatchWithHistory({ browStyle });
        };
      });
      const slider = body.querySelector<HTMLInputElement>('#wbHeightSlider');
      const out = body.querySelector<HTMLElement>('#wbHeightOut');
      if (slider) {
        slider.oninput = () => {
          const hs = Math.round(Number(slider.value)) / 100;
          if (out) out.textContent = `${slider.value}%`;
          this.stage?.previewAppearanceLive({ ...this.hooks.lifeStore.getState().avatar, heightScale: hs });
        };
        slider.onchange = () => {
          void this.applyAvatarPatchWithHistory({ heightScale: Math.round(Number(slider.value)) / 100 });
        };
      }

      this.bindUndoRedo(body);
      return;
    }

    if (this.workbenchTab === 'outfit') {
      const subTabs: Array<{ id: OutfitSubTab; label: string }> = [
        { id: 'set', label: '套装' },
        { id: 'top', label: '上衣' },
        { id: 'bottom', label: '下装' },
        { id: 'shoes', label: '鞋子' },
        { id: 'accessory', label: '配饰' },
      ];

      const female = isFemaleVariant(av.variant);
      const genderCatalog = AVATAR_VARIANT_CATALOG.filter((v) => isFemaleVariant(v.id) === female);

      const isVisualCategory =
        this.outfitSubTab === 'set' || this.outfitSubTab === 'top' || this.outfitSubTab === 'bottom';
      const crop: OutfitThumbCrop =
        this.outfitSubTab === 'set' ? 'set' : this.outfitSubTab === 'bottom' ? 'bottom' : 'top';
      const palette = this.outfitSubTab === 'bottom' ? AVATAR_BOTTOM_PALETTE : AVATAR_TINT_PALETTE;
      const activeHex = (this.outfitSubTab === 'bottom' ? av.bottomTint : av.tint).toLowerCase();

      body.innerHTML = `
        <div class="wb-subtabs ui-choice" role="tablist" aria-label="穿搭分类">
          ${subTabs
            .map(
              (st) => `
              <button type="button" class="${this.outfitSubTab === st.id ? 'active' : ''}" data-outfit-sub="${st.id}">
                ${st.label}
              </button>`
            )
            .join('')}
        </div>

        ${
          isVisualCategory
            ? `
          <div class="wb-garment-grid" role="listbox" aria-label="服装选择">
            ${genderCatalog
              .map(
                (v) => `
              <button type="button" class="ui-item ${av.variant === v.id ? 'active' : ''}"
                data-variant="${v.id}" title="${esc(v.label)} · ${esc(v.style)}" aria-label="${esc(v.label)}">
                <img class="wb-garment-img" data-thumb-variant="${v.id}" alt="${esc(v.label)}" />
              </button>`
              )
              .join('')}
          </div>

          <div class="wb-swatch-row wb-outfit-swatches" aria-label="服装颜色">
            ${palette
              .map(
                (c) => `
                <button type="button" class="ui-swatch ${activeHex === c.hex.toLowerCase() ? 'active' : ''}"
                  data-color="${c.hex}" title="${esc(c.name)}" style="--swatch:${c.hex}"></button>`
              )
              .join('')}
          </div>
        `
            : `
          <div class="wb-sub-empty">
            <span>${this.outfitSubTab === 'shoes' ? '鞋履' : '配饰'}款式库即将开放</span>
            <small>可在套装、上衣或下装中预览版型和配色</small>
          </div>
        `
        }

        ${this.renderUndoRedoMarkup()}
      `;

      body.querySelectorAll<HTMLButtonElement>('[data-outfit-sub]').forEach((btn) => {
        btn.onclick = () => {
          const next = btn.dataset.outfitSub as OutfitSubTab;
          if (!next || next === this.outfitSubTab) return;
          this.outfitSubTab = next;
          this.renderWorkbenchPanel();
        };
      });

      body.querySelectorAll<HTMLButtonElement>('[data-variant]').forEach((btn) => {
        btn.onclick = () => {
          const avatarVariant = btn.dataset.variant;
          if (avatarVariant) void this.applyAvatarPatchWithHistory({ avatarVariant });
        };
      });

      body.querySelectorAll<HTMLButtonElement>('[data-color]').forEach((btn) => {
        btn.onclick = () => {
          const hex = btn.dataset.color;
          if (!hex) return;
          if (this.outfitSubTab === 'bottom') {
            void this.applyAvatarPatchWithHistory({ bottomTint: hex });
          } else {
            void this.applyAvatarPatchWithHistory({ avatarTint: hex });
          }
        };
      });

      this.bindUndoRedo(body);

      // Asynchronously render real 3D transparent thumbnails for current gender's garments
      if (isVisualCategory) {
        const seq = ++this.thumbRenderSeq;
        genderCatalog.forEach((v) => {
          void renderOutfitThumbnail(v.id as HumanVariant, {
            tint: av.tint,
            bottomTint: av.bottomTint,
            skinTone: av.skinTone,
            hairColor: av.hairColor,
            hairStyle: av.hairStyle,
            browStyle: av.browStyle,
            crop,
          }).then((dataUrl) => {
            if (seq !== this.thumbRenderSeq || !dataUrl) return;
            const img = body.querySelector<HTMLImageElement>(`img[data-thumb-variant="${v.id}"]`);
            if (img) {
              img.src = dataUrl;
              img.classList.add('loaded');
            }
          });
        });
      }
      return;
    }

    // Profile tab (pure editorial typography, zero SaaS cards/pills)
    body.innerHTML = `
      <div class="wb-section">
        <div class="wb-sec-head"><span>昵称</span></div>
        <div class="wb-nick-row">
          <input id="wbNickInput" class="ui-input" aria-label="昵称" maxlength="16" value="${esc(life.displayName)}" placeholder="输入昵称" />
          <button type="button" id="btnWbSaveNick" class="ui-action">保存</button>
        </div>
      </div>

      <div class="wb-section">
        <div class="wb-sec-head"><span>兴趣</span><small>${life.interests.length} / 3</small></div>
        <div class="wb-tag-row ui-multi">
          ${INTEREST_TAG_OPTIONS.map(
            (tag) => `
            <button type="button" class="wb-tag-item ${life.interests.includes(tag) ? 'active' : ''}" data-tag="${esc(tag)}">
              ${esc(tag)}
            </button>`
          ).join('')}
        </div>
      </div>

      <div class="wb-section">
        <div class="wb-sec-head"><span>记录</span></div>
        <div class="wb-ledger">
          <div class="wb-ledger-row"><span>生活币</span><strong>${life.coins}</strong></div>
          <div class="wb-ledger-row"><span>街景留影</span><strong>${life.photosCount}</strong></div>
          <div class="wb-ledger-row"><span>摄影</span><strong>Lv.${life.skills.photography.level}</strong></div>
          <div class="wb-ledger-row"><span>探索</span><strong>Lv.${life.skills.exploration.level}</strong></div>
        </div>
      </div>
    `;

    const nickInput = body.querySelector<HTMLInputElement>('#wbNickInput');
    const saveNick = () => {
      const v = (nickInput?.value || '').trim().slice(0, 16);
      if (!v) return;
      void this.hooks.onApplyProfile({ displayName: v }, `昵称已保存为「${v}」`);
    };
    body.querySelector('#btnWbSaveNick')?.addEventListener('click', saveNick);
    nickInput?.addEventListener('keydown', (e) => {
      if (e.key === 'Enter') saveNick();
    });

    body.querySelectorAll<HTMLButtonElement>('[data-tag]').forEach((btn) => {
      btn.onclick = () => {
        const tag = btn.dataset.tag || '';
        if (!tag) return;
        const cur = [...this.hooks.lifeStore.getState().interests];
        const idx = cur.indexOf(tag);
        if (idx >= 0) {
          cur.splice(idx, 1);
        } else {
          if (cur.length >= 3) {
            this.hooks.onToast('最多选择 3 个兴趣标签');
            return;
          }
          cur.push(tag);
        }
        void this.hooks.onApplyProfile({ interests: cur });
      };
    });
  }

  private getBackpackItemIcon(item: InventoryItem): string {
    const art = inventoryArt(item.id);
    if (art) return art;
    if (item.id === 'starter_wardrobe' || item.category === 'outfit') {
      return `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.45" stroke-linecap="round" stroke-linejoin="round"><path d="M12 6a2 2 0 1 0-2-2"/><path d="M12 6v2l8 4.8a1.2 1.2 0 0 1-.6 2.2H4.6a1.2 1.2 0 0 1-.6-2.2L12 8Z"/><path d="M7.5 15v4.5h9V15"/></svg>`;
    }
    if (item.id === 'starter_home_voucher' || item.category === 'voucher') {
      return `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.45" stroke-linecap="round" stroke-linejoin="round"><path d="M3.5 9.5a2 2 0 0 1 2-2h13a2 2 0 0 1 2 2v1.5a1.5 1.5 0 0 0 0 3v1.5a2 2 0 0 1-2 2h-13a2 2 0 0 1-2-2V14a1.5 1.5 0 0 0 0-3V9.5Z"/><path d="M14.5 7.5v10" stroke-dasharray="2 2"/></svg>`;
    }
    if (item.category === 'consumable') {
      return `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.45" stroke-linecap="round" stroke-linejoin="round"><path d="M6 9h10v6a5 5 0 0 1-10 0V9Z"/><path d="M16 10.5h2a2 2 0 0 1 0 4h-2"/><path d="M8.5 5.5c0 1 1 1.5 1 2.5M12.5 5.5c0 1 1 1.5 1 2.5"/></svg>`;
    }
    if (item.category === 'souvenir') {
      return `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.45" stroke-linecap="round" stroke-linejoin="round"><polygon points="12 3.5 14.6 9 20.5 9.7 16.1 13.8 17.3 19.7 12 16.8 6.7 19.7 7.9 13.8 3.5 9.7 9.4 9 12 3.5"/></svg>`;
    }
    return `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.45" stroke-linecap="round" stroke-linejoin="round"><rect x="4" y="6" width="16" height="14" rx="2"/><path d="M9 6V4.5A1.5 1.5 0 0 1 10.5 3h3A1.5 1.5 0 0 1 15 4.5V6"/></svg>`;
  }

  private refreshDaily(){
    const life=this.hooks.lifeStore.getState();
    const text=(Object.keys(dailyStates) as DailyState[]).map(id=>{
      const buff=activeBuff(life.buffs,id);
      if(!buff)return '';
      const seconds=Math.max(0,Math.ceil((Date.parse(buff.expiresAt)-Date.now())/1000));
      return dailyStates[id].label+' · '+dailyStates[id].benefit+'　'+Math.floor(seconds/60)+':'+String(seconds%60).padStart(2,'0');
    }).filter(Boolean).join('\n')||'状态平稳 · 无需补给';
    for(const el of document.querySelectorAll<HTMLElement>('[data-daily]'))if(el.textContent!==text)el.textContent=text;
  }

  private renderBackpack() {
    const life = this.hooks.lifeStore.getState();
    const allItems = life.inventory;
    const items =
      this.backpackFilter === 'all'
        ? allItems
        : allItems.filter((item) => item.category === this.backpackFilter);

    $('bpCount').textContent = `${items.length} / ${allItems.length}`;

    const tabsEl = $('bpCategoryTabs');
    const filters: BackpackFilter[] = ['all', 'tool', 'outfit', 'voucher', 'consumable', 'souvenir'];
    tabsEl.innerHTML = filters
      .map(
        (f) => `
        <button type="button" class="bp-tab-btn ${this.backpackFilter === f ? 'active' : ''}" data-bp-cat="${f}">
          ${CATEGORY_LABELS[f]}
        </button>`
      )
      .join('');
    tabsEl.querySelectorAll<HTMLButtonElement>('[data-bp-cat]').forEach((btn) => {
      btn.onclick = () => {
        this.backpackFilter = (btn.dataset.bpCat as BackpackFilter) || 'all';
        this.renderBackpack();
      };
    });

    if (!items.some((i) => i.id === this.selectedItemId)) {
      this.selectedItemId = items[0]?.id ?? null;
    }

    const gridEl = $('bpGrid');
    if (items.length === 0) {
      gridEl.innerHTML = `<div class="bp-empty">该分类下暂无物品</div>`;
    } else {
      gridEl.innerHTML = items
        .map(
          (item) => `
          <button type="button" class="bp-tile ui-item ${this.selectedItemId === item.id ? 'active' : ''}" data-bp-item="${esc(item.id)}" aria-selected="${this.selectedItemId === item.id ? 'true' : 'false'}">
            <span class="bp-tile-meta">
              ${item.equipped ? '<i class="bp-eq-dot" title="已装备">✓</i>' : '<i></i>'}
              <em class="bp-tile-qty">${item.quantity > 1 ? `×${item.quantity}` : ''}</em>
            </span>
            <span class="bp-tile-ico">${this.getBackpackItemIcon(item)}</span>
            <strong class="bp-tile-name">${esc(item.name)}</strong>
          </button>`
        )
        .join('');
      gridEl.querySelectorAll<HTMLButtonElement>('[data-bp-item]').forEach((btn) => {
        btn.onclick = () => {
          this.selectedItemId = btn.dataset.bpItem || null;
          this.renderBackpack();
        };
      });
    }

    const detailEl = $('bpDetail');
    const selected = items.find((i) => i.id === this.selectedItemId) || null;
    if (!selected) {
      detailEl.innerHTML = `<div class="bp-empty">选择一件物品查看详情</div>`;
      return;
    }

    const primaryAction = this.getBackpackPrimaryAction(selected);
    const food=foods[selected.id];
    const canToggleEquip = selected.id!=='starter_umbrella' && (selected.category === 'tool' || selected.category === 'outfit');

    detailEl.innerHTML = `
      <div class="bp-detail-visual ui-enter">${this.getBackpackItemIcon(selected)}</div>
      <div class="bp-detail-kicker">
        <span>${CATEGORY_LABELS[selected.category]}</span>
        ${selected.equipped ? '<span class="bp-detail-eq">已装备</span>' : ''}
      </div>
      <h3>${esc(selected.name)}</h3>
      <p class="bp-detail-desc">${esc(selected.description)}${food?' · '+dailyStates[food.state].benefit+'，持续 '+food.minutes+' 分钟':''}</p>
      <p class="bp-detail-desc" data-daily></p>
      <div class="bp-detail-ledger">
        <div><span>持有数量</span><strong>${selected.quantity}</strong></div>
        <div><span>物品状态</span><strong>${selected.equipped ? '随身携带中' : '收纳中'}</strong></div>
      </div>
      <div class="bp-detail-actions">
        ${primaryAction ? `<button type="button" class="ui-action" id="btnBpPrimary">${esc(primaryAction.label)}</button>` : ''}
        ${
          canToggleEquip
            ? `<button type="button" class="ui-text" id="btnBpToggleEq">${selected.equipped ? '卸下' : '装备'}</button>`
            : ''
        }
      </div>
    `;

    this.refreshDaily();
    detailEl.querySelector('#btnBpPrimary')?.addEventListener('click', () => {
      primaryAction?.run();
    });
    detailEl.querySelector('#btnBpToggleEq')?.addEventListener('click', () => {
      void this.hooks.lifeStore.toggleInventoryEquip(selected.id);
      this.hooks.onToast(selected.equipped ? `已卸下「${selected.name}」` : `已装备「${selected.name}」`);
    });
  }

  private getBackpackPrimaryAction(item: InventoryItem): { label: string; run: () => void } | null {
    if(item.id==='starter_umbrella')return {label:item.equipped?'收起雨伞':'撑开雨伞',run:()=>{
      void this.hooks.lifeStore.toggleInventoryEquip(item.id);
      this.closeBackpack();this.hooks.onToast(item.equipped?'已收伞':'已启用雨伞 · 步行时自动撑开');
    }};
    const food=foods[item.id];
    if(food)return {label:food.verb+'一份',run:async()=>{
      const error=await this.hooks.lifeStore.useFood(item.id);
      if(!error)this.closeBackpack();
      this.hooks.onToast(error||item.name+' · '+dailyStates[food.state].benefit+'，持续 '+food.minutes+' 分钟',3000);
    }};
    if (item.id === 'starter_camera') {
      return {
        label: '打开街景相机',
        run: () => this.openCamera(),
      };
    }
    if (item.id === 'starter_phone') {
      return {
        label: '打开世界地图',
        run: () => {
          this.closeBackpack();
          this.hooks.onOpenMap();
        },
      };
    }
    if (item.id === 'starter_wardrobe') {
      return {
        label: '前往角色工作台',
        run: () => this.openWorkbench('outfit'),
      };
    }
    if (item.id === 'starter_home_voucher') {
      return {
        label: '选择住宅',
        run: () => {this.closeBackpack();this.hooks.openHouse();},
      };
    }
    return null;
  }

  private refreshChatUI() {
    const unread = this.hooks.chatStore.getTotalUnread();
    const appChatBtn = document.getElementById('appChat');
    if (appChatBtn) {
      appChatBtn.classList.toggle('has-unread', unread > 0);
    }
    if (this.currentPhoneView === 'chat' && !$('phone').hidden) {
      this.renderChat($('phoneSubBody'), false);
    }
  }

  private renderPhoneSubView() {
    const body = $('phoneSubBody');
    const life = this.hooks.lifeStore.getState();
    body.classList.toggle('is-chat', this.currentPhoneView === 'chat');
    body.classList.toggle('is-music', this.currentPhoneView === 'music');

    if (this.currentPhoneView === 'chat') {
      this.renderChat(body, true);
      return;
    }
    if (this.currentPhoneView === 'music') {
      this.renderMusic(body, true);
      return;
    }
    if (this.currentPhoneView === 'album') {
      this.renderAlbum(body, this.hooks.lifeStore.getPhotos());
      return;
    }
    if(this.currentPhoneView==='activities'){this.hooks.activities.render(body,this.hooks.onClosePhone);return;}
    if(this.currentPhoneView==='house'){this.hooks.housing.render(body);return;}
    if(this.currentPhoneView==='quests'){
      this.hooks.board.render(body,this.hooks.onClosePhone);return;
    }
    if(this.currentPhoneView==='nearby'){
      if(!body.querySelector('.nearby-filter'))showNearby(body,this.hooks.playerGeo(),this.hooks.locatePlace,()=>this.openPhoneView('travel'));
      return;
    }
    if(this.currentPhoneView==='travel'){
      this.hooks.exploration.render(body,this.hooks.onClosePhone);
      const nearby=document.createElement('button');nearby.className='ui-action';nearby.type='button';
      nearby.textContent='查看附近地点 →';nearby.onclick=()=>this.openPhoneView('nearby');body.prepend(nearby);return;
    }
    if (this.currentPhoneView === 'wallet') {
      this.renderWallet(body, life);
      this.refreshDaily();
    }
  }

  private refreshMusicUI() {
    const audio = this.hooks.audioManager;
    const st = audio.getPlayerState();
    const appMusicBtn = document.getElementById('appMusic');
    if (appMusicBtn) {
      appMusicBtn.classList.toggle('is-playing', st.playing);
    }

    const mini = document.getElementById('phoneMiniPlayer');
    if (mini) {
      const track = audio.getTrackById(st.currentTrackId);
      const showMini = Boolean(track && (st.playing || st.currentTime > 0));
      mini.hidden = !showMini;
      if (showMini && track) {
        const miniCover = track.coverImage
          ? `<img src="${esc(track.coverImage)}" alt="${esc(track.title)}" loading="lazy" />`
          : '';
        mini.innerHTML = `
          <button type="button" class="pm-mini-main" id="btnMiniOpenMusic">
            <span class="pm-mini-dot" style="background:${track.coverGradient}">${miniCover}</span>
            <span class="pm-mini-info">
              <strong>${esc(track.title)}</strong>
              <small>${st.playing ? '正在播放' : '已暂停'} · ${esc(track.cityTag)}</small>
            </span>
          </button>
          <button type="button" class="pm-mini-btn" id="btnMiniToggle" aria-label="${st.playing ? '暂停' : '播放'}">
            ${
              st.playing
                ? '<svg viewBox="0 0 24 24" fill="currentColor"><rect x="6" y="5" width="4" height="14" rx="1"/><rect x="14" y="5" width="4" height="14" rx="1"/></svg>'
                : '<svg viewBox="0 0 24 24" fill="currentColor"><path d="M8 5.5v13l11-6.5z"/></svg>'
            }
          </button>
        `;
        mini.querySelector('#btnMiniOpenMusic')?.addEventListener('click', () => this.openPhoneView('music'));
        mini.querySelector('#btnMiniToggle')?.addEventListener('click', (e) => {
          e.stopPropagation();
          void audio.togglePlayPause();
        });
      }
    }

    if (this.currentPhoneView === 'music' && !$('phone').hidden) {
      this.renderMusic($('phoneSubBody'), false);
    }
  }

  private renderMusic(body: HTMLElement, forceFull: boolean) {
    const audio = this.hooks.audioManager;
    const st = audio.getPlayerState();
    const tracks = audio.getTracks();
    const curTrack = audio.getTrackById(st.currentTrackId) || tracks[0];
    const renderKey = JSON.stringify([
      curTrack?.id,
      st.playing,
      st.playMode,
      st.enabled,
      st.probed,
      st.availability,
    ]);

    const ratio = st.duration > 0 ? Math.max(0, Math.min(1, st.currentTime / st.duration)) : 0;
    const volPct = Math.round(st.volume * 100);

    // Fast in-place progress update without re-rendering DOM
    if (!forceFull && renderKey === this.lastMusicRenderKey && body.querySelector('.pmusic-shell')) {
      if (!this.musicSeeking) {
        const prog = body.querySelector<HTMLInputElement>('#pmusicProgress');
        if (prog) prog.value = String(Math.round(ratio * 1000));
      }
      const curEl = body.querySelector('#pmusicCurTime');
      const durEl = body.querySelector('#pmusicDurTime');
      if (curEl) curEl.textContent = fmtAudioTime(st.currentTime);
      if (durEl) durEl.textContent = fmtAudioTime(st.duration);
      const volSlider = body.querySelector<HTMLInputElement>('#pmusicVolSlider');
      const volVal = body.querySelector('#pmusicVolVal');
      if (volSlider && document.activeElement !== volSlider) volSlider.value = String(volPct);
      if (volVal) volVal.textContent = st.enabled ? `${volPct}%` : '静音';
      return;
    }

    this.lastMusicRenderKey = renderKey;
    const availCount = tracks.filter((t) => st.availability[t.id]).length;
    const modeIcon =
      st.playMode === 'single'
        ? '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="m17 2 4 4-4 4"/><path d="M3 11v-1a4 4 0 0 1 4-4h14"/><path d="m7 22-4-4 4-4"/><path d="M21 13v1a4 4 0 0 1-4 4H3"/><text x="10.2" y="14.6" font-size="7" font-weight="700" fill="currentColor" stroke="none">1</text></svg>'
        : st.playMode === 'shuffle'
          ? '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M16 3h5v5"/><path d="M4 20 21 3"/><path d="M21 16v5h-5"/><path d="m15 15 6 6"/><path d="m4 4 5 5"/></svg>'
          : '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="m17 2 4 4-4 4"/><path d="M3 11v-1a4 4 0 0 1 4-4h14"/><path d="m7 22-4-4 4-4"/><path d="M21 13v1a4 4 0 0 1-4 4H3"/></svg>';

    const curCoverImg = curTrack.coverImage
      ? `<img src="${esc(curTrack.coverImage)}" alt="${esc(curTrack.title)}" />`
      : '<span class="pmusic-disc-core"></span>';

    body.innerHTML = `
      <div class="pmusic-shell">
        <div class="pmusic-card">
          <div class="pmusic-now">
            <div class="pmusic-cover${st.playing ? ' playing' : ''}" style="background:${curTrack.coverGradient}">
              ${curCoverImg}
            </div>
            <div class="pmusic-meta">
              <strong title="${esc(curTrack.title)}">${esc(curTrack.title)}</strong>
              <small>${esc(curTrack.artist)} · ${esc(curTrack.cityTag)}</small>
              <span class="pmusic-mood">${esc(curTrack.mood)}</span>
            </div>
          </div>

          <div class="pmusic-progress">
            <input id="pmusicProgress" type="range" min="0" max="1000" value="${Math.round(ratio * 1000)}" aria-label="播放进度" />
            <div class="pmusic-times">
              <span id="pmusicCurTime">${fmtAudioTime(st.currentTime)}</span>
              <span id="pmusicDurTime">${fmtAudioTime(st.duration)}</span>
            </div>
          </div>

          <div class="pmusic-controls">
            <button type="button" class="pmusic-icon-btn" id="btnMusicMode" title="${PLAY_MODE_LABELS[st.playMode]}" aria-label="${PLAY_MODE_LABELS[st.playMode]}">${modeIcon}</button>
            <button type="button" class="pmusic-icon-btn" id="btnMusicPrev" title="上一首" aria-label="上一首">
              <svg viewBox="0 0 24 24" fill="currentColor"><path d="M6 6h2v12H6zm3.5 6 8.5 6V6z"/></svg>
            </button>
            <button type="button" class="pmusic-play-btn" id="btnMusicToggle" title="${st.playing ? '暂停' : '播放'}" aria-label="${st.playing ? '暂停' : '播放'}">
              ${
                st.playing
                  ? '<svg viewBox="0 0 24 24" fill="currentColor"><rect x="6" y="5" width="4" height="14" rx="1"/><rect x="14" y="5" width="4" height="14" rx="1"/></svg>'
                  : '<svg viewBox="0 0 24 24" fill="currentColor"><path d="M8 5.5v13l11-6.5z"/></svg>'
              }
            </button>
            <button type="button" class="pmusic-icon-btn" id="btnMusicNext" title="下一首" aria-label="下一首">
              <svg viewBox="0 0 24 24" fill="currentColor"><path d="M16 6h2v12h-2zM6 18l8.5-6L6 6z"/></svg>
            </button>
            <button type="button" class="pmusic-icon-btn${!st.enabled ? ' muted' : ''}" id="btnMusicMute" title="${st.enabled ? '静音' : '取消静音'}" aria-label="${st.enabled ? '静音' : '取消静音'}">
              ${
                st.enabled
                  ? '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M11 5 6 9H2v6h4l5 4V5z"/><path d="M15.54 8.46a5 5 0 0 1 0 7.07"/></svg>'
                  : '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M11 5 6 9H2v6h4l5 4V5z"/><line x1="22" y1="9" x2="16" y2="15"/><line x1="16" y1="9" x2="22" y2="15"/></svg>'
              }
            </button>
          </div>

          <div class="pmusic-vol">
            <span>音量</span>
            <input id="pmusicVolSlider" type="range" min="0" max="100" value="${volPct}" aria-label="音乐音量" />
            <b id="pmusicVolVal">${st.enabled ? `${volPct}%` : '静音'}</b>
          </div>
        </div>

        <div class="pmusic-list-head">
          <span>曲库列表</span>
          <small>${st.probed ? `${availCount} / ${tracks.length} 可播放` : '检测音频中…'}</small>
        </div>

        <div class="pmusic-list">
          ${tracks
            .map((t) => {
              const avail = Boolean(st.availability[t.id]);
              const isCur = t.id === curTrack.id;
              const isPlayingRow = isCur && st.playing;
              const statusHtml = isPlayingRow
                ? '<span class="pmusic-eq" aria-label="播放中"><i></i><i></i><i></i></span>'
                : !st.probed
                  ? '<span class="pmusic-badge">检测中</span>'
                  : avail
                    ? isCur
                      ? '<span class="pmusic-badge active">已选</span>'
                      : '<span class="pmusic-play-hint">▶</span>'
                    : '<span class="pmusic-badge pending">待生成</span>';
              const rowCover = t.coverImage
                ? `<img src="${esc(t.coverImage)}" alt="${esc(t.title)}" loading="lazy" />`
                : '';
              return `
                <button type="button" class="pmusic-row${isCur ? ' active' : ''}${avail ? '' : ' locked'}" data-track-id="${esc(t.id)}">
                  <span class="pmusic-swatch" style="background:${t.coverGradient}">${rowCover}</span>
                  <span class="pmusic-row-info">
                    <strong>${esc(t.title)}</strong>
                    <small>${esc(t.cityTag)} · ${esc(t.mood)}</small>
                  </span>
                  ${statusHtml}
                </button>`;
            })
            .join('')}
        </div>
      </div>
    `;

    const prog = body.querySelector<HTMLInputElement>('#pmusicProgress');
    if (prog) {
      prog.addEventListener('pointerdown', () => {
        this.musicSeeking = true;
      });
      prog.addEventListener('pointerup', () => {
        this.musicSeeking = false;
      });
      prog.addEventListener('input', () => {
        audio.seek(Number(prog.value) / 1000);
      });
    }

    const volSlider = body.querySelector<HTMLInputElement>('#pmusicVolSlider');
    volSlider?.addEventListener('input', () => {
      const pct = Number(volSlider.value);
      if (!audio.isEnabled() && pct > 0) audio.setEnabled(true);
      audio.setVolume(pct / 100);
    });

    body.querySelector('#btnMusicMode')?.addEventListener('click', () => {
      const next = audio.cyclePlayMode();
      this.hooks.onToast(`播放模式：${PLAY_MODE_LABELS[next]}`, 1400);
    });
    body.querySelector('#btnMusicPrev')?.addEventListener('click', () => {
      void audio.prevTrack();
    });
    body.querySelector('#btnMusicNext')?.addEventListener('click', () => {
      void audio.nextTrack();
    });
    body.querySelector('#btnMusicToggle')?.addEventListener('click', async () => {
      const ok = await audio.togglePlayPause();
      if (!ok && !audio.getPlayerState().playing) {
        this.hooks.onToast('当前暂无可播放音频，请先生成曲库音频文件', 2200);
      }
    });
    body.querySelector('#btnMusicMute')?.addEventListener('click', () => {
      const on = audio.toggleEnabled();
      this.hooks.onToast(on ? '音频已开启' : '音频已静音', 1400);
    });

    body.querySelectorAll<HTMLButtonElement>('[data-track-id]').forEach((btn) => {
      btn.onclick = async () => {
        const id = btn.dataset.trackId;
        if (!id) return;
        const track = audio.getTrackById(id);
        if (!track) return;
        if (!audio.isTrackAvailable(id)) {
          this.hooks.onToast(`「${track.title}」音频待生成（放置于 /audio/${track.targetFile} 后自动解锁）`, 2800);
          return;
        }
        const cur = audio.getPlayerState();
        if (cur.currentTrackId === id && cur.playing) {
          audio.pausePlayer();
        } else {
          await audio.playTrack(id);
        }
      };
    });
  }

  private renderChat(body: HTMLElement, focusInput: boolean) {
    const store = this.hooks.chatStore;
    const ch = store.getActiveChannel();
    const self = this.hooks.getSelfIdentity();
    const nearby = this.hooks.getNearbyTravelers();
    const partyCode = store.getPartyCode();
    const partyMembers = store.getPartyMembers();
    const msgs = store.getMessages(ch);

    const prevInput = body.querySelector<HTMLInputElement>('#pchatInput');
    const prevDraft = prevInput ? prevInput.value : '';
    const wasFocused = Boolean(prevInput && document.activeElement === prevInput);

    const channels: Array<{ id: ChatChannel; label: string }> = [
      { id: 'nearby', label: '附近' },
      { id: 'world', label: '世界' },
      { id: 'party', label: '组队' },
    ];

    let contextHtml = '';
    if (ch === 'nearby') {
      if (nearby.length > 0) {
        const chips = nearby
          .slice(0, 3)
          .map(
            (n) =>
              `<button type="button" class="pchat-link" data-greet="${esc(n.displayName)}">${esc(n.displayName)} · ${Math.round(n.distanceM)}m</button>`
          )
          .join('');
        contextHtml = `<div class="pchat-ctx"><span>附近 ${nearby.length} 人</span><div class="pchat-ctx-actions">${chips}</div></div>`;
      } else {
        contextHtml = `<div class="pchat-ctx"><span>附近暂无其他旅人 · 消息同步头顶气泡</span></div>`;
      }
    } else if (ch === 'world') {
      const statusText = self.online ? '全服分线实时同步' : '本地预览模式';
      contextHtml = `<div class="pchat-ctx"><span>${statusText}</span><span class="pchat-ctx-muted">${esc(self.cityName)}</span></div>`;
    } else {
      if (partyCode) {
        const count = Math.max(1, partyMembers.length);
        contextHtml = `
          <div class="pchat-ctx">
            <span>小队 <b>#${esc(partyCode)}</b> · ${count} 人</span>
            <div class="pchat-ctx-actions">
              <button type="button" class="pchat-link" id="btnCopyParty">复制</button>
              <button type="button" class="pchat-link" id="btnLeaveParty">退出</button>
            </div>
          </div>`;
      } else {
        contextHtml = `
          <div class="pchat-party-bar">
            <button type="button" class="pchat-link strong" id="btnCreateParty">创建小队</button>
            <form class="pchat-join-form" id="pchatJoinForm">
              <input id="pchatPartyInput" type="text" maxlength="8" placeholder="输入队码" autocomplete="off" />
              <button type="submit" class="pchat-link">加入</button>
            </form>
          </div>`;
      }
    }

    const emptyCopy: Record<ChatChannel, string> = {
      nearby: '走近其他旅人时，附近对话会同时出现在这里与头顶气泡。',
      world: '与同一分线内不同城市的旅人打个招呼。',
      party: partyCode
        ? `已进入小队 #${partyCode}，将队码分享给同伴即可私密同行。`
        : '创建或输入队码加入小队，与同行伙伴单独对话。',
    };

    const feedHtml =
      msgs.length === 0
        ? `<div class="pchat-empty">${esc(emptyCopy[ch])}</div>`
        : msgs
            .map((m) => {
              if (m.isSystem) {
                return `<div class="pchat-sys">${esc(m.text)}</div>`;
              }
              const timeStr = new Date(m.sentAt).toLocaleTimeString('zh-CN', {
                hour: '2-digit',
                minute: '2-digit',
                hour12: false,
              });
              const cityTag = ch === 'world' && m.cityName ? ` · ${esc(m.cityName)}` : '';
              return `
                <div class="pchat-msg${m.isSelf ? ' self' : ''}">
                  <div class="pchat-meta">
                    <span>${esc(m.senderName)}${cityTag}</span>
                    <time>${timeStr}</time>
                  </div>
                  <div class="pchat-text">${esc(m.text)}</div>
                </div>`;
            })
            .join('');

    const placeholder =
      ch === 'nearby'
        ? '对附近的人说…'
        : ch === 'world'
          ? '发送到世界频道…'
          : partyCode
            ? `发送到小队 #${partyCode}…`
            : '请先创建或加入小队';
    const disabled = ch === 'party' && !partyCode;

    body.innerHTML = `
      <div class="pchat-shell">
        <div class="pchat-tabs" role="tablist">
          ${channels
            .map((c) => {
              const u = store.getUnread(c.id);
              return `<button type="button" role="tab" aria-selected="${c.id === ch}" class="pchat-tab${c.id === ch ? ' active' : ''}" data-ch="${c.id}">${c.label}${u > 0 ? '<i class="pchat-dot"></i>' : ''}</button>`;
            })
            .join('')}
        </div>
        ${contextHtml}
        <div class="pchat-feed" id="pchatFeed">${feedHtml}</div>
        <form class="pchat-compose" id="pchatForm">
          <input id="pchatInput" type="text" maxlength="120" placeholder="${esc(placeholder)}" autocomplete="off" ${disabled ? 'disabled' : ''} />
          <button type="submit" class="pchat-send" aria-label="发送" ${disabled ? 'disabled' : ''}>
            <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M5 12h14"/><path d="m13 6 6 6-6 6"/></svg>
          </button>
        </form>
      </div>
    `;

    const feed = body.querySelector<HTMLElement>('#pchatFeed');
    if (feed) feed.scrollTop = feed.scrollHeight;

    const inp = body.querySelector<HTMLInputElement>('#pchatInput');
    if (inp) {
      if (prevDraft) inp.value = prevDraft;
      if ((focusInput || wasFocused) && !disabled) {
        inp.focus();
        inp.setSelectionRange(inp.value.length, inp.value.length);
      }
    }

    body.querySelectorAll<HTMLButtonElement>('[data-ch]').forEach((btn) => {
      btn.onclick = () => {
        const next = btn.dataset.ch as ChatChannel;
        store.setActiveChannel(next);
      };
    });

    body.querySelectorAll<HTMLButtonElement>('[data-greet]').forEach((btn) => {
      btn.onclick = () => {
        const name = btn.dataset.greet || '';
        if (name) this.hooks.onSendChat('nearby', `你好，${name}！`);
      };
    });

    body.querySelector('#btnCreateParty')?.addEventListener('click', () => {
      const code = Math.random().toString(36).slice(2, 6).toUpperCase();
      this.hooks.onSetParty(code);
    });

    body.querySelector('#pchatJoinForm')?.addEventListener('submit', (e) => {
      e.preventDefault();
      const raw = body.querySelector<HTMLInputElement>('#pchatPartyInput')?.value.trim() || '';
      if (!raw) return;
      this.hooks.onSetParty(raw);
    });

    body.querySelector('#btnCopyParty')?.addEventListener('click', async () => {
      if (!partyCode) return;
      try {
        await navigator.clipboard.writeText(partyCode);
        this.hooks.onToast(`已复制队码 #${partyCode}`, 1800);
      } catch {
        this.hooks.onToast(`小队队码：#${partyCode}`, 2200);
      }
    });

    body.querySelector('#btnLeaveParty')?.addEventListener('click', () => {
      this.hooks.onSetParty(null);
    });

    body.querySelector('#pchatForm')?.addEventListener('submit', (e) => {
      e.preventDefault();
      if (!inp || disabled) return;
      const text = inp.value.trim();
      if (!text) return;
      inp.value = '';
      this.hooks.onSendChat(ch, text);
      body.querySelector<HTMLInputElement>('#pchatInput')?.focus();
    });
  }

  private renderAlbum(body: HTMLElement, photos: PlayerPhotoRecord[]) {
    if (this.selectedPhotoId) {
      const photo = photos.find((p) => p.photoId === this.selectedPhotoId);
      if (photo) {
        body.innerHTML = `
          <div class="album-detail">
            <img src="${photo.dataUrl}" alt="${esc(photo.title)}" />
            <div class="album-detail-meta">
              <strong>${esc(photo.title)}</strong>
              <small>${fmtShortTime(photo.takenAt)} · ${photo.lat.toFixed(4)}, ${photo.lon.toFixed(4)}</small>
            </div>
            <div class="album-detail-actions">
              <a class="ui-action" href="${photo.dataUrl}" download="worldsandbox-${esc(photo.photoId)}.jpg">保存本地</a>
              <button type="button" class="ui-text" id="btnDelPhoto">删除</button>
            </div>
          </div>
        `;
        body.querySelector('#btnDelPhoto')?.addEventListener('click', async () => {
          if (!await confirmAction('删除这张照片？', '照片将从相册移除，删除后无法恢复。', '删除照片')) return;
          this.selectedPhotoId = null;
          void this.hooks.lifeStore.deletePhoto(photo.photoId);
          this.hooks.onToast('已删除该照片');
        });
        return;
      }
      this.selectedPhotoId = null;
    }

    if (photos.length === 0) {
      body.innerHTML = `
        <div class="phone-empty">
          <p>还没有留影记录</p>
          <small>打开相机拍下街景，每次可获得 +${PHOTO_REWARD_COINS} 生活币与摄影经验。</small>
          <button type="button" class="ui-action" id="btnEmptyToCam">立即拍照</button>
        </div>
      `;
      body.querySelector('#btnEmptyToCam')?.addEventListener('click', () => this.openCamera());
      return;
    }

    body.innerHTML = `
      <div class="album-grid">
        ${photos
          .map(
            (p) => `
          <button type="button" class="album-thumb" data-photo-id="${esc(p.photoId)}">
            <img src="${p.dataUrl}" alt="${esc(p.title)}" loading="lazy" />
            <span>${esc(p.cityName)}</span>
          </button>`
          )
          .join('')}
      </div>
    `;
    body.querySelectorAll<HTMLButtonElement>('[data-photo-id]').forEach((btn) => {
      btn.onclick = () => {
        this.selectedPhotoId = btn.dataset.photoId || null;
        this.renderPhoneSubView();
      };
    });
  }

  private renderWallet(body: HTMLElement, life: PlayerLifeState) {
    const skillList: Array<{ key: 'exploration' | 'photography' | 'cycling'; name: string }> = [
      { key: 'exploration', name: '城市探索' },
      { key: 'photography', name: '街景摄影' },
      { key: 'cycling', name: '校园骑行' },
    ];

    body.innerHTML = `
      <div class="wallet-card">
        <small>生活币余额</small>
        <strong>${life.coins}</strong>
        <span>仅限世界内日常体验，不设充值与提现</span>
      </div>

      <div class="phone-section-title">生活状态</div>
      <div data-daily></div>
      <div class="phone-section-title">轻成长技能</div>
      <div class="skill-list">
        ${skillList
          .map(({ key, name }) => {
            const sk = life.skills[key];
            const pct = sk.xp % 100;
            return `
              <div class="skill-item">
                <div class="skill-row"><span>${name}</span><b>Lv.${sk.level} · ${sk.xp} XP</b></div>
                <div class="skill-bar"><i style="width:${pct}%"></i></div>
              </div>
            `;
          })
          .join('')}
      </div>

      <div class="phone-section-title">近期流水</div>
      <div class="tx-list">
        ${life.transactions
          .slice(0, 10)
          .map(
            (tx) => `
          <div class="tx-row">
            <div>
              <strong>${esc(tx.reason)}</strong>
              <small>${fmtShortTime(tx.createdAt)}</small>
            </div>
            <span class="${tx.amount >= 0 ? 'pos' : 'neg'}">${tx.amount >= 0 ? '+' : ''}${tx.amount}</span>
          </div>`
          )
          .join('')}
      </div>
    `;
  }
}
