import { toAnki } from "./lib/anki.js";
import { app, BrowserWindow, dialog, ipcMain, nativeTheme, Notification, powerSaveBlocker, shell } from "electron";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { randomUUID } from "node:crypto";
import { extract, chunk, FORMATS } from "./lib/extract.js";
import { loadAI, engineReady, releaseEngine } from "./lib/ai.js";
import { withOCR, readImage } from "./lib/ocr.js";
import QRCode from "qrcode";
import { readResults, merge, review, weak } from "./lib/bilan.js";
import { openTransfer, allowPhone, firewallStatus } from "./lib/transfer.js";
import { linked, toHTML, toPhone, toStudy } from "./lib/export.js";
import { download, MODELS } from "./lib/model.js";
import { videoMemory, suits, advised, ENOUGH } from "./lib/gpu.js";
import { newer } from "./lib/update.js";
import { autoBackup, lastBackup, pack, unpack, restore } from "./lib/backup.js";
import { title } from "./lib/title.js";
import { search } from "./lib/question.js";
import { unsent } from "./lib/rappel.js";
import { minutesLeft, newPace, EFFORT } from "./lib/pace.js";

if (!app.requestSingleInstanceLock()) app.quit();
app.on("second-instance", () => { win?.restore(); win?.focus(); });

// Coupe tout Internet à la partie navigateur (Chromium télécharge sinon des dictionnaires).
// Le seul accès au réseau est le téléchargement du modèle, fait par Node dans lib/model.js.
app.commandLine.appendSwitch("host-resolver-rules", "MAP * ~NOTFOUND");
app.commandLine.appendSwitch("no-proxy-server");

const DATA = app.getPath("userData");
const SETTINGS = path.join(DATA, "reglages.json"); // { model, own } : modèle choisi, nom du fichier .gguf ajouté à la main
let settings = {};
try { settings = JSON.parse(fs.readFileSync(SETTINGS, "utf8")); } catch {}
const saveSettings = (change) => { settings = { ...settings, ...change }; fs.writeFileSync(SETTINGS + ".tmp", JSON.stringify(settings)); fs.renameSync(SETTINGS + ".tmp", SETTINGS); };
nativeTheme.themeSource = settings.theme ?? "system"; // la fenêtre et les cours suivent
app.setAppUserModelId("fr.exopont.app"); // sinon Windows n'affiche pas les notifications
const models = () => [...MODELS, ...(settings.own ? [{ id: "perso", file: "modele-perso.gguf", name: settings.own, note: "Ajouté par toi.", ram: 0 }] : [])];
const modelPath = ({ file }) => path.join(DATA, file);
const installed = (model) => fs.existsSync(modelPath(model));
// Carte graphique. `gpuTrial` reste écrit si Potasse plante pendant que l'IA s'y charge : au lancement suivant, elle s'en passe.
if (settings.gpuTrial) saveSettings({ gpu: false, gpuTrial: undefined, pace: undefined, step: undefined });
let gpuFailed = false;
const pc = () => ({ ram: os.totalmem() / 2 ** 30, vram: settings.vram ?? 0, gpu: !gpuFailed && settings.gpu !== false && (settings.vram ?? 0) >= ENOUGH });
const gpuKnown = videoMemory().then((vram) => { if (vram !== settings.vram) saveSettings({ vram }); }).catch(console.error);
const current = () => models().find((m) => m.id === settings.model && installed(m) && (!m.vram || suits(m, pc()))) ?? MODELS[0];
const MODEL = () => process.env.EXOPONT_MODEL ?? modelPath(current());

// L'application s'appelait Exopont : reprend ses cours et son IA déjà téléchargée, sans copie (même disque).
const OLD = path.join(app.getPath("appData"), "Exopont");
for (const name of ["modele.gguf", "fiches"]) {
  const from = path.join(OLD, name), to = path.join(DATA, name);
  if (!fs.existsSync(from) || fs.existsSync(to)) continue;
  try { fs.renameSync(from, to); } catch (e) {
    dialog.showErrorBox("Potasse", `Impossible de reprendre tes cours. Ferme l'ancienne application Exopont, puis relance Potasse.\n\n${e.message}`);
    process.exit(1);
  }
}

// Un dossier de fichiers JSON, un par élément. Écrit à côté puis renomme, pour ne rien perdre si le PC s'éteint au milieu.
function store(folder) {
  const dir = path.join(DATA, folder);
  fs.mkdirSync(dir, { recursive: true });
  const file = (id) => {
    if (!/^[\da-f-]{36}$/.test(id)) throw new Error("Élément inconnu.");
    return path.join(dir, id + ".json");
  };
  const read = (id) => JSON.parse(fs.readFileSync(file(id), "utf8"));
  return {
    file, read,
    write: (item) => { fs.writeFileSync(file(item.id) + ".tmp", JSON.stringify(item)); fs.renameSync(file(item.id) + ".tmp", file(item.id)); },
    // Du plus ancien au plus récent.
    all: () => fs.readdirSync(dir).filter((f) => f.endsWith(".json")).flatMap((f) => { try { return read(path.parse(f).name); } catch { return []; } }).sort((a, b) => a.date.localeCompare(b.date)),
    remove: (id) => fs.rmSync(file(id), { force: true }),
  };
}
const { file, read, write, all } = store("fiches");
// Quiz, exercices et examens créés à la demande : { id, scope, kind, name, date, quiz, exercices, scores }.
// quiz et exercices désignent des questions rangées dans les fiches : { id: fiche, p: partie, i: numéro, w: poids }.
const sets = store("sujets");
const tasks = store("creations"); // créations en cours, pour les reprendre
const annales = store("annales"); // { id, scope, name, date, text, questions }

let win, ai, downloading, transfer;
let job; // fiche en préparation : { id, controller }
const waiting = []; // fiches qui attendent leur tour
const send = (...args) => win && !win.isDestroyed() && win.webContents.send(...args);

