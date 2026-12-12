// The building blocks every screen uses. Phone first: a single column, big touch targets,
// bottom sheets instead of dialogs, and one primary action per screen.
import { createContext, useCallback, useContext, useEffect, useId, useMemo, useRef, useState, type ReactNode } from "react";
import * as Dialog from "@radix-ui/react-dialog";
import { ChevronLeft, ChevronRight, CircleDot, Layers, LoaderCircle, Plus, Search, Trophy, X, type LucideIcon } from "lucide-react";
import { AvatarArt, isPresetId } from "@/components/avatar-art";
import { avatarImageUrl, avatarKey, type MemberAvatar } from "@/lib/avatars";
import { currencySymbol } from "@/lib/club-format";
import { cleanMoneyInput, errorText, firstName, initials, money, nameHue, samePerson } from "./format";
import { matchName } from "@/lib/regulars";
import { isTab, useNav, type Tab } from "./nav";

// ------------------------------------------------------------------ avatars

const AvatarContext = createContext<Map<string, MemberAvatar>>(new Map());
export const AvatarSource = AvatarContext.Provider;

export function Avatar({ name, size = 40, ring, dim = false }: { name: string; size?: number; ring?: string; dim?: boolean }) {
  const avatars = useContext(AvatarContext);
  const uid = useId().replace(/:/g, "");
  const chosen = avatars.get(avatarKey(name));
  const style = {
    width: size,
    height: size,
    fontSize: Math.round(size * 0.36),
    background: nameHue(name),
    opacity: dim ? 0.45 : 1,
    boxShadow: ring ? `0 0 0 2px #12141B, 0 0 0 4px ${ring}` : undefined,
  };
  return (
    <span aria-hidden="true" className="av" style={style}>
      {chosen?.kind === "preset" && isPresetId(chosen.preset) ? (
        <AvatarArt preset={chosen.preset} uid={uid} />
      ) : chosen?.kind === "upload" ? (
        <img src={avatarImageUrl(chosen)} alt="" width={size} height={size} loading="lazy" className="h-full w-full object-cover" />
      ) : (
        initials(name)
      )}
    </span>
  );
}

/** Overlapping faces for a game or the live table. */
export function FaceStack({ names, size = 24, max = 5, border = "#15181F" }: { names: string[]; size?: number; max?: number; border?: string }) {
  return (
    <span className="flex items-center">
      {names.slice(0, max).map((name) => (
        <span key={name} className="rounded-full" style={{ marginRight: -size * 0.28, boxShadow: `0 0 0 2px ${border}` }}>
          <Avatar name={name} size={size} />
        </span>
      ))}
      {names.length > max && <span className="ml-3 text-xs font-semibold text-muted-foreground">+{names.length - max}</span>}
    </span>
  );
}

// ------------------------------------------------------------------ toasts

type ToastItem = { id: number; text: string; action?: { label: string; run: () => void } };
const ToastContext = createContext<(text: string, action?: ToastItem["action"]) => void>(() => undefined);
export const useToast = () => useContext(ToastContext);

export function ToastHost({ children }: { children: ReactNode }) {
  const [toast, setToast] = useState<ToastItem | null>(null);
  const timer = useRef<number | undefined>(undefined);
  const show = useCallback((text: string, action?: ToastItem["action"]) => {
    window.clearTimeout(timer.current);
    setToast({ id: Date.now(), text, action });
    timer.current = window.setTimeout(() => setToast(null), action ? 6000 : 2800);
  }, []);
  return (
    <ToastContext.Provider value={show}>
      {children}
      {toast && (
        <div className="pointer-events-none fixed inset-x-0 z-[60] flex justify-center px-4" style={{ top: "calc(env(safe-area-inset-top) + 12px)" }}>
          <div role="status" data-testid="toast" key={toast.id} className="screen-enter pointer-events-auto flex max-w-[440px] items-center gap-3 rounded-2xl border border-white/10 bg-[#20242F] py-3 pl-4 pr-3 text-sm font-semibold shadow-2xl">
            <span className="flex-1">{toast.text}</span>
            {toast.action && (
              <button type="button" className="rounded-lg px-2 py-1 font-bold text-lime" onClick={() => { toast.action?.run(); setToast(null); }}>
                {toast.action.label}
              </button>
            )}
          </div>
        </div>
      )}
    </ToastContext.Provider>
  );
}

