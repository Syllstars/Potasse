const $ = (s, root = document) => root.querySelector(s);
// Où on est : un dossier ("" = documents à ranger), un de ses documents ou null, et l'écran affiché.
// Écrans d'un dossier : home. D'un document : fiche, maps, train. Des deux : c, quiz, exercices, examen, bilan.
let folder = localStorage.getItem("dossier"), doc = null, screen = "home";
let folderId; // identifiant du dossier ouvert, stable quand son nom change
let playing = false; // un quiz, des exercices ou une copie sont ouverts : ne pas les remplacer
let news = []; // quiz et examens jamais ouverts : { id, scope, kind }
let advance = []; // avancement et réponses de tous les cours, pour les anneaux et la série de jours
let ankiOn = false; // Anki est connecté dans les réglages
let resting = false; // tout est en pause
let made = [], behind = null, nag = true; // entraînements créés ; nouveautés pas encore envoyées au téléphone
let makes = [], step = 0, effort = {}; // créations en cours ou en attente, dans l'ordre ; durée d'une étape de quiz, en ms, et des autres par rapport à elle
let decks = [], shown, turn = 0; // tous les documents, version affichée, numéro du dernier affichage

const fail = (e) => { $("#error").textContent = e?.message ?? e ?? ""; $("#error").hidden = !$("#error").textContent; };
const run = (f) => async () => { fail(); $("#menu").open = false; try { await f(); } catch (e) { fail(e); } };
const on = (sel, f) => $(sel).addEventListener("click", run(f));
const sorted = (list) => list.sort((a, b) => a.localeCompare(b, "fr", { numeric: true }));
const many = (n, word) => `${n} ${word}${n > 1 ? "s" : ""}`;

// Un dossier existe parce qu'un document y est rangé, ou parce qu'il vient d'être créé, encore vide.
const empties = () => JSON.parse(localStorage.getItem("dossiers")) ?? [];
const saveEmpties = (list) => localStorage.setItem("dossiers", JSON.stringify(list));
const folders = () => sorted([...new Set([...decks.map((d) => d.folder).filter(Boolean), ...empties()])]);
const inside = (f) => decks.filter((d) => d.folder === f);
// Classeurs : ils regroupent des dossiers dans la colonne de gauche. Un dossier vide n'en a pas encore.
const binderOf = (f) => inside(f)[0]?.classeur ?? "";
const binders = () => sorted([...new Set(decks.map((d) => d.classeur).filter(Boolean))]);
const closed = () => JSON.parse(localStorage.getItem("classeurs-fermes")) ?? [];
const place = () => doc ? { scope: doc, ids: [doc] } : { scope: "dossier " + folder, ids: inside(folder).map((d) => d.id) };

function go(to) {
  if ("folder" in to) folderId = undefined;
  ({ folder = folder, doc = doc, screen = screen } = to);
  playing = false;
  fail();
  localStorage.setItem("dossier", folder);
  return refresh();
}

function icon(name) {
  const svg = document.createElementNS("http://www.w3.org/2000/svg", "svg"), use = document.createElementNS(svg.namespaceURI, "use");
  use.setAttribute("href", "#i-" + name);
  svg.setAttribute("aria-hidden", "true");
  svg.append(use);
  return svg;
}
function row(name, title, note, onclick) {
  const b = el("button", "", { className: "row", onclick: run(onclick) }), words = el("span");
  words.append(el("b", title), el("small", note));
  b.append(icon(name), words);
  return b;
}

// Pastille « Nouveau » sur le dossier, le document, le type d'exercice et l'exercice lui-même.
const mark = (b, n) => { if (n) b.append(el("span", n === true ? "Nouveau" : `${n} nouveau${n > 1 ? "x" : ""}`, "new")); return b; };
const newIn = (d) => news.filter((s) => s.scope === d.id).length + (d.neuf ? 1 : 0);

const hour = (d) => { // « 14 h 20 », ou « demain 9 h 05 »
  const at = new Date(Date.now() + d.minutes * 60000), days = Math.round((new Date(at).setHours(0, 0, 0, 0) - new Date().setHours(0, 0, 0, 0)) / 864e5);
  return `${days > 1 ? at.toLocaleDateString("fr", { weekday: "long" }) + " " : days ? "demain " : ""}${at.getHours()} h ${String(at.getMinutes()).padStart(2, "0")}`;
};
const state = (d) => resting && (d.running || d.waiting) ? "En pause, comme tout le reste" : d.running ? `En préparation${d.minutes ? `, encore ${d.minutes} min environ` : ""}`
  : d.waiting ? `En attente${d.minutes ? `, prêt vers ${hour(d)}` : ""}` : d.done < d.total ? "En pause" : "Prêt";

// Pause générale, visible partout tant qu'il y a du travail ou que tout est en pause.
function showAll({ cours, creations }) {
  $("#all").hidden = !resting && !cours && !creations;
  $("#pauseAll").textContent = resting ? "Tout reprendre" : "Tout mettre en pause";
  $("#pauseAll").classList.toggle("main", resting);
  $("#all p").textContent = [cours && `${cours} cours`, creations && many(creations, "création")].filter(Boolean).join(" et ") + (resting ? (cours || creations ? " en pause." : "Tout est en pause.") : " en cours ou en attente.");
}
on("#pauseAll", () => potasse.pauseAll(!resting));

async function refresh() {
  const { ready, downloading, decks: found, news: fresh, paused: rest, busy, creating, step: ms, effort: rates, sets, unsent, alerts } = await potasse.state();
  resting = rest;
  ankiOn = await potasse.anki();
  makes = creating;
  made = sets;
  behind = alerts.telephone === false ? null : unsent;
  nag = alerts.retard !== false;
  for (const input of document.querySelectorAll("#alerts input")) input.checked = alerts[input.value] !== false;
  step = ms;
  effort = rates;
  showAll(busy);
  news = fresh;
  advance = await potasse.avancement();
  decks = found.sort((a, b) => a.name.localeCompare(b.name, "fr", { numeric: true }));
  saveEmpties(empties().filter((f) => !inside(f).length)); // sinon l'ancien nom reviendrait après un changement de nom
  if (doc && !decks.some((d) => d.id === doc)) { doc = null; screen = "home"; playing = false; }
  if (doc) folder = decks.find((d) => d.id === doc).folder;
  folder ??= "";
  // Le dossier ouvert a pu changer de nom depuis le téléphone.
  if (folder && !inside(folder).length) folder = decks.find((d) => d.folderId && d.folderId === folderId)?.folder ?? folder;
  folderId = inside(folder)[0]?.folderId;
  const names = folders(), loose = inside("");
  if (folder ? !names.includes(folder) : !loose.length) { folder = names[0] ?? ""; doc = null; screen = "home"; playing = false; }
  const here = names.length > 0 || loose.length > 0;
  $("#setup").hidden = ready;
  $("#download").disabled = downloading;
  $("#add").disabled = $("#new").disabled = !ready;
  $("#empty").hidden = !ready || here;
  $("#page").hidden = !ready || !here;
  const button = (f) => {
    const list = inside(f), sum = progress(advance.filter((d) => d.folder === f)), worked = sum.good + sum.again + sum.bad > 0;
    const b = row("folder", f || "À ranger", (list.some((d) => d.running) ? "En préparation" : many(list.length, "document")) + (sum.again + sum.bad ? ` · ${sum.again + sum.bad} à revoir` : ""), () => go({ folder: f, doc: null, screen: "home" }));
    if (f && worked) b.firstChild.replaceWith(ring(sum, 40));
    if (f === folder) b.setAttribute("aria-current", "true");
    const n = list.reduce((sum, d) => sum + newIn(d), news.filter((s) => f && s.scope === "dossier " + f).length);
    if (n) { mark(b, n); b.lastChild.title = b.lastChild.textContent; b.lastChild.textContent = n; } // la colonne est étroite
    return b;
  };
  const shut = closed(), groups = binders().map((name) => {
    const box = el("details", "", { open: !shut.includes(name) }), head = el("summary"), edit = el("button", "", { title: "Modifier le classeur", onclick: (e) => { e.preventDefault(); run(() => editBinder(name))(); } });
    edit.setAttribute("aria-label", `Modifier le classeur ${name}`);
    edit.append(icon("exercices"));
    head.append(el("b", name), edit);
    box.ontoggle = () => localStorage.setItem("classeurs-fermes", JSON.stringify([...closed().filter((n) => n !== name), ...(box.open ? [] : [name])]));
    box.append(head, ...names.filter((f) => binderOf(f) === name).map(button));
    return box;
  });
  const others = [...names.filter((f) => !binderOf(f)).map(button), ...(loose.length ? [button("")] : [])];
  $("#folders").replaceChildren(...groups, ...(groups.length && others.length ? [el("p", "Autres dossiers", "soft other")] : []), ...others);
  $("#newBinder").hidden = !names.some((f) => inside(f).length);
  if (ready && here) await show();
}