const summary = ({ id, name, named, folder = "", folderId, classeur = "", date, neuf, parts, chunks }) => ({ id, name: title({ name, named, folder }), folder, folderId, classeur, date, done: parts.length, total: chunks.length, running: job?.id === id, waiting: waiting.includes(id), neuf: !!neuf });
const withTimes = (decks) => {
  const queue = [job?.id, ...waiting].map((id) => decks.find((d) => d.id === id)).filter(Boolean).map((d) => ({ id: d.id, left: d.total - d.done }));
  return decks.map((d) => ({ ...d, minutes: settings.paused ? 0 : minutesLeft(queue, d.id, settings.pace) }));
};
const unfinished = ({ parts, chunks, synthesis }) => parts.length < chunks.length || (chunks.length > 1 && !synthesis);

// Une nouveauté (cours prêt, quiz créé) garde la marque `neuf` jusqu'à ce qu'on l'ouvre. Si Potasse n'est pas devant, Windows prévient aussi.
let note; // gardée, sinon le clic est perdu
function announce(news) {
  if (settings.alerts?.pret === false) return; // la marque « Nouveau », elle, reste
  send("ready", news);
  if (!win || win.isDestroyed() || win.isFocused() || !Notification.isSupported()) return;
  note = new Notification({ title: "Potasse", body: news.text });
  note.on("click", () => { if (win.isMinimized()) win.restore(); win.show(); win.focus(); send("ready", { ...news, open: true }); });
  note.show();
}

// Charge un modèle et lui pose une question sur la carte graphique si elle suffit. Au moindre échec, Potasse continue sur le processeur.
async function load(file) {
  const { gpu } = pc();
  if (!gpu) return loadAI(file);
  saveSettings({ gpuTrial: Date.now() });
  let loaded;
  try {
    loaded = await loadAI(file, true);
    if (!loaded.onGpu) throw new Error("La carte graphique ne peut pas servir à l'IA.");
    await test(loaded);
    return loaded;
  } catch (e) {
    await loaded?.close().catch(console.error);
    gpuFailed = true;
    throw e;
  } finally { saveSettings({ gpuTrial: undefined }); }
}
const test = (ready) => ready.correct({ enonce: "Que produit la mitose ?", attendus: ["La mitose produit deux cellules identiques."] }, "Deux cellules identiques.");
const engine = () => (ai ??= gpuKnown.then(() => load(MODEL())).catch((e) => {
  if (!gpuFailed) throw e;
  console.error(e);
  saveSettings({ pace: undefined, step: undefined });
  return load(MODEL()); // l'IA d'avant, si celle-ci avait besoin de la carte
}).catch((e) => { ai = null; throw e; }));

// Un cours à la fois : il se termine, synthèse comprise, avant le suivant.
function generate(id) {
  if (job?.id === id || waiting.includes(id)) return;
  waiting.push(id);
  send("change", id);
  next();
}

// Fait passer un document avant les autres. Celui en cours finit sa partie, puis reprend juste après : rien n'est perdu.
function first(id) {
  if (!waiting.includes(id)) return;
  waiting.splice(waiting.indexOf(id), 1);
  waiting.unshift(id);
  if (job) job.yield = true;
  send("change", id);
}

function stop(id) {
  if (waiting.includes(id)) waiting.splice(waiting.indexOf(id), 1);
  if (job?.id === id) return job.controller.abort();
  send("change", id);
}

async function next() {
  if (settings.paused || job || !waiting.length) return;
  const id = waiting.shift();
  const controller = new AbortController();
  const { signal } = controller;
  job = { id, controller };
  const awake = powerSaveBlocker.start("prevent-app-suspension");
  let error;
  try {
    send("change", id);
    const start = read(id);
    // Une fiche commencée par une ancienne version profite des parties plus grandes ; ce qui est fait ne bouge pas.
    const rest = chunk(start.chunks.slice(start.parts.length));
    if (rest.length < start.chunks.length - start.parts.length) write({ ...start, chunks: [...start.chunks.slice(0, start.parts.length), ...rest] });
    const { chunks } = read(id);
    for (let i = start.parts.length; i < chunks.length;) {
      if (job.yield) { if (!waiting.includes(id)) waiting.splice(1, 0, id); return; }
      await demand.catch(() => {}); // un quiz demandé passe avant la suite du cours
      signal.throwIfAborted();
      const ready = await engine(), begun = Date.now();
      // Une question au cours n'attend pas : la partie en cours est recommencée après la réponse.
      job.part = new AbortController();
      let part;
      try { part = await ready.part(chunks[i].text, { signal: AbortSignal.any([signal, job.part.signal]), tree: chunks[i].tree }); } catch (e) { if (job.part.signal.aborted && !signal.aborted) continue; throw e; }
      const deck = read(id); // relu ici : une réponse d'exercice a pu être enregistrée entre-temps
      saveSettings({ pace: newPace(settings.pace, Date.now() - begun) });
      deck.parts.push({ from: chunks[i].from, to: chunks[i].to, ...part });
      write(deck);
      i++;
      send("change", id);
    }
    if (unfinished(read(id))) {
      const synthesis = await (await engine()).synthesis(read(id).parts, { signal });
      write({ ...read(id), synthesis });
    }
    write({ ...read(id), neuf: true });
    announce({ text: `Le cours « ${title(read(id))} » est prêt.`, scope: id });
  } catch (e) {
    if (!signal.aborted) { console.error(e); error = e.message; }
  } finally {
    powerSaveBlocker.stop(awake);
    job = null;
    send("change", id, error);
    next();
  }
}

