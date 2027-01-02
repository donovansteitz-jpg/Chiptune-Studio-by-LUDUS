/*
 * Offline shell for Chiptune Studio.
 * Caches the studio page and the local chip modules it loads. It does not
 * cache API calls, published beats, or sample uploads.
 */
"use strict";

const CACHE_NAME = "chiptune-studio-shell-v2";
const SHELL = [
    "/studio/",
    "/studio/index.html",
    "/studio/manifest.webmanifest",
    "/studio/icon-192.png",
    "/studio/icon-512.png",
    "/favicon.svg",
    "/sound-patches.js",
    "/gameboy-apu.js",
    "/nes-apu.js",
    "/retro-chips.js",
    "/spc-runtime.js",
    "/vsti-dsp.js",
    "/retro-processors.js",
    "/snes-offline-wav.js",
    "/public-link-client.js",
    "/midi-import.js",
    "/midi-export.js",
    "/spc-audio-worklet.js",
    "/wasm/spc-dsp.js",
    "/wasm/spc-dsp.wasm",
];

self.addEventListener("install", (event) => {
    event.waitUntil(
        caches
            .open(CACHE_NAME)
            .then((cache) =>
                Promise.allSettled(
                    SHELL.map((url) =>
                        cache.add(new Request(url, { cache: "reload" })),
                    ),
                ),
            )
            .then(() => self.skipWaiting()),
    );
});

self.addEventListener("activate", (event) => {
    event.waitUntil(
        caches
            .keys()
            .then((keys) =>
                Promise.all(
                    keys
                        .filter(
                            (key) =>
                                key.startsWith("chiptune-studio-") &&
                                key !== CACHE_NAME,
                        )
                        .map((key) => caches.delete(key)),
                ),
            )
            .then(() => self.clients.claim()),
    );
});

self.addEventListener("fetch", (event) => {
    const request = event.request;
    if (request.method !== "GET") return;
    const url = new URL(request.url);
    if (url.origin !== self.location.origin) return;
    if (url.pathname.startsWith("/api/") || url.pathname.startsWith("/beat/")) {
        return;
    }

    // Studio pages use network-first so updates arrive, with the cached shell
    // as the offline fallback.
    if (request.mode === "navigate" && url.pathname.startsWith("/studio")) {
        event.respondWith(
            fetch(request)
                .then((response) => {
                    if (response.ok) {
                        const copy = response.clone();
                        caches
                            .open(CACHE_NAME)
                            .then((cache) => cache.put("/studio/index.html", copy))
                            .catch(() => {});
                    }
                    return response;
                })
                .catch(() =>
                    caches
                        .match("/studio/index.html")
                        .then((cached) => cached || caches.match("/studio/")),
                ),
        );
        return;
    }

    // Static modules: cache-first, then network and cache the response.
    event.respondWith(
        caches.match(request, { ignoreSearch: true }).then((cached) => {
            if (cached) return cached;
            return fetch(request)
                .then((response) => {
                    if (
                        response.ok &&
                        (SHELL.includes(url.pathname) ||
                            /\.(?:js|css|wasm|png|svg|woff2?)$/i.test(url.pathname))
                    ) {
                        const copy = response.clone();
                        caches
                            .open(CACHE_NAME)
                            .then((cache) => cache.put(request, copy))
                            .catch(() => {});
                    }
                    return response;
                })
                .catch(() => cached);
        }),
    );
});
