// Transition and mix preferences survive restarts: they live in the settings table under "mix".
import { eq } from 'drizzle-orm';
import { AUTOMIX_SECONDS, PAD_FAMILIES, REPRESS, REPRESS_DEFAULTS, TRANSITIONS, type MixSettings } from '@skald/shared';
import type { Db } from '../db/index.ts';
import { settings } from '../db/schema.ts';

export const DEFAULT_MIX: MixSettings = {
  preset: 'smooth',
  autoMixMs: 4000,
  stingerId: null,
  impactDelayMs: 150,
  duckDepth: 0.35,
  talkDepth: 0.55,
  loopSmoothMs: 600,
  repress: { ...REPRESS_DEFAULTS },
  sceneSound: true,
};

const clamp = (v: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, v));

/** Keep only valid values: anything else falls back to the current or default setting. */
export function cleanMixSettings(patch: Partial<MixSettings>, base: MixSettings = DEFAULT_MIX): MixSettings {
  const s = { ...base };
  if (patch.preset && TRANSITIONS.includes(patch.preset)) s.preset = patch.preset;
  if (typeof patch.autoMixMs === 'number' && AUTOMIX_SECONDS.some((x) => x * 1000 === patch.autoMixMs)) s.autoMixMs = patch.autoMixMs;
  if (patch.stingerId === null || typeof patch.stingerId === 'string') s.stingerId = patch.stingerId;
  if (typeof patch.impactDelayMs === 'number' && Number.isFinite(patch.impactDelayMs)) s.impactDelayMs = Math.round(clamp(patch.impactDelayMs, 0, 2000));
  if (typeof patch.duckDepth === 'number' && Number.isFinite(patch.duckDepth)) s.duckDepth = clamp(patch.duckDepth, 0, 0.9);
  if (typeof patch.loopSmoothMs === 'number' && Number.isFinite(patch.loopSmoothMs)) s.loopSmoothMs = Math.round(clamp(patch.loopSmoothMs, 0, 3000));
  if (typeof patch.sceneSound === 'boolean') s.sceneSound = patch.sceneSound;
  // Settings saved before scenes started pads have none: on (it does nothing until a pad is bound to a scene).
  if (typeof s.sceneSound !== 'boolean') s.sceneSound = true;
  if (typeof patch.talkDepth === 'number' && Number.isFinite(patch.talkDepth)) s.talkDepth = clamp(patch.talkDepth, 0.1, 0.95);
  // Settings saved before there was a choice have none: the defaults, which are how pads behaved then.
  s.repress = { ...REPRESS_DEFAULTS, ...s.repress };
  const r = patch.repress as Partial<MixSettings['repress']> | undefined;
  if (r && typeof r === 'object') for (const f of PAD_FAMILIES) if (r[f] && REPRESS.includes(r[f])) s.repress = { ...s.repress, [f]: r[f] };
  return s;
}

export function loadMixSettings(db: Db): MixSettings {
  const row = db.select().from(settings).where(eq(settings.key, 'mix')).get();
  return cleanMixSettings((row?.value ?? {}) as Partial<MixSettings>);
}

export function saveMixSettings(db: Db, s: MixSettings) {
  db.insert(settings).values({ key: 'mix', value: s }).onConflictDoUpdate({ target: settings.key, set: { value: s } }).run();
}
