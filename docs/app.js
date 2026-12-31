// Potasse sur téléphone. Les cours et les réponses restent dans la mémoire de cette page, sur le téléphone.
import { isCourse, isSet } from "./forme.js";
const VERSION = "1.4.1"; // la même que dans sw.js
const $ = (id) => document.getElementById(id);
const main = $("main");

// Les cours vont dans IndexedDB : localStorage déborde vers une trentaine de cours sur iPhone. Le reste, léger, reste dans localStorage.
// `shelf` les garde tous sous la main. La base est rouverte à chaque fois : Safari perd la connexion quand l'application passe en arrière-plan.
const shelf = new Map();
const store = (mode, work) => new Promise((resolve, reject) => {
  const open = indexedDB.open("potasse", 1);
  open.onupgradeneeded = () => open.result.createObjectStore("cours");
  open.onerror = () => reject(open.error);
  open.onsuccess = () => {
    const db = open.result, tx = db.transaction("cours", mode), asked = work(tx.objectStore("cours"));
    tx.oncomplete = () => { db.close(); resolve(asked?.result); };
    tx.onabort = () => { db.close(); reject(tx.error); };
  };
});
// Tout ou rien : un envoi trop gros ne laisse pas la moitié des cours.
async function shelve(decks) {
  await store("readwrite", (s) => { for (const d of decks) s.put(d, d.id); });
  for (const d of decks) shelf.set(d.id, d);
}
async function openShelf() {
  for (const d of await store("readonly", (s) => s.getAll())) shelf.set(d.id, d);
  // Cours reçus avant la version 0.9.0.
  const old = Object.keys(localStorage).filter((k) => k.startsWith("deck-"));
  if (old.length) { await shelve(old.map((k) => load(k)).filter((d) => d && !shelf.has(d.id))); old.forEach((k) => localStorage.removeItem(k)); }
}

const load = (key, empty) => { try { return JSON.parse(localStorage.getItem(key)) ?? empty; } catch { return empty; } };
const save = (key, value) => localStorage.setItem(key, JSON.stringify(value));
const courses = () => load("cours", []); // [{ id, name, folder, folderId, folderDate: date du nom du dossier, renamed: nom changé ici }]
const answers = (id) => load("reponses-" + id, []);
const record = (id, answer) => save("reponses-" + id, [...answers(id), answer]);
const load1 = (id) => ({ ...shelf.get(id), answers: answers(id) });

// Quiz reçus et jamais ouverts : la pastille « Nouveau » les suit jusqu'au dossier.
const fresh = (test) => { const ids = new Set(load("nouveaux", [])); return load("sujets", []).filter((s) => ids.has(s.id) && test(s)).length; };
const isNew = (id) => load("nouveaux", []).includes(id);
const opened = (id) => save("nouveaux", load("nouveaux", []).filter((x) => x !== id));
const mark = (b, n) => { if (n) b.append(el("span", n === true ? "Nouveau" : `${n} nouveau${n > 1 ? "x" : ""}`, "new")); return b; };

// Les quiz d'un dossier suivent son nom.
const moveSets = (from, to) => save("sujets", load("sujets", []).map((s) => (s.scope === "dossier " + from ? { ...s, scope: "dossier " + to } : s)));

function renameFolder(from, to) {
  if (from === to) return;
  if (courses().some((c) => c.folder && c.folder !== from && c.folder.toLowerCase() === to.toLowerCase())) throw new Error("Un dossier porte déjà ce nom.");
  save("cours", courses().map((c) => (c.folder === from ? { ...c, folder: to, folderDate: new Date().toISOString(), renamed: true } : c)));
  moveSets(from, to);
}

function readCourse(text) {
  let data;
  try { data = JSON.parse(text); } catch { /* traité juste après */ }
  if (data?.type !== "potasse-cours" || !Array.isArray(data.cours) || !data.cours.every(isCourse) || !(data.sujets ?? []).every?.(isSet)) throw new Error("Ce n'est pas un cours Potasse. Recopie-le depuis la page du PC.");
  return data;
}

