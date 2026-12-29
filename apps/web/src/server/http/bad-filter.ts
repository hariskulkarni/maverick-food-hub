/** A 400 when a list filter in the address is not a date, or not one of its choices. Else null. */
export function badFilter(sp: URLSearchParams, dates: string[], choices: Record<string, object> = {}): Response | null {
  const bad = dates.find((k) => sp.get(k) && Number.isNaN(new Date(sp.get(k)!).getTime()))
    ?? Object.keys(choices).find((k) => sp.get(k) && !Object.values(choices[k]).includes(sp.get(k)));
  return bad ? Response.json({ error: `Invalid value for ${bad}.` }, { status: 400 }) : null;
}