const TITLES = { jour: "Révision du jour", c: "Cartes mémoire", quiz: "Quiz", vraifaux: "Vrai ou faux", erreur: "Trouver l'erreur", exercices: "Exercices", examen: "Examen blanc", bilan: "Mon bilan", question: "Poser une question", train: "M'entraîner" };
async function show() {
  const at = ++turn, d = decks.find((d) => d.id === doc), reading = screen === "fiche" || screen === "maps";
  document.body.classList.toggle("focus", playing);
  $("#name").textContent = TITLES[screen] ?? d?.name ?? (folder || "À ranger");
  $("#back").hidden = screen === "home";
  $("#back").textContent = "‹ " + (playing && !DIRECT[screen] ? TITLES[screen] : reading ? folder || "À ranger" : d ? (screen === "train" || screen === "question" ? d.name : TITLES.train) : folder);
  $("header div").hidden = !reading && screen !== "home";
  $("#question").hidden = !(d ? [d] : inside(folder)).length;
  $("#train").hidden = $("#tabs").hidden = $("#move").hidden = $("#pdf").hidden = $("#web").hidden = !reading;
  $("#wifi").hidden = !d && !inside(folder).length;
  $("#renameFolder").hidden = !!d || !folder;
  $("#menu").hidden = !d && (!folder || inside(folder).length > 0);
  $("#rename").hidden = !d;
  $("#remove").hidden = !d && inside(folder).length > 0;
  $("#toAnki").hidden = !ankiOn || (!d && !inside(folder).length);
  $("#toAnki").disabled = $("#wifi").disabled = !(d ? [d] : inside(folder)).some((x) => x.done);
  $("#train").disabled = $("#pdf").disabled = $("#web").disabled = !d?.done;
  $("#status").hidden = !reading || (!d.running && !d.waiting && d.done === d.total);
  $("#fiche").hidden = screen !== "fiche";
  $("#maps").hidden = screen !== "maps";
  $("#body").hidden = reading;
  for (const b of document.querySelectorAll("#tabs button")) b.setAttribute("aria-pressed", b.dataset.view === screen);
  $("#train").classList.toggle("dot", news.some((s) => s.scope === doc));
  if (reading) return read(d, at);
  if (playing || (screen === "question" && $("#body .ask") && talkingTo?.scope === place().scope)) return; // une question en cours d'écriture ne s'efface pas
  const nodes = screen === "home" ? await home() : screen === "train" ? await actions() : screen === "bilan" ? await bilan() : screen === "question" ? askCourse() : DIRECT[screen] ? null : await library(screen);
  if (at !== turn) return; // un autre écran a été ouvert entre-temps
  if (nodes) return $("#body").replaceChildren(...nodes);
  const study = await potasse.study(place().ids);
  if (at === turn) direct(study);
}

async function read(d, at) {
  if (d.neuf) potasse.seen(d.id).catch(fail);
  $("#status progress").max = d.total;
  $("#status progress").value = d.done;
  $("#status span").textContent = resting && (d.running || d.waiting) ? "Tout est en pause. Clique sur « Tout reprendre » pour continuer." : d.waiting ? `En attente${d.minutes ? `, prêt vers ${hour(d)}` : ""} : ce cours commencera après ceux qui sont avant lui.`
    : !d.running ? `En pause à ${d.done} parties sur ${d.total}.`
    : d.done === d.total ? "Écriture de la synthèse…"
    : `${d.done} parties sur ${d.total} sont prêtes${d.minutes ? `, encore ${d.minutes} min environ` : ""}. Tu peux déjà lire.`;
  $("#toggle").textContent = d.running || d.waiting ? "Mettre en pause" : "Reprendre";
  $("#toggle").onclick = run(() => potasse[d.running || d.waiting ? "stop" : "resume"](d.id));
  $("#first").hidden = !d.waiting || resting;
  $("#toggle").hidden = resting && (d.running || d.waiting);
  $("#first").onclick = run(() => potasse.first(d.id));
  const { html, maps } = await potasse.open(d.id);
  // Ne recharge que si le contenu a changé, pour garder l'endroit où on lisait.
  const [study] = await potasse.study([d.id]), scored = framed(withScores(maps, study));
  if (at === turn && maps && $("#maps").srcdoc !== scored) $("#maps").srcdoc = scored; // les résultats changent plus souvent que le cours
  const version = d.id + html.length;
  if (at !== turn || version === shown) return;
  const frame = $("#fiche"), top = shown?.startsWith(d.id) ? frame.contentWindow.scrollY : 0;
  shown = version;
  frame.onload = () => frame.contentWindow.scrollTo(0, top);
  const wait = "<style>:root{color-scheme:light dark}</style><p style='font:16px system-ui;padding:20px'>La première partie arrive…";
  if (!maps) $("#maps").srcdoc = wait;
  frame.srcdoc = framed(html) || wait;
}

// Rappels en haut d'un dossier : entraînements jamais faits, téléphone plus à jour.
function reminders() {
  const waiting = late(made, advance), where = (s) => (s.scope.startsWith("dossier ") ? s.scope.slice(8) : decks.find((d) => d.id === s.scope)?.name ?? ""), out = [];
  if (nag && waiting.length) out.push(lateBox(waiting, where, (s) => run(() => openNews(s))(), () => refresh().catch(fail)));
  if (behind && Date.now() > (localStorage.getItem("tel-plus-tard") ?? 0)) {
    const box = el("div", "", "box all"), text = el("div");
    text.append(el("b", "Le téléphone n'est plus à jour"), el("small", `${many(behind.n, "nouveauté")} sur ce PC, depuis ${behind.days} jours. Renvoie tes dossiers vers l'iPhone.`));
    box.append(text, el("button", "Plus tard", { onclick: () => { localStorage.setItem("tel-plus-tard", Date.now() + 3 * 864e5); refresh().catch(fail); } }), el("button", "Envoyer", { className: "main", onclick: () => $("#wifi").click() }));
    out.push(box);
  }
  return out;
}

