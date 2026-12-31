import { pack, unpack, restore, autoBackup, lastBackup } from "../lib/backup.js";
import assert from "node:assert/strict";
import test from "node:test";
import fs from "node:fs";
import http from "node:http";
import { createHash } from "node:crypto";
import os from "node:os";
import path from "node:path";
import vm from "node:vm";
import { createCanvas, loadImage } from "@napi-rs/canvas";
import { extract, chunk } from "../lib/extract.js";
import { clean, cleanQuiz, keepGood, trueOrFalse, findMistake, readVerdicts, readAnswers, toCheck, cleanCorrection, parseLines } from "../lib/ai.js";
import { readResults, merge, review, weak } from "../lib/bilan.js";
import { openTransfer, rank, firewallScript, firewallStatus, powershell } from "../lib/transfer.js";
import { newer, isNewer } from "../lib/update.js";
import { download, MODELS } from "../lib/model.js";
import { gigabytes, videoMemory, suits, advised } from "../lib/gpu.js";
import { toFrames, collector } from "../docs/film.js";
import encodeQR from "../docs/qr/index.js";
import decodeQR from "../docs/qr/decode.js";
import { mapSVG } from "../lib/map.js";
import { treeSVG } from "./arbre.js";
import { finder, linker } from "../lib/passage.js";
import { withOCR, readImage } from "../lib/ocr.js";
import { linked, toHTML, toPhone } from "../lib/export.js";
import { toAnki, notes } from "../lib/anki.js";
import { DatabaseSync } from "node:sqlite";
import { unzipSync, zipSync, strToU8 } from "fflate";
import { isCourse, isSet } from "../docs/forme.js";
import { title } from "../lib/title.js";
import { minutesLeft, newPace } from "../lib/pace.js";
import { unsent } from "../lib/rappel.js";
import { all as reminders } from "./rappels.js";
import { search } from "../lib/question.js";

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
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "potasse-"));
  const file = (name, content) => { const f = path.join(dir, name); fs.writeFileSync(f, content); return f; };
  await assert.rejects(extract(file("vieux.ppt", Buffer.from("d0cf11e0a1b11ae1", "hex"))), /\.pptx/);
  await assert.rejects(extract(file("film.mp4", "x")), /non pris en charge/);
  await assert.rejects(extract(file("faux.pdf", "%PDF-1.7 rien")), /illisible/);
  await assert.rejects(extract(file("vide.txt", "")), /Presque aucun texte/);
  assert.match(all(await extract(file("sans-extension", fs.readFileSync(at("cours.docx"))))), /Bastille/);
});

test("relit une carte mentale depuis l'image", async () => {
  const n = (nom, ...enfants) => ({ nom, enfants });
  const tree = n("Les acides aminés", n("Polaires", n("Chargés", n("Lysine"), n("Arginine")), n("Neutres", n("Sérine"), n("Thréonine"))), n("Apolaires", n("Aliphatiques", n("Valine"), n("Leucine")), n("Aromatiques", n("Tyrosine"))));
  const image = await loadImage(Buffer.from(treeSVG(tree).replace("system-ui,sans-serif", "Arial,Liberation Sans,DejaVu Sans")));
  const canvas = createCanvas(image.width * 2, image.height * 2);
  canvas.getContext("2d").drawImage(image, 0, 0, canvas.width, canvas.height);
  const read = await withOCR((w) => readImage(w, canvas.toBuffer("image/png")));
  assert.deepEqual(read.tree, tree);
});

