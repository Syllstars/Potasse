// Exopont sur téléphone. Les cours et les réponses restent dans la mémoire de cette page, sur le téléphone.
const $ = (id) => document.getElementById(id);
const el = (tag, text = "", props = {}) => Object.assign(document.createElement(tag), { textContent: text }, props);
const main = $("main");

// ponytail: localStorage, limité à environ 5 Mo (plusieurs dizaines de cours) ; passer à IndexedDB si ça déborde.
const load = (key, empty) => { try { return JSON.parse(localStorage.getItem(key)) ?? empty; } catch { return empty; } };
const save = (key, value) => localStorage.setItem(key, JSON.stringify(value));
const courses = () => load("cours", []); // [{ id, name }]
const answers = (id) => load("reponses-" + id, []);
const record = (id, answer) => save("reponses-" + id, [...answers(id), { ...answer, d: new Date().toISOString() }]);
const lastByKey = (id) => new Map(answers(id).map((a) => [`${a.t}${a.p}/${a.i}`, a]));

function addCourse(text) {
  let deck;
  try { deck = JSON.parse(text); } catch { /* traité juste après */ }
  if (deck?.type !== "exopont-cours" || !/^[\da-f-]{36}$/.test(deck.id) || !Array.isArray(deck.parts)) throw new Error("Ce n'est pas un cours Exopont. Recopie-le depuis la page du PC.");
  try { save("deck-" + deck.id, deck); } catch { throw new Error("Mémoire pleine : supprime un ancien cours."); }
  save("cours", [{ id: deck.id, name: deck.name }, ...courses().filter((c) => c.id !== deck.id)]);
  navigator.storage?.persist?.();
}

function home() {
  $("back").hidden = $("tabs").hidden = true;
  document.querySelector("h1").textContent = "Exopont";
  main.className = "";
  const list = courses();
  main.replaceChildren(...list.map(({ id, name }) => {
    const b = el("button", name, { onclick: () => open(id) });
    const known = [...lastByKey(id).values()].filter((a) => a.t !== "e");
    b.append(el("small", known.length ? `${known.filter((a) => a.ok).length} bonnes réponses sur ${known.length}` : "Pas encore commencé"));
    return b;
  }));
  if (!list.length) main.append(el("p", "Aucun cours pour l'instant. Ajoute celui que tu as préparé sur le PC."));
  if (!list.length && !navigator.standalone && /iPhone|iPad/.test(navigator.userAgent))
    main.append(el("p", "D'abord, installe Exopont : touche Partager, puis « Sur l'écran d'accueil », et ouvre-le depuis son icône.", { className: "box" }));
  main.append(el("button", "Ajouter un cours", { className: "main", onclick: () => { $("add-status").textContent = ""; $("add").showModal(); } }));
  if (list.some(({ id }) => answers(id).length)) main.append(el("button", "Copier mon bilan", { className: "button", onclick: copyResults }));
}

async function copyResults(e) {
  const text = JSON.stringify({ type: "exopont-resultats", cours: courses().map(({ id }) => ({ id, reponses: answers(id) })) });
  try { await navigator.clipboard.writeText(text); e.target.textContent = "Copié ! Colle-le sur la page du PC."; }
  catch { e.target.replaceWith(el("p", "Copie ce texte et colle-le sur la page du PC :"), el("textarea", text, { rows: 5, readOnly: true })); }
}

const TABS = { fiche: "Fiche", c: "Cartes", q: "Quiz", e: "Exercices" };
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
  main.className = tab === "fiche" ? "frame" : "";
  main.scrollTop = 0;
  ({ fiche, c: cards, q: quiz, e: exercises })[tab](deck);
}

function fiche(deck) {
  const frame = el("iframe", "", { title: "Fiche de révision", srcdoc: deck.fiche });
  frame.setAttribute("sandbox", "");
  main.replaceChildren(frame);
}

// Ordre : jamais vues, puis ratées, puis réussies.
function sorted(deck, t, list) {
  const last = lastByKey(deck.id);
  const rank = (x) => { const a = last.get(`${t}${x.p}/${x.i}`); return !a ? 0 : a.ok ? 2 : 1; };
  return deck.parts.flatMap((part, p) => part[list].map((item, i) => ({ ...item, p, i, titre: part.titre }))).sort((a, b) => rank(a) - rank(b));
}

function run(deck, t, list, draw) {
  const items = sorted(deck, t, list);
  let at = 0, good = 0;
  const next = (ok) => { if (ok) good++; at++; step(); };
  const step = () => {
    main.scrollTop = 0;
    if (at < items.length) {
      main.replaceChildren(el("p", `${at + 1} sur ${items.length} · ${items[at].titre}`, { className: "soft" }));
      return draw(items[at], next);
    }
    main.replaceChildren(el("p", items.length ? `Terminé : ${good} sur ${items.length}.` : "Rien ici pour ce cours.", { className: "box q" }));
    if (items.length) main.append(el("button", "Recommencer", { className: "main", onclick: () => open(deck.id, t) }));
  };
  step();
}

function cards(deck) {
  run(deck, "c", "cartes", (card, next) => {
    const box = el("div", "", { className: "box" });
    box.append(el("p", card.question, { className: "q" }));
    const answer = (ok) => () => { record(deck.id, { t: "c", p: card.p, i: card.i, ok }); next(ok); };
    main.append(box, el("button", "Voir la réponse", { className: "main", onclick: (e) => {
      box.append(el("p", card.reponse));
      const two = el("div", "", { className: "two" });
      two.append(el("button", "À revoir", { onclick: answer(false) }), el("button", "Je savais", { onclick: answer(true) }));
      e.target.replaceWith(two);
    } }));
  });
}

function quiz(deck) {
  run(deck, "q", "quiz", (q, next) => {
    main.append(el("p", q.question, { className: "q" }));
    const buttons = q.choix.map((c, k) => el("button", c, { onclick: () => {
      const ok = k === q.bonne;
      record(deck.id, { t: "q", p: q.p, i: q.i, ok });
      buttons.forEach((b) => (b.disabled = true));
      buttons[q.bonne].classList.add("v");
      if (!ok) buttons[k].classList.add("f");
      const why = el("p", `${ok ? "Juste." : "Faux."} ${q.explication}`, { className: "box" });
      why.setAttribute("role", "status");
      main.append(why, el("button", "Suivant", { className: "main", onclick: () => next(ok) }));
    } }));
    main.append(...buttons);
  });
}

function exercises(deck) {
  const last = lastByKey(deck.id);
  main.replaceChildren(el("p", "Écris tes réponses ici. L'IA du PC les corrige quand tu lui envoies ton bilan.", { className: "soft" }));
  deck.parts.forEach((part, p) => part.exercices.forEach((x, i) => {
    const box = el("div", "", { className: "box" });
    const area = el("textarea", "", { rows: 5, value: last.get(`e${p}/${i}`)?.texte ?? "" });
    area.setAttribute("aria-label", "Ta réponse");
    area.onchange = () => record(deck.id, { t: "e", p, i, texte: area.value });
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
