import {
  AVATAR_BOTTOM_PALETTE,
  AVATAR_EYE_PALETTE,
  AVATAR_HAIR_PALETTE,
  AVATAR_SHOES_PALETTE,
  AVATAR_SKIN_PALETTE,
  AVATAR_TINT_PALETTE,
  DEFAULT_MPFB_MORPHS,
  MAX_PLAYER_PHOTOS,
  PHOTO_REWARD_COINS,
  PHOTO_REWARD_XP, activeBuff, withUmbrella,
  clampHeightScale,
  createStarterLifeState, type VisitResult,
  isValidAvatarVariant,
  isValidBrowStyle,
  isValidHexTint,
  sanitizeInterests,
  sanitizeMorphs,
  xpToSkillLevel,
  type CreatePhotoInput,
  type MpfbAccessoryId,
  type MpfbBottomStyleId,
  isHaircut,
  type MpfbShoeStyleId,
  type MpfbTopStyleId,
  type PlayerLifeState,
  type PlayerPhotoRecord,
  type UpdateLifeProfileInput,
} from '@worldsandbox/world-schema';
import { getApiBase } from './config';

const LIFE_STORAGE_KEY = 'ws_player_life_v1';
const PHOTOS_STORAGE_KEY = 'ws_player_photos_v1';

function readJson<T>(key: string): T | null {
  try {
    const raw = localStorage.getItem(key);
    return raw ? (JSON.parse(raw) as T) : null;
  } catch {
    return null;
  }
}

function writeJson(key: string, value: unknown) {
  try {
    localStorage.setItem(key, JSON.stringify(value));
  } catch {
    // ignore storage quota errors gracefully
  }
}

export function clearLocalLifeData() {
  try {
    localStorage.removeItem(LIFE_STORAGE_KEY);
    localStorage.removeItem(PHOTOS_STORAGE_KEY);
  } catch {
    // ignore
  }
}

export class PlayerLifeStore {
  private life: PlayerLifeState;
  private photos: PlayerPhotoRecord[] = [];
  private authToken = '';
  private profileQueue = Promise.resolve();
  private profileRevision = 0;
  private listeners = new Set<() => void>();

  constructor(initialPlayerId = 'local_guest', initialName = '旅人') {
    const cachedLife = readJson<PlayerLifeState>(LIFE_STORAGE_KEY);
    const cachedPhotos = readJson<PlayerPhotoRecord[]>(PHOTOS_STORAGE_KEY);
    this.photos = Array.isArray(cachedPhotos) ? cachedPhotos.slice(0, MAX_PLAYER_PHOTOS) : [];

    if (cachedLife && cachedLife.avatar && cachedLife.skills) {
      this.life = {
        ...createStarterLifeState(initialPlayerId, initialName),
        ...cachedLife,
        avatar: {
          variant: String(cachedLife.avatar.variant) === 'mpfb_custom' || isValidAvatarVariant(cachedLife.avatar.variant)
            ? cachedLife.avatar.variant
            : 'man_casual',
          tint: isValidHexTint(cachedLife.avatar.tint)
            ? cachedLife.avatar.tint
            : AVATAR_TINT_PALETTE[0].hex,
          bottomTint: isValidHexTint((cachedLife.avatar as any).bottomTint)
            ? (cachedLife.avatar as any).bottomTint
            : AVATAR_BOTTOM_PALETTE[0].hex,
          skinTone: isValidHexTint((cachedLife.avatar as any).skinTone)
            ? (cachedLife.avatar as any).skinTone
            : AVATAR_SKIN_PALETTE[1].hex,
          hairColor: isValidHexTint((cachedLife.avatar as any).hairColor)
            ? (cachedLife.avatar as any).hairColor
            : AVATAR_HAIR_PALETTE[1].hex,
          browStyle: isValidBrowStyle((cachedLife.avatar as any).browStyle)
            ? (cachedLife.avatar as any).browStyle
            : 'natural',
          heightScale: clampHeightScale(cachedLife.avatar.heightScale),
          eyeColor: isValidHexTint((cachedLife.avatar as any).eyeColor)
            ? (cachedLife.avatar as any).eyeColor
            : AVATAR_EYE_PALETTE[0].hex,
          shoesTint: isValidHexTint((cachedLife.avatar as any).shoesTint)
            ? (cachedLife.avatar as any).shoesTint
            : AVATAR_SHOES_PALETTE[0].hex,
          hairStyle: cachedLife.avatar.hairStyle ?? 'default',
          topStyle: ((cachedLife.avatar as any).topStyle as MpfbTopStyleId) || 'top_hoodie',
          bottomStyle: ((cachedLife.avatar as any).bottomStyle as MpfbBottomStyleId) || 'bottom_jeans',
          shoeStyle: ((cachedLife.avatar as any).shoeStyle as MpfbShoeStyleId) || 'shoes_sneakers',
          accessory: ((cachedLife.avatar as any).accessory as MpfbAccessoryId) || 'acc_none',
          morphs: sanitizeMorphs((cachedLife.avatar as any).morphs),
        },
        inventory: withUmbrella(cachedLife.inventory??[]),
        interests: sanitizeInterests(cachedLife.interests),
        photosCount: this.photos.length,
      };
    } else {
      this.life = createStarterLifeState(initialPlayerId, initialName);
      this.persistLocal();
    }
  }

