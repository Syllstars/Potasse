// Lit le texte des images et des pages scannées, sur le PC.
import path from "node:path";
import { createRequire } from "node:module";
import { createCanvas, loadImage } from "@napi-rs/canvas";
import { createWorker, PSM } from "tesseract.js";

const require = createRequire(import.meta.url);
const langPath = path.join(path.dirname(require.resolve("@tesseract.js-data/fra/package.json")), "4.0.0_best_int");

export async function withOCR(use) {
  const worker = await createWorker("fra", 1, { langPath, cacheMethod: "none" });
  try { return await use(worker); } finally { await worker.terminate(); }
}

// Fond blanc (sinon la transparence devient noire), taille raisonnable, puis presque noir et blanc :
// sans cela, le texte posé sur des cases de couleur n'est pas reconnu.
async function prepare(data, contrast) {
  const image = await loadImage(data);
  const scale = Math.min(2, 3000 / Math.max(image.width, image.height));
  const canvas = createCanvas(Math.round(image.width * scale), Math.round(image.height * scale));
  const ctx = canvas.getContext("2d");
  ctx.fillStyle = "#fff";
  ctx.fillRect(0, 0, canvas.width, canvas.height);
  ctx.drawImage(image, 0, 0, canvas.width, canvas.height);
  const pixels = ctx.getImageData(0, 0, canvas.width, canvas.height);
  blackAndWhite(pixels, contrast);
  ctx.putImageData(pixels, 0, 0);
  return canvas.toBuffer("image/png");
}

// Un point devient noir s'il est nettement plus sombre que la moyenne autour de lui (supporte ombres et couleurs).
function blackAndWhite({ data, width: w, height: h }, contrast) {
  const sums = new Float64Array((w + 1) * (h + 1));
  const grey = new Uint8Array(w * h);
  for (let y = 0; y < h; y++)
    for (let x = 0, row = 0; x < w; x++) {
      const i = y * w + x;
      grey[i] = 0.3 * data[4 * i] + 0.59 * data[4 * i + 1] + 0.11 * data[4 * i + 2];
      row += grey[i];
      sums[(y + 1) * (w + 1) + x + 1] = sums[y * (w + 1) + x + 1] + row;
    }
  const r = Math.max(10, Math.round(Math.max(w, h) / 60));
  for (let y = 0; y < h; y++)
    for (let x = 0; x < w; x++) {
      const x0 = Math.max(0, x - r), x1 = Math.min(w, x + r + 1), y0 = Math.max(0, y - r), y1 = Math.min(h, y + r + 1);
      const mean = (sums[y1 * (w + 1) + x1] - sums[y0 * (w + 1) + x1] - sums[y1 * (w + 1) + x0] + sums[y0 * (w + 1) + x0]) / ((x1 - x0) * (y1 - y0));
      const i = y * w + x;
      data[4 * i] = data[4 * i + 1] = data[4 * i + 2] = ((grey[i] / mean - contrast) / 0.3 + 0.5) * 255; // dégradé court, borné à 0-255 : garde le contour des lettres
    }
}

export async function readImage(worker, data) {
  await worker.setParameters({ tessedit_pageseg_mode: PSM.SPARSE_TEXT });
  // Contraste fort : ne garde que le texte bien noir, pas les traits entre les cases.
  const { data: sparse } = await worker.recognize(await prepare(data, 0.48), {}, { blocks: true });
  const tree = toTree(labels(sparse.blocks ?? []));
  if (tree) return { text: outline(tree), tree };
  await worker.setParameters({ tessedit_pageseg_mode: PSM.AUTO });
  return { text: (await worker.recognize(await prepare(data, 0.65))).data.text };
}

// Regroupe les mots proches d'une même ligne en étiquettes { text, x, y }.
export function labels(blocks) {
  const words = blocks.flatMap((b) => b.paragraphs).flatMap((p) => p.lines).flatMap((l) => l.words)
    .filter((w) => w.confidence > 50 && /[\p{L}\d+-]/u.test(w.text))
    .map((w) => ({ text: w.text, ...w.bbox, h: w.bbox.y1 - w.bbox.y0 }))
    .sort((a, b) => a.x0 - b.x0);
  const heights = words.map((w) => w.h).sort((a, b) => a - b);
  const size = heights[heights.length >> 1];
  const out = [];
  for (const w of words) {
    const y = (w.y0 + w.y1) / 2;
    const near = out.find((l) => Math.abs(l.y - y) < size * 0.8 && w.x0 - l.right < size * 4 && w.x0 >= l.right - size);
    if (near) { near.text += " " + w.text; near.right = w.x1; }
    else out.push({ text: w.text, x: w.x0, y, right: w.x1, size });
  }
  return out.filter((l) => l.text.replace(/[^\p{L}\d]/gu, "").length > 2);
}

// Reconstitue une carte mentale qui se lit de gauche à droite : chaque niveau est une colonne,
// et chaque parent est centré sur ses enfants. Renvoie null si l'image n'a pas cette forme.
export function toTree(nodes) {
  if (nodes.length < 5) return null;
  const size = nodes[0].size;
  const columns = [];
  for (const n of [...nodes].sort((a, b) => a.x - b.x)) {
    const last = columns.at(-1);
    if (last && n.x - last[0].x < size * 2) last.push(n);
    else columns.push([n]);
  }
  if (columns.length < 3 || columns[0].length !== 1) return null;
  let error = 0;
  for (let c = 1; c < columns.length; c++) {
    const kids = columns[c].sort((a, b) => a.y - b.y), parents = columns[c - 1];
    // best[p][k] : meilleur coût pour placer les k premiers enfants sous les p premiers parents
    const best = [[{ cost: 0 }]];
    for (let p = 1; p <= parents.length; p++) {
      best[p] = [];
      for (let k = 0; k <= kids.length; k++)
        for (let from = 0; from <= k; from++) {
          const before = best[p - 1][from];
          if (!before) continue;
          const y = parents[p - 1].y;
          // Le petit terme de distance départage les symétries.
          const cost = before.cost + (from === k ? 0 : Math.abs((kids[from].y + kids[k - 1].y) / 2 - y)) + 0.02 * kids.slice(from, k).reduce((n, kid) => n + Math.abs(kid.y - y), 0);
          if (!best[p][k] || cost < best[p][k].cost) best[p][k] = { cost, from };
        }
    }
    error += best[parents.length][kids.length].cost;
    for (let p = parents.length, k = kids.length; p > 0; p--) {
      const { from } = best[p][k];
      parents[p - 1].children = kids.slice(from, k);
      k = from;
    }
  }
  if (error / nodes.length > size * 2) return null;
  const simple = ({ text, children = [] }) => ({ nom: text, enfants: children.map(simple) });
  return simple(columns[0][0]);
}

export const outline = (node, depth = 0) => ["  ".repeat(depth) + "- " + node.nom, ...node.enfants.map((e) => outline(e, depth + 1))].join("\n");
