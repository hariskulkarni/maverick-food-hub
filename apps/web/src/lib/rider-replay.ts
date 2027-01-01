interface TimedPoint { lat: number; lng: number; t: number }

/** The way in parts: a new part starts after each silence. The points may be thinned, so a silence can lie between any two of them. */
export function splitAtGaps<P extends TimedPoint>(points: P[], gaps: [number, number][]): P[][] {
  const parts: P[][] = [];
  points.forEach((p, i) => {
    const prev = points[i - 1];
    if (!prev || gaps.some(([from, to]) => from >= prev.t && from < p.t && to > prev.t)) parts.push([p]);
    else parts[parts.length - 1]!.push(p);
  });
  return parts;
}