  subscribe(fn: () => void): () => void {
    this.listeners.add(fn);
    return () => this.listeners.delete(fn);
  }

  private emit() {
    this.listeners.forEach((fn) => fn());
  }

  private persistLocal() {
    writeJson(LIFE_STORAGE_KEY, this.life);
    writeJson(PHOTOS_STORAGE_KEY, this.photos.slice(0, 18));
  }

  getState(): PlayerLifeState {
    // Project retired avatars for display only; keep their saved parameters intact.
    const { avatar } = this.life;
    if (isValidAvatarVariant(avatar.variant)) return this.life;
    const female = (avatar.morphs?.female ?? 0) > (avatar.morphs?.male ?? 0);
    return { ...this.life, avatar: { ...avatar, variant: female ? 'woman_casual' : 'man_casual' } };
  }

  updateHome(home:import('@worldsandbox/world-schema').Home){
    this.life={...this.life,home,inventory:this.life.inventory.filter(i=>i.id!=='starter_home_voucher')};
    this.persistLocal();this.emit();
  }
  applyQuest(next:PlayerLifeState){
    if(next.playerId!==this.life.playerId)return;
    const {quests,skills,coins,transactions,inventory,updatedAt}=next;
    this.life={...this.life,quests,skills,coins,transactions,inventory,updatedAt};
    this.persistLocal();this.emit();
  }

  recordVisit(result:VisitResult){
    if(!result.visit||result.playerId!==this.life.playerId||result.xp===undefined)return;
    const visits=this.life.visits??=[];
    const index=visits.findIndex(v=>v.id===result.id);
    if(index<0)visits.push(result.visit);else if(result.visit.stampedAt)visits[index]=result.visit;
    const xp=Math.max(result.xp,this.life.skills.exploration.xp);
    this.life.skills.exploration={xp,level:xpToSkillLevel(xp)};
    this.persistLocal();this.emit();
  }

  applyMartReceipt(next:PlayerLifeState){
    if(next.playerId!==this.life.playerId)return false;
    const {inventory,transactions,coins,updatedAt}=next;
    this.life={...this.life,inventory,transactions,coins,updatedAt};
    this.persistLocal();this.emit();return true;
  }

  getPhotos(): PlayerPhotoRecord[] {
    return this.photos;
  }

  async syncWithServer(token: string, playerId: string, fallbackName: string): Promise<void> {
    this.authToken = token || '';
    if (!token) {
      this.life = {
        ...this.life,
        playerId: playerId || this.life.playerId,
        displayName: fallbackName || this.life.displayName,
      };
      this.persistLocal();
      this.emit();
      return;
    }

    try {
      const res = await fetch(`${getApiBase()}/api/life`, {
        headers: { Authorization: `Bearer ${token}` },
      });
      if (!res.ok) return;
      const data = (await res.json()) as {
        life?: PlayerLifeState;
        photos?: PlayerPhotoRecord[];
      };
      if (data.life) {
        this.life = data.life;
      }
      if (Array.isArray(data.photos)) {
        this.photos = data.photos;
        this.life.photosCount = data.photos.length;
      }
      this.persistLocal();
      this.emit();
    } catch {
      // Offline fallback: keep local cache
    }
  }

