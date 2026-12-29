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
    b.onclick = () => { current = d.id; group = null; started = null; fail(); refresh().catch(fail); };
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
  if (ready && current && !group) await show();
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
  if (!practising) bilan(d);
  // Ne recharge que si le contenu a changé, pour ne pas effacer un quiz ou une réponse en cours.
  const version = d.id + d.html.length + JSON.stringify(d.exercises.map((e) => e.date ?? 0));
  if (version === shown) return;
  const same = shown?.startsWith(d.id);
  shown = version;
  const frame = $("#fiche"), top = same ? frame.contentWindow.scrollY : 0;
  frame.onload = () => frame.contentWindow.scrollTo(0, top);
  $("#maps").srcdoc = d.maps;
  frame.srcdoc = d.html || "<style>:root{color-scheme:light dark}</style><p style='font:16px system-ui;padding:20px'>La première partie arrive…";
  if (!same) { $("#exercises").replaceChildren(); studied = null; }
  if (tab === "c" || tab === "q") await study(!same);
  if (tab === "exam" && !same) await exam($("#exam"), [current], current);
  // Une réponse arrivée du téléphone remplace le bloc affiché, sauf si on est en train d'y écrire.
  $("#exercises").querySelectorAll("article").forEach((node, i) => {
    const e = d.exercises[i], area = $("textarea", node);
    if ((e.reponse ?? "") !== area.value && !e.correction && e.reponse && document.activeElement !== area) node.replaceWith(exercise(d.id, e));
  });
  const have = $("#exercises").querySelectorAll("article").length;
  if (!have) $("#exercises").replaceChildren(...(d.exercises.length ? [] : [el("p", "Les exercices apparaîtront ici dès que la première partie sera prête.")]));
  $("#exercises").append(...d.exercises.slice(have).map((e) => exercise(d.id, e)));
}

// Quiz et cartes mémoire du cours ouvert. Ne se relance pas quand une nouvelle partie arrive au milieu d'un quiz.
let tab = "fiche", studied;
async function study(force) {
  if (!force && studied === tab) return;
  studied = tab;
  await start($("#study"), [current], tab, () => study(true));
}
async function start(box, ids, t, again) {
  revise(box, await potasse.study(ids), t, (id, r) => potasse.answer(id, r).catch(fail), () => again().catch(fail));
}
async function openGroup(folder, t) {
  fail();
  group = folder;
  await refresh();
  $("#group h2").textContent = folder;
  const ids = decks.filter((d) => d.folder === folder).map((d) => d.id);
  if (t === "exam") return exam($("#group .study"), ids, "dossier " + folder);
  if (t) return start($("#group .study"), ids, t, () => openGroup(folder, t));
  $("#group .study").replaceChildren(el("p", `${ids.length} cours dans ce dossier. Le quiz mélange 20 questions prises dans tous ces cours, en commençant par celles que tu n'as jamais vues.`));
}
for (const b of document.querySelectorAll("#group [data-t]")) b.onclick = () => openGroup(group, b.dataset.t).catch(fail);
$("#folder").onchange = () => { $("#folder").blur(); potasse.setFolder(current, $("#folder").value).catch(fail); };