// ------------------------------------------------------------------ sheets

export function Sheet({ open, onClose, title, line, children, testId, avatar }: {
  open: boolean;
  onClose: () => void;
  title: string;
  line?: ReactNode;
  children: ReactNode;
  testId?: string;
  avatar?: string;
}) {
  return (
    <Dialog.Root open={open} onOpenChange={(next) => !next && onClose()}>
      <Dialog.Portal>
        <Dialog.Overlay className="fixed inset-0 z-50 bg-[rgba(5,6,9,0.72)] data-[state=open]:animate-in data-[state=open]:fade-in-0" />
        <Dialog.Content
          data-testid={testId}
          aria-describedby={undefined}
          className="fixed inset-x-0 bottom-0 z-50 mx-auto max-h-[88dvh] w-full max-w-[480px] overflow-y-auto rounded-t-[28px] border-t border-white/10 bg-[#15181F] px-5 pb-[max(1.75rem,env(safe-area-inset-bottom))] pt-2.5 outline-none data-[state=open]:animate-in data-[state=open]:slide-in-from-bottom-8"
        >
          <div className="mx-auto mb-4 h-1 w-10 rounded-full bg-[#3A3E4A]" />
          <div className="mb-1 flex items-center gap-3">
            {avatar && <Avatar name={avatar} size={46} />}
            <div className="min-w-0">
              <Dialog.Title className="disp text-xl font-bold">{title}</Dialog.Title>
              {line && <div className="num mt-0.5 text-[13px] text-muted-foreground">{line}</div>}
            </div>
          </div>
          {children}
        </Dialog.Content>
      </Dialog.Portal>
    </Dialog.Root>
  );
}

/** A yes/no question in a sheet. Returns a function that opens it. */
type ConfirmAsk = { title: string; line?: string; action: string; danger?: boolean; run: (reason: string) => Promise<void> | void; reason?: { label: string; quick: string[] } };
const ConfirmContext = createContext<(ask: ConfirmAsk) => void>(() => undefined);
export const useConfirm = () => useContext(ConfirmContext);

export function ConfirmHost({ children }: { children: ReactNode }) {
  const [ask, setAsk] = useState<ConfirmAsk | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [reason, setReason] = useState("");
  const open = useCallback((next: ConfirmAsk) => {
    setAsk(next);
    setError("");
    setReason("");
  }, []);
  const run = async () => {
    if (!ask) return;
    if (ask.reason && !reason.trim()) {
      setError("Say why first. The reason is kept with the change.");
      return;
    }
    setBusy(true);
    setError("");
    try {
      await ask.run(reason.trim());
      setAsk(null);
    } catch (problem) {
      setError(errorText(problem));
    } finally {
      setBusy(false);
    }
  };
  return (
    <ConfirmContext.Provider value={open}>
      {children}
      <Sheet open={!!ask} onClose={() => !busy && setAsk(null)} title={ask?.title ?? ""} line={ask?.line} testId="sheet-confirm">
        {ask?.reason && (
          <div>
            <label className="flabel" htmlFor="confirm-reason">{ask.reason.label}</label>
            <input id="confirm-reason" data-testid="input-reason" className="field" value={reason} maxLength={500} onChange={(event) => setReason(event.target.value)} placeholder="For example: wrong player" />
            <div className="mt-2.5 flex flex-wrap gap-1.5">
              {ask.reason.quick.map((item) => (
                <button key={item} type="button" className="chip" aria-pressed={reason === item} onClick={() => setReason(item)}>{item}</button>
              ))}
            </div>
          </div>
        )}
        {error && <p role="alert" className="mt-3 text-sm font-semibold text-coral">{error}</p>}
        <div className="mt-5 grid gap-2.5">
          <button type="button" data-testid="button-confirm" className={`btn ${ask?.danger === false ? "btn-p" : "btn-d"}`} disabled={busy} onClick={() => void run()}>
            {busy ? <LoaderCircle className="h-5 w-5 animate-spin" /> : ask?.action}
          </button>
          <button type="button" className="btn btn-s" disabled={busy} onClick={() => setAsk(null)}>Cancel</button>
        </div>
      </Sheet>
    </ConfirmContext.Provider>
  );
}
export type { ConfirmAsk };

// ------------------------------------------------------------------ layout