test("dessine la carte en fleur : tout le texte, et aucune bulle sur une autre", () => {
  const leaf = (nom) => ({ nom, enfants: [] });
  for (const n of [0, 1, 2, 7, 15]) for (const narrow of [false, true]) {
    const svg = mapSVG({ nom: "Cœur", enfants: Array.from({ length: n }, (_, i) => ({ nom: `Branche ${i}`, enfants: [leaf("détail"), { nom: "suite", enfants: [leaf("a<b")] }] })) }, { narrow });
    const boxes = [...svg.matchAll(/<rect x="([\d.-]+)" y="([\d.-]+)" width="([\d.]+)" height="([\d.]+)"/g)].map((m) => m.slice(1).map(Number));
    assert.equal(boxes.length, 4 * n);
    assert.equal((svg.match(/a&#60;b/g) ?? []).length, n);
    boxes.forEach(([x, y, w, h], i) => boxes.slice(i + 1).forEach(([u, v, r, t]) => assert.ok(x + w <= u || u + r <= x || y + h <= v || v + t <= y, `${n} idées : deux bulles se recouvrent`)));
  }
});

test("retrouve le passage du cours et l'idée de la carte, ou rien", () => {
  const cours = "La mitose est une division cellulaire. Elle produit deux cellules filles identiques à la cellule\nmère. La méiose produit quatre cellules haploïdes, les gamètes.\nLe fuseau mitotique sépare les chromatides pendant l'anaphase.";
  const find = finder(cours);
  assert.match(find("Que produit la mitose ?", "Deux cellules identiques"), /deux cellules filles identiques à la cellule mère/);
  assert.match(find("Quel élément sépare les chromatides ?", "Le fuseau mitotique"), /anaphase/);
  assert.equal(find("Quelle est la capitale de la France ?", "Paris"), "");
  assert.equal(finder("")("Mitose"), "");
  const link = linker({ nom: "Divisions", enfants: [{ nom: "Mitose", enfants: [{ nom: "deux cellules identiques", enfants: [] }] }, { nom: "Méiose", enfants: [{ nom: "gamètes haploïdes", enfants: [] }] }] });
  assert.equal(link("Que produit la méiose ?", "Des gamètes"), 1);
  assert.equal(link("Mitose et méiose sont des divisions."), null); // pas net : aucune bulle
  const q = (question) => ({ question, choix: ["a", "b", "c", "d"], bonne: 0, explication: "" });
  const [part] = linked({ unit: "page", chunks: [{ text: cours }], parts: [{ from: 2, to: 3, carte: null, cartes: [], exercices: [], quiz: [q("Pendant l'anaphase, que sépare le fuseau mitotique ?")] }] });
  assert.equal(part.lieu, "pages 2 à 3");
  assert.match(part.quiz[0].extrait, /chromatides/);
});

test("découpe sans rien perdre", () => {
  const pages = Array.from({ length: 9 }, (_, i) => ({ page: i + 1, text: `Phrase ${i}. `.repeat(200).trim() }));
  const parts = chunk(pages, 5000);
  assert.ok(parts.every((p) => p.text.length < 6000));
  assert.equal(parts.map((p) => p.text).join(" ").match(/Phrase/g).length, 1800);
  assert.deepEqual([parts[0].from, parts.at(-1).to], [1, 9]);
  // Un cours découpé plus fin par une ancienne version se regroupe sans rien perdre.
  const again = chunk(chunk(pages, 2500), 7000);
  assert.ok(again.length < chunk(pages, 2500).length);
  assert.equal(again.map((p) => p.text).join(" ").match(/Phrase/g).length, 1800);
  assert.deepEqual([again[0].from, again.at(-1).to], [1, 9]);
});

const source = fs.readFileSync(at("cours.md"), "utf8");
const raw = {
  titre: "T", definitions: [{ terme: "Tiers état", definition: "98 % de la population" }, { terme: "Dîme", definition: "impôt créé en 1234" }],
  resume: "La Bastille tombe le 14 juillet 1789. Le roi fuit en 1799.",
  points: ["Il y a 28 millions d'habitants.", "Les privilèges sont abolis le 4 août 1791.", "Environ 1200 députés."],
  quiz: [
    { question: "A ?", bonne_reponse: "oui", mauvaises_reponses: ["non", "si", "bof"], explication: "x" },
    { question: "Toxine ?", bonne_reponse: "La tétrodotoxine", mauvaises_reponses: ["La lidocaïne", "si", "bof"], explication: "C'est la tétrodotoxine, tandis que la lidocaïne bloque aussi ces canaux." },
    { question: "B ?", bonne_reponse: "oui", mauvaises_reponses: ["Oui.", "si", "bof"], explication: "x" },
  ],
};

test("retire les chiffres et dates absents du cours", () => {
  const part = clean(raw, source);
  assert.equal(part.resume, "La Bastille tombe le 14 juillet 1789.");
  assert.deepEqual(part.points, ["Il y a 28 millions d'habitants.", "Environ 1200 députés."]);
  assert.deepEqual(part.cartes.map((c) => c.question), ["Que veut dire « Tiers état » ?"]);
  const quiz = cleanQuiz(raw.quiz, source);
  assert.equal(quiz.length, 1);
  assert.equal(quiz[0].choix[quiz[0].bonne], "oui");
  assert.equal(cleanQuiz(raw.quiz, source, quiz).length, 0);
});

test("la correction ne croit pas l'IA sur parole", () => {
  const exercise = { attendus: ["Le 17 juin 1789, proclamation.", "Vote par tête.", "Serment."] };
  const v = (passage, verdict) => ({ passage, verdict, comparaison: "" });
  const r = cleanCorrection({ conseil: "", verdicts: [v("le 17 juin 1792", "juste"), v("vote par tête", "juste"), v("Serment.", "juste")] }, exercise, "Vote par tête, puis le 17 juin 1792 la proclamation");
  assert.deepEqual(r.lignes.map((l) => l.verdict), ["faux", "juste", "absent"]);
  assert.equal(r.note, 1);
});

test("l'export échappe le texte, n'a pas de script et sépare le cours des questions", () => {
  const quiz = [{ question: "Une question de quiz ?", choix: ["a", "b", "c", "d"], bonne: 0, explication: "x" }];
  const deck = { id: "x", name: "<script>x</script>", unit: null, total: 1, synthesis: null, parts: [{ from: 1, to: 1, ...clean(raw, source), quiz, carte: { nom: "Racine", enfants: [{ nom: "Branche", enfants: [] }] }, exercices: [{ enonce: "E", attendus: ["a"] }] }] };
  assert.doesNotMatch(toHTML(deck), /<script/);
  assert.match(toHTML(deck), /Branche[^]*Une question de quiz/);
  assert.doesNotMatch(toHTML(deck, { only: "cours" }), /question de quiz|Branche|Exercices|Cartes mémoire/);
  assert.match(toHTML(deck, { only: "cartes" }), /Branche/);
  const { cours } = JSON.parse(toPhone([deck, { ...deck, folder: "Bio" }]));
  assert.deepEqual(cours.map((c) => c.folder), ["", "Bio"]);
});

test("les résultats du téléphone font le bilan, sans compter double", () => {
  const id = "11111111-2222-4333-8444-555555555555";
  const deck = { parts: [{ titre: "A", cartes: [{ question: "c0" }], quiz: [{ question: "q0" }, { question: "q1" }], exercices: [{ enonce: "e", attendus: ["a"] }] }] };
  const text = JSON.stringify({ type: "potasse-resultats", cours: [{ id, reponses: [
    { t: "q", p: 0, i: 0, ok: false, d: "2026-01-01T10:00:00Z" }, { t: "q", p: 0, i: 0, ok: true, d: "2026-01-02T10:00:00Z" },
    { t: "q", p: 0, i: 1, ok: false, d: "2026-01-02T10:01:00Z" }, { t: "c", p: 9, i: 0, ok: true, d: "2026-01-02T10:01:00Z" },
    { t: "e", p: 0, i: 0, texte: "ma réponse", d: "2026-01-02T10:02:00Z" }, { t: "x" },
  ] }, { id: "../mauvais", reponses: [] }] });
  const [course, ...others] = readResults(text);
  assert.equal(others.length, 0);
  assert.equal(merge(deck, course.reponses), 4);
  assert.equal(merge(deck, course.reponses), 0);
  assert.equal(deck.parts[0].exercices[0].reponse, "ma réponse");
  const [row] = review(deck);
  assert.deepEqual([row.total, row.taux, row.missed], [2, 0.5, ["q1"]]);
  assert.equal(weak([row]).length, 1);
  assert.throws(() => readResults("bonjour"), /résultats Potasse/);
});

test("l'échange exige l'adresse secrète", async () => {
  const { urls: [url], close } = await openTransfer({ name: "A", payload: "{}", onResults: async (t) => `reçu ${t}` });
  try {
    assert.equal(await (await fetch(url + "cours")).text(), "{}");
    assert.equal((await fetch(new URL("/cours", url))).status, 410);
    assert.equal(await (await fetch(url + "resultats", { method: "POST", body: "x" })).text(), "reçu x");
  } finally { close(); }
  // Une ancienne page du téléphone reçoit une explication au lieu de charger sans fin, et plus aucun cours.
  const old = await fetch(url + "cours");
  assert.equal(old.status, 410);
  assert.match(await old.text(), /plus valable/);
});

test("donne au téléphone l'adresse du Wi-Fi, pas celle d'un VPN", () => {
  const v4 = (address, internal = false) => [{ address, internal, family: "IPv4" }];
  const list = rank({ "Loopback": v4("127.0.0.1", true), "NordLynx": v4("10.5.0.2"), "vEthernet (WSL)": v4("172.20.0.1"), "Bluetooth": v4("169.254.3.4"), "Wi-Fi": v4("192.168.1.20") }, "10.5.0.2");
  assert.equal(list[0].address, "192.168.1.20");
  assert.equal(list.length, 3);
});

test("lit la réponse en lignes de l'IA", () => {
  const raw = parseLines(`TITRE: Membranes
**RESUME:** Un résumé.
POINT: La pompe échange 3 Na+ contre 2 K+.
DEF: Osmose | passage de l'eau, avec E = mc2
DEF: Fick : loi de la diffusion
BRANCHE: Passif | diffusion | osmose`);
  assert.equal(raw.resume, "Un résumé.");
  assert.deepEqual(raw.definitions, [{ terme: "Osmose", definition: "passage de l'eau, avec E = mc2" }, { terme: "Fick", definition: "loi de la diffusion" }]);
  assert.deepEqual(raw.branches, [{ nom: "Passif", feuilles: ["diffusion", "osmose"] }]);
  const good = { question: "Oui ?", bonne_reponse: "aa", mauvaises_reponses: ["bb", "cc", "dd"], explication: "ee" };
  assert.deepEqual(keepGood("```json " + JSON.stringify({ quiz: [good, { question: "Deux choix ?", bonne_reponse: "aa", mauvaises_reponses: ["bb"] }] }) + " ```").quiz, [good]);
});

test("nettoie les noms de fichiers sans toucher aux noms choisis", () => {
  const name = "Membranes 4_DDP_diapo_2026-27";
  assert.equal(title({ name, folder: "Membranes" }), "4. DDP");
  assert.equal(title({ name, folder: "" }), "Membranes 4 DDP");
  assert.equal(title({ name: "Membranes 2_récepteurs_diapo_CM2026-27", folder: "membranes" }), "2. Récepteurs");
  assert.equal(title({ name: "Membranes", folder: "Membranes" }), "Membranes");
  assert.equal(title({ name: "2026", folder: "Bio" }), "2026");
  assert.equal(title({ name, folder: "Membranes", named: true }), name);
});

test("garde le nouveau nom d'un dossier envoyé par le téléphone", () => {
  const id = "00000000-0000-4000-8000-000000000001", d = "2026-12-29T10:00:00.000Z";
  const read = (c) => readResults(JSON.stringify({ type: "potasse-resultats", cours: [{ id, reponses: [], ...c }] }))[0];
  assert.deepEqual(read({ folder: " Bio ", folderId: id, folderDate: d }), { id, folder: "Bio", folderDate: d, folderId: id, reponses: [] });
  for (const bad of [{ folder: "Bio" }, { folder: "", folderDate: d }, { folder: 3, folderDate: d }]) assert.deepEqual(read(bad), { id, reponses: [] });
});

test("vérifie les réponses écrites des cartes mémoire", () => {
  const { toWrite, check } = vm.runInNewContext(fs.readFileSync(at("../docs/reviser.js"), "utf8") + ";({ toWrite, check })", { document: { currentScript: { src: "http://x/" } }, URL });
  const card = (terme, definition) => toWrite({ question: `Que veut dire « ${terme} » ?`, reponse: definition });
  const osmose = card("Osmose", "Passage de l'eau ; l'osmose suit le gradient.");
  assert.equal(osmose.ask, "Passage de l'eau ; l'… suit le gradient.");
  for (const ok of ["osmose", " L'OSMOSE ", "osmoses"]) assert.equal(check(ok, osmose.accept), true, ok);
  for (const near of ["osmoze", "osmos", "omsose"]) assert.equal(check(near, osmose.accept), "faute", near);
  for (const bad of ["", "diffusion", "osm", "?"]) assert.equal(check(bad, osmose.accept), false, bad);
  // Deux notions proches ne sont pas des fautes de frappe l'une de l'autre.
  for (const [a, b] of [["Endocytose", "exocytose"], ["Hypertonique", "hypotonique"], ["Mitose", "méiose"], ["Na+", "K+"], ["GLUT1", "GLUT4"]]) assert.equal(check(b, card(a, "x").accept), false, b);
  assert.equal(check("adduction", card("Abduction", "x").accept, ["Adduction"]), false);
  assert.equal(check("pompe sodium potassium", card("Na+/K+ ATPase (pompe sodium-potassium)", "x").accept), true);
  assert.equal(check("recepteur nucleaire", card("Récepteurs nucléaires", "x").accept), true);
  // Anciennes cartes, à question libre : réponse courte entière, sinon le mot qui manque.
  assert.equal(toWrite({ question: "Combien ?", reponse: "3 Na+" }).answer, "3 Na+");
  const free = toWrite({ question: "Quel est le rôle du cholestérol ?", reponse: "Le cholestérol règle la fluidité de la membrane." });
  assert.deepEqual([free.answer, free.hint], ["fluidité", "Le cholestérol règle la _____ de la membrane."]);
  const long = card("Transport actif secondaire par symport", "x");
  assert.deepEqual([long.answer, long.hint], ["secondaire", "Transport actif _____ par symport"]);
});

test("fabrique des vrai ou faux équilibrés et montre la phrase juste au bilan", () => {
  const pairs = ["osmose", "mitose", "pompe", "canal"].map((w) => ({ juste: `La ${w} existe.`, fausse: `La ${w} est absente.` }));
  const made = trueOrFalse([...pairs, { juste: "Il y en a 12.", fausse: "Il y en a 3." }, { juste: "Pareil.", fausse: "pareil" }], "Un cours sans chiffre.");
  assert.equal(made.length, 4);
  for (const q of made) assert.equal(q.question === q.explication, q.bonne === 0);
  assert.deepEqual(trueOrFalse(pairs, "", [pairs[0].fausse]).map((q) => q.explication), pairs.slice(1).map((p) => p.juste));
  const deck = { parts: [{ titre: "A", cartes: [], exercices: [], quiz: [{ question: "Faux.", choix: ["Vrai", "Faux"], bonne: 1, explication: "Juste." }] }], resultats: [{ t: "q", p: 0, i: 0, ok: false, d: "2026-01-01" }] };
  assert.deepEqual(review(deck)[0].missed, ["Juste."]);
});

test("fabrique une seule erreur par phrase, sans la trahir", () => {
  const phrase = "L'eau entre dans la cellule par osmose.";
  const made = (mot, remplacement, p = phrase) => findMistake([{ phrase: p, mot, remplacement }], "Un cours.")[0];
  const item = made("osmose", "mitose");
  assert.deepEqual([item.question, item.choix, item.debut], ["L'eau entre dans la cellule par mitose.", ["mitose", "osmose"], 32]);
  assert.equal(item.question.slice(item.debut, item.debut + 6), "mitose");
  // Mot absent, au milieu d'un autre, répété, identique, ou élision qui montre l'erreur.
  for (const [mot, mieux, p] of [["sel", "sucre"], ["cell", "vell"], ["osmose", "Osmose"], ["eau", "sel"], ["cellule", "a b c d"], ["eau", "ion", "Une eau pure et une eau salée."], ["sel", "ion", "Il faut de le sel ici, le sel"]]) assert.equal(made(mot, mieux, p), undefined, mot);
});

test("choisit la révision du jour", () => {
  const { daily } = vm.runInNewContext(fs.readFileSync(at("../docs/reviser.js"), "utf8") + ";({ daily })", { document: { currentScript: { src: "http://x/" } }, URL });
  const now = Date.parse("2026-12-29T12:00:00Z"), ago = (n) => new Date(now - n * 864e5).toISOString();
  const quiz = Array.from({ length: 16 }, (_, i) => ({ question: `Q${i}`, choix: ["a", "b", "c", "d"], bonne: 0 }));
  const say = (i, ok, n) => ({ t: "q", p: 0, i, ok, d: ago(n) });
  // 0 à 3 ratées ; 4 réussie il y a 2 jours (à revoir) ; 5 à 9 réussies aujourd'hui ; 10 réussie deux fois de suite, revue il y a 2 jours (pas encore) ; le reste est nouveau.
  const answers = [0, 1, 2, 3].map((i) => say(i, false, 1)).concat(say(4, true, 2), [5, 6, 7, 8, 9].map((i) => say(i, true, 0)), say(10, true, 6), say(10, true, 2));
  const names = (n) => Array.from(daily([{ id: "x", name: "X", answers, parts: [{ titre: "A", cartes: [], exercices: [], quiz: quiz.slice(0, n) }] }], now), (q) => q.question).sort();
  assert.deepEqual(names(16), ["Q0", "Q1", "Q2", "Q3", "Q4", "Q11", "Q12", "Q13", "Q14", "Q15"].sort());
  assert.equal(names(5).length, 5);
});

test("sauvegarde et reprend tout sur un autre PC, sans rien écraser", () => {
  const id = (n) => `00000000-0000-4000-8000-${String(n).padStart(12, "0")}`, date = "2026-12-29";
  const deck = (n, folder, folderId) => ({ id: id(n), name: `D${n}`, date, folder, folderId, parts: [], chunks: [] });
  const set = (n, scope, ...refs) => ({ id: id(n), scope, name: "Quiz", kind: "quiz", date, quiz: refs.map((r) => ({ id: id(r), p: 0, i: 0 })), exercices: [], scores: [] });
  const saved = { fiches: [deck(1, "Biologie", "a"), deck(2, "Biologie", "a"), deck(3, "Maths", "m")], sujets: [set(10, "dossier Biologie", 1, 2), set(11, "dossier Maths", 3), set(12, id(2), 2)], annales: [{ id: id(20), scope: "dossier Biologie", name: "2024", date, text: "Sujet" }] };
  const back = unpack(pack(saved));
  const empty = restore(back, { fiches: [], sujets: [], annales: [] });
  assert.deepEqual(JSON.parse(JSON.stringify(empty)), { ...saved, kept: 0 });
  // Le cours 1 est déjà là et le dossier a été renommé : le quiz qui mélange 1 et 2 ne suit pas.
  const some = restore(back, { fiches: [{ ...deck(1, "Bio", "a"), name: "À moi" }, deck(9, "maths", "z")], sujets: [], annales: [] });
  assert.deepEqual([some.kept, some.fiches.map((d) => [d.name, d.folder, d.folderId]), some.sujets.map((s) => s.scope), some.annales[0].scope], [1, [["D2", "Bio", "a"], ["D3", "maths", "z"]], ["dossier maths", id(2)], "dossier Bio"]);
  assert.throws(() => unpack(Buffer.from("autre chose")), /pas une sauvegarde/);
  assert.throws(() => unpack(pack({ fiches: [{ ...deck(1), id: "../../mechant" }], sujets: [], annales: [] })), /pas une sauvegarde/);
});

test("un fichier abîmé ou piégé n'est jamais enregistré", async () => {
  const id = "11111111-2222-4333-8444-555555555555", d = "2026-01-01T10:00:00Z";
  const part = { titre: "A", resume: "R", points: ["p"], definitions: [], from: 1, to: 1, carte: { nom: "A", enfants: [{ nom: "B", enfants: [] }] }, cartes: [{ question: "c", reponse: "r" }], quiz: [{ question: "q", choix: ["a", "b"], bonne: 1, explication: "e" }], exercices: [{ enonce: "x", attendus: ["y"], correction: { note: 1, sur: 1, conseil: "", lignes: [{ verdict: "juste", attendu: "y" }] } }] };
  const deck = { id, name: "Cours", date: d, folder: "Bio", unit: "page", chunks: [{ from: 1, to: 1, text: "t" }], parts: [part], synthesis: null, resultats: [{ t: "q", p: 0, i: 0, ok: true, d }] };
  const save = (...fiches) => unpack(pack({ fiches, sujets: [], annales: [] }));
  assert.equal(save(deck).fiches.length, 1);
  for (const bad of [{ folder: 5 }, { parts: [{}] }, { parts: [{ ...part, quiz: [{ ...part.quiz[0], bonne: 7 }] }] }, { parts: [{ ...part, from: "<b>" }] }, { chunks: [null] }, { resultats: [{ t: "q", p: 0, i: 9, d }] }, { resultats: [{ t: "q", p: 0, i: 0, d: 5 }] }]) {
    const { fiches, damaged } = save(deck, { ...deck, ...bad });
    assert.deepEqual([fiches.length, damaged], [1, 1], JSON.stringify(bad)); // le bon cours est repris quand même
  }
  assert.deepEqual(readResults(JSON.stringify({ type: "potasse-resultats", cours: [{ id, reponses: [{ t: "q", p: 0, i: 0, d: 5 }] }] }))[0].reponses, []);
  // Le téléphone accepte ce que le PC envoie, et l'exemple.
  const sets = [{ id, scope: "dossier Bio", kind: "quiz", name: "Quiz 1", quiz: [{ id, p: 0, i: 0 }], scores: [] }];
  for (const text of [toPhone([{ ...deck, total: 1 }], sets), fs.readFileSync(at("../docs/exemple.json"), "utf8")]) {
    const { cours, sujets } = JSON.parse(text);
    assert.ok(cours.every(isCourse) && sujets.every(isSet));
    assert.ok(!isCourse({ ...cours[0], parts: [{}] }) && !isSet({ ...sujets[0], quiz: 3 }));
  }
  // Des balises jamais fermées : le temps de lecture ne doit pas exploser.
  const slow = path.join(os.tmpdir(), `${id}.docx`), start = Date.now();
  try {
    fs.writeFileSync(slow, zipSync({ "word/document.xml": strToU8("<w:tab ".repeat(300000) + "a".repeat(200)) }));
    await extract(slow);
    assert.ok(Date.now() - start < 5000);
  } finally { fs.rmSync(slow, { force: true }); }
});

test("le PDF garde des couleurs claires en thème sombre", () => {
  const deck = { name: "X", total: 1, parts: [{ titre: "T", resume: "R", points: [], definitions: [], cartes: [], quiz: [], exercices: [] }] };
  assert.doesNotMatch(toHTML(deck, { print: true }), /scheme:dark|light dark/);
  assert.match(toHTML(deck), /scheme:dark/);
});

test("lit la relecture des phrases à corriger", () => {
  assert.deepEqual(readVerdicts("1. FAUSSE\n**2** : MÊME\n3 fausse", 3).verdicts, ["FAUSSE", "MEME", "FAUSSE"]);
  assert.deepEqual(readVerdicts("1. La date change : FAUSSE\n2. Même sens, MEME", 2).verdicts, ["FAUSSE", "MEME"]);
  assert.throws(() => readVerdicts("1. FAUSSE", 2), /phrase 2/);
});

test("relit les questions : lettre lue après le calcul, doute gardé comme doute", () => {
  const out = "1. A et B sont cités => **B**\n2. 4 ATP × 3 = 12 => A, C\n3. Rien dans l'extrait => ?";
  assert.deepEqual(readAnswers(out, 3).reponses.map((r) => r.lettres), ["B", "AC", "?"]);
  assert.throws(() => readAnswers(out, 4), /question 4/);
  assert.throws(() => readAnswers("1. C =>\n2. A =>", 2), /question 1/); // déjà arrivé : lettre sans raisonnement, puis rien
  const vf = (bonne) => ({ question: bonne ? "Fausse." : "Juste.", choix: ["Vrai", "Faux"], bonne, explication: "Juste." });
  const erreur = { genre: "erreur", question: "Fausse.", choix: ["x", "y"], bonne: 1, explication: "Juste." };
  assert.deepEqual(toCheck([vf(0), vf(1), erreur]).map((q) => `${q.question} ${q.bonne}`), ["Vrai ou faux : Juste. 0", "Vrai ou faux : Juste. 0", "Vrai ou faux : Fausse. 1", "Vrai ou faux : Juste. 0"]);
});

// Modifie le pare-feu : seulement sur la machine de fabrication, avec un programme inventé.
test("autorise le téléphone dans le pare-feu de Windows, même après un refus", { skip: process.platform !== "win32" || !process.env.CI }, async () => {
  const exe = "C:\\Potasse d'essai\\Potasse.exe", rules = `Get-NetFirewallApplicationFilter | Where-Object { $_.Program -eq '${exe.replace("'", "''")}' } | Get-NetFirewallRule`;
  await powershell(`New-NetFirewallRule -DisplayName 'essai' -Direction Inbound -Action Block -Program '${exe.replace("'", "''").toLowerCase()}' | Out-Null`);
  try {
    await powershell(firewallScript(exe, "Potasse essai"));
    assert.equal((await powershell(`${rules} | ForEach-Object { "$($_.DisplayName) $($_.Action) $($_.Enabled)" }`)).trim(), "Potasse essai Allow True");
  } finally { await powershell(`${rules} | Remove-NetFirewallRule`); }
});

test("l'erreur porte sur le fond, pas sur un petit mot", () => {
  const vf = (juste, fausse) => trueOrFalse([{ juste, fausse }], "Un cours.").length;
  assert.equal(vf("Le noyau contient de l'ADN.", "Un noyau contient l'ADN."), 0);
  assert.equal(vf("Il faut du sel et de l'eau.", "Il faut du sel ou de l'eau."), 1);
  assert.equal(vf("La cellule a deux noyaux.", "La cellule a un noyau."), 1);
  const x = (phrase, mot, remplacement) => findMistake([{ phrase, mot, remplacement }], "Un cours.").length;
  assert.deepEqual([x("Le noyau protège la cellule.", "la", "une"), x("Il faut du sel et du sucre.", "et", "ou"), x("La cellule a deux noyaux.", "deux", "un")], [0, 1, 1]);
});

test("une question signalée disparaît partout, sans décaler les autres", () => {
  const id = "00000000-0000-4000-8000-000000000001", d = "2026-12-30T08:00:00.000Z", choix = ["a", "b", "c", "d"];
  const deck = { id, name: "A", total: 1, parts: [{ titre: "T", resume: "", points: [], definitions: [], cartes: [], exercices: [], quiz: [{ question: "Fausse", choix, bonne: 0, explication: "" }, { question: "Bonne", choix, bonne: 0, explication: "" }] }], resultats: [{ t: "q", p: 0, i: 0, ok: false, d }] };
  const [{ reponses }] = readResults(JSON.stringify({ type: "potasse-resultats", cours: [{ id, reponses: [{ t: "q", p: 0, i: 0, non: true, d }, { t: "q", p: 0, i: 1, ok: true, d }] }] }));
  const { questions } = vm.runInNewContext(fs.readFileSync(at("../docs/reviser.js"), "utf8") + ";({ questions })", { document: { currentScript: { src: "http://x/" } }, URL });
  const left = (answers) => Array.from(questions([{ ...deck, answers }], "q"), (q) => [q.question, q.i].join());
  assert.deepEqual(left(reponses), ["Bonne,1"]); // sur le téléphone, avant l'envoi au PC
  assert.equal(merge(deck, reponses), 2);
  assert.equal(merge(deck, reponses), 0);
  assert.deepEqual(left([]), ["Bonne,1"]); // sur le PC, puis dans le prochain envoi
  const [row] = review(deck);
  assert.deepEqual([row.total, row.taux, row.missed], [1, 1, []]);
  assert.doesNotMatch(toHTML(deck), /Fausse/);
});

test("mise à jour : même numéro partout, version comparée, installateur vérifié", async () => {
  const read = (f) => fs.readFileSync(at("../" + f), "utf8"), { version } = JSON.parse(read("package.json"));
  assert.match(read("docs/sw.js"), new RegExp(`"potasse-${version}"`));
  assert.match(read("docs/app.js"), new RegExp(`VERSION = "${version}"`));
  assert.ok(isNewer("0.10.0", "0.9.0") && !isNewer("0.9.0", "0.9.0") && !isNewer("0.8.0", "0.9.0"));
  const exe = Buffer.from("installateur"), sha = createHash("sha256").update(exe).digest("hex");
  const server = http.createServer((req, res) => {
    if (req.url === "/exe") return res.end(exe);
    if (req.url === "/rien") return res.writeHead(404).end();
    res.end(JSON.stringify({ tag_name: "v1.2.0", assets: [{ name: "Potasse-Installation.exe", size: exe.length, digest: "sha256:" + sha, browser_download_url: `http://127.0.0.1:${server.address().port}/exe` }] }));
  }).listen(0, "127.0.0.1");
  await new Promise((done) => server.once("listening", done));
  const url = `http://127.0.0.1:${server.address().port}/`, dir = fs.mkdtempSync(path.join(os.tmpdir(), "maj-")), target = path.join(dir, "a.exe");
  try {
    assert.equal(await newer("1.2.0", url), null);
    await assert.rejects(newer("0.9.0", url + "rien"), /publiée/);
    const found = await newer("0.9.0", url);
    assert.equal(found.version, "1.2.0");
    await assert.rejects(download({ ...found, sha256: "0".repeat(64) }, target, () => {}), /abîmé/);
    assert.ok(!fs.existsSync(target));
    await download(found, target, () => {});
    assert.deepEqual(fs.readFileSync(target), exe);
  } finally { server.close(); fs.rmSync(dir, { recursive: true }); }
});

test("passe un cours par une suite de QR codes, dans le désordre, sans mélanger deux envois", async () => {
  const text = JSON.stringify({ cours: Array.from({ length: 300 }, (_, i) => `Leçon ${i} : œuvre, « ${Math.random()} »`) });
  const frames = await toFrames(text), other = await toFrames("autre envoi"), got = collector();
  assert.ok(frames.length > 5 && other.length === 1);
  got.add(other[0]);
  for (const f of [...frames.slice(3), "https://exemple.fr", ...frames]) got.add(f);
  assert.equal(await got.text(), text);
  const rows = encodeQR(frames[0], "raw", { ecc: "low", border: 4, encoding: "alphanumeric" }), n = rows.length, data = new Uint8Array(n * n * 4 * 16);
  for (let y = 0; y < n * 4; y++) for (let x = 0; x < n * 4; x++) data.fill(rows[y >> 2][x >> 2] ? 0 : 255, (y * n * 4 + x) * 4, (y * n * 4 + x) * 4 + 4);
  assert.equal(decodeQR({ width: n * 4, height: n * 4, data }), frames[0]);
});

test("dit ce qui peut bloquer le téléphone sous Windows", { skip: process.platform !== "win32" }, async () => {
  const status = await firewallStatus();
  console.log("Pare-feu :", JSON.stringify(status));
  assert.equal(typeof status.rule, "boolean");
  assert.ok(Array.isArray(status.others));
});

test("le temps restant compte les documents qui passent avant", () => {
  const queue = [{ id: "a", left: 3 }, { id: "b", left: 5 }];
  assert.equal(minutesLeft(queue, "a", 120000), 7);
  assert.equal(minutesLeft(queue, "b", 120000), 18);
  assert.equal(minutesLeft(queue, "b", 0), 0);
  assert.equal(minutesLeft(queue, "absent", 120000), 0);
  assert.equal(newPace(undefined, 100), 100);
  assert.ok(newPace(100, 200) > 100 && newPace(100, 200) < 200);
});

const shared = (names, extra = {}) => vm.runInNewContext(fs.readFileSync(at("../docs/reviser.js"), "utf8") + `;({ ${names} })`, { document: { currentScript: { src: "http://x/" } }, URL, ...extra });

test("compte l'avancement et la série de jours", () => {
  const { progress, streak } = shared("progress, streak");
  const quiz = Array.from({ length: 5 }, (_, i) => ({ question: `Q${i}`, choix: ["a", "b", "c", "d"], bonne: 0 }));
  const now = new Date(2026, 11, 30, 9), say = (i, ok, ago, h = 12) => ({ t: "q", p: 0, i, ok, d: new Date(2026, 11, 30 - ago, h).toISOString() });
  const deck = (answers, exercices = []) => [{ id: "x", name: "X", answers, parts: [{ titre: "A", cartes: [], quiz, exercices }] }];
  // Q0 acquise, Q1 réussie après une erreur, Q2 ratée après une réussite ; Q3 et Q4 pas travaillées ; un exercice corrigé à 3 sur 4.
  const sum = progress(deck([say(0, true, 1), say(1, false, 2), say(1, true, 1), say(2, true, 2), say(2, false, 1)], [{ enonce: "E", correction: { note: 3, sur: 4 } }, { enonce: "F" }]));
  assert.deepEqual({ ...sum }, { good: 1, again: 2, bad: 1, all: 6 });
  const run = (...days) => { const { n, done } = streak(deck(days.map((ago) => say(0, true, ago, ago ? 23 : 8))), now); return [n, done]; };
  assert.deepEqual(run(), [0, false]);
  assert.deepEqual(run(0), [1, true]);
  assert.deepEqual(run(1, 2, 3), [3, false]); // pas encore révisé aujourd'hui : la série tient toujours
  assert.deepEqual(run(0, 1, 2, 4), [3, true]);
  assert.deepEqual(run(2, 3), [0, false]);
  assert.deepEqual(Array.from(streak(deck([say(0, true, 0, 8), say(0, true, 2)]), now).week), [true, false, true, false, false, false, false]); // mercredi 30
});

test("garde trois sauvegardes automatiques, sans copie inutile", () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "potasse-")), data = (n) => () => ({ fiches: Array(n).fill({ id: "a" }), sujets: [], annales: [] });
  fs.writeFileSync(path.join(dir, "vacances.jpg"), "x");
  assert.equal(autoBackup(dir, data(0), "2026-01-01"), false); // vide
  assert.equal(autoBackup(dir, data(1), "2026-01-01"), true);
  assert.equal(autoBackup(dir, data(1), "2026-01-02"), false); // rien n'a changé
  for (let n = 2; n < 6; n++) assert.equal(autoBackup(dir, data(n), `2026-01-0${n + 1}`), true);
  assert.deepEqual(fs.readdirSync(dir).sort(), ["Potasse automatique 2026-01-04.potasse", "Potasse automatique 2026-01-05.potasse", "Potasse automatique 2026-01-06.potasse", "vacances.jpg"]);
  assert.equal(lastBackup(dir).day, "2026-01-06");
  assert.equal(autoBackup(path.join(dir, "clé absente"), data(9)), false);
  fs.rmSync(dir, { recursive: true });
});

