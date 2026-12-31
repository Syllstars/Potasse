// `non` : question signalée comme fausse, sans réponse. Elle est marquée `retire` dans la fiche, pour garder les numéros des autres.
// Résultats de révision : { t: "q" | "c" | "e", p: partie, i: numéro, ok, d: date, texte } (quiz, carte, exercice).
// Les questions sont seulement ajoutées en fin de liste, jamais déplacées : p et i restent valables.

export function readResults(text) {
  let data;
  try { data = JSON.parse(text); } catch { throw new Error("Ce texte ne contient pas de résultats Potasse."); }
  if (data?.type !== "potasse-resultats" || !Array.isArray(data.cours)) throw new Error("Ce texte ne contient pas de résultats Potasse.");
  return data.cours
    .filter((c) => /^[\da-f-]{36}$/.test(c?.id) && Array.isArray(c.reponses))
    .map(({ id, reponses, folder, folderId, folderDate }) => ({
      id,
      // Dossier renommé sur le téléphone.
      ...(typeof folder === "string" && folder.trim() && !Number.isNaN(Date.parse(folderDate)) && { folder: folder.trim().slice(0, 60), folderDate: new Date(folderDate).toISOString(), ...(/^[\da-f-]{36}$/.test(folderId) && { folderId }) }),
      reponses: reponses
        .filter((r) => ["q", "c", "e"].includes(r?.t) && Number.isInteger(r.p) && Number.isInteger(r.i) && typeof r.d === "string" && !Number.isNaN(Date.parse(r.d)))
        .map(({ t, p, i, ok, d, texte, non }) => ({ t, p, i, d, ...(non === true ? { non } : t === "e" ? { texte: String(texte ?? "").slice(0, 6000) } : { ok: ok === true }) })),
    }));
}

const LISTS = { q: "quiz", c: "cartes", e: "exercices" };

// Ajoute les réponses du téléphone à la fiche ; renvoie le nombre de nouvelles réponses. Importer deux fois ne compte pas double.
export function merge(deck, reponses) {
  deck.resultats ??= [];
  const key = (r) => `${r.t}${r.p}/${r.i}/${r.d}${r.non ?? ""}`;
  const seen = new Set(deck.resultats.map(key));
  let added = 0;
  for (const r of reponses) {
    const item = deck.parts[r.p]?.[LISTS[r.t]]?.[r.i];
    if (!item || seen.has(key(r))) continue;
    seen.add(key(r));
    added++;
    if (r.non) { if (item.retire) added--; item.retire = true; continue; }
    const { texte, ...light } = r;
    deck.resultats.push(light);
    if (r.t === "e" && texte.trim() && texte !== item.reponse && !(item.date > r.d)) Object.assign(item, { reponse: texte, date: r.d, correction: undefined });
  }
  return added;
}

// Pour chaque partie : la dernière réponse à chaque question compte, plus la note des exercices corrigés.
export function review(deck) {
  const last = new Map();
  for (const r of [...(deck.resultats ?? [])].sort((a, b) => a.d.localeCompare(b.d))) if (r.t !== "e") last.set(`${r.t}${r.p}/${r.i}`, r);
  return deck.parts.map((part, p) => {
    const answers = [...last.values()].filter((r) => r.p === p && !part[LISTS[r.t]][r.i].retire);
    const exercices = part.exercices.filter((e) => !e.retire);
    const marks = exercices.flatMap((e) => (e.correction ? [e.correction.note / e.correction.sur] : []));
    const total = answers.length + marks.length;
    const missed = [
      ...answers.filter((r) => !r.ok).map((r) => { const q = part[LISTS[r.t]][r.i]; return q.choix?.length === 2 ? q.explication : q.question; }) /* vrai ou faux, phrase à corriger : la phrase juste */,
      ...exercices.flatMap((e) => (e.correction?.lignes ?? []).filter((l) => l.verdict !== "juste").map((l) => l.attendu)),
    ];
    const taux = total ? (answers.filter((r) => r.ok).length + marks.reduce((a, b) => a + b, 0)) / total : null;
    return { part: p, titre: part.titre, total, taux, missed };
  });
}

export const weak = (rows) => rows.filter((r) => r.missed.length && r.taux < 0.8).sort((a, b) => a.taux - b.taux).slice(0, 3);