/** The page column: centred on wide screens, edge to edge on phones. */
export function Column({ children }: { children: ReactNode }) {
  return <div className="relative mx-auto min-h-[100dvh] w-full max-w-[480px]">{children}</div>;
}

export function TabHeader({ title, club, right }: { title: string; club: string; right?: ReactNode }) {
  return (
    <header className="flex items-center gap-3 px-5 pb-2 pt-[max(1rem,env(safe-area-inset-top))]">
      <div className="min-w-0 flex-1">
        <p data-testid="text-club-name" className="truncate text-xs font-medium text-muted-foreground">{club}</p>
        <h1 className="disp truncate text-[28px] font-bold leading-tight">{title}</h1>
      </div>
      {right}
    </header>
  );
}

/** The Poker Clubs mark: a lime chip with a spade on the face. Flat colours, so many can share a page. */
export function LogoMark({ size = 44, className = "" }: { size?: number; className?: string }) {
  return (
    <svg viewBox="0 0 64 64" width={size} height={size} className={`flex-none ${className}`} role="img" aria-label="Poker Clubs">
      <circle cx="32" cy="32" r="31" fill="#C8F560" />
      <circle cx="32" cy="32" r="27.5" fill="none" stroke="#14161C" strokeWidth="5" strokeDasharray="8.6 5.8" transform="rotate(-12 32 32)" />
      <circle cx="32" cy="32" r="21" fill="#14161C" />
      <circle cx="32" cy="32" r="18.5" fill="none" stroke="#C8F560" strokeOpacity="0.35" strokeWidth="1" strokeDasharray="2 2.6" />
      <path d="M32 18.5c-4.2 5.6-10.2 9-10.2 14.6 0 3.8 3 6.2 6.4 6.2 1.7 0 2.9-.75 3.5-1.65-.15 3.4-1.05 5.25-3.5 6.75h7.6c-2.45-1.5-3.35-3.35-3.5-6.75.6.9 1.8 1.65 3.5 1.65 3.4 0 6.4-2.4 6.4-6.2 0-5.6-6-9-10.2-14.6z" fill="#C8F560" />
    </svg>
  );
}

export function SubHeader({ title, right, onBack }: { title: string; right?: ReactNode; onBack?: () => void }) {
  const nav = useNav();
  return (
    <header className="sticky top-0 z-30 flex items-center gap-1 bg-background/85 px-2 pb-2 pt-[max(0.5rem,env(safe-area-inset-top))] backdrop-blur-xl">
      <button type="button" onClick={onBack ?? nav.back} aria-label="Back" data-testid="button-back" className="flex h-11 w-11 items-center justify-center rounded-xl text-foreground">
        <ChevronLeft className="h-6 w-6" />
      </button>
      <h1 className="disp min-w-0 flex-1 truncate text-lg font-semibold">{title}</h1>
      {right}
    </header>
  );
}

const TABS: Array<{ id: Tab; label: string; icon: LucideIcon }> = [
  { id: "standings", label: "Standings", icon: Trophy },
  { id: "record", label: "Record", icon: Plus },
  { id: "games", label: "Games", icon: Layers },
];

export function TabBar({ live }: { live: boolean }) {
  const nav = useNav();
  if (!isTab(nav.route)) return null;
  return (
    <nav aria-label="Main" className="fixed inset-x-0 bottom-0 z-40">
      <div className="mx-auto flex max-w-[480px] items-stretch border-t border-white/[0.06] bg-[#0D0F14]/95 px-3 pb-[env(safe-area-inset-bottom)] backdrop-blur-xl" style={{ height: "calc(var(--tab-h) + env(safe-area-inset-bottom))" }}>
        {TABS.map((tab) => {
          const active = nav.tab === tab.id;
          const Icon = tab.id === "record" && live ? CircleDot : tab.icon;
          return (
            <button
              key={tab.id}
              type="button"
              data-testid={`tab-${tab.id}`}
              aria-current={active ? "page" : undefined}
              onClick={() => nav.goTab(tab.id)}
              className={`relative flex flex-1 flex-col items-center justify-center gap-1 text-[11px] font-semibold ${active ? "text-foreground" : "text-muted-foreground"}`}
            >
              {tab.id === "record" ? (
                <span className={`flex h-9 w-14 items-center justify-center rounded-2xl ${live ? "bg-lime/15 text-lime" : active ? "bg-lime text-background" : "bg-[#1E212B] text-foreground"}`}>
                  <Icon className="h-5 w-5" strokeWidth={2.4} />
                </span>
              ) : (
                <Icon className={`h-[22px] w-[22px] ${active ? "text-lime" : ""}`} strokeWidth={2.2} />
              )}
              <span>{tab.id === "record" && live ? "Live" : tab.label}</span>
            </button>
          );
        })}
      </div>
    </nav>
  );
}

