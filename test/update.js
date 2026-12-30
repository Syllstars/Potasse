// Sous Windows : installe la dernière version publiée, y met un cours, puis installe le fichier donné par-dessus, comme le bouton « Mettre à jour ».
import assert from "node:assert/strict";
import { execFileSync, spawnSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";

const old = path.resolve("ancienne.exe"), data = path.join(process.env.APPDATA, "Potasse"), programs = path.join(process.env.LOCALAPPDATA, "Programs");
const res = await fetch("https://github.com/Syllstars/Potasse/releases/latest/download/Potasse-Installation.exe");
assert.ok(res.ok, `Téléchargement refusé (${res.status}).`);
fs.writeFileSync(old, Buffer.from(await res.arrayBuffer()));
const verify = () => {
  const dir = fs.readdirSync(programs).find((d) => fs.existsSync(path.join(programs, d, "Potasse.exe")));
  const { status, stdout, stderr } = spawnSync(path.join(programs, dir, "Potasse.exe"), ["--verifier"], { encoding: "utf8", timeout: 180000 });
  console.log(stdout, stderr);
  assert.equal(status, 0);
  return stdout;
};

execFileSync(old, ["/S"]);
verify();
const id = "11111111-2222-3333-4444-555555555555", fiche = path.join(data, "fiches", id + ".json"), settings = path.join(data, "reglages.json");
const text = "La mitose produit deux cellules identiques.";
fs.writeFileSync(fiche, JSON.stringify({ id, name: "Mitose", folder: "Biologie", folderId: id, date: "2026-01-01T00:00:00.000Z", unit: "page", chunks: [{ from: 1, to: 1, text }], parts: [{ titre: "Mitose", resume: text, points: [text], definitions: [], cartes: [], quiz: [], exercices: [], carte: { nom: "Mitose", enfants: [] } }], synthesis: null }));
fs.writeFileSync(settings, JSON.stringify({ ...(fs.existsSync(settings) && JSON.parse(fs.readFileSync(settings, "utf8"))), theme: "dark" }));
const before = fs.readFileSync(fiche, "utf8");

execFileSync(path.resolve(process.argv[2]), ["/S"]);
const out = verify(), { version } = JSON.parse(fs.readFileSync("package.json", "utf8"));
assert.match(out, new RegExp(`version ${version.replaceAll(".", "\\.")} 1 cours`));
assert.equal(fs.readFileSync(fiche, "utf8"), before);
assert.equal(JSON.parse(fs.readFileSync(settings, "utf8")).theme, "dark");
console.log("MISE A JOUR OK");