// Change de modèle : il doit répondre à une question d'essai, sinon Potasse garde l'ancien. Les cours ne bougent pas.
async function useModel(id) {
  const model = models().find((m) => m.id === id);
  if (!model || !installed(model)) throw new Error("Ce modèle n'est pas installé.");
  if (creating.length && !settings.paused) throw new Error("Mets d'abord tout en pause, ou attends la fin de la création en cours, puis recommence.");
  const paused = [...(job ? [job.id] : []), ...waiting];
  waiting.length = 0;
  job?.controller.abort();
  while (job) await new Promise((done) => setTimeout(done, 100));
  await ai?.then((a) => a.close()).catch(console.error);
  const attempt = () => (ai = load(modelPath(model)));
  let trial = attempt();
  try {
    // Un modèle qui n'a pas besoin de la carte graphique a droit à un second essai sans elle.
    await trial.catch((e) => { if (!gpuFailed || model.vram) throw e; return (trial = attempt()); });
    await test(await trial);
    saveSettings({ model: id, pace: undefined, step: undefined });
  } catch (e) {
    ai = null;
    if (model.vram) gpuFailed = false; // trop gros pour la carte : l'ancien modèle, lui, y a peut-être sa place
    await trial.then((a) => a.close()).catch(() => {});
    throw new Error("Ce modèle ne marche pas avec Potasse sur ce PC. L'ancien est gardé.", { cause: e });
  } finally {
    paused.forEach(generate);
  }
}

// Une copie de tout, chaque jour où Potasse s'ouvre, dans le dossier de l'utilisateur ou sur une clé USB. Les plus anciennes s'effacent.
// Pas dans Documents : Windows l'envoie souvent sur OneDrive, et rien ne doit partir en ligne.
const everything = () => ({ fiches: all(), sujets: sets.all(), annales: annales.all() });
const backupDir = () => settings.backupDir ?? path.join(app.getPath("home"), "Potasse");
function backupToday() {
  try {
    if (!settings.backupDir) fs.mkdirSync(backupDir(), { recursive: true }); // une clé USB absente, elle, n'est pas recréée
    autoBackup(backupDir(), everything);
  } catch (e) { console.warn("Sauvegarde automatique impossible :", e.message); }
}

const backupName = () => `Potasse ${new Date().toLocaleDateString("fr").replaceAll("/", "-")}.potasse`;
const backupFilter = [{ name: "Sauvegarde Potasse", extensions: ["potasse"] }];
const resumeAll = () => { if (fs.existsSync(MODEL())) for (const deck of all()) if (unfinished(deck) && !deck.paused) generate(deck.id); };

let demand = Promise.resolve();
const creating = tasks.all(); // créations en cours : { id, scope, kind, done, total, ... }
const resumeCreating = () => { for (const task of creating) launch(task).catch((e) => send("change", undefined, e.message)); };

// Met en pause, ou reprend, toutes les fiches et toutes les créations. Gardé après une fermeture.
// Un document mis en pause à la main n'est pas dans la file : il ne repart pas avec les autres.
function pauseAll(paused) {
  saveSettings({ paused });
  if (paused) {
    if (job && !waiting.includes(job.id)) waiting.unshift(job.id);
    job?.controller.abort();
    making?.abort();
  } else { next(); if (fs.existsSync(MODEL())) resumeCreating(); }
  send("change");
}
const LABELS = { quiz: "Quiz", vraifaux: "Vrai ou faux", erreur: "Trouver l'erreur", exercices: "Exercices", examen: "Examen" };

// Un morceau du cours pris au hasard : moins à lire pour l'IA, et des questions différentes à chaque fois.
function excerpt(text, max = 3500) {
  if (text.length <= max) return text;
  const at = Math.floor(Math.random() * (text.length - max)), line = text.indexOf("\n", at) + 1;
  const start = line && line < at + max / 3 ? line : at;
  return text.slice(start, start + max).trim();
}

// Crée un quiz, des exercices ou un examen sur un ou plusieurs cours. `annale` : sujet à imiter ; `weak` : cible les points faibles.
// La création est notée sur le disque à chaque étape : elle reprend au même point après une pause ou une fermeture.
function createSet({ scope, ids, kind, annale, weak: focus }, rank = 0) {
  const task = { id: randomUUID(), date: new Date(Date.now() + rank).toISOString(), scope, ids, kind, annale, focus, done: 0, total: 3 };
  tasks.write(task);
  creating.push(task);
  send("change");
  return launch(task);
}
// Un entraînement de chaque type demandé, à la suite. Chacun est prêt dès qu'il est fini, et un échec n'arrête pas les suivants.
const createAll = ({ scope, ids, kinds }) => Object.keys(LABELS)
  .filter((kind) => kinds.includes(kind) && !creating.some((c) => c.scope === scope && c.kind === kind))
  .forEach((kind, rank) => { createSet({ scope, ids, kind }, rank).catch((e) => send("change", undefined, e.message)); });
