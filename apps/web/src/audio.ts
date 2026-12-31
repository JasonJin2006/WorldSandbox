/**
 * WorldSandbox Dual-Mode Audio Manager.
 *
 * 1. Out-of-game (`mode = 'menu'`): plays the main title theme (`/audio/sunlit_canals.mp3`,
 *    with a warm Web Audio felt-chord fallback if unavailable) and fades out smoothly
 *    when entering the 3D world.
 * 2. In-game (`mode = 'world'`): stays quiet by default so the player controls their own
 *    soundtrack via the Virtual Phone Music Library (`MUSIC_LIBRARY_TRACKS`).
 *    Tracks point to `/audio/library/<id>.(mp3|wav|ogg)` (plus the built-in theme),
 *    so AI-generated tracks dropped into `apps/web/public/audio/library/` unlock automatically.
 */

export type AudioMode = 'menu' | 'world';
export type AudioSceneId = 'title' | 'nl-amsterdam' | 'cn-bj-tsinghua' | 'cn-hk-mongkok' | 'world';
export type PlayMode = 'list' | 'single' | 'shuffle';

export interface MusicTrack {
  id: string;
  title: string;
  artist: string;
  cityTag: string;
  mood: string;
  coverGradient: string;
  coverImage?: string;
  candidates: string[];
  /** Suggested target filename inside `apps/web/public/audio/library/` for AI-generated audio */
  targetFile: string;
}

export interface MusicPlayerState {
  mode: AudioMode;
  enabled: boolean;
  volume: number;
  playMode: PlayMode;
  currentTrackId: string | null;
  playing: boolean;
  currentTime: number;
  duration: number;
  probed: boolean;
  availability: Record<string, boolean>;
}

interface StoredAudioPrefs {
  enabled: boolean;
  volume: number;
  playMode?: PlayMode;
  lastTrackId?: string | null;
}

const AUDIO_STORAGE_KEY = 'ws-audio-v1';

const MENU_TRACK_CANDIDATES = [
  '/audio/sunlit_canals.mp3',
  '/audio/sunlit_canals.mp4',
  '/audio/main.mp3',
];

export const MUSIC_LIBRARY_TRACKS: MusicTrack[] = [
  {
    id: 'sunlit_canals',
    title: '晴日运河',
    artist: 'WorldSandbox Theme',
    cityTag: '阿姆斯特丹',
    mood: '舒缓钢琴',
    coverGradient: 'linear-gradient(135deg, #2b4c5e 0%, #6c9a8b 100%)',
    coverImage: '/images/amsterdam-card.jpg',
    candidates: ['/audio/sunlit_canals.mp3', '/audio/sunlit_canals.mp4'],
    targetFile: 'sunlit_canals.mp3',
  },
  {
    id: 'amsterdam_canal_lofi',
    title: '运河午后',
    artist: 'Canal Lo-Fi',
    cityTag: '阿姆斯特丹',
    mood: '慵懒节拍',
    coverGradient: 'linear-gradient(135deg, #8c5a3c 0%, #d4a373 100%)',
    coverImage: '/audio/library/covers/amsterdam_canal_lofi.jpg',
    candidates: [
      '/audio/library/amsterdam_canal_lofi.mp3',
      '/audio/library/amsterdam_canal_lofi.mp4',
      '/audio/library/amsterdam_canal_lofi.wav',
      '/audio/library/amsterdam_canal_lofi.ogg',
    ],
    targetFile: 'library/amsterdam_canal_lofi.mp4',
  },
  {
    id: 'tsinghua_ginkgo_piano',
    title: '银杏与二校门',
    artist: 'Tsinghua Courtyard',
    cityTag: '清华园',
    mood: '学院轻音乐',
    coverGradient: 'linear-gradient(135deg, #5e3a5c 0%, #c89f5d 100%)',
    coverImage: '/audio/library/covers/tsinghua_ginkgo_piano.jpg',
    candidates: [
      '/audio/library/tsinghua_ginkgo_piano.mp3',
      '/audio/library/tsinghua_ginkgo_piano.mp4',
      '/audio/library/tsinghua_ginkgo_piano.wav',
      '/audio/library/tsinghua_ginkgo_piano.ogg',
    ],
    targetFile: 'library/tsinghua_ginkgo_piano.mp4',
  },
  {
    id: 'mongkok_neon_citypop',
    title: '旺角霓虹夜',
    artist: 'Kowloon Tape',
    cityTag: '香港旺角',
    mood: '复古城市流行',
    coverGradient: 'linear-gradient(135deg, #2c244c 0%, #c94b76 100%)',
    coverImage: '/audio/library/covers/mongkok_neon_citypop.jpg',
    candidates: [
      '/audio/library/mongkok_neon_citypop.mp3',
      '/audio/library/mongkok_neon_citypop.mp4',
      '/audio/library/mongkok_neon_citypop.wav',
      '/audio/library/mongkok_neon_citypop.ogg',
    ],
    targetFile: 'library/mongkok_neon_citypop.mp4',
  },
  {
    id: 'midnight_rain_jazz',
    title: '雨夜咖啡馆',
    artist: 'Late Night Trio',
    cityTag: '漫游',
    mood: '爵士微醺',
    coverGradient: 'linear-gradient(135deg, #1f2a38 0%, #4d6278 100%)',
    coverImage: '/audio/library/covers/midnight_rain_jazz.jpg',
    candidates: [
      '/audio/library/midnight_rain_jazz.mp3',
      '/audio/library/midnight_rain_jazz.mp4',
      '/audio/library/midnight_rain_jazz.wav',
      '/audio/library/midnight_rain_jazz.ogg',
    ],
    targetFile: 'library/midnight_rain_jazz.mp4',
  },
  {
    id: 'morning_walk_acoustic',
    title: '清晨漫步',
    artist: 'Daylight Folk',
    cityTag: '漫游',
    mood: '清新木吉他',
    coverGradient: 'linear-gradient(135deg, #3c6e5c 0%, #a3b899 100%)',
    coverImage: '/audio/library/covers/morning_walk_acoustic.jpg',
    candidates: [
      '/audio/library/morning_walk_acoustic.mp3',
      '/audio/library/morning_walk_acoustic.mp4',
      '/audio/library/morning_walk_acoustic.wav',
      '/audio/library/morning_walk_acoustic.ogg',
    ],
    targetFile: 'library/morning_walk_acoustic.mp4',
  },
];

