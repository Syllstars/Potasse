// Cartes mémoire et quiz, partagés par la fenêtre du PC (ui/ui.js) et le téléphone (app.js).
const el = (tag, text = "", props = {}) => Object.assign(document.createElement(tag), { textContent: text }, typeof props === "string" ? { className: props } : props);
// Une page de cours affichée dans un cadre : sans cette adresse de base, un clic sur une partie du sommaire charge l'application dans le cadre.
// `size` : taille du texte choisie sur le téléphone, 1 = normale.
const framed = (html, size = 1) => html.replace("<meta charset", '<base href="about:srcdoc"><meta charset') + tintStyle(true) + (size === 1 ? "" : `<style>html{font-size:${size * 100}%}body{font-size:1.0625rem}</style>`);

// Couleur de Potasse, retenue sur chaque appareil. `mark` : la même, assez foncée pour du texte. Le jaune est dans les feuilles de style.
const TINTS = {
  jaune: { accent: "#ffd23f" },
  bleu: { accent: "#8ec9ff", onaccent: "#0c2740", mark: "#1a5c94", bg: "#f4f8fc", side: "#e6eff7", line: "#cddbe8" },
  vert: { accent: "#9bdc8a", onaccent: "#12300c", mark: "#2f6b1f", bg: "#f6faf3", side: "#e8f1e2", line: "#d2dfc9" },
  rose: { accent: "#ffb0c8", onaccent: "#43121f", mark: "#a02d57", bg: "#fdf6f8", side: "#f7e8ed", line: "#ead3da" },
  violet: { accent: "#c9b8ff", onaccent: "#231548", mark: "#5f45b0", bg: "#f8f6fd", side: "#ece7f8", line: "#d9d1eb" },
};
const tint = () => (Object.hasOwn(TINTS, localStorage.getItem("couleur") ?? "") ? localStorage.getItem("couleur") : "jaune");
// `page` : pour une page de cours, où --accent est la couleur du texte.
function tintStyle(page) {
  const t = TINTS[tint()];
  if (!t.mark) return "";
  return `<style>:root{${page ? "" : `--accent:${t.accent};--onaccent:${t.onaccent}`}}@media(prefers-color-scheme:light){:root{--bg:${t.bg};--side:${t.side};--line:${t.line};--${page ? "accent" : "mark"}:${t.mark}}}@media(prefers-color-scheme:dark){:root{--${page ? "accent" : "mark"}:${t.accent}}}</style>`;
}
function applyTint() {
  document.querySelector("#tint-style")?.remove();
  document.head.append(el("style", tintStyle().replace(/<\/?style>/g, ""), { id: "tint-style" }));
  document.querySelector("meta[name=theme-color]")?.setAttribute("content", TINTS[tint()].accent);
}
function tints(changed = () => {}) {
  const box = el("div", "", "tints");
  box.setAttribute("role", "radiogroup");
  box.setAttribute("aria-label", "Couleur");
  box.append(...Object.entries(TINTS).map(([name, { accent }]) => {
    const line = el("label"), dot = el("span");
    dot.style.background = accent;
    line.append(el("input", "", { type: "radio", name: "tint", checked: name === tint(), onchange: () => { localStorage.setItem("couleur", name); applyTint(); changed(); } }), dot, name[0].toUpperCase() + name.slice(1));
    return line;
  }));
  return box;
}
if (typeof document !== "undefined" && document.head) applyTint();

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
      return { ...item, t, id, p, i, lieu: part.lieu, doc: name, titre: decks.length > 1 ? name : part.titre, rank: !a ? 0 : a.ok ? 2 : 1, mix: decks.length > 1 ? Math.random() : 0 };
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

// Les réponses à chaque question, de la plus ancienne à la plus récente.
function historyOf(decks) {
  const history = new Map();
  for (const { id, answers } of decks) for (const a of [...answers].sort((a, b) => a.d.localeCompare(b.d))) {
    if (a.t === "e" || a.non) continue;
    const key = `${id}${a.t}${a.p}/${a.i}`;
    history.set(key, [...(history.get(key) ?? []), a]);
  }
  return history;
}
const keyOf = (item) => `${item.id}${saved(item.t)}${item.p}/${item.i}`;