async function home() {
  const list = inside(folder);
  const reading = el("section");
  reading.append(el("h3", "Lire"), ...list.map((d) => {
    const b = row("doc", d.name, state(d), () => go({ doc: d.id, screen: "fiche" }));
    if (d.done < d.total) b.lastChild.append(el("progress", "", { max: d.total, value: d.done }));
    return mark(b, newIn(d));
  }));
  if (!list.length) return [el("p", "Ce dossier est vide."), el("button", "Ajouter un document ici", { className: "main", onclick: run(addFiles) })];
  if (folder) { const [all, cols] = await actions(); cols.prepend(reading); return [...reminders(), streakBox(advance), all, cols]; }
  const box = el("div", "", "box");
  box.append(el("p", "Range tes documents dans un dossier pour t'entraîner sur tous à la fois."), el("button", list.length > 1 ? `Ranger ces ${list.length} documents ensemble` : "Ranger ce document", { className: "main", onclick: run(() => move(list)) }));
  return [box, reading];
}

// S'entraîner et S'évaluer, sur le dossier ou sur le document ouvert.
async function actions() {
  const { scope } = place();
  const [quiz, vraifaux, erreur, exercices, examen] = await Promise.all(["quiz", "vraifaux", "erreur", "exercices", "examen"].map((k) => potasse.sets(scope, k)));
  const study = await potasse.study(place().ids);
  const note = ({ list, inside, creating }, none, t, word) => {
    if (creating.length) return resting ? "Création en pause" : makes[0]?.scope === scope && makes[0].kind === creating[0].kind ? "Création en cours" : "Création en attente";
    const last = list.find((s) => s.scores.length)?.scores.at(-1);
    const all = list.length + inside.length;
    return inStock(t ? all : 0, t ? questions(study, t).length : all, word, none) + (last ? ` · dernier résultat ${last.note.toLocaleString("fr")} sur ${last.sur}` : "");
  };
  const open = (name, text) => mark(row(name, TITLES[name], text, () => go({ screen: name })), news.filter((s) => s.scope === scope && s.kind === name).length);
  const cols = el("div", "", "cols"), train = el("section"), test = el("section");
  train.append(el("h3", "S'entraîner"), open("jour", doneToday(scope) ? "Faite aujourd'hui, bravo !" : "10 questions, d'abord ce que tu as raté" + pausedText("jour " + scope)), open("c", "Écris le mot qui va avec la définition" + pausedText("c " + scope)), open("quiz", note(quiz, "Des questions à choix.", "q", "question")), open("vraifaux", note(vraifaux, "Repère les phrases fausses.", "v", "phrase")), open("erreur", note(erreur, "Corrige le mot faux d'une phrase.", "x", "phrase")), open("exercices", note(exercices, "Tu écris, Potasse corrige.", "e", "exercice")));
  test.append(el("h3", "S'évaluer"), open("examen", note(examen, "Noté sur 20, avec ou sans annales.", "", "examen")), open("bilan", "Tes réussites et ce qu'il faut revoir"));
  cols.append(train, test);
  return [everything({ quiz, vraifaux, erreur, exercices, examen }), cols];
}

// « Tout créer » : un entraînement de chaque type, ou seulement les types qui manquent. Affiche la durée avant, puis l'avancement.
const work = (n, c) => n + (c.total - c.done) * effort[c.kind];
const minutes = (steps) => { const n = Math.ceil(steps * step / 60000); return !n ? "" : n < 60 ? `environ ${n} min` : `environ ${Math.floor(n / 60)} h ${String(n % 60).padStart(2, "0")}`; };
function everything(kinds) {
  const { scope, ids } = place(), box = el("div", "", "box all"), text = el("div");
  const mine = makes.filter((c) => c.scope === scope), names = (list) => list.map((k, i) => (i ? TITLES[k].toLowerCase() : TITLES[k])).join(", ");
  if (mine.length) {
    // Les créations se suivent : celles lancées avant, ailleurs, comptent dans le temps restant.
    const left = minutes(makes.slice(0, makes.lastIndexOf(mine.at(-1)) + 1).reduce(work, 0)), [now, ...next] = mine.map((c) => c.kind);
    const first = makes[0] === mine[0];
    text.append(el("b", resting ? "Création en pause" : first ? `Création en cours : ${TITLES[now].toLowerCase()}, étape ${Math.min(mine[0].done + 1, mine[0].total)} sur ${mine[0].total}` : "Création en attente, après celles lancées avant"),
      el("small", `${next.length || !first ? `Ensuite : ${names(first ? next : [now, ...next]).toLowerCase()}. ` : ""}${left && !resting ? `Encore ${left}. ` : ""}Ce qui est fini est utilisable tout de suite.`));
    box.append(text, el("button", mine.length > 1 ? "Tout arrêter" : "Arrêter", { onclick: run(() => potasse.cancelCreating(scope)) }));
    return box;
  }
  const missing = Object.keys(kinds).filter((k) => !kinds[k].list.length), some = missing.length && missing.length < 5, make = missing.length ? missing : Object.keys(kinds);
  const long = minutes([...makes, ...make.map((kind) => ({ kind, done: 0, total: 3 }))].reduce(work, 0)), busy = decks.some((d) => d.running || d.waiting);
  text.append(el("b", some ? "Créer ce qui manque" : missing.length ? "Tout créer d'un coup" : "Tout créer à nouveau"),
    el("small", `${names(make)}. ${long ? `Compte ${long}${busy ? ", plus si un cours est en préparation" : ""}.` : "Compte plusieurs minutes pour chacun."}`));
  box.append(text, el("button", some ? `Créer (${make.length})` : "Tout créer", { className: "main", disabled: !decks.some((d) => ids.includes(d.id) && d.done), onclick: run(() => potasse.createAll({ scope, ids, kinds: make })) }));
  return box;
}

const record = (id, r) => potasse.answer(id, r).catch(fail);
const limit = () => (doc ? undefined : 20); // sur un dossier, 20 questions à la fois
// Écrans qui commencent tout de suite, sans liste à choisir.
const DIRECT = {
  c: (study) => questions(study, "c").slice(0, limit()),
  jour: (study) => daily(study),
};
function direct(study) {
  const name = screen, { scope, ids } = place();
  play(DIRECT[name](study), async () => { const again = await potasse.study(ids); if (screen === name) direct(again); }, () => name === "jour" && markToday(scope), `${name} ${scope}`, study);
}

function start(nodes) {
  playing = true;
  document.body.classList.add("focus");
  $("#back").textContent = "‹ " + (DIRECT[screen] ? (doc ? TITLES.train : folder) : TITLES[screen]);
  if (nodes) $("#body").replaceChildren(...nodes);
  $("#body").scrollTop = 0;
}
function play(items, again, end, key, study) {
  start();
  revise($("#body"), items, record, () => again().catch(fail), end, key, study);
}

