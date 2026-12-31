// Page de révision autonome : un seul fichier, sans JavaScript ni Internet,
// pour s'ouvrir aussi dans l'aperçu des téléphones, qui bloque souvent les scripts.
import { mapSVG } from "./map.js";
import { finder, linker } from "./passage.js";

export const esc = (s) => String(s).replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);
const ul = (items) => `<ul>${items.map((i) => `<li>${esc(i)}</li>`).join("")}</ul>`;

const CSS = `
:root{color-scheme:light dark;--bg:#faf7ef;--card:#fff;--ink:#2b2118;--soft:#6a6052;--line:#dfd7c5;--accent:#835600;--ok:#1b6e3c;--okbg:#e2f3e8;--bad:#a8322a;--badbg:#fae7e5}
@media(prefers-color-scheme:dark){:root{--bg:#1b1c22;--card:#262830;--ink:#f3f0e8;--soft:#b0b1ba;--line:#3a3c47;--accent:#ffd23f;--ok:#8fd6a8;--okbg:#1f3d2b;--bad:#f2a49d;--badbg:#46231f}}
*{box-sizing:border-box}body{margin:0;background:var(--bg);color:var(--ink);font:17px/1.55 system-ui,sans-serif}
main{max-width:720px;margin:auto;padding:20px 16px 60px}h1{font-size:1.6rem;line-height:1.2;margin:.3em 0}h2{font-size:1.25rem;margin:2em 0 .5em;line-height:1.3}h3{font-size:1rem;margin:1.4em 0 .4em}h4{font-size:.92rem;margin:1.2em 0 .3em;color:var(--soft)}
a{color:var(--accent)}nav a{display:block;padding:9px 0;border-bottom:1px solid var(--line);text-decoration:none}
.soft{color:var(--soft);font-size:.88rem}ul{padding-left:1.2em}li{margin:.35em 0}dt{font-weight:650;margin-top:.7em}dd{margin:0}
details,fieldset{background:var(--card);border:1px solid var(--line);border-radius:10px;margin:10px 0;padding:0 14px}
summary{cursor:pointer;padding:13px 0;font-weight:600}details p{margin:0 0 14px}
fieldset{padding:12px 14px}legend{float:left;width:100%;font-weight:600;margin-bottom:8px;padding:0}legend+*{clear:both}
label{display:block;border:1px solid var(--line);border-radius:8px;padding:10px 12px;margin:7px 0;cursor:pointer}
input{accent-color:var(--accent);margin-right:9px}label:focus-within{outline:2px solid var(--accent)}
label.v:has(:checked){background:var(--okbg);border-color:var(--ok)}label.f:has(:checked){background:var(--badbg);border-color:var(--bad)}
.map{overflow-x:auto;background:#fff;border:1px solid var(--line);border-radius:10px;padding:12px}.map svg{display:block;max-width:100%;height:auto;margin:auto}.map input{position:absolute;opacity:0}.map:has(:checked) svg{max-width:none;width:200%}
.why{display:none;margin:10px 0 0}fieldset:has(:checked) .why{display:block}`;

// Sur papier, toujours les couleurs claires : le thème sombre donnait un texte pâle sur fond blanc.
const LIGHT = CSS.replace(/@media\(prefers-color-scheme:dark\).*\n/, "").replace("light dark", "light");

const PRINT = `body{background:#fff;font-size:11pt}main{max-width:none;padding:0}input{display:none}summary{list-style:none}details,fieldset{break-inside:avoid}h2,h3,h4{break-after:avoid}.map{border:0;padding:0;break-inside:avoid}.map svg{max-width:100%;height:auto;max-height:230mm}label:not(.map)::before{content:'☐ '}.new{break-before:page}`;

// Placer les bulles prend quelques dizaines de millisecondes par carte, et un cours se rouvre souvent : chaque dessin est gardé.
const drawn = new Map();
function drawing(...args) {
  const key = JSON.stringify(args);
  if (!drawn.has(key)) drawn.set(key, mapSVG(...args));
  return drawn.get(key);
}