// Warm sunlit chord progression (Hz): Fmaj9 -> Cmaj9 -> Dm9 -> Bbmaj7
const AMBIENT_CHORDS: number[][] = [
  [174.61, 220.0, 261.63, 329.63, 392.0],
  [130.81, 196.0, 246.94, 293.66, 329.63],
  [146.83, 220.0, 261.63, 329.63, 349.23],
  [116.54, 174.61, 220.0, 261.63, 293.66],
];

export class WorldAudioManager {
  private mode: AudioMode = 'menu';
  private enabled = true;
  private volume = 0.45;
  private ducked = false;
  private unlocked = false;
  private currentScene: AudioSceneId = 'title';

  // Menu BGM audio element
  private menuAudio: HTMLAudioElement | null = null;
  private menuFadeTimer = 0;

  // In-game phone music player element
  private playerAudio: HTMLAudioElement | null = null;
  private playMode: PlayMode = 'list';
  private currentTrackId: string | null = 'sunlit_canals';
  private playing = false;
  private currentTime = 0;
  private duration = 0;
  private lastTimeEmit = 0;
  private playerFadeTimer = 0;

  // Library availability probe
  private probed = false;
  private probingPromise: Promise<void> | null = null;
  private availabilityCache = new Map<string, boolean>();
  private trackResolvedUrl = new Map<string, string | null>();
  private availability: Record<string, boolean> = {};

  // Web Audio generative fallback (used only for menu if menu mp3 is missing)
  private ctx: AudioContext | null = null;
  private synthMaster: GainNode | null = null;
  private synthTimer = 0;
  private chordIdx = 0;
  private synthRunning = false;

  private listeners = new Set<() => void>();

  constructor() {
    this.loadPrefs();
    this.bindAutoplayUnlock();
    void this.probeLibrary();
  }

  private loadPrefs() {
    try {
      const raw = localStorage.getItem(AUDIO_STORAGE_KEY);
      if (!raw) return;
      const parsed = JSON.parse(raw) as Partial<StoredAudioPrefs>;
      if (typeof parsed.enabled === 'boolean') this.enabled = parsed.enabled;
      if (typeof parsed.volume === 'number' && Number.isFinite(parsed.volume)) {
        this.volume = Math.max(0, Math.min(1, parsed.volume));
      }
      if (parsed.playMode === 'list' || parsed.playMode === 'single' || parsed.playMode === 'shuffle') {
        this.playMode = parsed.playMode;
      }
      if (
        typeof parsed.lastTrackId === 'string' &&
        MUSIC_LIBRARY_TRACKS.some((t) => t.id === parsed.lastTrackId)
      ) {
        this.currentTrackId = parsed.lastTrackId;
      }
    } catch {
      // ignore invalid storage
    }
  }

