// Vérifie la forme de ce qui vient d'un fichier, avant de l'enregistrer : un seul champ du mauvais type empêcherait ensuite Potasse de s'ouvrir.
// Partagé par le PC (lib/backup.js) et le téléphone (app.js).
const text = (v) => typeof v === "string", number = Number.isFinite, place = (v) => Number.isInteger(v) && v >= 0;
const maybe = (ok) => (v) => v === undefined || v === null || ok(v);
const list = (ok) => (v) => Array.isArray(v) && v.every(ok);
const shape = (fields) => (v) => !!v && typeof v === "object" && Object.entries(fields).every(([k, ok]) => ok(v[k]));
const id = (v) => text(v) && /^[\da-f-]{36}$/.test(v);

const tree = (v) => shape({ nom: text, enfants: list(tree) })(v);
const correction = shape({ note: number, sur: number, conseil: text, lignes: list(shape({ verdict: text, attendu: text })) });
const quiz = (q) => shape({ question: text, choix: list(text), bonne: place, explication: text, pourquoi: maybe(text), extrait: maybe(text), debut: maybe(place) })(q) && q.bonne < q.choix.length;
const questions = {
  titre: text, lieu: maybe(text), quiz: list(quiz), cartes: list(shape({ question: text, reponse: text, extrait: maybe(text) })),
  exercices: list(shape({ enonce: text, attendus: list(text), extrait: maybe(text), reponse: maybe(text), date: maybe(text), correction: maybe(correction) })),
};
const folder = { folder: maybe(text), folderId: maybe(text), folderDate: maybe(text), classeur: maybe(text) };
const refs = list(shape({ id, p: place, i: place, w: maybe(number) }));

// Un cours et un quiz reçus par le téléphone.
export const isCourse = shape({ id, name: text, ...folder, fiche: text, schemas: maybe(text), parts: list(shape(questions)) });
export const isSet = shape({ id, name: text, scope: text, kind: maybe(text), quiz: refs });

// Les éléments d'une sauvegarde du PC.
const part = shape({ ...questions, resume: text, points: list(text), definitions: list(shape({ terme: text, definition: text })), carte: maybe(tree), from: maybe(number), to: maybe(number) });
const answer = shape({ t: (v) => ["q", "c", "e"].includes(v), p: place, i: place, d: text });
const LISTS = { q: "quiz", c: "cartes", e: "exercices" };
const saved = { id, name: text, date: text };
const deck = shape({ ...saved, ...folder, unit: maybe(text), parts: list(part), resultats: maybe(list(answer)), synthesis: maybe(shape({ synthese: text, a_retenir: list(text) })),
  chunks: list(shape({ text, from: maybe(number), to: maybe(number), tree: maybe(tree) })) });
export const isSaved = {
  fiches: (d) => deck(d) && (d.resultats ?? []).every((r) => d.parts[r.p]?.[LISTS[r.t]][r.i]), // chaque réponse a sa question
  sujets: shape({ ...saved, scope: text, kind: text, quiz: refs, exercices: refs, scores: list(shape({ note: number, sur: number })) }),
  annales: shape({ ...saved, scope: text, text, questions: maybe(list(shape({ type: text, enonce: text, points: text }))) }),
};