// Les cours et les entraînements d'un envoi, comptés. Le PC ne fait qu'en ajouter : un envoi plus petit est plus ancien.
const size = ({ parts }) => parts.reduce((n, p) => n + 1 + p.cartes.length + p.quiz.length + p.exercices.length, 0);
// Ce qu'un envoi apporte de plus à un dossier ou un cours déjà sur le téléphone. null si tout est nouveau.
function whatsNew(data) {
  const here = new Set(courses().map((c) => c.id)), had = new Set(load("sujets", []).map((s) => s.id));
  const known = data.cours.filter((d) => here.has(d.id));
  if (!known.length) return null;
  const names = [...new Set(known.map((d) => courses().find((c) => c.id === d.id)).map((c) => c.folder || c.name))];
  const grown = known.filter((d) => size(d) > size(shelf.get(d.id))), kinds = { quiz: "Quiz", vraifaux: "Vrai ou faux", erreur: "Trouver l'erreur" };
  const sets = (data.sujets ?? []).filter((s) => !had.has(s.id));
  const written = known.reduce((n, d) => n + d.parts.reduce((m, p, i) => m + Math.max(0, p.exercices.length - (shelf.get(d.id).parts[i]?.exercices.length ?? 0)), 0), 0);
  // Plusieurs dossiers dans l'envoi : chaque ligne dit lequel, et un dossier entièrement nouveau tient en une ligne.
  const folders = [...new Set(data.cours.map((d) => d.folder))], many = folders.length > 1, of = (f) => data.cours.filter((d) => d.folder === f);
  const whole = new Set(many ? folders.filter((f) => f && !of(f).some((d) => here.has(d.id))) : []), where = (f) => (many && f ? ` (${f})` : "");
  const folderOf = (s) => (s.scope.startsWith("dossier ") ? s.scope.slice(8) : data.cours.find((d) => d.id === s.scope)?.folder);
  const lines = [
    ...[...whole].map((f) => `Dossier : ${f}, ${of(f).length} cours`),
    ...data.cours.filter((d) => !here.has(d.id) && !whole.has(d.folder)).map((d) => `Cours : ${d.name}${where(d.folder)}`),
    ...sets.filter((s) => !whole.has(folderOf(s))).map((s) => (s.name.startsWith(kinds[s.kind]) ? s.name : `${kinds[s.kind] ?? "Quiz"} : ${s.name}`) + where(folderOf(s))),
    ...(written ? [`${written} exercice${written > 1 ? "s" : ""}`] : []),
  ];
  if (!lines.length && grown.length) lines.push(...grown.map((d) => `Cours complété : ${d.name}`));
  return { names, lines, kept: known.reduce((n, d) => n + lastByKey(answers(d.id)).size, 0) };
}

async function addCourse(data) {
  try { await shelve(data.cours.filter((d) => !shelf.has(d.id) || size(d) >= size(shelf.get(d.id)))); } catch { throw new Error("Mémoire du téléphone pleine : rien n'a été ajouté. Supprime un ancien cours."); }
  const had = new Set([...load("sujets", []), ...courses()].map((x) => x.id)), folders = new Set(courses().map((c) => c.folder));
  const added = [...data.cours.filter((d) => d.folder && folders.has(d.folder)), ...(data.sujets ?? [])].map((x) => x.id).filter((id) => !had.has(id));
  const kept = {}; // nom sur le PC → nom gardé sur le téléphone, parce qu'il est plus récent
  for (const deck of data.cours) {
    const { id, name, folderId } = deck, mine = courses().find((c) => c.id === id);
    // Les cours du même dossier, même s'il porte un autre nom ici. Sans identifiant : reçus par une ancienne version.
    const same = (c) => folderId ? c.folderId === folderId || (!c.folderId && !!mine?.folder && !mine.folderId && c.folder === mine.folder) : folderId === undefined && c.id === id;
    const local = courses().find((c) => c.folder && same(c));
    const binder = { classeur: deck.classeur ?? local?.classeur }; // un PC en 1.3.0 ou avant n'en envoie pas
    let spot = { folder: deck.folder, folderId, folderDate: deck.folderDate ?? "", ...binder };
    if (deck.folder && local && (local.folderDate ?? "") > spot.folderDate) {
      spot = { folder: local.folder, folderId, folderDate: local.folderDate, renamed: true, ...binder };
      kept["dossier " + deck.folder] = "dossier " + local.folder;
    } else if (folderId && local) moveSets(local.folder, deck.folder);
    save("cours", [{ id, name, ...spot }, ...courses().filter((c) => c.id !== id).map((c) => (folderId && same(c) ? { ...c, ...spot } : c))]);
  }
  const sent = new Set((data.sujets ?? []).map((s) => s.id));
  save("nouveaux", [...load("nouveaux", []), ...added]);
  save("import", new Date().toISOString());
  save("sujets", [...(data.sujets ?? []).map((s) => ({ ...s, scope: kept[s.scope] ?? s.scope })), ...load("sujets", []).filter((s) => !sent.has(s.id))]);
  dateSets();
  navigator.storage?.persist?.();
}