// Question libre sur le document ou le dossier. Les réponses restent affichées jusqu'à la fermeture de Potasse.
const talks = {}; // { [scope]: [{ text, answer, error }] }, la plus récente d'abord
let talkingTo; // { scope, ids } du document ou dossier interrogé
let live; // la réponse qui s'écrit
potasse.onAnswer((t) => { if (live) live.textContent += t; });
function askCourse(to = place()) {
  talkingTo = to;
  const { scope, ids } = to, list = (talks[scope] ??= []), busy = Object.values(talks).flat().some((q) => !q.answer && !q.error);
  const form = el("form", "", "ask"), field = el("textarea", "", { rows: 2, maxLength: 500, placeholder: "Par exemple : à quoi sert la pompe sodium-potassium ?" });
  field.setAttribute("aria-label", "Ta question");
  field.onkeydown = (e) => { if (e.key === "Enter" && !e.shiftKey) { e.preventDefault(); form.requestSubmit(); } };
  form.append(field, el("button", busy ? "Potasse répond…" : "Demander", { className: "main", disabled: busy }));
  form.onsubmit = async (e) => {
    e.preventDefault();
    const text = field.value.trim();
    if (!text || busy) return;
    const talk = { text };
    list.unshift(talk);
    const show = () => { if ($("#body .ask")) $("#body").replaceChildren(...askCourse(talkingTo)); };
    show();
    try { talk.answer = await potasse.question(ids, text); } catch (x) { talk.error = x.message; }
    live = undefined;
    show();
  };
  return [el("p", `Potasse cherche la réponse dans ${!scope.startsWith("dossier ") ? "ce document" : "les documents de ce dossier"}, et seulement là.`, "soft"), form, ...list.map(({ text, answer, error }) => {
    const node = el("article"), body = el("p", error ?? answer?.reponse ?? "", "answer");
    node.append(el("p", text, "q"), body);
    if (!answer && !error) { live = body; node.append(el("p", "Potasse lit les passages du cours, puis écrit. Compte une ou deux minutes sur un petit PC.", { className: "soft", role: "status" })); }
    if (answer && !answer.sur) node.append(el("p", "Attention : un chiffre de cette réponse n'est pas dans les passages lus. Vérifie dans ton cours.", "soft"));
    if (answer?.passages.length && !answer.absent) {
      const more = el("details", "", "asked");
      more.append(el("summary", "Voir les passages du cours"), ...answer.passages.flatMap((p) => why({ extrait: p.text, lieu: [p.name, p.lieu].filter(Boolean).join(", ") })));
      node.append(more);
    }
    return node;
  })];
}

const NEW = { quiz: "Créer un nouveau quiz", vraifaux: "Créer un nouveau vrai ou faux", erreur: "Créer de nouvelles phrases à corriger", exercices: "Créer de nouveaux exercices", examen: "Créer un nouvel examen" };
const NOUN = { quiz: "quiz", vraifaux: "vrai ou faux", erreur: "exercice de ce genre", exercices: "exercice", examen: "examen" };
// Ce qui a déjà été créé, à refaire, et de quoi en créer un nouveau.
async function library(kind) {
  const { scope, ids } = place(), t = { quiz: "q", vraifaux: "v", erreur: "x", exercices: "e" }[kind];
  const [{ list: own, inside, creating, annales }, all] = await Promise.all([potasse.sets(scope, kind), potasse.study(ids)]);
  const list = [...own, ...inside], from = (set) => (set.scope === scope ? "" : ` · ${all.find((d) => d.id === set.scope).name}`);
  const create = (options) => run(() => { potasse.createSet({ scope, ids, kind, ...options }).catch(fail); });
  const line = (title, note, onclick, remove) => {
    const open = el("button", title, { onclick: run(onclick) });
    open.append(el("small", note, "soft"));
    if (!remove) return open;
    const box = el("div", "", "line");
    box.append(open, el("button", "Supprimer", { className: "del", onclick: (e) => {
      if (e.target.dataset.sure) return remove().then(refresh).catch(fail);
      e.target.dataset.sure = 1; e.target.textContent = "Confirmer";
    } }));
    box.lastChild.setAttribute("aria-label", `Supprimer ${title}`);
    return box;
  };
  const papers = (items) => start(items.map((e) => exercise(e.id, { ...e, part: e.p, index: e.i })));
  const openSet = (set) => async () => {
    if (set.neuf) potasse.seen(set.id).catch(fail);
    const decks = await potasse.study(ids);
    if (kind === "examen") { start(); return exam($("#body"), set, decks); }
    if (kind === "exercices") return papers(pick(decks, "e", set.exercices));
    play(pick(decks, t, set.quiz), openSet(set), (note, sur) => potasse.scored(set.id, { note, sur }).catch(fail), "quiz " + set.id, decks);
  };
  const nodes = [el("button", NEW[kind], { className: "main", onclick: create(), disabled: creating.length > 0 })];
  for (const c of creating) nodes.push(el("p", resting ? `Création en pause : ${many(c.done, "étape")} sur ${c.total}. Elle reprendra au même point.` : `Création en cours : ${many(c.done, "étape")} sur ${c.total}. Compte quelques minutes. Tu peux continuer à lire ton cours.`, "box"));
  if (list.length) nodes.push(el("h3", kind === "examen" ? "Examens déjà créés" : "Déjà créés"));
  for (const set of list) {
    const last = set.scores.at(-1), n = set.quiz.length + set.exercices.length;
    const draft = kind === "examen" && localStorage.getItem("examen " + set.id);
    nodes.push(line(set.name, `${new Date(set.date).toLocaleDateString("fr")} · ${many(n, "question")}${from(set)}${last ? ` · dernier résultat : ${last.note.toLocaleString("fr")} sur ${last.sur}` : ""}${draft && !JSON.parse(draft).done ? " · copie commencée" : ""}${pausedText("quiz " + set.id)}`, openSet(set), () => { localStorage.removeItem("examen " + set.id); return potasse.removeSet(set.id); }));
    if (set.neuf) mark(nodes.at(-1).firstChild, true);
  }
  if (kind === "examen") {
    nodes.push(el("h3", "Annales"), el("p", "Importe un ancien sujet : l'IA en crée un nouveau avec les mêmes types de questions et le même barème, sur le contenu du cours.", "soft"));
    for (const a of annales) nodes.push(line(a.name, "Créer un sujet sur ce modèle", create({ annale: a.id }), () => potasse.removeAnnale(a.id)));
    nodes.push(el("button", "Importer une annale", { onclick: run(async () => { await potasse.addAnnale(scope); await refresh(); }) }));
  }
  const every = t ? questions(all, t) : [];
  const mixed = async () => {
    const study = await potasse.study(ids), items = questions(study, t).slice(0, limit());
    if (t !== "e") play(items, mixed, undefined, `tout ${t} ${scope}`, study); else papers(items);
  };
  if (every.length) nodes.push(line({ q: "Toutes les questions", v: "Toutes les phrases", x: "Toutes les phrases", e: "Tous les exercices" }[t], `${every.length} en tout${doc ? "" : ", 20 à la fois"}, en commençant par ce que tu n'as pas encore réussi${pausedText(`tout ${t} ${scope}`)}`, mixed));
  if (!list.length && !every.length && !creating.length) nodes.push(el("p", `Aucun ${NOUN[kind]} pour l'instant.`, "soft"));
  return nodes;
}