  async updateProfile(patch: UpdateLifeProfileInput): Promise<PlayerLifeState> {
    const now = new Date().toISOString();
    this.life = {
      ...this.life,
      displayName:
        patch.displayName !== undefined
          ? patch.displayName.trim().slice(0, 16) || this.life.displayName
          : this.life.displayName,
      avatar: {
        variant:
          patch.avatarVariant !== undefined && isValidAvatarVariant(patch.avatarVariant)
            ? patch.avatarVariant
            : this.life.avatar.variant,
        tint:
          patch.avatarTint !== undefined && isValidHexTint(patch.avatarTint)
            ? patch.avatarTint
            : this.life.avatar.tint,
        bottomTint:
          patch.bottomTint !== undefined && isValidHexTint(patch.bottomTint)
            ? patch.bottomTint
            : this.life.avatar.bottomTint,
        skinTone:
          patch.skinTone !== undefined && isValidHexTint(patch.skinTone)
            ? patch.skinTone
            : this.life.avatar.skinTone,
        hairColor:
          patch.hairColor !== undefined && isValidHexTint(patch.hairColor)
            ? patch.hairColor
            : this.life.avatar.hairColor,
        browStyle:
          patch.browStyle !== undefined && isValidBrowStyle(patch.browStyle)
            ? patch.browStyle
            : this.life.avatar.browStyle,
        heightScale:
          patch.heightScale !== undefined
            ? clampHeightScale(patch.heightScale)
            : this.life.avatar.heightScale,
        eyeColor:
          patch.eyeColor !== undefined && isValidHexTint(patch.eyeColor)
            ? patch.eyeColor
            : this.life.avatar.eyeColor || AVATAR_EYE_PALETTE[0].hex,
        shoesTint:
          patch.shoesTint !== undefined && isValidHexTint(patch.shoesTint)
            ? patch.shoesTint
            : this.life.avatar.shoesTint || AVATAR_SHOES_PALETTE[0].hex,
        hairStyle:
          isHaircut(patch.hairStyle)
            ? patch.hairStyle
            : this.life.avatar.hairStyle ?? 'default',
        topStyle:
          patch.topStyle !== undefined
            ? (patch.topStyle as MpfbTopStyleId)
            : this.life.avatar.topStyle || 'top_hoodie',
        bottomStyle:
          patch.bottomStyle !== undefined
            ? (patch.bottomStyle as MpfbBottomStyleId)
            : this.life.avatar.bottomStyle || 'bottom_jeans',
        shoeStyle:
          patch.shoeStyle !== undefined
            ? (patch.shoeStyle as MpfbShoeStyleId)
            : this.life.avatar.shoeStyle || 'shoes_sneakers',
        accessory:
          patch.accessory !== undefined
            ? (patch.accessory as MpfbAccessoryId)
            : this.life.avatar.accessory || 'acc_none',
        morphs:
          patch.morphs !== undefined
            ? sanitizeMorphs({ ...(this.life.avatar.morphs || DEFAULT_MPFB_MORPHS), ...patch.morphs })
            : this.life.avatar.morphs || { ...DEFAULT_MPFB_MORPHS },
      },
      interests:
        patch.interests !== undefined ? sanitizeInterests(patch.interests) : this.life.interests,
      updatedAt: now,
    };
    this.persistLocal();
    this.emit();

    // Keep optimistic edits responsive while committing them in click order.
    const token = this.authToken;
    const revision = ++this.profileRevision;
    if (token) {
      this.profileQueue = this.profileQueue.then(async () => {
        if (token !== this.authToken) return;
        const res = await fetch(`${getApiBase()}/api/life/profile`, {
          method: 'PATCH',
          headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
          body: JSON.stringify(patch),
        });
        if (!res.ok) return;
        const data = (await res.json()) as { life?: PlayerLifeState };
        if (data.life && revision === this.profileRevision && token === this.authToken) {
          this.life = { ...data.life, photosCount: this.photos.length };
          this.persistLocal();
          this.emit();
        }
      }).catch(() => { /* Keep the optimistic local edit when offline. */ });
      await this.profileQueue;
    }

    return this.getState();
  }

  async savePhoto(input: CreatePhotoInput): Promise<{ photo: PlayerPhotoRecord; life: PlayerLifeState }> {
    if (this.authToken) {
      try {
        const res = await fetch(`${getApiBase()}/api/life/photos`, {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            Authorization: `Bearer ${this.authToken}`,
          },
          body: JSON.stringify(input),
        });
        if (res.ok) {
          const data = (await res.json()) as {
            photo: PlayerPhotoRecord;
            life: PlayerLifeState;
          };
          this.photos = [data.photo, ...this.photos].slice(0, MAX_PLAYER_PHOTOS);
          this.life = { ...data.life, photosCount: this.photos.length };
          this.persistLocal();
          this.emit();
          return { photo: data.photo, life: this.life };
        }
      } catch {
        // Fall through to local offline save
      }
    }

