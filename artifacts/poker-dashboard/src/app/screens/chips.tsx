// Chips: the club's chip set (saved on this phone), a counter that turns a stack into money, and a
// starting-stack planner for a buy-in. The counter also opens from a live cash-out.
import { useEffect, useMemo, useState } from "react";
import { Minus, Plus, Trash2 } from "lucide-react";
import { DEFAULT_CHIPS, chipTotal, startingStack, type Chip } from "@/lib/insights";
import { useClub } from "../data";
import { cleanMoneyInput, money, plural, round2 } from "../format";
import { Card, SectionTitle, Sheet, SubHeader } from "../ui";

const storeKey = (slug: string) => `pc-chips-${slug}`;

export function useChipSet(): [Chip[], (next: Chip[]) => void] {
  const club = useClub();
  const [chips, setChips] = useState<Chip[]>(() => {
    try {
      const saved = JSON.parse(localStorage.getItem(storeKey(club.settings.slug)) ?? "null") as Chip[] | null;
      return Array.isArray(saved) && saved.length ? saved : DEFAULT_CHIPS;
    } catch {
      return DEFAULT_CHIPS;
    }
  });
  const save = (next: Chip[]) => {
    setChips(next);
    localStorage.setItem(storeKey(club.settings.slug), JSON.stringify(next));
  };
  return [chips, save];
}

const COLORS = ["#F4F3EF", "#E5484D", "#30A46C", "#3E63DD", "#2B2E36", "#8E4EC6", "#FFC560", "#F76B15"];

function ChipDot({ color, size = 28 }: { color: string; size?: number }) {
  return (
    <span className="relative inline-block flex-none rounded-full" style={{ width: size, height: size, background: color, boxShadow: "inset 0 0 0 3px rgba(255,255,255,0.35), inset 0 0 0 6px rgba(0,0,0,0.25)" }} aria-hidden="true" />
  );
}

/** Counts per colour with steppers; reports the total. */
export function ChipCounter({ chips, counts, onChange }: { chips: Chip[]; counts: Record<string, number>; onChange: (next: Record<string, number>) => void }) {
  const set = (id: string, value: number) => onChange({ ...counts, [id]: Math.max(0, Math.min(9999, Math.floor(value) || 0)) });
  return (
    <div className="grid gap-2">
      {chips.map((chip) => (
        <div key={chip.id} className="flex items-center gap-3 rounded-2xl bg-[#1B1E27] px-3 py-2">
          <ChipDot color={chip.color} />
          <span className="min-w-0 flex-1">
            <span className="block text-sm font-semibold">{chip.label}</span>
            <span className="block text-xs text-muted-foreground">{money(chip.value)} each</span>
          </span>
          <button type="button" aria-label={`One less ${chip.label}`} className="flex h-10 w-10 items-center justify-center rounded-xl bg-white/5" onClick={() => set(chip.id, (counts[chip.id] ?? 0) - 1)}><Minus className="h-4 w-4" /></button>
          <input aria-label={`${chip.label} chips`} inputMode="numeric" className="field h-10 w-16 px-2 py-0 text-center text-base" value={counts[chip.id] ? String(counts[chip.id]) : ""} placeholder="0" onChange={(e) => set(chip.id, Number(e.target.value.replace(/\D/g, "")))} data-testid={`chip-count-${chip.id}`} />
          <button type="button" aria-label={`One more ${chip.label}`} className="flex h-10 w-10 items-center justify-center rounded-xl bg-white/5" onClick={() => set(chip.id, (counts[chip.id] ?? 0) + 1)}><Plus className="h-4 w-4" /></button>
        </div>
      ))}
    </div>
  );
}

/** From a live cash-out: count the stack, then use the total. */
export function ChipCountSheet({ open, onClose, onUse, name }: { open: boolean; onClose: () => void; onUse: (amount: number) => void; name: string }) {
  const [chips] = useChipSet();
  const [counts, setCounts] = useState<Record<string, number>>({});
  useEffect(() => { if (open) setCounts({}); }, [open]);
  const total = chipTotal(chips, counts);
  return (
    <Sheet open={open} onClose={onClose} title="Count chips" line={`${name}'s stack`} testId="sheet-chip-count">
      <div className="mt-4"><ChipCounter chips={chips} counts={counts} onChange={setCounts} /></div>
      <button type="button" className="btn btn-p mt-4" onClick={() => onUse(total)} data-testid="button-use-chip-total">Use {money(total)}</button>
    </Sheet>
  );
}