  private savePrefs() {
    try {
      localStorage.setItem(
        AUDIO_STORAGE_KEY,
        JSON.stringify({
          enabled: this.enabled,
          volume: this.volume,
          playMode: this.playMode,
          lastTrackId: this.currentTrackId,
        })
      );
    } catch {
      // ignore quota error
    }
  }

  subscribe(fn: () => void): () => void {
    this.listeners.add(fn);
    return () => this.listeners.delete(fn);
  }

  private emit() {
    this.listeners.forEach((fn) => fn());
  }

  getMode(): AudioMode {
    return this.mode;
  }

  isEnabled(): boolean {
    return this.enabled;
  }

  getVolume(): number {
    return this.volume;
  }

  getTracks(): MusicTrack[] {
    return MUSIC_LIBRARY_TRACKS;
  }

  getTrackById(id: string | null): MusicTrack | null {
    if (!id) return null;
    return MUSIC_LIBRARY_TRACKS.find((t) => t.id === id) || null;
  }

  getPlayerState(): MusicPlayerState {
    return {
      mode: this.mode,
      enabled: this.enabled,
      volume: this.volume,
      playMode: this.playMode,
      currentTrackId: this.currentTrackId,
      playing: this.playing,
      currentTime: this.currentTime,
      duration: this.duration,
      probed: this.probed,
      availability: { ...this.availability },
    };
  }

  private effectiveVolume(): number {
    if (!this.enabled) return 0;
    return this.volume * (this.ducked ? 0.55 : 1);
  }

  /**
   * Switch between out-of-game menu theme ('menu') and in-game phone music library ('world').
   */
  setMode(next: AudioMode) {
    if (this.mode === next) return;
    this.mode = next;
    if (next === 'world') {
      // Fade out title screen BGM cleanly; in-game music is controlled via the phone player
      this.fadeOutMenuAudio(650);
      this.stopSynthFallback();
    } else {
      // Returning to title/menu: pause phone music and resume menu theme
      this.pausePlayer();
      if (this.unlocked && this.enabled) {
        void this.playMenuTheme();
      }
    }
    this.emit();
  }

  setEnabled(next: boolean) {
    this.enabled = next;
    this.savePrefs();
    if (!next) {
      this.fadeOutMenuAudio(360);
      this.stopSynthFallback();
      if (this.playerAudio) {
        this.playerAudio.volume = 0;
      }
    } else {
      if (this.mode === 'menu' && this.unlocked) {
        void this.playMenuTheme();
      } else if (this.mode === 'world' && this.playerAudio && this.playing) {
        this.applyVolumeSmooth();
      }
    }
    this.emit();
  }

  toggleEnabled(): boolean {
    this.setEnabled(!this.enabled);
    return this.enabled;
  }

  setVolume(v: number) {
    this.volume = Math.max(0, Math.min(1, v));
    this.savePrefs();
    this.applyVolumeImmediate();
    this.emit();
  }

  setDucked(ducked: boolean) {
    if (this.ducked === ducked) return;
    this.ducked = ducked;
    this.applyVolumeSmooth();
  }

  /** Kept for scene context tracking (no longer forces global BGM while in-world). */
  setScene(scene: string) {
    const mapped: AudioSceneId =
      scene === 'nl-amsterdam' || scene === 'cn-bj-tsinghua' || scene === 'cn-hk-mongkok' || scene === 'title'
        ? scene
        : 'world';
    this.currentScene = mapped;
    if (mapped === 'title' && this.mode !== 'menu') {
      this.setMode('menu');
    }
  }

  getCurrentScene(): AudioSceneId {
    return this.currentScene;
  }

  private bindAutoplayUnlock() {
    const unlock = () => {
      if (this.unlocked) return;
      this.unlocked = true;
      window.removeEventListener('pointerdown', unlock, true);
      window.removeEventListener('touchend', unlock, true);
      window.removeEventListener('keydown', unlock, true);
      if (this.enabled && this.mode === 'menu') {
        void this.playMenuTheme();
      }
    };
    window.addEventListener('pointerdown', unlock, true);
    window.addEventListener('touchend', unlock, true);
    window.addEventListener('keydown', unlock, true);

    let pausedForHidden: HTMLAudioElement | null = null;
    document.addEventListener('visibilitychange', () => {
      if (document.hidden) {
        const cur = this.mode === 'menu' ? this.menuAudio : this.playerAudio;
        if (cur && !cur.paused) {
          pausedForHidden = cur;
          cur.pause();
        }
      } else if (pausedForHidden && this.unlocked && this.enabled) {
        const target = pausedForHidden;
        pausedForHidden = null;
        target.play().catch(() => {});
      }
    });
  }

