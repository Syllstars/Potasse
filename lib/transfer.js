// Échange avec le téléphone par le Wi-Fi de la maison : un petit serveur qui donne les cours seulement pendant l'échange,
// à une adresse secrète affichée en QR code. Rien ne passe par Internet.
import http from "node:http";
import os from "node:os";
import { execFile } from "node:child_process";
import dgram from "node:dgram";
import { randomBytes } from "node:crypto";
import { esc } from "./export.js";

// Adresse choisie par le système pour sortir (aucun paquet n'est envoyé).
const routed = () => new Promise((resolve) => {
  const socket = dgram.createSocket("udp4");
  const end = (address) => { socket.close(); resolve(address); };
  socket.once("error", () => end());
  socket.connect(9, "10.255.255.255", () => end(socket.address().address));
});

// Adresses du PC que le téléphone peut joindre, la plus probable d'abord. Un VPN ou une machine virtuelle
// ajoute une carte réseau que le téléphone ne voit pas : elle passe en dernier.
const VIRTUAL = /vethernet|virtual|vmware|vbox|hyper-v|wsl|docker|vpn|\btap\b|\btun|tailscale|zerotier|wireguard|wintun|proton|nord/i;
export function rank(interfaces, first) {
  const list = Object.entries(interfaces).flatMap(([name, all]) => all.filter((a) => a.family === "IPv4" && !a.internal && !a.address.startsWith("169.254.")).map(({ address }) => ({ name, address })));
  const cost = ({ name, address }) => (VIRTUAL.test(name) ? 2 : 0) + (address === first ? 0 : 1);
  return list.sort((a, b) => cost(a) - cost(b));
}

const EXPIRED = `<!doctype html><html lang="fr"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>Potasse</title><style>:root{color-scheme:light dark}body{font:18px/1.5 system-ui;max-width:560px;margin:auto;padding:24px 18px}</style>
<h1>Ce code n'est plus valable</h1><p>Sur le PC, clique de nouveau sur « Envoyer vers l'iPhone », puis scanne le nouveau code avec l'appareil photo.</p></html>`;

const page = (name, payload) => `<!doctype html><html lang="fr"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>Potasse</title>
<style>:root{color-scheme:light dark}body{font:18px/1.5 system-ui;max-width:560px;margin:auto;padding:24px 18px}button,a.b{display:block;width:100%;box-sizing:border-box;text-align:center;font:inherit;font-weight:600;padding:14px;border:0;border-radius:10px;background:#ffd23f;color:#2b1d10;margin:12px 0;text-decoration:none}a.b{background:none;color:inherit;border:1px solid #888}textarea{width:100%;box-sizing:border-box;font:inherit;border-radius:10px;padding:10px}h2{margin-top:2em}</style>
<h1>Potasse</h1>
<p>Première fois ? <a href="https://syllstars.github.io/Potasse/">Installe d'abord Potasse sur ce téléphone</a>.</p>
${payload ? `<h2>Recevoir « ${esc(name)} »</h2><p>Copie le cours, puis ouvre Potasse sur ton téléphone et touche « Ajouter un cours ». S'il y est déjà, seules les nouveautés s'ajoutent, et tes réponses sont gardées.</p>
<button id="copy" disabled>Le cours arrive…</button><a class="b" href="cours" download="cours.potasse.json">Ou télécharger le fichier</a>` : ""}
<h2>Envoyer mon bilan</h2><p>Dans Potasse, ouvre « Mon bilan » et touche « Copier pour le PC ». Colle-le ensuite ici : il part tout seul.</p>
<textarea id="results" rows="4" aria-label="Bilan"></textarea><button id="send">Envoyer au PC</button><p id="status" role="status"></p>
<script>
const say = (t) => (document.getElementById("status").textContent = t);
const data = fetch("cours").then((r) => r.ok ? r.text() : "");
let ready = "";
const copy = document.getElementById("copy");
data.then((t) => { ready = t; if (copy) { copy.disabled = false; copy.textContent = "Copier le cours"; } }, () => { if (copy) copy.textContent = "Le PC ne répond plus. Recharge la page."; });
copy?.addEventListener("click", (e) => {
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

// Le serveur reste ouvert jusqu'à la fermeture de Potasse, mais ne sert un cours que pendant l'échange. Une ancienne page
// du téléphone, rechargée plus tard, reçoit ainsi une explication : sur un port fermé, Windows ne répond rien et elle chargerait sans fin.
const PORT = 38147;
let server, current;
const listen = (port) => new Promise((resolve, reject) => {
  const made = http.createServer(answer).once("error", reject).listen(port, "0.0.0.0", () => resolve(made));
});

async function answer(req, res) {
  const reply = (status, type, body) => res.writeHead(status, { "Content-Type": `${type}; charset=utf-8`, "Cache-Control": "no-store" }).end(body);
  const [, token, what] = /^\/([\w-]+)\/(\w*)$/.exec(req.url) ?? [];
  if (!current || token !== current.token) return reply(410, "text/html", EXPIRED);
  const { name, payload, onResults, onPhone } = current;
  try {
    if (what === "" && req.method === "GET") { onPhone?.(); return reply(200, "text/html", page(name, payload)); }
    if (what === "cours" && req.method === "GET") return payload ? reply(200, "application/json", payload) : reply(404, "text/plain", "");
    if (what === "resultats" && req.method === "POST") {
      const chunks = [];
      let size = 0;
      for await (const c of req) { if ((size += c.length) > 5e6) return reply(413, "text/plain", "Trop de données."); chunks.push(c); }
      return reply(200, "text/plain", await onResults(Buffer.concat(chunks).toString("utf8")));
    }
    reply(404, "text/plain", "Adresse inconnue.");
  } catch (e) { reply(400, "text/plain", e.message); }
}

// onResults(texte) renvoie le message à afficher sur le téléphone. onPhone() est appelé quand il ouvre la page.
export async function openTransfer(content) {
  const addresses = rank(os.networkInterfaces(), await routed());
  if (!addresses.length) throw new Error("Le PC n'est relié à aucun réseau. Connecte-le au même Wi-Fi que le téléphone.");
  server ??= await listen(PORT).catch(() => listen(0));
  const mine = (current = { ...content, token: randomBytes(12).toString("base64url") });
  return { addresses, urls: addresses.map(({ address }) => `http://${address}:${server.address().port}/${mine.token}/`), close: () => { if (current === mine) current = null; } };
}

