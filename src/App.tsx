import { useState, useEffect, useMemo, useCallback } from 'react';
import {
  Sprout, Calendar, Info, Leaf, Search, ThumbsUp, ThumbsDown,
  Plus, X, RefreshCw, Edit, Trash2, Camera, Image as ImageIcon,
  Cloud, CloudOff, LogIn, LogOut, ArrowLeft, ArrowRight, ArrowUp, ArrowDown, RotateCcw, ArrowUpDown
} from 'lucide-react';
import { seedData as staticSeedData, months, SeedData } from './data';
import staticBedsData from './beds_data.json';
import documentationData from './documentation_data.json';
import { evaluateCompanion } from './utils/companion';
import {
  Bed, Seasons, applyLocalRenames, bedsEqual, defaultSeason, emptySeasonFrom, findBedPreview, findOverview, forgetSeason,
  loadSeasons, mapSeasons, normalizeBeds, persistSeasons, renameSeedInBeds
} from './utils/beds';
import { findRotationConflict } from './utils/rotation';
import {
  CloudPlans, LOGIN_REQUIRED, cachePlans, deletePlan, loadCachedPlans, mergePublished, supabase, withoutLocalRenames
} from './utils/cloud';
import { adoptPublished, useCloudSync } from './utils/useCloudSync';
import './App.css';

interface DocEntry {
  text: string | null;
  images: string[];
}

interface DocSection {
  date: string;
  formattedDate: string;
  entries: DocEntry[];
}

const isDev = import.meta.env.DEV;
const CATEGORIES: Array<'Alle' | SeedData['category']> = ['Alle', 'Gemüse', 'Kräuter', 'Salat', 'Blumen'];
const NUTRIENT_LEVELS: Array<'Alle' | NonNullable<SeedData['nutrientConsumption']>> = [
  'Alle', 'Starkzehrer', 'Mittelzehrer', 'Schwachzehrer'
];

const generateId = () => {
  if (typeof crypto !== 'undefined' && crypto.randomUUID) {
    return crypto.randomUUID();
  }
  return Math.random().toString(36).substring(2, 11);
};

// Plans that ship with the app; plans saved online win over them
const fileSeasons = mapSeasons(staticBedsData as Seasons, normalizeBeds);

const monthNamesFull: Record<string, { name: string; desc: string }> = {
  'Jan': { name: 'Januar', desc: 'Zeit für die Planung und erste Vorbereitungen.' },
  'Feb': { name: 'Februar', desc: 'Erste Aussaaten auf der Fensterbank starten.' },
  'Mär': { name: 'März', desc: 'Die Natur erwacht. Erste Freilandaussaaten beginnen.' },
  'Apr': { name: 'April', desc: 'Der Frühling ist da! Hauptzeit für die Voranzucht.' },
  'Mai': { name: 'Mai', desc: 'Nach den Eisheiligen dürfen alle Pflanzen ins Freie.' },
  'Jun': { name: 'Juni', desc: 'Sommerbeginn. Regelmäßig gießen, pflegen und ernten.' },
  'Jul': { name: 'Juli', desc: 'Hochsommer. Viel gießen und die erste reiche Ernte genießen.' },
  'Aug': { name: 'August', desc: 'Erntezeit und Aussaat für den Herbst/Winter.' },
  'Sep': { name: 'September', desc: 'Goldener Herbst. Zeit zum Ernten und Nachsäen.' },
  'Okt': { name: 'Oktober', desc: 'Herbstpflege und Vorbereitung auf den Winter.' },
  'Nov': { name: 'November', desc: 'Letzte Ernten und Winterschutz für Beete.' },
  'Dez': { name: 'Dezember', desc: 'Ruhezeit im Garten. Planung für das nächste Jahr.' }
};