  private async checkUrlAvailable(url: string): Promise<boolean> {
    if (this.availabilityCache.has(url)) return this.availabilityCache.get(url)!;
    try {
      const res = await fetch(url, { method: 'HEAD' });
      const ct = (res.headers.get('content-type') || '').toLowerCase();
      const ok = res.ok && !ct.includes('text/html');
      this.availabilityCache.set(url, ok);
      return ok;
    } catch {
      this.availabilityCache.set(url, false);
      return false;
    }
  }

  async probeLibrary(force = false): Promise<void> {
    if (this.probed && !force) return;
    if (this.probingPromise && !force) return this.probingPromise;

    if (force) {
      this.availabilityCache.clear();
      this.trackResolvedUrl.clear();
    }

    const run = async () => {
      await Promise.all(
        MUSIC_LIBRARY_TRACKS.map(async (track) => {
          let found: string | null = null;
          for (const url of track.candidates) {
            if (await this.checkUrlAvailable(url)) {
              found = url;
              break;
            }
          }
          this.trackResolvedUrl.set(track.id, found);
          this.availability[track.id] = Boolean(found);
        })
      );
      this.probed = true;
      this.probingPromise = null;
      this.emit();
    };

    this.probingPromise = run();
    return this.probingPromise;
  }

  isTrackAvailable(trackId: string): boolean {
    return Boolean(this.availability[trackId]);
  }

  // ---------- In-Game Phone Music Player ----------

  private ensurePlayerAudio(): HTMLAudioElement {
    if (this.playerAudio) return this.playerAudio;
    const audio = new Audio();
    audio.preload = 'metadata';

    audio.addEventListener('loadedmetadata', () => {
      if (Number.isFinite(audio.duration)) {
        this.duration = audio.duration;
        this.emit();
      }
    });

    audio.addEventListener('timeupdate', () => {
      this.currentTime = audio.currentTime || 0;
      if (Number.isFinite(audio.duration)) this.duration = audio.duration;
      const now = performance.now();
      if (now - this.lastTimeEmit >= 250) {
        this.lastTimeEmit = now;
        this.emit();
      }
    });

    audio.addEventListener('ended', () => {
      this.playing = false;
      this.currentTime = 0;
      if (this.playMode === 'single' && this.currentTrackId) {
        void this.playTrack(this.currentTrackId);
      } else {
        void this.nextTrack();
      }
    });

    audio.addEventListener('pause', () => {
      if (this.playing) {
        this.playing = false;
        this.emit();
      }
    });

    audio.addEventListener('play', () => {
      if (!this.playing) {
        this.playing = true;
        this.emit();
      }
    });

    this.playerAudio = audio;
    return audio;
  }

  async playTrack(trackId: string): Promise<boolean> {
    if (!this.probed) await this.probeLibrary();
    const track = this.getTrackById(trackId);
    if (!track) return false;

    const url = this.trackResolvedUrl.get(track.id) || null;
    if (!url) return false;

    // If user explicitly plays music on the phone, ensure master audio isn't muted
    if (!this.enabled) {
      this.enabled = true;
      this.savePrefs();
    }

    // Ensure menu theme is stopped so two songs never overlap
    this.fadeOutMenuAudio(300);
    this.stopSynthFallback();

    const audio = this.ensurePlayerAudio();
    const sameTrack = this.currentTrackId === track.id && audio.src.endsWith(url);
    this.currentTrackId = track.id;
    this.savePrefs();

    if (!sameTrack) {
      audio.src = url;
      audio.currentTime = 0;
      this.currentTime = 0;
      this.duration = 0;
    }

    audio.volume = this.effectiveVolume();
    try {
      await audio.play();
      this.playing = true;
      this.emit();
      return true;
    } catch {
      this.playing = false;
      this.emit();
      return false;
    }
  }

