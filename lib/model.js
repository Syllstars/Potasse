// Télécharge une seule fois le modèle d'IA choisi, ou l'installateur d'une nouvelle version (update.js) : les seuls accès à Internet de l'application.
import fs from "node:fs";
import path from "node:path";
import { createHash } from "node:crypto";
import { pipeline } from "node:stream/promises";
import { Readable, Transform } from "node:stream";

// Qwen 3.5 et 3.6 (licence Apache 2.0), publiés par Docker sur https://hub.docker.com/r/ai/qwen3.5 et https://hub.docker.com/r/ai/qwen3.6
const REPO = "ai/qwen3.5";
// `ram` : mémoire du PC, en Go, sous laquelle le modèle n'est pas proposé (un PC de 16 Go en annonce un peu moins).
// `vram` : Go de carte graphique obligatoires. `advise` : Go de carte graphique à partir desquels le modèle est conseillé (gpu.js).
export const MODELS = [
  { id: "standard", file: "modele.gguf", name: "Standard", note: "Pour les PC modestes.", size: 2740937888, ram: 0, sha256: "00fe7986ff5f6b463e62455821146049db6f9313603938a70800d1fb69ef11a4" },
  { id: "puissant", file: "modele-puissant.gguf", name: "Plus puissant", note: "Environ deux fois plus lent. Pour un PC récent avec 16 Go de mémoire.", size: 5680522464, ram: 14, advise: 8, sha256: "03b74727a860a56338e042c4420bb3f04b2fec5734175f4cb9fa853daf52b7e8" },
  { id: "expert", file: "modele-expert.gguf", name: "Expert", note: "Tourne sur la carte graphique, qui doit avoir 20 Go.", repo: "ai/qwen3.6", size: 16817244384, ram: 14, vram: 19, advise: 19, sha256: "5ed60d0af4650a854b1755bd392f9aef4872643dc25a254bc68043fa638392a0" },
];

export async function download({ size, sha256, url, repo = REPO }, target, onProgress, signal) {
  const partial = target + ".part";
  let done = fs.existsSync(partial) ? fs.statSync(partial).size : 0;
  if (done > size) { fs.rmSync(partial); done = 0; }
  const { bavail, bsize } = fs.statfsSync(path.dirname(partial));
  if (bavail * bsize < size - done + 500e6) throw new Error(`Il faut environ ${Math.ceil((size + 500e6) / 1e9)} Go libres sur le disque.`);
  if (done < size) {
    const auth = url ? null : await fetch(`https://auth.docker.io/token?service=registry.docker.io&scope=repository:${repo}:pull`, { signal });
    if (auth && !auth.ok) throw new Error(`Téléchargement refusé (${auth.status}).`);
    const token = auth && (await auth.json()).token;
    const res = await fetch(url ?? `https://registry-1.docker.io/v2/${repo}/blobs/sha256:${sha256}`, { signal, headers: { ...(token && { Authorization: `Bearer ${token}` }), ...(done && { Range: `bytes=${done}-` }) } });
    if (!res.ok) throw new Error(`Téléchargement refusé (${res.status}).`);
    if (res.status !== 206) done = 0;
    const count = new Transform({ transform(chunk, _, next) { done += chunk.length; onProgress(done / size); next(null, chunk); } });
    await pipeline(Readable.fromWeb(res.body), count, fs.createWriteStream(partial, { flags: res.status === 206 ? "a" : "w" }), { signal });
  }
  const hash = createHash("sha256");
  await pipeline(fs.createReadStream(partial), hash);
  if (hash.digest("hex") !== sha256) { fs.rmSync(partial); throw new Error("Le fichier téléchargé est abîmé. Relance le téléchargement."); }
  fs.renameSync(partial, target);
}
