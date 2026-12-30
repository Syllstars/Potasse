// Temps restant avant qu'un document soit prêt, en minutes : ceux qui passent avant lui comptent aussi. 0 : pas encore mesuré.
// `queue` : { id, left } dans l'ordre de passage, `left` en parties ; la synthèse finale compte pour une demi-partie.
export function minutesLeft(queue, id, pace) {
  const at = queue.findIndex((d) => d.id === id);
  return pace && at >= 0 ? Math.ceil(queue.slice(0, at + 1).reduce((n, d) => n + d.left + 0.5, 0) * pace / 60000) : 0;
}
// Moyenne qui suit les dernières parties : la vitesse change selon ce que fait le PC.
export const newPace = (old, ms) => (old ? old * 0.7 + ms * 0.3 : ms);
// Durée d'une étape de création, comparée à une partie de cours. Mesuré avec Qwen 3.5 4B : 185 s la partie, 179, 115, 115, 53 et 170 s l'étape.
export const EFFORT = { quiz: 1, vraifaux: 0.6, erreur: 0.6, exercices: 0.3, examen: 0.9 };
