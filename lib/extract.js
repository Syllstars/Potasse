// Lit un document et renvoie [{ page, text }], sans rien envoyer hors du PC.
import fs from "node:fs/promises";
import path from "node:path";
import { unzipSync, strFromU8 } from "fflate";
import { withOCR, readImage } from "./ocr.js";

const IMAGES = ["png", "jpg", "jpeg", "webp", "bmp"];
export const FORMATS = ["pdf", "pptx", "docx", "odt", "odp", "txt", "md", ...IMAGES];

// Se fie au contenu plutôt qu'au nom : un fichier peut avoir perdu son extension.
function kind(data, file) {
  const ext = path.extname(file).slice(1).toLowerCase();
  const start = data.subarray(0, 100).toString("latin1");
  if (start.startsWith("%PDF")) return "pdf";
  if (start.startsWith("\x89PNG") || start.startsWith("\xff\xd8\xff")) return "png";
  if (start.startsWith("PK")) {
    if (start.includes("opendocument.text")) return "odt";
    if (start.includes("opendocument.presentation")) return "odp";
    let found = ext;
    unzipSync(new Uint8Array(data), { filter: (f) => { found = { "word/document.xml": "docx", "ppt/presentation.xml": "pptx" }[f.name] ?? found; return false; } });
    return found;
  }
  if (start.startsWith("\xd0\xcf\x11\xe0") && !["doc", "ppt"].includes(ext)) return "doc";
  return IMAGES.includes(ext) ? "png" : ext;
}

const ENTITIES = { lt: "<", gt: ">", quot: '"', apos: "'", amp: "&" };
const decode = (s) =>
  s.replace(/&(?:#x([\da-f]+)|#(\d+)|(lt|gt|quot|apos|amp));/gi, (_, hex, dec, name) =>
    name ? ENTITIES[name.toLowerCase()] : String.fromCodePoint(hex ? parseInt(hex, 16) : +dec));

// Les motifs s'arrêtent au « < » suivant : sinon un fichier fabriqué exprès prend des minutes à lire.
const xmlText = (xml, paragraph) =>
  decode(
    xml
      .replace(/<(?:w:tab|a:tab|text:tab|text:s)\b[^<>]*\/>/g, " ")
      .replace(/<(?:w:br|a:br|text:line-break)\b[^<>]*\/>/g, "\n")
      .replace(new RegExp(`</(?:${paragraph})>`, "g"), "\n")
      .replace(/<[^<>]+>/g, "")
  );

async function pdf(data) {
  const { getDocument } = await import("pdfjs-dist/legacy/build/pdf.mjs");
  const task = getDocument({ data: new Uint8Array(data), verbosity: 0 });
  const doc = await task.promise;
  const pages = [];
  for (let page = 1; page <= doc.numPages; page++) {
    const { items } = await (await doc.getPage(page)).getTextContent();
    pages.push({ page, text: items.map((i) => (i.str ?? "") + (i.hasEOL ? "\n" : "")).join("") });
  }
  // Pages presque sans texte : sans doute scannées, on les lit comme des images.
  const scanned = pages.filter((p) => p.text.trim().length < 30);
  if (scanned.length)
    await withOCR(async (worker) => {
      for (const p of scanned) {
        const pdfPage = await doc.getPage(p.page);
        const viewport = pdfPage.getViewport({ scale: 2.5 });
        const { canvas, context } = doc.canvasFactory.create(viewport.width, viewport.height);
        await pdfPage.render({ canvas, canvasContext: context, viewport }).promise;
        Object.assign(p, await readImage(worker, canvas.toBuffer("image/png")));
      }
    });
  await task.destroy();
  return pages;
}

function office(data, ext) {
  const wanted = { docx: /^word\/document\.xml$/, pptx: /^ppt\/(slides\/slide\d+\.xml|slides\/_rels\/slide\d+\.xml\.rels|notesSlides\/notesSlide\d+\.xml|presentation\.xml|_rels\/presentation\.xml\.rels)$/ }[ext] ?? /^content\.xml$/;
  let size = 0;
  const files = unzipSync(new Uint8Array(data), { filter: (f) => wanted.test(f.name) && (size += f.originalSize) < 100e6 });
  const read = (name) => (files[name] ? strFromU8(files[name]) : "");
  if (ext === "docx") return [{ page: 1, text: xmlText(read("word/document.xml"), "w:p") }];
  if (ext !== "pptx") {
    const xml = read("content.xml").replace(/^[\s\S]*?<office:body>/, "");
    const slides = ext === "odp" ? xml.split(/(?=<draw:page )/).slice(1) : [xml];
    return slides.map((s, i) => ({ page: i + 1, text: xmlText(s, "text:p|text:h") }));
  }
  // L'ordre des diapos est celui de presentation.xml, pas celui des noms de fichiers.
  const rels = (xml) => Object.fromEntries([...xml.matchAll(/<Relationship\b[^<>]*>/g)].map(([r]) => [r.match(/\bId="([^"]+)"/)[1], r.match(/\bTarget="([^"]+)"/)[1]]));
  const targets = rels(read("ppt/_rels/presentation.xml.rels"));
  return [...read("ppt/presentation.xml").matchAll(/<p:sldId\b[^<>]*?r:id="([^"]+)"/g)].map(([, id], i) => {
    const name = targets[id].split("/").pop();
    const notes = Object.values(rels(read(`ppt/slides/_rels/${name}.rels`))).find((t) => t.includes("notesSlide"));
    const noteXml = notes ? read(`ppt/notesSlides/${notes.split("/").pop()}`).split("<a:fld").map((s, i) => (i ? s.split("</a:fld>").slice(1).join("") : s)).join("") : "";
    return { page: i + 1, text: `${xmlText(read(`ppt/slides/${name}`), "a:p")}\n${xmlText(noteXml, "a:p")}` };
  });
}

