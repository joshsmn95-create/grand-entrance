export type ShowMode =
  | "standby"
  | "upbeat"
  | "transition"
  | "canon"
  | "dance"
  | "torch"
  | "blackout";

export type ClientRole = "guest" | "control" | "qr";

export interface ShowState {
  mode: ShowMode;
  upbeatBpm: number;
  danceBpm: number;
  canonBpm: number;
  transitionSeconds: number;
  modeStartedAt: number;
  beatEpoch: number;
  transitionEndsAt: number | null;
  guestCount: number;
  serverTime: number;
  version: number;
}

export interface ControlPatch {
  mode?: ShowMode;
  upbeatBpm?: number;
  danceBpm?: number;
  canonBpm?: number;
  transitionSeconds?: number;
  bpm?: number;
}

export const SHOW_MODES: ShowMode[] = [
  "standby",
  "upbeat",
  "transition",
  "canon",
  "dance",
  "torch",
  "blackout",
];

export function isShowMode(value: unknown): value is ShowMode {
  return typeof value === "string" && SHOW_MODES.includes(value as ShowMode);
}
