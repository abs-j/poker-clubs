import { isDemoPath } from "./demo-route";

/** True in the dedicated demo bundle or when the main Vite dev server serves a /demo path. */
export const IS_DEMO =
  import.meta.env.VITE_DEMO === "true" || isDemoPath(window.location.pathname);