// Date d'arrivée de chaque entraînement, pour rappeler ceux qui ne sont jamais faits.
function dateSets() {
  const known = load("recus", {}), now = new Date().toISOString();
  save("recus", Object.fromEntries(load("sujets", []).map((s) => [s.id, known[s.id] ?? now])));
}
const alertOn = (name) => load("alertes", {})[name] !== false;
const lateSets = () => { if (!alertOn("retard")) return []; const since = load("recus", {}); return late(load("sujets", []).map((s) => ({ ...s, since: since[s.id] ?? new Date().toISOString(), refs: s.quiz })), courses().map((c) => load1(c.id))); };
function openLate(s) {
  const folder = s.scope.startsWith("dossier ") && s.scope.slice(8), t = setType(s);
  if (!folder && !shelf.has(s.scope)) return home();
  top(PRACTICE[t][0], folder ? () => openFolder(folder) : () => open(s.scope, "train"), folder || shelf.get(s.scope).name);
  quizzes(s.scope, (folder ? courses().filter((c) => c.folder === folder).map((c) => c.id) : [s.scope]).map(load1), t);
}

const byName = (a, b) => a.localeCompare(b, "fr", { numeric: true });
// Le bouton de retour mène à la liste des cours ou au dossier.
function top(title, up, label) {
  $("back").hidden = !up;
  $("back").textContent = "‹ " + label;
  $("back").onclick = up;
  $("tabs").hidden = true;
  document.querySelector("h1").textContent = title;
  main.className = "";
  main.scrollTop = 0;
}
// Quiz et cartes d'un cours, d'après la dernière réponse à chaque question. Les exercices écrits se corrigent sur le PC.
function score(id) {
  const last = [...lastByKey(answers(id)).values()], { parts } = shelf.get(id), kept = last.filter((a) => !a.non && !parts[a.p]?.[LISTS[a.t]]?.[a.i]?.retire), known = kept.filter((a) => a.t !== "e");
  return {
    good: known.filter((a) => a.ok).length, total: known.length,
    missed: known.filter((a) => !a.ok).flatMap((a) => parts[a.p]?.[LISTS[a.t]][a.i] ?? []),
    written: kept.filter((a) => a.t === "e" && a.texte.trim()).length,
  };
}
const courseButton = ({ id, name }) => {
  const b = el("button", name, { onclick: () => open(id) });
  const { good, total } = score(id);
  b.append(el("small", total ? `${good} sur ${total} réussi${good > 1 ? "s" : ""}` : "Pas encore commencé"));
  return mark(b, fresh((s) => s.scope === id) + isNew(id));
};

// Numéro de version en bas de l'accueil, et bouton en haut seulement s'il y a plus récent. Sans Internet, on ne dit pas « à jour ».
const about = el("p", `Version ${VERSION}`, { className: "soft" }), update = el("button", "", { className: "main", hidden: true });
about.setAttribute("role", "status");
async function checkVersion() {
  try {
    const online = /"potasse-([\d.]+)"/.exec(await (await fetch("sw.js", { cache: "no-store" })).text())[1];
    update.hidden = online === VERSION;
    update.textContent = `Mettre à jour (${online})`;
    about.textContent = `Version ${VERSION}${online === VERSION ? ", à jour" : ""}`;
  } catch { about.textContent = `Version ${VERSION}. Sans Internet, impossible de voir s'il y a plus récent.`; }
}
// Les cours et les réponses sont rangés à part : seule l'application change.
update.onclick = async () => {
  update.disabled = true;
  update.textContent = "Mise à jour…";
  try {
    const known = await navigator.serviceWorker.ready, found = await known.update();
    const next = found.installing ?? found.waiting;
    if (next) await new Promise((done, fail) => {
      const look = () => (next.state === "activated" ? done() : next.state === "redundant" ? fail() : 0);
      next.onstatechange = look;
      look();
    });
    location.reload();
  } catch { update.textContent = "Échec : vérifie Internet, puis réessaie"; }
  update.disabled = false;
};
document.addEventListener("visibilitychange", () => { if (!document.hidden) checkVersion(); });
checkVersion();