/** The action bar fixed to the bottom of a sub-screen. */
export function FooterBar({ children }: { children: ReactNode }) {
  return (
    <>
      <div className="h-36" />
      <div className="fixed inset-x-0 bottom-0 z-30">
        <div className="mx-auto max-w-[480px] bg-gradient-to-t from-background via-background/95 to-transparent px-4 pb-[max(1rem,env(safe-area-inset-bottom))] pt-6">{children}</div>
      </div>
    </>
  );
}

// ------------------------------------------------------------------ small pieces

export function Card({ children, className = "", testId }: { children: ReactNode; className?: string; testId?: string }) {
  return <div data-testid={testId} className={`card ${className}`}>{children}</div>;
}

export function SectionTitle({ children, right }: { children: ReactNode; right?: ReactNode }) {
  return (
    <div className="flex items-baseline justify-between px-1 pb-2.5 pt-6">
      <h2 className="lbl">{children}</h2>
      {right}
    </div>
  );
}

export function Seg<T extends string>({ value, options, onChange, label }: { value: T; options: ReadonlyArray<{ id: NoInfer<T>; label: string }>; onChange: (next: NoInfer<T>) => void; label: string }) {
  return (
    <div className="seg" role="group" aria-label={label}>
      {options.map((option) => (
        <button key={option.id} type="button" data-testid={`seg-${option.id}`} aria-pressed={value === option.id} onClick={() => onChange(option.id)}>
          {option.label}
        </button>
      ))}
    </div>
  );
}

export function ChipRow<T extends string>({ value, options, onChange, label, testPrefix = "chip" }: { value: T; options: ReadonlyArray<{ id: NoInfer<T>; label: string }>; onChange: (next: NoInfer<T>) => void; label: string; testPrefix?: string }) {
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    ref.current?.querySelector<HTMLElement>('[aria-pressed="true"]')?.scrollIntoView({ block: "nearest", inline: "center" });
  }, [value]);
  return (
    <div ref={ref} className="scroll-x -mx-5 flex gap-2 px-5" role="group" aria-label={label}>
      {options.map((option) => (
        <button key={option.id} type="button" data-testid={`${testPrefix}-${option.id}`} className="chip" aria-pressed={value === option.id} onClick={() => onChange(option.id)}>
          {option.label}
        </button>
      ))}
    </div>
  );
}

export function MenuRow({ icon: Icon, label, hint, tint = "rgba(255,255,255,0.06)", color = "#F4F3EF", onClick, testId, danger = false }: {
  icon: LucideIcon;
  label: string;
  hint?: string;
  tint?: string;
  color?: string;
  onClick: () => void;
  testId?: string;
  danger?: boolean;
}) {
  return (
    <button type="button" data-testid={testId} onClick={onClick} className="row-item">
      <span className="flex h-9 w-9 flex-none items-center justify-center rounded-[11px]" style={{ background: tint }}>
        <Icon className="h-[18px] w-[18px]" style={{ color }} strokeWidth={2.2} />
      </span>
      <span className={`flex-1 text-[15px] font-semibold ${danger ? "text-coral" : ""}`}>{label}</span>
      {hint && <span className="text-[13px] text-muted-foreground">{hint}</span>}
      {!danger && <ChevronRight className="h-4 w-4 text-[#5C6270]" />}
    </button>
  );
}

export function Empty({ title, body, action }: { title: string; body: string; action?: ReactNode }) {
  return (
    <div data-testid="empty-state" className="card px-6 py-10 text-center">
      <p className="disp text-lg font-bold">{title}</p>
      <p className="mx-auto mt-1.5 max-w-[300px] text-sm leading-6 text-muted-foreground">{body}</p>
      {action && <div className="mt-5">{action}</div>}
    </div>
  );
}

