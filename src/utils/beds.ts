import { SeedData } from '../data';

export interface Row {
  seedName: string;
}

export interface Bed {
  id: string;
  name: string;
  rows: Row[];
  images?: string[];
  /** Small cropped preview (public/covers/); without it the newest photo is shown */
  cover?: string;
}

/** Bed plans by year. Beds keep their id across seasons, so crop rotation can compare them. */
export type Seasons = Record<string, Bed[]>;

// 2026 predates seasons and keeps the original key, so plans saved back then stay valid
const FIRST_SEASON = '2026';
const KEY_PREFIX = 'garden-beds-v2';
const bedsKey = (season: string) => (season === FIRST_SEASON ? KEY_PREFIX : `${KEY_PREFIX}-${season}`);
// Published plan (src/beds_data.json) that the local edits were made on top of
const baseKey = (season: string) => `${bedsKey(season)}-base`;

const migrateImagePath = (url: string) =>
  url.startsWith('/images/image') && url.endsWith('.jpg')
    ? url.slice(0, -4) + '.webp'
    : url;

export const normalizeBeds = (rawBeds: Bed[]): Bed[] =>
  rawBeds.map(bed => ({
    ...bed,
    images: bed.images ? bed.images.map(migrateImagePath) : []
  }));

// Independent of key order, which the online database does not keep
const canonical = (value: unknown) =>
  JSON.stringify(value, (_key, v) =>
    v && typeof v === 'object' && !Array.isArray(v)
      ? Object.fromEntries(Object.entries(v).sort(([a], [b]) => (a < b ? -1 : 1)))
      : v
  );

export const bedsEqual = (a: Bed[], b: Bed[]) => canonical(a) === canonical(b);

export const renameSeedInBeds = (beds: Bed[], oldName: string, newName: string): Bed[] =>
  oldName === newName
    ? beds
    : beds.map(b => ({
        ...b,
        rows: b.rows.map(r => (r.seedName === oldName ? { ...r, seedName: newName } : r))
      }));

/** Published plan, with varieties the user renamed in this browser already applied. */
export const applyLocalRenames = (published: Bed[], customSeeds: SeedData[]): Bed[] =>
  customSeeds.reduce(
    (beds, s) => (s.replaces ? renameSeedInBeds(beds, s.replaces, s.name) : beds),
    published
  );

export const mapSeasons = (seasons: Seasons, fn: (beds: Bed[]) => Bed[]): Seasons =>
  Object.fromEntries(Object.entries(seasons).map(([year, beds]) => [year, fn(beds)]));

/** Same beds for a new year, without plants and photos. */
export const emptySeasonFrom = (beds: Bed[]): Bed[] =>
  beds.map(({ id, name }) => ({ id, name, rows: [], images: [] }));

/** Wide shots per season, from Beet 1 onwards; small versions: public/covers/ueberblick-<name> */
const OVERVIEW_PHOTOS: Record<string, string[]> = {
  '2026': ['image1.webp', 'image25.webp', 'image32.webp', 'image31.webp']
};

/** Overview photos of this season, otherwise of the latest earlier one, labelled with the beds they show. */
export function findOverview(seasons: Seasons, season: string) {
  const year = Object.keys(OVERVIEW_PHOTOS).filter(y => y <= season && seasons[y]).sort().pop();
  if (!year) return [];
  return OVERVIEW_PHOTOS[year].map(photo => ({
    photo,
    thumb: `/covers/ueberblick-${photo}`,
    label: seasons[year]
      .filter(b => b.images?.includes(`/images/${photo}`))
      .map(b => b.name)
      .join(', ')
      .replace(/, Beet /g, ', ')
  }));
}

/** Preview for a bed: this season's photos, otherwise those of the latest earlier season. */
export function findBedPreview(seasons: Seasons, season: string, bedId: string) {
  const years = Object.keys(seasons).filter(year => year <= season).sort().reverse();
  for (const year of years) {
    const bed = seasons[year].find(b => b.id === bedId);
    if (bed?.images?.length) {
      return { year, bed, url: bed.cover ?? bed.images[bed.images.length - 1] };
    }
  }
  return null;
}

/** Current year; from November on the coming one, because that is what gets planned then. */
export function defaultSeason(years: string[], today = new Date()): string {
  const wanted = String(today.getFullYear() + (today.getMonth() >= 10 ? 1 : 0));
  if (years.includes(wanted)) return wanted;
  const sorted = [...years].sort();
  return sorted.filter(y => y <= wanted).pop() ?? sorted[0];
}

function localSeasonYears(): string[] {
  try {
    return Object.keys(localStorage)
      .map(key => key.match(/^garden-beds-v2-(\d{4})$/)?.[1])
      .filter((year): year is string => Boolean(year));
  } catch {
    return [];
  }
}

interface LoadedSeasons {
  seasons: Seasons;
  /** Years whose local plan differs AND whose published plan changed since (or is of unknown origin) */
  outdated: Record<string, boolean>;
}

export function loadSeasons(published: Seasons, publishedLocal: Seasons): LoadedSeasons {
  const seasons: Seasons = {};
  const outdated: Record<string, boolean> = {};
  for (const year of new Set([...Object.keys(published), ...localSeasonYears()])) {
    seasons[year] = publishedLocal[year] ?? [];
    try {
      const saved = JSON.parse(localStorage.getItem(bedsKey(year)) || 'null');
      if (!Array.isArray(saved)) continue;
      const local = normalizeBeds(saved);
      if (bedsEqual(local, seasons[year])) continue;
      seasons[year] = local;
      const base = JSON.parse(localStorage.getItem(baseKey(year)) || 'null');
      outdated[year] = !Array.isArray(base) || !bedsEqual(base, published[year] ?? []);
    } catch (e) {
      console.error(`Failed to load beds for ${year}:`, e);
    }
  }
  return { seasons, outdated };
}

/** Stores only real local edits, so an untouched browser always follows the published plan. */
export function persistSeasons(
  seasons: Seasons,
  published: Seasons,
  publishedLocal: Seasons,
  outdated: Record<string, boolean>
): void {
  try {
    for (const [year, beds] of Object.entries(seasons)) {
      if (bedsEqual(beds, publishedLocal[year] ?? [])) {
        localStorage.removeItem(bedsKey(year));
        localStorage.removeItem(baseKey(year));
        continue;
      }
      localStorage.setItem(bedsKey(year), JSON.stringify(beds));
      if (!outdated[year]) localStorage.setItem(baseKey(year), JSON.stringify(published[year] ?? []));
    }
  } catch (e) {
    console.error('Failed to save beds:', e);
  }
}

export function forgetSeason(year: string): void {
  localStorage.removeItem(bedsKey(year));
  localStorage.removeItem(baseKey(year));
}