function home() {
  top("Potasse");
  const list = courses().sort((a, b) => byName(a.name, b.name));
  const folders = [...new Set(list.map((c) => c.folder).filter(Boolean))].sort(byName);
  // Classeurs du PC, les dossiers sans classeur à la fin.
  const binderOf = (f) => list.find((c) => c.folder === f)?.classeur ?? "", binders = [...new Set(folders.map(binderOf))].sort((a, b) => !a - !b || byName(a, b));
  const waiting = lateSets(), old = Math.floor((Date.now() - Date.parse(load("import", new Date().toISOString()))) / 864e5);
  const from = (s) => (s.scope.startsWith("dossier ") ? s.scope.slice(8) : shelf.get(s.scope)?.name ?? "");
  main.replaceChildren(update, ...(waiting.length ? [lateBox(waiting, from, openLate, home)] : []),
    ...(list.length && old >= 7 && alertOn("telephone") ? [el("p", `Dernier envoi du PC il y a ${old} jours. S'il y a du nouveau sur le PC, renvoie tes cours vers l'iPhone.`, "box")] : []),
    ...(list.length ? [streakBox(list.map((c) => load1(c.id)))] : []), ...binders.flatMap((name) => [...(name || binders.length > 1 ? [el("h2", name || "Autres dossiers", "binder")] : []), ...folders.filter((f) => binderOf(f) === name).map((folder) => {
    const inside = list.filter((c) => c.folder === folder), sum = progress(inside.map((c) => load1(c.id)));
    const b = el("button", "", { className: "folder", onclick: () => openFolder(folder) }), words = el("div", folder);
    words.append(el("small", `${plural(inside.length, "document")} · ${progressText(sum)}`));
    b.append(ring(sum, 52), words);
    const scopes = ["dossier " + folder, ...list.filter((c) => c.folder === folder).map((c) => c.id)];
    return mark(b, fresh((s) => scopes.includes(s.scope)) + scopes.filter(isNew).length);
  })]), ...list.filter((c) => !c.folder).map(courseButton));
  if (!list.length) main.append(el("p", "Aucun cours pour l'instant. Ajoute celui que tu as préparé sur le PC."));
  if (!list.length && !navigator.standalone && /iPhone|iPad/.test(navigator.userAgent))
    main.append(el("p", "D'abord, installe Potasse : touche Partager, puis « Sur l'écran d'accueil », et ouvre-le depuis son icône.", { className: "box" }));
  if (list.length) main.append(el("button", "Mon bilan", { className: "button", onclick: () => bilan() }));
  main.append(el("button", "Ajouter un cours", { className: "main", onclick: () => { $("add-status").textContent = ""; $("add").showModal(); } }));
  if (!list.length) main.append(el("button", "Essayer avec un exemple", { className: "button", onclick: async () => { await addCourse(readCourse(await (await fetch("exemple.json")).text())); home(); } }));
  main.append(el("button", "Réglages", { className: "button", onclick: settings }), about);
}