// Arrête les créations d'un dossier ou d'un document. Celles qui sont finies restent.
function cancelCreating(scope) {
  const current = creating[0]?.scope === scope;
  for (const task of creating.filter((c) => c.scope === scope)) { creating.splice(creating.indexOf(task), 1); tasks.remove(task.id); }
  if (current) making?.abort();
  send("change");
}
let making; // de quoi interrompre l'étape de création en cours
function launch(task) {
  const { ids, kind, annale, focus } = task;
  const run = async () => {
    if (settings.paused || !creating.includes(task)) return; // reprise plus tard par resumeCreating(), ou déjà finie
    const { signal } = making = new AbortController();
    const awake = powerSaveBlocker.start("prevent-app-suspension");
    try {
      if (!task.set) {
        const decks = ids.filter((id) => fs.existsSync(file(id))).map(read); // un document a pu être supprimé pendant l'attente
        const slots = focus
          ? decks.flatMap((d) => weak(review(d)).map((r) => ({ id: d.id, p: r.part, missed: r.missed, taux: r.taux }))).sort((a, b) => a.taux - b.taux)
          : decks.flatMap((d) => d.parts.map((part, p) => ({ id: d.id, p, used: part.quiz.length + part.exercices.length * 3 + Math.random() }))).sort((a, b) => a.used - b.used);
        if (!slots.length) throw new Error(focus ? "Aucun point faible pour l'instant." : "Attends que la première partie du cours soit prête.");
        let plan = Array(3).fill({ quiz: { n: 4 }, vraifaux: { pairs: 4 }, erreur: { mistakes: 4 }, exercices: { exercise: true }, examen: { n: 3, exercise: true } }[kind]);
        if (annale) {
          const source = annales.read(annale);
          if (!source.questions) { source.questions = await (await engine()).annale(source.text, { signal }); annales.write(source); }
          plan = source.questions.map((q) => ({ [q.type === "qcm" ? "n" : "exercise"]: 1, model: q.enonce, w: parseFloat(q.points.replace(",", ".")) || 0 }));
          // Barème absent ou incomplet : toutes les questions comptent pareil.
          if (plan.some((q) => !(q.w > 0))) plan.forEach((q) => { q.w = 1; });
        }
        Object.assign(task, { slots, plan, total: plan.length, set: { id: randomUUID(), kind, date: new Date().toISOString(), quiz: [], exercices: [], scores: [] } });
      }
      const { slots, plan, set } = task;
      let failure;
      while (task.done < plan.length) {
        const { w, ...order } = plan[task.done], { id, p, missed } = slots[task.done % slots.length];
        try {
          await engine();
          const begun = Date.now();
          const { chunks, parts } = read(id), ai = await engine();
          const make = () => ai.make(excerpt(chunks[p].text), { ...order, missed, known: parts[p].quiz.map((q) => q.question) }, { signal });
          let made = await make();
          if (!made.quiz.length && !made.exercices.length) made = await make(); // tout a été écarté à la relecture : un second essai
          signal.throwIfAborted(); // mis en pause ou arrêté à l'instant
          const deck = read(id); // relu ici : une réponse a pu être enregistrée entre-temps
          for (const list of ["quiz", "exercices"]) for (const item of made[list]) set[list].push({ id, p, i: deck.parts[p][list].push(item) - 1, ...(w && { w }) });
          write(deck);
          saveSettings({ step: newPace(settings.step, (Date.now() - begun) / EFFORT[kind]) });
        } catch (e) { if (signal.aborted) throw e; console.error(e); failure = e; } // une question ratée n'annule pas les autres
        task.done++;
        tasks.write(task);
        send("change");
      }
      if (!set.quiz.length && !set.exercices.length) throw failure ?? new Error("L'IA n'a trouvé aucune question. Réessaie.");
      const label = focus ? "Points faibles" : annale ? `Sujet d'après ${annales.read(annale).name}` : LABELS[kind];
      const last = Math.max(0, ...sets.all().filter((s) => s.scope === task.scope && s.label === label).map((s) => s.n));
      const name = `${label} ${last + 1}`;
      sets.write({ ...set, scope: task.scope, label, n: last + 1, name, neuf: true });
      announce({ text: `« ${name} » est prêt.`, scope: task.scope, kind });
      return set.id;
    } catch (e) {
      if (!signal.aborted) throw new Error(`${LABELS[kind]} : ${e.message}`, { cause: e });
    } finally {
      powerSaveBlocker.stop(awake);
      if (!signal.aborted && creating.includes(task)) { creating.splice(creating.indexOf(task), 1); tasks.remove(task.id); }
      send("change");
    }
  };
  demand = demand.catch(() => {}).then(run);
  return demand;
}

async function add(files, folder) {
  const errors = [], spot = place(folder);
  let last;
  for (const f of files) {
    try {
      const { unit, pages } = await extract(f);
      last = randomUUID();
      write({ id: last, name: path.parse(f).name, ...spot, date: new Date().toISOString(), unit, chunks: chunk(pages), parts: [], synthesis: null });
      generate(last);
    } catch (e) {
      errors.push(`${path.basename(f)} : ${e.message}`);
    }
  }
  return { id: last, errors };
}

const label = (s) => String(s ?? "").replace(/\s+/g, " ").trim().slice(0, 60);
const filters = [{ name: "Cours", extensions: FORMATS }];
const view = (deck) => ({ ...deck, name: title(deck), total: deck.chunks.length });

async function save(id, extension, content) {
  const deck = read(id);
  const { filePath } = await dialog.showSaveDialog(win, { defaultPath: path.join(app.getPath("documents"), `${title(deck).replace(/[<>:"/\\|?*]/g, "-")} - révision.${extension}`) });
  if (!filePath) return;
  fs.writeFileSync(filePath, await content(view(deck)));
  shell.showItemInFolder(filePath);
}

// Un dossier garde son identifiant quand il change de nom : c'est ce qui évite les doublons avec le téléphone.
// folderDate est la date de son nom ; entre le PC et le téléphone, le nom le plus récent l'emporte.
const count = (n) => `${n} document${n > 1 ? "s" : ""}`;
const sameName = (a = "", b = "") => a.toLowerCase() === b.toLowerCase();
function place(name) {
  const folder = label(name), known = folder && all().find((d) => sameName(d.folder, folder));
  if (known) return { folder: known.folder, folderId: known.folderId, folderDate: known.folderDate, classeur: known.classeur };
  return folder ? { folder, folderId: randomUUID(), folderDate: new Date().toISOString(), classeur: undefined } : { folder: "", folderId: undefined, folderDate: undefined, classeur: undefined };
}

// Un classeur regroupe des dossiers. Comme le dossier, il est écrit dans chaque cours : il suit les sauvegardes et le téléphone.
// from : son ancien nom, ou rien pour un nouveau. Les dossiers qui n'y sont plus n'ont plus de classeur.
function setBinder({ from, name, folders }) {
  const wanted = label(name), to = all().find((d) => d.classeur !== from && sameName(d.classeur, wanted))?.classeur ?? wanted;
  if (!to) return;
  for (const deck of all()) {
    const classeur = deck.folder && folders.includes(deck.folder) ? to : from && deck.classeur === from ? undefined : deck.classeur;
    if (classeur !== deck.classeur) write({ ...deck, classeur });
  }
  send("change");
}

