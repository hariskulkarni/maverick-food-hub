/** One line per food word: its spellings on menus, how people type it, and its Telugu names. */
const SAME = `
biryani biriyani briyani biriani బిర్యానీ బిర్యాని బిరియానీ బిరియాని
pulao pulav పులావ్ పలావ్
rice అన్నం రైస్
curd పెరుగు కర్డ్
chicken chiken చికెన్ కోడి
mutton మటన్
fish చేప చేపలు ఫిష్
prawn prawns రొయ్య రొయ్యలు
egg గుడ్డు కోడిగుడ్డు ఎగ్
paneer panneer panner పనీర్ పన్నీర్
mushroom మష్రూమ్ పుట్టగొడుగు పుట్టగొడుగులు
veg వెజ్
curry curries కర్రీ కర్రీస్ కూర కూరలు
masala మసాలా
butter బటర్
fry ఫ్రై వేపుడు
fried ఫ్రైడ్
kebab kabab కబాబ్ కబాబ్స్
tikka టిక్కా
tandoori తందూరీ
manchurian manchuria మంచూరియా మంచూరియన్
noodles నూడుల్స్
dosa dosai దోశ దోసె దోస
idli idly ఇడ్లీ ఇడ్లి
vada wada వడ
poori puri పూరీ
chapati chapathi చపాతీ
roti రోటీ రొట్టె రొట్టెలు
naan నాన్
bread బ్రెడ్
pizza పిజ్జా పిజా
burger బర్గర్
pasta పాస్తా
roll rolls రోల్ రోల్స్
bowl bowls బౌల్ బౌల్స్
soup soups సూప్ సూప్స్
salad salads సలాడ్ సలాడ్స్
starter starters స్టార్టర్ స్టార్టర్స్
thali థాలీ తాలీ
meal meals మీల్స్ భోజనం
combo కాంబో
dessert desserts డెజర్ట్ డెజర్ట్స్
sweet sweets స్వీట్ స్వీట్స్
beverage beverages drinks డ్రింక్స్
tea chai టీ చాయ్
coffee కాఫీ
juice జ్యూస్
lassi లస్సీ
`.trim().split('\n').map((line) => line.split(' '));
const spellings = new Map(SAME.flatMap((words) => words.map((w) => [w, words] as const)));

/** The words of a search, each with its other spellings. A text matches when it has every word in one of them. */
export function searchWords(query: string): string[][] {
  const words = query.toLowerCase().normalize('NFC').split(/\s+/).filter(Boolean).slice(0, 10);
  return words.map((w) => spellings.get(w.replace(/[\u200c\u200d]/g, '')) ?? [w]);
}

export const matchesSearch = (text: string, words: string[][]) => {
  const hay = text.toLowerCase();
  return words.every((same) => same.some((w) => hay.includes(w)));
};
