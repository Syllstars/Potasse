// Potasse sur téléphone. Les cours et les réponses restent dans la mémoire de cette page, sur le téléphone.
const $ = (id) => document.getElementById(id);
const main = $("main");

// ponytail: localStorage, limité à environ 5 Mo (plusieurs dizaines de cours) ; passer à IndexedDB si ça déborde.
const load = (key, empty) => { try { return JSON.parse(localStorage.getItem(key)) ?? empty; } catch { return empty; } };
const save = (key, value) => localStorage.setItem(key, JSON.stringify(value));
const courses = () => load("cours", []); // [{ id, name, folder }]
const answers = (id) => load("reponses-" + id, []);
const record = (id, answer) => save("reponses-" + id, [...answers(id), answer]);
const load1 = (id) => ({ ...load("deck-" + id), answers: answers(id) });

function addCourse(text) {
  let data;
  try { data = JSON.parse(text); } catch { /* traité juste après */ }
  if (data?.type !== "potasse-cours" || !Array.isArray(data.cours) || !data.cours.every((d) => /^[\da-f-]{36}$/.test(d?.id) && Array.isArray(d.parts))) throw new Error("Ce n'est pas un cours Potasse. Recopie-le depuis la page du PC.");
  for (const deck of data.cours) {
    try { save("deck-" + deck.id, deck); } catch { throw new Error("Mémoire pleine : supprime un ancien cours."); }
    save("cours", [{ id: deck.id, name: deck.name, folder: deck.folder }, ...courses().filter((c) => c.id !== deck.id)]);
  }
  const sent = new Set((data.sujets ?? []).map((s) => s.id));
  save("sujets", [...(data.sujets ?? []), ...load("sujets", []).filter((s) => !sent.has(s.id))]);
  navigator.storage?.persist?.();
}

function home() {
  $("back").hidden = $("tabs").hidden = true;
  document.querySelector("h1").textContent = "Potasse";
  main.className = "";
  const list = courses();
  const button = ({ id, name }) => {
    const b = el("button", name, { onclick: () => open(id) });
    const known = [...lastByKey(answers(id)).values()].filter((a) => a.t !== "e");
    b.append(el("small", known.length ? `${known.filter((a) => a.ok).length} bonnes réponses sur ${known.length}` : "Pas encore commencé"));
    return b;
  };
  main.replaceChildren();
  for (const folder of [...new Set(list.map((c) => c.folder || ""))].sort((a, b) => a.localeCompare(b))) {
    const inside = list.filter((c) => (c.folder || "") === folder);
    if (folder) main.append(el("h2", folder));
    main.append(...inside.map(button));
    if (folder && inside.length > 1) main.append(el("button", "Quiz et cartes du dossier", { className: "button", onclick: () => openFolder(folder) }));
  }
  if (!list.length) main.append(el("p", "Aucun cours pour l'instant. Ajoute celui que tu as préparé sur le PC."));
  if (!list.length && !navigator.standalone && /iPhone|iPad/.test(navigator.userAgent))
    main.append(el("p", "D'abord, installe Potasse : touche Partager, puis « Sur l'écran d'accueil », et ouvre-le depuis son icône.", { className: "box" }));
  main.append(el("button", "Ajouter un cours", { className: "main", onclick: () => { $("add-status").textContent = ""; $("add").showModal(); } }));
  if (!list.length) main.append(el("button", "Essayer avec un exemple", { className: "button", onclick: async () => { addCourse(await (await fetch("exemple.json")).text()); home(); } }));
  if (list.some(({ id }) => answers(id).length)) main.append(el("button", "Copier mon bilan", { className: "button", onclick: copyResults }));
}

async function copyResults(e) {
  const text = JSON.stringify({ type: "potasse-resultats", cours: courses().map(({ id }) => ({ id, reponses: answers(id) })) });
  try { await navigator.clipboard.writeText(text); e.target.textContent = "Copié ! Colle-le sur la page du PC."; }
  catch { e.target.replaceWith(el("p", "Copie ce texte et colle-le sur la page du PC :"), el("textarea", text, { rows: 5, readOnly: true })); }
}

