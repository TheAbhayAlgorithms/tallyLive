import type { SseEvent } from "@/contracts";

export type RealtimeEvent = SseEvent;
export type RealtimeHandler = (event: RealtimeEvent) => void;
export type Unsubscribe = () => Promise<void> | void;

export interface PresenceAdapter {
  join(channel: string, clientId: string): Promise<number>;
  leave(channel: string, clientId: string): Promise<number>;
  count(channel: string): Promise<number>;
}

export interface RealtimeAdapter {
  publish(channel: string, event: RealtimeEvent): Promise<void>;
  subscribe(channel: string, handler: RealtimeHandler): Promise<Unsubscribe>;
  presence: PresenceAdapter;
}
