/** How many rows a list page loads: `?take=`, in steps, never more than 5000. */
export function takeParam(value: string | undefined, step: number): number {
  // shortcut: the page reloads all rows each time; move to a cursor if 5000 is not enough.
  return Math.min(5000, Math.max(step, Math.floor(Number(value)) || step));
}