async function bilan() {
  const { scope, ids } = place();
  const docs = await potasse.bilan(ids);
  if (!docs.some((d) => d.rows.some((r) => r.total))) return [el("p", "Le bilan apparaîtra après un quiz, des cartes mémoire ou un exercice corrigé, ici ou sur l'iPhone.", "box")];
  const nodes = [];
  if (docs.some((d) => d.faible)) nodes.push(el("button", "Créer un examen sur mes points faibles", { className: "main", onclick: run(() => {
    potasse.createSet({ scope, ids, kind: "examen", weak: true }).catch(fail);
    return go({ screen: "examen" });
  }) }));
  for (const { name, rows } of docs) {
    if (!doc) nodes.push(el("h3", name));
    if (!rows.some((r) => r.total)) { nodes.push(el("p", "Pas encore travaillé.", "soft")); continue; }
    const table = el("table");
    table.append(...rows.map((r) => {
      const tr = el("tr"), score = el("td", r.total ? "" : "Pas encore travaillée");
      if (r.total) score.append(el("meter", "", { value: r.taux, low: 0.5, high: 0.8, optimum: 1 }), ` ${Math.round(r.taux * 100)} % sur ${r.total}`);
      tr.append(el("td", r.titre), score);
      return tr;
    }));
    nodes.push(table);
    const missed = rows.flatMap((r) => r.missed);
    if (!missed.length) continue;
    const list = el("ul");
    list.append(...missed.map((m) => el("li", m)));
    nodes.push(el("h4", "À revoir"), list);
  }
  return nodes;
}

// Examen ramené sur 20, corrigé seulement quand la copie est rendue.
// La copie est gardée dans localStorage, pour survivre à une fermeture de l'application.
async function exam(box, set, decks) {
  const key = "examen " + set.id;
  const keep = () => localStorage.setItem(key, JSON.stringify(paper));
  const paper = JSON.parse(localStorage.getItem(key)) ?? { quiz: pick(decks, "q", set.quiz), written: pick(decks, "e", set.exercices).map(({ reponse, correction, ...e }) => e) };
  const { quiz, written } = paper;
  // Sans barème d'annale, le quiz vaut autant que les exercices.
  const weight = (q, list) => q.w ?? 1 / list.length;
  const total = [quiz, written].flatMap((list) => list.map((q) => weight(q, list))).reduce((a, b) => a + b, 0);
  const points = (q, list) => (weight(q, list) / total) * 20, fr = (n) => (Math.round(n * 10) / 10).toLocaleString("fr");
  const note = () => quiz.reduce((n, q) => n + (q.answer === q.bonne ? points(q, quiz) : 0), 0) + written.reduce((n, e) => n + (e.correction ? (e.correction.note / e.correction.sur) * points(e, written) : 0), 0);
  const right = quiz.filter((q) => q.answer === q.bonne).length;
  const renew = el("button", "Refaire cet examen", { className: "main", onclick: () => { localStorage.removeItem(key); exam(box, set, decks).catch(fail); } });

  const head = paper.done
    ? [el("h3", `Note : ${fr(note())} sur 20`), el("p", `${quiz.length ? `Quiz : ${right} sur ${quiz.length}. ` : ""}Les exercices sont corrigés par une IA : en cas de doute, compare avec ton cours.`, "soft")]
    : [el("h3", `${set.name}, sur 20`), el("p", `Durée conseillée : ${quiz.length + written.length * 10} minutes, sans le cours.`, "soft")];
  const quizNodes = quiz.map((q, n) => {
    const node = el("fieldset", "", "box");
    node.append(el("legend", `Question ${n + 1} (${fr(points(q, quiz))} pt)`), el("p", q.question, "q"));
    q.choix.forEach((c, k) => {
      const label = el("label", "", paper.done && k === q.bonne ? "v" : paper.done && k === q.answer ? "f" : "");
      label.append(el("input", "", { type: "radio", name: key + n, checked: q.answer === k, disabled: !!paper.done, onchange: () => { q.answer = k; keep(); } }), " " + c);
      node.append(label);
    });
    if (paper.done) node.append(el("p", `${q.answer === q.bonne ? "Juste." : q.answer === undefined ? "Pas de réponse." : "Faux."} ${q.answer === undefined ? q.explication : verdict(q, q.answer)}`), ...why(q));
    return node;
  });
  const writtenNodes = written.map((e, n) => {
    const node = el("article"), area = el("textarea", "", { rows: 7, value: e.text ?? "", readOnly: !!paper.done, oninput: () => { e.text = area.value; keep(); } });
    area.setAttribute("aria-label", `Réponse à l'exercice ${n + 1}`);
    node.append(el("p", `Exercice ${n + 1} (${fr(points(e, written))} pts) · ${e.titre}`, "soft"), el("p", e.enonce, "q"), area, el("div", "", "result"));
    if (e.correction) result(node, e.correction, e);
    else if (paper.done) $(".result", node).append(el("p", "Pas de réponse. Il fallait dire :"), ...e.attendus.map((a) => el("p", a)), ...why(e));
    return node;
  });
  const hand = el("button", "Rendre ma copie", { className: "main", onclick: async () => {
    fail();
    for (const node of box.querySelectorAll("input, textarea, button")) node.disabled = true;
    try {
      for (const [n, e] of written.entries()) {
        if (!e.text?.trim() || e.correction) continue;
        hand.textContent = `Correction de l'exercice ${n + 1} sur ${written.length}, une à trois minutes…`;
        e.correction = await potasse.correct(e.id, e.p, e.i, e.text);
        keep();
      }
      const d = new Date().toISOString();
      for (const q of quiz) await potasse.answer(q.id, { t: "q", p: q.p, i: q.i, ok: q.answer === q.bonne, d });
      paper.done = true;
      keep();
      await potasse.scored(set.id, { note: Math.round(note() * 10) / 10, sur: 20 });
    } catch (x) { fail(x); }
    // Si l'étudiant est passé à un autre cours pendant la correction, la copie corrigée l'attend dans la liste.
    if (hand.isConnected) await exam(box, set, decks);
  } });
  box.replaceChildren(...head, ...quizNodes, ...writtenNodes, paper.done ? renew : hand);
  box.scrollTop = 0;
}

function exercise(id, e) {
  const node = $("#exercise").content.cloneNode(true).firstElementChild;
  const area = $("textarea", node), button = $(".correct", node), wait = $(".wait", node);
  $(".soft", node).textContent = e.titre;
  $("h3", node).textContent = e.enonce;
  area.value = e.reponse ?? "";
  if (e.correction) result(node, e.correction, e);
  $(".import", node).onclick = async () => { fail(); try { area.value = (await potasse.readAnswer()) ?? area.value; } catch (x) { fail(x); } };
  button.onclick = async () => {
    fail();
    button.disabled = true;
    wait.textContent = "Correction en cours, une à trois minutes…";
    try { result(node, await potasse.correct(id, e.part, e.index, area.value), e); } catch (x) { fail(x); }
    button.disabled = false;
    wait.textContent = "";
  };
  node.append(report({ t: "e", id, p: e.part, i: e.index }, record, () => node.remove()));
  return node;
}

