// Cartes mémoire et quiz, partagés par la fenêtre du PC (ui/ui.js) et le téléphone (app.js).
const el = (tag, text = "", props = {}) => Object.assign(document.createElement(tag), { textContent: text }, typeof props === "string" ? { className: props } : props);
const OWL = new URL("icon-180.png", document.currentScript.src).href;
const lastByKey = (answers) => new Map([...answers].sort((a, b) => a.d.localeCompare(b.d)).map((a) => [`${a.t}${a.p}/${a.i}`, a]));

// Un vrai ou faux (v) est une question de quiz à deux choix ; ses réponses sont enregistrées comme celles du quiz.
const LISTS = { q: "quiz", v: "quiz", c: "cartes", e: "exercices" };
const isTrueFalse = (item) => item.choix?.length === 2;

// Questions de tous les cours donnés. Ordre : jamais vues, puis ratées, puis réussies, mélangées s'il y a plusieurs cours.
function questions(decks, t) {
  return decks.flatMap(({ id, name, parts, answers }) => {
    const last = lastByKey(answers);
    return parts.flatMap((part, p) => part[LISTS[t]].flatMap((item, i) => {
      if ((t === "q" || t === "v") && isTrueFalse(item) !== (t === "v")) return [];
      const a = last.get(`${t === "v" ? "q" : t}${p}/${i}`);
      return { ...item, id, p, i, titre: decks.length > 1 ? name : part.titre, rank: !a ? 0 : a.ok ? 2 : 1, mix: decks.length > 1 ? Math.random() : 0 };
    }));
  }).sort((a, b) => a.rank - b.rank || a.mix - b.mix);
}

// Les questions d'un quiz créé à la demande, dans son ordre. Celles d'un cours supprimé disparaissent.
function pick(decks, t, refs) {
  const all = new Map(questions(decks, t).map((q) => [`${q.id}/${q.p}/${q.i}`, q]));
  return refs.flatMap((r) => { const q = all.get(`${r.id}/${r.p}/${r.i}`); return q ? [{ ...q, w: r.w }] : []; });
}

const plain = (s) => s.toLowerCase().replace(/œ/g, "oe").replace(/æ/g, "ae").normalize("NFD").replace(/[\u0300-\u036f]/g, "").replace(/[^a-z0-9α-ω]+/g, " ").trim();
const wordsOf = (s, whole) => (plain(s).replace(/^(les?|la|une?|des|du|l|d) (?=.)/, "").match(/\S+/g) ?? []).map((w) => (w.length > 3 && !whole ? w.replace(/[sx]$/, "") : w));

// Une seule faute de frappe : une lettre en trop, manquante, changée, ou deux lettres inversées.
function oneTypo(a, b) {
  if (a === b) return true;
  if (Math.min(a.length, b.length) < 5 || /\d/.test(a + b) || Math.abs(a.length - b.length) > 1) return false;
  let i = 0;
  while (a[i] === b[i]) i++;
  const rest = (n, m) => a.slice(i + n) === b.slice(i + m);
  return rest(1, 1) || rest(1, 0) || rest(0, 1) || (a[i] === b[i + 1] && a[i + 1] === b[i] && rest(2, 2));
}

// Ce qu'il faut écrire pour une carte : { ask, hint, answer, accept }. Une définition demande son mot ; une réponse longue, le mot qui manque.
function toWrite({ question, reponse }) {
  const term = /^Que veut dire « (.+) » \?$/.exec(question)?.[1];
  const hole = (text, avoid) => {
    const words = text.match(/[\p{L}\d]+/gu) ?? [], known = wordsOf(avoid);
    const best = words.reduce((a, b) => ((known.includes(wordsOf(b)[0]) ? 0 : b.length) > (known.includes(wordsOf(a)[0]) ? 0 : a.length) ? b : a), words[0] ?? text);
    return { answer: best, hint: text.replace(best, "_____"), accept: [best] };
  };
  const short = (text) => text.trim().split(/\s+/).length <= 4;
  if (!term) return { ask: question, ...(short(reponse) ? { hint: "", answer: reponse, accept: [reponse] } : hole(reponse, question)) };
  // La définition ne doit pas donner le mot.
  const names = wordsOf(term).filter((w) => w.length > 3), ask = reponse.replace(/[\p{L}\d]+/gu, (w) => (names.includes(wordsOf(w)[0]) ? "…" : w));
  if (!short(term.replace(/\(.*?\)/g, ""))) return { ask, ...hole(term, reponse) };
  const inside = /\((.+?)\)/.exec(term)?.[1], outside = term.replace(/\(.*?\)/g, " ").trim();
  return { ask, hint: "", answer: term, accept: [term, outside, inside, ...outside.split(/ ou | \/ |, /)].filter((x) => x?.trim()) };
}

