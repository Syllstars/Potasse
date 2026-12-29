// Lance l'application installée avec --verifier : elle charge la fenêtre et le moteur d'IA, lit une image, puis se ferme.
import { spawnSync } from "node:child_process";
const { status, stdout, stderr, error } = spawnSync(process.argv[2], ["--verifier", ...process.argv.slice(3)], { encoding: "utf8", timeout: 120000 });
console.log(stdout, stderr, error ?? "");
process.exit(status === 0 && stdout.includes("VERIFICATION OK") ? 0 : 1);