  async togglePlayPause(): Promise<boolean> {
    if (!this.probed) await this.probeLibrary();
    if (this.playing && this.playerAudio) {
      this.playerAudio.pause();
      this.playing = false;
      this.emit();
      return false;
    }

    // Resume current track if loaded and available
    if (this.currentTrackId && this.isTrackAvailable(this.currentTrackId)) {
      return this.playTrack(this.currentTrackId);
    }

    // Otherwise pick first available track
    const first = MUSIC_LIBRARY_TRACKS.find((t) => this.isTrackAvailable(t.id));
    if (!first) return false;
    return this.playTrack(first.id);
  }

  pausePlayer() {
    if (this.playerAudio && !this.playerAudio.paused) {
      this.playerAudio.pause();
    }
    if (this.playing) {
      this.playing = false;
      this.emit();
    }
  }

  stopPlayer() {
    if (this.playerAudio) {
      this.playerAudio.pause();
      this.playerAudio.currentTime = 0;
    }
    this.playing = false;
    this.currentTime = 0;
    this.emit();
  }

  async nextTrack(): Promise<boolean> {
    if (!this.probed) await this.probeLibrary();
    const available = MUSIC_LIBRARY_TRACKS.filter((t) => this.isTrackAvailable(t.id));
    if (available.length === 0) return false;

    if (this.playMode === 'shuffle' && available.length > 1) {
      const pool = available.filter((t) => t.id !== this.currentTrackId);
      const pick = pool[Math.floor(Math.random() * pool.length)];
      return this.playTrack(pick.id);
    }

    const idx = available.findIndex((t) => t.id === this.currentTrackId);
    const next = available[(idx + 1) % available.length];
    return this.playTrack(next.id);
  }

  async prevTrack(): Promise<boolean> {
    if (!this.probed) await this.probeLibrary();
    const available = MUSIC_LIBRARY_TRACKS.filter((t) => this.isTrackAvailable(t.id));
    if (available.length === 0) return false;

    // If more than 3s into the song, restart current track first
    if (this.playerAudio && this.playerAudio.currentTime > 3) {
      this.playerAudio.currentTime = 0;
      this.currentTime = 0;
      this.emit();
      return true;
    }

    const idx = available.findIndex((t) => t.id === this.currentTrackId);
    const prev = available[(idx - 1 + available.length) % available.length];
    return this.playTrack(prev.id);
  }

  seek(ratio: number) {
    if (!this.playerAudio || !Number.isFinite(this.duration) || this.duration <= 0) return;
    const clamped = Math.max(0, Math.min(1, ratio));
    const target = clamped * this.duration;
    this.playerAudio.currentTime = target;
    this.currentTime = target;
    this.emit();
  }

  cyclePlayMode(): PlayMode {
    const order: PlayMode[] = ['list', 'single', 'shuffle'];
    const idx = order.indexOf(this.playMode);
    this.playMode = order[(idx + 1) % order.length];
    this.savePrefs();
    this.emit();
    return this.playMode;
  }

  // ---------- Out-of-Game Menu Theme ----------

  private async resolveMenuTrack(): Promise<string | null> {
    for (const url of MENU_TRACK_CANDIDATES) {
      if (await this.checkUrlAvailable(url)) return url;
    }
    return null;
  }

  private async playMenuTheme() {
    if (!this.enabled || this.mode !== 'menu') return;
    const url = await this.resolveMenuTrack();
    if (!this.enabled || this.mode !== 'menu') return;

    if (!url) {
      this.fadeOutMenuAudio(300);
      this.startSynthFallback();
      return;
    }

    if (this.menuAudio) {
      if (this.menuAudio.paused) {
        void this.menuAudio.play().catch(() => {});
      }
      this.applyVolumeSmooth();
      return;
    }

    this.stopSynthFallback();
    const next = new Audio(url);
    next.loop = true;
    next.preload = 'auto';
    next.volume = 0;

    try {
      await next.play();
    } catch {
      this.startSynthFallback();
      return;
    }

    // Re-check in case user clicked "Enter World" while awaiting play()
    if (this.mode !== 'menu' || !this.enabled) {
      next.pause();
      next.src = '';
      return;
    }

    this.menuAudio = next;
    this.fadeInAudio(next, 900);
  }

  private fadeInAudio(audio: HTMLAudioElement, durationMs: number) {
    if (this.menuFadeTimer) window.clearInterval(this.menuFadeTimer);
    const start = performance.now();
    this.menuFadeTimer = window.setInterval(() => {
      if (audio !== this.menuAudio) {
        window.clearInterval(this.menuFadeTimer);
        this.menuFadeTimer = 0;
        return;
      }
      const t = Math.min(1, (performance.now() - start) / durationMs);
      audio.volume = Math.max(0, Math.min(1, this.effectiveVolume() * t));
      if (t >= 1) {
        window.clearInterval(this.menuFadeTimer);
        this.menuFadeTimer = 0;
      }
    }, 32);
  }

