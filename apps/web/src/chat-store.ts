export type ChatChannel = 'nearby' | 'world' | 'party';

export interface ChatEntry {
  id: string;
  channel: ChatChannel;
  senderId: string;
  senderName: string;
  text: string;
  cityName?: string;
  sentAt: number;
  isSelf?: boolean;
  isSystem?: boolean;
}

export interface PartyMemberInfo {
  playerId: string;
  displayName: string;
  regionId: string;
}

const MAX_MESSAGES_PER_CHANNEL = 80;
const PARTY_STORAGE_KEY = 'ws-party-code-v1';

export class ChatStore {
  private messages: Record<ChatChannel, ChatEntry[]> = {
    nearby: [],
    world: [],
    party: [],
  };
  private unread: Record<ChatChannel, number> = {
    nearby: 0,
    world: 0,
    party: 0,
  };
  private activeChannel: ChatChannel = 'nearby';
  private chatOpen = false;
  private partyCode = '';
  private partyMembers: PartyMemberInfo[] = [];
  private listeners = new Set<() => void>();

  constructor() {
    try {
      const saved = sessionStorage.getItem(PARTY_STORAGE_KEY) || '';
      if (saved) this.partyCode = saved;
    } catch {
      // ignore storage errors
    }
  }

  subscribe(fn: () => void): () => void {
    this.listeners.add(fn);
    return () => this.listeners.delete(fn);
  }

  private emit() {
    this.listeners.forEach((fn) => fn());
  }

  getActiveChannel(): ChatChannel {
    return this.activeChannel;
  }

  setActiveChannel(channel: ChatChannel) {
    this.activeChannel = channel;
    if (this.chatOpen) {
      this.unread[channel] = 0;
    }
    this.emit();
  }

  setChatOpen(open: boolean) {
    this.chatOpen = open;
    if (open) {
      this.unread[this.activeChannel] = 0;
    }
    this.emit();
  }

  getMessages(channel: ChatChannel): ChatEntry[] {
    return this.messages[channel];
  }

  getUnread(channel: ChatChannel): number {
    return this.unread[channel];
  }

  getTotalUnread(): number {
    return this.unread.nearby + this.unread.world + this.unread.party;
  }

  getPartyCode(): string {
    return this.partyCode;
  }

  getPartyMembers(): PartyMemberInfo[] {
    return this.partyMembers;
  }

  setPartyCode(code: string) {
    const clean = code.toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, 8);
    this.partyCode = clean;
    if (!clean) this.partyMembers = [];
    try {
      if (clean) sessionStorage.setItem(PARTY_STORAGE_KEY, clean);
      else sessionStorage.removeItem(PARTY_STORAGE_KEY);
    } catch {
      // ignore
    }
    this.emit();
  }

  setPartyRoster(code: string, members: PartyMemberInfo[]) {
    this.partyCode = code;
    this.partyMembers = members;
    this.emit();
  }

  pushSystem(channel: ChatChannel, text: string) {
    this.pushMessage({
      id: `sys-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
      channel,
      senderId: 'system',
      senderName: '系统',
      text,
      sentAt: Date.now(),
      isSystem: true,
    });
  }

  pushMessage(entry: ChatEntry) {
    const list = this.messages[entry.channel];
    // Avoid duplicate echo if same id or identical local echo within 2s
    if (list.some((m) => m.id === entry.id)) return;
    if (
      entry.isSelf &&
      list.some(
        (m) =>
          m.isSelf &&
          !m.isSystem &&
          m.text === entry.text &&
          Math.abs(m.sentAt - entry.sentAt) < 2500
      )
    ) {
      return;
    }
    list.push(entry);
    if (list.length > MAX_MESSAGES_PER_CHANNEL) {
      list.splice(0, list.length - MAX_MESSAGES_PER_CHANNEL);
    }
    if (!entry.isSelf && !entry.isSystem && (!this.chatOpen || this.activeChannel !== entry.channel)) {
      this.unread[entry.channel] += 1;
    }
    this.emit();
  }
}