// Les quiz, examens et annales du dossier suivent son nouveau nom, même ceux en cours de création.
function renameFolder(from, name, folderDate = new Date().toISOString()) {
  const to = label(name);
  if (!from || !to || from === to) return;
  if (!sameName(from, to) && all().some((d) => sameName(d.folder, to))) throw new Error(`Un dossier s'appelle déjà « ${to} » sur le PC.`);
  // Le nom affiché des documents ne doit pas changer avec celui du dossier.
  for (const deck of all()) if (deck.folder === from) write({ ...deck, name: title(deck), named: true, folder: to, folderDate });
  for (const box of [sets, annales]) for (const item of box.all()) if (item.scope === `dossier ${from}`) box.write({ ...item, scope: `dossier ${to}` });
  for (const task of creating) if (task.scope === `dossier ${from}`) { task.scope = `dossier ${to}`; tasks.write(task); }
  send("change");
}

function importResults(text) {
  let added = 0;
  const news = new Set();
  for (const { id, reponses, folder, folderId, folderDate } of readResults(text)) {
    if (!fs.existsSync(file(id))) continue;
    const deck = read(id);
    const n = merge(deck, reponses);
    if (n) { write(deck); added += n; send("change", id); }
    const owner = folderDate && all().find((d) => d.folderId && d.folderId === (folderId ?? deck.folderId));
    if (!owner || owner.folder === folder || folderDate <= (owner.folderDate ?? "")) continue;
    try { renameFolder(owner.folder, folder, folderDate); news.add(`Le dossier s'appelle maintenant « ${folder} ».`); } catch (e) { news.add(e.message); }
  }
  if (added) news.add(`${added} réponse${added > 1 ? "s reçues" : " reçue"}. Regarde le bilan sur le PC.`);
  return [...news].join(" ") || "Aucune nouvelle réponse.";
}

async function pdf(deck) {
  const page = new BrowserWindow({ show: false, webPreferences: { javascript: false, spellcheck: false } });
  const tmp = path.join(app.getPath("temp"), `potasse-${randomUUID()}.html`);
  try {
    fs.writeFileSync(tmp, toHTML(deck, { print: true }));
    await page.loadFile(tmp);
    return await page.webContents.printToPDF({ pageSize: "A4", printBackground: true });
  } finally {
    page.destroy();
    fs.rmSync(tmp, { force: true });
  }
}

// Les cours choisis et leurs quiz, pour le téléphone.
const ready = (ids) => ids.map(read).filter((d) => d.parts.length);
function payload(decks) {
  const scopes = new Set(decks.flatMap((d) => [d.id, d.folder && `dossier ${d.folder}`]));
  return decks.length ? toPhone(decks.map(view), sets.all().filter((s) => ["quiz", "vraifaux", "erreur"].includes(s.kind) && scopes.has(s.scope))) : "";
}

function closeTransfer() {
  if (transfer?.awake !== undefined) powerSaveBlocker.stop(transfer.awake);
  transfer?.close();
  transfer = null;
}

// Note ce que le téléphone a reçu. ponytail: compté dès que sa page s'ouvre ou que les codes s'affichent, il ne confirme pas.
const markSent = (decks) => { if (decks.length) saveSettings({ sent: { ...settings.sent, ...Object.fromEntries(decks.map((d) => [d.id, new Date().toISOString()])) } }); };

