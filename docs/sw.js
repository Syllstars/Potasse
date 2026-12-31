// Garde l'application sur le téléphone pour l'ouvrir sans réseau. Change VERSION à chaque modification de docs/, comme dans app.js et package.json :
// app.js lit cette ligne en ligne pour savoir s'il y a plus récent.
const VERSION = "potasse-1.4.1";
const FILES = ["./", "app.js", "reviser.js", "film.js", "forme.js", "qr/index.js", "qr/decode.js", "exemple.json", "app.css", "manifest.json", "icon-180.png", "icon-512.png"];
self.addEventListener("install", (e) => e.waitUntil(caches.open(VERSION).then((c) => c.addAll(FILES.map((f) => new Request(f, { cache: "reload" })))).then(() => self.skipWaiting())));
self.addEventListener("activate", (e) => e.waitUntil(caches.keys().then((keys) => Promise.all(keys.filter((k) => k.startsWith("potasse-") && k !== VERSION).map((k) => caches.delete(k)))).then(() => self.clients.claim())));
// Les rappels passent sans intermédiaire : l'iPhone doit recevoir un vrai fichier de calendrier.
self.addEventListener("fetch", (e) => e.request.url.endsWith(".ics") || e.respondWith(caches.match(e.request, { ignoreSearch: true }).then((hit) => hit ?? fetch(e.request))));
