import {
  arbitrateNpcInteraction,
  buildSlotKey,
  createDefaultRelationship,
  evaluateResidentState,
  getPublicEventsByRegion,
  relationshipQualitativeLabel,
  type NpcCommitmentRecord,
  type NpcInteractAction,
  type NpcInteractRequest,
  type NpcInteractResponse,
  type NpcRelationshipRecord,
  type ResidentProfile,
} from '@worldsandbox/world-schema';
import { getApiBase } from './config';
import { getAuthHeaders } from './auth';

export interface ByokSessionConfig {
  enabled: boolean;
  baseUrl: string;
  model: string;
  apiKey: string;
  maxCalls: number;
  usedCalls: number;
}

interface SessionChatTurn {
  speaker: 'player' | 'npc' | 'system';
  text: string;
  viaByok?: boolean;
}

interface CachedResidentContext {
  relationLabel: string;
  impressionSummary: string;
  notableMemories: string[];
  ownCommitments: NpcCommitmentRecord[];
  busySlotKeys: string[];
}

const BYOK_SESSION_KEY = 'ws-npc-byok-session-v1';

/**
 * Loads BYOK settings strictly from sessionStorage (NEVER localStorage or server DB).
 */
function loadByokFromSession(): ByokSessionConfig {
  try {
    const raw = sessionStorage.getItem(BYOK_SESSION_KEY);
    if (raw) {
      const p = JSON.parse(raw);
      return {
        enabled: Boolean(p.enabled),
        baseUrl: typeof p.baseUrl === 'string' && p.baseUrl ? p.baseUrl : 'https://api.openai.com/v1',
        model: typeof p.model === 'string' && p.model ? p.model : 'gpt-4o-mini',
        apiKey: typeof p.apiKey === 'string' ? p.apiKey : '',
        maxCalls: typeof p.maxCalls === 'number' && p.maxCalls > 0 ? Math.min(100, p.maxCalls) : 20,
        usedCalls: typeof p.usedCalls === 'number' && p.usedCalls >= 0 ? p.usedCalls : 0,
      };
    }
  } catch {
    // ignore
  }
  return {
    enabled: false,
    baseUrl: 'https://api.openai.com/v1',
    model: 'gpt-4o-mini',
    apiKey: '',
    maxCalls: 20,
    usedCalls: 0,
  };
}

function saveByokToSession(cfg: ByokSessionConfig) {
  try {
    sessionStorage.setItem(BYOK_SESSION_KEY, JSON.stringify(cfg));
  } catch {
    // ignore
  }
}

export class NpcUIController {
  private readonly root: HTMLElement;
  private activeResident: ResidentProfile | null = null;
  private byok: ByokSessionConfig = loadByokFromSession();
  private byokDrawerOpen = false;
  private busyRequest = false;

  /** Short-term live chat stays strictly in session memory (design/NPC.md). */
  private transcripts = new Map<string, SessionChatTurn[]>();
  /** Per-resident fetched context from server (or local fallback). */
  private contexts = new Map<string, CachedResidentContext>();
  /** Offline-only local fallback relationships & commitments when server is unreachable. */
  private offlineRels = new Map<string, NpcRelationshipRecord>();
  private offlineCommitments = new Map<string, NpcCommitmentRecord[]>();

  constructor(
    container: HTMLElement,
    private readonly opts: {
      getPlayerId: () => string;
      getNowMs: () => number;
      onNpcSpeak: (residentId: string, text: string) => void;
      onOpenChange: (residentId: string | null) => void;
    },
  ) {
    this.root = container;
    this.root.hidden = true;
    this.renderShell();
    this.bindEvents();
  }

  isOpen(): boolean {
    return !this.root.hidden && this.activeResident !== null;
  }

  async open(resident: ResidentProfile) {
    this.activeResident = resident;
    this.root.hidden = false;
    this.opts.onOpenChange(resident.id);
    this.renderContent();
    await this.refreshResidentContext(resident);
    const turns = this.transcripts.get(resident.id);
    if (!turns || turns.length === 0) {
      await this.sendAction('greet');
    }
  }

  close() {
    this.activeResident = null;
    this.root.hidden = true;
    this.opts.onOpenChange(null);
  }

