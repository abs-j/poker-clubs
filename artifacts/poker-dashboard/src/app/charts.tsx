// Small SVG charts drawn to the redesign's palette. No chart library: these only need lines and bars.
import { useMemo, useState } from "react";
import { money, netColor, shortMoney } from "./format";

export const SERIES = ["#C8F560", "#9B8CFF", "#FFC560", "#8CC2FF", "#FF8A65", "#5EE0C1", "#F28CD2", "#B9BEC9"];

type Series = { name: string; values: number[]; color: string; strong?: boolean };

/**
 * Running totals for a few players, one line each. Tapping the chart picks the nearest game and
 * lists everyone's total at that point.
 */
export function LineChart({ series, labels, height = 200, testId }: { series: Series[]; labels: string[]; height?: number; testId?: string }) {
  const [pick, setPick] = useState<number | null>(null);
  const width = 340;
  const pad = { top: 10, right: 8, bottom: 20, left: 40 };
  const count = Math.max(0, ...series.map((s) => s.values.length));
  const all = series.flatMap((s) => s.values).concat(0);
  const min = Math.min(...all);
  const max = Math.max(...all);
  const span = max - min || 1;
  const x = (i: number) => pad.left + (count <= 1 ? 0 : (i / (count - 1)) * (width - pad.left - pad.right));
  const y = (v: number) => pad.top + (1 - (v - min) / span) * (height - pad.top - pad.bottom);
  if (count < 2) return <p className="py-6 text-center text-sm text-muted-foreground">Trends show after two games.</p>;
  const at = pick ?? count - 1;
  return (
    <div data-testid={testId}>
      <svg
        viewBox={`0 0 ${width} ${height}`}
        className="w-full touch-none"
        role="img"
        aria-label="Running totals by game"
        onPointerDown={(e) => {
          const box = (e.currentTarget as SVGSVGElement).getBoundingClientRect();
          const ratio = (e.clientX - box.left) / box.width;
          setPick(Math.max(0, Math.min(count - 1, Math.round(((ratio * width - pad.left) / (width - pad.left - pad.right)) * (count - 1)))));
        }}
      >
        <line x1={pad.left} x2={width - pad.right} y1={y(0)} y2={y(0)} stroke="rgba(255,255,255,0.12)" strokeDasharray="4 4" />
        <text x={0} y={pad.top + 4} className="fill-[#5C6270] text-[10px]">{shortMoney(max)}</text>
        <text x={0} y={height - pad.bottom} className="fill-[#5C6270] text-[10px]">{shortMoney(min)}</text>
        {[...series].sort((a, b) => Number(!!a.strong) - Number(!!b.strong)).map((s) => (
          <path
            key={s.name}
            d={s.values.map((v, i) => `${i ? "L" : "M"}${x(i).toFixed(1)},${y(v).toFixed(1)}`).join(" ")}
            fill="none"
            stroke={s.color}
            strokeWidth={s.strong ? 3 : 1.8}
            strokeOpacity={s.strong ? 1 : 0.85}
            strokeLinejoin="round"
            strokeLinecap="round"
          />
        ))}
        <line x1={x(at)} x2={x(at)} y1={pad.top} y2={height - pad.bottom} stroke="rgba(255,255,255,0.25)" />
        {series.map((s) => s.values[at] !== undefined && <circle key={s.name} cx={x(at)} cy={y(s.values[at])} r={3.5} fill={s.color} />)}
        <text x={pad.left} y={height - 4} className="fill-[#5C6270] text-[10px]">{labels[0]}</text>
        <text x={width - pad.right} y={height - 4} textAnchor="end" className="fill-[#5C6270] text-[10px]">{labels[count - 1]}</text>
      </svg>
      <p className="mt-1 text-center text-[11px] text-muted-foreground">{pick === null ? "Tap the chart to look at any game" : labels[at]}</p>
      <div className="mt-2 grid grid-cols-2 gap-x-3 gap-y-1.5">
        {[...series].sort((a, b) => (b.values[at] ?? 0) - (a.values[at] ?? 0)).map((s) => (
          <div key={s.name} className="flex items-center gap-2 text-[13px]">
            <span className="h-2.5 w-2.5 flex-none rounded-full" style={{ background: s.color }} />
            <span className={`min-w-0 flex-1 truncate ${s.strong ? "font-bold" : ""}`}>{s.name}</span>
            <span className="num font-semibold" style={{ color: netColor(s.values[at] ?? 0) }}>{money(s.values[at] ?? 0, true)}</span>
          </div>
        ))}
      </div>
    </div>
  );
}

/** One bar per item above or below a zero line: a player's result game by game, for example. */
export function Columns({ items, height = 120, testId }: { items: Array<{ key: string; value: number; label?: string }>; height?: number; testId?: string }) {
  const [pick, setPick] = useState<number | null>(null);
  const max = Math.max(1, ...items.map((i) => Math.abs(i.value)));
  const hasNeg = items.some((i) => i.value < 0);
  const hasPos = items.some((i) => i.value > 0);
  const zero = hasNeg && hasPos ? height / 2 : hasNeg ? 4 : height - 4;
  const scale = (hasNeg && hasPos ? height / 2 - 4 : height - 8) / max;
  const width = 340;
  const gap = items.length > 30 ? 1 : 3;
  const bar = Math.max(2, (width - gap * (items.length - 1)) / Math.max(1, items.length));
  const shown = pick !== null ? items[pick] : null;
  return (
    <div data-testid={testId}>
      <svg viewBox={`0 0 ${width} ${height}`} className="w-full" role="img" aria-label="Results by game">
        <line x1="0" x2={width} y1={zero} y2={zero} stroke="rgba(255,255,255,0.12)" />
        {items.map((item, i) => {
          const h = Math.max(1.5, Math.abs(item.value) * scale);
          return (
            <rect
              key={item.key}
              x={i * (bar + gap)}
              y={item.value >= 0 ? zero - h : zero}
              width={bar}
              height={h}
              rx={Math.min(3, bar / 2)}
              fill={netColor(item.value)}
              opacity={pick === null || pick === i ? 1 : 0.35}
              onClick={() => setPick(pick === i ? null : i)}
            />
          );
        })}
      </svg>
      <p className="mt-1 text-center text-[11px] text-muted-foreground">
        {shown ? `${shown.label ?? ""} · ${money(shown.value, true)}` : "Tap a bar for the game"}
      </p>
    </div>
  );
}

/** A thin horizontal bar for list rows, scaled to the biggest value in the list. */
export function RowBar({ value, max, color }: { value: number; max: number; color?: string }) {
  const pct = max > 0 ? Math.min(100, (Math.abs(value) / max) * 100) : 0;
  return (
    <span className="mt-1.5 block h-1 w-full overflow-hidden rounded-full bg-white/[0.06]">
      <span className="block h-full rounded-full" style={{ width: `${pct}%`, background: color ?? netColor(value) }} />
    </span>
  );
}

/** Pot size and players per game, as two rows of small bars. */
export function useClubSeries(sessions: Array<{ totalBuyIn: number; playerCount: number; date: string; sessionNumber: number }>) {
  return useMemo(
    () => sessions.map((s) => ({ key: `${s.date}-${s.sessionNumber}`, pot: s.totalBuyIn, players: s.playerCount, date: s.date })),
    [sessions],
  );
}