// true, "faute" (accepté, avec l'orthographe à montrer) ou false. `others` : les autres mots du cours, qui ne sont pas des fautes de frappe.
function check(text, accept, others = []) {
  const typed = wordsOf(text), same = (a, b) => a.length === b.length && a.every((w, i) => w === b[i]);
  if (!typed.length) return false;
  if (accept.some((a) => same(typed, wordsOf(a)) || typed.join("") === wordsOf(a).join(""))) return true;
  if (others.some((o) => same(typed, wordsOf(o)))) return false;
  const raw = wordsOf(text, true);
  return accept.some((a) => { const w = wordsOf(a), full = wordsOf(a, true); return w.length === typed.length && w.every((x, i) => oneTypo(typed[i], x) || oneTypo(raw[i], full[i])); }) && "faute";
}

// Déroule les questions dans `box`. t : "q" (quiz), "v" (vrai ou faux) ou "c" (cartes). record(id, réponse) enregistre, again() recommence, end(bonnes, total) à la fin.
function revise(box, items, t, record, again, end) {
  let at = 0, good = 0;
  const queue = [...items]; // une carte ratée revient une fois à la fin, sans changer le résultat
  const next = (ok) => { if (ok && at < items.length) good++; at++; step(); };
  const step = () => {
    box.scrollTop = 0;
    if (at < queue.length) {
      const head = el("div", "", "at"), first = at < items.length;
      head.append(el("progress", "", { max: queue.length, value: at + 1 }), first ? `${at + 1} sur ${items.length}` : `Encore ${queue.length - at}`);
      box.replaceChildren(head, el("p", (first ? "" : "À revoir · ") + queue[at].titre, "soft"));
      return (t === "c" ? card : question)(queue[at]);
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
  const save = (item, ok) => record(item.id, { t: t === "v" ? "q" : t, p: item.p, i: item.i, ok, d: new Date().toISOString() });

  function card(item) {
    const { ask, hint, answer, accept } = toWrite(item), first = at < items.length;
    const form = el("form"), field = el("input", "", { autocomplete: "off", autocapitalize: "off", spellcheck: false, enterKeyHint: "done", placeholder: hint ? "Le mot qui manque" : "Ta réponse" });
    field.setAttribute("aria-label", field.placeholder);
    field.setAttribute("autocorrect", "off"); // sinon l'iPhone écrit la réponse à la place de l'étudiant
    const show = (ok) => {
      if (first) { save(item, !!ok); if (!ok) queue.push(item); }
      field.disabled = true;
      field.className = ok ? "v" : "f";
      const go = el("button", at + 1 < queue.length ? "Carte suivante" : "Voir mon résultat", { className: "main", onclick: () => next(ok) });
      form.replaceWith(field, say(ok === "faute" ? "Bien vu, à une lettre près." : ok ? "Bien vu !" : "Pas tout à fait.", ok === true ? (hint ? item.reponse : answer) : `La réponse : ${answer}.${!ok && first ? " Cette carte reviendra à la fin." : ""}`), go);
      go.focus();
      go.scrollIntoView({ block: "nearest" });
    };
    const others = items.map((i) => toWrite(i).answer).filter((a) => a !== answer);
    form.onsubmit = (e) => { e.preventDefault(); if (field.value.trim()) show(check(field.value, accept, others)); };
    form.append(field, el("button", "Vérifier", "main"), el("button", "Je ne sais pas", { type: "button", onclick: () => show(false) }));
    box.append(el("p", ask, "q"), ...(hint ? [el("p", hint, "hint")] : []), form);
    field.focus();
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
      box.append(say(ok ? "Bien vu !" : "Pas tout à fait.", !isTrueFalse(item) ? item.explication : item.bonne ? `C'est faux. La phrase juste : ${item.explication}` : "Cette phrase est vraie."), go);
      go.scrollIntoView({ block: "nearest" });
    } }); b.append(...(isTrueFalse(item) ? [] : [el("b", "ABCDEF"[k])]), el("span", c)); return b; });
    if (isTrueFalse(item)) { const two = el("div", "", "two"); two.append(...buttons); box.append(two); } else box.append(...buttons);
  }
  step();
}
