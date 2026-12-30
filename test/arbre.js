// Dessine une carte de gauche à droite, comme celles des cours scannés : sert à essayer leur lecture (lib/ocr.js).
import { esc } from "../lib/export.js";

const COLORS = ["#c3caff", "#b9d3ef", "#a1ddd0", "#9defbb", "#cdffa1"];
const CHAR = 8.2, LINE = 18, PAD = 10, GAP = 44;

function wrap(text, max = 30) {
  const lines = [""];
  for (const word of text.split(/\s+/)) {
    if (lines.at(-1) && lines.at(-1).length + word.length >= max) lines.push(word);
    else lines[lines.length - 1] = `${lines.at(-1)} ${word}`.trim();
  }
  return lines;
}

export function treeSVG(root) {
  const widths = [], boxes = [], links = [];
  let bottom = 4;
  const measure = (node, depth) => {
    const lines = wrap(node.nom);
    widths[depth] = Math.max(widths[depth] ?? 0, Math.max(...lines.map((l) => l.length)) * CHAR + 2 * PAD);
    return { depth, lines, h: lines.length * LINE + 14, kids: node.enfants.map((k) => measure(k, depth + 1)) };
  };
  const place = (n) => {
    const top = bottom;
    if (n.kids.length) {
      n.kids.forEach(place);
      n.y = (n.kids[0].y + n.kids.at(-1).y) / 2;
      bottom = Math.max(bottom, n.y + n.h / 2 + 8);
      n.y = Math.max(n.y, top + n.h / 2);
    } else {
      n.y = top + n.h / 2;
      bottom = top + n.h + 8;
    }
  };
  const tree = measure(root, 0);
  place(tree);
  const left = widths.map((_, i) => 2 + widths.slice(0, i).reduce((a, w) => a + w + GAP, 0));
  const draw = (n) => {
    const x = left[n.depth], w = Math.max(...n.lines.map((l) => l.length)) * CHAR + 2 * PAD;
    boxes.push(`<rect x="${x}" y="${n.y - n.h / 2}" width="${w}" height="${n.h}" rx="6" fill="${COLORS[n.depth % COLORS.length]}"/>` +
      n.lines.map((l, i) => `<text x="${x + PAD}" y="${n.y - n.h / 2 + 7 + LINE * (i + 0.75)}">${esc(l)}</text>`).join(""));
    for (const k of n.kids) {
      const a = x + w, b = left[k.depth], m = (a + b) / 2;
      links.push(`<path d="M${a} ${n.y}C${m} ${n.y} ${m} ${k.y} ${b} ${k.y}"/>`);
      draw(k);
    }
  };
  draw(tree);
  const W = Math.ceil(left.at(-1) + widths.at(-1) + 2), H = Math.ceil(bottom);
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${W} ${H}" width="${W}" height="${H}" role="img" aria-label="Carte mentale : ${esc(root.nom)}" font-family="system-ui,sans-serif" font-size="14"><g fill="none" stroke="#6f93b5" stroke-width="1.6">${links.join("")}</g><g fill="#1b1f26">${boxes.join("")}</g></svg>`;
}
