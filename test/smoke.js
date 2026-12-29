// Lance l'application installée avec --verifier : elle charge la fenêtre et le moteur d'IA, lit une image, puis se ferme.
// Avec --avec-ia, télécharge aussi le modèle, écrit une fiche et corrige une réponse.
import { spawnSync } from "node:child_process";
const { status, signal, stdout, stderr, error } = spawnSync(process.argv[2], ["--verifier", ...process.argv.slice(3)], { encoding: "utf8", timeout: 1200000 });
console.log(stdout, stderr, error ?? "", `Code de sortie : ${status ?? signal}`);
process.exit(status === 0 && stdout.includes("VERIFICATION OK") ? 0 : 1);