const place = (unit, { from, to }) => (!unit ? "" : from === to ? `${unit} ${from}` : `${unit}s ${from} à ${to}`);

// only: "cours" (sans carte ni question), "cartes" (cartes mentales seules) ou rien (tout, le cours d'abord).
export function toHTML({ name, unit, total, parts, synthesis }, { print = false, only, narrow = false } = {}) {
  parts = parts.map((p) => { const kept = (list) => list.filter((x) => !x.retire); return { ...p, cartes: kept(p.cartes), quiz: kept(p.quiz), exercices: kept(p.exercices) }; });
  const where = (p) => place(unit, p);
  const course = (p, i) => `<section id="p${i}"><h2>${i + 1}. ${esc(p.titre)}</h2>
${where(p) ? `<p class="soft">Dans le document : ${esc(where(p))}</p>` : ""}
<p>${esc(p.resume)}</p>
${p.points.length ? `<h3>À retenir</h3>${ul(p.points)}` : ""}
${p.definitions.length ? `<h3>Définitions</h3><dl>${p.definitions.map((d) => `<dt>${esc(d.terme)}</dt><dd>${esc(d.definition)}</dd>`).join("")}</dl>` : ""}
</section>`;
  const map = (p, i) => (p.carte?.enfants.length ? `<h3>${i + 1}. ${esc(p.titre)}</h3><label class="map"><input type="checkbox" aria-label="Agrandir la carte">${drawing(p.carte, { narrow, part: i })}</label>` : "");
  const some = (f) => (p, i) => (p.cartes.length + p.quiz.length + p.exercices.length ? f(p, i) : "");
  const practice = some((p, i) => `<section><h3>${i + 1}. ${esc(p.titre)}</h3>
${p.cartes.length ? `<h4>Cartes mémoire</h4>${p.cartes.map((c, n) => `<details><summary>${n + 1}. ${esc(c.question)}</summary><p>${esc(c.reponse)}</p></details>`).join("")}` : ""}
${p.quiz.length ? `<h4>Quiz</h4>${p.quiz.map((q, n) => `<fieldset><legend>${n + 1}. ${esc(q.question)}</legend>${q.choix.map((c, k) => `<label class="${k === q.bonne ? "v" : "f"}"><input type="radio" name="q${i}-${n}">${esc(c)}</label>`).join("")}<p class="why"><b>Réponse : ${esc(q.choix[q.bonne])}.</b> ${esc(q.explication)}</p></fieldset>`).join("")}` : ""}
${p.exercices.length ? `<h4>Exercices</h4>${p.exercices.map((e) => `<details><summary>${esc(e.enonce)}</summary><p>Ta réponse devait contenir :</p>${ul(e.attendus)}</details>`).join("")}` : ""}
</section>`);
  // Sur papier, rien ne se déplie : les réponses sont regroupées à la fin.
  const answers = some((p, i) => `<h3>${i + 1}. ${esc(p.titre)}</h3>
${p.cartes.length ? `<p><b>Cartes</b></p><ol>${p.cartes.map((c) => `<li>${esc(c.reponse)}</li>`).join("")}</ol>` : ""}
${p.quiz.length ? `<p><b>Quiz</b></p><ol>${p.quiz.map((q) => `<li>${esc(q.choix[q.bonne])}. ${esc(q.explication)}</li>`).join("")}</ol>` : ""}
${p.exercices.map((e) => `<p><b>Exercice</b>, éléments attendus :</p>${ul(e.attendus)}`).join("")}`);
  const all = (f) => parts.map(f).join("\n");
  const maps = all(map).trim();
  return `<!doctype html><html lang="fr"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<meta http-equiv="Content-Security-Policy" content="default-src 'none';style-src 'unsafe-inline'"><title>${esc(name)}</title><style>${print ? LIGHT + PRINT : CSS}</style>
<main${only === "cartes" ? ' style="max-width:1080px"' : ""}>${only === "cartes" ? maps && `<p class="soft">Touche une carte pour l'agrandir. Les pastilles comptent tes bonnes réponses : ✓ acquis, ~ à revoir, ✗ à retravailler. Sans pastille, pas encore de réponse sur cette idée.</p>${maps}` || "<p>Pas de carte mentale pour ce cours.</p>" : `${only ? "" : `<h1>${esc(name)}</h1>`}<p class="soft">Fiche écrite par une IA à partir du cours : en cas de doute, vérifie dans le document.${parts.length < total ? ` Fiche incomplète : ${parts.length} parties sur ${total}.` : ""}</p>
${synthesis ? `<h2>Synthèse</h2><p>${esc(synthesis.synthese)}</p>${synthesis.a_retenir.length ? ul(synthesis.a_retenir) : ""}` : ""}
${parts.length > 1 && !print ? `<h2>Parties</h2><nav>${parts.map((p, i) => `<a href="#p${i}">${i + 1}. ${esc(p.titre)}</a>`).join("")}</nav>` : ""}
${all(course)}
${only ? "" : `${maps && `<div class="new"><h2>Cartes mentales</h2>${maps}</div>`}<div class="new"><h2>S'entraîner</h2>${all(practice)}</div>${print ? `<div class="new"><h2>Réponses</h2>${all(answers)}</div>` : ""}`}`}</main></html>`;
}

