import assert from "node:assert/strict";
import test from "node:test";

import { demoCleanPath, demoRedirectTarget, isDemoPath } from "./demo-route.ts";

test("the demo mode is enabled only for /demo routes", () => {
  assert.equal(isDemoPath("/demo"), true);
  assert.equal(isDemoPath("/demo/"), true);
  assert.equal(isDemoPath("/demo/index.html"), true);
  assert.equal(isDemoPath("/demonstration"), false);
  assert.equal(isDemoPath("/dashboard"), false);
});

test("the real app sends any /demo address to the demo's own file, keeping the query", () => {
  assert.equal(demoRedirectTarget("/demo/"), "/demo/index.html");
  assert.equal(demoRedirectTarget("/demo"), "/demo/index.html");
  assert.equal(demoRedirectTarget("/demo/", "?tour=built"), "/demo/index.html?tour=built");
  assert.equal(demoRedirectTarget("/demo/players", "", "#x"), "/demo/index.html#x");
});

test("the real app leaves its own pages and the demo file alone", () => {
  assert.equal(demoRedirectTarget("/"), null);
  assert.equal(demoRedirectTarget("/dashboard"), null);
  assert.equal(demoRedirectTarget("/demonstration"), null);
  assert.equal(demoRedirectTarget("/demo/index.html"), null);
});

test("the demo shows /demo/ instead of /demo/index.html", () => {
  assert.equal(demoCleanPath("/demo/index.html", "?tour=built"), "/demo/?tour=built");
  assert.equal(demoCleanPath("/demo/"), null);
});