const TABS = { fiche: "Cours", schemas: "Carte mentale", c: "Cartes mémoire", q: "Quiz", e: "Exercices" };
function open(id, tab = "fiche") {
  const deck = load("deck-" + id);
  if (!deck) return home();
  $("back").hidden = $("tabs").hidden = false;
  document.querySelector("h1").textContent = deck.name;
  $("tabs").replaceChildren(...Object.entries(TABS).map(([key, label]) => {
    const b = el("button", label, { onclick: () => open(id, key) });
    if (key === tab) b.setAttribute("aria-current", "page");
    return b;
  }));
  main.className = tab === "fiche" || tab === "schemas" ? "frame" : "";
  main.scrollTop = 0;
  if (tab === "e") exercises(deck);
  else if (tab === "c") revise(main, questions([load1(id)], "c"), "c", record, () => open(id, "c"));
  else if (tab === "q") quizzes(id, [load1(id)]);
  else page(deck[tab], TABS[tab]);
}

function page(html, title) {
  const frame = el("iframe", "", { title, srcdoc: html });
  frame.setAttribute("sandbox", "");
  main.replaceChildren(frame);
}

// Les quiz créés sur le PC pour ce cours ou ce dossier, puis toutes les questions.
function quizzes(scope, decks) {
  const start = (get) => () => { const items = get(); revise(main, items, "q", record, start(get)); };
  const fresh = () => decks.map(({ id }) => load1(id));
  const every = questions(decks, "q");
  const rows = load("sujets", []).filter((s) => s.scope === scope).map((s) => ({ name: s.name, n: pick(decks, "q", s.quiz).length, get: () => pick(fresh(), "q", s.quiz) })).filter((s) => s.n);
  if (every.length) rows.push({ name: "Toutes les questions", n: every.length, get: () => questions(fresh(), "q").slice(0, decks.length > 1 ? 20 : undefined) });
  main.replaceChildren(...rows.map(({ name, n, get }) => {
    const b = el("button", name, { onclick: start(get) });
    b.append(el("small", `${n} question${n > 1 ? "s" : ""}`));
    return b;
  }));
  if (!rows.length) main.append(el("p", "Aucun quiz pour l'instant. Crée-le sur le PC, puis renvoie le cours vers l'iPhone.", "box"));
}

// Quiz ou cartes sur tous les cours d'un dossier.
function openFolder(folder, tab = "q") {
  const ids = courses().filter((c) => c.folder === folder).map((c) => c.id);
  $("back").hidden = $("tabs").hidden = false;
  document.querySelector("h1").textContent = folder;
  $("tabs").replaceChildren(...["q", "c"].map((key) => {
    const b = el("button", TABS[key], { onclick: () => openFolder(folder, key) });
    if (key === tab) b.setAttribute("aria-current", "page");
    return b;
  }));
  main.className = "";
  if (tab === "q") return quizzes("dossier " + folder, ids.map(load1));
  revise(main, questions(ids.map(load1), "c").slice(0, 20), "c", record, () => openFolder(folder, "c"));
}

function exercises(deck) {
  const last = lastByKey(answers(deck.id));
  main.replaceChildren(el("p", "Écris tes réponses ici. L'IA du PC les corrige quand tu lui envoies ton bilan.", { className: "soft" }));
  deck.parts.forEach((part, p) => part.exercices.forEach((x, i) => {
    const box = el("div", "", { className: "box" });
    const area = el("textarea", "", { rows: 5, value: last.get(`e${p}/${i}`)?.texte ?? "" });
    area.setAttribute("aria-label", "Ta réponse");
    area.onchange = () => record(deck.id, { t: "e", p, i, texte: area.value, d: new Date().toISOString() });
    box.append(el("small", part.titre), el("p", x.enonce, { className: "q" }), area, el("button", "Voir ce qu'il fallait dire", { onclick: (e) => {
      const ul = el("ul");
      ul.append(...x.attendus.map((a) => el("li", a)));
      e.target.replaceWith(ul);
    } }));
    main.append(box);
  }));
  main.append(el("button", "Supprimer ce cours du téléphone", { onclick: (e) => {
    if (!e.target.dataset.sure) { e.target.dataset.sure = 1; e.target.textContent = "Toucher encore pour supprimer le cours et ses réponses"; return; }
    localStorage.removeItem("deck-" + deck.id);
    localStorage.removeItem("reponses-" + deck.id);
    save("cours", courses().filter((c) => c.id !== deck.id));
    home();
  } }));
}

const receive = async (get) => {
  try { addCourse(await get()); $("add").close(); home(); } catch (e) { $("add-status").textContent = e.name === "NotAllowedError" ? "Autorise le collage, puis réessaie." : e.message; }
};
$("paste").onclick = () => receive(() => navigator.clipboard.readText());
$("file").onchange = (e) => { const [f] = e.target.files; if (f) receive(() => f.text()).then(() => (e.target.value = "")); };
$("close").onclick = () => $("add").close();
$("back").onclick = home;
navigator.serviceWorker?.register("sw.js");
home();
