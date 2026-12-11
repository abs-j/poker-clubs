/**
 * Splits a shortfall (more paid out than came in) evenly across the players picked to give it back,
 * in cents, never taking more than a player cashed out. Returns null when the picked players
 * together cashed out less than the shortfall.
 */
export function splitShortfall(gapCents: number, takers: Array<{ name: string; cashOutCents: number }>): Array<{ name: string; cents: number }> | null {
  const taken = new Map<string, number>();
  let left = gapCents;
  let open = takers.filter((t) => t.cashOutCents > 0);
  while (left > 0 && open.length > 0) {
    const each = Math.floor(left / open.length);
    const extra = left - each * open.length;
    let progressed = 0;
    open = open.filter((t, index) => {
      const room = t.cashOutCents - (taken.get(t.name) ?? 0);
      const take = Math.min(room, each + (index < extra ? 1 : 0));
      taken.set(t.name, (taken.get(t.name) ?? 0) + take);
      progressed += take;
      return room - take > 0;
    });
    left -= progressed;
    if (progressed === 0) break;
  }
  if (left > 0) return null;
  return [...taken.entries()].filter(([, cents]) => cents > 0).map(([name, cents]) => ({ name, cents }));
}