  private renderShell() {
    this.root.innerHTML = `
      <div class="npc-sheet" role="dialog" aria-label="居民对话">
        <header class="npc-head">
          <div class="npc-id-block">
            <div class="npc-title-row">
              <strong id="npcSheetName"></strong>
              <span class="npc-sheet-badge">居民 · NPC</span>
              <span id="npcSheetRelation" class="npc-rel-label"></span>
            </div>
            <div id="npcSheetMeta" class="npc-meta"></div>
          </div>
          <div class="npc-head-actions">
            <button id="npcByokToggleBtn" class="npc-icon-btn" type="button" title="可选：自带 AI 模型增强">AI 模型</button>
            <button id="npcCloseBtn" class="npc-icon-btn" type="button" aria-label="关闭">✕</button>
          </div>
        </header>

        <section id="npcByokPanel" class="npc-byok-panel" hidden>
          <div class="npc-byok-head">
            <label class="npc-byok-switch">
              <input id="npcByokEnabled" type="checkbox" />
              <span>启用自带模型（BYOK）增强对话表达</span>
            </label>
            <span id="npcByokBudget" class="npc-byok-budget"></span>
          </div>
          <p class="npc-byok-note">
            不配置模型时，所有日程、问路、约见面与拒绝均原生可用。启用后仅在当前对话发送：该居民公开设定、本街区公共事件、你与该居民的私有印象摘要及当前一句对话。
            <b>API Key 仅保存在当前浏览器会话内存（sessionStorage），不写入本地存档也不上传至游戏服务器。</b>
          </p>
          <div class="npc-byok-grid">
            <label>Base URL<input id="npcByokBaseUrl" type="url" placeholder="https://api.openai.com/v1" /></label>
            <label>Model<input id="npcByokModel" type="text" placeholder="gpt-4o-mini" /></label>
            <label>API Key（仅会话保存）<input id="npcByokApiKey" type="password" autocomplete="off" placeholder="sk-..." /></label>
          </div>
          <div class="npc-byok-foot">
            <button id="npcByokClearKey" type="button" class="npc-mini-btn">清除 Key</button>
            <button id="npcByokSaveBtn" type="button" class="npc-mini-btn primary">保存本会话配置</button>
          </div>
        </section>

        <div id="npcCommitmentBar" class="npc-commit-bar" hidden></div>
        <div id="npcMemoryStrip" class="npc-memory-strip" hidden></div>

        <div id="npcTranscript" class="npc-transcript" aria-live="polite"></div>

        <div class="npc-quick-bar">
          <button type="button" data-npc-act="greet">打招呼</button>
          <button type="button" data-npc-act="directions">问路</button>
          <button type="button" data-npc-act="chat">聊近况</button>
          <button type="button" data-npc-act="invite">约 1 小时后见</button>
        </div>

        <form id="npcInputForm" class="npc-input-row">
          <input id="npcInputText" type="text" maxlength="200" placeholder="和这位居民说点什么…（按 Esc 离开）" autocomplete="off" />
          <button id="npcSendBtn" type="submit">发送</button>
        </form>
      </div>
    `;
  }