const api = {
  state: () => ({
    sets: sets.all().map((s) => ({ id: s.id, scope: s.scope, kind: s.kind, name: s.name, since: s.date, refs: [...s.quiz, ...s.exercices], fait: s.scores.length > 0 })),
    alerts: settings.alerts ?? {},
    unsent: unsent(all(), sets.all(), settings.sent ?? {}),
    ready: fs.existsSync(MODEL()),
    downloading: !!downloading,
    decks: withTimes(all().map(summary)),
    paused: !!settings.paused,
    busy: { cours: new Set([job?.id, ...waiting].filter(Boolean)).size, creations: creating.length },
    creating: creating.map(({ scope, kind, done, total }) => ({ scope, kind, done, total })),
    step: settings.step ?? settings.pace ?? 0,
    effort: EFFORT,
    news: sets.all().filter((s) => s.neuf).map(({ id, scope, kind }) => ({ id, scope, kind })),
  }),
  seen: (id) => {
    for (const box of [{ file, read, write }, sets]) if (fs.existsSync(box.file(id))) { const { neuf, ...item } = box.read(id); if (neuf) { box.write(item); send("change"); } }
  },
  // Avancement et jours travaillés de tous les cours, sans rien de lourd.
  avancement: () => all().map(({ id, folder = "", parts, resultats = [] }) => ({ id, folder, parts: parts.map(({ titre, cartes, quiz, exercices }) => ({ titre, cartes, quiz, exercices })), answers: resultats })),
  question: (ids, text) => {
    text = String(text).trim().slice(0, 500);
    const decks = ids.map(read).map((d) => ({ name: title(d), unit: d.unit, chunks: d.chunks })), passages = search(decks, text);
    // « De quoi parle ce cours ? » n'a aucun mot du cours : l'IA répond alors d'après les résumés.
    const about = passages.length ? passages : [{ text: ids.flatMap((id) => read(id).parts.map((p) => `${p.titre} : ${p.resume}`)).join("\n\n").slice(0, 3500) }];
    if (!about[0].text) return { reponse: "Je n'ai trouvé aucun passage du cours sur cette question. Essaie avec les mots du cours.", passages, sur: true };
    const run = async () => ({ ...(await (await engine()).answer(text, about, { onText: (t) => send("answer", t) })), passages });
    const answer = demand.catch(() => {}).then(run);
    demand = answer;
    job?.part?.abort();
    return answer;
  },
  zoom: (zoom) => { if ([1, 1.15, 1.3].includes(zoom)) { win.webContents.setZoomFactor(zoom); saveSettings({ zoom }); } return settings.zoom ?? 1; },
  backupInfo: () => ({ dir: backupDir(), here: fs.existsSync(backupDir()), last: lastBackup(backupDir()) }),
  backupFolder: async () => {
    const { filePaths: [dir] } = await dialog.showOpenDialog(win, { defaultPath: backupDir(), properties: ["openDirectory", "createDirectory"] });
    if (!dir) return "";
    autoBackup(dir, everything); // essaie tout de suite : un dossier protégé se voit maintenant, pas dans un mois
    saveSettings({ backupDir: dir });
    return "Les prochaines copies iront dans ce dossier.";
  },
  theme: (theme) => { if (theme) { nativeTheme.themeSource = theme; saveSettings({ theme }); } return nativeTheme.themeSource; },
  download: (id = "standard") => {
    const model = MODELS.find((m) => m.id === id);
    if (!model) throw new Error("Modèle inconnu.");
    return (downloading ??= download(model, modelPath(model), (p) => send("download", p)).finally(() => { downloading = null; }));
  },
  models: async () => {
    await gpuKnown;
    const best = advised(MODELS, pc()), { vram } = pc();
    // Un modèle réservé à une grosse carte n'apparaît pas sur les autres PC.
    return { ram: Math.round(os.totalmem() / 2 ** 30), vram: vram >= ENOUGH ? vram : 0, gpu: settings.gpu !== false, failed: gpuFailed, list: models().filter((m) => !m.vram || installed(m) || vram >= m.vram).map((m) => ({ id: m.id, name: m.name, note: m.note, size: m.size, enough: suits(m, pc()), advised: m.id === best, installed: installed(m), used: m.id === current().id && installed(m) })) };
  },
  // Pris en compte au prochain lancement : le moteur ne démarre qu'une fois.
  useGpu: (on) => { saveSettings({ gpu: !!on, pace: undefined, step: undefined }); },
  useModel,
  addModel: async () => {
    const { filePaths: [f] } = await dialog.showOpenDialog(win, { filters: [{ name: "Modèle d'IA", extensions: ["gguf"] }], properties: ["openFile"] });
    if (!f) return false;
    if (current().id === "perso") throw new Error("Reviens d'abord au modèle Standard, puis ajoute l'autre.");
    const target = path.join(DATA, "modele-perso.gguf"), { bavail, bsize } = fs.statfsSync(DATA), { size } = fs.statSync(f);
    if (bavail * bsize < size + 500e6) throw new Error(`Il faut environ ${Math.ceil((size + 500e6) / 1e9)} Go libres sur le disque.`);
    try { await fs.promises.copyFile(f, target + ".part"); fs.renameSync(target + ".part", target); } finally { fs.rmSync(target + ".part", { force: true }); }
    saveSettings({ own: path.parse(f).name });
    await useModel("perso");
    return true;
  },
  removeModel: (id) => {
    const model = models().find((m) => m.id === id);
    if (!model || model.id === current().id) throw new Error("Ce modèle est utilisé.");
    if (id === "standard" && current().vram) throw new Error("Garde le modèle Standard : il prend le relais si la carte graphique ne répond plus.");
    fs.rmSync(modelPath(model), { force: true });
    if (id === "perso") saveSettings({ own: undefined });
  },
  backup: async () => {
    const { filePath } = await dialog.showSaveDialog(win, { defaultPath: path.join(app.getPath("home"), backupName()), filters: backupFilter });
    if (!filePath) return "";
    const saved = everything();
    await fs.promises.writeFile(filePath, pack(saved));
    return `Sauvegarde faite : ${count(saved.fiches.length)}. Copie le fichier « ${path.basename(filePath)} » sur une clé USB, puis ouvre-le depuis Potasse sur l'autre PC.`;
  },
  restore: async () => {
    const { filePaths: [f] } = await dialog.showOpenDialog(win, { filters: backupFilter, properties: ["openFile"] });
    if (!f) return "";
    const saved = unpack(await fs.promises.readFile(f)), { damaged } = saved;
    const { fiches, sujets, annales: old, kept } = restore(saved, { fiches: all(), sujets: sets.all(), annales: annales.all() });
    // Les cours en dernier : si l'écriture s'arrête, recommencer reprend tout ce qui manque.
    old.forEach(annales.write); sujets.forEach(sets.write); fiches.forEach(write);
    resumeAll();
    send("change");
    return `${count(fiches.length)} ${fiches.length > 1 ? "ajoutés" : "ajouté"}.${kept ? ` ${count(kept)} déjà sur ce PC, laissé${kept > 1 ? "s" : ""} tel${kept > 1 ? "s" : ""} quel${kept > 1 ? "s" : ""}.` : ""}${damaged ? ` ${damaged} élément${damaged > 1 ? "s abîmés, laissés" : " abîmé, laissé"} de côté.` : ""}`;
  },
  pick: async () => (await dialog.showOpenDialog(win, { filters, properties: ["openFile", "multiSelections"] })).filePaths,
  add: (files, folder) => add(files.map(String), folder),
  open: (id) => { const deck = read(id); return { ...summary(deck), html: deck.parts.length ? toHTML(view(deck), { only: "cours" }) : "", maps: deck.parts.length ? toHTML(view(deck), { only: "cartes" }) : "" }; },
  resume: (id) => { write({ ...read(id), paused: false }); generate(id); },
  first,
  pauseAll,
  stop: (id) => { write({ ...read(id), paused: true }); stop(id); },
  remove: async (id) => {
    const { response } = await dialog.showMessageBox(win, { type: "warning", message: `Supprimer « ${title(read(id))} » et ses exercices ?`, detail: "Le document d'origine n'est pas touché.", buttons: ["Supprimer", "Annuler"], defaultId: 1, cancelId: 1 });
    if (response === 0) { stop(id); cancelCreating(id); fs.rmSync(file(id), { force: true }); for (const s of sets.all()) if (s.scope === id) sets.remove(s.id); }
    return response === 0;
  },
  rename: (id, name) => { if (label(name)) write({ ...read(id), name: label(name), named: true }); send("change", id); },
  setFolder: (ids, folder) => { const spot = place(folder); for (const id of ids) write({ ...read(id), ...spot }); send("change"); },
  renameFolder: (from, to) => renameFolder(from, to),
  removeFolder: (name) => {
    if (all().some((d) => d.folder === name)) throw new Error("Ce dossier contient encore des documents.");
    for (const box of [sets, annales]) for (const item of box.all()) if (item.scope === `dossier ${name}`) box.remove(item.id);
  },
  bilan: (ids) => ids.map((id) => { const deck = read(id), rows = review(deck); return { name: title(deck), rows, faible: weak(rows).length > 0 }; }),
  study: (ids) => ids.map((id) => { const deck = read(id); return { ...toStudy(view(deck)), parts: linked(deck), answers: deck.resultats ?? [] }; }),
  answer: (id, r) => { const deck = read(id); if (merge(deck, [r])) write(deck); },
  readAnswer: async () => {
    const { filePaths: [f] } = await dialog.showOpenDialog(win, { filters, properties: ["openFile"] });
    return f ? (await extract(f, 1)).pages.map((p) => p.text).join("\n\n") : null;
  },
  correct: async (id, part, index, answer) => {
    answer = String(answer).trim().slice(0, 6000);
    if (!answer) throw new Error("Écris d'abord ta réponse.");
    const correction = await (await engine()).correct(read(id).parts[part].exercices[index], answer);
    const deck = read(id);
    Object.assign(deck.parts[part].exercices[index], { reponse: answer, date: new Date().toISOString(), correction });
    write(deck);
    return correction;
  },
  // Quiz, exercices ou examens d'un cours (scope = son id) ou d'un dossier (scope = "dossier Nom"), le plus récent d'abord.
  sets: (scope, kind) => ({
    list: sets.all().filter((s) => s.scope === scope && s.kind === kind).reverse(),
    inside: sets.all().filter((s) => s.kind === kind && all().some((d) => d.id === s.scope && d.folder && `dossier ${d.folder}` === scope)).reverse(), // créés sur un document du dossier
    creating: creating.filter((c) => c.scope === scope && c.kind === kind),
    annales: kind === "examen" ? annales.all().filter((a) => a.scope === scope).map(({ id, name }) => ({ id, name })) : [],
  }),
  createSet, createAll, cancelCreating,
  // { version, newer: numéro plus récent ou null }, `newer` absent si on n'a pas pu vérifier.
  version: async () => ({ version: app.getVersion(), ...(await newer(app.getVersion()).then((found) => ({ newer: found?.version ?? null }), () => ({}))) }),
  update: async () => {
    const found = await newer(app.getVersion());
    if (!found) return;
    const target = path.join(app.getPath("temp"), `Potasse-Installation-${found.version}.exe`);
    await download(found, target, (p) => send("update", p));
    const failed = await shell.openPath(target);
    if (failed) throw new Error(failed);
    await quit(); // l'installateur remplace l'application, puis la rouvre ; une fiche en préparation reprendra
  },
  scored: (id, score) => { const set = sets.read(id); set.scores.push({ ...score, d: new Date().toISOString() }); sets.write(set); },
  removeSet: (id) => sets.remove(id),
  addAnnale: async (scope) => {
    const { filePaths } = await dialog.showOpenDialog(win, { filters, properties: ["openFile", "multiSelections"] });
    for (const f of filePaths) annales.write({ id: randomUUID(), scope, name: path.parse(f).name, date: new Date().toISOString(), text: (await extract(f)).pages.map((p) => p.text).join("\n\n"), questions: null });
  },
  removeAnnale: (id) => annales.remove(id),
  // Alertes coupées dans les réglages : { retard, telephone, pret }, false = coupée.
  setAlert: (name, on) => { if (["retard", "telephone", "pret"].includes(name)) saveSettings({ alerts: { ...settings.alerts, [name]: !!on } }); send("change"); },
  payload: (ids) => { const decks = ready(ids), data = payload(decks); markSent(decks); return data; },
  results: importResults,
  openTransfer: async (ids) => {
    closeTransfer();
    const decks = ready(ids);
    const count = new Set(decks.map((d) => d.folder)).size;
    const name = decks.length === 1 ? title(decks[0]) : `${count > 1 ? `${count} dossiers, ` : ""}${decks.length} cours`;
    transfer = await openTransfer({ name, payload: payload(decks), onResults: importResults, onPhone: () => { markSent(decks); send("phone"); send("change"); } });
    transfer.awake = powerSaveBlocker.start("prevent-display-sleep"); // un PC en veille ne répond plus au téléphone
    return Promise.all(transfer.urls.map(async (url) => ({ url, qr: await QRCode.toDataURL(url, { width: 280, margin: 2 }) })));
  },
  closeTransfer,
  allowPhone: () => allowPhone(process.execPath),
  firewallStatus: () => firewallStatus().catch(() => ({ rule: null, closed: false, others: [] })),
  setBinder: ({ from, name, folders }) => setBinder({ from, name, folders: folders.map(String) }),
  anki: (on) => { if (typeof on === "boolean") saveSettings({ anki: on }); return settings.anki === true; },
  // Windows ouvre le paquet avec Anki, qui demande de confirmer l'import.
  sendAnki: async (ids) => {
    const decks = ids.map(read).map(view), one = decks.length === 1 ? decks[0].name : decks[0]?.folder || "cours", dir = path.join(DATA, "anki");
    fs.mkdirSync(dir, { recursive: true });
    const to = path.join(dir, `Potasse - ${one.replace(/[<>:"/\\|?*]/g, "-")}.apkg`), count = toAnki(decks, to);
    if (!count) throw new Error("Il n'y a pas encore de carte à envoyer : attends que le cours soit prêt.");
    if (await shell.openPath(to)) { shell.showItemInFolder(to); throw new Error("Windows n'a pas trouvé Anki. Ouvre Anki, puis fais glisser dedans le fichier qui vient de s'afficher."); }
    return count;
  },
  exportPhone: (id) => save(id, "html", (deck) => toHTML(deck, { narrow: true })),
  exportPDF: (id) => save(id, "pdf", pdf),
};
for (const [name, handler] of Object.entries(api))
  ipcMain.handle(name, async (_, ...args) => {
    try { return { value: await handler(...args) }; } catch (e) { console.error(e); return { error: e.message }; }
  });