// Le pare-feu de Windows ignore le téléphone sans rien dire : sa page charge alors sans fin. Une règle « bloquer », posée
// quand on ferme la question de Windows, l'emporte sur toute autorisation : on retire donc d'abord celles de Potasse.
// La nouvelle règle ne vaut que pour Potasse et pour les appareils du réseau de la maison.
export const RULE = "Potasse (échange avec le téléphone)";
// PowerShell prend aussi les apostrophes courbes pour des guillemets : toutes sont doublées.
export const firewallScript = (exe, name = RULE) => `$ErrorActionPreference = 'Stop'
$exe = '${exe.replace(/['‘’‚‛]/g, "$&$&")}'
Get-NetFirewallApplicationFilter | Where-Object { $_.Program -eq $exe } | Get-NetFirewallRule | Where-Object { $_.Direction -eq 'Inbound' } | Remove-NetFirewallRule
New-NetFirewallRule -DisplayName '${name}' -Direction Inbound -Action Allow -Program $exe -Protocol TCP -RemoteAddress LocalSubnet -Profile Any | Out-Null`;
const encoded = (script) => Buffer.from(script, "utf16le").toString("base64");
export const powershell = (script) => new Promise((resolve, reject) => {
  execFile("powershell.exe", ["-NoProfile", "-NonInteractive", "-EncodedCommand", encoded(script)], { windowsHide: true, timeout: 120000 }, (e, out) => (e ? reject(e) : resolve(out)));
});
// Ce qui peut encore bloquer le téléphone. `rule` : la règle de Potasse est en place ; `closed` : Windows refuse toute entrée, même autorisée ;
// `others` : antivirus et pare-feu actifs autres que ceux de Windows, qui ont leurs propres réglages. null ou vide si on ne peut pas savoir.
const STATUS = `$ProgressPreference = 'SilentlyContinue'
[Console]::OutputEncoding = [Text.Encoding]::UTF8
$rule = $null; $closed = $false; $others = @()
try { $rule = @(Get-NetFirewallRule -DisplayName '${RULE}' -ErrorAction SilentlyContinue | Where-Object { $_.Enabled -eq 'True' -and $_.Action -eq 'Allow' }).Count -gt 0 } catch {}
try { $closed = @(Get-NetFirewallProfile -PolicyStore ActiveStore -ErrorAction Stop | Where-Object { $_.Enabled -eq 'True' -and $_.AllowInboundRules -eq 'False' }).Count -gt 0 } catch {}
foreach ($class in 'FirewallProduct', 'AntiVirusProduct') {
  try { $others += @(Get-CimInstance -Namespace root/SecurityCenter2 -ClassName $class -ErrorAction Stop | Where-Object { ($_.productState -band 0x1000) -and $_.displayName -notmatch 'Defender|Windows' } | ForEach-Object { $_.displayName }) } catch {}
}
@{ rule = $rule; closed = $closed; others = @($others | Select-Object -Unique) } | ConvertTo-Json -Compress`;
export const firewallStatus = async () => JSON.parse(await powershell(STATUS));
// Windows demande lui-même la confirmation (droits d'administrateur).
export const allowPhone = (exe) => powershell(`$ErrorActionPreference = 'Stop'
$p = Start-Process powershell.exe -Verb RunAs -WindowStyle Hidden -Wait -PassThru -ArgumentList '-NoProfile','-NonInteractive','-EncodedCommand','${encoded(firewallScript(exe))}'
exit $p.ExitCode`).catch((e) => { throw new Error("Windows n'a pas donné l'autorisation. Il faut accepter sa question, avec un compte administrateur.", { cause: e }); });
