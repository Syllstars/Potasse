// Dessine une carte mentale { nom, enfants } en fleur : l'idée centrale au milieu, les autres bulles tout autour, reliées par des traits fins.
import { esc } from "./export.js";

// Une couleur par branche : la bulle de l'idée, celles de ses détails, et le trait.
const COLORS = [["#ffb3c6", "#ffe6ec", "#e0708f"], ["#ffc98f", "#ffedd9", "#d98a35"], ["#b5e08f", "#e6f6d9", "#6fa83f"], ["#93dcc4", "#dcf5ed", "#3a9e80"], ["#a3d0f7", "#e1f0fd", "#4a8fcc"], ["#c3b8ff", "#ece8ff", "#7f6fd6"], ["#ebb0e6", "#fae5f8", "#b85fb0"]];
const CHAR = 7.3, LINE = 17, GAP = 9;
const range = (from, to, step) => Array.from({ length: Math.floor((to - from) / step) + 1 }, (_, i) => from + i * step);

function wrap(text, max) {
  const lines = [""];
  for (const word of text.split(/\s+(?![?!:;»%])/)) {
    if (lines.at(-1) && lines.at(-1).length + word.length >= max) lines.push(word);
    else lines[lines.length - 1] = `${lines.at(-1)} ${word}`.trim();
  }
  return lines;
}

const overlap = (a, b) => Math.abs(a.x - b.x) < (a.w + b.w) / 2 + GAP && Math.abs(a.y - b.y) < (a.h + b.h) / 2 + GAP;
// Le trait de a à b est une courbe ; bend(a, b) est le point qui l'attire.
const bend = (a, b) => (a.depth ? [a.x * 0.35 + b.x * 0.65, a.y * 0.65 + b.y * 0.35] : [b.x * 0.6, b.y * 0.4]);
// Passe-t-il sur la bulle c ? Dix points suffisent, les bulles sont larges.
const crosses = (a, b, c) => {
  const [u, v] = bend(a, b), on = (t, p, q, r) => (1 - t) ** 2 * p + 2 * t * (1 - t) * q + t * t * r;
  for (let t = 0.1; t < 0.95; t += 0.08) if (Math.abs(on(t, a.x, u, b.x) - c.x) < c.w / 2 + 2 && Math.abs(on(t, a.y, v, b.y) - c.y) < c.h / 2 + 2) return true;
  return false;
};

