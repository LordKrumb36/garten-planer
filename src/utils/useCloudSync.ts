import { useCallback, useEffect, useRef, useState } from 'react';
import type { Session } from '@supabase/supabase-js';
import { Bed, Seasons, bedsEqual } from './beds';
import { CloudPlan, CloudPlans, LOGIN_REQUIRED, fetchPlans, savePlan, supabase } from './cloud';

const SAVE_DELAY = 1000;
const RETRY_DELAY = 30_000;

/** ready = this device has the current online plans */
export type CloudStatus = 'loading' | 'ready' | 'offline' | 'forbidden';

interface Options {
  plans: CloudPlans;
  /** src/beds_data.json, without online plans */
  published: Seasons;
  /** Years with edits that are not online yet, in the form to be saved. Undecided conflicts left out. */
  unsaved: Seasons;
  onFetched: (plans: CloudPlans) => void;
  onSaved: (season: string, plan: CloudPlan) => void;
}

/** Loads online plans on start and whenever the app comes back into view; saves edits (after sign-in, if required). */
export function useCloudSync(options: Options) {
  const [session, setSession] = useState<Session | null>(null);
  const [status, setStatus] = useState<CloudStatus>('loading');
  const latest = useRef(options);
  latest.current = options;
  // Loading and saving take turns, so an older answer never replaces a newer state
  const busy = useRef(false);
  const [finished, setFinished] = useState(0);

  const run = useCallback(async (job: () => Promise<void>) => {
    if (!supabase || busy.current) return;
    busy.current = true;
    try {
      await job();
      setStatus('ready');
    } catch (e) {
      console.error('Online sync failed:', e);
      setStatus((e as { code?: string })?.code === '42501' ? 'forbidden' : 'offline');
    } finally {
      busy.current = false;
      setFinished(n => n + 1);
    }
  }, []);

  const refresh = useCallback(
    () => run(async () => latest.current.onFetched(await fetchPlans())),
    [run]
  );

  useEffect(() => {
    if (!supabase) return;
    const { data } = supabase.auth.onAuthStateChange((_event, next) => {
      setSession(prev => (prev?.access_token === next?.access_token ? prev : next));
    });
    return () => data.subscription.unsubscribe();
  }, []);

  const userId = session?.user.id;
  const canSave = Boolean(supabase) && (!LOGIN_REQUIRED || Boolean(userId));
  useEffect(() => { refresh(); }, [refresh, userId]);

  useEffect(() => {
    const onVisible = () => { if (document.visibilityState === 'visible') refresh(); };
    document.addEventListener('visibilitychange', onVisible);
    window.addEventListener('focus', onVisible);
    window.addEventListener('online', onVisible);
    return () => {
      document.removeEventListener('visibilitychange', onVisible);
      window.removeEventListener('focus', onVisible);
      window.removeEventListener('online', onVisible);
    };
  }, [refresh]);

  useEffect(() => {
    if (status !== 'offline') return;
    const timer = setTimeout(refresh, RETRY_DELAY);
    return () => clearTimeout(timer);
  }, [status, finished, refresh]);

  const unsavedKey = JSON.stringify(options.unsaved);
  useEffect(() => {
    if (!canSave || status !== 'ready' || unsavedKey === '{}') return;
    const timer = setTimeout(() => run(async () => {
      const { unsaved, plans, published, onSaved, onFetched } = latest.current;
      for (const [season, beds] of Object.entries(unsaved)) {
        const saved = await savePlan(season, beds, published[season], plans[season]);
        if (!saved) {
          onFetched(await fetchPlans());
          return;
        }
        onSaved(season, saved);
      }
    }), SAVE_DELAY);
    return () => clearTimeout(timer);
  }, [canSave, status, unsavedKey, finished, run]);

  return { session, canSave, status };
}

/** Takes over newly loaded plans: untouched seasons follow, edited ones stay and may need a decision. */
export function adoptPublished(
  seasons: Seasons,
  outdated: Record<string, boolean>,
  before: { published: Seasons; local: Seasons },
  after: { published: Seasons; local: Seasons }
) {
  const next: Seasons = {};
  const nextOutdated: Record<string, boolean> = {};
  const same = (a?: Bed[], b?: Bed[]) => Boolean(a) === Boolean(b) && bedsEqual(a ?? [], b ?? []);
  for (const year of new Set([...Object.keys(seasons), ...Object.keys(after.local)])) {
    const mine = seasons[year];
    const edited = mine && !same(mine, before.local[year]);
    if (!edited || same(mine, after.local[year])) {
      if (after.local[year]) next[year] = after.local[year];
      continue;
    }
    next[year] = mine;
    if (outdated[year] || !same(before.published[year], after.published[year])) nextOutdated[year] = true;
  }
  return { seasons: next, outdated: nextOutdated };
}
