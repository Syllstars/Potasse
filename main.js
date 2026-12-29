import { app, BrowserWindow, dialog, ipcMain, powerSaveBlocker, shell } from "electron";
import fs from "node:fs";
import path from "node:path";
import { randomUUID } from "node:crypto";
import { extract, chunk, FORMATS } from "./lib/extract.js";
import { loadAI } from "./lib/ai.js";
import { withOCR, readImage } from "./lib/ocr.js";
import QRCode from "qrcode";
import { readResults, merge, review, weak } from "./lib/bilan.js";
import { openTransfer } from "./lib/transfer.js";
import { toHTML, toPhone } from "./lib/export.js";
import { download } from "./lib/model.js";

if (!app.requestSingleInstanceLock()) app.quit();
app.on("second-instance", () => { win?.restore(); win?.focus(); });

// Coupe tout Internet à la partie navigateur (Chromium télécharge sinon des dictionnaires).
// Le seul accès au réseau est le téléchargement du modèle, fait par Node dans lib/model.js.
app.commandLine.appendSwitch("host-resolver-rules", "MAP * ~NOTFOUND");
app.commandLine.appendSwitch("no-proxy-server");

const DATA = app.getPath("userData");
const DECKS = path.join(DATA, "fiches");
const MODEL = process.env.EXOPONT_MODEL ?? path.join(DATA, "modele.gguf");
fs.mkdirSync(DECKS, { recursive: true });

let win, ai, downloading, transfer;
const jobs = new Map(); // fiches en cours : id -> AbortController
const send = (...args) => win && !win.isDestroyed() && win.webContents.send(...args);

const file = (id) => {
  if (!/^[\da-f-]{36}$/.test(id)) throw new Error("Fiche inconnue.");
  return path.join(DECKS, id + ".json");
};
const read = (id) => JSON.parse(fs.readFileSync(file(id), "utf8"));
// Écrit à côté puis renomme, pour ne pas perdre la fiche si le PC s'éteint au milieu.
const write = (deck) => { fs.writeFileSync(file(deck.id) + ".tmp", JSON.stringify(deck)); fs.renameSync(file(deck.id) + ".tmp", file(deck.id)); };
const summary = ({ id, name, date, parts, chunks }) => ({ id, name, date, done: parts.length, total: chunks.length, running: jobs.has(id) });

const engine = () => (ai ??= loadAI(MODEL).catch((e) => { ai = null; throw e; }));

async function generate(id) {
  if (jobs.has(id)) return;
  const controller = new AbortController();
  const { signal } = controller;
  jobs.set(id, controller);
  const awake = powerSaveBlocker.start("prevent-app-suspension");
  let error;
  try {
    send("change", id);
    const { chunks } = read(id);
    for (let i = read(id).parts.length; i < chunks.length; i++) {
      const part = await (await engine()).part(chunks[i].text, { signal, tree: chunks[i].tree });
      const deck = read(id); // relu ici : une réponse d'exercice a pu être enregistrée entre-temps
      deck.parts.push({ from: chunks[i].from, to: chunks[i].to, ...part });
      write(deck);
      send("change", id);
    }
    if (chunks.length > 1 && !read(id).synthesis) {
      const synthesis = await (await engine()).synthesis(read(id).parts, { signal });
      write({ ...read(id), synthesis });
    }
  } catch (e) {
    if (!signal.aborted) { console.error(e); error = e.message; }
  } finally {
    powerSaveBlocker.stop(awake);
    jobs.delete(id);
    send("change", id, error);
  }
}

async function add(files) {
  const errors = [];
  let last;
  for (const f of files) {
    try {
      const { unit, pages } = await extract(f);
      last = randomUUID();
      write({ id: last, name: path.parse(f).name, date: new Date().toISOString(), unit, chunks: chunk(pages), parts: [], synthesis: null });
      generate(last);
    } catch (e) {
      errors.push(`${path.basename(f)} : ${e.message}`);
    }
  }
  return { id: last, errors };
}

const filters = [{ name: "Cours", extensions: FORMATS }];
const view = (deck) => ({ ...deck, total: deck.chunks.length });

async function save(id, extension, content) {
  const deck = read(id);
  const { filePath } = await dialog.showSaveDialog(win, { defaultPath: path.join(app.getPath("documents"), `${deck.name.replace(/[<>:"/\\|?*]/g, "-")} - révision.${extension}`) });
  if (!filePath) return;
  fs.writeFileSync(filePath, await content(view(deck)));
  shell.showItemInFolder(filePath);
}

function importResults(text) {
  let added = 0;
  for (const { id, reponses } of readResults(text)) {
    if (!fs.existsSync(file(id))) continue;
    const deck = read(id);
    const n = merge(deck, reponses);
    if (n) { write(deck); added += n; send("change", id); }
  }
  return added ? `${added} réponses reçues. Regarde le bilan sur le PC.` : "Aucune nouvelle réponse.";
}

async function pdf(deck) {
  const page = new BrowserWindow({ show: false, webPreferences: { javascript: false, spellcheck: false } });
  const tmp = path.join(app.getPath("temp"), `exopont-${randomUUID()}.html`);
  try {
    fs.writeFileSync(tmp, toHTML(deck, { print: true }));
    await page.loadFile(tmp);
    return await page.webContents.printToPDF({ pageSize: "A4", printBackground: true });
  } finally {
    page.destroy();
    fs.rmSync(tmp, { force: true });
  }
}