// Avancement : `good` acquis (réussi, et pas raté juste avant), `again` à revoir (réussi une fois après une erreur), `bad` raté. Le reste n'est pas travaillé.
function progress(decks) {
  const history = historyOf(decks), sum = { good: 0, again: 0, bad: 0, all: 0 };
  for (const item of ["c", "q", "v", "x"].flatMap((t) => questions(decks, t))) {
    const [last, before] = (history.get(keyOf(item)) ?? []).slice(-2).reverse();
    sum.all++;
    if (last) sum[!last.ok ? "bad" : before && !before.ok ? "again" : "good"]++;
  }
  // Un exercice écrit ne compte qu'une fois corrigé par l'IA.
  for (const { correction: c } of questions(decks, "e")) if (c) { sum.all++; sum[c.note >= c.sur * 0.8 ? "good" : c.note >= c.sur * 0.5 ? "again" : "bad"]++; }
  return sum;
}
const progressText = ({ good, again, bad, all }) => (good + again + bad ? `${Math.round((good / all) * 100)} % acquis${again + bad ? `, ${again + bad} à revoir` : ""}` : "Pas encore travaillé");

// Série de jours : un jour compte dès qu'on a répondu à une question. `n` jours de suite, `done` aujourd'hui, `week` du lundi au dimanche.
// ponytail: compte les réponses gardées sur cet appareil ; supprimer un cours enlève ses jours.
function streak(decks, now = new Date()) {
  const day = (d) => new Date(d).toLocaleDateString("sv"), ago = (n) => day(new Date(now.getFullYear(), now.getMonth(), now.getDate() - n, 12));
  const days = new Set(decks.flatMap(({ answers, parts }) => [...answers.filter((a) => !a.non).map((a) => a.d), ...parts.flatMap((p) => p.exercices.map((x) => x.date).filter(Boolean))]).map(day));
  const done = days.has(ago(0)), monday = (now.getDay() + 6) % 7;
  let n = done ? 1 : 0;
  while (days.has(ago(done ? n : n + 1))) n++;
  return { n, done, week: Array.from({ length: 7 }, (_, i) => days.has(ago(monday - i))) };
}

