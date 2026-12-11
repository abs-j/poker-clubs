import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import vm from "node:vm";

const source = readFileSync(new URL("../../public/sw.js", import.meta.url), "utf8");

// Runs sw.js against in-memory stand-ins for the service worker globals.
function createWorker({ online = true } = {}) {
  const listeners = {};
  const store = new Map();
  const cacheApi = {
    open: async () => ({
      match: async (key) => store.get(typeof key === "string" ? key : key.url),
      put: async (key, response) => store.set(typeof key === "string" ? key : key.url, response),
    }),
    match: async (key) => store.get(key),
    keys: async () => ["poker-static-v0", "poker-static-v1", "other-app"],
    delete: async (name) => deleted.push(name),
  };
  const deleted = [];
  const fetched = [];
  const makeResponse = (body, type = "text/css") => ({
    ok: true,
    body,
    headers: { get: () => type },
    clone() { return this; },
  });
  const self = {
    location: { origin: "https://club.test" },
    skipWaiting: async () => {},
    clients: { claim: async () => {} },
    addEventListener: (type, fn) => { listeners[type] = fn; },
  };
  vm.runInNewContext(source, {
    self,
    caches: cacheApi,
    URL,
    Promise,
    fetch: async (request) => {
      fetched.push(request.url);
      if (!online) throw new Error("offline");
      const isPage = request.mode === "navigate";
      return makeResponse(`net:${request.url}`, isPage ? "text/html; charset=utf-8" : "text/javascript");
    },
  });

  const request = (path, { method = "GET", mode = "cors", origin = "https://club.test" } = {}) => ({
    url: `${origin}${path}`,
    method,
    mode,
  });
  const dispatch = async (req) => {
    let handled;
    listeners.fetch({ request: req, respondWith: (promise) => { handled = promise; } });
    return handled === undefined ? undefined : await handled;
  };
  return { listeners, dispatch, request, store, deleted, fetched };
}

test("never intercepts API calls, non-GET requests or other origins", async () => {
  const worker = createWorker();
  assert.equal(await worker.dispatch(worker.request("/api/poker/dashboard")), undefined);
  assert.equal(await worker.dispatch(worker.request("/assets/app.js", { method: "POST" })), undefined);
  assert.equal(await worker.dispatch(worker.request("/assets/app.js", { origin: "https://fonts.gstatic.com" })), undefined);
  assert.equal(worker.store.size, 0);
});

test("caches hashed assets and serves them without the network afterwards", async () => {
  const worker = createWorker();
  const first = await worker.dispatch(worker.request("/assets/index-abc.js"));
  assert.equal(first.body, "net:https://club.test/assets/index-abc.js");
  assert.equal(worker.fetched.length, 1);
  const second = await worker.dispatch(worker.request("/assets/index-abc.js"));
  assert.equal(second.body, first.body);
  assert.equal(worker.fetched.length, 1);
});

test("navigations try the network first and fall back to the cached shell offline", async () => {
  const online = createWorker();
  const page = await online.dispatch(online.request("/dashboard", { mode: "navigate" }));
  assert.match(page.body, /net:/);
  assert.ok(online.store.has("/index.html"));

  const offline = createWorker({ online: false });
  offline.store.set("/index.html", { ok: true, body: "cached-shell" });
  const fallback = await offline.dispatch(offline.request("/dashboard", { mode: "navigate" }));
  assert.equal(fallback.body, "cached-shell");
});

test("an offline first visit with nothing cached fails instead of inventing a page", async () => {
  const worker = createWorker({ online: false });
  await assert.rejects(() => worker.dispatch(worker.request("/", { mode: "navigate" })), /Offline/);
});

test("activation clears old poker caches only", async () => {
  const worker = createWorker();
  let waited;
  worker.listeners.activate({ waitUntil: (promise) => { waited = promise; } });
  await waited;
  assert.deepEqual(worker.deleted, ["poker-static-v0"]);
});

test("the public demo is never intercepted or cached as the app shell", async () => {
  const worker = createWorker();
  assert.equal(await worker.dispatch(worker.request("/demo/", { mode: "navigate" })), undefined);
  assert.equal(await worker.dispatch(worker.request("/demo", { mode: "navigate" })), undefined);
  assert.equal(await worker.dispatch(worker.request("/demo/assets/index-abc.js")), undefined);
  assert.equal(worker.store.has("/index.html"), false);
});

function createPushWorker({ windows = [] } = {}) {
  const listeners = {};
  const shown = [];
  const opened = [];
  const self = {
    location: { origin: "https://club.test" },
    skipWaiting: async () => {},
    registration: { showNotification: async (title, options) => shown.push({ title, ...options }) },
    clients: {
      claim: async () => {},
      matchAll: async () => windows,
      openWindow: async (url) => opened.push(url),
    },
    addEventListener: (type, fn) => { listeners[type] = fn; },
  };
  vm.runInNewContext(source, { self, caches: {}, URL, Promise, fetch: async () => { throw new Error("no network"); } });
  const fire = async (type, event) => {
    let pending;
    listeners[type]({ ...event, waitUntil: (promise) => { pending = promise; } });
    await pending;
  };
  return { fire, shown, opened };
}

test("a push shows the server's title, body and link", async () => {
  const worker = createPushWorker();
  const payload = { title: "Thursday Club · Fri 4 Dec", body: "You owe Pia $35.", url: "/dashboard?club=1&night=2", tag: "night-2" };
  await worker.fire("push", { data: { json: () => payload, text: () => JSON.stringify(payload) } });
  assert.equal(worker.shown.length, 1);
  assert.equal(worker.shown[0].title, payload.title);
  assert.equal(worker.shown[0].body, payload.body);
  assert.equal(worker.shown[0].tag, "night-2");
  assert.equal(worker.shown[0].data.url, payload.url);
});

test("tapping a push opens our own page, never another site", async () => {
  const worker = createPushWorker();
  const tap = (url) => worker.fire("notificationclick", { notification: { close() {}, data: { url } } });
  await tap("/dashboard?club=1&night=2");
  await tap("https://evil.example/phish");
  assert.deepEqual(worker.opened, ["https://club.test/dashboard?club=1&night=2", "https://club.test/dashboard"]);
});

test("tapping a push reuses an open app window", async () => {
  const navigated = [];
  const window = { url: "https://club.test/dashboard", focus: async () => {}, navigate: async (url) => navigated.push(url) };
  const worker = createPushWorker({ windows: [window] });
  await worker.fire("notificationclick", { notification: { close() {}, data: { url: "/dashboard?night=5" } } });
  assert.deepEqual(navigated, ["https://club.test/dashboard?night=5"]);
  assert.equal(worker.opened.length, 0);
});
