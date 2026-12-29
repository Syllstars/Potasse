// Télécharge une seule fois le modèle d'IA (2,7 Go). C'est le seul accès à Internet de l'application.
import fs from "node:fs";
import path from "node:path";
import { createHash } from "node:crypto";
import { pipeline } from "node:stream/promises";
import { Readable, Transform } from "node:stream";

// Qwen 3.5 4B (licence Apache 2.0), publié par Docker sur https://hub.docker.com/r/ai/qwen3.5
const REPO = "ai/qwen3.5";
export const SHA256 = "00fe7986ff5f6b463e62455821146049db6f9313603938a70800d1fb69ef11a4";
export const SIZE = 2740937888;

export async function download(target, onProgress, signal) {
  const partial = target + ".part";
  let done = fs.existsSync(partial) ? fs.statSync(partial).size : 0;
  if (done > SIZE) { fs.rmSync(partial); done = 0; }
  const { bavail, bsize } = fs.statfsSync(path.dirname(partial));
  if (bavail * bsize < SIZE - done + 500e6) throw new Error("Il faut environ 3,5 Go libres sur le disque.");
  if (done < SIZE) {
    const auth = await fetch(`https://auth.docker.io/token?service=registry.docker.io&scope=repository:${REPO}:pull`, { signal });
    if (!auth.ok) throw new Error(`Téléchargement refusé (${auth.status}).`);
    const { token } = await auth.json();
    const res = await fetch(`https://registry-1.docker.io/v2/${REPO}/blobs/sha256:${SHA256}`, { signal, headers: { Authorization: `Bearer ${token}`, ...(done && { Range: `bytes=${done}-` }) } });
    if (!res.ok) throw new Error(`Téléchargement refusé (${res.status}).`);
    if (res.status !== 206) done = 0;
    const count = new Transform({ transform(chunk, _, next) { done += chunk.length; onProgress(done / SIZE); next(null, chunk); } });
    await pipeline(Readable.fromWeb(res.body), count, fs.createWriteStream(partial, { flags: res.status === 206 ? "a" : "w" }), { signal });
  }
  const hash = createHash("sha256");
  await pipeline(fs.createReadStream(partial), hash);
  if (hash.digest("hex") !== SHA256) { fs.rmSync(partial); throw new Error("Le fichier téléchargé est abîmé. Relance le téléchargement."); }
  fs.renameSync(partial, target);
}
