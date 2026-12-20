/**
 * Group room realtime sync via Supabase Realtime (Broadcast + Presence).
 * Supabase is loaded lazily so solo users never download it.
 */
import type { RealtimeChannel, SupabaseClient } from '@supabase/supabase-js';
import type { Candidate, TasteProfile } from '../types';

export interface Player {
  id: string;
  name: string;
  taste: TasteProfile;
  seen: number[];
  joinedAt: number;
}

export type Votes = Record<number, boolean>; // movieId → yes?

export interface RoomHandlers {
  onPlayers: (players: Player[]) => void;
  onStack: (stack: Candidate[], round: number) => void;
  onVotes: (playerId: string, votes: Votes) => void;
  onStatus: (s: 'connecting' | 'live' | 'error') => void;
}

const ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZ';
export const makeRoomCode = () => Array.from({ length: 4 }, () => ALPHABET[Math.floor(Math.random() * ALPHABET.length)]).join('');
export const makePlayerId = () => Math.random().toString(36).slice(2, 10);

let clientCache: { url: string; key: string; client: SupabaseClient } | null = null;

async function getClient(url: string, key: string) {
  if (clientCache && clientCache.url === url && clientCache.key === key) return clientCache.client;
  const { createClient } = await import('@supabase/supabase-js');
  const client = createClient(url, key, { auth: { persistSession: false }, realtime: { params: { eventsPerSecond: 20 } } });
  clientCache = { url, key, client };
  return client;
}

export class SupabaseRoom {
  private channel: RealtimeChannel | null = null;
  private client: SupabaseClient | null = null;
  private lastStack: { stack: Candidate[]; round: number } | null = null;
  private myVotes: Votes = {};
  private isHost = false;

  constructor(
    private url: string,
    private key: string,
    public code: string,
    private me: Player,
    private h: RoomHandlers,
  ) {}

  async join() {
    this.h.onStatus('connecting');
    this.client = await getClient(this.url, this.key);
    const ch = this.client.channel(`popcorn-room-${this.code}`, {
      config: { broadcast: { self: false, ack: false }, presence: { key: this.me.id } },
    });
    this.channel = ch;

    ch.on('presence', { event: 'sync' }, () => {
      const state = ch.presenceState<Player>();
      const players = Object.values(state)
        .map((metas) => metas[0] as unknown as Player)
        .filter(Boolean)
        .sort((a, b) => a.joinedAt - b.joinedAt || a.id.localeCompare(b.id));
      this.isHost = players[0]?.id === this.me.id;
      this.h.onPlayers(players);
      // help late joiners catch up
      this.resendState();
    });
    ch.on('broadcast', { event: 'stack' }, ({ payload }) => {
      this.lastStack = payload;
      this.h.onStack(payload.stack, payload.round);
    });
    ch.on('broadcast', { event: 'votes' }, ({ payload }) => this.h.onVotes(payload.playerId, payload.votes));

    await new Promise<void>((resolve, reject) => {
      ch.subscribe(async (status) => {
        if (status === 'SUBSCRIBED') {
          await ch.track(this.me as unknown as Record<string, unknown>);
          this.h.onStatus('live');
          resolve();
        } else if (status === 'CHANNEL_ERROR' || status === 'TIMED_OUT') {
          this.h.onStatus('error');
          reject(new Error(`Realtime ${status}`));
        }
      });
    });
  }

  private resendState() {
    if (!this.channel) return;
    if (this.isHost && this.lastStack) this.channel.send({ type: 'broadcast', event: 'stack', payload: this.lastStack });
    if (Object.keys(this.myVotes).length)
      this.channel.send({ type: 'broadcast', event: 'votes', payload: { playerId: this.me.id, votes: this.myVotes } });
  }

  sendStack(stack: Candidate[], round: number) {
    this.lastStack = { stack, round };
    this.channel?.send({ type: 'broadcast', event: 'stack', payload: this.lastStack });
  }

  vote(movieId: number, yes: boolean) {
    this.myVotes = { ...this.myVotes, [movieId]: yes };
    this.channel?.send({ type: 'broadcast', event: 'votes', payload: { playerId: this.me.id, votes: this.myVotes } });
    return this.myVotes;
  }

  async leave() {
    if (this.channel && this.client) await this.client.removeChannel(this.channel);
    this.channel = null;
  }
}