// Taille, couleur, messages et rappel. Le calendrier de l'iPhone : lui seul peut prévenir quand Potasse est fermé, sans serveur.
function settings() {
  top("Réglages", home, "Mes cours");
  const mine = { time: "1830", days: "jours", ...load("rappel", {}) }, time = el("select"), days = el("select");
  time.append(...Array.from({ length: 32 }, (_, i) => { const h = 7 + (i >> 1), m = i % 2 ? "30" : "00"; return el("option", `${h} h ${m}`, { value: String(h).padStart(2, "0") + m }); }));
  days.append(...Object.entries({ jours: "Tous les jours", semaine: "Du lundi au vendredi", weekend: "Le week-end" }).map(([value, name]) => el("option", name, { value })));
  time.value = mine.time;
  days.value = mine.days;
  time.setAttribute("aria-label", "Heure");
  days.setAttribute("aria-label", "Jours");
  const link = el("a", "Ajouter à mon calendrier", { className: "button main" }), box = el("div", "", "two");
  const set = () => { save("rappel", { time: time.value, days: days.value }); link.href = `rappels/${time.value}-${days.value}.ics`; };
  time.onchange = days.onchange = set;
  set();
  box.append(days, time);
  const copy = el("button", "Copier l'adresse du rappel", { className: "button", onclick: async () => {
    try { await navigator.clipboard.writeText(link.href); copy.textContent = "Copiée ! Colle-la dans Safari."; } catch { copy.replaceWith(el("p", link.href, "box")); }
  } });
  const toggle = (name, text) => {
    const line = el("label", "", "check"), input = el("input", "", { type: "checkbox", checked: alertOn(name), onchange: () => save("alertes", { ...load("alertes", {}), [name]: input.checked }) });
    line.append(input, text);
    return line;
  };
  main.replaceChildren(el("h2", "Taille du texte"), sizes(), el("h2", "Couleur"), tints(), el("h2", "Messages à l'ouverture de Potasse"), toggle("retard", "Un entraînement n'est pas fait depuis 3 jours"), toggle("telephone", "Le PC n'a rien envoyé depuis 7 jours"),
    el("h2", "Rappel dans le calendrier"), el("p", "L'iPhone te préviendra à l'heure choisie, même si Potasse est fermé."), box, link,
    el("p", "Touche ensuite « Ajouter », ou « Tout ajouter ». Il faut Internet pour cette étape."),
    el("h2", "Rien ne s'ouvre ?"), el("p", "Copie l'adresse, puis colle-la dans Safari.", "soft"), copy,
    el("h2", "Changer ou arrêter"), el("p", "Dans l'application Calendrier, ouvre « Réviser avec Potasse », touche « Supprimer l'événement », puis choisis de supprimer aussi les suivants. Tu peux ensuite en ajouter un autre ici.", "soft"));
}

// Taille du texte, retenue sur le téléphone.
const textSize = () => load("taille", 1);
const applySize = () => { document.documentElement.style.fontSize = `${textSize() * 100}%`; };
applySize();
function sizes() {
  const box = el("div", "", "sizes");
  box.setAttribute("role", "group");
  box.setAttribute("aria-label", "Taille du texte");
  box.append(...[["Normal", 1], ["Grand", 1.15], ["Très grand", 1.3]].map(([label, size]) => {
    const b = el("button", label, { onclick: () => { save("taille", size); applySize(); box.replaceWith(sizes()); } });
    b.setAttribute("aria-pressed", size === textSize());
    b.style.fontSize = `${16 * size}px`;
    return b;
  }));
  return box;
}

// Le bilan de tous les cours, ou d'un seul dossier.
function bilan(folder) {
  top("Mon bilan", folder ? () => openFolder(folder) : home, folder ?? "Mes cours");
  const list = courses().filter((c) => !folder || c.folder === folder).map((c) => ({ ...c, ...score(c.id) }));
  const line = (tag, title, group) => {
    const good = group.reduce((n, c) => n + c.good, 0), total = group.reduce((n, c) => n + c.total, 0), node = el("div", "", "score");
    node.append(el(tag, title), el("b", total ? `${Math.round((good / total) * 100)} %` : "–"));
    if (total) node.append(el("meter", "", { value: good / total, low: 0.5, high: 0.8, optimum: 1 }), el("small", `${good} sur ${total} réussi${good > 1 ? "s" : ""}`));
    else node.append(el("small", "Pas encore commencé"));
    return node;
  };
  const names = [...new Set(list.map((c) => c.folder || ""))].sort((a, b) => !a - !b || byName(a, b));
  main.replaceChildren(...names.flatMap((name) => {
    const inside = list.filter((c) => (c.folder || "") === name).sort((a, b) => byName(a.name, b.name));
    return [...(name ? [line("h2", name, inside)] : []), ...inside.map((c) => {
      const box = el("div", "", "box");
      box.append(line("h3", c.name, [c]));
      if (c.written) box.append(el("small", `${c.written} exercice${c.written > 1 ? "s" : ""} à faire corriger par le PC`));
      if (c.missed.length) {
        const more = el("details"), ul = el("ul");
        ul.append(...c.missed.map((q) => { if (q.choix && typeOf(q) !== "q") return el("li", q.explication);
          const li = el("li", q.question);
          li.append(el("small", q.reponse ?? q.choix[q.bonne]));
          return li; }));
        more.append(el("summary", `À revoir (${c.missed.length})`), ul);
        box.append(more);
      }
      return box;
    })];
  }));
  if (!courses().some(({ id, renamed }) => renamed || answers(id).length)) return main.append(el("p", "Fais un quiz ou des cartes mémoire : tes résultats s'afficheront ici.", "soft"));
  const steps = el("ol");
  steps.append(...["Touche « Copier pour le PC » ci-dessous.", "Sur le PC, clique sur « Envoyer vers l'iPhone » et scanne le code avec l'appareil photo.", "Sur la page qui s'ouvre, colle dans la case « Envoyer mon bilan »."].map((t) => el("li", t.replace(/« /g, "«\u00a0").replace(/ »/g, "\u00a0»"))));
  main.append(el("h2", "Envoyer mon bilan au PC"), el("p", "Le PC reçoit tes réponses et les nouveaux noms de tes dossiers. Là-bas, tu pourras faire corriger tes exercices écrits et créer un examen sur tes points faibles.", "soft"), steps, el("button", "Copier pour le PC", { className: "main", onclick: copyResults }),
    el("button", "Sans Wi-Fi : montrer au PC", { className: "button", onclick: showResults }));
}

