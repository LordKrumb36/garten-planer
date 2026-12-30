import { Seasons } from './beds';

interface PlantFamily {
  name: string;
  /** Years a bed should rest before the same family returns */
  pause: number;
  keywords: string[];
}

// First match wins, so more specific names come first ("Feldsalat" and "Asia-Salat" before "Salat",
// "Salatgurke" via "gurke", "Zuckererbse" before "Hülsenfrüchte").
// Pauses: Landwirtschaftskammer Schleswig-Holstein, "Fruchtfolge im Garten"
// (at least 3 years, crucifers 4, peas 6-7); onions 4 as in our own seed data.
const FAMILIES: PlantFamily[] = [
  { name: 'Kapuzinerkressengewächse', pause: 3, keywords: ['kapuzinerkresse'] },
  { name: 'Windengewächse', pause: 3, keywords: ['süßkartoffel'] },
  { name: 'Baldriangewächse', pause: 3, keywords: ['feldsalat', 'baldrian'] },
  {
    name: 'Kreuzblütler',
    pause: 4,
    keywords: [
      'kohl', 'wirsing', 'brokkoli', 'pak choi', ' kale', 'asia-salat', 'asia salat', 'wasabino',
      'radies', 'rettich', 'rucola', 'senf', 'kresse', 'speiserübe', 'mairübe', 'steckrübe'
    ]
  },
  { name: 'Kürbisgewächse', pause: 3, keywords: ['gurke', 'zucchini', 'kürbis', 'melone'] },
  { name: 'Nachtschattengewächse', pause: 3, keywords: ['kartoffel', 'tomate', 'paprika', 'aubergine', 'chili', 'physalis'] },
  {
    name: 'Doldenblütler',
    pause: 3,
    keywords: ['möhre', 'karotte', 'sellerie', 'fenchel', 'petersilie', 'dill', 'kümmel', 'koriander', 'pastinake', 'kerbel']
  },
  { name: 'Erbsen', pause: 6, keywords: ['erbse'] },
  { name: 'Hülsenfrüchte', pause: 3, keywords: ['bohne', 'edamame', 'soja', 'lupine', 'klee', 'wicke'] },
  { name: 'Gänsefußgewächse', pause: 3, keywords: ['bete', 'beete', 'mangold', 'spinat', 'melde', 'rote rübe'] },
  { name: 'Lauchgewächse', pause: 4, keywords: ['lauch', 'porree', 'zwiebel', 'schalotte'] },
  {
    name: 'Korbblütler',
    pause: 3,
    keywords: [
      'salat', 'endivie', 'chicorée', 'radicchio', 'zuckerhut', 'schwarzwurzel', 'artischocke',
      'topinambur', 'sonnenblume', 'kamille', 'ringelblume', 'tagetes'
    ]
  },
  { name: 'Süßgräser', pause: 3, keywords: ['mais'] }
];

// May stay in the same bed for years: no warning when the very same plant is planned again
const PERENNIALS = ['artischocke', 'dost', 'wilder majoran', 'anis-ysop', 'winterheckenzwiebel', 'baldrian', 'muskatellersalbei'];

export function getFamily(plantName: string): PlantFamily | undefined {
  const name = plantName.toLowerCase();
  return FAMILIES.find(f => f.keywords.some(k => name.includes(k)));
}

const isPerennial = (plantName: string) => PERENNIALS.some(p => plantName.toLowerCase().includes(p));

// Peas have the longest pause of their own, but are legumes like beans
const LEGUMES = ['Erbsen', 'Hülsenfrüchte'];
const areRelated = (a: PlantFamily, b: PlantFamily) =>
  a.name === b.name || (LEGUMES.includes(a.name) && LEGUMES.includes(b.name));

export interface RotationConflict {
  year: string;
  plants: string[];
  family: string;
  pause: number;
}

/** Earlier plants of the same family in this bed whose growing break is not over yet (latest first). */
export function findRotationConflict(
  seasons: Seasons,
  season: string,
  bedId: string,
  plantName: string
): RotationConflict | null {
  const family = getFamily(plantName);
  if (!family) return null;

  const earlier = Object.keys(seasons).filter(y => y < season).sort().reverse();
  for (const year of earlier) {
    const gap = Number(season) - Number(year);
    const plants = new Set<string>();
    let pause = 0;
    for (const { seedName } of seasons[year].find(b => b.id === bedId)?.rows ?? []) {
      if (seedName === plantName && isPerennial(plantName)) continue;
      const other = getFamily(seedName);
      if (!other || !areRelated(family, other)) continue;
      // The long pea pause only counts between peas; otherwise the general legume pause applies
      const needed = family.name === other.name ? family.pause : 3;
      if (gap > needed) continue;
      plants.add(seedName);
      pause = Math.max(pause, needed);
    }
    if (plants.size > 0) {
      return {
        year,
        plants: [...plants],
        family: LEGUMES.includes(family.name) ? 'Hülsenfrüchte' : family.name,
        pause
      };
    }
  }
  return null;
}