function App() {
  const [searchTerm, setSearchTerm] = useState('');
  const [categoryFilter, setCategoryFilter] = useState<'Alle' | SeedData['category']>('Alle');
  const [nutrientFilter, setNutrientFilter] = useState<'Alle' | NonNullable<SeedData['nutrientConsumption']>>('Alle');
  const [onlyBedSeeds, setOnlyBedSeeds] = useState(false);
  const [spotlightOnlyBeds, setSpotlightOnlyBeds] = useState(false);
  const [timelineNewestFirst, setTimelineNewestFirst] = useState(true);

  const [selectedSeed, setSelectedSeed] = useState<SeedData | null>(null);
  const [selectedBedForGallery, setSelectedBedForGallery] = useState<Bed | null>(null);
  // Set while looking at photos of an earlier season; editing always applies to the selected one
  const [galleryPastYear, setGalleryPastYear] = useState<string | null>(null);
  const [availableAssets, setAvailableAssets] = useState<string[]>([]);
  const [isAssetSelectorOpen, setIsAssetSelectorOpen] = useState(false);
  const [imageErrors, setImageErrors] = useState<Record<string, boolean>>({});
  const [isAddModalOpen, setIsAddModalOpen] = useState(false);
  const [seedToEdit, setSeedToEdit] = useState<SeedData | null>(null);
  const [isSyncing, setIsSyncing] = useState(false);

  const [customSeeds, setCustomSeeds] = useState<SeedData[]>(() => {
    try {
      const saved = localStorage.getItem('garden-custom-seeds-v1');
      return saved ? JSON.parse(saved) : [];
    } catch {
      return [];
    }
  });

  const [activeTab, setActiveTab] = useState<'planer' | 'doku'>('planer');
  const [lightboxImage, setLightboxImage] = useState<string | null>(null);
  // Opened from the overview strip: arrows step through those photos only
  const [lightboxFromOverview, setLightboxFromOverview] = useState(false);

  const [cloudPlans, setCloudPlans] = useState(loadCachedPlans);
  const publishedSeasons = useMemo(() => mergePublished(fileSeasons, cloudPlans), [cloudPlans]);
  const publishedLocal = useMemo(
    () => mapSeasons(publishedSeasons, b => applyLocalRenames(b, customSeeds)),
    [publishedSeasons, customSeeds]
  );
  const [initial] = useState(() => loadSeasons(publishedSeasons, publishedLocal));
  const [seasons, setSeasons] = useState<Seasons>(initial.seasons);
  // Years whose local edits are based on an older published plan and still need a decision
  const [outdatedSeasons, setOutdatedSeasons] = useState(initial.outdated);
  const [season, setSeason] = useState(() => defaultSeason(Object.keys(initial.seasons)));

  const seasonYears = useMemo(() => Object.keys(seasons).sort(), [seasons]);
  const nextSeason = String(Number(seasonYears[seasonYears.length - 1]) + 1);
  const isPublishedSeason = season in publishedLocal;
  const planOutdated = Boolean(outdatedSeasons[season]);
  const markPlanDecided = () => setOutdatedSeasons(prev => ({ ...prev, [season]: false }));

  const beds = seasons[season];
  const setBeds = (update: Bed[] | ((prev: Bed[]) => Bed[])) =>
    setSeasons(prev => ({
      ...prev,
      [season]: typeof update === 'function' ? update(prev[season]) : update
    }));

  useEffect(() => {
    persistSeasons(seasons, publishedSeasons, publishedLocal, outdatedSeasons);
  }, [seasons, publishedSeasons, publishedLocal, outdatedSeasons]);

  useEffect(() => { cachePlans(cloudPlans); }, [cloudPlans]);

  const handlePlansFetched = (plans: CloudPlans) => {
    const published = mergePublished(fileSeasons, plans);
    const next = adoptPublished(
      seasons,
      outdatedSeasons,
      { published: publishedSeasons, local: publishedLocal },
      { published, local: mapSeasons(published, b => applyLocalRenames(b, customSeeds)) }
    );
    setCloudPlans(plans);
    setSeasons(next.seasons);
    setOutdatedSeasons(next.outdated);
    if (!next.seasons[season]) setSeason(defaultSeason(Object.keys(next.seasons)));
  };

  const unsavedSeasons = useMemo(
    () => Object.fromEntries(
      Object.entries(seasons)
        .filter(([year, b]) => !outdatedSeasons[year] && !(year in publishedLocal && bedsEqual(b, publishedLocal[year])))
        .map(([year, b]) => [year, withoutLocalRenames(b, customSeeds)])
    ),
    [seasons, publishedLocal, outdatedSeasons, customSeeds]
  );

  const { session, canSave, status: cloudStatus } = useCloudSync({
    plans: cloudPlans,
    published: fileSeasons,
    unsaved: unsavedSeasons,
    onFetched: handlePlansFetched,
    onSaved: (year, plan) => setCloudPlans(prev => ({ ...prev, [year]: plan }))
  });
  const savesOnline = canSave && (cloudStatus === 'ready' || cloudStatus === 'loading');
  const hasUnsaved = Object.keys(unsavedSeasons).length > 0;
  const [isLoginOpen, setIsLoginOpen] = useState(false);
  const [loginError, setLoginError] = useState('');
  const [isLoggingIn, setIsLoggingIn] = useState(false);

  const handleLogin = async (e: React.FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    const form = new FormData(e.currentTarget);
    setIsLoggingIn(true);
    setLoginError('');
    const { error } = await supabase!.auth.signInWithPassword({
      email: (form.get('email') as string).trim(),
      password: form.get('password') as string
    });
    setIsLoggingIn(false);
    if (!error) {
      setIsLoginOpen(false);
    } else if (error.code === 'invalid_credentials') {
      setLoginError('E-Mail oder Passwort stimmt nicht.');
    } else {
      console.error(error);
      setLoginError('Die Anmeldung klappt gerade nicht. Bitte später noch einmal versuchen.');
    }
  };

  // Only this device; the default would sign out all others too
  const handleLogout = () => { supabase!.auth.signOut({ scope: 'local' }); };

  useEffect(() => {
    localStorage.setItem('garden-custom-seeds-v1', JSON.stringify(customSeeds));
  }, [customSeeds]);

  const handleImageError = (url: string) => {
    setImageErrors(prev => ({ ...prev, [url]: true }));
  };

  // Combined, deduplicated, alphabetically sorted seeds list
  const allSeeds = useMemo(() => {
    const byName = new Map<string, SeedData>();
    const replaced = new Set(customSeeds.map(s => s.replaces).filter(Boolean));
    for (const s of staticSeedData) {
      if (!replaced.has(s.name)) byName.set(s.name, s);
    }
    for (const s of customSeeds) byName.set(s.name, s);
    return Array.from(byName.values()).sort((a, b) => a.name.localeCompare(b.name, 'de'));
  }, [customSeeds]);

  const seedMap = useMemo(() => {
    const map = new Map<string, SeedData>();
    for (const s of allSeeds) map.set(s.name, s);
    return map;
  }, [allSeeds]);

  const bedSeedNameSet = useMemo(() => {
    const set = new Set<string>();
    for (const b of beds) {
      for (const r of b.rows) set.add(r.seedName);
    }
    return set;
  }, [beds]);

  const hasLocalBedChanges = useMemo(
    () => !bedsEqual(beds, publishedLocal[season] ?? []),
    [beds, publishedLocal, season]
  );

  const filteredSeeds = useMemo(() => {
    const query = searchTerm.toLowerCase().trim();
    return allSeeds.filter(seed => {
      if (query && !seed.name.toLowerCase().includes(query) && !(seed.origin || '').toLowerCase().includes(query)) {
        return false;
      }
      if (categoryFilter !== 'Alle' && seed.category !== categoryFilter) {
        return false;
      }
      if (nutrientFilter !== 'Alle' && seed.nutrientConsumption !== nutrientFilter) {
        return false;
      }
      if (onlyBedSeeds && !bedSeedNameSet.has(seed.name)) {
        return false;
      }
      return true;
    });
  }, [allSeeds, searchTerm, categoryFilter, nutrientFilter, onlyBedSeeds, bedSeedNameSet]);

  const [currentMonth, setCurrentMonth] = useState<string>(() => {
    const currentMonthIndex = new Date().getMonth(); // 0-11
    return months[currentMonthIndex];
  });

  const activeThisMonth = useMemo(() => {
    return allSeeds.filter(seed => {
      if (!seed.calendar[currentMonth]) return false;
      if (spotlightOnlyBeds && !bedSeedNameSet.has(seed.name)) return false;
      return true;
    });
  }, [allSeeds, currentMonth, spotlightOnlyBeds, bedSeedNameSet]);

  const spotlightIndoor = useMemo(
    () => activeThisMonth.filter(s => s.calendar[currentMonth]?.includes('V')),
    [activeThisMonth, currentMonth]
  );
  const spotlightDirect = useMemo(
    () => activeThisMonth.filter(s => s.calendar[currentMonth]?.includes('P') || s.calendar[currentMonth]?.includes('D')),
    [activeThisMonth, currentMonth]
  );
  const spotlightHarvest = useMemo(
    () => activeThisMonth.filter(s => s.calendar[currentMonth]?.includes('E')),
    [activeThisMonth, currentMonth]
  );

  // Timeline ordering & filtering
  const orderedDocumentation = useMemo(() => {
    const sections = documentationData as DocSection[];
    return timelineNewestFirst ? [...sections].reverse() : sections;
  }, [timelineNewestFirst]);

  const filteredTimeline = useMemo(() => {
    const query = searchTerm.toLowerCase().trim();
    return orderedDocumentation
      .map(section => {
        const isDateMatch = query && (
          section.date.toLowerCase().includes(query) ||
          section.formattedDate.toLowerCase().includes(query)
        );
        const matchingEntries = section.entries.filter(entry => {
          if (!query || isDateMatch) return true;
          return Boolean(entry.text && entry.text.toLowerCase().includes(query));
        });
        return { ...section, entries: matchingEntries };
      })
      .filter(section => section.entries.length > 0);
  }, [orderedDocumentation, searchTerm]);

  const allTimelineImages = useMemo(() => {
    return filteredTimeline.flatMap(section =>
      section.entries.flatMap(entry => entry.images)
    );
  }, [filteredTimeline]);

  const overview = useMemo(() => findOverview(seasons, season), [seasons, season]);
  const overviewDate = (documentationData as DocSection[]).find(section =>
    section.entries.some(entry => entry.images.includes(overview[0]?.photo))
  )?.formattedDate;
  const lightboxImages = lightboxFromOverview ? overview.map(o => o.photo) : allTimelineImages;
  const closeLightbox = useCallback(() => {
    setLightboxImage(null);
    setLightboxFromOverview(false);
  }, []);

  const handlePrevImage = useCallback(() => {
    if (!lightboxImage || lightboxImages.length === 0) return;
    const currentIndex = lightboxImages.indexOf(lightboxImage);
    if (currentIndex > 0) {
      setLightboxImage(lightboxImages[currentIndex - 1]);
    } else {
      setLightboxImage(lightboxImages[lightboxImages.length - 1]);
    }
  }, [lightboxImage, lightboxImages]);

  const handleNextImage = useCallback(() => {
    if (!lightboxImage || lightboxImages.length === 0) return;
    const currentIndex = lightboxImages.indexOf(lightboxImage);
    if (currentIndex < lightboxImages.length - 1) {
      setLightboxImage(lightboxImages[currentIndex + 1]);
    } else {
      setLightboxImage(lightboxImages[0]);
    }
  }, [lightboxImage, lightboxImages]);

  // Keyboard navigation for Lightbox & Modals
  useEffect(() => {
    if (!lightboxImage) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        closeLightbox();
      } else if (e.key === 'ArrowLeft') {
        e.preventDefault();
        handlePrevImage();
      } else if (e.key === 'ArrowRight') {
        e.preventDefault();
        handleNextImage();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [closeLightbox, lightboxImage, handlePrevImage, handleNextImage]);

  const handleSaveBedsToCloud = async () => {
    setIsSyncing(true);
    try {
      const response = await fetch('/api/save-beds', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ seasons }),
      });
      if (response.ok) {
        alert("Planung lokal in src/beds_data.json gesichert! Jetzt einfach 'push' anweisen, damit es online erscheint.");
      } else {
        alert("Speichern in Datei ist nur im lokalen Entwicklungsmodus (npm run dev) verfügbar.");
      }
    } catch (err) {
      console.error(err);
      alert("Speichern in Datei ist nur im lokalen Entwicklungsmodus verfügbar.");
    } finally {
      setIsSyncing(false);
    }
  };

  // Seasons in src/beds_data.json would come back, so only added ones can be deleted
  const canDeleteSeason = !(season in fileSeasons) && (season in cloudPlans ? savesOnline : !isPublishedSeason);

  const handleResetBedsToDefault = async () => {
    if (canDeleteSeason) {
      const isOnline = season in cloudPlans;
      const where = isOnline ? 'Sie verschwindet auf allen Geräten.' : 'Sie ist nur in diesem Browser gespeichert.';
      if (!window.confirm(`Saison ${season} mit allen Beeten löschen? ${where}`)) return;
      if (isOnline) {
        try {
          await deletePlan(season);
        } catch (err) {
          console.error(err);
          alert('Löschen hat nicht geklappt. Bitte später noch einmal versuchen.');
          return;
        }
        setCloudPlans(({ [season]: _deleted, ...others }) => others);
      }
      const { [season]: _removed, ...rest } = seasons;
      forgetSeason(season);
      setSeasons(rest);
      setSeason(defaultSeason(Object.keys(rest)));
      return;
    }
    if (!window.confirm(`Lokale Beet-Änderungen für ${season} verwerfen und den ${season in cloudPlans ? 'online gespeicherten Stand' : 'gespeicherten Stand aus GitHub'} laden?`)) return;
    setBeds(publishedLocal[season]);
    markPlanDecided();
  };

  const handleAddSeason = () => {
    const latest = seasons[seasonYears[seasonYears.length - 1]];
    setSeasons(prev => ({ ...prev, [nextSeason]: emptySeasonFrom(latest) }));
    setSeason(nextSeason);
  };

  const handleAddBed = () => {
    setBeds([...beds, { id: generateId(), name: `Beet ${beds.length + 1}`, rows: [], images: [] }]);
  };

  const handleRemoveBed = (id: string) => {
    const bed = beds.find(b => b.id === id);
    if (bed && bed.rows.length > 0 && !window.confirm(`"${bed.name}" wirklich löschen?`)) return;
    setBeds(beds.filter(b => b.id !== id));
  };

  const handleUpdateBedName = (id: string, name: string) => {
    setBeds(beds.map(b => b.id === id ? { ...b, name } : b));
  };

  const handleMoveBed = (id: string, direction: 'up' | 'down') => {
    const index = beds.findIndex(b => b.id === id);
    if (index === -1) return;
    if (direction === 'up' && index === 0) return;
    if (direction === 'down' && index === beds.length - 1) return;

    const newBeds = [...beds];
    const targetIndex = direction === 'up' ? index - 1 : index + 1;
    [newBeds[index], newBeds[targetIndex]] = [newBeds[targetIndex], newBeds[index]];
    setBeds(newBeds);
  };

  const handleAddRow = (bedId: string, seedName: string) => {
    if (seedName === "ADD_NEW") {
      setSeedToEdit(null);
      setIsAddModalOpen(true);
      return;
    }
    setBeds(beds.map(b => b.id === bedId ? { ...b, rows: [...b.rows, { seedName }] } : b));
  };

  const handleRemoveRow = (bedId: string, rowIndex: number) => {
    setBeds(beds.map(b => b.id === bedId ? { ...b, rows: b.rows.filter((_, i) => i !== rowIndex) } : b));
  };

  const openGallery = (bed: Bed, year = season) => {
    setGalleryPastYear(year === season ? null : year);
    setSelectedBedForGallery(bed);
  };

  const handleAddImageToBed = (bedId: string) => {
    const url = window.prompt("Bitte Bild-URL eingeben (z.B. von einem Cloud-Speicher):");
    if (url) {
      setBeds(beds.map(b => b.id === bedId ? { ...b, images: [...(b.images || []), url] } : b));
      if (selectedBedForGallery?.id === bedId) {
        setSelectedBedForGallery(prev => prev ? { ...prev, images: [...(prev.images || []), url] } : null);
      }
    }
  };

  const handleRemoveImageFromBed = (bedId: string, imageUrl: string) => {
    if (!window.confirm("Bild wirklich löschen?")) return;
    setBeds(beds.map(b => b.id === bedId ? { ...b, images: (b.images || []).filter(img => img !== imageUrl) } : b));
    if (selectedBedForGallery?.id === bedId) {
      setSelectedBedForGallery(prev => prev ? { ...prev, images: (prev.images || []).filter(img => img !== imageUrl) } : null);
    }
  };

  const fetchAssets = async () => {
    try {
      const response = await fetch('/api/list-images');
      if (response.ok) {
        const files = await response.json();
        setAvailableAssets(files);
        setIsAssetSelectorOpen(true);
      }
    } catch (err) {
      console.error("Failed to fetch assets:", err);
    }
  };

  const handleAssetSelect = (filename: string) => {
    if (!selectedBedForGallery) return;
    const url = `/images/${filename}`;
    const bedId = selectedBedForGallery.id;

    setBeds(beds.map(b => b.id === bedId ? { ...b, images: [...(b.images || []), url] } : b));
    setSelectedBedForGallery(prev => prev ? { ...prev, images: [...(prev.images || []), url] } : null);
    setIsAssetSelectorOpen(false);
  };

  const handleAddSeed = async (e: React.FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    const formData = new FormData(e.currentTarget);

    const nutrientRaw = (formData.get('nutrientConsumption') as string) || '';
    const newSeed: SeedData = {
      name: (formData.get('name') as string).trim(),
      category: (formData.get('category') as SeedData['category']) || 'Gemüse',
      origin: (formData.get('origin') as string)?.trim() || 'Bingenheimer Saatgut',
      instructions: (formData.get('instructions') as string)?.trim() || '',
      calendar: {},
      goodNeighbors: (formData.get('goodNeighbors') as string).split(',').map(s => s.trim()).filter(Boolean),
      badNeighbors: (formData.get('badNeighbors') as string).split(',').map(s => s.trim()).filter(Boolean),
      ...(nutrientRaw ? { nutrientConsumption: nutrientRaw as SeedData['nutrientConsumption'] } : {}),
    };

    months.forEach(m => {
      const val = ((formData.get(`month-${m}`) as string) || '').trim().toUpperCase();
      if (val) newSeed.calendar[m] = val;
    });

    const oldName = seedToEdit?.name;
    const isRename = Boolean(oldName && oldName !== newSeed.name);
    if (newSeed.name !== oldName && seedMap.has(newSeed.name)) {
      alert(`"${newSeed.name}" gibt es schon. Bitte einen anderen Namen wählen.`);
      return;
    }

    if (!isDev) {
      // Online (Vercel): persist cleanly in browser localStorage
      const replaces = seedToEdit?.replaces
        ?? (isRename && staticSeedData.some(s => s.name === oldName) ? oldName : undefined);
      if (replaces && replaces !== newSeed.name) newSeed.replaces = replaces;

      setCustomSeeds(prev => [...prev.filter(s => s.name !== (oldName || newSeed.name)), newSeed]);
      if (isRename) setSeasons(prev => mapSeasons(prev, b => renameSeedInBeds(b, oldName!, newSeed.name)));
      setIsAddModalOpen(false);
      setSeedToEdit(null);
      return;
    }

    try {
      const response = await fetch('/api/save-seed', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          seed: newSeed,
          oldName
        }),
      });

      if (response.ok) {
        if (isRename) {
          // The server renamed the variety in src/beds_data.json too; keep local edits in step
          // Plans saved online still have the old name until this edit is saved there
          const rename = (all: Seasons, skipOnline = false): Seasons => Object.fromEntries(
            Object.entries(all).map(([year, b]) =>
              [year, skipOnline && year in cloudPlans ? b : renameSeedInBeds(b, oldName!, newSeed.name)])
          );
          persistSeasons(rename(seasons), rename(publishedSeasons, true), rename(publishedLocal, true), outdatedSeasons);
        }
        setIsAddModalOpen(false);
        setSeedToEdit(null);
        window.location.reload();
      } else {
        const errorData = await response.json();
        alert(`Fehler beim Speichern: ${errorData.error || response.statusText}`);
      }
    } catch (err) {
      console.error(err);
      alert('Ein Netzwerkfehler ist aufgetreten.');
    }
  };

  const handleDeleteSeed = async (name: string) => {
    if (!window.confirm(`Möchtest du "${name}" wirklich löschen?`)) return;

    if (!isDev) {
      const custom = customSeeds.find(s => s.name === name);
      if (custom) {
        // Undo a local rename: the built-in variety comes back, also in the beds
        if (custom.replaces) {
          setSeasons(prev => mapSeasons(prev, b => renameSeedInBeds(b, name, custom.replaces!)));
        }
        setCustomSeeds(prev => prev.filter(s => s.name !== name));
        setSelectedSeed(null);
      } else {
        alert('Vordefiniertes Saatgut kann nur im lokalen Entwicklungsmodus gelöscht werden.');
      }
      return;
    }

    try {
      const response = await fetch('/api/delete-seed', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ name }),
      });

      if (response.ok) {
        setSelectedSeed(null);
        window.location.reload();
      } else {
        const errorData = await response.json().catch(() => null);
        alert(`Löschen fehlgeschlagen: ${errorData?.error || response.statusText}`);
      }
    } catch (err) {
      console.error(err);
      alert('Ein Netzwerkfehler ist aufgetreten.');
    }
  };

  const handleSync = async () => {
    setIsSyncing(true);
    try {
      await fetch('/api/trigger-sync', { method: 'POST' });
      setTimeout(() => setIsSyncing(false), 2000);
    } catch {
      setIsSyncing(false);
    }
  };

  const scrollToSection = (id: string) => {
    document.getElementById(id)?.scrollIntoView({ behavior: 'smooth', block: 'start' });
  };

  const scrollToTimelineDate = (date: string) => {
    const el = document.getElementById(`timeline-section-${date}`);
    if (el) {
      el.scrollIntoView({ behavior: 'smooth', block: 'start' });
    }
  };

  return (
    <div className="app-container">
      <header className="header">
        <div className="logo">
          <Leaf className="logo-icon" />
          <h1>GartenPlaner</h1>
        </div>
        <div className="header-actions">
          <div className="search-bar">
            <Search size={20} />
            <input
              type="text"
              placeholder={activeTab === 'planer' ? "Saatgut oder Herkunft suchen..." : "Dokumentation suchen..."}
              value={searchTerm}
              onChange={(e) => setSearchTerm(e.target.value)}
            />
            {searchTerm && (
              <button className="clear-search-btn" onClick={() => setSearchTerm('')} title="Suche leeren">
                <X size={14} />
              </button>
            )}
          </div>
          <button className="sync-btn" onClick={() => window.open('/2024_Aussaatkalender-Bingenheimer-Saatgut.pdf', '_blank')}>
            <Calendar size={20} /> Kalender (PDF)
          </button>
          <button className="sync-btn" onClick={() => window.open('/Mischkulturen.pdf', '_blank')}>
            <Leaf size={20} /> Mischkulturen (PDF)
          </button>
          {isDev && (
            <>
              <button className={`sync-btn ${isSyncing ? 'loading' : ''}`} onClick={handleSync} disabled={isSyncing}>
                <RefreshCw size={20} /> {isSyncing ? 'Synchronisiere...' : 'Synchronisieren'}
              </button>
              <button className={`sync-btn save-beds-btn ${isSyncing ? 'loading' : ''}`} onClick={handleSaveBedsToCloud} disabled={isSyncing}>
                <Cloud size={20} /> {isSyncing ? 'Sichere...' : 'Planung sichern'}
              </button>
            </>
          )}
          <button className="add-btn" onClick={() => { setSeedToEdit(null); setIsAddModalOpen(true); }}>
            <Plus size={20} /> Saatgut hinzufügen
          </button>
        </div>
      </header>

      <div className="tab-navigation">
        <button
          className={`tab-btn ${activeTab === 'planer' ? 'active' : ''}`}
          onClick={() => setActiveTab('planer')}
        >
          <Leaf size={18} /> Planer & Kalender
        </button>
        <button
          className={`tab-btn ${activeTab === 'doku' ? 'active' : ''}`}
          onClick={() => { setActiveTab('doku'); setSearchTerm(''); }}
        >
          <Camera size={18} /> Foto-Dokumentation 2026
        </button>
      </div>

      <main className="main-content">
        {activeTab === 'planer' ? (
          <>
            <nav className="section-jump-bar" aria-label="Bereiche">
              <button onClick={() => scrollToSection('section-spotlight')}>Jetzt</button>
              <button onClick={() => scrollToSection('section-calendar')}>Kalender</button>
              <button onClick={() => scrollToSection('section-beds')}>Beete</button>
            </nav>

            {planOutdated && (
              <div className="plan-notice" role="status">
                <p>
                  <strong>Der {season in cloudPlans ? 'online gespeicherte' : 'veröffentlichte'} Beetplan {season} weicht von deinem ab.</strong> In diesem Browser
                  ist noch ein eigener Stand gespeichert. Welchen möchtest du verwenden?
                </p>
                <div className="plan-notice-actions">
                  <button className="primary" onClick={() => { setBeds(publishedLocal[season] ?? []); markPlanDecided(); }}>
                    {season in cloudPlans ? 'Online-Plan laden' : 'Veröffentlichten Plan laden'}
                  </button>
                  <button onClick={markPlanDecided}>Meinen Stand behalten</button>
                </div>
              </div>
            )}

            <section className="dashboard-hero">
              <div className="hero-text">
                <h2>Willkommen zurück, Gärtner!</h2>
                <div className="month-picker-container">
                  <span>Es ist</span>
                  <select
                    value={currentMonth}
                    onChange={(e) => setCurrentMonth(e.target.value)}
                    className="hero-month-select"
                  >
                    {months.map(m => (
                      <option key={m} value={m}>
                        {monthNamesFull[m]?.name || m}
                      </option>
                    ))}
                  </select>
                  <span>. {monthNamesFull[currentMonth]?.desc}</span>
                </div>
              </div>
              <div className="month-stats">
                <div className="stat-card">
                  <Sprout />
                  <span>{activeThisMonth.length} Pflanzen aktiv</span>
                </div>
              </div>
            </section>

            <section className="spotlight" id="section-spotlight">
              <div className="section-header">
                <h3>🌱 Was du jetzt tun kannst ({monthNamesFull[currentMonth]?.name || currentMonth})</h3>
                <button
                  className={`filter-chip ${spotlightOnlyBeds ? 'active' : ''}`}
                  onClick={() => setSpotlightOnlyBeds(prev => !prev)}
                >
                  {spotlightOnlyBeds ? `✓ Nur meine Beete ${season}` : `Nur meine Beete ${season} anzeigen`}
                </button>
              </div>
              <div className="spotlight-grid">
                <div className="spotlight-card indoor">
                  <h4>Voranzucht (Haus) <span className="spotlight-count">{spotlightIndoor.length}</span></h4>
                  {spotlightIndoor.length === 0 ? (
                    <p className="spotlight-empty">Keine Voranzucht in diesem Monat.</p>
                  ) : (
                    <ul>
                      {spotlightIndoor.map(s => (
                        <li key={s.name} onClick={() => setSelectedSeed(s)} className="clickable-seed">
                          {s.name} {!s.instructions && <span className="pending-dot" title="Forschung ausstehend" />}
                        </li>
                      ))}
                    </ul>
                  )}
                </div>
                <div className="spotlight-card direct">
                  <h4>Aussaat / Pflanzung (Beet) <span className="spotlight-count">{spotlightDirect.length}</span></h4>
                  {spotlightDirect.length === 0 ? (
                    <p className="spotlight-empty">Keine Direktsaat oder Pflanzung in diesem Monat.</p>
                  ) : (
                    <ul>
                      {spotlightDirect.map(s => (
                        <li key={s.name} onClick={() => setSelectedSeed(s)} className="clickable-seed">
                          {s.name} {!s.instructions && <span className="pending-dot" title="Forschung ausstehend" />}
                        </li>
                      ))}
                    </ul>
                  )}
                </div>
                <div className="spotlight-card harvest">
                  <h4>Ernte (E) <span className="spotlight-count">{spotlightHarvest.length}</span></h4>
                  {spotlightHarvest.length === 0 ? (
                    <p className="spotlight-empty">Keine Ernte in diesem Monat.</p>
                  ) : (
                    <ul>
                      {spotlightHarvest.map(s => (
                        <li key={s.name} onClick={() => setSelectedSeed(s)} className="clickable-seed">
                          {s.name} {!s.instructions && <span className="pending-dot" title="Forschung ausstehend" />}
                        </li>
                      ))}
                    </ul>
                  )}
                </div>
              </div>
            </section>

            <section className="calendar-section" id="section-calendar">
              <div className="section-header">
                <h3>📅 Anbaukalender <span className="count-subtitle">({filteredSeeds.length} von {allSeeds.length} Sorten)</span></h3>
                <div className="calendar-legend">
                  <span className="legend-item"><span className="badge v">V</span> Voranzucht</span>
                  <span className="legend-item"><span className="badge d">D</span> Direktsaat</span>
                  <span className="legend-item"><span className="badge p">P</span> Pflanzung</span>
                  <span className="legend-item"><span className="badge e">E</span> Ernte</span>
                </div>
              </div>

              <div className="filter-bar">
                <div className="filter-group">
                  {CATEGORIES.map(cat => (
                    <button
                      key={cat}
                      className={`filter-chip ${categoryFilter === cat ? 'active' : ''}`}
                      onClick={() => setCategoryFilter(cat)}
                    >
                      {cat}
                    </button>
                  ))}
                </div>
                <div className="filter-group">
                  {NUTRIENT_LEVELS.map(level => (
                    <button
                      key={level}
                      className={`filter-chip nutrient ${nutrientFilter === level ? 'active' : ''}`}
                      onClick={() => setNutrientFilter(level)}
                    >
                      {level === 'Alle' ? 'Alle Zehrer' : level}
                    </button>
                  ))}
                  <button
                    className={`filter-chip ${onlyBedSeeds ? 'active' : ''}`}
                    onClick={() => setOnlyBedSeeds(prev => !prev)}
                  >
                    {onlyBedSeeds ? `✓ In meinen Beeten ${season}` : `In meinen Beeten ${season}`}
                  </button>
                </div>
              </div>

              <div className="table-wrapper">
                <table className="calendar-table">
                  <thead>
                    <tr>
                      <th>Saatgut</th>
                      {months.map(m => (
                        <th key={m} className={m === currentMonth ? 'current-col' : ''}>{m}</th>
                      ))}
                    </tr>
                  </thead>
                  <tbody>
                    {filteredSeeds.length === 0 ? (
                      <tr>
                        <td colSpan={13} className="empty-table-cell">
                          Keine Sorten für die aktuelle Filterauswahl gefunden.
                        </td>
                      </tr>
                    ) : (
                      filteredSeeds.map(seed => (
                        <tr key={seed.name} onClick={() => setSelectedSeed(seed)}>
                          <td className="seed-name">
                            <div className="seed-name-main">
                              {seed.name}
                              {!seed.instructions && <span className="pending-badge">Pendent</span>}
                              {seed.nutrientConsumption && (
                                <span
                                  className={`nutrient-badge mini ${seed.nutrientConsumption.toLowerCase()}`}
                                  title={seed.nutrientConsumption}
                                >
                                  {seed.nutrientConsumption === 'Schwachzehrer' ? 'W' : seed.nutrientConsumption[0]}
                                </span>
                              )}
                            </div>
                            <Info size={14} className="info-trigger" />
                          </td>
                          {months.map(m => {
                            const type = seed.calendar[m];
                            return (
                              <td key={m} className={`cell ${type ? 'active' : ''} ${m === currentMonth ? 'current-col' : ''}`}>
                                {type && <span className={`badge ${type.includes('V') ? 'v' : ''} ${type.includes('D') ? 'd' : ''} ${type.includes('P') ? 'p' : ''} ${type.includes('E') ? 'e' : ''}`}>{type}</span>}
                              </td>
                            );
                          })}
                        </tr>
                      ))
                    )}
                  </tbody>
                </table>
              </div>
            </section>

            <section className="beds-section" id="section-beds">
              <div className="section-header">
                <h3>🧺 Meine Beete {season}</h3>
                <div className="beds-header-actions">
                  {(canDeleteSeason || (hasLocalBedChanges && !savesOnline)) && (
                    <button className="reset-beds-btn" onClick={handleResetBedsToDefault} title={canDeleteSeason ? 'Diese Saison löschen' : 'Auf gespeicherten Stand zurücksetzen'}>
                      {canDeleteSeason ? <Trash2 size={16} /> : <RotateCcw size={16} />} {canDeleteSeason ? 'Saison löschen' : 'Zurücksetzen'}
                    </button>
                  )}
                  <button className="add-bed-btn" onClick={handleAddBed}>
                    <Plus size={18} /> Beet hinzufügen
                  </button>
                </div>
              </div>
              {supabase && (
                <div className={`cloud-bar ${savesOnline ? 'online' : ''}`}>
                  {savesOnline ? <Cloud size={18} /> : <CloudOff size={18} />}
                  <span role="status">
                    {!canSave
                      ? (hasUnsaved
                          ? 'Deine Änderungen sind nur auf diesem Gerät. Melde dich an, um sie überall zu haben.'
                          : 'Zum Ändern auf allen Geräten bitte anmelden.')
                      : cloudStatus === 'forbidden'
                        ? 'Der Online-Speicher lässt keine Änderungen zu. Sie bleiben auf diesem Gerät.'
                        : cloudStatus === 'offline'
                          ? 'Online-Speicher nicht erreichbar. Änderungen bleiben auf diesem Gerät und werden später gesichert.'
                          : planOutdated
                            ? 'Bitte oben wählen, welcher Plan gelten soll.'
                            : hasUnsaved || cloudStatus === 'loading'
                              ? 'Wird abgeglichen …'
                              : 'Auf allen Geräten gespeichert.'}
                  </span>
                  {LOGIN_REQUIRED && (session ? (
                    <button onClick={handleLogout}><LogOut size={16} /> Abmelden</button>
                  ) : (
                    <button onClick={() => { setLoginError(''); setIsLoginOpen(true); }}><LogIn size={16} /> Anmelden</button>
                  ))}
                </div>
              )}
              <div className="season-bar" role="group" aria-label="Saison">
                {seasonYears.map(year => (
                  <button
                    key={year}
                    className={`filter-chip ${year === season ? 'active' : ''}`}
                    aria-pressed={year === season}
                    onClick={() => setSeason(year)}
                  >
                    {year}
                  </button>
                ))}
                <button
                  className="filter-chip"
                  onClick={handleAddSeason}
                  title={`Saison ${nextSeason} mit denselben Beeten, aber ohne Pflanzen anlegen`}
                >
                  + {nextSeason}
                </button>
              </div>
              {overview.length > 0 && (
                <div className="garden-overview">
                  <h4>Gartenüberblick {overviewDate}</h4>
                  <div className="garden-overview-photos">
                    {overview.map(({ photo, thumb, label }) => (
                      <button
                        key={photo}
                        onClick={() => { setLightboxFromOverview(true); setLightboxImage(photo); }}
                        title="Foto vergrößern"
                      >
                        <img src={thumb} alt="" loading="lazy" />
                        <span>{label || 'Garten'}</span>
                      </button>
                    ))}
                  </div>
                </div>
              )}
              <div className="beds-grid">
                {beds.map((bed, index) => {
                  const bedSeedNames = bed.rows.map(r => r.seedName);
                  const lastYear = String(Number(season) - 1);
                  const lastYearPlants = Array.from(new Set(
                    (seasons[lastYear]?.find(b => b.id === bed.id)?.rows ?? []).map(r => r.seedName)
                  ));
                  const preview = findBedPreview(seasons, season, bed.id);
                  const isRotationOk = (seed: SeedData) => !findRotationConflict(seasons, season, bed.id, seed.name);
                  const fittingSeeds = allSeeds.filter(isRotationOk);
                  const conflictingSeeds = allSeeds.filter(s => !isRotationOk(s));
                  return (
                    <div key={bed.id} className="bed-card">
                      {preview && (
                        <button
                          className="bed-preview"
                          onClick={() => openGallery(preview.bed, preview.year)}
                          title={`Fotos ${preview.year} ansehen`}
                          aria-label={`${bed.name}: Fotos ${preview.year} ansehen`}
                        >
                          <img src={preview.url} alt="" loading="lazy" />
                          {preview.year !== season && <span className="bed-preview-year">{preview.year}</span>}
                        </button>
                      )}
                      <div className="bed-header">
                        <div className="bed-header-left">
                          <div className="bed-move-actions">
                            <button
                              className="move-bed-btn"
                              onClick={() => handleMoveBed(bed.id, 'up')}
                              disabled={index === 0}
                              title="Nach oben verschieben"
                            >
                              <ArrowUp size={14} />
                            </button>
                            <button
                              className="move-bed-btn"
                              onClick={() => handleMoveBed(bed.id, 'down')}
                              disabled={index === beds.length - 1}
                              title="Nach unten verschieben"
                            >
                              <ArrowDown size={14} />
                            </button>
                          </div>
                          <input
                            className="bed-name-input"
                            value={bed.name}
                            onChange={(e) => handleUpdateBedName(bed.id, e.target.value)}
                            aria-label={`Name von Beet ${index + 1}`}
                            title="Beetname bearbeiten"
                          />
                          <button
                            className={`gallery-trigger-btn ${(bed.images && bed.images.length > 0) ? 'has-images' : ''}`}
                            onClick={() => openGallery(bed)}
                            title="Galerie öffnen"
                          >
                            <Camera size={16} />
                            {bed.images && bed.images.length > 0 && <span className="image-count">{bed.images.length}</span>}
                          </button>
                        </div>
                        <button className="remove-bed-btn" onClick={() => handleRemoveBed(bed.id)} title="Beet löschen">
                          <X size={16} />
                        </button>
                      </div>
                      <div className="bed-content">
                        {lastYearPlants.length > 0 && (
                          <p className="bed-history"><strong>{lastYear}:</strong> {lastYearPlants.join(', ')}</p>
                        )}
                        <div className="bed-rows-list">
                          {bed.rows.map((row, rowIndex) => {
                            const { status, reason } = evaluateCompanion(row.seedName, bedSeedNames, allSeeds);
                            const seed = seedMap.get(row.seedName);
                            const rotation = findRotationConflict(seasons, season, bed.id, row.seedName);
                            return (
                              <div
                                key={`${bed.id}-row-${rowIndex}`}
                                className={`bed-row status-${status} ${rotation ? 'rotation-conflict' : ''}`}
                                title={reason}
                              >
                                <span className="row-number">{rowIndex + 1}</span>
                                <div className="row-seed-tag">
                                  <div
                                    className={`row-seed-info-wrapper ${seed ? 'clickable-row-seed' : ''}`}
                                    onClick={() => seed && setSelectedSeed(seed)}
                                  >
                                    {seed?.nutrientConsumption && (
                                      <span
                                        className={`nutrient-badge mini ${seed.nutrientConsumption.toLowerCase()}`}
                                        title={seed.nutrientConsumption}
                                      >
                                        {seed.nutrientConsumption === 'Schwachzehrer' ? 'W' : seed.nutrientConsumption[0]}
                                      </span>
                                    )}
                                    <span>
                                      {row.seedName}
                                      {rotation && (
                                        <small className="rotation-warning">
                                          ⚠ {rotation.year} hier: {rotation.plants.join(', ')} ({rotation.family}, {rotation.pause} Jahre Pause)
                                        </small>
                                      )}
                                    </span>
                                  </div>
                                  <button
                                    className="remove-row-btn"
                                    onClick={() => handleRemoveRow(bed.id, rowIndex)}
                                    title="Reihe entfernen"
                                  >
                                    <X size={12} />
                                  </button>
                                </div>
                              </div>
                            );
                          })}
                        </div>
                        <select
                          value=""
                          onChange={(e) => handleAddRow(bed.id, e.target.value)}
                          className="bed-select add-to-bed"
                        >
                          <option value="" disabled>+ Reihe hinzufügen</option>
                          <optgroup label="Optionen">
                            <option value="ADD_NEW">+ Neue Pflanze anlegen...</option>
                          </optgroup>
                          <optgroup label={conflictingSeeds.length > 0 ? 'Passt zur Fruchtfolge' : 'Saatgut'}>
                            {fittingSeeds.map(seed => (
                              <option key={seed.name} value={seed.name}>{seed.name}</option>
                            ))}
                          </optgroup>
                          {conflictingSeeds.length > 0 && (
                            <optgroup label="⚠ Anbaupause noch nicht um">
                              {conflictingSeeds.map(seed => (
                                <option key={seed.name} value={seed.name}>{seed.name}</option>
                              ))}
                            </optgroup>
                          )}
                        </select>
                      </div>
                    </div>
                  );
                })}
              </div>
            </section>
          </>
        ) : (
          <div className="documentation-timeline-container">
            <header className="timeline-header">
              <div className="timeline-header-top">
                <div>
                  <h2>Foto-Dokumentation & Gartentagebuch 2026</h2>
                  <p className="timeline-intro">
                    Alle chronologischen Einträge und {allTimelineImages.length} Fotos der Saison 2026 — per Klick oder Pfeiltasten vergrößerbar.
                  </p>
                </div>
                <button
                  className="sync-btn"
                  onClick={() => setTimelineNewestFirst(prev => !prev)}
                >
                  <ArrowUpDown size={18} /> {timelineNewestFirst ? 'Neueste zuerst' : 'Älteste zuerst'}
                </button>
              </div>
              {filteredTimeline.length > 1 && (
                <div className="timeline-jump-bar">
                  {filteredTimeline.map(section => (
                    <button
                      key={section.date}
                      className="timeline-jump-pill"
                      onClick={() => scrollToTimelineDate(section.date)}
                    >
                      {section.formattedDate.replace(' 2026', '')}
                    </button>
                  ))}
                </div>
              )}
            </header>

            <div className="timeline-wrapper">
              {filteredTimeline.length === 0 ? (
                <div className="empty-timeline">
                  <Search size={48} className="empty-icon" />
                  <p>Keine Einträge für "{searchTerm}" gefunden.</p>
                </div>
              ) : (
                <div className="timeline">
                  {filteredTimeline.map(section => (
                    <div key={section.date} id={`timeline-section-${section.date}`} className="timeline-section">
                      <div className="timeline-date-marker">
                        <div className="timeline-date-bubble">
                          <span className="dot"></span>
                          <span className="date-text">{section.formattedDate}</span>
                        </div>
                      </div>

                      <div className="timeline-content-card">
                        {section.entries.map((entry, eIdx) => (
                          <div key={eIdx} className="timeline-entry">
                            {entry.text && (
                              <div className="timeline-text-bubble">
                                <span className="bubble-arrow"></span>
                                <p>{entry.text}</p>
                              </div>
                            )}

                            {entry.images && entry.images.length > 0 && (
                              <div className="timeline-image-grid">
                                {entry.images.map(img => (
                                  <div
                                    key={img}
                                    className="timeline-image-wrapper"
                                    onClick={() => setLightboxImage(img)}
                                  >
                                    <img
                                      src={`/images/${img}`}
                                      alt={entry.text || "Gartenentwicklung 2026"}
                                      loading="lazy"
                                    />
                                    <div className="image-overlay">
                                      <Search size={24} className="zoom-icon" />
                                      <span className="image-filename">{img}</span>
                                    </div>
                                  </div>
                                ))}
                              </div>
                            )}
                          </div>
                        ))}
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </div>
          </div>
        )}
      </main>

      {/* Login Modal */}
      {isLoginOpen && (
        <div className="modal-overlay" onClick={() => setIsLoginOpen(false)}>
          <div className="modal-content" role="dialog" aria-label="Anmelden" onClick={e => e.stopPropagation()}>
            <button className="close-btn" onClick={() => setIsLoginOpen(false)} title="Schließen"><X /></button>
            <h2>Anmelden</h2>
            <form onSubmit={handleLogin} className="add-form">
              <div className="form-group">
                <label htmlFor="login-email">E-Mail</label>
                <input id="login-email" name="email" type="email" autoComplete="username" required autoFocus />
              </div>
              <div className="form-group">
                <label htmlFor="login-password">Passwort</label>
                <input id="login-password" name="password" type="password" autoComplete="current-password" required />
              </div>
              {loginError && <p className="login-error" role="alert">{loginError}</p>}
              <button type="submit" className="submit-btn" disabled={isLoggingIn}>
                {isLoggingIn ? 'Wird angemeldet …' : 'Anmelden'}
              </button>
            </form>
          </div>
        </div>
      )}

      {/* Add / Edit Seed Modal */}
      {isAddModalOpen && (
        <div className="modal-overlay" onClick={() => { setIsAddModalOpen(false); setSeedToEdit(null); }}>
          <div className="modal-content add-modal" onClick={e => e.stopPropagation()}>
            <button className="close-btn" onClick={() => { setIsAddModalOpen(false); setSeedToEdit(null); }}><X /></button>
            <h2>{seedToEdit ? 'Saatgut bearbeiten' : 'Neues Saatgut'}</h2>
            <form onSubmit={handleAddSeed} className="add-form">
              <div className="form-group">
                <label>Name</label>
                <input name="name" required defaultValue={seedToEdit?.name || ''} placeholder="z.B. Tomate 'Rotkäppchen'" />
              </div>
              <div className="form-row form-row-3">
                <div className="form-group">
                  <label>Kategorie</label>
                  <select name="category" defaultValue={seedToEdit?.category || 'Gemüse'}>
                    <option value="Gemüse">Gemüse</option>
                    <option value="Kräuter">Kräuter</option>
                    <option value="Salat">Salat</option>
                    <option value="Blumen">Blumen</option>
                  </select>
                </div>
                <div className="form-group">
                  <label>Nährstoffbedarf</label>
                  <select name="nutrientConsumption" defaultValue={seedToEdit?.nutrientConsumption || ''}>
                    <option value="">Nicht angegeben</option>
                    <option value="Starkzehrer">Starkzehrer</option>
                    <option value="Mittelzehrer">Mittelzehrer</option>
                    <option value="Schwachzehrer">Schwachzehrer</option>
                  </select>
                </div>
                <div className="form-group">
                  <label>Herkunft/Ursprung</label>
                  <input name="origin" defaultValue={seedToEdit?.origin || 'Bingenheimer Saatgut'} placeholder="z.B. Bingenheimer Saatgut" />
                </div>
              </div>
              <div className="form-group">
                <label>Anbauhinweise</label>
                <textarea name="instructions" rows={3} defaultValue={seedToEdit?.instructions || ''} placeholder="Tipps zur Aussaat..."></textarea>
              </div>
              <div className="form-row">
                <div className="form-group">
                  <label>Gute Nachbarn (kommagetrennt)</label>
                  <input name="goodNeighbors" defaultValue={seedToEdit?.goodNeighbors?.join(', ') || ''} placeholder="Bohnen, Erbsen..." />
                </div>
                <div className="form-group">
                  <label>Schlechte Nachbarn (kommagetrennt)</label>
                  <input name="badNeighbors" defaultValue={seedToEdit?.badNeighbors?.join(', ') || ''} placeholder="Knoblauch, Zwiebeln..." />
                </div>
              </div>

              <div className="calendar-input-grid">
                <label style={{ gridColumn: '1 / -1' }}>Anbaukalender (V=Voranzucht, D=Direktsaat, P=Pflanzung, E=Ernte)</label>
                {months.map(m => (
                  <div key={m} className="month-input">
                    <span>{m}</span>
                    <input name={`month-${m}`} defaultValue={seedToEdit?.calendar[m] || ''} placeholder="V/D/P/E" maxLength={7} />
                  </div>
                ))}
              </div>

              <button type="submit" className="submit-btn">{seedToEdit ? 'Aktualisieren' : 'Speichern'}</button>
            </form>
          </div>
        </div>
      )}

      {/* Detail Modal */}
      {selectedSeed && (
        <div className="modal-overlay" onClick={() => setSelectedSeed(null)}>
          <div className="modal-content" onClick={e => e.stopPropagation()}>
            <button className="close-btn" onClick={() => setSelectedSeed(null)}><X /></button>
            <div className="modal-header-actions">
              <h2>{selectedSeed.name}</h2>
              <div className="action-buttons">
                <button
                  className="edit-seed-btn"
                  onClick={() => {
                    setSeedToEdit(selectedSeed);
                    setIsAddModalOpen(true);
                    setSelectedSeed(null);
                  }}
                  title="Bearbeiten"
                >
                  <Edit size={18} />
                </button>
                <button
                  className="delete-seed-btn"
                  onClick={() => handleDeleteSeed(selectedSeed.name)}
                  title="Löschen"
                >
                  <Trash2 size={18} />
                </button>
              </div>
            </div>
            <div className="tags-row">
              <span className="category-tag">{selectedSeed.category}</span>
              {selectedSeed.origin && (
                <span className="origin-tag">{selectedSeed.origin}</span>
              )}
              {selectedSeed.nutrientConsumption && (
                <span className={`nutrient-badge ${selectedSeed.nutrientConsumption.toLowerCase()}`}>
                  {selectedSeed.nutrientConsumption}
                </span>
              )}
            </div>

            <div className="instructions">
              <h4>Anbauhinweise</h4>
              <p>{selectedSeed.instructions || 'Noch keine Anbauhinweise hinterlegt.'}</p>
              <div className="variety-hint">
                <Info size={12} />
                <span>Hinweis: Anbauzeiträume können je nach Sorte variieren.</span>
              </div>
            </div>

            <div className="companion-planting">
              <div className="companion-block good">
                <h4><ThumbsUp size={16} /> Gute Nachbarn</h4>
                <p>{selectedSeed.goodNeighbors && selectedSeed.goodNeighbors.length > 0
                  ? selectedSeed.goodNeighbors.join(', ')
                  : 'Keine spezifischen Angaben'}</p>
              </div>
              <div className="companion-block bad">
                <h4><ThumbsDown size={16} /> Schlechte Nachbarn</h4>
                <p>{selectedSeed.badNeighbors && selectedSeed.badNeighbors.length > 0
                  ? selectedSeed.badNeighbors.join(', ')
                  : 'Keine spezifischen Angaben'}</p>
              </div>
            </div>

            <div className="mini-calendar">
              {months.map(m => (
                <div key={m} className={`mini-cell ${selectedSeed.calendar[m] ? 'active' : ''}`}>
                  <span className="month-name">{m}</span>
                  <span className="month-val">{selectedSeed.calendar[m] || '-'}</span>
                </div>
              ))}
            </div>
          </div>
        </div>
      )}

      {/* Gallery Modal */}
      {selectedBedForGallery && (
        <div className="modal-overlay" onClick={() => setSelectedBedForGallery(null)}>
          <div className="modal-content gallery-modal" onClick={e => e.stopPropagation()}>
            <button className="close-btn" onClick={() => setSelectedBedForGallery(null)}><X /></button>
            <div className="gallery-header">
              <h2>Entwicklung{galleryPastYear && ` ${galleryPastYear}`}: {selectedBedForGallery.name}</h2>
              {!galleryPastYear && <div className="gallery-actions">
                {isDev && (
                  <button
                    className="add-image-btn secondary"
                    onClick={fetchAssets}
                  >
                    <ImageIcon size={18} /> Asset wählen
                  </button>
                )}
                <button
                  className="add-image-btn"
                  onClick={() => handleAddImageToBed(selectedBedForGallery.id)}
                >
                  <Camera size={18} /> URL hinzufügen
                </button>
              </div>}
            </div>

            <div className="gallery-grid">
              {(!selectedBedForGallery.images || selectedBedForGallery.images.length === 0) ? (
                <div className="empty-gallery">
                  <ImageIcon size={48} />
                  <p>Noch keine Fotos für dieses Beet vorhanden.</p>
                </div>
              ) : (
                selectedBedForGallery.images.map((url, idx) => (
                  <div key={idx} className="gallery-item">
                    {imageErrors[url] ? (
                      <div className="broken-image">
                        <ImageIcon size={24} />
                        <span>Link ungültig</span>
                      </div>
                    ) : (
                      <img
                        src={url}
                        alt={`Entwicklung Schritt ${idx + 1}`}
                        onError={() => handleImageError(url)}
                      />
                    )}
                    {!galleryPastYear && (
                      <button
                        className="delete-image-btn"
                        onClick={() => handleRemoveImageFromBed(selectedBedForGallery.id, url)}
                      >
                        <Trash2 size={14} />
                      </button>
                    )}
                  </div>
                ))
              )}
            </div>
          </div>
        </div>
      )}

      {/* Asset Selector Modal */}
      {isAssetSelectorOpen && (
        <div className="modal-overlay asset-selector-overlay" onClick={() => setIsAssetSelectorOpen(false)}>
          <div className="modal-content asset-selector-modal" onClick={e => e.stopPropagation()}>
            <button className="close-btn" onClick={() => setIsAssetSelectorOpen(false)}><X /></button>
            <h2>Bilder aus /public/images/</h2>
            <p className="asset-hint">Kopiere deine Bilder in den Projektordner, um sie hier zu sehen.</p>
            <div className="asset-grid">
              {availableAssets.length === 0 ? (
                <div className="empty-assets">
                  <p>Keine Bilder im Ordner <code>public/images/</code> gefunden.</p>
                </div>
              ) : (
                availableAssets.map(file => (
                  <div key={file} className="asset-item" onClick={() => handleAssetSelect(file)}>
                    <img src={`/images/${file}`} alt={file} loading="lazy" />
                    <span className="asset-name">{file}</span>
                  </div>
                ))
              )}
            </div>
          </div>
        </div>
      )}

      {/* Lightbox Modal */}
      {lightboxImage && (
        <div className="lightbox-overlay" onClick={closeLightbox}>
          <button className="lightbox-close" onClick={closeLightbox} title="Schließen (Esc)">
            <X size={32} />
          </button>

          <button
            className="lightbox-nav prev"
            onClick={(e) => { e.stopPropagation(); handlePrevImage(); }}
            title="Vorheriges Bild (←)"
          >
            <ArrowLeft size={36} />
          </button>

          <div className="lightbox-content" onClick={(e) => e.stopPropagation()}>
            <img src={`/images/${lightboxImage}`} alt="Gartenansicht vergrößert" />
            <div className="lightbox-caption">
              {lightboxFromOverview
                ? `${overview.find(o => o.photo === lightboxImage)?.label || 'Garten'}, ${overviewDate}`
                : lightboxImage}{' '}
              ({lightboxImages.indexOf(lightboxImage) + 1} von {lightboxImages.length})
            </div>
          </div>

          <button
            className="lightbox-nav next"
            onClick={(e) => { e.stopPropagation(); handleNextImage(); }}
            title="Nächstes Bild (→)"
          >
            <ArrowRight size={36} />
          </button>
        </div>
      )}
    </div>
  );
}

export default App;