const results = () => JSON.stringify({ type: "potasse-resultats", cours: courses().map(({ id, folder, folderId, folderDate, renamed }) => ({ id, reponses: answers(id), ...(renamed && { folder, folderId, folderDate }) })) });
async function copyResults(e) {
  const text = results();
  try { await navigator.clipboard.writeText(text); e.target.textContent = "Copié ! Scanne maintenant le code du PC."; }
  catch { e.target.replaceWith(el("p", "Copie ce texte et colle-le sur la page du PC :"), el("textarea", text, { rows: 5, readOnly: true })); }
}

const TABS = { fiche: "Cours", schemas: "Carte mentale", train: "S'entraîner" };
function open(id, tab = "fiche") {
  const deck = shelf.get(id);
  if (!deck) return home();
  opened(id);
  const { folder } = courses().find((c) => c.id === id);
  top(deck.name, folder ? () => openFolder(folder) : home, folder || "Mes cours");
  $("tabs").hidden = false;
  $("tabs").replaceChildren(...Object.entries(TABS).map(([key, label]) => {
    const b = el("button", label, { onclick: () => open(id, key) });
    if (key === tab) b.setAttribute("aria-current", "page");
    return b;
  }));
  if (tab !== "train") { main.className = "frame"; return page(tab === "schemas" ? withScores(deck[tab], load1(id)) : deck[tab], TABS[tab]); }
  const up = () => open(id, "train"), forget = el("button", "Supprimer ce cours du téléphone", { className: "button", onclick: () => {
    if (!forget.dataset.sure) { forget.dataset.sure = 1; forget.textContent = "Toucher encore pour supprimer le cours et ses réponses"; return; }
    shelf.delete(id);
    store("readwrite", (s) => s.delete(id));
    localStorage.removeItem("reponses-" + id);
    save("cours", courses().filter((c) => c.id !== id));
    home();
  } });
  main.replaceChildren(...training(id, [id], up, deck.name), forget);
}

function row(title, note, onclick) {
  const b = el("button", title, { onclick });
  b.append(el("small", note));
  return b;
}

// Ce qui se fait sur un cours (scope : son id) ou sur un dossier entier (scope : "dossier Nom").
const PRACTICE = {
  jour: ["Révision du jour", "10 questions, d'abord ce que tu as raté"], c: ["Cartes mémoire", "Écris le mot qui va avec la définition"], q: ["Quiz", "Crée-les sur le PC.", "question"],
  v: ["Vrai ou faux", "Crée-les sur le PC.", "phrase"], x: ["Trouver l'erreur", "Crée-les sur le PC.", "phrase"],
};
function training(scope, ids, up, name) {
  const decks = () => ids.map(load1);
  const get = { c: () => questions(decks(), "c").slice(0, ids.length > 1 ? 20 : undefined), jour: () => daily(decks()) };
  const now = decks(), stock = (key, hint, word) => inStock(setsOf(scope, now, key).length, questions(now, key).length, word, hint);
  return Object.entries(PRACTICE).map(([key, [title, note, word]]) => mark(row(title, key === "jour" && doneToday(scope) ? "Faite aujourd'hui, bravo !" : word ? stock(key, note, word) : note + pausedText(`${key} ${scope}`), () => {
    top(title, up, name);
    if (!get[key]) return quizzes(scope, decks(), key);
    const start = () => revise(main, get[key](), record, start, () => key === "jour" && markToday(scope), `${key} ${scope}`, decks());
    start();
  }), fresh((s) => inScope(s, scope, ids) && setType(s) === key))).concat(
    row("Exercices", inStock(0, questions(now, "e").length, "exercice", "Crée-les sur le PC."), () => { top("Exercices", up, name); exercises(decks()); }));
}
// Sur un dossier, les quiz créés sur un de ses documents comptent aussi.
const inScope = (s, scope, ids) => s.scope === scope || ids.includes(s.scope);
const setsOf = (scope, decks, t) => load("sujets", []).filter((s) => inScope(s, scope, decks.map((d) => d.id)) && setType(s) === t && pick(decks, t, s.quiz).length);
const setType = (s) => ({ vraifaux: "v", erreur: "x" }[s.kind] ?? "q");