const LABELS = { juste: "Juste", incomplet: "Incomplet", faux: "Erreur", absent: "Oublié" };
function result(node, { lignes, note, sur, conseil }, item) {
  const ul = el("ul");
  for (const l of lignes) {
    const li = el("li", "", l.verdict);
    const head = el("p");
    head.append(el("b", LABELS[l.verdict]));
    if (l.passage) head.append(" : ", el("q", l.passage));
    li.append(head);
    if (l.comparaison && l.verdict !== "juste") li.append(el("p", l.comparaison));
    if (l.verdict !== "juste") li.append(el("p", `Attendu : ${l.attendu}`));
    ul.append(li);
  }
  $(".result", node).replaceChildren(el("h3", `${note.toLocaleString("fr")} sur ${sur}`), ul, el("p", conseil), ...why(item), el("p", "Correction faite par une IA : en cas de doute, compare avec ton cours.", "soft"));
}

// Demande un nom, ou un choix parmi `choices`. Renvoie null si on annule.
// picked : cases déjà cochées. Avec lui, on choisit plusieurs dossiers en plus du nom, et la réponse est { name, picked }.
function ask({ title, note = "", choices = [], value = "", ok, placeholder = "", picked }) {
  const box = $("#ask"), text = $("#text"), name = () => text.value.trim() || (!picked && $("#choices :checked")?.value) || "";
  $("h2", box).textContent = title;
  $("p", box).textContent = note;
  $("#choices").replaceChildren(...choices.map((c) => {
    const label = el("label"), radio = el("input", "", picked ? { type: "checkbox", value: c, checked: picked.includes(c) } : { type: "radio", name: "folder", value: c, checked: c === value, onchange: () => { text.value = ""; update(); } });
    label.append(radio, ...(picked ? [el("span", "", "tick")] : []), icon("folder"), c);
    return label;
  }));
  text.value = !picked && choices.includes(value) ? "" : value;
  text.placeholder = placeholder;
  text.setAttribute("aria-label", placeholder || title);
  const button = $(".main", box), update = () => { button.textContent = ok; button.disabled = !name(); };
  text.oninput = () => { if (!picked && text.value.trim()) for (const r of box.querySelectorAll(":checked")) r.checked = false; update(); };
  update();
  box.returnValue = "";
  box.showModal();
  if (!choices.length || picked) text.select();
  return new Promise((done) => { box.onclose = () => done(!box.returnValue ? null : picked ? { name: name(), picked: [...$("#choices").querySelectorAll(":checked")].map((c) => c.value) } : name()); });
}
// Entrée valide le formulaire, au lieu du premier bouton (Annuler).
$("#text").onkeydown = (e) => { if (e.key === "Enter") { e.preventDefault(); $("#ask .main").click(); } };
const askFolder = (title, note, value, ok) => ask({ title, note, choices: folders(), value, ok, placeholder: folders().length ? "Ou écris le nom d'un nouveau dossier" : "Nom du dossier, par exemple Biologie" });

async function addTo(files) {
  if (!files.length) return;
  const to = await askFolder("Dans quel dossier ?", files.map((f) => f.split(/[\\/]/).at(-1)).join(", "), folder ?? "", "Ajouter");
  if (!to) return;
  $("#add").disabled = true;
  $("#add").textContent = "Lecture du document…";
  try {
    const { id, errors } = await potasse.add(files, to);
    if (id) await go({ folder: to, doc: null, screen: "home" });
    if (errors.length) fail(errors.join("\n"));
  } finally { $("#add").textContent = "Ajouter un document"; $("#add").disabled = false; }
}
const addFiles = async () => addTo(await potasse.pick());

async function move(list) {
  // Propose le début commun des noms : « Membranes 1 structure » et « Membranes 2 récepteurs » vont dans « Membranes ».
  const words = list.map((d) => d.name.split(" "));
  const common = list.length > 1 ? words[0].slice(0, words[0].findIndex((w, i) => words.some((o) => o[i] !== w))).join(" ") : "";
  const to = await askFolder("Dans quel dossier ?", list.map((d) => d.name).join(", "), list[0].folder || common, "Ranger");
  if (!to) return;
  await potasse.setFolder(list.map((d) => d.id), to);
  await go({ folder: to });
}

on("#add", addFiles);
on("#new", async () => {
  const name = await ask({ title: "Nouveau dossier", placeholder: "Par exemple Biologie", ok: "Créer" });
  if (!name) return;
  saveEmpties([...new Set([...empties(), name])]);
  await go({ folder: name, doc: null, screen: "home" });
});
async function editBinder(from) {
  const list = folders().filter((f) => inside(f).length);
  const to = await ask({ title: from ? "Modifier le classeur" : "Nouveau classeur", note: from ? "Décoche tous les dossiers pour supprimer le classeur. Les dossiers restent." : "Coche les dossiers à ranger dedans.", choices: list, picked: from ? list.filter((f) => binderOf(f) === from) : [], value: from ?? "", ok: from ? "Enregistrer" : "Créer", placeholder: "Nom du classeur, par exemple Sciences" });
  if (!to) return;
  if (!from && !to.picked.length) throw new Error("Coche au moins un dossier à ranger dans le classeur.");
  await potasse.setBinder({ from, name: to.name, folders: to.picked });
  await refresh();
}
on("#newBinder", () => editBinder());
on("#toAnki", async () => {
  const n = await potasse.sendAnki(place().ids.filter((id) => decks.find((d) => d.id === id).done));
  toast(`${many(n, "carte")} pour Anki. Il s'ouvre : clique sur «\u00a0Importer\u00a0».`);
});
on("#back", () => {
  if (playing && !DIRECT[screen]) return go({});
  if (screen === "fiche" || screen === "maps") return go({ doc: null, screen: "home" });
  if (screen === "question") return go({ screen: doc ? "fiche" : "home" });
  return go({ screen: !doc ? "home" : screen === "train" ? "fiche" : "train" });
});
on("#train", () => go({ screen: "train" }));
on("#question", () => go({ screen: "question" }));
for (const b of document.querySelectorAll("#tabs button")) b.onclick = run(() => go({ screen: b.dataset.view }));
on("#wifi", async () => {
  // Depuis un dossier : les autres dossiers prêts peuvent partir avec lui, dans le même code. Chaque case cochée fait un nouveau code.
  const ready = ["", ...folders()].filter((f) => inside(f).some((d) => d.done)), choice = !doc && ready.length > 1;
  const box = (text, checked) => { const label = el("label"), input = el("input", "", { type: "checkbox", checked }); label.append(input, text); return { label, input }; };
  const every = box("Tous les dossiers", false), boxes = ready.map((f) => ({ f, ...box(`${f || "À ranger"} (${inside(f).filter((d) => d.done).length} cours)`, f === folder) }));
  $("#toSend").hidden = !choice;
  $("#toSend").replaceChildren($("#toSend legend"), ...[every, ...boxes].map((b) => b.label));
  await showCodes(place().ids);
  $("#transfer").showModal();
  const changed = () => {
    every.input.checked = boxes.every((b) => b.input.checked);
    return showCodes(boxes.filter((b) => b.input.checked).flatMap((b) => inside(b.f).map((d) => d.id))).catch((e) => { $("#phone").textContent = e.message; });
  };
  for (const b of boxes) b.input.onchange = changed;
  every.input.onchange = () => { for (const b of boxes) b.input.checked = every.input.checked; return changed(); };
});
// Un code à la fois, dans l'ordre des clics : deux cases cochées très vite, et c'est le dernier choix qui part.
let codesTurn = Promise.resolve();
const showCodes = (ids) => (codesTurn = codesTurn.catch(() => {}).then(() => makeCodes(ids)));
async function makeCodes(ids) {
  sentIds = ids;
  const codes = await potasse.openTransfer(ids);
  const showCode = () => { $("#qr").src = codes[0].qr; $("#url").textContent = codes[0].url; };
  showCode();
  $("#phone").textContent = ids.length ? "En attente du téléphone…" : "Aucun dossier coché : ce code sert seulement à recevoir le bilan du téléphone.";
  $("#help").hidden = true;
  $("#other").hidden = codes.length < 2;
  $("#other").onclick = () => { codes.push(codes.shift()); showCode(); };
  clearTimeout(waitingPhone);
  waitingPhone = setTimeout(() => { $("#phone").textContent = "Le téléphone n'est pas encore arrivé jusqu'au PC. Si sa page charge sans fin :"; $("#help").hidden = false; explainWall(); }, 20000);
}