// Libère l'IA avant de fermer : fermer avec le modèle encore chargé peut faire planter Windows à la sortie.
// Chaque fichier est écrit d'un coup, donc quitter pendant une préparation ne perd que la partie en cours.
async function quit(code = 0) {
  app.releaseSingleInstanceLock(); // rouvrir tout de suite doit marcher
  waiting.length = 0;
  if (Date.now() - settings.gpuTrial < 180e3) saveSettings({ gpuTrial: undefined }); // fermé pendant le chargement : pas une panne
  job?.controller.abort();
  await Promise.race([(ai ? ai.then((a) => a.close()) : Promise.resolve()).then(releaseEngine).catch(console.error), new Promise((done) => setTimeout(done, 5000))]);
  app.exit(code);
}

// Contrôle automatique après fabrication : fenêtre, moteur d'IA et lecture d'image répondent-ils ?
async function check() {
  try {
    const title = await win.webContents.executeJavaScript("potasse.state().then(() => document.querySelector('h1').textContent)");
    // Avec l'IA : le chemin d'un vrai PC. Sans elle : force la carte graphique, absente ici, et le moteur doit repasser sur le processeur.
    await gpuKnown;
    const { cpuMathCores, gpu } = await engineReady(process.argv.includes("--avec-ia") ? pc().gpu : true), ia = await api.models();
    if (!ia.vram && (gpu || ia.list.some((m) => m.id === "expert" || m.advised))) throw new Error("Sans grosse carte graphique, rien ne doit changer.");
    const { createCanvas } = await import("@napi-rs/canvas");
    const canvas = createCanvas(600, 120), ctx = canvas.getContext("2d");
    ctx.fillStyle = "#fff"; ctx.fillRect(0, 0, 600, 120);
    ctx.fillStyle = "#000"; ctx.font = "48px sans-serif"; ctx.fillText("Bonjour le cours", 40, 75);
    const { text } = await withOCR((w) => readImage(w, canvas.toBuffer("image/png")));
    if (title !== "Potasse" || !/bonjour/i.test(text)) throw new Error(`Titre « ${title} », texte lu « ${text} »`);
    if (process.argv.includes("--avec-ia")) {
      if (!fs.existsSync(MODEL())) await download(MODELS[0], MODEL(), () => {});
      const start = Date.now();
      const extract = "La mitose est la division d'une cellule en deux cellules identiques. Elle comprend quatre phases : la prophase, où les chromosomes se condensent, la métaphase, où ils s'alignent au centre, l'anaphase, où les chromatides se séparent, et la télophase, où deux noyaux se reforment. La méiose, elle, produit quatre cellules différentes à partir d'une seule.";
      const part = await (await engine()).part(extract);
      const made = await (await engine()).make(extract, { n: 2, exercise: true });
      const correction = await (await engine()).correct({ enonce: "Que produit la mitose ?", attendus: ["La mitose produit deux cellules identiques."] }, "La mitose donne quatre cellules différentes.");
      const asked = await (await engine()).answer("Combien de cellules produit la mitose ?", search([{ name: "Essai", chunks: [{ text: extract }] }], "Combien de cellules produit la mitose ?"));
      if (!/deux|2/i.test(asked.reponse)) throw new Error(`Réponse à une question inattendue : ${asked.reponse}`);
      console.log(JSON.stringify({ secondes: (Date.now() - start) / 1000, titre: part.titre, quiz: made.quiz.length, exercices: made.exercices.length, correction }, null, 1));
      if (!part.points.length || !made.quiz.length || correction.note !== 0) throw new Error("Réponse de l'IA inattendue.");
      for (let i = 0; i < 3; i++) await useModel("standard"); // libère l'IA, la recharge et l'essaie, comme un changement de modèle
      if (settings.model !== "standard" || restore(unpack(pack({ fiches: all(), sujets: sets.all(), annales: annales.all() })), { fiches: [], sujets: [], annales: [] }).fiches.length !== all().length) throw new Error("Changement de modèle ou sauvegarde en échec.");
    }
    console.log("VERIFICATION OK", cpuMathCores, "coeurs", `version ${app.getVersion()}`, `${all().length} cours`, `carte ${ia.vram} Go`, `modèle ${current().id}`, `proposés : ${ia.list.map((m) => m.id)}`);
    await quit();
  } catch (e) { console.error(e); app.exit(1); }
}