export function Spinner({ label = "Loading" }: { label?: string }) {
  return (
    <div role="status" className="flex items-center justify-center gap-2 py-10 text-sm text-muted-foreground">
      <LoaderCircle className="h-5 w-5 animate-spin" />
      {label}
    </div>
  );
}

export function SkeletonList({ rows = 5 }: { rows?: number }) {
  return (
    <div aria-hidden="true" className="space-y-3 px-4">
      {Array.from({ length: rows }, (_, index) => <div key={index} className="skeleton h-16 rounded-2xl" />)}
    </div>
  );
}

export function ErrorLine({ text }: { text: string }) {
  if (!text) return null;
  return <p role="alert" data-testid="text-error" className="mt-3 rounded-xl bg-coral/10 px-3 py-2.5 text-sm font-semibold text-coral">{text}</p>;
}

/** Money typed into a field: digits and one decimal point only. */
export function MoneyInput({ value, onChange, id, label, big = false, testId, autoFocus }: { value: string; onChange: (next: string) => void; id: string; label?: string; big?: boolean; testId?: string; autoFocus?: boolean }) {
  return (
    <>
      {label && <label className="flabel" htmlFor={id}>{label}</label>}
      <input
        id={id}
        data-testid={testId}
        autoFocus={autoFocus}
        type="text"
        inputMode="decimal"
        autoComplete="off"
        placeholder="0"
        value={value}
        onChange={(event) => onChange(cleanMoneyInput(event.target.value))}
        className={`field num ${big ? "disp h-[68px] text-center text-[32px] font-bold" : ""}`}
      />
    </>
  );
}

/** Quick-tap preset amounts paired with an inline custom decimal input (works for $0.05 up to high stakes). */
export function AmountField({
  label,
  presets,
  preset,
  custom,
  onPreset,
  onCustom,
  allowNone = false,
  chipTestPrefix,
  customTestId,
  placeholder,
}: {
  label: string;
  presets: number[];
  preset: number;
  custom: string;
  onPreset: (value: number) => void;
  onCustom: (next: string) => void;
  allowNone?: boolean;
  chipTestPrefix?: string;
  customTestId?: string;
  placeholder?: string;
}) {
  const active = custom ? Number(custom) || 0 : preset;
  const usingCustom = custom.trim() !== "";
  return (
    <div>
      <div className="flex min-h-[48px] items-center justify-between gap-3 py-1.5">
        <span className="lbl">{label}</span>
        <span className="disp num text-xl font-bold">{allowNone && active === 0 ? "None" : money(active || 0)}</span>
      </div>
      <div className="flex flex-wrap gap-2 pb-3">
        {presets.map((value) => (
          <button
            key={value}
            type="button"
            className="chip"
            data-testid={chipTestPrefix ? `${chipTestPrefix}-${value}` : undefined}
            aria-pressed={!usingCustom && preset === value}
            onClick={() => {
              onPreset(value);
              onCustom("");
            }}
          >
            {value === 0 && allowNone ? "None" : money(value)}
          </button>
        ))}
        <input
          aria-label={`Custom ${label.toLowerCase()}`}
          data-testid={customTestId}
          type="text"
          inputMode="decimal"
          autoComplete="off"
          placeholder={placeholder ?? `Custom ${currencySymbol()}`}
          value={custom}
          onChange={(event) => onCustom(cleanMoneyInput(event.target.value))}
          className={`field h-9 w-28 flex-none rounded-full border-dashed px-3 py-0 text-sm ${usingCustom ? "border-lime/60 bg-lime/[0.08] text-lime" : ""}`}
        />
      </div>
    </div>
  );
}

export const STAKES_PRESETS = ["5c/10c", "10c/20c", "25c/50c", "$1/$2", "$5/$10", "$10/$20"] as const;

