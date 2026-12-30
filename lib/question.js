// Trouve dans les cours les morceaux qui parlent d'une question, pour que l'IA y réponde sans tout relire.
import { words } from "./passage.js";

// Découpe une partie en morceaux d'environ `max` caractères, aux fins de ligne ou de phrase.
function pieces(text, max) {
  const out = [];
  for (const s of text.split(/\n+|(?<=[.!?]) /)) {
    if (out.length && out.at(-1).length + s.length < max) out[out.length - 1] += "\n" + s; else out.push(s);
  }
  return out;
}

// decks : [{ name, unit, chunks }]. Renvoie [{ name, lieu, text }], dans l'ordre du cours, ou [] si aucun mot de la question n'y est.
// ponytail: compare les mots, pas le sens ; passer aux « embeddings » si trop de questions bien posées ne trouvent rien.
export function search(decks, question, { max = 800, keep = 4 } = {}) {
  const all = decks.flatMap(({ name, unit, chunks }) => chunks.flatMap(({ from, to, text }) => pieces(text, max).map((t) => ({ name, lieu: !unit ? "" : from === to ? `${unit} ${from}` : `${unit}s ${from} à ${to}`, text: t, w: words(t) }))));
  const asked = [...words(question.replace(/\b(?:pourquoi|comment|quel(?:le)?s?|combien|qu'est-ce|explique|c'est quoi|veut dire|signifie|dans le cours)\b/gi, " "))];
  const seen = new Map(asked.map((x) => [x, all.filter((p) => p.w.has(x)).length]));
  const worth = (x) => (seen.get(x) ? Math.log(1 + all.length / seen.get(x)) : 0);
  return all.map((p, at) => ({ ...p, at, score: asked.reduce((n, x) => n + (p.w.has(x) ? worth(x) : 0), 0) }))
    .filter((p) => p.score > 0).sort((a, b) => b.score - a.score).slice(0, keep).sort((a, b) => a.at - b.at).map(({ name, lieu, text }) => ({ name, lieu, text }));
}
