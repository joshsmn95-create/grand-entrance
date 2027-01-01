import {
  ControlPatch,
  ShowMode,
  ShowState,
  isShowMode,
} from "./types";

const DEFAULT_UPBEAT_BPM = 85;
const DEFAULT_DANCE_BPM = 55;
const DEFAULT_CANON_BPM = 64;
const DEFAULT_TRANSITION_SECONDS = 10;
const MIN_BPM = 40;
const MAX_BPM = 200;
const MIN_DANCE_BPM = 40;
const MAX_DANCE_BPM = 80;
const MIN_TRANSITION_SECONDS = 3;
const MAX_TRANSITION_SECONDS = 120;

type Listener = (state: ShowState) => void;

function clamp(value: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, value));
}

function asFiniteNumber(value: unknown): number | null {
  if (typeof value !== "number" || !Number.isFinite(value)) {
    return null;
  }
  return value;
}

export class ShowStore {
  private mode: ShowMode = "standby";
  private upbeatBpm = DEFAULT_UPBEAT_BPM;
  private danceBpm = DEFAULT_DANCE_BPM;
  private canonBpm = DEFAULT_CANON_BPM;
  private transitionSeconds = DEFAULT_TRANSITION_SECONDS;
  private modeStartedAt = Date.now();
  private beatEpoch = this.modeStartedAt;
  private transitionEndsAt: number | null = null;
  private guestCount = 0;
  private version = 1;
  private transitionTimer: NodeJS.Timeout | null = null;
  private listeners = new Set<Listener>();

  snapshot(): ShowState {
    this.maybeFinishTransition();
    return this.buildSnapshot();
  }

  onChange(listener: Listener): () => void {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  }

  setGuestCount(count: number): boolean {
    const next = Math.max(0, Math.floor(count));
    if (next === this.guestCount) {
      return false;
    }
    this.guestCount = next;
    return true;
  }

  applyControl(patch: ControlPatch): ShowState {
    this.maybeFinishTransition();

    const upbeatBpm = asFiniteNumber(patch.upbeatBpm);
    const danceBpm = asFiniteNumber(patch.danceBpm);
    const canonBpm = asFiniteNumber(patch.canonBpm);
    const bpm = asFiniteNumber(patch.bpm);
    const transitionSeconds = asFiniteNumber(patch.transitionSeconds);

    let beatReset = false;

    if (upbeatBpm !== null) {
      this.upbeatBpm = clamp(Math.round(upbeatBpm), MIN_BPM, MAX_BPM);
      beatReset = true;
    }
    if (danceBpm !== null) {
      this.danceBpm = clamp(Math.round(danceBpm), MIN_DANCE_BPM, MAX_DANCE_BPM);
      beatReset = true;
    }
    if (canonBpm !== null) {
      this.canonBpm = clamp(Math.round(canonBpm), MIN_BPM, MAX_BPM);
      beatReset = true;
    }
    if (transitionSeconds !== null) {
      this.transitionSeconds = clamp(
        Math.round(transitionSeconds),
        MIN_TRANSITION_SECONDS,
        MAX_TRANSITION_SECONDS,
      );
    }
    if (bpm !== null) {
      const rounded = Math.round(bpm);
      if (this.mode === "canon") {
        this.canonBpm = clamp(rounded, MIN_BPM, MAX_BPM);
      } else if (this.mode === "dance") {
        this.danceBpm = clamp(rounded, MIN_DANCE_BPM, MAX_DANCE_BPM);
      } else {
        this.upbeatBpm = clamp(rounded, MIN_BPM, MAX_BPM);
      }
      beatReset = true;
    }

    if (patch.mode !== undefined) {
      if (!isShowMode(patch.mode)) {
        throw new Error("Invalid mode");
      }
      this.enterMode(patch.mode);
    } else if (beatReset) {
      this.beatEpoch = Date.now();
      this.bump();
    } else if (transitionSeconds !== null && this.mode === "transition") {
      this.armTransition();
      this.bump();
    } else if (transitionSeconds !== null) {
      this.bump();
    }

    return this.snapshot();
  }

  private enterMode(mode: ShowMode): void {
    this.clearTransitionTimer();
    const now = Date.now();
    this.mode = mode;
    this.modeStartedAt = now;
    this.beatEpoch = now;
    this.transitionEndsAt = null;

    if (mode === "transition") {
      this.armTransition();
    }

    this.bump();
  }

  private armTransition(): void {
    this.clearTransitionTimer();
    const now = Date.now();
    this.transitionEndsAt = now + this.transitionSeconds * 1000;
    this.transitionTimer = setTimeout(() => {
      this.transitionTimer = null;
      if (this.mode === "transition") {
        this.enterMode("canon");
      }
    }, this.transitionSeconds * 1000);
  }

  private maybeFinishTransition(): void {
    if (
      this.mode === "transition" &&
      this.transitionEndsAt !== null &&
      Date.now() >= this.transitionEndsAt
    ) {
      this.enterMode("canon");
    }
  }

  private clearTransitionTimer(): void {
    if (this.transitionTimer) {
      clearTimeout(this.transitionTimer);
      this.transitionTimer = null;
    }
  }

  private bump(): void {
    this.version += 1;
    const state = this.buildSnapshot();
    for (const listener of this.listeners) {
      listener(state);
    }
  }

  private buildSnapshot(): ShowState {
    return {
      mode: this.mode,
      upbeatBpm: this.upbeatBpm,
      danceBpm: this.danceBpm,
      canonBpm: this.canonBpm,
      transitionSeconds: this.transitionSeconds,
      modeStartedAt: this.modeStartedAt,
      beatEpoch: this.beatEpoch,
      transitionEndsAt: this.transitionEndsAt,
      guestCount: this.guestCount,
      serverTime: Date.now(),
      version: this.version,
    };
  }
}