// Dessins. Les couleurs et tailles sont dans le dessin : la feuille de style du PC change tous les <svg>.
const svg = (box, size, inside, label = "") => { const node = el("span", "", "pic"); node.innerHTML = `<svg viewBox="0 0 ${box} ${box}" style="display:block;width:${size}px;height:${size}px;stroke:none;stroke-linecap:butt" ${label ? `role="img" aria-label="${label}"` : 'aria-hidden="true"'}>${inside}</svg>`; return node; };
const flame = (on, size) => svg(24, size, `<path d="M12 2c1 4 6 6 6 12a6 6 0 0 1-12 0c0-3 2-4 2-7 2 1 3 2 3 4 1-2 2-5 1-9Z" fill="${on ? "#ff7a1a" : "var(--line)"}"/>${on ? '<path d="M12 12c1 2 3 3 3 5a3 3 0 0 1-6 0c0-2 2-3 3-5Z" fill="#ffd23f"/>' : ""}`);
function ring(sum, size) {
  const around = 2 * Math.PI * 15, circle = (color, dash = "", at = 0) => `<circle cx="20" cy="20" r="15" transform="rotate(-90 20 20)" fill="none" stroke="${color}" stroke-width="6" ${dash && `stroke-dasharray="${dash} ${around}" stroke-dashoffset="${-at}"`}/>`;
  let at = 0;
  const arcs = [["good", "#2f8f55"], ["again", "#e39b1c"], ["bad", "#c4483f"]].map(([k, color]) => { const long = sum.all ? (sum[k] / sum.all) * around : 0, arc = long ? circle(color, long, at) : ""; at += long; return arc; });
  return svg(40, size, circle("var(--line)") + arcs.join("") + `<text x="20" y="23.500" text-anchor="middle" font-size="9.500" font-weight="700" fill="var(--ink)">${sum.all ? Math.round((sum.good / sum.all) * 100) : 0}%</text>`);
}
// La chouette : « bravo », « normal » ou « courage ».
function owl(mood, size = 72) {
  const eye = (x) => mood === "bravo" ? `<path d="M${x - 9} 82q9-13 18 0" fill="none" stroke="#1a1d26" stroke-width="5" stroke-linecap="round"/>`
    : mood === "courage" ? `<circle cx="${x + (x < 90 ? 2 : -2)}" cy="83" r="8" fill="#1a1d26"/><circle cx="${x + (x < 90 ? 5 : 1)}" cy="80" r="2.600" fill="#fff"/><path d="M${x - 18} ${x < 90 ? 74 : 66}Q${x} 58 ${x + 18} ${x < 90 ? 66 : 74}A18 18 0 0 0 ${x - 18} ${x < 90 ? 74 : 66}Z" fill="#6d3f2a"/>`
    : `<circle cx="${x + (x < 90 ? 3 : -3)}" cy="80" r="8" fill="#1a1d26"/><circle cx="${x + (x < 90 ? 6 : 0)}" cy="77" r="2.600" fill="#fff"/>`;
  const wings = { bravo: '<path d="M44 96Q14 84 18 48Q38 62 48 80ZM136 96Q166 84 162 48Q142 62 132 80Z" fill="#5a3222"/>', courage: '<path d="M134 104Q158 96 160 70Q142 76 130 92Z" fill="#5a3222"/>' }[mood] ?? "";
  const stars = mood === "bravo" ? [[26, 28, 7], [152, 30, 8], [90, 18, 6]].map(([x, y, r]) => `<path fill="#fff" d="M${x} ${y - r}l${r * 0.3} ${r * 0.7} ${r * 0.7} ${r * 0.3}-${r * 0.7} ${r * 0.3}-${r * 0.3} ${r * 0.7}-${r * 0.3}-${r * 0.7}-${r * 0.7}-${r * 0.3} ${r * 0.7}-${r * 0.3}Z"/>`).join("") : "";
  const rims = (fill) => `<g fill="${fill}" stroke="#1a1d26" stroke-width="7"><circle cx="69" cy="80" r="22"/><circle cx="111" cy="80" r="22"/></g>`;
  return svg(180, size, `<rect width="180" height="180" rx="42" fill="#ffd23f"/>${stars}${wings}<path d="M41 34L66 48H114L139 34V104Q139 150 90 150Q41 150 41 104Z" fill="#6d3f2a"/><ellipse cx="90" cy="122" rx="28" ry="19" fill="#d79f66"/>${rims("#fff")}${eye(69)}${eye(111)}${mood === "courage" ? rims("none") : ""}<path d="M82 96H98L90 109Z" fill="#ff8a1f"/>${mood === "courage" ? '<path d="M80 126q10 7 20 0" fill="none" stroke="#6d3f2a" stroke-width="4" stroke-linecap="round"/>' : ""}`);
}
// La série de jours, en haut de l'accueil.
function streakBox(decks) {
  const { n, done, week } = streak(decks), box = el("div", "", "streak box"), words = el("div"), days = el("div", "", "days");
  days.setAttribute("aria-hidden", "true");
  days.append(...week.map((on, i) => { const d = el("span"); d.append(flame(on, 22), "LMMJVSD"[i]); return d; }));
  words.append(el("b", n ? (n > 1 ? `${n} jours d'affilée` : "1 jour de révision") : "Commence ta série"), el("small", done ? "C'est fait pour aujourd'hui, bravo\u00a0!" : n ? `Réponds à une question aujourd'hui pour passer à ${n + 1}.` : "Réponds à une question aujourd'hui pour allumer la flamme."), days);
  box.append(flame(n > 0, 50), words);
  return box;
}