test("trouve les passages qui répondent à une question", () => {
  const decks = [{ name: "Cellule", unit: "page", chunks: [{ from: 1, to: 2, text: "La mitose produit deux cellules identiques.\n" + "Le noyau contient l'ADN de la cellule. ".repeat(30) }, { from: 3, to: 3, text: "La pompe sodium-potassium fait sortir trois ions sodium et entrer deux ions potassium." }] }];
  const found = search(decks, "Comment marche la pompe sodium potassium ?");
  assert.equal(found[0].lieu, "page 3");
  assert.match(found[0].text, /trois ions sodium/);
  assert.deepEqual(search(decks, "Qui était Napoléon ?"), []);
});

test("conseille l'IA selon la carte graphique, et rien sur un PC modeste", async () => {
  const pc = (ram, vram) => ({ ram, vram, gpu: vram >= 6 });
  assert.equal(gigabytes("21458059264\r\n"), 20);
  assert.equal(gigabytes("\r\n"), 0);
  assert.equal(advised(MODELS, pc(31.1, 20)), "expert");
  assert.equal(advised(MODELS, pc(31.1, 16)), "puissant");
  assert.equal(advised(MODELS, pc(15.8, 0)), undefined);
  assert.equal(advised(MODELS, { ...pc(31.1, 20), gpu: false }), undefined);
  assert.deepEqual(MODELS.filter((m) => suits(m, pc(15.8, 2))).map((m) => m.id), ["standard", "puissant"]);
  assert.equal(typeof await videoMemory(), "number"); // la vraie commande, sous Windows
});

