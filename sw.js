"use strict";

const CACHE_NAME = "orthodiary-v8-5-2";
const PRECACHE_ASSETS = [
  "./",
  "./index.html",
  "./styles.css",
  "./questionnaires.js",
  "./app.js",
  "./manifest.json",
  "./icon.png",
  "./welcome/",
];

self.addEventListener("install", (event) => {
  event.waitUntil(precache());
});

self.addEventListener("activate", (event) => {
  event.waitUntil(removeOldCaches());
});

self.addEventListener("fetch", (event) => {
  const { request } = event;
  if (request.method !== "GET") return;
  if (new URL(request.url).origin !== self.location.origin) return;
  event.respondWith(networkFirst(event));
});

async function precache() {
  const cache = await caches.open(CACHE_NAME);
  const requests = PRECACHE_ASSETS.map(
    (path) =>
      new Request(new URL(path, self.location.href), { cache: "reload" }),
  );
  await cache.addAll(requests);
  await self.skipWaiting();
}

async function removeOldCaches() {
  const cacheNames = await caches.keys();
  const oldCaches = cacheNames.filter(
    (name) => name !== CACHE_NAME && name.startsWith("orthodiary-"),
  );
  await Promise.all(oldCaches.map((name) => caches.delete(name)));
  await self.clients.claim();
}

async function networkFirst(event) {
  const { request } = event;
  try {
    const response = await fetch(request);
    if (response.ok) {
      const cachedResponse = response.clone();
      event.waitUntil(
        caches
          .open(CACHE_NAME)
          .then((cache) => cache.put(request, cachedResponse))
          .catch((error) =>
            console.warn(
              "OrthoDiary could not update its offline cache.",
              error,
            ),
          ),
      );
    }
    return response;
  } catch {
    const cache = await caches.open(CACHE_NAME);
    const cached = await cache.match(request);
    if (cached) return cached;
    if (request.mode === "navigate") {
      return (await cache.match("./index.html")) ?? Response.error();
    }
    return Response.error();
  }
}