// narrow : pour un écran de téléphone, la fleur la moins large ; sinon celle qui remplit le mieux un écran de PC.
// part : numéro de la partie. Chaque idée a une place vide data-b="partie/idée", remplie avec les résultats par withScores() (docs/reviser.js).
export function mapSVG(root, { narrow = false, part = 0 } = {}) {
  let best;
  for (const max of narrow ? [12, 15] : [18, 24]) {
    const nodes = [], ends = [], links = [];
    const build = (n, depth, color) => {
      const lines = wrap(n.nom, depth ? max : max + 2), bold = depth < 2 ? 1.08 : 1;
      const node = { depth, color, lines, x: 0, y: 0, w: Math.max(...lines.map((l) => l.length)) * CHAR * bold + (depth ? 20 : 34), h: lines.length * LINE + ([30, 20][depth] ?? 12) };
      nodes.push(node);
      node.kids = n.enfants.map((k, i) => build(k, depth + 1, depth ? color : i % COLORS.length));
      node.kids.forEach((k) => links.push([node, k]));
      if (!node.kids.length) ends.push(node);
      return node;
    };
    const heart = build(root, 0, 0), deep = Math.max(...nodes.map((n) => n.depth));
    // Les bulles du bout sont sur un ovale, espacées selon leur taille ; un peu plus d'espace entre deux branches.
    const w = ends.reduce((n, e) => n + e.w, 0) / ends.length + GAP, h = ends.reduce((n, e) => n + e.h, 0) / ends.length + GAP;
    let run = 0;
    const spots = ends.map((e, i) => (run += i && ends[i - 1].color !== e.color ? 1.35 : 1)), turn = run + 0.35;
    // Une idée est devant ses détails du milieu, plus près du centre qu'eux.
    const center = (n, f) => {
      if (!n.kids.length) return [n];
      const mine = n.kids.flatMap((k) => center(k, f)), m = mine.length, r = deep > 2 ? f + ((1 - f) * (n.depth - 1)) / (deep - 1) : f;
      const [a, b] = [mine[(m - 1) >> 1], mine[m >> 1]];
      if (n.depth) { n.x = ((a.x + b.x) / 2) * r; n.y = ((a.y + b.y) / 2) * r; }
      return mine;
    };
    const clash = () => { for (let i = 0; i < nodes.length; i++) for (let j = i + 1; j < nodes.length; j++) if (overlap(nodes[i], nodes[j])) return true; return false; };
    const first = 200 + ends.length * 30;
    for (let far = first, step = far / 40; far === first || !best; far *= 1.6, step *= 1.6) for (const A of range(80, far, step)) for (const B of range(80, far, step)) {
      const size = (W, H) => (narrow ? Math.max(W, 350) * 3 + H : Math.max(W / 1.6, H));
      if (best && size(2 * A, 2 * B) >= best.cost) break;
      const ring = [];
      let sum = 0;
      for (let k = 0; k <= 180; k++) {
        const a = (k * Math.PI) / 90 - Math.PI / 2, x = A * Math.cos(a), y = B * Math.sin(a), p = ring.at(-1);
        if (p) sum += Math.max(Math.abs(x - p.x) / w, Math.abs(y - p.y) / h);
        ring.push({ x, y, sum });
      }
      if (sum < turn * 0.9) continue;
      for (const shift of [0, 0.5, 1, 1.5]) {
        ends.forEach((e, i) => { const at = (((spots[i] - 1 + shift) / turn) % 1) * sum, p = ring.find((r) => r.sum >= at); e.x = p.x; e.y = p.y; });
        for (const f of [0.42, 0.5, 0.58, 0.66]) {
          center(heart, f);
          if (clash()) continue;
          const l = Math.min(...nodes.map((n) => n.x - n.w / 2)) - 4, r = 8 + Math.max(...nodes.map((n) => n.x + n.w / 2));
          const t = Math.min(...nodes.map((n) => n.y - n.h / 2)) - 12, b = Math.max(...nodes.map((n) => n.y + n.h / 2)) + 4;
          let cost = size(r - l, b - t);
          for (const [p, k] of links) { if (best && cost >= best.cost) break; if (nodes.some((n) => n !== p && n !== k && crosses(p, k, n))) cost += narrow ? 200 : 60; }
          if (!best || cost < best.cost) best = { cost, l, t, W: r - l, H: b - t, links, nodes, at: nodes.map(({ x, y }) => [x, y]) };
        }
      }
    }
  }
  const { l, t, W, H, links, nodes, at } = best, n1 = (v) => v.toFixed(1);
  nodes.forEach((n, i) => ([n.x, n.y] = at[i]));
  const line = ([p, k]) => `<path d="M${n1(p.x)} ${n1(p.y)}Q${bend(p, k).map(n1).join(" ")} ${n1(k.x)} ${n1(k.y)}" stroke="${COLORS[k.color][2]}"/>`;
  const bubble = (n) => (n.depth ? `<rect x="${n1(n.x - n.w / 2)}" y="${n1(n.y - n.h / 2)}" width="${n1(n.w)}" height="${n1(n.h)}" rx="14" fill="${COLORS[n.color][n.depth > 1 ? 1 : 0]}"/>` : `<ellipse rx="${n1(n.w / 2)}" ry="${n1(n.h / 2)}" fill="#ffe27a"/>`) +
    `<g${n.depth < 2 ? ' font-weight="700"' : ""}>${n.lines.map((s, i) => `<text x="${n1(n.x)}" y="${n1(n.y + (i - n.lines.length / 2) * LINE + (n.depth === 1 ? 17 : 13))}">${esc(s)}</text>`).join("")}</g>`;
  const place = (n, i) => `<g data-b="${part}/${i ? i - 1 : ""}" transform="translate(${n1(n.x + (n.depth ? n.w / 2 - 16 : 0))} ${n1(n.y - n.h / 2 - 1)})"></g>`;
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="${n1(l)} ${n1(t)} ${n1(W)} ${n1(H)}" width="${Math.ceil(W)}" height="${Math.ceil(H)}" role="img" aria-label="Carte mentale : ${esc(root.nom)}" font-family="system-ui,sans-serif" font-size="14" text-anchor="middle"><g fill="none" stroke-width="1.6">${links.map(line).join("")}</g><g fill="#1b1f26">${nodes.map(bubble).join("")}</g>${[nodes[0], ...nodes[0].kids].map(place).join("")}</svg>`;
}
