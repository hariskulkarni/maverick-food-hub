/** Does the name of a dish say meat, fish or egg? A green mark on such a dish is a serious mistake in India, and egg counts as non-veg. */
import { nameKey } from './menu-names';

const words = (text: string) => new Set(text.trim().split(/\s+/));
const MEAT = words(`
  nonveg nonvegetarian meat meatball meatloaf mince chicken chiken chikken chikan chickn murgh murg murgi murga kozhi koli natukodi nattukodi kukkad
  mutton muton matton muttan lamb goat gosht ghosht mangsho mamsam mamsa maamsam talakaya raan nalli paya bheja kaleji tangdi tangri
  beef pork bacon ham salami chorizo prosciutto turkey duck quail bater kadaknath hen
  fish machli machhli machhi macchi maach meen chepa chapala chepala prawn shrimp jhinga jheenga chingri royyala royyalu crab lobster squid calamari octopus oyster mussel clam seafood
  tuna salmon basa pomfret surmai rohu hilsa ilish pulasa koramenu vanjaram bangda bombil nethili karimeen anchovy sardine mackerel
`);
const EGG = words('egg anda ande guddu mutta omelette omelet omlet omlette');
/** Usually meat, but also sold as "Veg Keema" or "Paneer Steak". */
const USUALLY_MEAT = words('keema kheema qeema kima steak sausage pepperoni haleem nihari rogan galouti tunday burra seekh shami bolognese carbonara liver boneless bone boti wing');
const PLANT = words('veg vegetarian vegetable vegan mock soya soy paneer mushroom gobi cauliflower tofu jackfruit kathal');
/** "Mock Chicken": the word right before says that it is not meat. */
const NOT_REALLY = words('mock vegan vegetarian faux no without based');
/** Written together: "Eggroll", "Chickenburger", "Kodikura". */
const JOINED = /^(?:chicken|mutton|prawn|kodi|fish|egg(?!less|free|plant|fruit))/;
/** Hindi and Telugu, where endings join the word. */
const INDIC = /^(?:चिकन|मटन|मुर्ग|अंड|अण्ड|एग|मछली|फिश|झींगा|प्रॉन|गोश्त|मांस|कीमा|చికెన్|మటన్|కోడి|నాటుకోడి|గుడ్డు|కోడిగుడ్డు|ఎగ్(?!లెస్)|ఆమ్లెట్|చేప|ఫిష్|రొయ్య|ప్రాన్|పీత|మాంస|కీమా|నాన్వెజ్)/;

/** The parts of a name, each with its words. "Veg/Chicken" has two: one of them being vegetarian does not make the other so. */
const parts = (text: unknown): string[][] =>
  nameKey(text)
    .replace(/\bnon[\s-]*veg/g, 'nonveg').replace(/\bveg\s*-/g, 'veg/')
    .replace(/\begg[\s-]+(?=(?:plant|fruit)s?\b)/g, 'egg').replace(/\b(egg|meat|chicken|fish)[\s-]+(?:less|free)\b/g, '')
    .replace(/\b(?:goat(?:'s)? (?:cheese|milk)|oyster mushrooms?|turkey berr(?:y|ies))\b/g, '')
    .split(/[^\p{L}\p{M}\p{N}\s'’-]+|\s[-–]\s|\b(?:or|and|with|n)\b/u)
    .map((p) => p.replace(/(\p{L})(?=\p{N})|(\p{N})(?=\p{L})/gu, '$1$2 ').split(/[^\p{L}\p{M}\p{N}]+/u).filter(Boolean));

function partSaysNonVeg(all: string[]): boolean {
  const plant = all.some((w) => PLANT.has(w));
  return all.some((word, i) => {
    const w = word.replace(/(?<=..[^s])s$/, '');
    const before = all[i - 1] ?? '';
    if (NOT_REALLY.has(before)) return false;
    if (EGG.has(w)) return true;
    // "Veg Chicken 65" and "Soya Chicken" are sold as meat made of plants. "Mixed Veg Chicken" is not.
    if (before === 'soya' || (before === 'veg' && (i === 1 || all[i - 2] === 'pure'))) return JOINED.test(w) && w.startsWith('egg');
    return MEAT.has(w) || JOINED.test(w) || /.fish$/.test(w) || INDIC.test(w) || (USUALLY_MEAT.has(w) && !plant);
  });
}

/**
 * True when the name says meat, fish or egg. With a category, a name that says nothing either way follows it
 * ("Boneless Special" in "Chicken Starters"), unless the category has both kinds.
 */
export function saysNonVeg(name: unknown, category?: unknown): boolean {
  const own = parts(name);
  if (own.some(partSaysNonVeg)) return true;
  const isPlant = (p: string[]) => p.some((w) => PLANT.has(w) || w === 'eggless');
  if (!category || own.some(isPlant)) return false;
  const around = parts(category);
  return around.some(partSaysNonVeg) && !around.some(isPlant);
}

/** The mark to use: the one a person gave, or else non-veg when the name says so, or else null (nobody knows yet). */
export const markOf = (given: boolean | null | undefined, name: unknown, category?: unknown): boolean | null =>
  given ?? (saysNonVeg(name, category) ? false : null);