app.whenReady().then(() => {
  // Dossiers d'une ancienne version : leur donne un identifiant.
  const ids = {};
  for (const deck of all()) if (deck.folder && !deck.folderId) write({ ...deck, folderId: (ids[deck.folder] ??= randomUUID()) });
  win = new BrowserWindow({ width: 1200, height: 780, minWidth: 720, minHeight: 500, autoHideMenuBar: true, title: "Potasse", webPreferences: { spellcheck: false, preload: path.join(import.meta.dirname, "preload.cjs") } });
  win.webContents.on("will-navigate", (e) => e.preventDefault());
  win.webContents.setWindowOpenHandler(() => ({ action: "deny" }));
  win.webContents.on("did-finish-load", () => win.webContents.setZoomFactor(settings.zoom ?? 1));
  win.loadFile(path.join(import.meta.dirname, "ui/index.html"));
  if (process.argv.includes("--verifier")) win.webContents.once("did-finish-load", check);
  // Reprend seul le travail interrompu (PC éteint, mise à jour), sauf les fiches mises en pause.
  else {
    resumeAll();
    if (fs.existsSync(MODEL())) resumeCreating();
    backupToday();
    setInterval(backupToday, 3600e3); // Potasse peut rester ouvert plusieurs jours
  }
});
app.on("window-all-closed", () => quit());