// Examen blanc sur 20 : 10 questions de quiz et 3 exercices tirés des cours, corrigés à la fin seulement.
// ponytail: réutilise les questions déjà écrites, donc instantané ; écrire de vrais sujets quand on aura des annales comme modèle.
// La copie est gardée dans localStorage, pour survivre à une fermeture de l'application.
async function exam(box, ids, name) {
  const key = "examen " + name;
  const keep = () => localStorage.setItem(key, JSON.stringify(paper));
  let paper = JSON.parse(localStorage.getItem(key));
  if (!paper) {
    const all = await potasse.study(ids);
    const written = all.flatMap(({ id, name, parts }) => parts.flatMap((p, part) => p.exercices.map((e, index) => ({ ...e, id, part, index, titre: ids.length > 1 ? name : p.titre, at: Math.random() }))));
    paper = { quiz: questions(all, "q", true).slice(0, 10), written: written.sort((a, b) => a.at - b.at).slice(0, 3) };
  }
  const { quiz, written } = paper;
  if (!quiz.length || !written.length) return box.replaceChildren(el("p", "L'examen sera possible dès que la première partie du cours sera prête."));
  const quizPoints = 10 / quiz.length, points = 10 / written.length, fr = (n) => (Math.round(n * 10) / 10).toLocaleString("fr");
  const right = quiz.filter((q) => q.answer === q.bonne).length;
  const renew = el("button", "Nouvel examen", { className: "main", onclick: () => { localStorage.removeItem(key); exam(box, ids, name).catch(fail); } });

  const head = paper.done
    ? [el("h3", `Note : ${fr(right * quizPoints + written.reduce((n, e) => n + (e.correction ? (e.correction.note / e.correction.sur) * points : 0), 0))} sur 20`), el("p", `Quiz : ${right} sur ${quiz.length}. Les exercices sont corrigés par une IA : en cas de doute, compare avec ton cours.`, "soft")]
    : [el("h3", "Examen blanc sur 20"), el("p", `Durée conseillée : ${quiz.length + written.length * 10} minutes, sans le cours. Le quiz vaut 10 points, les exercices 10 points.`, "soft")];
  const quizNodes = quiz.map((q, n) => {
    const node = el("fieldset", "", "box");
    node.append(el("legend", `Question ${n + 1} (${fr(quizPoints)} pt)`), el("p", q.question, "q"));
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
    node.append(el("p", `Exercice ${n + 1} (${fr(points)} pts) · ${e.titre}`, "soft"), el("p", e.enonce, "q"), area, el("div", "", "result"));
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
        e.correction = await potasse.correct(e.id, e.part, e.index, e.text);
        keep();
      }
      const d = new Date().toISOString();
      for (const q of quiz) await potasse.answer(q.id, { t: "q", p: q.p, i: q.i, ok: q.answer === q.bonne, d });
      paper.done = true;
      keep();
    } catch (x) { fail(x); }
    // Si l'étudiant est passé à un autre cours pendant la correction, la copie corrigée l'attend dans son onglet.
    if (hand.isConnected) await exam(box, ids, name);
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

let practising = false;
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
    const b = el("button", "Créer des exercices sur mes points faibles", "main"), wait = el("p", "", "soft");
    b.onclick = async () => {
      fail(); b.disabled = practising = true;
      wait.textContent = "L'IA prépare de nouvelles questions, quelques minutes…";
      let text = "";
      try { text = `${await potasse.practice(d.id)} nouvelles questions ajoutées. Elles sont dans les onglets Quiz et Exercices.`; } catch (e) { fail(e); }
      practising = false;
      if (current === d.id) { await refresh(); box.prepend(el("p", text)); }
    };
    todo.append(b, wait);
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
for (const b of document.querySelectorAll("#tabs button")) b.onclick = () => {
  tab = b.dataset.tab;
  for (const o of document.querySelectorAll("#tabs button")) o.setAttribute("aria-pressed", o === b);
  for (const id of ["fiche", "maps", "study", "exercises", "exam", "bilan"]) $("#" + id).hidden = id !== (tab === "c" || tab === "q" ? "study" : tab);
  if (tab === "c" || tab === "q") study(true).catch(fail);
  if (tab === "exam") exam($("#exam"), [current], current).catch(fail);
  if (tab === "bilan") refresh().catch(fail); // les réponses données ici viennent d'être enregistrées
};
addEventListener("dragover", (e) => { e.preventDefault(); document.body.classList.add("drag"); });
addEventListener("dragleave", (e) => { if (!e.relatedTarget) document.body.classList.remove("drag"); });
addEventListener("drop", (e) => { e.preventDefault(); document.body.classList.remove("drag"); fail(); if (!$("#add").disabled) potasse.drop([...e.dataTransfer.files]).then(added).catch(fail); });
refresh().catch(fail);