// Entraînements reçus ou créés depuis au moins trois jours, et jamais commencés. `sets` : { id, since, refs: questions, fait }.
const ignored = () => { try { return JSON.parse(localStorage.getItem("ignores")) ?? []; } catch { return []; } };
function late(sets, decks, now = Date.now()) {
  const done = new Map(decks.map((d) => [d.id, lastByKey(d.answers)])), skip = ignored();
  return sets.filter((s) => !s.fait && !skip.includes(s.id) && now - Date.parse(s.since) >= 3 * 864e5
    && s.refs.some((r) => done.has(r.id)) && !s.refs.some(({ id, p, i }) => ["q", "e"].some((t) => done.get(id)?.has(`${t}${p}/${i}`))))
    .sort((a, b) => a.since.localeCompare(b.since));
}
// Le message à l'ouverture, avec les plus anciens d'abord. `where` : le cours ou le dossier ; `redo` : réaffiche l'écran.
function lateBox(list, where, open, redo, now = Date.now()) {
  const box = el("div", "", "box late"), n = list.length;
  box.append(el("b", n > 1 ? `${n} entraînements t'attendent` : "Un entraînement t'attend"), ...list.slice(0, 3).map((s) => {
    const b = el("button", `${s.name} · ${where(s)}`, { onclick: () => open(s) });
    b.append(el("small", `Pas encore fait, là depuis ${Math.floor((now - Date.parse(s.since)) / 864e5)} jours`));
    return b;
  }), el("button", n > 1 ? "Ne plus me rappeler ceux-là" : "Ne plus me le rappeler", { className: "quiet", onclick: () => { localStorage.setItem("ignores", JSON.stringify([...ignored(), ...list.map((s) => s.id)])); redo(); } }));
  return box;
}

// Entraînement interrompu : ses questions et l'endroit où on en était, gardés sur cet appareil.
const paused = (key) => { try { const s = JSON.parse(localStorage.getItem("suite " + key)); return s && (!key.startsWith("jour ") || s.day === today()) ? s : null; } catch { return null; } };
const pausedText = (key) => { const s = paused(key); return s ? ` · commencé, question ${Math.min(s.at + 1, s.items.length)} sur ${s.items.length}` : ""; };