const api = {
  state: () => ({
    ready: fs.existsSync(MODEL),
    downloading: !!downloading,
    decks: fs.readdirSync(DECKS).filter((f) => f.endsWith(".json")).flatMap((f) => { try { return summary(read(path.parse(f).name)); } catch { return []; } }).sort((a, b) => b.date.localeCompare(a.date)),
  }),
  download: () => (downloading ??= download(MODEL, (p) => send("download", p)).finally(() => { downloading = null; })),
  pick: async () => {
    const { filePaths } = await dialog.showOpenDialog(win, { filters, properties: ["openFile", "multiSelections"] });
    return add(filePaths);
  },
  add: (files) => add(files.map(String)),
  open: (id) => { const deck = read(id); return { ...summary(deck), html: deck.parts.length ? toHTML(view(deck)) : "", bilan: review(deck), faible: weak(review(deck)).length > 0, exercises: deck.parts.flatMap((p, part) => p.exercices.map((e, index) => ({ ...e, part, index, titre: p.titre }))) }; },
  resume: (id) => { generate(id); },
  stop: (id) => jobs.get(id)?.abort(),
  remove: async (id) => {
    const { response } = await dialog.showMessageBox(win, { type: "warning", message: `Supprimer « ${read(id).name} » et ses exercices ?`, detail: "Le document d'origine n'est pas touché.", buttons: ["Supprimer", "Annuler"], defaultId: 1, cancelId: 1 });
    if (response === 0) { jobs.get(id)?.abort(); fs.rmSync(file(id), { force: true }); }
    return response === 0;
  },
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
  practice: async (id) => {
    const { parts, chunks } = read(id);
    const rows = weak(review(read(id)));
    if (!rows.length) throw new Error("Aucun point faible pour l'instant.");
    let count = 0;
    for (const row of rows) {
      const { quiz, exercice } = await (await engine()).practice(chunks[row.part].text, row.missed, parts[row.part].quiz);
      const deck = read(id);
      deck.parts[row.part].quiz.push(...quiz);
      deck.parts[row.part].exercices.push(exercice);
      write(deck);
      count += quiz.length + 1;
      send("change", id);
    }
    return count;
  },
  openTransfer: async (id) => {
    transfer?.close();
    const deck = read(id);
    transfer = await openTransfer({ name: deck.name, payload: deck.parts.length ? toPhone(view(deck)) : "", onResults: importResults });
    return { url: transfer.url, qr: await QRCode.toDataURL(transfer.url, { width: 280, margin: 2 }) };
  },
  closeTransfer: () => { transfer?.close(); transfer = null; },
  exportPhone: (id) => save(id, "html", toHTML),
  exportPDF: (id) => save(id, "pdf", pdf),
};
for (const [name, handler] of Object.entries(api))
  ipcMain.handle(name, async (_, ...args) => {
    try { return { value: await handler(...args) }; } catch (e) { console.error(e); return { error: e.message }; }
  });

// Contrôle automatique après fabrication : fenêtre, moteur d'IA et lecture d'image répondent-ils ?
async function check() {
  try {
    const title = await win.webContents.executeJavaScript("exopont.state().then(() => document.querySelector('h1').textContent)");
    const { getLlama } = await import("node-llama-cpp");
    const llama = await getLlama({ gpu: false, build: "never" });
    const { createCanvas } = await import("@napi-rs/canvas");
    const canvas = createCanvas(600, 120), ctx = canvas.getContext("2d");
    ctx.fillStyle = "#fff"; ctx.fillRect(0, 0, 600, 120);
    ctx.fillStyle = "#000"; ctx.font = "48px sans-serif"; ctx.fillText("Bonjour le cours", 40, 75);
    const { text } = await withOCR((w) => readImage(w, canvas.toBuffer("image/png")));
    if (title !== "Exopont" || !/bonjour/i.test(text)) throw new Error(`Titre « ${title} », texte lu « ${text} »`);
    if (process.argv.includes("--avec-ia")) {
      if (!fs.existsSync(MODEL)) await download(MODEL, () => {});
      const start = Date.now();
      const extract = "La mitose est la division d'une cellule en deux cellules identiques. Elle comprend quatre phases : la prophase, où les chromosomes se condensent, la métaphase, où ils s'alignent au centre, l'anaphase, où les chromatides se séparent, et la télophase, où deux noyaux se reforment. La méiose, elle, produit quatre cellules différentes à partir d'une seule.";
      const part = await (await engine()).part(extract);
      const correction = await (await engine()).correct({ enonce: "Que produit la mitose ?", attendus: ["La mitose produit deux cellules identiques."] }, "La mitose donne quatre cellules différentes.");
      console.log(JSON.stringify({ secondes: (Date.now() - start) / 1000, titre: part.titre, quiz: part.quiz.length, correction }, null, 1));
      if (!part.points.length || correction.note !== 0) throw new Error("Réponse de l'IA inattendue.");
    }
    console.log("VERIFICATION OK", llama.cpuMathCores, "coeurs");
    app.exit(0);
  } catch (e) { console.error(e); app.exit(1); }
}

app.whenReady().then(() => {
  win = new BrowserWindow({ width: 1100, height: 760, minWidth: 720, minHeight: 500, autoHideMenuBar: true, title: "Exopont", webPreferences: { spellcheck: false, preload: path.join(import.meta.dirname, "preload.cjs") } });
  win.webContents.on("will-navigate", (e) => e.preventDefault());
  win.webContents.setWindowOpenHandler(() => ({ action: "deny" }));
  win.loadFile(path.join(import.meta.dirname, "ui/index.html"));
  if (process.argv.includes("--verifier")) win.webContents.once("did-finish-load", check);
});
app.on("window-all-closed", () => app.quit());
