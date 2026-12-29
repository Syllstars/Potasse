const $ = (s, root = document) => root.querySelector(s);
let current, group, decks = [], shown, started; // fiche ou dossier ouvert, toutes les fiches, version affichée, départ du chrono

const fail = (e) => { $("#error").textContent = e?.message ?? e ?? ""; $("#error").hidden = !$("#error").textContent; };
const on = (sel, f) => $(sel).addEventListener("click", async () => { fail(); try { await f(); } catch (e) { fail(e); } });

async function refresh() {
  const { ready, downloading, decks: found } = await potasse.state();
  decks = found;
  $("#setup").hidden = ready;
  $("#download").disabled = downloading;
  $("#add").disabled = !ready;
  if (!decks.some((d) => d.id === current)) current = decks[0]?.id;
  if (group && !decks.some((d) => d.folder === group)) group = null;
  $("#empty").hidden = !ready || !!current;
  $("#deck").hidden = !ready || !current || !!group;
  $("#group").hidden = !ready || !group;
  const button = (d) => {
    const b = el("button", d.name);
    b.append(el("small", d.running ? `En cours : ${d.done} sur ${d.total}` : d.waiting ? `En attente : ${d.done} sur ${d.total}` : d.done < d.total ? `En pause : ${d.done} sur ${d.total}` : "Prêt"));
    if (d.id === current && !group) b.setAttribute("aria-current", "true");
    b.onclick = () => { current = d.id; group = null; showTab(["fiche", "maps", "bilan"].includes(tab) ? tab : "fiche"); playing = false; started = null; fail(); refresh().catch(fail); };
    return b;
  };
  const folders = [...new Set(decks.map((d) => d.folder).filter(Boolean))].sort((a, b) => a.localeCompare(b));
  $("#folders").replaceChildren(...folders.map((f) => new Option(f)));
  const closed = new Set([...document.querySelectorAll("#decks details:not([open])")].map((n) => n.dataset.name));
  $("#decks").replaceChildren(...folders.map((f) => {
    const box = el("details", "", { open: !closed.has(f) }), all = el("button", "Tout le dossier", "all");
    box.dataset.name = f;
    if (f === group) all.setAttribute("aria-current", "true");
    all.onclick = () => openGroup(f).catch(fail);
    box.append(el("summary", f), all, ...decks.filter((d) => d.folder === f).map(button));
    return box;
  }), ...decks.filter((d) => !d.folder).map(button));
  if (group) $("#group h2").textContent = group;
  if (ready && current && !group) await show();
  if (ready && current && (group || $("#fiche").hidden) && !["fiche", "maps", "bilan"].includes(tab)) await study();
}

async function show() {
  const d = await potasse.open(current);
  if (current !== d.id) return; // une autre fiche a été ouverte entre-temps
  $("#name").textContent = d.name;
  if (document.activeElement !== $("#folder")) $("#folder").value = d.folder;
  $("#status").hidden = !d.running && !d.waiting && d.done === d.total;
  $("#status progress").max = d.total;
  $("#status progress").value = d.done;
  $("#toggle").textContent = d.running || d.waiting ? "Mettre en pause" : "Reprendre";
  $("#toggle").onclick = () => potasse[d.running || d.waiting ? "stop" : "resume"](d.id).catch(fail);
  if (d.running && started?.id !== d.id) started = { id: d.id, at: Date.now(), done: d.done };
  if (!d.running) started = null;
  const made = started ? d.done - started.done : 0;
  const minutes = made && Math.ceil(((Date.now() - started.at) / made) * (d.total - d.done) / 60000);
  $("#status span").textContent = d.waiting ? "En attente : ce cours commencera quand le précédent sera terminé."
    : !d.running ? `En pause à ${d.done} parties sur ${d.total}.`
    : d.done === d.total ? "Écriture de la synthèse…"
    : `Partie ${d.done + 1} sur ${d.total} en préparation${minutes ? `, encore ${minutes} min environ` : ", plusieurs minutes par partie"}. Tu peux déjà lire ce qui est prêt.`;
  for (const b of ["#wifi", "#phone", "#pdf"]) $(b).disabled = !d.done;
  bilan(d);
  // Ne recharge que si le contenu a changé, pour ne pas effacer un quiz ou une réponse en cours.
  const version = d.id + d.html.length + JSON.stringify(d.exercises.map((e) => e.date ?? 0));
  if (version === shown) return;
  const same = shown?.startsWith(d.id);
  shown = version;
  const frame = $("#fiche"), top = same ? frame.contentWindow.scrollY : 0;
  frame.onload = () => frame.contentWindow.scrollTo(0, top);
  $("#maps").srcdoc = d.maps;
  frame.srcdoc = d.html || "<style>:root{color-scheme:light dark}</style><p style='font:16px system-ui;padding:20px'>La première partie arrive…";
}