// Révision du jour : dix questions de tous les genres. D'abord les ratées, puis celles à revoir (1, 3, 7, 14 puis 30 jours
// après les bonnes réponses de suite), puis les nouvelles, et enfin les plus anciennes.
function daily(decks, now = Date.now()) {
  const history = historyOf(decks);
  const mix = (list) => list.map((item) => ({ item, r: Math.random() })).sort((a, b) => a.r - b.r).map(({ item }) => item);
  const all = mix(["c", "q", "v", "x"].flatMap((t) => questions(decks, t))).map((item) => {
    const past = history.get(keyOf(item)), h = past && { row: past.length - 1 - past.findLastIndex((a) => !a.ok), at: Date.parse(past.at(-1).d) };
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
// Ce que l'élève lit après sa réponse à un quiz ou à un vrai ou faux : pourquoi la sienne est fausse, puis la bonne.
function verdict({ t, choix, bonne, explication, pourquoi, question }, k) {
  const wrong = k !== bonne;
  if (t !== "v") return (wrong ? `Tu as choisi « ${choix[k]} », mais la bonne réponse est « ${choix[bonne]} ». ` : "") + explication;
  if (!bonne) return wrong ? "Tu as répondu « Faux », mais cette phrase est vraie : ton cours le dit." : "Cette phrase est vraie.";
  return `${wrong ? "Tu as répondu « Vrai », mais cette phrase est fausse." : "Cette phrase est fausse."} ${pourquoi || changed(question, explication)} La phrase juste : ${explication}`;
}
// Sans explication de l'IA (questions déjà créées) : les mots qui changent entre la phrase fausse et la phrase juste.
function changed(wrong, right) {
  const a = wrong.split(/\s+/), b = right.split(/\s+/);
  while (a.length && a[0] === b[0]) { a.shift(); b.shift(); }
  while (a.length && a.at(-1) === b.at(-1)) { a.pop(); b.pop(); }
  const clean = (w) => w.join(" ").replace(/[.,;:!?]+$/, "");
  return a.length && b.length && a.length + b.length < 13 ? `Elle dit « ${clean(a)} », alors que le cours dit « ${clean(b)} ».` : "";
}

function why({ extrait, lieu, doc }) {
  lieu = [doc && `« ${doc} »`, lieu].filter(Boolean).join(", ");
  if (!extrait && !lieu) return [];
  const node = el("div", "", "why");
  node.append(el("b", lieu ? `Dans ton cours, ${lieu}` : "Dans ton cours"), ...(extrait ? [el("p", `«\u00a0${extrait}\u00a0»`)] : []));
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
// `key` : nom sous lequel garder l'avancement ; `decks` : les cours où retrouver les questions d'un entraînement interrompu.
function revise(box, items, record, again, end, key, decks) {
  let at = 0, good = 0, resumed = false;
  items = [...items];
  let queue = [...items]; // une carte ratée revient une fois à la fin, sans changer le résultat
  const before = key && paused(key);
  if (before) {
    const all = new Map(["c", "q", "v", "x", "e"].flatMap((t) => questions(decks, t)).map((x) => [keyOf(x), x])), list = before.items.map((k) => all.get(k));
    // Une question disparue entre-temps : l'entraînement recommence, plutôt que de se décaler.
    if (list.every(Boolean)) { items = list; queue = before.queue.map((n) => items[n]); ({ at, good } = before); resumed = true; }
  }
  const forget = () => key && localStorage.removeItem("suite " + key);
  const keep = () => key && localStorage.setItem("suite " + key, JSON.stringify({ items: items.map(keyOf), queue: queue.map((x) => items.indexOf(x)), at, good, day: today() }));
  const next = (ok) => { if (ok && at < items.length) good++; at++; step(); };
  const drop = () => { // signalée : ni juste ni fausse, et elle ne revient pas
    const item = queue[at];
    at -= queue.slice(0, at).filter((x) => x === item).length;
    items = items.filter((x) => x !== item);
    queue = queue.filter((x) => x !== item);
    step();
  };
  const step = () => {
    box.scrollTop = 0;
    if (at < queue.length) {
      if (at) keep(); else forget();
      const head = el("div", "", "at"), first = at < items.length;
      head.append(el("progress", "", { max: queue.length, value: at + 1 }), first ? `${at + 1} sur ${items.length}` : `Encore ${queue.length - at}`);
      box.replaceChildren(head, el("p", (first ? "" : "À revoir · ") + queue[at].titre, "soft"));
      ({ c: card, x: mistake }[queue[at].t] ?? question)(queue[at]);
      if (resumed) box.append(el("button", "Tu reprends où tu t'étais arrêté. Recommencer depuis le début ?", { className: "report", onclick: () => { forget(); again(); } }));
      resumed = false;
      return;
    }
    forget();
    const total = items.length, part = good / total, left = total - good;
    box.replaceChildren(total ? say(`Terminé : ${good} sur ${total}.`, !left ? "Tout est juste, bravo !" : part >= 0.8 ? "Super travail, presque tout est acquis !" : part >= 0.5 ? `Tu tiens le bon bout. Revois ${left > 1 ? `les ${left} questions ratées` : "la question ratée"}.` : "Ça va venir ! Relis les passages du cours, puis recommence.", part >= 0.8 ? "bravo" : part >= 0.5 ? "normal" : "courage") : el("p", "Rien ici pour l'instant.", "box"));
    if (total) end?.(good, total);
    if (total) box.append(el("button", "Recommencer", { className: "main", onclick: again }));
  };
  // La chouette donne le résultat, et réagit.
  const say = (title, text, mood) => {
    const node = el("div", "", { className: "say box", role: "status" }), words = el("div");
    words.append(el("b", title), el("span", text));
    node.append(owl(mood), words);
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
      form.replaceWith(field, say(title ?? (ok === "faute" ? "Bien vu, à une lettre près." : ok ? "Bien vu !" : "Pas tout à fait."), text + (!ok && first ? " Cette question reviendra à la fin." : ""), ok ? "bravo" : "courage"), ...why(item), go, report(item, record, drop));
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
      return { ok, title: found && !ok ? "Bon endroit, mais pas le bon mot." : undefined, text: `${item.pourquoi || `Elle dit « ${wrong} », alors que le cours dit « ${right} ».`} La phrase juste : ${item.explication}` };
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
      box.append(say(ok ? "Bien vu !" : "Pas tout à fait.", verdict(item, k), ok ? "bravo" : "courage"), ...why(item), go, report(item, record, drop));
      go.scrollIntoView({ block: "nearest" });
    } }); b.append(...((item.t === "v") ? [] : [el("b", "ABCDEF"[k])]), el("span", c)); return b; });
    if ((item.t === "v")) { const two = el("div", "", "two"); two.append(...buttons); box.append(two); } else box.append(...buttons);
  }
  step();
}
