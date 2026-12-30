import { createClient } from '@supabase/supabase-js';
import { SeedData } from '../data';
import { Bed, Seasons, normalizeBeds, renameSeedInBeds } from './beds';

const url = import.meta.env.VITE_SUPABASE_URL;
const key = import.meta.env.VITE_SUPABASE_ANON_KEY;

/** null without credentials: the app then works from src/beds_data.json and this browser only. */
export const supabase = url && key ? createClient(url, key) : null;

/**
 * false: everyone with the link may edit (supabase/setup.sql).
 * true: only after signing in; needs supabase/login.sql as well.
 */
export const LOGIN_REQUIRED: boolean = false;

export interface CloudPlan {
  version: number;
  beds: Bed[];
  /** Photos per bed id that src/beds_data.json listed when this plan was saved */
  baseImages: Record<string, string[]>;
}
/** Plans saved online, by year. */
export type CloudPlans = Record<string, CloudPlan>;

const TABLE = 'bed_plans';
const CACHE_KEY = 'garden-cloud-v1';

/** Last known online state, so the app keeps working while Supabase is paused or unreachable. */
export function loadCachedPlans(): CloudPlans {
  if (!supabase) return {};
  try {
    return JSON.parse(localStorage.getItem(CACHE_KEY) || '{}') ?? {};
  } catch {
    return {};
  }
}

export function cachePlans(plans: CloudPlans): void {
  if (!supabase) return;
  try {
    localStorage.setItem(CACHE_KEY, JSON.stringify(plans));
  } catch (e) {
    console.error('Failed to cache online plans:', e);
  }
}

const imagesByBed = (beds: Bed[] = []) =>
  Object.fromEntries(beds.map(b => [b.id, b.images ?? []]));

/**
 * Online plans win over src/beds_data.json. Previews and photos published there after the
 * plan was last saved online are added; photos the user removed stay removed.
 */
export function mergePublished(published: Seasons, plans: CloudPlans): Seasons {
  const merged = { ...published };
  for (const [year, plan] of Object.entries(plans)) {
    const files = new Map((published[year] ?? []).map(b => [b.id, b]));
    merged[year] = normalizeBeds(plan.beds).map(bed => {
      const file = files.get(bed.id);
      if (!file) return bed;
      const known = new Set([...(plan.baseImages[bed.id] ?? []), ...(bed.images ?? [])]);
      const added = (file.images ?? []).filter(img => !known.has(img));
      return {
        ...bed,
        images: [...(bed.images ?? []), ...added],
        ...(file.cover ? { cover: file.cover } : {})
      };
    });
  }
  return merged;
}

/** Renamed varieties exist in this browser only, so other devices get the built-in name. */
export const withoutLocalRenames = (beds: Bed[], customSeeds: SeedData[]): Bed[] =>
  customSeeds.reduce((all, s) => (s.replaces ? renameSeedInBeds(all, s.name, s.replaces) : all), beds);

export async function fetchPlans(): Promise<CloudPlans> {
  const { data, error } = await supabase!.from(TABLE).select('season, beds, base_images, version');
  if (error) throw error;
  return Object.fromEntries(
    data.map(r => [r.season, { version: r.version, beds: r.beds, baseImages: r.base_images }])
  );
}

/** Returns null if another device saved in the meantime; nothing is overwritten then. */
export async function savePlan(
  season: string,
  beds: Bed[],
  publishedBeds: Bed[] | undefined,
  known: CloudPlan | undefined
): Promise<CloudPlan | null> {
  const plan: CloudPlan = { version: (known?.version ?? 0) + 1, beds, baseImages: imagesByBed(publishedBeds) };
  const row = {
    season,
    beds,
    base_images: plan.baseImages,
    version: plan.version,
    updated_at: new Date().toISOString()
  };
  if (!known) {
    const { error } = await supabase!.from(TABLE).insert(row);
    if (error?.code === '23505') return null;
    if (error) throw error;
    return plan;
  }
  const { data, error } = await supabase!.from(TABLE)
    .update(row).eq('season', season).eq('version', known.version).select('version');
  if (error) throw error;
  if (data.length > 0) return plan;
  // Zero rows: changed or deleted elsewhere, or this account may not edit
  const { data: current, error: readError } = await supabase!.from(TABLE).select('version').eq('season', season);
  if (readError) throw readError;
  if (current[0]?.version === known.version) throw { code: '42501' };
  return null;
}

export async function deletePlan(season: string): Promise<void> {
  const { data, error } = await supabase!.from(TABLE).delete().eq('season', season).select('season');
  if (error) throw error;
  if (data.length === 0) throw { code: '42501' };
}