// Un antivirus avec son propre pare-feu bloque le téléphone même quand Windows l'autorise.
async function explainWall() {
  const { closed, others } = await potasse.firewallStatus(), box = $("#other-wall"), name = others[0], steps = el("ol");
  box.hidden = !closed && !name;
  if (box.hidden) return false;
  const avast = /avast|avg/i.test(name ?? "");
  steps.append(...(avast ? ["Ouvre " + name + ", puis « Protection » et « Pare-feu ».", "Onglet « Réseaux » : à côté de ton Wi-Fi, clique sur « Afficher les paramètres », puis « J'ai confiance dans ce réseau ». À faire seulement chez toi.", "Onglet « Applications », « Bloquée » : si Potasse y est, clique sur « Débloquer ».", "Scanne le code de nouveau."]
    : name ? ["Ouvre " + name + " et cherche son pare-feu.", "Marque ton Wi-Fi comme réseau privé ou de confiance, seulement chez toi, ou autorise Potasse.", "Scanne le code de nouveau."]
    : ["Ouvre « Sécurité Windows », puis « Pare-feu et protection du réseau ».", "Clique sur ton réseau actif et décoche « Bloque toutes les connexions entrantes ».", "Scanne le code de nouveau."]).map((t) => el("li", t)));
  box.replaceChildren(el("p", name ? `Ce PC est protégé par ${name}. S'il a son propre pare-feu, il peut bloquer le téléphone, même quand Windows l'autorise :` : "Windows est réglé pour refuser toutes les connexions, même autorisées :"), steps);
  return true;
}

// Sans réseau : l'iPhone filme les codes à l'écran, ou la caméra du PC filme ceux de l'iPhone pour recevoir le bilan.
let sentIds = [], stopFilm = () => {};
const film = () => import("../docs/film.js");
async function showFilm() {
  stopFilm();
  $("#film-video").hidden = true;
  $("#film-codes").hidden = !sentIds.length;
  $("#film-turn").textContent = "Recevoir le bilan de l'iPhone";
  $("#film-turn").onclick = () => receiveFilm();
  $("#film-status").textContent = "";
  $("#film-how").textContent = sentIds.length ? "Sur l'iPhone, ouvre Potasse, touche « Ajouter un cours », puis « Filmer l'écran du PC ». Vise le carré en entier et ne bouge plus." : "Aucun dossier coché.";
  if (!$("#film").open) $("#film").showModal();
  if (!sentIds.length) return;
  const { toFrames, play, seconds } = await film(), frames = await toFrames(await potasse.payload(sentIds)), time = seconds(frames);
  if (!$("#film").open) return;
  $("#film-status").textContent = `Environ ${time < 90 ? `${time} secondes` : `${Math.round(time / 60)} minutes`}. Les codes tournent en boucle.${time > 90 ? " Coche moins de dossiers pour aller plus vite." : ""}`;
  stopFilm = play($("#film-codes"), frames);
}
async function receiveFilm() {
  stopFilm();
  const stop = new AbortController();
  stopFilm = () => stop.abort();
  $("#film-codes").hidden = true;
  $("#film-video").hidden = false;
  $("#film-turn").textContent = "Revenir à l'envoi vers l'iPhone";
  $("#film-turn").onclick = () => showFilm().catch(fail);
  $("#film-how").textContent = "Sur l'iPhone, ouvre « Mon bilan », touche « Montrer au PC », puis place l'écran devant la caméra du PC, à environ 20 cm.";
  $("#film-status").textContent = "En attente des codes…";
  try {
    const text = await (await film()).watch($("#film-video"), (part) => { $("#film-status").textContent = `Reçu : ${Math.floor(part * 100)} %`; }, stop.signal);
    if (text !== undefined) $("#film-status").textContent = await potasse.results(text);
  } catch (e) { $("#film-status").textContent = e.message; }
  if (!stop.signal.aborted) $("#film-video").hidden = true;
}
$("#toFilm").onclick = () => showFilm().catch((e) => { $("#film-status").textContent = e.message; });
$("#film-close").onclick = () => $("#film").close();
$("#film").onclose = () => stopFilm();
let waitingPhone; // l'aide s'affiche si le téléphone n'arrive pas
const phoneDone = () => { clearTimeout(waitingPhone); waitingPhone = 0; $("#help").hidden = true; };
potasse.onPhone(() => { phoneDone(); $("#phone").textContent = "Téléphone connecté. Continue sur son écran."; });
$("#allow").onclick = async () => {
  $("#allow").disabled = true;
  $("#phone").textContent = "Réponds à la question de Windows…";
  try {
    await potasse.allowPhone();
    $("#phone").textContent = await explainWall() ? "Windows laisse passer le téléphone, mais il reste un réglage à changer, ci-dessous." : "Windows laisse passer le téléphone. Recharge sa page, ou scanne le code de nouveau.";
  } catch (e) { $("#phone").textContent = e.message; }
  $("#allow").disabled = false;
};
$("#done").onclick = () => $("#transfer").close();
$("#transfer").onclose = () => { phoneDone(); potasse.closeTransfer(); };

// Message quand un cours ou un quiz est prêt, avec un bouton pour y aller. Rien si on le voit déjà.
let toastTimer;
const openNews = ({ scope, kind }) => { $("#toast").hidden = true; return go(scope.startsWith("dossier ") ? { folder: scope.slice(8), doc: null, screen: kind } : { doc: scope, screen: kind ?? "fiche" }); };
potasse.onReady((item) => {
  if (item.open) return run(() => openNews(item))();
  if (!playing && place().scope === item.scope && screen === (item.kind ?? "fiche")) return;
  toast(item.text, run(() => openNews(item)));
});
function toast(text, open) {
  $("#toast p").textContent = text;
  $("#toast .main").hidden = !open;
  $("#toast .main").onclick = open;
  $("#toast").hidden = false;
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => { $("#toast").hidden = true; }, 12000);
}
$("#toast button:last-child").onclick = () => { $("#toast").hidden = true; };
on("#rename", async () => {
  const name = await ask({ title: "Renommer le document", value: $("#name").textContent, ok: "Renommer" });
  if (name) await potasse.rename(doc, name);
});
on("#renameFolder", async () => {
  const name = await ask({ title: "Renommer le dossier", value: folder, ok: "Renommer" });
  if (!name) return;
  await potasse.renameFolder(folder, name);
  saveEmpties(empties().map((f) => (f === folder ? name : f)));
  await go({ folder: name });
});
on("#move", () => move(decks.filter((d) => d.id === doc)));
on("#web", () => potasse.exportPhone(doc));
on("#pdf", () => potasse.exportPDF(doc));
on("#remove", async () => {
  if (doc) { saveEmpties([...new Set([...empties(), folder].filter(Boolean))]); if (await potasse.remove(doc)) await refresh(); return; }
  await potasse.removeFolder(folder);
  saveEmpties(empties().filter((f) => f !== folder));
  await refresh();
});
on("#download", async () => {
  $("#download").disabled = true;
  try { await potasse.download(); } finally { showDownload(false); await refresh(); }
});
const showDownload = (on, p) => { for (const box of document.querySelectorAll(".dl")) { box.hidden = !on; if (on) { box.firstChild.value = p; box.lastChild.textContent = p < 1 ? `${Math.floor(p * 100)} %` : "Vérification…"; } } };
potasse.onDownload((p) => showDownload(true, p));