// Espace de travail d'un cours (dans #study) ou d'un dossier (dans #group) : tab = "c", "quiz", "exercices" ou "examen".
let tab = "fiche", studied, playing = false; // playing : un quiz ou une copie est ouvert, ne pas le remplacer par la liste
const place = () => group
  ? { box: $("#group .study"), scope: "dossier " + group, ids: decks.filter((d) => d.folder === group).map((d) => d.id) }
  : { box: $("#study"), scope: current, ids: [current] };
const record = (id, r) => potasse.answer(id, r).catch(fail);

async function study(force) {
  const at = place(), key = at.scope + tab;
  if (!force && playing && studied === key) return; // une nouvelle partie est arrivée au milieu d'un quiz
  studied = key;
  playing = tab === "c";
  if (tab === "c") return play(at, "c", questions(await potasse.study(at.ids), "c").slice(0, group ? 20 : undefined));
  await library(at, tab);
}

function play({ box }, t, items, end) {
  playing = true;
  revise(box, items, t, record, () => (end ? end.again() : study(true)).catch(fail), end?.done);
}

const NEW = { quiz: "Créer un nouveau quiz", exercices: "Créer de nouveaux exercices", examen: "Créer un nouvel examen" };
const NOUN = { quiz: "quiz", exercices: "exercices", examen: "examen" };
// Ce qui a déjà été créé, à refaire, et de quoi en créer un nouveau.
async function library(at, kind) {
  const { box, scope, ids } = at;
  const [{ list, creating, annales }, all] = await Promise.all([potasse.sets(scope, kind), potasse.study(ids)]);
  if (studied !== scope + kind || playing) return;
  const create = (options) => () => { fail(); potasse.createSet({ scope, ids, kind, ...options }).catch(fail); };
  const row = (title, note, onclick, remove) => {
    const open = el("button", title, { onclick: () => { fail(); Promise.resolve(onclick()).catch(fail); } });
    open.append(el("small", note, "soft"));
    if (!remove) return open;
    const line = el("div", "", "line");
    line.append(open, el("button", "Supprimer", { className: "del", onclick: (e) => {
      if (e.target.dataset.sure) return remove().then(() => study(true)).catch(fail);
      e.target.dataset.sure = 1; e.target.textContent = "Confirmer";
    } }));
    line.lastChild.setAttribute("aria-label", `Supprimer ${title}`);
    return line;
  };
  const openSet = (set) => async () => {
    const decks = await potasse.study(ids);
    playing = true;
    if (kind === "examen") return exam(box, set, decks);
    if (kind === "exercices") return box.replaceChildren(back(), el("h3", set.name), ...pick(decks, "e", set.exercices).map((e) => exercise(e.id, { ...e, part: e.p, index: e.i })));
    play(at, "q", pick(decks, "q", set.quiz), { again: openSet(set), done: (note, sur) => potasse.scored(set.id, { note, sur }).catch(fail) });
  };
  const nodes = [el("button", NEW[kind], { className: "main", onclick: create(), disabled: creating.length > 0 })];
  for (const c of creating) nodes.push(el("p", `Création en cours : ${c.done} étape${c.done > 1 ? "s" : ""} sur ${c.total}. Compte quelques minutes. Tu peux continuer à lire ton cours.`, "box"));
  if (kind === "examen") {
    nodes.push(el("h3", "Annales"), el("p", "Importe un ancien sujet : l'IA en crée un nouveau avec les mêmes types de questions et le même barème, sur le contenu du cours.", "soft"));
    for (const a of annales) nodes.push(row(a.name, "Créer un sujet sur ce modèle", create({ annale: a.id }), () => potasse.removeAnnale(a.id)));
    nodes.push(el("button", "Importer une annale", { onclick: async () => { fail(); try { await potasse.addAnnale(scope); await study(true); } catch (e) { fail(e); } } }));
  }
  if (list.length) nodes.push(el("h3", kind === "examen" ? "Examens déjà créés" : "Déjà créés"));
  for (const set of list) {
    const last = set.scores.at(-1), n = set.quiz.length + set.exercices.length;
    const draft = kind === "examen" && localStorage.getItem("examen " + set.id);
    nodes.push(row(set.name, `${new Date(set.date).toLocaleDateString("fr")} · ${n} question${n > 1 ? "s" : ""}${last ? ` · dernier résultat : ${last.note.toLocaleString("fr")} sur ${last.sur}` : ""}${draft && !JSON.parse(draft).done ? " · copie commencée" : ""}`, openSet(set), () => { localStorage.removeItem("examen " + set.id); return potasse.removeSet(set.id); }));
  }
  const t = { quiz: "q", exercices: "e" }[kind], every = t ? questions(all, t) : [];
  if (every.length) nodes.push(row(kind === "quiz" ? "Toutes les questions" : "Tous les exercices", `${every.length} en tout${group ? ", 20 à la fois" : ""}, en commençant par ce que tu n'as pas encore réussi`, async () => {
    playing = true;
    const items = questions(await potasse.study(ids), t).slice(0, group ? 20 : undefined);
    if (t === "q") return play(at, "q", items);
    box.replaceChildren(back(), ...items.map((e) => exercise(e.id, { ...e, part: e.p, index: e.i })));
  }));
  if (!list.length && !every.length && !creating.length) nodes.push(el("p", `Aucun ${NOUN[kind]} pour l'instant.`, "soft"));
  box.replaceChildren(...nodes);
}
const back = () => el("button", "‹ Retour à la liste", { onclick: () => study(true).catch(fail) });

