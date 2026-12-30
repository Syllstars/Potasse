// Cherche une version plus récente parmi celles que l'auteur a publiées sur GitHub. Rien n'est envoyé, à part la question.
const LATEST = "https://api.github.com/repos/Syllstars/Potasse/releases/latest";

export const isNewer = (a, b) => a.localeCompare(b, "en", { numeric: true }) > 0;

// null : déjà à jour. Lève une erreur si on ne peut pas le savoir (pas d'Internet, ou aucune version publiée).
export async function newer(version, url = LATEST) {
  const res = await fetch(url, { headers: { Accept: "application/vnd.github+json" }, signal: AbortSignal.timeout(15000) });
  if (!res.ok) throw new Error(`Aucune version publiée (${res.status}).`);
  const { tag_name, assets } = await res.json(), found = tag_name.replace(/^v/, "");
  if (!isNewer(found, version)) return null;
  const file = assets.find((a) => a.name === "Potasse-Installation.exe" && a.digest?.startsWith("sha256:"));
  if (!file) throw new Error("Cette version n'a pas d'installateur.");
  return { version: found, url: file.browser_download_url, size: file.size, sha256: file.digest.slice(7) };
}
