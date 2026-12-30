// Ce que le PC a de nouveau depuis le dernier envoi vers le téléphone, quand cela attend depuis au moins `wait` jours. null sinon.
// `sent` : { [id du document]: date du dernier envoi }. Vide tant que rien n'a été envoyé : pas de rappel à qui n'utilise pas le téléphone.
// ponytail: une partie de cours finie après l'envoi ne compte pas, seuls les documents et les entraînements ont une date.
export function unsent(decks, sets, sent, now = Date.now(), wait = 7) {
  if (!Object.keys(sent).length) return null;
  const here = new Set(decks.map((d) => d.id));
  const dates = [
    ...decks.filter((d) => d.parts.length && !sent[d.id]).map((d) => d.date),
    ...sets.filter((s) => s.kind !== "examen" && [...s.quiz, ...s.exercices].some(({ id }) => here.has(id) && !(sent[id] >= s.date))).map((s) => s.date),
  ].sort();
  const days = Math.floor((now - Date.parse(dates[0])) / 864e5);
  return days >= wait ? { n: dates.length, days } : null;
}
