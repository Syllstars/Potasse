// Cartes mémoire et quiz, partagés par la fenêtre du PC (ui/ui.js) et le téléphone (app.js).
const el = (tag, text = "", props = {}) => Object.assign(document.createElement(tag), { textContent: text }, typeof props === "string" ? { className: props } : props);
const OWL = new URL("icon-180.png", document.currentScript.src).href;
const lastByKey = (answers) => new Map([...answers].sort((a, b) => a.d.localeCompare(b.d)).map((a) => [`${a.t}${a.p}/${a.i}`, a]));

const LISTS = { q: "quiz", c: "cartes", e: "exercices" };

// Questions de tous les cours donnés. Ordre : jamais vues, puis ratées, puis réussies, mélangées s'il y a plusieurs cours.
function questions(decks, t) {
  return decks.flatMap(({ id, name, parts, answers }) => {
    const last = lastByKey(answers);
    return parts.flatMap((part, p) => part[LISTS[t]].map((item, i) => {
      const a = last.get(`${t}${p}/${i}`);
      return { ...item, id, p, i, titre: decks.length > 1 ? name : part.titre, rank: !a ? 0 : a.ok ? 2 : 1, mix: decks.length > 1 ? Math.random() : 0 };
    }));
  }).sort((a, b) => a.rank - b.rank || a.mix - b.mix);
}

// Les questions d'un quiz créé à la demande, dans son ordre. Celles d'un cours supprimé disparaissent.
function pick(decks, t, refs) {
  const all = new Map(questions(decks, t).map((q) => [`${q.id}/${q.p}/${q.i}`, q]));
  return refs.flatMap((r) => { const q = all.get(`${r.id}/${r.p}/${r.i}`); return q ? [{ ...q, w: r.w }] : []; });
}

// Déroule les questions dans `box`. t : "q" (quiz) ou "c" (cartes). record(id, réponse) enregistre, again() recommence, end(bonnes, total) à la fin.
function revise(box, items, t, record, again, end) {
  let at = 0, good = 0;
  const next = (ok) => { if (ok) good++; at++; step(); };
  const step = () => {
    box.scrollTop = 0;
    if (at < items.length) {
      const head = el("div", "", "at");
      head.append(el("progress", "", { max: items.length, value: at + 1 }), `${at + 1} sur ${items.length}`);
      box.replaceChildren(head, el("p", items[at].titre, "soft"));
      return (t === "q" ? question : card)(items[at]);
    }
    box.replaceChildren(items.length ? say(`Terminé : ${good} sur ${items.length}.`, good === items.length ? "Tout est juste, bravo !" : "Recommence pour revoir ce que tu as raté.") : el("p", "Rien ici pour l'instant.", "box"));
    if (items.length) { end?.(good, items.length); box.append(el("button", "Recommencer", { className: "main", onclick: again })); }
  };
  // La chouette donne le résultat.
  const say = (title, text) => {
    const node = el("div", "", { className: "say box", role: "status" }), words = el("div");
    words.append(el("b", title), el("span", text));
    node.append(el("img", "", { src: OWL, alt: "" }), words);
    return node;
  };
  const save = (item, ok) => record(item.id, { t, p: item.p, i: item.i, ok, d: new Date().toISOString() });

  function card(item) {
    const face = el("div", "", { className: "box" });
    face.append(el("p", item.question, { className: "q" }));
    const answer = (ok) => () => { save(item, ok); next(ok); };
    box.append(face, el("button", "Voir la réponse", { className: "main", onclick: (e) => {
      face.append(el("p", item.reponse));
      const two = el("div", "", { className: "two" });
      two.append(el("button", "À revoir", { onclick: answer(false) }), el("button", "Je savais", { onclick: answer(true) }));
      e.target.replaceWith(two);
    } }));
  }

  function question(item) {
    box.append(el("p", item.question, { className: "q" }));
    const buttons = item.choix.map((c, k) => { const b = el("button", "", { className: "choice", onclick: () => {
      const ok = k === item.bonne;
      save(item, ok);
      buttons.forEach((b) => (b.disabled = true));
      buttons[item.bonne].classList.add("v");
      if (!ok) buttons[k].classList.add("f");
      const go = el("button", at + 1 < items.length ? "Question suivante" : "Voir mon résultat", { className: "main", onclick: () => next(ok) });
      box.append(say(ok ? "Bien vu !" : "Pas tout à fait.", item.explication), go);
      go.scrollIntoView({ block: "nearest" });
    } }); b.append(el("b", "ABCDEF"[k]), el("span", c)); return b; });
    box.append(...buttons);
  }
  step();
}