test("rappelle les entraînements jamais faits et le téléphone en retard", () => {
  const day = (n) => new Date(Date.parse("2026-12-30T12:00:00Z") - n * 864e5).toISOString(), now = Date.parse(day(0));
  const { late } = shared("late", { localStorage: { getItem: () => '["z"]' } });
  const decks = [{ id: "a", answers: [{ t: "q", p: 0, i: 1, d: day(1) }] }], set = (id, since, i, fait) => ({ id, since, refs: [{ id: "a", p: 0, i }], fait });
  assert.deepEqual([...late([set("vieux", day(5), 3), set("récent", day(2), 3), set("commencé", day(5), 1), set("fini", day(5), 3, true), set("z", day(5), 3), set("plus vieux", day(6), 4)], decks, now)].map((s) => s.id), ["plus vieux", "vieux"]);
  const deck = { id: "a", parts: [1], date: day(20) }, quiz = (n, kind = "quiz") => ({ kind, date: day(n), quiz: [{ id: "a" }], exercices: [] });
  assert.equal(unsent([deck], [quiz(9)], {}, now), null);
  assert.equal(unsent([deck], [quiz(12), quiz(3), quiz(9, "examen")], { a: day(10) }, now), null);
  assert.deepEqual(unsent([deck, { id: "b", parts: [1], date: day(8) }], [quiz(9), quiz(12)], { a: day(10) }, now), { n: 2, days: 9 });
  for (const [name, text] of reminders) assert.equal(fs.readFileSync(at("../docs/rappels/" + name), "utf8"), text);
});

