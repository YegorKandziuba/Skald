// Minimal ambient declarations for the parts of the Foundry VTT v14 client API this module touches.
/* eslint-disable @typescript-eslint/no-explicit-any */

interface FoundrySound {
  readonly src: string;
  readonly playing: boolean;
  readonly loaded: boolean;
  readonly failed: boolean;
  readonly context: AudioContext;
  readonly duration: number;
  readonly currentTime: number;
  destination: AudioNode;
  loop: boolean;
  /** The source node of the current playback (an AudioBufferSourceNode for tracks under ten minutes). */
  readonly sourceNode: AudioNode | undefined;
  /** The decoded audio (null for tracks over ten minutes, which stream from a media element). */
  readonly buffer: AudioBuffer | null;
  readonly gain: AudioParam | undefined;
  load(options?: { autoplay?: boolean }): Promise<FoundrySound>;
  play(options?: { loop?: boolean; loopStart?: number; loopEnd?: number; offset?: number; volume?: number; fade?: number; delay?: number }): Promise<FoundrySound>;
  stop(options?: { fade?: number; volume?: number; delay?: number }): Promise<FoundrySound>;
  fade(volume: number, options?: { duration?: number; from?: number; type?: 'linear' | 'exponential' }): Promise<void>;
  addEventListener(type: 'load' | 'play' | 'pause' | 'end' | 'stop', listener: () => void, options?: { once?: boolean }): void;
}

interface FoundryAudioContext extends AudioContext {
  gainNode?: GainNode;
}

declare const game: {
  user: { id: string; name: string; isGM: boolean; isSelf?: boolean };
  users: {
    activeGM: { id: string; isSelf: boolean } | null;
    contents: {
      id: string; name: string; isGM: boolean; color?: unknown; avatar?: string | null;
      /** Online now. */
      active?: boolean;
      /** The scene the user looks at. */
      viewedScene?: string | null;
      character?: { id: string; img?: string | null; prototypeToken?: { texture?: { src?: string | null } } } | null;
    }[];
  };
  world: { id: string; title: string };
  version: string;
  time: { serverTime: number };
  audio: {
    locked: boolean;
    music?: FoundryAudioContext;
    environment?: FoundryAudioContext;
    interface?: FoundryAudioContext;
    awaitFirstGesture(): Promise<void>;
  };
  socket: { emit(channel: string, data: unknown): void; on(channel: string, fn: (data: any) => void): void };
  settings: {
    register(namespace: string, key: string, data: Record<string, unknown>): void;
    get(namespace: string, key: string): any;
    registerMenu(namespace: string, key: string, data: Record<string, unknown>): void;
  };
  modules: { get(id: string): { api?: unknown } | undefined };
  /** The world's playlists (read for the import into the deck). */
  playlists: { contents: unknown[] };
  /** The world's scenes; `active` is the one the players are on. */
  scenes?: { contents: { id: string; name: string; navName?: string; playlist?: { name?: string } | null }[]; active?: { id: string } | null };
};

declare const foundry: {
  audio: { Sound: new (src: string, options?: { context?: AudioContext; forceBuffer?: boolean }) => FoundrySound };
  applications: { api: { ApplicationV2: any } };
};

declare module '*.md?raw' {
  const text: string;
  export default text;
}

declare const Hooks: {
  once(hook: string, fn: (...args: any[]) => void): void;
  on(hook: string, fn: (...args: any[]) => void): void;
};

declare const ui: {
  notifications: { info(msg: string): void; warn(msg: string): void; error(msg: string, options?: { permanent?: boolean }): void };
  playlists?: { element?: HTMLElement | null };
};
