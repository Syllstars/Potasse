// Cartes mémoire et quiz, partagés par la fenêtre du PC (ui/ui.js) et le téléphone (app.js).
const el = (tag, text = "", props = {}) => Object.assign(document.createElement(tag), { textContent: text }, typeof props === "string" ? { className: props } : props);
// Une page de cours affichée dans un cadre : sans cette adresse de base, un clic sur une partie du sommaire charge l'application dans le cadre.
const framed = (html) => html.replace("<meta charset", '<base href="about:srcdoc"><meta charset');
const OWL = new URL("icon-180.png", document.currentScript.src).href;
const lastByKey = (answers) => new Map([...answers].sort((a, b) => a.d.localeCompare(b.d)).map((a) => [`${a.t}${a.p}/${a.i}`, a]));

// Les vrai ou faux (v) et les phrases à corriger (x) sont rangés avec les questions de quiz, et leurs réponses enregistrées comme celles du quiz.
const LISTS = { q: "quiz", v: "quiz", x: "quiz", c: "cartes", e: "exercices" };
const typeOf = (item) => (item.genre === "erreur" ? "x" : item.choix?.length === 2 ? "v" : "q");
const saved = (t) => (LISTS[t] === "quiz" ? "q" : t);

// Questions de tous les cours donnés. Ordre : jamais vues, puis ratées, puis réussies, mélangées s'il y a plusieurs cours.
function questions(decks, t) {
  return decks.flatMap(({ id, name, parts, answers }) => {
    const last = lastByKey(answers);
    return parts.flatMap((part, p) => part[LISTS[t]].flatMap((item, i) => {
      if (LISTS[t] === "quiz" && typeOf(item) !== t) return [];
      const a = last.get(`${saved(t)}${p}/${i}`);
      if (item.retire || a?.non) return []; // signalée comme fausse, ici ou sur l'autre appareil
      return { ...item, t, id, p, i, lieu: part.lieu, titre: decks.length > 1 ? name : part.titre, rank: !a ? 0 : a.ok ? 2 : 1, mix: decks.length > 1 ? Math.random() : 0 };
    }));
  }).sort((a, b) => a.rank - b.rank || a.mix - b.mix);
}

// « 3 déjà créés · 12 questions », ou qu'il n'y a encore rien.
const plural = (n, word) => `${n} ${word}${n > 1 ? "s" : ""}`;
const inStock = (sets, n, word, hint) => (sets || n ? [sets && `${sets} déjà créé${sets > 1 ? "s" : ""}`, plural(n, word)].filter(Boolean).join(" · ") : `Aucun pour l'instant. ${hint}`);

// Les questions d'un quiz créé à la demande, dans son ordre. Celles d'un cours supprimé disparaissent.
function pick(decks, t, refs) {
  const all = new Map(questions(decks, t).map((q) => [`${q.id}/${q.p}/${q.i}`, q]));
  return refs.flatMap((r) => { const q = all.get(`${r.id}/${r.p}/${r.i}`); return q ? [{ ...q, w: r.w }] : []; });
}

// Révision du jour : dix questions de tous les genres. D'abord les ratées, puis celles à revoir (1, 3, 7, 14 puis 30 jours
// après les bonnes réponses de suite), puis les nouvelles, et enfin les plus anciennes.
function daily(decks, now = Date.now()) {
  const history = new Map();
  for (const { id, answers } of decks) for (const a of [...answers].sort((a, b) => a.d.localeCompare(b.d))) {
    const key = `${id}${a.t}${a.p}/${a.i}`, before = history.get(key);
    history.set(key, { row: a.ok ? (before?.row ?? 0) + 1 : 0, at: Date.parse(a.d) });
  }
  const mix = (list) => list.map((item) => ({ item, r: Math.random() })).sort((a, b) => a.r - b.r).map(({ item }) => item);
  const all = mix(["c", "q", "v", "x"].flatMap((t) => questions(decks, t))).map((item) => {
    const h = history.get(`${item.id}${saved(item.t)}${item.p}/${item.i}`);
    const due = h && now - h.at >= [1, 3, 7, 14, 30][Math.min(h.row, 5) - 1] * 864e5;
    return { item, order: !h ? 2 : !h.row ? 0 : due ? 1 : 3, at: h?.at ?? 0 };
  });
  return mix(all.sort((a, b) => a.order - b.order || a.at - b.at).slice(0, 10).map(({ item }) => item));
}
// Retient sur cet appareil que la révision du jour est faite.
const today = () => new Date().toLocaleDateString("fr");
const doneToday = (scope) => localStorage.getItem("jour " + scope) === today();
const markToday = (scope) => localStorage.setItem("jour " + scope, today());