async function openGroup(folder) {
  fail();
  group = folder;
  if (!["c", "quiz", "exercices", "examen"].includes(tab)) tab = "quiz";
  await refresh();
}
function showTab(name) {
  tab = name;
  for (const o of document.querySelectorAll("[data-tab]")) o.setAttribute("aria-pressed", o.dataset.tab === tab);
  const panel = ["fiche", "maps", "bilan"].includes(tab) ? tab : "study";
  for (const id of ["fiche", "maps", "study", "bilan"]) $("#" + id).hidden = id !== panel;
}
for (const b of document.querySelectorAll("[data-tab]")) b.onclick = () => { fail(); showTab(b.dataset.tab); playing = false; refresh().catch(fail); };
$("#folder").onchange = () => { $("#folder").blur(); potasse.setFolder(current, $("#folder").value).catch(fail); };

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
    if (paper.done) node.append(el("p", `${q.answer === q.bonne ? "Juste." : q.answer === undefined ? "Pas de réponse." : "Faux."} ${q.explication}`));
    return node;
  });
  const writtenNodes = written.map((e, n) => {
    const node = el("article"), area = el("textarea", "", { rows: 7, value: e.text ?? "", readOnly: !!paper.done, oninput: () => { e.text = area.value; keep(); } });
    area.setAttribute("aria-label", `Réponse à l'exercice ${n + 1}`);
    node.append(el("p", `Exercice ${n + 1} (${fr(points(e, written))} pts) · ${e.titre}`, "soft"), el("p", e.enonce, "q"), area, el("div", "", "result"));
    if (e.correction) result(node, e.correction);
    else if (paper.done) $(".result", node).append(el("p", "Pas de réponse. Il fallait dire :"), ...e.attendus.map((a) => el("p", a)));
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
    // Si l'étudiant est passé à un autre cours pendant la correction, la copie corrigée l'attend dans son onglet.
    if (hand.isConnected) await exam(box, set, decks);
  } });
  box.replaceChildren(back(), ...head, ...quizNodes, ...writtenNodes, paper.done ? renew : hand);
  box.scrollTop = 0;
}

