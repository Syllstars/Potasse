// Échange avec le téléphone par le Wi-Fi de la maison : un petit serveur ouvert seulement pendant l'échange,
// à une adresse secrète affichée en QR code. Rien ne passe par Internet.
import http from "node:http";
import dgram from "node:dgram";
import { randomBytes } from "node:crypto";
import { esc } from "./export.js";

// Adresse du PC sur le réseau local (choisie par le système, aucun paquet n'est envoyé).
export const localAddress = () => new Promise((resolve, reject) => {
  const socket = dgram.createSocket("udp4");
  const fail = () => { socket.close(); reject(new Error("Le PC n'est relié à aucun réseau. Connecte-le au même Wi-Fi que le téléphone.")); };
  socket.once("error", fail);
  socket.connect(9, "10.255.255.255", () => { const { address } = socket.address(); socket.close(); resolve(address); });
});

const page = (name, payload) => `<!doctype html><html lang="fr"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>Potasse</title>
<style>:root{color-scheme:light dark}body{font:18px/1.5 system-ui;max-width:560px;margin:auto;padding:24px 18px}button,a.b{display:block;width:100%;box-sizing:border-box;text-align:center;font:inherit;font-weight:600;padding:14px;border:0;border-radius:10px;background:#ffd23f;color:#2b1d10;margin:12px 0;text-decoration:none}a.b{background:none;color:inherit;border:1px solid #888}textarea{width:100%;box-sizing:border-box;font:inherit;border-radius:10px;padding:10px}h2{margin-top:2em}</style>
<h1>Potasse</h1>
<p>Première fois ? <a href="https://syllstars.github.io/Potasse/">Installe d'abord Potasse sur ce téléphone</a>.</p>
${payload ? `<h2>Recevoir « ${esc(name)} »</h2><p>Copie le cours, puis ouvre Potasse sur ton téléphone et touche « Ajouter un cours ».</p>
<button id="copy">Copier le cours</button><a class="b" href="cours" download="cours.potasse.json">Ou télécharger le fichier</a>` : ""}
<h2>Envoyer mon bilan</h2><p>Dans Potasse, ouvre « Mon bilan » et touche « Copier pour le PC ». Colle-le ensuite ici : il part tout seul.</p>
<textarea id="results" rows="4" aria-label="Bilan"></textarea><button id="send">Envoyer au PC</button><p id="status" role="status"></p>
<script>
const say = (t) => (document.getElementById("status").textContent = t);
const data = fetch("cours").then((r) => r.ok ? r.text() : "");
let ready = ""; data.then((t) => ready = t);
document.getElementById("copy")?.addEventListener("click", (e) => {
  // navigator.clipboard est réservé aux adresses https : ancienne méthode.
  const area = document.createElement("textarea"); area.value = ready; area.readOnly = true; document.body.append(area);
  area.select(); area.setSelectionRange(0, ready.length);
  e.target.textContent = ready && document.execCommand("copy") ? "Copié ! Ouvre Potasse." : "Échec : utilise le fichier";
  area.remove();
});
const send = async () => {
  try { const r = await fetch("resultats", { method: "POST", body: document.getElementById("results").value }); say(await r.text()); } catch { say("Le PC ne répond plus."); }
};
document.getElementById("send").onclick = send;
// Un collage suffit : la case n'est remplie qu'après cet événement.
document.getElementById("results").onpaste = () => setTimeout(send);
</script></html>`;

// onResults(texte) renvoie le message à afficher sur le téléphone.
export async function openTransfer({ name, payload, onResults }) {
  const token = randomBytes(12).toString("base64url");
  const server = http.createServer(async (req, res) => {
    const reply = (status, type, body) => res.writeHead(status, { "Content-Type": `${type}; charset=utf-8`, "Cache-Control": "no-store" }).end(body);
    try {
      if (req.url === `/${token}/` && req.method === "GET") return reply(200, "text/html", page(name, payload));
      if (req.url === `/${token}/cours` && req.method === "GET") return payload ? reply(200, "application/json", payload) : reply(404, "text/plain", "");
      if (req.url === `/${token}/resultats` && req.method === "POST") {
        const chunks = [];
        let size = 0;
        for await (const c of req) { if ((size += c.length) > 5e6) return reply(413, "text/plain", "Trop de données."); chunks.push(c); }
        return reply(200, "text/plain", await onResults(Buffer.concat(chunks).toString("utf8")));
      }
      reply(404, "text/plain", "Adresse inconnue.");
    } catch (e) { reply(400, "text/plain", e.message); }
  });
  const address = await localAddress();
  await new Promise((resolve, reject) => server.once("error", reject).listen(0, address, resolve));
  return { url: `http://${address}:${server.address().port}/${token}/`, close: () => { server.close(); server.closeAllConnections(); } };
}
