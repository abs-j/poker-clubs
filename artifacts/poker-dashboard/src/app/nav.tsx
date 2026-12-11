// A small screen stack: three tabs, and screens pushed on top of them. Every push adds a
// browser history entry, so the phone's back gesture steps back through screens.
import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from "react";

export type Tab = "standings" | "record" | "games";
export type Route =
  | { name: Tab }
  | { name: "profile"; player: string }
  | { name: "game"; id: string }
  | { name: "setup"; kind: "cash" | "tournament" }
  | { name: "live" }
  | { name: "tourney" }
  | { name: "notes"; nightId?: number }
  | { name: "tourneyResult"; tournamentId?: number }
  | { name: "log" }
  | { name: "you" }
  | { name: "rules" }
  | { name: "members" }
  | { name: "invite" }
  | { name: "settings" }
  | { name: "data" }
  | { name: "jackpot" }
  | { name: "clubs" }
  | { name: "account" }
  | { name: "trends" }
  | { name: "tourneyStandings" };

type Nav = {
  route: Route;
  depth: number;
  tab: Tab;
  push: (route: Route) => void;
  back: () => void;
  /** Swaps the top screen without adding a history step (after saving, for example). */
  replace: (route: Route) => void;
  goTab: (tab: Tab, then?: Route) => void;
};

const NavContext = createContext<Nav | null>(null);

export function useNav(): Nav {
  const value = useContext(NavContext);
  if (!value) throw new Error("useNav outside NavProvider");
  return value;
}

export const isTab = (route: Route): route is { name: Tab } => route.name === "standings" || route.name === "record" || route.name === "games";

function initialStack(): Route[] {
  if (typeof window === "undefined") return [{ name: "standings" }];
  const view = new URLSearchParams(window.location.search).get("view");
  // Old links: ?view=live opened the live ledger; ?view=sessions the games list.
  if (view === "live") return [{ name: "record" }];
  if (view === "sessions") return [{ name: "games" }];
  return [{ name: "standings" }];
}

export function NavProvider({ children }: { children: ReactNode }) {
  const [stack, setStack] = useState<Route[]>(initialStack);
  const stackRef = useRef(stack);
  stackRef.current = stack;

  useEffect(() => {
    window.history.replaceState({ ...(window.history.state ?? {}), depth: 0 }, "");
    const onPop = (event: PopStateEvent) => {
      const depth = typeof event.state?.depth === "number" ? event.state.depth : 0;
      setStack((current) => (depth < current.length - 1 ? current.slice(0, depth + 1) : current));
    };
    window.addEventListener("popstate", onPop);
    return () => window.removeEventListener("popstate", onPop);
  }, []);

  // In the iOS app the page itself doesn't scroll, #root does (see index.css), so reset both.
  const scrollTop = () => {
    window.scrollTo({ top: 0 });
    document.getElementById("root")?.scrollTo({ top: 0 });
  };

  const push = useCallback((route: Route) => {
    const next = [...stackRef.current, route];
    window.history.pushState({ depth: next.length - 1 }, "");
    setStack(next);
    scrollTop();
  }, []);

  const back = useCallback(() => {
    if (stackRef.current.length > 1) window.history.back();
  }, []);

  const replace = useCallback((route: Route) => {
    setStack((current) => [...current.slice(0, -1), route]);
    scrollTop();
  }, []);

  const goTab = useCallback((tab: Tab, then?: Route) => {
    const depth = stackRef.current.length - 1;
    const reset = () => {
      const next: Route[] = then ? [{ name: tab }, then] : [{ name: tab }];
      if (then) window.history.pushState({ depth: 1 }, "");
      setStack(next);
      scrollTop();
    };
    if (depth > 0) {
      // Unwind the history entries of the screens being left, then show the tab.
      const onPop = () => {
        window.removeEventListener("popstate", onPop);
        reset();
      };
      window.addEventListener("popstate", onPop);
      window.history.go(-depth);
    } else {
      reset();
    }
  }, []);

  const value = useMemo<Nav>(() => {
    const route = stack[stack.length - 1];
    return { route, depth: stack.length - 1, tab: (stack[0].name as Tab) ?? "standings", push, back, replace, goTab };
  }, [stack, push, back, replace, goTab]);

  return <NavContext.Provider value={value}>{children}</NavContext.Provider>;
}
