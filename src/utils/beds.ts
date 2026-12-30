import { SeedData } from '../data';

export interface Row {
  seedName: string;
}

export interface Bed {
  id: string;
  name: string;
  rows: Row[];
  images?: string[];
}

const BEDS_KEY = 'garden-beds-v2';
// Published plan (src/beds_data.json) that the local edits were made on top of
const BASE_KEY = 'garden-beds-v2-base';

const migrateImagePath = (url: string) =>
  url.startsWith('/images/image') && url.endsWith('.jpg')
    ? url.slice(0, -4) + '.webp'
    : url;

export const normalizeBeds = (rawBeds: Bed[]): Bed[] =>
  rawBeds.map(bed => ({
    ...bed,
    images: bed.images ? bed.images.map(migrateImagePath) : []
  }));

export const bedsEqual = (a: Bed[], b: Bed[]) => JSON.stringify(a) === JSON.stringify(b);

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

export interface LoadedBeds {
  beds: Bed[];
  /** Local plan differs AND the published plan changed since (or its origin is unknown) */
  outdated: boolean;
}

export function loadBeds(published: Bed[], publishedLocal: Bed[]): LoadedBeds {
  try {
    const saved = JSON.parse(localStorage.getItem(BEDS_KEY) || 'null');
    if (Array.isArray(saved)) {
      const local = normalizeBeds(saved);
      if (!bedsEqual(local, publishedLocal)) {
        return { beds: local, outdated: localStorage.getItem(BASE_KEY) !== JSON.stringify(published) };
      }
    }
  } catch (e) {
    console.error('Failed to load beds:', e);
  }
  return { beds: publishedLocal, outdated: false };
}

/** Stores only real local edits, so an untouched browser always follows the published plan. */
export function persistBeds(beds: Bed[], published: Bed[], publishedLocal: Bed[], outdated: boolean): void {
  try {
    if (bedsEqual(beds, publishedLocal)) {
      localStorage.removeItem(BEDS_KEY);
      localStorage.removeItem(BASE_KEY);
      return;
    }
    localStorage.setItem(BEDS_KEY, JSON.stringify(beds));
    if (!outdated) localStorage.setItem(BASE_KEY, JSON.stringify(published));
  } catch (e) {
    console.error('Failed to save beds:', e);
  }
}