    const now = new Date().toISOString();
    const title =
      (input.title || '').trim().slice(0, 40) ||
      (input.districtName ? `${input.cityName} · ${input.districtName}` : input.cityName);
    const photo: PlayerPhotoRecord = {
      photoId: `local_${Date.now().toString(36)}`,
      playerId: this.life.playerId,
      title,
      regionId: input.regionId,
      cityName: input.cityName,
      districtName: input.districtName,
      lon: input.lon,
      lat: input.lat,
      takenAt: now,
      dataUrl: input.dataUrl,
    };

    this.photos = [photo, ...this.photos].slice(0, MAX_PLAYER_PHOTOS);
    const nextPhotoXp = this.life.skills.photography.xp + PHOTO_REWARD_XP + (activeBuff(this.life.buffs,'mood')?2:0);
    this.life = {
      ...this.life,
      coins: this.life.coins + PHOTO_REWARD_COINS,
      skills: {
        ...this.life.skills,
        photography: {
          xp: nextPhotoXp,
          level: xpToSkillLevel(nextPhotoXp),
        },
      },
      transactions: [
        {
          id: `tx_${Date.now().toString(36)}`,
          amount: PHOTO_REWARD_COINS,
          reason: `街景留影 · ${title}`,
          createdAt: now,
        },
        ...this.life.transactions,
      ].slice(0, 30),
      photosCount: this.photos.length,
      updatedAt: now,
    };
    this.persistLocal();
    this.emit();
    return { photo, life: this.life };
  }

  async deletePhoto(photoId: string): Promise<void> {
    this.photos = this.photos.filter((p) => p.photoId !== photoId);
    this.life = { ...this.life, photosCount: this.photos.length };
    this.persistLocal();
    this.emit();

    if (this.authToken && !photoId.startsWith('local_')) {
      try {
        const res = await fetch(`${getApiBase()}/api/life/photos/${encodeURIComponent(photoId)}`, {
          method: 'DELETE',
          headers: { Authorization: `Bearer ${this.authToken}` },
        });
        if (res.ok) {
          const data = (await res.json()) as { life?: PlayerLifeState };
          if (data.life) {
            this.life = { ...data.life, photosCount: this.photos.length };
            this.persistLocal();
            this.emit();
          }
        }
      } catch {
        // Keep local deletion
      }
    }
  }

  private using=false;
  async useFood(itemId:string){
    if(this.using)return '正在使用物品';
    if(!this.authToken)return '联网后才能消耗存档物品';
    this.using=true;
    try{
      const res=await fetch(getApiBase()+'/api/life/inventory/use',{
        method:'POST',headers:{'Content-Type':'application/json',Authorization:'Bearer '+this.authToken},
        body:JSON.stringify({itemId}),
      });
      const data=await res.json() as {life?:PlayerLifeState;message?:string};
      if(!res.ok||!data.life)return data.message||'物品暂不可用';
      if(data.life.playerId!==this.life.playerId)return '玩家身份已变化';
      this.life={...this.life,inventory:data.life.inventory,buffs:data.life.buffs,updatedAt:data.life.updatedAt};
      this.persistLocal();this.emit();return '';
    }catch{return '未能确认使用结果，请重连后核对背包';}
    finally{this.using=false;}
  }

  async toggleInventoryEquip(itemId: string): Promise<PlayerLifeState> {
    this.life = {
      ...this.life,
      inventory: this.life.inventory.map((item) =>
        item.id === itemId ? { ...item, equipped: !item.equipped } : item
      ),
      updatedAt: new Date().toISOString(),
    };
    this.persistLocal();
    this.emit();

    if (this.authToken) {
      try {
        const res = await fetch(`${getApiBase()}/api/life/inventory/toggle`, {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            Authorization: `Bearer ${this.authToken}`,
          },
          body: JSON.stringify({ itemId }),
        });
        if (res.ok) {
          const data = (await res.json()) as { life?: PlayerLifeState };
          if (data.life) {
            this.life = { ...data.life, photosCount: this.photos.length };
            this.persistLocal();
            this.emit();
          }
        }
      } catch {
        // Keep optimistic local toggle
      }
    }
    return this.getState();
  }
}