/** Quick-tap stakes / blinds presets paired with a free-form input (e.g. "5/10", "10c/20c", "$1/$2 PLO"). */
export function StakesField({
  value,
  onChange,
  label = "Stakes / blinds",
  placeholder = "Or custom (e.g. 5/10, $1/$2 PLO)",
  testId = "input-stakes",
  chipPrefix = "stakes",
}: {
  value: string;
  onChange: (next: string) => void;
  label?: string;
  placeholder?: string;
  testId?: string;
  chipPrefix?: string;
}) {
  const clean = value.trim();
  return (
    <div>
      <div className="flex min-h-[40px] items-center justify-between gap-3 py-1">
        <span className="lbl">{label}</span>
        <span className={`text-sm font-semibold ${clean ? "text-lime" : "text-muted-foreground"}`}>{clean || "Optional"}</span>
      </div>
      <div className="flex flex-wrap gap-1.5 pb-2.5">
        {STAKES_PRESETS.map((preset) => {
          const active = clean === preset;
          return (
            <button
              key={preset}
              type="button"
              className="chip"
              data-testid={`${chipPrefix}-${preset}`}
              aria-pressed={active}
              onClick={() => onChange(active ? "" : preset)}
            >
              {preset}
            </button>
          );
        })}
      </div>
      <input
        type="text"
        className="field"
        data-testid={testId}
        aria-label={label}
        maxLength={32}
        value={value}
        onChange={(e) => onChange(e.target.value)}
        placeholder={placeholder}
      />
    </div>
  );
}

export type PrizeShares = { first: number; second: number; third: number };
export const SPLIT_PRESETS: Array<{ id: "top3" | "top2" | "winner"; label: string; shares: PrizeShares }> = [
  { id: "top3", label: "Top 3", shares: { first: 50, second: 30, third: 20 } },
  { id: "top2", label: "Top 2", shares: { first: 65, second: 35, third: 0 } },
  { id: "winner", label: "Winner", shares: { first: 100, second: 0, third: 0 } },
];

export function matchSplitPreset(shares: PrizeShares): "top3" | "top2" | "winner" | "custom" {
  return (
    SPLIT_PRESETS.find(
      (p) => p.shares.first === shares.first && p.shares.second === shares.second && p.shares.third === shares.third,
    )?.id ?? "custom"
  );
}

/** Quick prize-split presets plus a Custom percentage breakdown for 1st, 2nd and 3rd. */
export function PrizeSplitPicker({ shares, onChange }: { shares: PrizeShares; onChange: (next: PrizeShares) => void }) {
  const matched = matchSplitPreset(shares);
  const [customOpen, setCustomOpen] = useState(matched === "custom");
  const active = customOpen || matched === "custom" ? "custom" : matched;
  const total = shares.first + shares.second + shares.third;
  const bad = total <= 0 || total > 100;
  const setPart = (key: keyof PrizeShares, raw: string) => {
    const digits = raw.replace(/\D/g, "");
    const value = digits === "" ? 0 : Math.min(100, Number(digits));
    onChange({ ...shares, [key]: value });
  };
  return (
    <div>
      <Seg
        value={active}
        onChange={(id) => {
          if (id === "custom") {
            setCustomOpen(true);
            return;
          }
          const found = SPLIT_PRESETS.find((p) => p.id === id);
          if (found) {
            setCustomOpen(false);
            onChange({ ...found.shares });
          }
        }}
        label="Prize split"
        options={[...SPLIT_PRESETS.map((p) => ({ id: p.id, label: p.label })), { id: "custom" as const, label: "Custom" }]}
      />
      {active === "custom" && (
        <div className="mt-3" data-testid="box-custom-split">
          <div className="grid grid-cols-3 gap-2">
            {(
              [
                { key: "first", label: "1st %", testId: "input-share-first" },
                { key: "second", label: "2nd %", testId: "input-share-second" },
                { key: "third", label: "3rd %", testId: "input-share-third" },
              ] as const
            ).map((field) => (
              <label key={field.key} className="text-xs font-semibold text-muted-foreground">
                {field.label}
                <input
                  type="text"
                  inputMode="numeric"
                  data-testid={field.testId}
                  value={String(shares[field.key])}
                  onChange={(event) => setPart(field.key, event.target.value)}
                  className="field num mt-1 text-center"
                />
              </label>
            ))}
          </div>
          <p className={`mt-2 text-xs ${bad ? "font-semibold text-coral" : "text-muted-foreground"}`}>
            {total > 100 ? `Total is ${total}% — keep it at 100% or less.` : total <= 0 ? "Give at least one place a share above 0%." : `Total ${total}%${total < 100 ? " (split proportionally among those places)" : ""}`}
          </p>
        </div>
      )}
    </div>
  );
}