export async function extract(file, min = 100) {
  const data = await fs.readFile(file);
  let pages, ext;
  try {
    ext = kind(data, file);
    if (ext === "doc" || ext === "ppt") throw new Error(`Ancien format Office : ouvre le fichier puis enregistre-le en .docx, .pptx ou PDF.`);
    if (!FORMATS.includes(ext)) throw new Error("Format non pris en charge.");
    pages = ext === "pdf" ? await pdf(data) : ext === "txt" || ext === "md" ? [{ page: 1, text: data.toString("utf8") }] : ext === "png" ? [{ page: 1, ...(await withOCR((w) => readImage(w, data))) }] : office(data, ext);
  } catch (e) {
    throw new Error(e?.name === "PasswordException" ? "Ce PDF est protégé par un mot de passe." : /^(Ancien format|Format non)/.test(e.message) ? e.message : `Fichier illisible ou abîmé (${e.message}).`);
  }
  pages = pages.map((p) => ({ ...p, text: p.tree ? p.text : p.text.replace(/[\u{1D400}-\u{1D7FF}]/gu, (c) => c.normalize("NFKC")).replace(/[ \t\u00a0]+/g, " ").replace(/ ?\n ?/g, "\n").replace(/\n{3,}/g, "\n\n").trim() })).filter((p) => p.text);
  if (pages.reduce((n, p) => n + p.text.length, 0) < min)
    throw new Error("Presque aucun texte trouvé. Le document est peut-être vide, manuscrit ou trop flou.");
  // Seuls les PDF et diaporamas ont de vraies pages.
  return { unit: ext === "pdf" ? "page" : ext === "pptx" || ext === "odp" ? "diapo" : null, pages };
}

// Regroupe les pages en parties d'environ `max` caractères, coupées aux fins de ligne ou de phrase.
export function chunk(pages, max = 7000) {
  const pieces = pages.flatMap(({ page, from = page, to = page, text, tree }) => {
    if (tree) return { from, to, text, tree }; // une carte mentale reste entière
    const out = [];
    while (text.length > max) {
      const head = text.slice(0, max);
      const cut = Math.max(head.lastIndexOf("\n"), head.lastIndexOf(". ") + 1);
      const at = cut > max / 2 ? cut : max;
      out.push({ from, to, text: text.slice(0, at) });
      text = text.slice(at).trim();
    }
    return text ? [...out, { from, to, text }] : out;
  });
  const parts = [];
  for (const { from, to, text, tree } of pieces) {
    const last = parts.at(-1);
    if (last && !tree && !last.tree && last.text.length + text.length < max) { last.text += "\n\n" + text; last.to = to; }
    else parts.push({ from, to, text, ...(tree && { tree }) });
  }
  // Une fin trop courte rejoint la partie précédente.
  if (parts.length > 1 && !parts.at(-1).tree && !parts.at(-2).tree && parts.at(-1).text.length < max / 6) {
    const end = parts.pop();
    parts.at(-1).text += "\n\n" + end.text;
    parts.at(-1).to = end.to;
  }
  return parts;
}
