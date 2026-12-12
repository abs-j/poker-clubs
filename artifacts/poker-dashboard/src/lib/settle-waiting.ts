/** Who is still holding up the money you are owed, added up across the games in view. */

export type WaitingEntry = { name: string; cents: number };

export function totalWaiting(entries: Array<{ waiting?: WaitingEntry[] }>): WaitingEntry[] {
  const byName = new Map<string, WaitingEntry>();
  for (const entry of entries) {
    for (const payer of entry.waiting ?? []) {
      const key = payer.name.trim().toLowerCase();
      const seen = byName.get(key);
      if (seen) seen.cents += payer.cents;
      else byName.set(key, { name: payer.name, cents: payer.cents });
    }
  }
  return [...byName.values()].sort((a, b) => b.cents - a.cents || a.name.localeCompare(b.name));
}