test("explique pourquoi la réponse donnée est fausse", () => {
  const { verdict } = shared("verdict"), vf = { t: "v", choix: ["Vrai", "Faux"], bonne: 1, question: "Les ordres sont le clergé, le peuple et le tiers état.", explication: "Les ordres sont le clergé, la noblesse et le tiers état." };
  assert.equal(verdict(vf, 0), "Tu as répondu « Vrai », mais cette phrase est fausse. Elle dit « le peuple », alors que le cours dit « la noblesse ». La phrase juste : " + vf.explication);
  assert.equal(verdict({ ...vf, pourquoi: "Le peuple n'est pas un ordre." }, 1), "Cette phrase est fausse. Le peuple n'est pas un ordre. La phrase juste : " + vf.explication);
  assert.match(verdict({ ...vf, bonne: 0 }, 1), /cette phrase est vraie/);
  assert.equal(verdict({ t: "q", choix: ["A", "B"], bonne: 1, explication: "Parce que." }, 0), "Tu as choisi « A », mais la bonne réponse est « B ». Parce que.");
  // Gardée seulement si elle n'invente pas de chiffre et ne répète pas la phrase.
  const pair = (pourquoi) => trueOrFalse(Array(2).fill({ juste: "La récolte de 1788 est mauvaise.", fausse: "La récolte de 1788 est bonne.", pourquoi }), "La récolte de 1788 est mauvaise.").find((q) => q.bonne).pourquoi;
  assert.equal(pair("L'extrait dit que cette récolte est désastreuse et mauvaise."), "Le cours dit que cette récolte est désastreuse et mauvaise.");
  assert.equal(pair("Le cours dit que la récolte de 1790 est mauvaise."), undefined);
  assert.equal(pair("La récolte de 1788 est bonne."), undefined);
});