// « Signaler » : la question disparaît des entraînements et du bilan. Toucher deux fois pour confirmer.
// Petits mots qui ne sont jamais l'erreur. « et », « ou » et les négations changent le sens : ils restent. Même liste que lib/ai.js.
const SMALL = /^(les?|la|une?|des?|du|aux?|à|en|ces?|cet|cette|se|son|sa|ses|leurs?|que|qui|dont)[.,;:!?]*$/i;
function report(item, record, done) {
  return el("button", "Signaler une erreur", { type: "button", className: "report", onclick: (e) => {
    if (!e.target.dataset.sure) { e.target.dataset.sure = 1; e.target.textContent = "Cette question est fausse ou mal posée : la retirer ?"; return; }
    record(item.id, { t: saved(item.t), p: item.p, i: item.i, non: true, d: new Date().toISOString() });
    done();
  } });
}

// Le passage du cours d'où vient la question : on comprend sans quitter l'entraînement.
function why({ extrait, lieu }) {
  if (!extrait) return [];
  const node = el("div", "", "why");
  node.append(el("b", lieu ? `Dans ton cours, ${lieu}` : "Dans ton cours"), el("p", `«\u00a0${extrait}\u00a0»`));
  return [node];
}

// Écrit les résultats sur les cartes mentales : au centre toute la partie, sur chaque idée les questions qui y sont reliées.
// La dernière réponse à chaque question compte, comme dans le bilan. Une idée sans réponse n'a pas de pastille.
function withScores(html, { parts, answers }) {
  const last = lastByKey(answers);
  return html.replace(/(<g data-b="(\d+)\/(\d*)"[^>]*>)<\/g>/g, (none, open, p, b) => {
    let good = 0, all = 0;
    for (const [t, key] of [["q", "quiz"], ["c", "cartes"], ["e", "exercices"]]) parts[p]?.[key].forEach((x, i) => {
      const a = last.get(`${t}${p}/${i}`), ok = t !== "e" ? a?.ok : x.correction ? x.correction.note >= x.correction.sur * 0.8 : undefined;
      if (x.retire || a?.non || ok === undefined || (b && x.idee !== +b)) return;
      all++;
      if (ok) good++;
    });
    if (!all) return none;
    const [sign, color] = good / all >= 0.8 ? ["✓", "#1b6e3c"] : good / all >= 0.5 ? ["~", "#8a5a00"] : ["✗", "#a8322a"], text = `${sign} ${good}/${all}`, w = text.length * 7 + 12;
    return `${open}<rect x="${-w / 2}" y="-9" width="${w}" height="18" rx="9" fill="${color}" stroke="#fff" stroke-width="1.5"/><text y="4.5" font-size="12" font-weight="700" fill="#fff">${text}</text></g>`;
  });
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

// Déroule dans `box` les questions données par questions(), pick() ou daily(). record(id, réponse) enregistre, again() recommence, end(bonnes, total) à la fin.
function revise(box, items, record, again, end) {
  let at = 0, good = 0, dropped = 0;
  const queue = [...items]; // une carte ratée revient une fois à la fin, sans changer le résultat
  const next = (ok) => { if (ok && at < items.length) good++; at++; step(); };
  const drop = () => { // signalée : ni juste ni fausse, et elle ne revient pas
    const item = queue[at];
    for (let k = queue.length - 1; k > at; k--) if (queue[k] === item) queue.splice(k, 1);
    dropped++;
    at++;
    step();
  };
  const step = () => {
    box.scrollTop = 0;
    if (at < queue.length) {
      const head = el("div", "", "at"), first = at < items.length;
      head.append(el("progress", "", { max: queue.length, value: at + 1 }), first ? `${at + 1} sur ${items.length}` : `Encore ${queue.length - at}`);
      box.replaceChildren(head, el("p", (first ? "" : "À revoir · ") + queue[at].titre, "soft"));
      return ({ c: card, x: mistake }[queue[at].t] ?? question)(queue[at]);
    }
    const total = items.length - dropped;
    box.replaceChildren(items.length ? say(`Terminé : ${good} sur ${total}.`, good === total ? "Tout est juste, bravo !" : "Recommence pour revoir ce que tu as raté.") : el("p", "Rien ici pour l'instant.", "box"));
    if (total) end?.(good, total);
    if (items.length) { box.append(el("button", "Recommencer", { className: "main", onclick: again })); }
  };
  // La chouette donne le résultat.
  const say = (title, text) => {
    const node = el("div", "", { className: "say box", role: "status" }), words = el("div");
    words.append(el("b", title), el("span", text));
    node.append(el("img", "", { src: OWL, alt: "" }), words);
    return node;
  };
  const save = (item, ok) => record(item.id, { t: saved(item.t), p: item.p, i: item.i, ok, d: new Date().toISOString() });

  // Champ de réponse à écrire. judge(texte ou null) renvoie { ok, title, text } après « Vérifier » ou « Je ne sais pas ».
  function write(item, placeholder, judge) {
    const form = el("form"), field = el("input", "", { autocomplete: "off", autocapitalize: "off", spellcheck: false, enterKeyHint: "done", placeholder }), first = at < items.length;
    field.setAttribute("aria-label", placeholder);
    field.setAttribute("autocorrect", "off"); // sinon l'iPhone écrit la réponse à la place de l'étudiant
    const show = (typed) => {
      const { ok, title, text } = judge(typed);
      if (first) { save(item, !!ok); if (!ok) queue.push(item); }
      field.disabled = true;
      field.className = ok ? "v" : "f";
      const go = el("button", at + 1 < queue.length ? "Suivant" : "Voir mon résultat", { className: "main", onclick: () => next(ok) });
      form.replaceWith(field, say(title ?? (ok === "faute" ? "Bien vu, à une lettre près." : ok ? "Bien vu !" : "Pas tout à fait."), text + (!ok && first ? " Cette question reviendra à la fin." : "")), ...why(item), go, report(item, record, drop));
      go.focus();
      go.scrollIntoView({ block: "nearest" });
    };
    form.onsubmit = (e) => { e.preventDefault(); if (field.value.trim()) show(field.value); };
    form.append(field, el("button", "Vérifier", "main"), el("button", "Je ne sais pas", { type: "button", onclick: () => show(null) }));
    return { form, field };
  }

  // Trouver l'erreur : toucher le mot faux, puis écrire le bon.
  function mistake(item) {
    const [wrong, right] = item.choix, from = item.debut, to = from + wrong.length, sentence = el("p", "", "q words");
    let chosen;
    const tokens = [...item.question.matchAll(/\S+/g)].map((m) => ({ m, bad: m.index < to && m.index + m[0].length > from, small: SMALL.test(m[0]) }));
    const all = tokens.every((w) => !w.bad || w.small); // « un » à la place de « deux » : tous les mots se touchent, pour ne rien montrer
    const words = tokens.map(({ m, bad, small }) => ({ bad, node: small && !all ? el("span", m[0]) : el("button", m[0], { type: "button", onclick: (e) => {
      chosen = words.find((w) => w.node === e.target);
      for (const w of words) w.node.setAttribute("aria-pressed", w === chosen);
      form.hidden = false;
      field.placeholder = `À la place de « ${m[0].replace(/[.,;:!?]+$/, "")} »`;
      field.setAttribute("aria-label", field.placeholder);
      field.focus();
    } }) }));
    sentence.append(...words.flatMap((w) => [w.node, " "]));
    const { form, field } = write(item, "Le bon mot", (typed) => {
      for (const w of words) { w.node.disabled = true; if (w.bad) w.node.classList.add("f"); }
      const found = !!chosen?.bad, ok = found && typed !== null && check(typed, [right], [wrong]);
      return { ok, title: found && !ok ? "Bon endroit, mais pas le bon mot." : undefined, text: `La phrase juste : ${item.explication}` };
    });
    form.hidden = true;
    const skip = el("button", "Je ne sais pas", { onclick: () => { skip.remove(); form.hidden = false; form.lastChild.click(); } });
    new MutationObserver(() => form.hidden || skip.remove()).observe(form, { attributes: true });
    box.append(el("p", "Un mot est faux dans cette phrase. Touche-le, puis écris le bon.", "soft"), sentence, form, skip);
  }

  function card(item) {
    const { ask, hint, answer, accept } = toWrite(item);
    const others = items.filter((i) => i.t === "c").map((i) => toWrite(i).answer).filter((a) => a !== answer);
    const { form, field } = write(item, hint ? "Le mot qui manque" : "Ta réponse", (typed) => {
      const ok = typed !== null && check(typed, accept, others);
      return { ok, text: ok === true ? (hint ? item.reponse : answer) : `La réponse : ${answer}.` };
    });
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
      const go = el("button", at + 1 < queue.length ? "Question suivante" : "Voir mon résultat", { className: "main", onclick: () => next(ok) });
      box.append(say(ok ? "Bien vu !" : "Pas tout à fait.", !(item.t === "v") ? item.explication : item.bonne ? `C'est faux. La phrase juste : ${item.explication}` : "Cette phrase est vraie."), ...why(item), go, report(item, record, drop));
      go.scrollIntoView({ block: "nearest" });
    } }); b.append(...((item.t === "v") ? [] : [el("b", "ABCDEF"[k])]), el("span", c)); return b; });
    if ((item.t === "v")) { const two = el("div", "", "two"); two.append(...buttons); box.append(two); } else box.append(...buttons);
  }
  step();
}
