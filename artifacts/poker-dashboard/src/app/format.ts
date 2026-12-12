// Formatting shared by every screen: money in the club's currency, names, dates and colours.
import { currencySymbol, moneyFormatter } from "@/lib/club-format";

const MINUS = "−";

/** "$20" or "$20.50"; whole amounts drop the cents. */
export function money(value: number, signed = false): string {
  const abs = Math.abs(value || 0);
  const whole = Math.abs(abs - Math.round(abs)) < 0.005;
  const text = moneyFormatter(whole ? 0 : 2).format(whole ? Math.round(abs) : abs);
  if (signed) return (value > 0.004 ? "+" : value < -0.004 ? MINUS : "") + text;
  return (value < -0.004 ? MINUS : "") + text;
}

/** "$1.2k" for big totals in tight spaces. */
export function shortMoney(value: number, signed = false): string {
  const abs = Math.abs(value);
  const sign = signed ? (value > 0.004 ? "+" : value < -0.004 ? MINUS : "") : value < -0.004 ? MINUS : "";
  if (abs >= 10_000) return `${sign}${currencySymbol()}${Math.round(abs / 1000)}k`;
  if (abs >= 1000) return `${sign}${currencySymbol()}${(abs / 1000).toFixed(1)}k`;
  return money(value, signed);
}

export const netTone = (value: number) => (value > 0.004 ? "text-lime" : value < -0.004 ? "text-coral" : "text-muted-foreground");
export const netColor = (value: number) => (value > 0.004 ? "#C8F560" : value < -0.004 ? "#FF8A65" : "#8E93A0");

export const firstName = (name: string) => name.trim().split(/\s+/)[0] ?? name;
export function initials(name: string): string {
  const parts = name.trim().split(/\s+/).filter(Boolean);
  if (!parts.length) return "?";
  return (parts.length === 1 ? parts[0].slice(0, 2) : parts[0][0] + parts[parts.length - 1][0]).toUpperCase();
}

const HUES = ["#33467A", "#5A3C7A", "#7A4A2E", "#2A6152", "#7A3446", "#4F6A2A", "#2F5F7A", "#6A3A62"];
export function nameHue(name: string): string {
  let hash = 0;
  for (const char of name.trim().toLowerCase()) hash = (hash * 31 + char.charCodeAt(0)) >>> 0;
  return HUES[hash % HUES.length];
}

export const nameKey = (value: string) => value.trim().replace(/\s+/g, " ").toLocaleLowerCase();
export const samePerson = (a: string | null | undefined, b: string | null | undefined) => !!a && !!b && nameKey(a) === nameKey(b);

export function ordinal(n: number): string {
  const tail = n % 100;
  if (tail >= 11 && tail <= 13) return `${n}th`;
  return `${n}${["th", "st", "nd", "rd"][n % 10] ?? "th"}`;
}

export const placeColor = (place: number | null | undefined) =>
  place === 1 ? "#FFC560" : place === 2 ? "#C9D1DC" : place === 3 ? "#E0A27A" : "#8E93A0";

const MONTHS = ["January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November", "December"];
const DAYS = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];

function parts(iso: string) {
  const [y, m, d] = iso.slice(0, 10).split("-").map(Number);
  const date = new Date(Date.UTC(y, (m || 1) - 1, d || 1));
  return { y, m, d, dow: date.getUTCDay() };
}

/** "Sat 6 Dec" */
export function dayLabel(iso: string): string {
  const { m, d, dow } = parts(iso);
  return `${DAYS[dow]} ${d} ${MONTHS[m - 1]?.slice(0, 3) ?? ""}`;
}
/** "6 Dec 2026" */
export function dateLabel(iso: string): string {
  const { y, m, d } = parts(iso);
  return `${d} ${MONTHS[m - 1]?.slice(0, 3) ?? ""} ${y}`;
}
export const dowShort = (iso: string) => DAYS[parts(iso).dow].toUpperCase();
export const dayNum = (iso: string) => String(parts(iso).d);
/** "November 2026" from "2026-11". */
export function monthTitle(month: string): string {
  const [y, m] = month.split("-").map(Number);
  return `${MONTHS[m - 1] ?? month} ${y}`;
}
/** "Nov" from "2026-11", with the year when it isn't this year's. */
export function monthChip(month: string, thisYear: number): string {
  const [y, m] = month.split("-").map(Number);
  const short = MONTHS[m - 1]?.slice(0, 3) ?? month;
  return y === thisYear ? short : `${short} ${String(y).slice(2)}`;
}

export const plural = (count: number, one: string, many = `${one}s`) => `${count} ${count === 1 ? one : many}`;

export function errorText(error: unknown): string {
  if (error && typeof error === "object" && "data" in error) {
    const data = (error as { data?: { error?: string; message?: string } | null }).data;
    if (data?.error) return data.error;
    if (data?.message) return data.message;
  }
  if (error instanceof Error && error.message) return error.message.replace(/^HTTP \d+[^:]*: /, "");
  return "Something went wrong. Try again.";
}

export const round2 = (value: number) => Math.round((value + Number.EPSILON) * 100) / 100;

/** Digits and at most one decimal point, for typing micro-stakes or larger amounts cleanly. */
export const cleanMoneyInput = (value: string) => value.replace(/[^0-9.]/g, "").replace(/(\..*)\./g, "$1");
