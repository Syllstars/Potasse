// Garde l'application sur le téléphone pour l'ouvrir sans réseau. Change VERSION à chaque modification de docs/.
const VERSION = "potasse-12";
const FILES = ["./", "app.js", "reviser.js", "exemple.json", "app.css", "manifest.json", "icon-180.png", "icon-512.png"];
self.addEventListener("install", (e) => e.waitUntil(caches.open(VERSION).then((c) => c.addAll(FILES)).then(() => self.skipWaiting())));
self.addEventListener("activate", (e) => e.waitUntil(caches.keys().then((keys) => Promise.all(keys.filter((k) => k.startsWith("potasse-") && k !== VERSION).map((k) => caches.delete(k)))).then(() => self.clients.claim())));
self.addEventListener("fetch", (e) => e.respondWith(caches.match(e.request, { ignoreSearch: true }).then((hit) => hit ?? fetch(e.request))));