// Ajoute à chaque question `extrait`, le passage du cours d'où elle vient, et `idee`, la bulle de la carte mentale qu'elle travaille.
export const linked = ({ parts, chunks = [], unit }) => parts.map((part, p) => {
  const find = finder(chunks[p]?.text ?? ""), link = linker(part.carte ?? { nom: "", enfants: [] });
  const add = (list, clues, passage = (x, c) => find(...c)) => list.map((x) => { const c = clues(x), extrait = passage(x, c), idee = link(...c); return { ...x, ...(extrait && { extrait }), ...(idee !== null && { idee }) }; });
  return { ...part, lieu: place(unit, part),
    cartes: add(part.cartes, (c) => [c.question.replace(/^Que veut dire/, ""), c.reponse]),
    // Deux choix : la phrase juste est dans l'explication, la question peut être fausse.
    quiz: add(part.quiz, (q) => (q.choix.length === 2 ? [q.explication] : [q.question, q.choix[q.bonne], q.explication])),
    exercices: add(part.exercices, (e) => [e.enonce, ...e.attendus], (e) => [...new Set(e.attendus.map((a) => find(a)).filter(Boolean))].join(" […] ")) }; // chaque élément attendu a son passage
});

// Questions d'un cours, pour les écrans de quiz et de cartes du PC et du téléphone (docs/reviser.js).
export const toStudy = ({ id, name, folder, folderId, folderDate, classeur, ...deck }) => ({
  id, name, folder: folder ?? "", folderId: folderId ?? null, folderDate: folderDate ?? "", classeur: classeur ?? "",
  parts: linked(deck).map(({ titre, lieu, cartes, quiz, exercices }) => ({ titre, lieu, cartes, quiz, exercices: exercices.map(({ enonce, attendus, retire, extrait, idee }) => ({ enonce, attendus, retire, extrait, idee })) })),
});

// Un ou plusieurs cours envoyés à l'application du téléphone (docs/app.js).
export const toPhone = (decks, sets = []) => JSON.stringify({
  type: "potasse-cours", sujets: sets.map(({ id, scope, kind, name, quiz, scores }) => ({ id, scope, kind, name, quiz, fait: !!scores?.length })),
  cours: decks.map((d) => ({ ...toStudy(d), fiche: toHTML(d, { only: "cours" }), schemas: toHTML(d, { only: "cartes", narrow: true }) })),
});
