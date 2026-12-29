/* ═══════════════════════════════════════════════════════════
   MCU TRACKER — SERVICE WORKER (Proper PWA Caching)
   ═══════════════════════════════════════════════════════════ */

const CACHE_NAME = 'mcu-tracker-v14';
const SDK_CACHE = 'mcu-tracker-sdk-v1';
const IMAGE_CACHE = 'mcu-tracker-images-v1';
const MAX_IMAGE_ENTRIES = 150;
const STATIC_ASSETS = [
  "./",
  "./index.html",
  "./download.html",
  "./og-preview.jpg",
  "./manifest.json",
  "./mcu_tracker_icon_192x192.png",
  "./mcu_tracker_icon_512x512.png",
  "./mcu_tracker_icon_192x192_maskable.png",
  "./mcu_tracker_icon_512x512_maskable.png",
  "./apple-touch-icon.png",
  "./css/style.css",
  "./css/themes.css",
  "./css/animations.css",
  "./js/firebase.js",
  "./js/theme.js",
  "./js/auth.js",
  "./js/movies.js",
  "./js/tracker.js",
  "./js/admin.js"
];

// Live API calls — always go straight to the network (never cached)
const NETWORK_ONLY_HOSTS = [
  "firestore.googleapis.com",
  "identitytoolkit.googleapis.com",
  "securetoken.googleapis.com",
  "firebaseinstallations.googleapis.com",
  "www.googleapis.com",
  "apis.google.com",
  "marvel-mcu-tracker.onrender.com",
  "api.web3forms.com"
];

function isNetworkOnly(url) {
  return (
    NETWORK_ONLY_HOSTS.includes(url.hostname) ||
    url.hostname.endsWith(".firebaseapp.com") ||
    url.hostname.endsWith(".firebaseio.com")
  );
}

function isSdkOrFont(url) {
  return (
    url.hostname === "www.gstatic.com" ||
    url.hostname === "fonts.googleapis.com" ||
    url.hostname === "fonts.gstatic.com"
  );
}

async function trimCache(cacheName, maxItems) {
  try {
    const cache = await caches.open(cacheName);
    const keys = await cache.keys();
    if (keys.length > maxItems) {
      const toDelete = keys.slice(0, keys.length - maxItems);
      await Promise.all(toDelete.map(key => cache.delete(key)));
    }
  } catch (e) {}
}

self.addEventListener("install", function (event) {
  event.waitUntil(
    caches.open(CACHE_NAME).then(function (cache) {
      // Cache each file on its own: one missing file must not stop the rest
      // (cache.addAll fails as a whole if a single request fails).
      return Promise.all(
        STATIC_ASSETS.map(function (asset) {
          return cache.add(asset).catch(function (err) {
            console.warn("⚠️ Could not cache " + asset + ":", err);
          });
        })
      );
    }).then(function () {
      return self.skipWaiting();
    })
  );
});

self.addEventListener("activate", function (event) {
  const validCaches = new Set([CACHE_NAME, SDK_CACHE, IMAGE_CACHE]);
  event.waitUntil(
    caches.keys().then(function (cacheNames) {
      return Promise.all(
        cacheNames.map(function (name) {
          if (!validCaches.has(name)) return caches.delete(name);
        })
      );
    }).then(function () {
      return self.clients.claim();
    })
  );
});

self.addEventListener("fetch", function (event) {
  const request = event.request;
  const url = new URL(request.url);

  if (request.method !== "GET") return;
  if (!url.protocol.startsWith("http")) return;
  if (isNetworkOnly(url)) return;

  // HTML navigation requests: network first, cached page when offline
  if (request.mode === "navigate" || request.destination === "document") {
    event.respondWith(
      fetch(request)
        .then(function (response) {
          if (response.ok && response.status === 200) {
            const responseClone = response.clone();
            caches.open(CACHE_NAME).then(function (cache) {
              cache.put("./index.html", responseClone);
            }).catch(function () {});
          }
          return response;
        })
        .catch(function () {
          return caches.match("./index.html");
        })
    );
    return;
  }

  // Our own CSS / JS / manifest: network first, so a new deploy is picked up
  // immediately; the cached copy is used only when offline.
  if (url.origin === self.location.origin) {
    event.respondWith(
      fetch(request)
        .then(function (response) {
          if (response.status === 200) {
            const responseClone = response.clone();
            caches.open(CACHE_NAME).then(function (cache) {
              cache.put(request, responseClone);
            }).catch(function () {});
          }
          return response;
        })
        .catch(function () {
          return caches.match(request);
        })
    );
    return;
  }

  // Keep Firebase SDK modules and Google Fonts in a dedicated cache so image
  // eviction can never break offline startup.
  if (isSdkOrFont(url)) {
    event.respondWith(
      caches.open(SDK_CACHE).then(function (cache) {
        return cache.match(request).then(function (cached) {
          if (cached) return cached;
          return fetch(request).then(function (response) {
            if (response.status === 200) {
              cache.put(request, response.clone()).catch(function () {});
            }
            return response;
          });
        });
      })
    );
    return;
  }

  // External images / posters: cache first with bounded size
  event.respondWith(
    caches.open(IMAGE_CACHE).then(function (cache) {
      return cache.match(request).then(function (cached) {
        if (cached) return cached;
        return fetch(request).then(function (response) {
          if (response.status === 200) {
            cache.put(request, response.clone()).then(function () {
              trimCache(IMAGE_CACHE, MAX_IMAGE_ENTRIES);
            }).catch(function () {});
          }
          return response;
        });
      });
    })
  );
});
