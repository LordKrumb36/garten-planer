import { SeedData } from '../data';

const PLANT_GROUP_RULES: Array<{ group: string; keywords: string[] }> = [
  {
    group: 'kohl',
    keywords: [
      'kohlart', 'kohl', 'spitzkohl', 'rotkohl', 'weißkohl', 'weisskohl',
      'wirsing', 'brokkoli', 'blumenkohl', 'grünkohl', 'gruenkohl',
      'palmkohl', 'rosenkohl', 'pak choi', 'chinakohl', 'kohlrabi', 'kale'
    ]
  },
  {
    group: 'bohne',
    keywords: ['bohne', 'buschbohne', 'stangenbohne', 'dicke bohne', 'feuerbohne', 'edamame', 'soja']
  },
  {
    group: 'erbse',
    keywords: ['erbse', 'zuckererbse', 'markerbse']
  },
  {
    group: 'moehre',
    keywords: ['möhre', 'moehre', 'karotte']
  },
  {
    group: 'lauch',
    keywords: ['lauch', 'porree']
  },
  {
    group: 'zwiebel',
    keywords: ['zwiebel', 'heckenzwiebel', 'schalotte']
  },
  {
    group: 'bete',
    keywords: ['rote bete', 'rote beete', 'bunte bete', 'randen']
  },
  {
    group: 'sellerie',
    keywords: ['sellerie', 'stangensellerie', 'schnittsellerie', 'knollensellerie']
  },
  {
    group: 'tomate',
    keywords: ['tomate', 'wildtomate']
  },
  {
    group: 'gurke',
    keywords: ['gurke', 'salatgurke']
  },
  {
    group: 'salat',
    keywords: ['salat', 'kopfsalat', 'pflücksalat', 'asia-salat', 'asia salat', 'feldsalat', 'endivie', 'zichorie', 'chicorée', 'radicchio']
  },
  {
    group: 'radieschen',
    keywords: ['radies', 'rettich']
  },
  {
    group: 'fenchel',
    keywords: ['fenchel']
  },
  {
    group: 'sonnenblume',
    keywords: ['sonnenblume']
  },
  {
    group: 'kartoffel',
    keywords: ['kartoffel']
  },
  {
    group: 'koriander',
    keywords: ['koriander', 'coriandrum']
  },
  {
    group: 'mangold',
    keywords: ['mangold']
  },
  {
    group: 'spinat',
    keywords: ['spinat']
  },
  {
    group: 'mais',
    keywords: ['mais', 'zuckermais']
  },
  {
    group: 'zucchini',
    keywords: ['zucchini']
  },
  {
    group: 'kamille',
    keywords: ['kamille']
  },
  {
    group: 'kuemmel',
    keywords: ['kümmel', 'kuemmel']
  },
  {
    group: 'artischocke',
    keywords: ['artischocke']
  },
  {
    group: 'paprika',
    keywords: ['paprika']
  },
  {
    group: 'aubergine',
    keywords: ['aubergine']
  },
  {
    group: 'melone',
    keywords: ['melone']
  },
  {
    group: 'petersilie',
    keywords: ['petersilie']
  },
  {
    group: 'knoblauch',
    keywords: ['knobl']
  }
];

// Compound names that contain another plant's name but are a different plant
// ("Knoblauch" is not "Lauch", "Salatgurke" is a cucumber, not a salad)
const COMPOUND_ALIASES: Array<[RegExp, string]> = [
  [/knoblauch/g, 'knobl'],
  [/schnittlauch/g, 'schnittl'],
  [/bärlauch/g, 'bärl'],
  [/salatgurke/g, 'gurke']
];

function normalize(str: string): string {
  return COMPOUND_ALIASES.reduce(
    (s, [pattern, alias]) => s.replace(pattern, alias),
    str.toLowerCase().trim()
  );
}

function getPlantGroups(name: string): string[] {
  const n = normalize(name);
  const groups: string[] = [];
  for (const rule of PLANT_GROUP_RULES) {
    if (rule.keywords.some(kw => n.includes(kw))) {
      groups.push(rule.group);
    }
  }
  return groups;
}

function neighborMatchesPlant(neighborTerm: string, plantName: string): boolean {
  const term = normalize(neighborTerm);
  const plant = normalize(plantName);
  if (!term || !plant) return false;

  // Direct substring match either way (ignoring overly short terms)
  if (plant.includes(term) || (term.length >= 4 && term.includes(plant))) {
    return true;
  }

  // Group-based matching (e.g. "Kohlarten" <-> "Spitzkohl Berns", "Möhren" <-> "Karotten (Dehner)")
  const termGroups = getPlantGroups(term);
  const plantGroups = getPlantGroups(plant);
  if (termGroups.length > 0 && plantGroups.length > 0) {
    return termGroups.some(g => plantGroups.includes(g));
  }

  return false;
}

export interface CompanionResult {
  status: 'good' | 'bad' | 'neutral';
  reason: string;
  goodWith: string[];
  badWith: string[];
}

export function evaluateCompanion(
  seedName: string,
  bedSeedNames: string[],
  allSeeds: SeedData[]
): CompanionResult {
  const seed = allSeeds.find(s => s.name === seedName);
  const others = Array.from(new Set(bedSeedNames.filter(name => name !== seedName)));

  if (!seed || others.length === 0) {
    return {
      status: 'neutral',
      reason: others.length === 0 ? 'Einzelkultur im Beet' : 'Keine besonderen Wechselwirkungen bekannt',
      goodWith: [],
      badWith: []
    };
  }

  const badWith: string[] = [];
  const goodWith: string[] = [];

  for (const otherName of others) {
    const otherSeed = allSeeds.find(s => s.name === otherName);

    const isBadSelf = seed.badNeighbors?.some(bad => neighborMatchesPlant(bad, otherName)) ?? false;
    const isBadOther = otherSeed?.badNeighbors?.some(bad => neighborMatchesPlant(bad, seedName)) ?? false;

    if (isBadSelf || isBadOther) {
      badWith.push(otherName);
      continue;
    }

    const isGoodSelf = seed.goodNeighbors?.some(good => neighborMatchesPlant(good, otherName)) ?? false;
    const isGoodOther = otherSeed?.goodNeighbors?.some(good => neighborMatchesPlant(good, seedName)) ?? false;

    if (isGoodSelf || isGoodOther) {
      goodWith.push(otherName);
    }
  }

  if (badWith.length > 0) {
    const goodPart = goodWith.length > 0 ? ` | Gut: ${goodWith.join(', ')}` : '';
    return {
      status: 'bad',
      reason: `Schlechte Nachbarschaft: ${badWith.join(', ')}${goodPart}`,
      goodWith,
      badWith
    };
  }

  if (goodWith.length > 0) {
    return {
      status: 'good',
      reason: `Gute Nachbarschaft: ${goodWith.join(', ')}`,
      goodWith,
      badWith
    };
  }

  return {
    status: 'neutral',
    reason: 'Keine besonderen Wechselwirkungen bekannt',
    goodWith,
    badWith
  };
}
