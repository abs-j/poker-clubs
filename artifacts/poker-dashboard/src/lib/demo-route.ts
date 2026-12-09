/**
 * Replit's static host has no directory index: /demo/ is not served as /demo/index.html but falls through to the
 * site-wide `/* -> /index.html` rewrite, which loads the real app at a path it does not know (its 404 page).
 * The real file /demo/index.html is served, so both apps steer each other through it.
 */
export const DEMO_ENTRY = "/demo/index.html";

/** The demo route can also run through the main Vite dev server. */
export function isDemoPath(pathname: string): boolean {
  return pathname === "/demo" || pathname.startsWith("/demo/");
}

/** In the real app: where to send a visitor who landed under /demo, or null to stay. */
export function demoRedirectTarget(pathname: string, search = "", hash = ""): string | null {
  if (!isDemoPath(pathname)) return null;
  // Already the demo's own file: if the real app loaded here, the demo is missing. Don't loop.
  if (pathname === DEMO_ENTRY) return null;
  return `${DEMO_ENTRY}${search}${hash}`;
}

/** In the demo: the clean address to show once loaded from /demo/index.html (the router's base is /demo). */
export function demoCleanPath(pathname: string, search = "", hash = ""): string | null {
  return pathname === DEMO_ENTRY ? `/demo/${search}${hash}` : null;
}
