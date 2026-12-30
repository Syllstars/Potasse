// Passer un texte d'un écran à une caméra, sans réseau : une suite de QR codes qui défile en boucle. Sert dans les deux sens, PC et téléphone.
// ./qr est la bibliothèque « qr » 0.5.4 de Paul Miller (licence MIT), copiée telle quelle.
import encodeQR from "./qr/index.js";
import decodeQR from "./qr/decode.js";

const RATE = 180; // ms par image : assez long pour qu'une caméra de téléphone voie chaque image au moins deux fois
export const seconds = (frames) => Math.ceil((frames.length * RATE * 1.3) / 1000);

// Base 45 : 2 octets en 3 caractères du jeu compact des QR codes.
const SET = "0123456789ABCDEFGHIJKLMNOPQRSTUVWXYZ $%*+-./:";
export function to45(bytes) {
  let out = "";
  for (let i = 0; i < bytes.length; i += 2) {
    const two = i + 1 < bytes.length, n = two ? bytes[i] * 256 + bytes[i + 1] : bytes[i];
    out += SET[n % 45] + SET[Math.floor(n / 45) % 45] + (two ? SET[Math.floor(n / 2025)] : "");
  }
  return out;
}
export function from45(text) {
  const out = [];
  for (let i = 0; i < text.length; i += 3) {
    const [a, b, c] = [...text.slice(i, i + 3)].map((x) => SET.indexOf(x));
    const n = a + b * 45 + (c ?? 0) * 2025;
    if (c === undefined) out.push(n); else out.push(n >> 8, n & 255);
  }
  return Uint8Array.from(out);
}

const through = (data, stream) => new Response(new Blob([data]).stream().pipeThrough(stream)).arrayBuffer();

// size : caractères par image. Moins il y en a, plus l'image est facile à lire.
export async function toFrames(text, size = 900) {
  const all = to45(new Uint8Array(await through(text, new CompressionStream("gzip"))));
  let h = 7; // distingue deux envois : une image d'un envoi précédent n'est jamais mélangée au nouveau
  for (const c of all) h = (h * 31 + c.charCodeAt(0)) % 1679616;
  const id = h.toString(36).toUpperCase().padStart(4, "0"), n = Math.ceil(all.length / size);
  return Array.from({ length: n }, (_, i) => `P${id}/${i}/${n}:${all.slice(i * size, (i + 1) * size)}`);
}

// Rassemble les images, dans n'importe quel ordre. add() renvoie la part déjà reçue ; text() vérifie et décompresse.
export function collector() {
  let id, parts = new Map(), n = 0;
  return {
    add(frame) {
      const [, from, i, total, data] = /^P(\w{4})\/(\d+)\/(\d+):([^]*)$/.exec(frame) ?? [];
      if (!from) return n ? parts.size / n : 0;
      if (from !== id) { id = from; parts = new Map(); n = +total; }
      parts.set(+i, data);
      return parts.size / n;
    },
    text: async () => new TextDecoder().decode(await through(from45(Array.from({ length: n }, (_, i) => parts.get(i)).join("")), new DecompressionStream("gzip"))),
  };
}

// Fait défiler les images dans un canvas. Renvoie de quoi arrêter.
export function play(canvas, frames) {
  let k = 0;
  const draw = () => {
    const rows = encodeQR(frames[k++ % frames.length], "raw", { ecc: "low", border: 4, encoding: "alphanumeric" }), unit = Math.max(4, Math.ceil(canvas.clientWidth * devicePixelRatio / rows.length));
    canvas.width = canvas.height = rows.length * unit;
    const pen = canvas.getContext("2d");
    pen.fillStyle = "#fff"; pen.fillRect(0, 0, canvas.width, canvas.height);
    pen.fillStyle = "#000"; rows.forEach((row, y) => row.forEach((on, x) => on && pen.fillRect(x * unit, y * unit, unit, unit)));
  };
  draw();
  const timer = setInterval(draw, RATE);
  return () => clearInterval(timer);
}

// Filme jusqu'à avoir tout reçu, puis rend le texte. onProgress(part reçue). Annulé par `signal`.
export async function watch(video, onProgress, signal) {
  if (!navigator.mediaDevices?.getUserMedia || !globalThis.DecompressionStream) throw new Error("Cet appareil est trop ancien pour filmer les codes. Mets-le à jour, puis réessaie.");
  let stream;
  try { stream = await navigator.mediaDevices.getUserMedia({ video: { facingMode: "environment", width: { ideal: 1280 }, height: { ideal: 720 } } }); } catch (e) {
    throw new Error(e.name === "NotFoundError" ? "Aucune caméra trouvée." : "La caméra est refusée. Autorise-la ; si rien n'est demandé, ferme complètement Potasse et rouvre-le.");
  }
  try {
    video.srcObject = stream;
    await video.play();
    const got = collector(), canvas = document.createElement("canvas"), pen = canvas.getContext("2d", { willReadFrequently: true });
    while (!signal.aborted) {
      const side = Math.min(video.videoWidth, video.videoHeight), size = Math.min(side, 900);
      if (side) {
        canvas.width = canvas.height = size;
        pen.drawImage(video, (video.videoWidth - side) / 2, (video.videoHeight - side) / 2, side, side, 0, 0, size, size);
        let frame;
        try { frame = decodeQR(pen.getImageData(0, 0, size, size)); } catch { /* image floue ou entre deux codes */ }
        if (frame) { const part = got.add(frame); onProgress(part); if (part === 1) return await got.text(); }
      }
      await new Promise((next) => setTimeout(next, 15));
    }
  } finally { stream.getTracks().forEach((t) => t.stop()); video.srcObject = null; }
}