export function useBusy() {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const run = useCallback(async (work: () => Promise<unknown>) => {
    setBusy(true);
    setError("");
    try {
      await work();
      return true;
    } catch (problem) {
      setError(errorText(problem));
      return false;
    } finally {
      setBusy(false);
    }
  }, []);
  return useMemo(() => ({ busy, error, setError, run }), [busy, error, run]);
}

// ------------------------------------------------------------------ picking players

/** Above this many names a picker gets a search box. */
export const SEARCH_FROM = 12;

export function NameSearch({ value, onChange, onEnter, placeholder = "Find a player", testId = "input-find-player", autoFocus = false }: {
  value: string;
  onChange: (next: string) => void;
  onEnter?: () => void;
  placeholder?: string;
  testId?: string;
  autoFocus?: boolean;
}) {
  return (
    <label className="relative block">
      <Search className="pointer-events-none absolute left-3.5 top-1/2 h-4 w-4 -translate-y-1/2 text-[#5C6270]" />
      <input
        className="field !pl-10 !pr-10"
        data-testid={testId}
        value={value}
        autoFocus={autoFocus}
        autoComplete="off"
        enterKeyHint="done"
        onChange={(e) => onChange(e.target.value)}
        onKeyDown={(e) => { if (e.key === "Enter" && onEnter) { e.preventDefault(); onEnter(); } }}
        placeholder={placeholder}
        aria-label={placeholder}
      />
      {value && (
        <button type="button" aria-label="Clear search" onClick={() => onChange("")} className="absolute right-2 top-1/2 flex h-8 w-8 -translate-y-1/2 items-center justify-center rounded-full text-muted-foreground">
          <X className="h-4 w-4" />
        </button>
      )}
    </label>
  );
}

/**
 * A grid of faces to tap, with a search box once there are more than SEARCH_FROM names. Enter
 * picks the only match, so a host can type three letters and go.
 */
export function PickGrid({ names, onPick, selected, testPrefix, extra, searchPlaceholder, emptyLine }: {
  names: string[];
  onPick: (name: string) => void;
  selected?: (name: string) => boolean;
  testPrefix?: string;
  extra?: ReactNode;
  searchPlaceholder?: string;
  emptyLine?: (query: string) => ReactNode;
}) {
  const [query, setQuery] = useState("");
  const shown = query.trim() ? names.filter((name) => matchName(name, query)) : names;
  const searchable = names.length > SEARCH_FROM;
  const anyOn = !!selected && names.some(selected);
  return (
    <div className="grid gap-3">
      {searchable && (
        <NameSearch
          value={query}
          onChange={setQuery}
          placeholder={searchPlaceholder}
          onEnter={() => { if (shown.length === 1) { onPick(shown[0]); setQuery(""); } }}
        />
      )}
      {shown.length === 0 && query.trim() ? (
        emptyLine ? emptyLine(query.trim()) : <p className="px-1 text-sm text-muted-foreground">Nobody matches "{query.trim()}".</p>
      ) : null}
      <div className="grid grid-cols-4 gap-2">
        {shown.map((name) => {
          const on = selected?.(name) ?? false;
          return (
            <button
              key={name}
              type="button"
              aria-pressed={selected ? on : undefined}
              data-testid={testPrefix ? `${testPrefix}-${name}` : undefined}
              onClick={() => { onPick(name); if (searchable && query) setQuery(""); }}
              className="relative flex flex-col items-center gap-1.5 rounded-2xl border px-0.5 pb-2.5 pt-3"
              style={{ background: on ? "rgba(200,245,96,0.1)" : "#1B1E27", borderColor: on ? "rgba(200,245,96,0.6)" : "transparent" }}
            >
              <Avatar name={name} size={42} dim={anyOn && !on} />
              <span className={`max-w-full truncate px-1 text-xs font-semibold ${anyOn && !on ? "text-muted-foreground" : ""}`}>{shortName(name, names)}</span>
            </button>
          );
        })}
        {extra}
      </div>
    </div>
  );
}

/** First name, or first name and last initial when two people share a first name. */
export function shortName(name: string, among: ReadonlyArray<string>): string {
  const first = firstName(name);
  const clash = among.some((other) => !samePerson(other, name) && firstName(other).toLowerCase() === first.toLowerCase());
  if (!clash) return first;
  const last = name.trim().split(/\s+/).slice(1).pop();
  return last ? `${first} ${last[0].toUpperCase()}.` : first;
}
