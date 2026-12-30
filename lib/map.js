// Dessine une carte mentale { nom, enfants } en fleur : l'idée centrale au cœur, un pétale par branche avec ses détails.
import { esc } from "./export.js";

const COLORS = ["#ffc9d6", "#ffd9b0", "#cdeeb4", "#b5ead9", "#bfe0fb", "#d3ccff", "#f3c8f0"];
const CHAR = 7.4, LINE = 17;
const range = (from, to, step) => Array.from({ length: Math.floor((to - from) / step) + 1 }, (_, i) => from + i * step);

function wrap(text, max) {
  const lines = [""];
  for (const word of text.split(/\s+(?![?!:;»%])/)) {
    if (lines.at(-1) && lines.at(-1).length + word.length >= max) lines.push(word);
    else lines[lines.length - 1] = `${lines.at(-1)} ${word}`.trim();
  }
  return lines;
}

// Au-delà de deux niveaux, la suite tient sur la même ligne : « Chargés : Lysine, Arginine ».
const flat = (n) => (n.enfants.length ? `${n.nom} : ${n.enfants.map(flat).join(", ")}` : n.nom);

// Le plus petit ovale qui contient des lignes de texte centrées.
function oval(name, details, max) {
  const lines = wrap(name, max).map((t) => ({ t, bold: true, y: 0 }));
  let y = 0;
  lines.forEach((l) => { l.y = y; y += LINE; });
  for (const d of details) { y += 5; for (const t of wrap(d, max)) { lines.push({ t, y }); y += LINE; } }
  lines.forEach((l) => { l.y -= y / 2; l.w = l.t.length * CHAR * (l.bold ? 1.08 : 1) / 2; });
  const w = Math.max(...lines.map((l) => l.w)), h = y / 2;
  const k = Math.max(...lines.flatMap((l) => [l.y, l.y + LINE].map((e) => Math.hypot(l.w / w, e / h))));
  return { lines, rx: w * k + 7, ry: h * k + 7 };
}

const ANGLES = range(0, 6.2, Math.PI / 16);
const touch = (a, b) => Math.hypot((a.x - b.x) / b.rx, (a.y - b.y) / b.ry) < 1 || ANGLES.some((t) => Math.hypot((a.x + (a.rx + 3) * Math.cos(t) - b.x) / b.rx, (a.y + (a.ry + 3) * Math.sin(t) - b.y) / b.ry) < 1);

// narrow : pour un écran de téléphone, la fleur la moins large ; sinon celle qui remplit le mieux un écran de PC.
export function mapSVG(root, { narrow = false } = {}) {
  const n = root.enfants.length;
  let best;
  for (const max of narrow ? [12, 14, 17, 20] : [18, 22, 26, 30]) {
    const heart = { ...oval(root.nom, [], narrow ? 14 : 18), x: 0, y: 0 };
    const petals = root.enfants.map((b) => oval(b.nom, b.enfants.map(flat), max));
    // Mis bout à bout, les pétales donnent un rayon où ils tiennent toujours, même très nombreux.
    const far = petals.reduce((sum, p) => sum + 2 * Math.max(p.rx, p.ry), 2 * Math.max(heart.rx, heart.ry)), radii = range(0, far, Math.max(14, far / 100));
    for (const turn of [0, Math.PI / n]) for (const A of radii) {
      for (const B of radii) {
        petals.forEach((p, i) => { const a = -Math.PI / 2 + turn + (2 * Math.PI * i) / n; p.x = A * Math.cos(a); p.y = B * Math.sin(a); });
        const inner = { ...heart, rx: heart.rx * 0.9, ry: heart.ry * 0.9 };
        if (petals.some((p, i) => touch(p, inner) || touch(inner, p) || petals.some((q, j) => j > i && touch(p, q)))) continue;
        const l = Math.min(...petals.map((p) => p.x - p.rx)) - 4, r = Math.max(...petals.map((p) => p.x + p.rx)) + 4;
        const t = Math.min(...petals.map((p) => p.y - p.ry)) - 4, b = Math.max(...petals.map((p) => p.y + p.ry)) + 4;
        const cost = narrow ? Math.max(r - l, 340) * 3 + (b - t) : Math.max((r - l) / 1.5, b - t);
        if (!best || cost < best.cost) best = { cost, heart, petals: petals.map((p) => ({ ...p })), l, t, W: r - l, H: b - t };
        break;
      }
    }
  }
  const { heart, petals, l, t, W, H } = best;
  const words = (o) => o.lines.map((s) => `<text x="${o.x.toFixed(1)}" y="${(o.y + s.y + 13).toFixed(1)}"${s.bold ? ' font-weight="700"' : ""}>${esc(s.t)}</text>`).join("");
  // Du cœur, deux tangentes à l'ovale : la pointe du pétale.
  const petal = (p, i) => {
    const u = -p.x / p.rx, v = -p.y / p.ry, d = Math.hypot(u, v), a = Math.atan2(v, u), s = Math.acos(1 / d);
    const at = (k) => `${(p.x + p.rx * Math.cos(k)).toFixed(1)} ${(p.y + p.ry * Math.sin(k)).toFixed(1)}`;
    return `<path d="M0 0L${at(a + s)}A${p.rx.toFixed(1)} ${p.ry.toFixed(1)} 0 1 1 ${at(a - s)}Z" fill="${COLORS[i % COLORS.length]}"/>`;
  };
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="${l.toFixed(1)} ${t.toFixed(1)} ${W.toFixed(1)} ${H.toFixed(1)}" width="${Math.ceil(W)}" height="${Math.ceil(H)}" role="img" aria-label="Carte mentale : ${esc(root.nom)}" font-family="system-ui,sans-serif" font-size="14" text-anchor="middle"><g stroke="#fff" stroke-width="2" stroke-linejoin="round">${petals.map(petal).join("")}<ellipse rx="${heart.rx.toFixed(1)}" ry="${heart.ry.toFixed(1)}" fill="#ffe27a"/></g><g fill="#1b1f26">${petals.map(words).join("")}${words(heart)}</g></svg>`;
}