// Réglages : une seule action à la fois, son résultat s'écrit en bas de la fenêtre.
async function act(wait, f) {
  const buttons = $("#options").querySelectorAll("button:not(#closeOptions)");
  buttons.forEach((b) => (b.disabled = true));
  $("#optionsStatus").textContent = wait;
  let message;
  try { message = await f(); } catch (e) { message = e.message; }
  showDownload(false);
  buttons.forEach((b) => (b.disabled = false));
  await refresh();
  await showModels();
  $("#optionsStatus").textContent = message ?? "";
}
async function showBackup() {
  const { dir, here, last } = await potasse.backupInfo();
  $("#backupInfo").textContent = `Dossier : ${dir}. ${!here ? "Il est introuvable pour l'instant : branche ta clé USB, la copie se fera toute seule." : last ? `Dernière copie : ${new Date(last.day + "T12:00").toLocaleDateString("fr")}. ${many(last.count, "copie")}, ${(Math.max(last.size, 1e5) / 1e6).toFixed(1).replace(".", ",")} Mo en tout.` : "La première copie se fera quand tu auras un cours."}`;
}
$("#backupFolder").onclick = () => act("", potasse.backupFolder);
$("#zoom").onchange = (e) => potasse.zoom(+e.target.value).catch(fail);
async function showModels() {
  await showBackup();
  const { ram, vram, gpu, failed, list } = await potasse.models(), busy = "Potasse essaie ce modèle, cela peut prendre quelques minutes…";
  $("#ram").textContent = `Ce PC a ${ram} Go de mémoire${vram ? ` et une carte graphique de ${vram} Go` : ""}. Changer de modèle ne touche pas à tes cours.${failed ? " La carte graphique n'a pas marché cette fois : l'IA tourne sur le processeur." : ""}`;
  $("#gpuLine").hidden = !vram;
  $("#gpu").checked = gpu;
  const use = (m) => async () => { await potasse.useModel(m.id); return `Potasse utilise maintenant le modèle « ${m.name} ».`; };
  $("#models").replaceChildren(...list.map((m) => {
    const box = el("div", "", "model"), text = el("div");
    text.append(el("b", m.advised ? `${m.name} (conseillé pour ce PC)` : m.name), el("small", m.enough ? m.note : `${m.note} Ce PC ne le permet pas.`));
    box.append(text);
    if (m.used) box.append(el("span", "Utilisé", "soft"));
    else if (m.installed) box.append(el("button", "Effacer", { onclick: () => act("", async () => { await potasse.removeModel(m.id); return "Modèle effacé du disque."; }) }), el("button", "Utiliser", { onclick: () => act(busy, use(m)) }));
    else box.append(el("button", `Télécharger (${(m.size / 1e9).toFixed(1).replace(".", ",")} Go)`, { disabled: !m.enough, onclick: () => act("Téléchargement en cours…", async () => { await potasse.download(m.id); $("#optionsStatus").textContent = busy; showDownload(false); return use(m)(); }) }));
    return box;
  }));
}
$("#gpu").onchange = (e) => act("", async () => { await potasse.useGpu(e.target.checked); return "Ce sera fait au prochain lancement de Potasse."; });
// Petit guide : tout seul au premier lancement, puis depuis les réglages.
$("#closeGuide").onclick = () => { localStorage.setItem("guide", "vu"); $("#guide").close(); };
$("#showGuide").onclick = () => { $("#options").close(); $("#guide").showModal(); };
on("#settings", async () => { $(`#zoom [value="${await potasse.zoom()}"]`).checked = true; $(`#theme [value=${await potasse.theme()}]`).checked = true; $("#optionsStatus").textContent = ""; showAnki(); await showModels(); $("#options").showModal(); });
$("#alerts").onchange = (e) => potasse.setAlert(e.target.value, e.target.checked).catch(fail);
$("#tint").append(tints(() => { shown = undefined; refresh().catch(fail); }));
const showAnki = () => { $("#anki").textContent = ankiOn ? "Déconnecter Anki" : "Connecter Anki"; };
$("#anki").onclick = () => act("", async () => { ankiOn = await potasse.anki(!ankiOn); showAnki(); return ankiOn ? "Anki est connecté : ouvre un dossier, puis clique sur « Envoyer vers Anki »." : "Anki est déconnecté. Tes cartes déjà envoyées restent dans Anki."; });
$("#theme").onchange = (e) => potasse.theme(e.target.value).catch(fail);

// Version affichée, et bouton seulement s'il y en a une plus récente. Sans Internet, l'application ne dit pas qu'elle est à jour.
async function checkVersion() {
  const { version, newer } = await potasse.version();
  $("#version").textContent = `Version ${version}${newer === null ? ", à jour" : ""}`;
  $("#update").hidden = !newer;
  if (newer && !$("#update").disabled) $("#update").textContent = `Mettre à jour (${newer})`;
}
potasse.onUpdate((p) => { $("#update").textContent = `Téléchargement… ${Math.floor(p * 100)} %`; });
on("#update", async () => {
  $("#update").disabled = true;
  try { $("#update").textContent = "Téléchargement…"; await potasse.update(); } finally { $("#update").disabled = false; checkVersion(); }
});
checkVersion();
setInterval(checkVersion, 6 * 3600e3);
$("#closeOptions").onclick = () => $("#options").close();
$("#backup").onclick = () => act("", potasse.backup);
$("#restore").onclick = () => act("", potasse.restore);
$("#addModel").onclick = () => act("Copie puis essai du modèle, cela peut prendre quelques minutes…", async () => ((await potasse.addModel()) ? "Potasse utilise maintenant ce modèle." : ""));
potasse.onChange((id, error) => { refresh().then(() => error && fail(error)).catch(fail); });
addEventListener("click", (e) => { if (!$("#menu").contains(e.target)) $("#menu").open = false; });
addEventListener("dragover", (e) => { e.preventDefault(); document.body.classList.add("drag"); });
addEventListener("dragleave", (e) => { if (!e.relatedTarget) document.body.classList.remove("drag"); });
addEventListener("drop", (e) => { e.preventDefault(); document.body.classList.remove("drag"); if (!$("#add").disabled && !$("dialog[open]")) run(() => addTo(potasse.paths([...e.dataTransfer.files])))(); });
refresh().then(() => { if (!decks.length && !localStorage.getItem("guide")) $("#guide").showModal(); }).catch(fail);
