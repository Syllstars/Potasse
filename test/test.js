import assert from "node:assert/strict";
import test from "node:test";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { createCanvas, loadImage } from "@napi-rs/canvas";
import { extract, chunk } from "../lib/extract.js";
import { clean, cleanCorrection } from "../lib/ai.js";
import { mapSVG } from "../lib/map.js";
import { withOCR, readImage } from "../lib/ocr.js";
import { toHTML } from "../lib/export.js";

const at = (f) => new URL(f, import.meta.url).pathname.replace(/^\/([A-Z]:)/, "$1");
const all = ({ pages }) => pages.map((p) => p.text).join("\n");

test("lit chaque format", async () => {
  for (const f of ["cours.pdf", "cours.docx", "cours.md"]) {
    const doc = await extract(at(f));
    assert.match(all(doc), /serment\s+du\s+Jeu\s+de\s+paume/, f);
    assert.match(all(doc), /83\s+départements/, f);
  }
  assert.match(all(await extract(at("cours.docx"))), /Ordre & rang\nClergé <1 %/);
  const pptx = await extract(at("cellule.pptx"));
  assert.deepEqual(pptx.pages.map((p) => p.text.split("\n")[0]), ["La méiose", "La cellule", "La mitose"]);
  assert.match(pptx.pages[2].text, /dessiner la métaphase/);
  assert.equal((await extract(at("cellule.odp"))).pages.length, 3);
});

test("refuse clairement ce qu'il ne sait pas lire", async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "exopont-"));
  const file = (name, content) => { const f = path.join(dir, name); fs.writeFileSync(f, content); return f; };
  await assert.rejects(extract(file("vieux.ppt", Buffer.from("d0cf11e0a1b11ae1", "hex"))), /\.pptx/);
  await assert.rejects(extract(file("film.mp4", "x")), /non pris en charge/);
  await assert.rejects(extract(file("faux.pdf", "%PDF-1.7 rien")), /illisible/);
  await assert.rejects(extract(file("vide.txt", "")), /Presque aucun texte/);
  assert.match(all(await extract(file("sans-extension", fs.readFileSync(at("cours.docx"))))), /Bastille/);
});

test("dessine une carte mentale et la relit depuis l'image", async () => {
  const n = (nom, ...enfants) => ({ nom, enfants });
  const tree = n("Les acides aminés", n("Polaires", n("Chargés", n("Lysine"), n("Arginine")), n("Neutres", n("Sérine"), n("Thréonine"))), n("Apolaires", n("Aliphatiques", n("Valine"), n("Leucine")), n("Aromatiques", n("Tyrosine"))));
  const image = await loadImage(Buffer.from(mapSVG(tree).replace("system-ui,sans-serif", "Arial,Liberation Sans,DejaVu Sans")));
  const canvas = createCanvas(image.width * 2, image.height * 2);
  canvas.getContext("2d").drawImage(image, 0, 0, canvas.width, canvas.height);
  const read = await withOCR((w) => readImage(w, canvas.toBuffer("image/png")));
  assert.deepEqual(read.tree, tree);
});

test("découpe sans rien perdre", () => {
  const pages = Array.from({ length: 9 }, (_, i) => ({ page: i + 1, text: `Phrase ${i}. `.repeat(200).trim() }));
  const parts = chunk(pages, 5000);
  assert.ok(parts.every((p) => p.text.length < 6000));
  assert.equal(parts.map((p) => p.text).join(" ").match(/Phrase/g).length, 1800);
  assert.deepEqual([parts[0].from, parts.at(-1).to], [1, 9]);
});

const source = fs.readFileSync(at("cours.md"), "utf8");
const raw = {
  titre: "T", definitions: [],
  resume: "La Bastille tombe le 14 juillet 1789. Le roi fuit en 1799.",
  points: ["Il y a 28 millions d'habitants.", "Les privilèges sont abolis le 4 août 1791.", "Environ 1200 députés."],
  cartes: [{ question: "Q ?", reponse: "R" }, { question: "Q ?", reponse: "R" }],
  quiz: [
    { question: "A ?", bonne_reponse: "oui", mauvaises_reponses: ["non", "si", "bof"], explication: "x" },
    { question: "B ?", bonne_reponse: "oui", mauvaises_reponses: ["Oui.", "si", "bof"], explication: "x" },
  ],
};

test("retire les chiffres et dates absents du cours", () => {
  const part = clean(raw, source);
  assert.equal(part.resume, "La Bastille tombe le 14 juillet 1789.");
  assert.deepEqual(part.points, ["Il y a 28 millions d'habitants.", "Environ 1200 députés."]);
  assert.equal(part.cartes.length, 1);
  assert.equal(part.quiz.length, 1);
  assert.equal(part.quiz[0].choix[part.quiz[0].bonne], "oui");
});

test("la correction ne croit pas l'IA sur parole", () => {
  const exercise = { attendus: ["Le 17 juin 1789, proclamation.", "Vote par tête.", "Serment."] };
  const v = (passage, verdict) => ({ passage, verdict, comparaison: "" });
  const r = cleanCorrection({ conseil: "", verdicts: [v("le 17 juin 1792", "juste"), v("vote par tête", "juste"), v("Serment.", "juste")] }, exercise, "Vote par tête, puis le 17 juin 1792 la proclamation");
  assert.deepEqual(r.lignes.map((l) => l.verdict), ["faux", "juste", "absent"]);
  assert.equal(r.note, 1);
});

test("l'export échappe le texte et n'a pas de script", () => {
  const html = toHTML({ name: "<script>x</script>", unit: null, total: 1, synthesis: null, parts: [{ from: 1, to: 1, ...clean(raw, source), exercices: [{ enonce: "E", attendus: ["a"] }] }] });
  assert.doesNotMatch(html, /<script/);
});
