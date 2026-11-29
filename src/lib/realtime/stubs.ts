import type {
  PresenceAdapter,
  RealtimeAdapter,
  RealtimeEvent,
  RealtimeHandler,
  Unsubscribe,
} from "./types";

class InMemoryPresence implements PresenceAdapter {
  private readonly members = new Map<string, Set<string>>();

  async join(channel: string, clientId: string): Promise<number> {
    let set = this.members.get(channel);
    if (!set) {
      set = new Set();
      this.members.set(channel, set);
    }
    set.add(clientId);
    return set.size;
  }

  async leave(channel: string, clientId: string): Promise<number> {
    const set = this.members.get(channel);
    if (!set) return 0;
    set.delete(clientId);
    return set.size;
  }

  async count(channel: string): Promise<number> {
    return this.members.get(channel)?.size ?? 0;
  }
}

export class SupabaseAdapter implements RealtimeAdapter {
  private readonly listeners = new Map<string, Set<RealtimeHandler>>();
  public readonly presence: PresenceAdapter = new InMemoryPresence();

  async publish(channel: string, event: RealtimeEvent): Promise<void> {
    const handlers = this.listeners.get(channel);
    if (!handlers) return;
    for (const handler of handlers) {
      handler(event);
    }
  }

  async subscribe(channel: string, handler: RealtimeHandler): Promise<Unsubscribe> {
    let set = this.listeners.get(channel);
    if (!set) {
      set = new Set();
      this.listeners.set(channel, set);
    }
    set.add(handler);
    return () => {
      this.listeners.get(channel)?.delete(handler);
    };
  }
}

export class PusherAdapter implements RealtimeAdapter {
  private readonly listeners = new Map<string, Set<RealtimeHandler>>();
  public readonly presence: PresenceAdapter = new InMemoryPresence();

  async publish(channel: string, event: RealtimeEvent): Promise<void> {
    const handlers = this.listeners.get(channel);
    if (!handlers) return;
    for (const handler of handlers) {
      handler(event);
    }
  }

  async subscribe(channel: string, handler: RealtimeHandler): Promise<Unsubscribe> {
    let set = this.listeners.get(channel);
    if (!set) {
      set = new Set();
      this.listeners.set(channel, set);
    }
    set.add(handler);
    return () => {
      this.listeners.get(channel)?.delete(handler);
    };
  }
}