  private bindEvents() {
    this.root.querySelector('#npcCloseBtn')!.addEventListener('click', () => this.close());
    this.root.querySelector('#npcByokToggleBtn')!.addEventListener('click', () => {
      this.byokDrawerOpen = !this.byokDrawerOpen;
      (this.root.querySelector('#npcByokPanel') as HTMLElement).hidden = !this.byokDrawerOpen;
      this.syncByokInputs();
    });

    this.root.querySelector('#npcByokSaveBtn')!.addEventListener('click', () => {
      this.byok.enabled = (this.root.querySelector('#npcByokEnabled') as HTMLInputElement).checked;
      this.byok.baseUrl =
        (this.root.querySelector('#npcByokBaseUrl') as HTMLInputElement).value.trim() ||
        'https://api.openai.com/v1';
      this.byok.model =
        (this.root.querySelector('#npcByokModel') as HTMLInputElement).value.trim() ||
        'gpt-4o-mini';
      this.byok.apiKey = (this.root.querySelector('#npcByokApiKey') as HTMLInputElement).value.trim();
      saveByokToSession(this.byok);
      this.syncByokInputs();
      this.byokDrawerOpen = false;
      (this.root.querySelector('#npcByokPanel') as HTMLElement).hidden = true;
    });

    this.root.querySelector('#npcByokClearKey')!.addEventListener('click', () => {
      this.byok.apiKey = '';
      this.byok.enabled = false;
      saveByokToSession(this.byok);
      this.syncByokInputs();
    });

    this.root.querySelectorAll<HTMLButtonElement>('[data-npc-act]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const act = btn.dataset.npcAct as NpcInteractAction;
        if (act === 'invite') {
          const slot = buildSlotKey(this.opts.getNowMs(), 1);
          void this.sendAction('invite', undefined, slot.slotKey);
        } else {
          void this.sendAction(act);
        }
      });
    });

    const form = this.root.querySelector('#npcInputForm') as HTMLFormElement;
    const input = this.root.querySelector('#npcInputText') as HTMLInputElement;
    form.addEventListener('submit', (e) => {
      e.preventDefault();
      const text = input.value.trim();
      if (!text || this.busyRequest) return;
      input.value = '';
      void this.sendAction('free', text);
    });
  }

  private syncByokInputs() {
    (this.root.querySelector('#npcByokEnabled') as HTMLInputElement).checked = this.byok.enabled;
    (this.root.querySelector('#npcByokBaseUrl') as HTMLInputElement).value = this.byok.baseUrl;
    (this.root.querySelector('#npcByokModel') as HTMLInputElement).value = this.byok.model;
    (this.root.querySelector('#npcByokApiKey') as HTMLInputElement).value = this.byok.apiKey;
    const budgetEl = this.root.querySelector('#npcByokBudget') as HTMLElement;
    budgetEl.textContent = `本会话配额：${this.byok.usedCalls} / ${this.byok.maxCalls}`;
    const toggleBtn = this.root.querySelector('#npcByokToggleBtn') as HTMLButtonElement;
    toggleBtn.classList.toggle('active', this.byok.enabled && Boolean(this.byok.apiKey));
  }

  private async refreshResidentContext(resident: ResidentProfile) {
    const nowMs = this.opts.getNowMs();
    try {
      const res = await fetch(
        `${getApiBase()}/api/npc/residents?regionId=${encodeURIComponent(resident.regionId)}&nowMs=${nowMs}`,
        { headers: getAuthHeaders() },
      );
      if (res.ok) {
        const data = await res.json();
        const found = Array.isArray(data.residents)
          ? data.residents.find((r: any) => r.profile?.id === resident.id)
          : null;
        if (found) {
          this.contexts.set(resident.id, {
            relationLabel: found.relationLabel || '初见',
            impressionSummary: found.impressionSummary || '',
            notableMemories: Array.isArray(found.notableMemories) ? found.notableMemories : [],
            ownCommitments: Array.isArray(found.ownCommitments) ? found.ownCommitments : [],
            busySlotKeys: Array.isArray(found.busySlotKeys) ? found.busySlotKeys : [],
          });
          this.renderContent();
          return;
        }
      }
    } catch {
      // Fallback to local state when server is offline
    }
    if (!this.contexts.has(resident.id)) {
      const rel = this.getOfflineRel(resident.id, nowMs);
      this.contexts.set(resident.id, {
        relationLabel: relationshipQualitativeLabel(rel),
        impressionSummary: rel.impressionSummary,
        notableMemories: rel.notableMemories,
        ownCommitments: this.offlineCommitments.get(resident.id) || [],
        busySlotKeys: [],
      });
      this.renderContent();
    }
  }

  private getOfflineRel(residentId: string, nowMs: number): NpcRelationshipRecord {
    let rel = this.offlineRels.get(residentId);
    if (!rel) {
      rel = createDefaultRelationship(this.opts.getPlayerId() || 'local', residentId, nowMs);
      this.offlineRels.set(residentId, rel);
    }
    return rel;
  }

  private async tryByokDraft(
    resident: ResidentProfile,
    action: NpcInteractAction,
    userText: string,
  ): Promise<{ proposedReply?: string; proposedIntent?: NpcInteractAction; usedByok: boolean }> {
    if (!this.byok.enabled || !this.byok.apiKey || this.byok.usedCalls >= this.byok.maxCalls) {
      return { usedByok: false };
    }
    const ctx = this.contexts.get(resident.id);
    const runtime = evaluateResidentState(resident, this.opts.getNowMs());
    const events = getPublicEventsByRegion(resident.regionId);
    const sysPrompt = [
      `你是游戏世界中的本地居民「${resident.name}」（职业：${resident.role}，常在${resident.district}的${resident.workLabel}活动）。`,
      `性格特征：${resident.traits.join('、')}；说话风格：${resident.speechStyle}。`,
      `你此刻在「${runtime.placeLabel}」，状态：${runtime.busy ? '正在赶时间，可能婉拒闲聊' : '相对空闲'}。`,
      `本街区公共事件：${events.map((e) => `${e.title}（${e.summary}）`).join('；')}。`,
      ctx?.impressionSummary ? `你对眼前这位旅人的印象：${ctx.impressionSummary}。` : `你刚与这位旅人初见。`,
      `规则：只输出 JSON {"intent":"greet|directions|chat|invite|fulfill|cancel","reply":"1到2句自然口语回复"}。不要编造未确认的约定，不要提及任何其他玩家。`,
    ].join('\n');

    try {
      const endpoint = `${this.byok.baseUrl.replace(/\/+$/, '')}/chat/completions`;
      const resp = await fetch(endpoint, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${this.byok.apiKey}`,
        },
        body: JSON.stringify({
          model: this.byok.model,
          temperature: 0.7,
          max_tokens: 180,
          messages: [
            { role: 'system', content: sysPrompt },
            { role: 'user', content: userText || `动作：${action}` },
          ],
        }),
      });
      if (!resp.ok) return { usedByok: false };
      const data = await resp.json();
      const rawContent = String(data?.choices?.[0]?.message?.content || '').trim();
      if (!rawContent) return { usedByok: false };
      this.byok.usedCalls += 1;
      saveByokToSession(this.byok);
      this.syncByokInputs();

      const jsonMatch = rawContent.match(/\{[\s\S]*\}/);
      if (jsonMatch) {
        const parsed = JSON.parse(jsonMatch[0]);
        const validIntents: NpcInteractAction[] = ['greet', 'directions', 'chat', 'invite', 'fulfill', 'cancel'];
        const intent = validIntents.includes(parsed.intent) ? (parsed.intent as NpcInteractAction) : undefined;
        const reply = typeof parsed.reply === 'string' ? parsed.reply.trim() : undefined;
        return { proposedReply: reply, proposedIntent: intent, usedByok: Boolean(reply) };
      }
      return { proposedReply: rawContent.slice(0, 220), usedByok: true };
    } catch {
      // Automatic fallback to native replies on any BYOK error
      return { usedByok: false };
    }
  }

  private async sendAction(action: NpcInteractAction, text?: string, slotKey?: string) {
    const resident = this.activeResident;
    if (!resident || this.busyRequest) return;
    this.busyRequest = true;

    const turns = this.transcripts.get(resident.id) || [];
    if (text) {
      turns.push({ speaker: 'player', text });
    } else if (action !== 'greet') {
      const labelMap: Record<NpcInteractAction, string> = {
        greet: '打个招呼',
        directions: '请问这附近怎么走？',
        chat: '最近街上怎么样？',
        invite: '稍后有空碰个面吗？',
        fulfill: '我按约来见你了。',
        cancel: '不好意思，这次约定我先取消一下。',
        free: '',
      };
      if (labelMap[action]) turns.push({ speaker: 'player', text: labelMap[action] });
    }
    this.transcripts.set(resident.id, turns.slice(-24));
    this.renderContent();

    const nowMs = this.opts.getNowMs();
    const byokDraft = await this.tryByokDraft(resident, action, text || '');

    const payload: NpcInteractRequest = {
      residentId: resident.id,
      regionId: resident.regionId,
      action,
      text,
      slotKey,
      nowMs,
      proposedReply: byokDraft.proposedReply,
      proposedIntent: byokDraft.proposedIntent,
    };

    let response: NpcInteractResponse | null = null;
    try {
      const res = await fetch(`${getApiBase()}/api/npc/interact`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', ...getAuthHeaders() },
        body: JSON.stringify(payload),
      });
      if (res.ok) {
        response = (await res.json()) as NpcInteractResponse;
      }
    } catch {
      // Offline fallback below
    }

    if (!response) {
      const rel = this.getOfflineRel(resident.id, nowMs);
      const commits = this.offlineCommitments.get(resident.id) || [];
      const arb = arbitrateNpcInteraction({
        resident,
        state: evaluateResidentState(resident, nowMs),
        relationship: rel,
        playerCommitments: commits,
        allOccupiedSlotKeys: commits.filter((c) => c.status === 'pending').map((c) => c.slotKey),
        request: payload,
        nowMs,
      });
      this.offlineRels.set(resident.id, arb.nextRelationship);
      let nextCommits = [...commits];
      if (arb.createdCommitment) nextCommits = [arb.createdCommitment, ...nextCommits];
      if (arb.updatedCommitment) {
        nextCommits = nextCommits.map((c) => (c.id === arb.updatedCommitment!.id ? arb.updatedCommitment! : c));
      }
      this.offlineCommitments.set(resident.id, nextCommits);
      response = arb.response;
    }

    const updatedTurns = this.transcripts.get(resident.id) || [];
    updatedTurns.push({
      speaker: 'npc',
      text: response.reply,
      viaByok: byokDraft.usedByok && !response.refused,
    });
    this.transcripts.set(resident.id, updatedTurns.slice(-24));

    const prevCtx = this.contexts.get(resident.id) || {
      relationLabel: response.relationLabel,
      impressionSummary: '',
      notableMemories: [],
      ownCommitments: [],
      busySlotKeys: [],
    };
    prevCtx.relationLabel = response.relationLabel;
    prevCtx.busySlotKeys = response.busySlotKeys;
    if (response.commitment) {
      const idx = prevCtx.ownCommitments.findIndex((c) => c.id === response.commitment!.id);
      if (idx >= 0) prevCtx.ownCommitments[idx] = response.commitment;
      else prevCtx.ownCommitments.unshift(response.commitment);
    }
    this.contexts.set(resident.id, prevCtx);

    this.opts.onNpcSpeak(resident.id, response.reply);
    this.busyRequest = false;
    this.renderContent();
  }

  private renderContent() {
    const resident = this.activeResident;
    if (!resident) return;
    const runtime = evaluateResidentState(resident, this.opts.getNowMs());
    const ctx = this.contexts.get(resident.id);

    (this.root.querySelector('#npcSheetName') as HTMLElement).textContent = resident.name;
    (this.root.querySelector('#npcSheetRelation') as HTMLElement).textContent = ctx?.relationLabel || '初见';
    (this.root.querySelector('#npcSheetMeta') as HTMLElement).textContent =
      `${resident.role} · ${runtime.placeLabel} · ${runtime.busy ? '正在赶时间' : '有空聊聊'}`;

    this.syncByokInputs();

    // Commitment strip
    const commitBar = this.root.querySelector('#npcCommitmentBar') as HTMLElement;
    const pending = ctx?.ownCommitments.find((c) => c.status === 'pending');
    if (pending) {
      commitBar.hidden = false;
      commitBar.innerHTML = `
        <span>约定：<b>${pending.title}</b>（${pending.slotKey.slice(11, 16)}）</span>
        <div class="npc-commit-actions">
          <button type="button" class="npc-mini-btn primary" id="npcFulfillBtn">赴约</button>
          <button type="button" class="npc-mini-btn" id="npcCancelCommitBtn">取消</button>
        </div>
      `;
      commitBar.querySelector('#npcFulfillBtn')!.addEventListener('click', () => void this.sendAction('fulfill'));
      commitBar.querySelector('#npcCancelCommitBtn')!.addEventListener('click', () => void this.sendAction('cancel'));
    } else {
      commitBar.hidden = true;
    }

    // Notable memories strip (private to this player only)
    const memStrip = this.root.querySelector('#npcMemoryStrip') as HTMLElement;
    if (ctx?.notableMemories?.length) {
      memStrip.hidden = false;
      memStrip.textContent = `共同记忆：${ctx.notableMemories.slice(0, 3).join(' · ')}`;
    } else {
      memStrip.hidden = true;
    }

    // Session transcript
    const transcriptEl = this.root.querySelector('#npcTranscript') as HTMLElement;
    const turns = this.transcripts.get(resident.id) || [];
    transcriptEl.innerHTML = turns
      .map((t) => {
        const cls = t.speaker === 'player' ? 'player' : 'npc';
        const tag = t.viaByok ? '<span class="npc-byok-tag">BYOK</span>' : '';
        return `<div class="npc-msg ${cls}">${tag}<span></span></div>`;
      })
      .join('');
    transcriptEl.querySelectorAll<HTMLSpanElement>('.npc-msg > span:last-child').forEach((span, i) => {
      span.textContent = turns[i].text;
    });
    transcriptEl.scrollTop = transcriptEl.scrollHeight;
  }
}