export function ChipsScreen() {
  const [chips, setChips] = useChipSet();
  const [counts, setCounts] = useState<Record<string, number>>({});
  const [buyIn, setBuyIn] = useState("20");
  const [players, setPlayers] = useState("8");
  const [editing, setEditing] = useState(false);
  const total = chipTotal(chips, counts);
  const stack = useMemo(() => startingStack(chips, Number(buyIn) || 0), [chips, buyIn]);
  const perPlayer = stack ? Object.values(stack).reduce((sum, n) => sum + n, 0) : 0;

  return (
    <div className="screen-enter pb-12">
      <SubHeader title="Chips" right={<button type="button" className="px-3 text-sm font-semibold text-lime" onClick={() => setEditing(true)} data-testid="button-edit-chips">Edit set</button>} />
      <div className="px-4">
        <Card className="p-5 text-center">
          <p className="lbl">Stack value</p>
          <p className="disp num mt-1 text-5xl font-bold" data-testid="text-chip-total">{money(total)}</p>
          <p className="mt-1 text-sm text-muted-foreground">{plural(Object.values(counts).reduce((s, n) => s + n, 0), "chip")}</p>
        </Card>
        <SectionTitle right={total > 0 ? <button type="button" className="text-sm font-semibold text-muted-foreground" onClick={() => setCounts({})}>Clear</button> : undefined}>Count a stack</SectionTitle>
        <ChipCounter chips={chips} counts={counts} onChange={setCounts} />

        <SectionTitle>Starting stacks</SectionTitle>
        <Card className="p-4">
          <div className="grid grid-cols-2 gap-3">
            <label className="text-xs font-semibold text-muted-foreground">Buy-in<input className="field mt-1" inputMode="decimal" value={buyIn} onChange={(e) => setBuyIn(cleanMoneyInput(e.target.value))} /></label>
            <label className="text-xs font-semibold text-muted-foreground">Players<input className="field mt-1" inputMode="numeric" value={players} onChange={(e) => setPlayers(e.target.value.replace(/\D/g, ""))} /></label>
          </div>
          {stack ? (
            <div className="mt-4 grid gap-1.5" data-testid="starting-stack">
              {chips.filter((c) => stack[c.id]).map((chip) => (
                <div key={chip.id} className="flex items-center gap-3 text-sm">
                  <ChipDot color={chip.color} size={20} />
                  <span className="flex-1">{chip.label}</span>
                  <span className="num font-semibold">{stack[chip.id]} each</span>
                  <span className="num w-24 text-right text-muted-foreground">{(stack[chip.id] ?? 0) * (Number(players) || 0)} in all</span>
                </div>
              ))}
              <p className="mt-2 text-xs text-muted-foreground">{perPlayer} chips a player, worth {money(Number(buyIn) || 0)}.</p>
            </div>
          ) : (
            <p className="mt-3 text-sm text-muted-foreground">That buy-in can't be made exactly with these chips.</p>
          )}
        </Card>
      </div>
      <ChipSetSheet open={editing} chips={chips} onClose={() => setEditing(false)} onSave={(next) => { setChips(next); setEditing(false); }} />
    </div>
  );
}

type ChipDraft = Chip & { valueText: string };

const CHIP_SETS: Array<{ label: string; chips: Chip[] }> = [
  {
    label: "5c / 10c",
    chips: [
      { id: "white", color: "#F4F3EF", label: "White", value: 0.05 },
      { id: "red", color: "#E5484D", label: "Red", value: 0.1 },
      { id: "green", color: "#30A46C", label: "Green", value: 0.25 },
      { id: "black", color: "#2B2E36", label: "Black", value: 1 },
    ],
  },
  {
    label: "25c / 50c",
    chips: DEFAULT_CHIPS,
  },
  {
    label: "$1 / $2",
    chips: [
      { id: "white", color: "#F4F3EF", label: "White", value: 1 },
      { id: "red", color: "#E5484D", label: "Red", value: 5 },
      { id: "green", color: "#30A46C", label: "Green", value: 25 },
      { id: "black", color: "#2B2E36", label: "Black", value: 100 },
    ],
  },
];

const toDraft = (chips: Chip[]): ChipDraft[] => chips.map((c) => ({ ...c, valueText: String(c.value) }));

function ChipSetSheet({ open, chips, onClose, onSave }: { open: boolean; chips: Chip[]; onClose: () => void; onSave: (next: Chip[]) => void }) {
  const [draft, setDraft] = useState<ChipDraft[]>(() => toDraft(chips));
  useEffect(() => { if (open) setDraft(toDraft(chips)); }, [open, chips]);
  const update = (index: number, patch: Partial<ChipDraft>) => setDraft(draft.map((c, i) => (i === index ? { ...c, ...patch } : c)));
  const parsed = draft.map((c) => ({ id: c.id, color: c.color, label: c.label.trim(), value: round2(Number(c.valueText) || 0) }));
  return (
    <Sheet open={open} onClose={onClose} title="Your chip set" line="Saved on this phone.">
      <div className="mt-3 flex flex-wrap gap-1.5">
        {CHIP_SETS.map((preset) => (
          <button key={preset.label} type="button" className="chip text-xs" onClick={() => setDraft(toDraft(preset.chips))} data-testid={`chip-preset-${preset.label}`}>
            {preset.label}
          </button>
        ))}
      </div>
      <div className="mt-3 grid gap-2">
        {draft.map((chip, index) => (
          <div key={chip.id} className="flex items-center gap-2">
            <button type="button" aria-label="Change colour" onClick={() => update(index, { color: COLORS[(COLORS.indexOf(chip.color) + 1) % COLORS.length] })}><ChipDot color={chip.color} size={32} /></button>
            <input className="field flex-1" value={chip.label} maxLength={20} onChange={(e) => update(index, { label: e.target.value })} aria-label="Chip name" />
            <input className="field num w-24" inputMode="decimal" value={chip.valueText} onChange={(e) => update(index, { valueText: cleanMoneyInput(e.target.value) })} aria-label="Chip value" />
            <button type="button" aria-label="Remove chip" className="flex h-10 w-10 items-center justify-center text-muted-foreground" onClick={() => setDraft(draft.filter((_, i) => i !== index))}><Trash2 className="h-4 w-4" /></button>
          </div>
        ))}
      </div>
      <button type="button" className="btn btn-s mt-3" disabled={draft.length >= 8} onClick={() => setDraft([...draft, { id: `c${Date.now()}`, color: COLORS[draft.length % COLORS.length], label: "New chip", value: 1, valueText: "1" }])}><Plus className="h-4 w-4" />Add a chip</button>
      <button type="button" className="btn btn-p mt-2" disabled={parsed.length === 0 || parsed.some((c) => !(c.value > 0) || !c.label)} onClick={() => onSave(parsed)}>Save chip set</button>
    </Sheet>
  );
}
