// Nom affiché d'un cours à partir du nom de fichier : « Membranes 4_DDP_diapo_2026-27 » devient « 4. DDP » dans le dossier Membranes.
// Un nom choisi par l'étudiant (named) n'est jamais modifié.
export function title({ name, folder, named }) {
  if (named) return name;
  const clean = name.replace(/_/g, " ").replace(/\b(diapo(rama)?s?|(CM ?)?20\d\d([-–](20)?\d\d)?)\b/gi, " ").replace(/\s+/g, " ").replace(/^[\s-]+|[\s-]+$/g, "") || name;
  if (!folder || !clean.toLowerCase().startsWith(folder.toLowerCase() + " ")) return clean;
  const rest = clean.slice(folder.length).replace(/^[\s:-]+/, "").replace(/^(\d{1,2})[\s.-]+(?=\S)/, "$1. ");
  return rest.replace(/^(\d+\. )?\p{L}/u, (s) => s.toUpperCase()) || clean;
}