test("prépare un paquet Anki, avec des identifiants qui ne changent pas", () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "anki-")), out = path.join(dir, "a.apkg");
  const deck = { id: "d", name: "Ordres", folder: "Histoire", unit: "page", chunks: [{ from: 3, to: 3, text: "Il y a trois ordres dans la société." }], parts: [{ from: 3, to: 3, titre: "1789", carte: null, exercices: [], cartes: [{ question: "a < b ?", reponse: "oui" }],
    quiz: [{ question: "Fausse", choix: ["a", "b"], bonne: 0, retire: true }, { question: "Il y a deux ordres.", choix: ["Vrai", "Faux"], bonne: 1, explication: "Il y a trois ordres dans la société." }] }] };
  assert.deepEqual(notes(deck).map((n) => n[0]), ["potasse/d/c0/0", "potasse/d/q0/1"]);
  assert.match(notes(deck)[0][1], /^a &#60; b/);
  assert.match(notes(deck)[1].join(), /<b>Faux<\/b>.*Ordres, page 3.*trois ordres/s);
  assert.equal(toAnki([deck], out), 2);
  assert.deepEqual(fs.readdirSync(dir), ["a.apkg"]); // la base de travail est effacée
  fs.writeFileSync(path.join(dir, "a.db"), unzipSync(fs.readFileSync(out))["collection.anki2"]);
  const db = new DatabaseSync(path.join(dir, "a.db"));
  assert.equal(db.prepare("SELECT count(*) AS n FROM cards JOIN notes ON notes.id = nid").get().n, 2);
  assert.deepEqual(Object.values(JSON.parse(db.prepare("SELECT decks FROM col").get().decks)).map((d) => d.name), ["Default", "Potasse::Histoire::Ordres"]);
  db.close();
  assert.equal(toAnki([{ ...deck, parts: [] }], out), 0);
});