function exercise(id, e) {
  const node = $("#exercise").content.cloneNode(true).firstElementChild;
  const area = $("textarea", node), button = $(".correct", node), wait = $(".wait", node);
  $(".soft", node).textContent = e.titre;
  $("h3", node).textContent = e.enonce;
  area.value = e.reponse ?? "";
  if (e.correction) result(node, e.correction);
  $(".import", node).onclick = async () => { fail(); try { area.value = (await potasse.readAnswer()) ?? area.value; } catch (x) { fail(x); } };
  button.onclick = async () => {
    fail();
    button.disabled = true;
    wait.textContent = "Correction en cours, une à trois minutes…";
    try { result(node, await potasse.correct(id, e.part, e.index, area.value)); } catch (x) { fail(x); }
    button.disabled = false;
    wait.textContent = "";
  };
  return node;
}

function bilan(d) {
  const box = $("#bilan");
  if (!d.bilan.some((r) => r.total)) return box.replaceChildren(el("p", "Le bilan apparaîtra après un quiz, des cartes mémoire ou un exercice corrigé, ici ou sur l'iPhone."));
  const table = el("table");
  const head = el("tr");
  head.append(el("th", "Partie"), el("th", "Réussite"));
  table.append(head, ...d.bilan.map((r) => {
    const tr = el("tr"), score = el("td");
    if (r.total) score.append(Object.assign(document.createElement("meter"), { value: r.taux, low: 0.5, high: 0.8, optimum: 1 }), ` ${Math.round(r.taux * 100)} % sur ${r.total}`);
    else score.textContent = "Pas encore travaillée";
    tr.append(el("td", r.titre), score);
    return tr;
  }));
  const missed = d.bilan.flatMap((r) => r.missed);
  const ul = el("ul");
  ul.append(...missed.map((m) => el("li", m)));
  const todo = el("div");
  if (missed.length) todo.append(el("h3", "À revoir"), ul);
  if (d.faible) {
    const b = el("button", "Créer des exercices sur mes points faibles", "main");
    b.onclick = () => {
      fail();
      potasse.createSet({ scope: d.id, ids: [d.id], kind: "examen", weak: true }).catch(fail);
      showTab("examen"); playing = false;
      refresh().catch(fail);
    };
    todo.append(b);
  }
  box.replaceChildren(table, todo);
}

const LABELS = { juste: "Juste", incomplet: "Incomplet", faux: "Erreur", absent: "Oublié" };
function result(node, { lignes, note, sur, conseil }) {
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
  $(".result", node).replaceChildren(el("h3", `${note.toLocaleString("fr")} sur ${sur}`), ul, el("p", conseil), el("p", "Correction faite par une IA : en cas de doute, compare avec ton cours.", "soft"));
}

const added = async ({ id, errors }) => { if (id) { current = id; group = null; } await refresh(); if (errors.length) fail(errors.join("\n")); };
on("#add", async () => added(await potasse.pick()));
const transfer = async (ids) => { const { url, qr } = await potasse.openTransfer(ids); $("#qr").src = qr; $("#url").textContent = url; $("#transfer").showModal(); };
on("#wifi", () => transfer([current]));
on("#wifiAll", () => transfer(decks.filter((d) => d.folder === group).map((d) => d.id)));
$("#done").onclick = () => $("#transfer").close();
$("#transfer").onclose = () => potasse.closeTransfer();
on("#phone", () => potasse.exportPhone(current));
on("#pdf", () => potasse.exportPDF(current));
on("#remove", async () => { if (await potasse.remove(current)) { shown = null; await refresh(); } });
on("#download", async () => {
  $("#download").disabled = true;
  $("#dl").hidden = false;
  try { await potasse.download(); } finally { $("#dl").hidden = true; await refresh(); }
});
potasse.onDownload((p) => { $("#dl").hidden = false; $("#dl progress").value = p; $("#dl span").textContent = p < 1 ? `${Math.floor(p * 100)} %` : "Vérification…"; });
potasse.onChange((id, error) => { refresh().then(() => error && fail(error)).catch(fail); });
addEventListener("dragover", (e) => { e.preventDefault(); document.body.classList.add("drag"); });
addEventListener("dragleave", (e) => { if (!e.relatedTarget) document.body.classList.remove("drag"); });
addEventListener("drop", (e) => { e.preventDefault(); document.body.classList.remove("drag"); fail(); if (!$("#add").disabled) potasse.drop([...e.dataTransfer.files]).then(added).catch(fail); });
refresh().catch(fail);