function page(html, title) {
  const frame = el("iframe", "", { title, srcdoc: framed(html, textSize()) });
  frame.setAttribute("sandbox", "");
  main.replaceChildren(frame);
}

// Les quiz créés sur le PC pour ce cours ou ce dossier, puis toutes les questions.
function quizzes(scope, decks, t) {
  const start = (get, key) => () => revise(main, get(), record, start(get, key), undefined, key, fresh());
  const fresh = () => decks.map(({ id }) => load1(id));
  const every = questions(decks, t);
  const rows = setsOf(scope, decks, t).map((s) => ({ id: s.id, key: "quiz " + s.id, name: s.name, from: s.scope === scope ? "" : ` · ${decks.find((d) => d.id === s.scope).name}`, n: pick(decks, t, s.quiz).length, get: () => pick(fresh(), t, s.quiz) }));
  if (every.length) rows.push({ key: `tout ${t} ${scope}`, name: t === "q" ? "Toutes les questions" : "Toutes les phrases", n: every.length, get: () => questions(fresh(), t).slice(0, decks.length > 1 ? 20 : undefined) });
  main.replaceChildren(...rows.map(({ id, key, name, n, get, from = "" }) => {
    const b = el("button", name, { onclick: () => { opened(id); start(get, key)(); } });
    b.append(el("small", plural(n, t === "q" ? "question" : "phrase") + from + pausedText(key)));
    return mark(b, isNew(id));
  }));
  if (!rows.length) main.append(el("p", `Rien ici pour l'instant. Crée-le sur le PC, puis renvoie le cours vers l'iPhone.`, "box"));
}

// Un dossier : s'entraîner sur tous ses documents, ou en ouvrir un.
function openFolder(folder) {
  const list = courses().filter((c) => c.folder === folder).sort((a, b) => byName(a.name, b.name));
  if (!list.length) return home();
  top(folder, home, "Mes cours");
  main.replaceChildren(el("h2", "S'entraîner sur tout le dossier"), ...training("dossier " + folder, list.map((c) => c.id), () => openFolder(folder), folder),
    row("Mon bilan", "Tes réussites et ce qu'il faut revoir", () => bilan(folder)),
    el("h2", "Lire un document"), ...list.map(courseButton), el("button", "Renommer le dossier", { className: "button", onclick: () => askName(folder) }));
}

function askName(folder) {
  $("new-name").value = folder;
  $("rename-status").textContent = "";
  $("save-name").onclick = (e) => {
    e.preventDefault();
    const name = $("new-name").value.replace(/\s+/g, " ").trim();
    if (!name) return;
    try { renameFolder(folder, name); $("rename").close(); openFolder(name); } catch (x) { $("rename-status").textContent = x.message; }
  };
  $("rename").showModal();
}
$("cancel-name").onclick = () => $("rename").close();

function exercises(decks) {
  main.replaceChildren(el("p", "Écris tes réponses ici. L'IA du PC les corrige quand tu lui envoies ton bilan.", { className: "soft" }));
  if (!questions(decks, "e").length) main.append(el("p", "Aucun exercice pour l'instant. Crée-les sur le PC, puis renvoie le cours vers l'iPhone.", "box"));
  for (const deck of decks) { const last = lastByKey(deck.answers); deck.parts.forEach((part, p) => part.exercices.forEach((x, i) => {
    if (x.retire || last.get(`e${p}/${i}`)?.non) return;
    const box = el("div", "", { className: "box" });
    const area = el("textarea", "", { rows: 5, value: last.get(`e${p}/${i}`)?.texte ?? "" });
    area.setAttribute("aria-label", "Ta réponse");
    area.onchange = () => record(deck.id, { t: "e", p, i, texte: area.value, d: new Date().toISOString() });
    box.append(el("small", part.titre), el("p", x.enonce, { className: "q" }), area, el("button", "Voir ce qu'il fallait dire", { onclick: (e) => {
      const ul = el("ul");
      ul.append(...x.attendus.map((a) => el("li", a)));
      e.target.replaceWith(ul, ...why({ ...x, lieu: part.lieu, doc: deck.name }));
    } }));
    box.append(report({ ...x, t: "e", id: deck.id, p, i }, record, () => box.remove()));
    main.append(box);
  })); }
}

