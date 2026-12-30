// Retrouve dans le document les phrases d'où vient une question, sans IA : marche aussi pour les questions déjà créées.
const plain = (s) => s.toLowerCase().normalize("NFD").replace(/[\u0300-\u036f]/g, "").replace(/œ/g, "oe");
// Six lettres suffisent à rapprocher « assimile » et « assimilation ». Les mots courts ne comptent pas, sauf les nombres et les sigles.
export const words = (s) => new Set((s.match(/[\p{L}\d]+/gu) ?? []).filter((w) => w.length > 3 || /\d|^\p{Lu}{2,}$/u.test(w)).map((w) => plain(w).slice(0, 6)));

// Les lignes d'un PDF coupent les phrases ; une ligne vide, une puce ou une majuscule après une ligne courte en commence une autre.
const sentences = (text) => text.replace(/-\n(?=\p{Ll})/gu, "").replace(/-\n(?=\d)/g, "-").replace(/\n(?=\s*[\p{Ll}\d(«,;:])/gu, " ")
  .split(/(?<=[.!?…]["»)]?)\s+(?=[\p{Lu}«"•–-])|\n+/u).map((s) => s.replace(/\s+/g, " ").replace(/ \d+\.$/, "").trim()).filter((s) => /\p{L}{2}/u.test(s));

// Prépare un texte une fois, puis cherche autant de questions qu'on veut. Renvoie "" si rien ne correspond assez.
export function finder(text, max = 420) {
  const list = sentences(text).map((s) => ({ s, w: words(s) })), seen = new Map();
  for (const { w } of list) for (const x of w) seen.set(x, (seen.get(x) ?? 0) + 1);
  const worth = (x) => Math.log(1 + list.length / seen.get(x)); // un mot rare désigne mieux le passage
  return (...clues) => {
    const wanted = [...words(clues.join(" "))].filter((x) => seen.has(x)), all = wanted.reduce((n, x) => n + worth(x), 0);
    let best = { score: 0, text: "" };
    list.forEach((_, i) => {
      const found = new Set();
      let part = "";
      for (let k = i; k < Math.min(i + 3, list.length); k++) {
        if (part && part.length + list[k].s.length > max) break;
        part += (part && " ") + list[k].s;
        list[k].w.forEach((x) => found.add(x));
        const score = wanted.reduce((n, x) => n + (found.has(x) ? worth(x) : 0), 0) / all - 0.06 * (k - i);
        if (score > best.score) best = { score, text: part };
      }
    });
    // ponytail: compare les mots, pas le sens ; demander le passage à l'IA si trop de questions n'en ont pas.
    return best.score < 0.4 ? "" : best.text.length > max * 1.5 ? best.text.slice(0, max * 1.5).replace(/\s\S*$/, " …") : best.text;
  };
}

// ponytail: compare les mots ; demander le numéro de l'idée à l'IA avec chaque question si trop peu sont reliées.
// Relie une question à une idée de la carte mentale (son numéro), ou à aucune si ce n'est pas net : mieux vaut une bulle sans résultat qu'un faux.
export function linker(carte) {
  const all = [carte.nom, ...(carte.enfants ?? []).map(function flat(n) { return [n.nom, ...n.enfants.map(flat)].join(" "); })].map(words), [heart, ...ideas] = all;
  // Un mot du titre, ou de plusieurs idées, distingue mal ; un mot du nom de l'idée compte plus que ceux de ses détails.
  const names = (carte.enfants ?? []).map((n) => words(n.nom)), worth = (x, i) => ((heart.has(x) ? 0.3 : 1) * (names[i].has(x) ? 1.7 : 1)) / ideas.filter((w) => w.has(x)).length;
  return (...clues) => {
    const asked = [...words(clues.join(" "))];
    const [a, b] = ideas.map((w, i) => ({ i, n: asked.reduce((n, x) => n + (w.has(x) ? worth(x, i) : 0), 0) })).sort((x, y) => y.n - x.n);
    return a && a.n >= 1.6 && a.n >= 1.5 * (b?.n ?? 0) ? a.i : null;
  };
}