  private fadeOutMenuAudio(durationMs = 480) {
    if (this.menuFadeTimer) {
      window.clearInterval(this.menuFadeTimer);
      this.menuFadeTimer = 0;
    }
    if (!this.menuAudio) return;
    const audio = this.menuAudio;
    this.menuAudio = null;
    const startVol = audio.volume;
    const start = performance.now();
    const id = window.setInterval(() => {
      const t = Math.min(1, (performance.now() - start) / durationMs);
      audio.volume = Math.max(0, startVol * (1 - t));
      if (t >= 1) {
        window.clearInterval(id);
        audio.pause();
        audio.src = '';
      }
    }, 28);
  }

  private applyVolumeImmediate() {
    const vol = this.effectiveVolume();
    if (this.menuAudio) this.menuAudio.volume = vol;
    if (this.playerAudio) this.playerAudio.volume = vol;
    if (this.synthMaster && this.ctx) {
      this.synthMaster.gain.setTargetAtTime(vol * 0.16, this.ctx.currentTime, 0.08);
    }
  }

  private applyVolumeSmooth() {
    const vol = this.effectiveVolume();
    if (this.synthMaster && this.ctx) {
      this.synthMaster.gain.setTargetAtTime(vol * 0.16, this.ctx.currentTime, 0.22);
    }
    const targetAudio = this.mode === 'menu' ? this.menuAudio : this.playerAudio;
    if (!targetAudio) return;
    const startVol = targetAudio.volume;
    const start = performance.now();
    if (this.playerFadeTimer) window.clearInterval(this.playerFadeTimer);
    this.playerFadeTimer = window.setInterval(() => {
      const t = Math.min(1, (performance.now() - start) / 360);
      targetAudio.volume = Math.max(0, Math.min(1, startVol + (vol - startVol) * t));
      if (t >= 1) {
        window.clearInterval(this.playerFadeTimer);
        this.playerFadeTimer = 0;
      }
    }, 28);
  }

  private startSynthFallback() {
    if (this.synthRunning || !this.enabled || this.mode !== 'menu') return;
    const AudioCtx =
      window.AudioContext ||
      (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
    if (!AudioCtx) return;

    if (!this.ctx) {
      this.ctx = new AudioCtx();
      this.synthMaster = this.ctx.createGain();
      this.synthMaster.gain.value = 0.0001;
      const filter = this.ctx.createBiquadFilter();
      filter.type = 'lowpass';
      filter.frequency.value = 920;
      this.synthMaster.connect(filter);
      filter.connect(this.ctx.destination);
    }
    if (this.ctx.state === 'suspended') {
      void this.ctx.resume();
    }

    this.synthRunning = true;
    this.synthMaster!.gain.setTargetAtTime(this.effectiveVolume() * 0.16, this.ctx.currentTime, 0.6);

    const playChord = () => {
      if (!this.synthRunning || !this.ctx || !this.synthMaster) return;
      const notes = AMBIENT_CHORDS[this.chordIdx % AMBIENT_CHORDS.length];
      this.chordIdx++;
      const now = this.ctx.currentTime;
      const dur = 6.2;

      notes.forEach((freq, i) => {
        const osc = this.ctx!.createOscillator();
        const g = this.ctx!.createGain();
        osc.type = i === 0 ? 'sine' : 'triangle';
        osc.frequency.value = freq;
        osc.detune.value = (i - 2) * 3.5;

        const peak = i === 0 ? 0.24 : 0.13;
        g.gain.setValueAtTime(0.0001, now);
        g.gain.linearRampToValueAtTime(peak, now + 1.4);
        g.gain.exponentialRampToValueAtTime(0.0008, now + dur);

        osc.connect(g);
        g.connect(this.synthMaster!);
        osc.start(now + i * 0.08);
        osc.stop(now + dur + 0.1);
      });
    };

    playChord();
    this.synthTimer = window.setInterval(playChord, 5400);
  }

  private stopSynthFallback() {
    if (!this.synthRunning) return;
    this.synthRunning = false;
    if (this.synthTimer) {
      window.clearInterval(this.synthTimer);
      this.synthTimer = 0;
    }
    if (this.synthMaster && this.ctx) {
      this.synthMaster.gain.setTargetAtTime(0.0001, this.ctx.currentTime, 0.25);
    }
  }
}