// Déjà sur le téléphone : dit ce qui est nouveau avant de l'ajouter.
function ask(data, { names, lines, kept }) {
  const list = el("ul");
  list.append(...lines.map((t) => el("li", t)));
  $("already-what").replaceChildren(el("p", `« ${names.join(" », « ")} » ${names.length > 1 ? "sont" : "est"} déjà sur ton téléphone.`), el("p", lines.length ? "Nouveau dans cet envoi :" : "Il n'y a rien de nouveau dans cet envoi."), ...(lines.length ? [list] : []),
    el("p", kept > 1 ? `Tes ${kept} réponses sont gardées, même si tu ne les as pas encore envoyées au PC.` : kept ? "Ta réponse est gardée, même si tu ne l'as pas encore envoyée au PC." : "Rien n'est effacé.", "soft"));
  $("already-add").textContent = lines.length ? "Ajouter les nouveautés" : "D'accord";
  $("already-status").textContent = "";
  $("already-add").onclick = async () => { try { await addCourse(data); $("already").close(); home(); } catch (e) { $("already-status").textContent = e.message; } };
  $("add").close();
  $("already").showModal();
}
$("already-cancel").onclick = () => $("already").close();

const receive = async (get) => {
  try {
    const data = readCourse(await get()), news = whatsNew(data);
    if (!news) { await addCourse(data); $("add").close(); return home(); }
    ask(data, news);
  } catch (e) { $("add-status").textContent = e.name === "NotAllowedError" ? "Autorise le collage, puis réessaie." : e.message; }
};
$("paste").onclick = () => receive(() => navigator.clipboard.readText());
// Sans Wi-Fi : filmer les codes du PC, ou lui montrer ceux du bilan.
let stopCam = () => {};
function openCam(title, how, filming) {
  $("cam-title").textContent = title;
  $("cam-how").textContent = how;
  $("cam-status").textContent = "";
  $("cam-video").hidden = !filming;
  $("cam-codes").hidden = filming;
  $("cam").showModal();
}
$("cam").onclose = () => stopCam();
$("cam-close").onclick = () => $("cam").close();
$("film").onclick = async () => {
  $("add").close();
  openCam("Filmer l'écran du PC", "Sur le PC : « Envoyer vers l'iPhone », puis « Passer par la caméra ». Vise le carré en entier et ne bouge plus.", true);
  const stop = new AbortController();
  stopCam = () => stop.abort();
  try {
    const text = await (await import("./film.js")).watch($("cam-video"), (part) => { $("cam-status").textContent = `Reçu : ${Math.floor(part * 100)} %`; }, stop.signal);
    if (text === undefined) return;
    $("cam").close();
    $("add-status").textContent = "";
    $("add").showModal(); // receive() ferme cette fenêtre, ou y écrit l'erreur
    await receive(() => text);
  } catch (e) { $("cam-status").textContent = e.message; }
};
async function showResults() {
  openCam("Montrer au PC", "Sur le PC : « Envoyer vers l'iPhone », « Passer par la caméra », puis « Recevoir le bilan ». Place cet écran devant sa caméra, à environ 20 cm.", false);
  try {
    const { toFrames, play } = await import("./film.js"), stop = play($("cam-codes"), await toFrames(results(), 300)); // caméra de PC, moins bonne : images plus simples
    if ($("cam").open) stopCam = stop; else stop();
  } catch (e) { $("cam-status").textContent = e.message; }
}
$("file").onchange = (e) => { const [f] = e.target.files; if (f) receive(() => f.text()).then(() => (e.target.value = "")); };
$("close").onclick = () => $("add").close();
navigator.serviceWorker?.register("sw.js");
openShelf().then(() => { dateSets(); home(); }, () => main.replaceChildren(el("p", "Potasse n'arrive pas à lire la mémoire du téléphone. Ferme l'application, puis rouvre-la. Tes cours ne sont pas effacés.", "box")));
