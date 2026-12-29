// Sauvegarde de tout Potasse dans un seul fichier, à reprendre sur un autre PC.
import { gzipSync, gunzipSync } from "node:zlib";

const ID = /^[\da-f-]{36}$/;
const KEYS = ["fiches", "sujets", "annales"];

export const pack = (saved) => gzipSync(JSON.stringify({ potasse: 1, ...saved }));

export function unpack(buffer) {
  let saved;
  try { saved = JSON.parse(gunzipSync(buffer, { maxOutputLength: 1e9 })); } catch (e) { throw new Error("Ce fichier n'est pas une sauvegarde Potasse, ou il est abîmé.", { cause: e }); }
  if (saved?.potasse > 1) throw new Error("Cette sauvegarde vient d'une version plus récente. Mets d'abord Potasse à jour sur ce PC.");
  const ok = saved?.potasse === 1 && KEYS.every((k) => Array.isArray(saved[k]) && saved[k].every((x) => ID.test(x?.id) && typeof x.date === "string" && typeof x.name === "string"))
    && saved.fiches.every((d) => Array.isArray(d.parts) && Array.isArray(d.chunks)) && saved.sujets.every((s) => Array.isArray(s.quiz ?? []) && Array.isArray(s.exercices ?? []));
  if (!ok) throw new Error("Ce fichier n'est pas une sauvegarde Potasse, ou il est abîmé.");
  return saved;
}

// Ce qu'il faut ajouter à ce PC. Rien de ce qui s'y trouve déjà n'est modifié.
// ponytail: un cours déjà présent garde sa version, même plus ancienne que celle du fichier ; comparer les deux si on révise sur deux PC à la fois.
export function restore(saved, here) {
  const same = (a = "", b = "") => a.toLowerCase() === b.toLowerCase();
  const missing = (key) => saved[key].filter((x) => !here[key].some((h) => h.id === x.id));
  // Un dossier connu, par son identifiant ou par son nom, garde le nom qu'il a sur ce PC.
  const spots = new Map();
  const spot = ({ folder, folderId, folderDate }) => {
    if (!folder) return {};
    if (!spots.has(folder)) {
      const known = here.fiches.find((d) => d.folderId && d.folderId === folderId) ?? here.fiches.find((d) => same(d.folder, folder));
      spots.set(folder, known ? { folder: known.folder, folderId: known.folderId, folderDate: known.folderDate } : { folder, folderId, folderDate });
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
