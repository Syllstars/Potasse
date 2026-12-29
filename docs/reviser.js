// Cartes mémoire et quiz, partagés par la fenêtre du PC (ui/ui.js) et le téléphone (app.js).
const el = (tag, text = "", props = {}) => Object.assign(document.createElement(tag), { textContent: text }, typeof props === "string" ? { className: props } : props);
const lastByKey = (answers) => new Map([...answers].sort((a, b) => a.d.localeCompare(b.d)).map((a) => [`${a.t}${a.p}/${a.i}`, a]));

// Questions de tous les cours donnés. Ordre : jamais vues, puis ratées, puis réussies, mélangées si `mix`.
function questions(decks, t, mix = decks.length > 1) {
  const items = decks.flatMap(({ id, name, parts, answers }) => {
    const last = lastByKey(answers);
    return parts.flatMap((part, p) => part[t === "q" ? "quiz" : "cartes"].map((item, i) => {
      const a = last.get(`${t}${p}/${i}`);
      return { ...item, id, p, i, titre: decks.length > 1 ? name : part.titre, rank: !a ? 0 : a.ok ? 2 : 1, mix: mix ? Math.random() : 0 };
    }));
  });
  items.sort((a, b) => a.rank - b.rank || a.mix - b.mix);
  return decks.length > 1 ? items.slice(0, 20) : items;
}

// Déroule les questions dans `box`. t : "q" (quiz) ou "c" (cartes). record(id, réponse) enregistre, again() recommence.
function revise(box, decks, t, record, again) {
  const items = questions(decks, t);
  let at = 0, good = 0;
  const next = (ok) => { if (ok) good++; at++; step(); };
  const step = () => {
    box.scrollTop = 0;
    if (at < items.length) {
      box.replaceChildren(el("p", `${at + 1} sur ${items.length} · ${items[at].titre}`, { className: "soft" }));
      return (t === "q" ? question : card)(items[at]);
    }
    box.replaceChildren(el("p", items.length ? `Terminé : ${good} sur ${items.length}.` : "Rien ici pour l'instant.", { className: "box q" }));
    if (items.length) box.append(el("button", decks.length > 1 ? "Continuer avec d'autres questions" : "Recommencer", { className: "main", onclick: again }));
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
    const buttons = item.choix.map((c, k) => el("button", c, { onclick: () => {
      const ok = k === item.bonne;
      save(item, ok);
      buttons.forEach((b) => (b.disabled = true));
      buttons[item.bonne].classList.add("v");
      if (!ok) buttons[k].classList.add("f");
      const why = el("p", `${ok ? "Juste." : "Faux."} ${item.explication}`, { className: "box" });
      why.setAttribute("role", "status");
      box.append(why, el("button", "Suivant", { className: "main", onclick: () => next(ok) }));
    } }));
    box.append(...buttons);
  }
  step();
}
