// Sauvegarde de tout Potasse dans un seul fichier, à reprendre sur un autre PC.
import { gzipSync, gunzipSync } from "node:zlib";
import fs from "node:fs";
import path from "node:path";
import { isSaved } from "../docs/forme.js";

const KEYS = ["fiches", "sujets", "annales"];

export const pack = (saved) => gzipSync(JSON.stringify({ potasse: 1, ...saved }));

// Copies automatiques : une par jour au plus, seulement si quelque chose a changé, et les trois dernières gardées.
const AUTO = /^Potasse automatique \d{4}-\d{2}-\d{2}\.potasse$/;
const copies = (dir) => (fs.existsSync(dir) ? fs.readdirSync(dir).filter((f) => AUTO.test(f)).sort() : []);
export function autoBackup(dir, get, day = new Date().toLocaleDateString("sv"), keep = 3) {
  const file = path.join(dir, `Potasse automatique ${day}.potasse`), old = copies(dir);
  if (fs.existsSync(file) || !fs.existsSync(dir)) return false;
  const saved = get();
  if (!saved.fiches.length) return false; // un Potasse vide n'efface pas les bonnes copies
  const data = pack(saved);
  if (old.length && fs.readFileSync(path.join(dir, old.at(-1))).equals(data)) return false;
  fs.writeFileSync(file + ".tmp", data);
  fs.renameSync(file + ".tmp", file);
  for (const f of copies(dir).slice(0, -keep)) fs.rmSync(path.join(dir, f), { force: true });
  return true;
}
export function lastBackup(dir) {
  const list = copies(dir);
  return list.length ? { day: list.at(-1).slice(20, 30), count: list.length, size: list.reduce((n, f) => n + fs.statSync(path.join(dir, f)).size, 0) } : null;
}

export function unpack(buffer) {
  let saved;
  try { saved = JSON.parse(gunzipSync(buffer, { maxOutputLength: 1e9 })); } catch (e) { throw new Error("Ce fichier n'est pas une sauvegarde Potasse, ou il est abîmé.", { cause: e }); }
  if (saved?.potasse > 1) throw new Error("Cette sauvegarde vient d'une version plus récente. Mets d'abord Potasse à jour sur ce PC.");
  if (saved?.potasse !== 1 || !KEYS.every((k) => Array.isArray(saved[k]))) throw new Error("Ce fichier n'est pas une sauvegarde Potasse, ou il est abîmé.");
  // Un élément abîmé est laissé de côté : enregistré, il empêcherait la liste des cours de s'afficher. Les autres sont repris.
  const good = Object.fromEntries(KEYS.map((k) => [k, saved[k].filter(isSaved[k])])), all = (x) => KEYS.reduce((n, k) => n + x[k].length, 0);
  if (all(saved) && !all(good)) throw new Error("Ce fichier n'est pas une sauvegarde Potasse, ou il est abîmé.");
  return { ...good, damaged: all(saved) - all(good) };
}

// Ce qu'il faut ajouter à ce PC. Rien de ce qui s'y trouve déjà n'est modifié.
// ponytail: un cours déjà présent garde sa version, même plus ancienne que celle du fichier ; comparer les deux si on révise sur deux PC à la fois.
export function restore(saved, here) {
  const same = (a = "", b = "") => a.toLowerCase() === b.toLowerCase();
  const missing = (key) => saved[key].filter((x) => !here[key].some((h) => h.id === x.id));
  // Un dossier connu, par son identifiant ou par son nom, garde le nom qu'il a sur ce PC.
  const spots = new Map();
  const spot = ({ folder, folderId, folderDate, classeur }) => {
    if (!folder) return {};
    if (!spots.has(folder)) {
      const known = here.fiches.find((d) => d.folderId && d.folderId === folderId) ?? here.fiches.find((d) => same(d.folder, folder));
      spots.set(folder, known ? { folder: known.folder, folderId: known.folderId, folderDate: known.folderDate, classeur: known.classeur } : { folder, folderId, folderDate, classeur });
    }
    return spots.get(folder);
  };
  saved.fiches.forEach(spot);
  const fiches = missing("fiches").map((d) => ({ ...d, ...spot(d) })), added = new Set(fiches.map((d) => d.id));
  const scoped = (x) => { const name = /^dossier (.+)$/s.exec(x.scope)?.[1]; return name && spots.has(name) ? { ...x, scope: `dossier ${spots.get(name).folder}` } : x; };
  // Un quiz désigne ses questions par leur place dans le cours : il ne suit que si tous ses cours viennent du même fichier.
  const sujets = missing("sujets").filter((s) => [...(s.quiz ?? []), ...(s.exercices ?? [])].every((q) => added.has(q.id))).map(scoped);
  return { fiches, sujets, annales: missing("annales").map(scoped), kept: saved.fiches.length - fiches.length };
}
