const $ = (s, root = document) => root.querySelector(s);
const el = (tag, text, cls) => Object.assign(document.createElement(tag), { textContent: text, className: cls ?? "" });
let current, shown, started; // fiche ouverte, version affichée, départ du chrono

const fail = (e) => { $("#error").textContent = e?.message ?? e ?? ""; $("#error").hidden = !$("#error").textContent; };
const on = (sel, f) => $(sel).addEventListener("click", async () => { fail(); try { await f(); } catch (e) { fail(e); } });

async function refresh() {
  const { ready, downloading, decks } = await exopont.state();
  $("#setup").hidden = ready;
  $("#download").disabled = downloading;
  $("#add").disabled = !ready;
  if (!decks.some((d) => d.id === current)) current = decks[0]?.id;
  $("#empty").hidden = !ready || !!current;
  $("#deck").hidden = !ready || !current;
  $("#decks").replaceChildren(...decks.map((d) => {
    const b = el("button", d.name);
    b.append(el("small", d.running ? `En cours : ${d.done} sur ${d.total}` : d.done < d.total ? `En pause : ${d.done} sur ${d.total}` : "Prêt"));
    if (d.id === current) b.setAttribute("aria-current", "true");
    b.onclick = () => { current = d.id; started = null; fail(); refresh().catch(fail); };
    return b;
  }));
  if (ready && current) await show();
}

async function show() {
  const d = await exopont.open(current);
  $("#name").textContent = d.name;
  $("#status").hidden = !d.running && d.done === d.total;
  $("#status progress").max = d.total;
  $("#status progress").value = d.done;
  $("#toggle").textContent = d.running ? "Mettre en pause" : "Reprendre";
  $("#toggle").onclick = () => exopont[d.running ? "stop" : "resume"](d.id).catch(fail);
  if (d.running && started?.id !== d.id) started = { id: d.id, at: Date.now(), done: d.done };
  if (!d.running) started = null;
  const made = started ? d.done - started.done : 0;
  const minutes = made && Math.ceil(((Date.now() - started.at) / made) * (d.total - d.done) / 60000);
  $("#status span").textContent = !d.running ? `En pause à ${d.done} parties sur ${d.total}.`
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
  frame.srcdoc = d.html || "<style>:root{color-scheme:light dark}</style><p style='font:16px system-ui;padding:20px'>La première partie arrive…";
  if (!same) $("#exercises").replaceChildren();
  // Une réponse arrivée du téléphone remplace le bloc affiché, sauf si on est en train d'y écrire.
  $("#exercises").querySelectorAll("article").forEach((node, i) => {
    const e = d.exercises[i], area = $("textarea", node);
    if ((e.reponse ?? "") !== area.value && !e.correction && e.reponse && document.activeElement !== area) node.replaceWith(exercise(d.id, e));
  });
  const have = $("#exercises").querySelectorAll("article").length;
  if (!have) $("#exercises").replaceChildren(...(d.exercises.length ? [] : [el("p", "Les exercices apparaîtront ici dès que la première partie sera prête.")]));
  $("#exercises").append(...d.exercises.slice(have).map((e) => exercise(d.id, e)));
}

function exercise(id, e) {
  const node = $("#exercise").content.cloneNode(true).firstElementChild;
  const area = $("textarea", node), button = $(".correct", node), wait = $(".wait", node);
  $(".soft", node).textContent = e.titre;
  $("h3", node).textContent = e.enonce;
  area.value = e.reponse ?? "";
  if (e.correction) result(node, e.correction);
  $(".import", node).onclick = async () => { fail(); try { area.value = (await exopont.readAnswer()) ?? area.value; } catch (x) { fail(x); } };
  button.onclick = async () => {
    fail();
    button.disabled = true;
    wait.textContent = "Correction en cours, une à trois minutes…";
    try { result(node, await exopont.correct(id, e.part, e.index, area.value)); } catch (x) { fail(x); }
    button.disabled = false;
    wait.textContent = "";
  };
  return node;
}

let practising = false;
function bilan(d) {
  const box = $("#bilan");
  if (!d.bilan.some((r) => r.total)) return box.replaceChildren(el("p", "Le bilan apparaîtra quand des résultats arriveront de l'iPhone, ou quand un exercice aura été corrigé ici."));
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
      try { text = `${await exopont.practice(d.id)} nouvelles questions ajoutées. Renvoie le cours vers l'iPhone pour les faire.`; } catch (e) { fail(e); }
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

const added = async ({ id, errors }) => { if (id) current = id; await refresh(); if (errors.length) fail(errors.join("\n")); };
on("#add", async () => added(await exopont.pick()));
on("#wifi", async () => { const { url, qr } = await exopont.openTransfer(current); $("#qr").src = qr; $("#url").textContent = url; $("#transfer").showModal(); });
$("#done").onclick = () => $("#transfer").close();
$("#transfer").onclose = () => exopont.closeTransfer();
on("#phone", () => exopont.exportPhone(current));
on("#pdf", () => exopont.exportPDF(current));
on("#remove", async () => { if (await exopont.remove(current)) { shown = null; await refresh(); } });
on("#download", async () => {
  $("#download").disabled = true;
  $("#dl").hidden = false;
  try { await exopont.download(); } finally { $("#dl").hidden = true; await refresh(); }
});
exopont.onDownload((p) => { $("#dl").hidden = false; $("#dl progress").value = p; $("#dl span").textContent = p < 1 ? `${Math.floor(p * 100)} %` : "Vérification…"; });
exopont.onChange((id, error) => { refresh().then(() => error && fail(error)).catch(fail); });
for (const b of document.querySelectorAll("#tabs button")) b.onclick = () => {
  for (const o of document.querySelectorAll("#tabs button")) { o.setAttribute("aria-pressed", o === b); $("#" + o.dataset.tab).hidden = o !== b; }
};
addEventListener("dragover", (e) => { e.preventDefault(); document.body.classList.add("drag"); });
addEventListener("dragleave", (e) => { if (!e.relatedTarget) document.body.classList.remove("drag"); });
addEventListener("drop", (e) => { e.preventDefault(); document.body.classList.remove("drag"); fail(); if (!$("#add").disabled) exopont.drop([...e.dataTransfer.files]).then(added).catch(fail); });
refresh().catch(fail);
