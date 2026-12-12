// Pure rules for scheduled games: checking what an admin entered, moving a repeating game on, and
// sorting RSVPs into in, waiting, maybe and out. Tested on their own.

export type Repeat = "none" | "weekly" | "fortnightly";
export type RsvpStatus = "in" | "maybe" | "out";
export const RSVP_STATUSES: RsvpStatus[] = ["in", "maybe", "out"];

export type ScheduleInput = {
  startsAt: Date;
  kind: "cash" | "tournament";
  title: string | null;
  location: string | null;
  buyInCents: number | null;
  stakes: string | null;
  note: string | null;
  repeat: Repeat;
  seats: number | null;
};

/** A game stays "upcoming" until this long after it starts, so tonight's game is still shown. */
export const GRACE_MS = 12 * 60 * 60 * 1000;
const DAY_MS = 24 * 60 * 60 * 1000;

const text = (value: unknown, max: number) => (typeof value === "string" && value.trim() ? value.trim().replace(/\s+/g, " ").slice(0, max) : null);

export function checkScheduleInput(body: unknown, now = new Date()): { value: ScheduleInput } | { error: string } {
  const input = (body ?? {}) as Record<string, unknown>;
  const startsAt = typeof input.startsAt === "string" ? new Date(input.startsAt) : null;
  if (!startsAt || Number.isNaN(startsAt.getTime())) return { error: "Choose the date and time." };
  if (startsAt.getTime() < now.getTime() - GRACE_MS) return { error: "That time has already passed." };
  if (startsAt.getTime() > now.getTime() + 400 * DAY_MS) return { error: "Choose a date within the next year." };
  let buyInCents: number | null = null;
  if (input.buyIn !== undefined && input.buyIn !== null && input.buyIn !== "") {
    const amount = Number(String(input.buyIn).replace(/[$,\s]/g, ""));
    if (!Number.isFinite(amount) || amount < 0 || amount > 100_000) return { error: "Check the buy-in." };
    buyInCents = Math.round(amount * 100) || null;
  }
  let seats: number | null = null;
  if (input.seats !== undefined && input.seats !== null && input.seats !== "") {
    seats = Number(input.seats);
    if (!Number.isInteger(seats) || seats < 2 || seats > 200) return { error: "Seats should be between 2 and 200." };
  }
  const repeat: Repeat = input.repeat === "weekly" || input.repeat === "fortnightly" ? input.repeat : "none";
  const stakes = text(input.stakes, 32);
  return {
    value: {
      startsAt,
      kind: input.kind === "tournament" ? "tournament" : "cash",
      title: text(input.title, 80),
      location: text(input.location, 120),
      buyInCents,
      stakes: input.kind === "tournament" ? null : stakes,
      note: text(input.note, 500),
      repeat,
      seats,
    },
  };
}

/** For a repeating game that has passed: its next date, or null when it doesn't repeat or hasn't passed. */
export function nextOccurrence(startsAt: Date, repeat: Repeat, now = new Date()): Date | null {
  if (repeat === "none" || startsAt.getTime() >= now.getTime() - GRACE_MS) return null;
  const step = (repeat === "weekly" ? 7 : 14) * DAY_MS;
  const behind = now.getTime() - GRACE_MS - startsAt.getTime();
  const steps = Math.floor(behind / step) + 1;
  return new Date(startsAt.getTime() + steps * step);
}

export type Rsvp = { name: string; status: RsvpStatus; updatedAt: Date };

/** In answers in the order they came; past the seat limit they wait, first come first served. */
export function sortRsvps(rsvps: Rsvp[], seats: number | null) {
  const byTime = [...rsvps].sort((a, b) => a.updatedAt.getTime() - b.updatedAt.getTime());
  const yes = byTime.filter((r) => r.status === "in").map((r) => r.name);
  const limit = seats ?? Number.POSITIVE_INFINITY;
  return {
    going: yes.slice(0, limit),
    waiting: yes.slice(limit),
    maybe: byTime.filter((r) => r.status === "maybe").map((r) => r.name),
    out: byTime.filter((r) => r.status === "out").map((r) => r.name),
  };
}
