// Carte graphique : sa mémoire décide si l'IA peut y tourner, et quel modèle conseiller. Lue dans Windows, sans démarrer de pilote.
import { powershell } from "./transfer.js";

export const ENOUGH = 6; // Go. En dessous (PC de bureau courant, puce intégrée), rien ne change : tout reste sur le processeur.
// La base de registre garde aussi les cartes retirées : seules comptent celles que Windows voit maintenant.
const VRAM = `$names = @((Get-CimInstance Win32_VideoController).Name)
$sizes = @(Get-ItemProperty 'HKLM:\\SYSTEM\\CurrentControlSet\\Control\\Class\\{4d36e968-e325-11ce-bfc1-08002be10318}\\0*' -ErrorAction SilentlyContinue | Where-Object { $names -contains $_.DriverDesc } | ForEach-Object { $_.'HardwareInformation.qwMemorySize' } | Where-Object { $_ -is [long] -or $_ -is [ulong] })
[string](($sizes | Measure-Object -Maximum).Maximum)`;
export const gigabytes = (out) => Math.round((Number(out.trim()) || 0) / 2 ** 30);
export const videoMemory = async () => (process.platform === "win32" ? gigabytes(await powershell(VRAM)) : 0);

// Le modèle tient-il sur ce PC ? `vram` : modèle réservé à la carte graphique, bien trop lent sans elle.
export const suits = (model, { ram, vram, gpu }) => ram >= model.ram && (!model.vram || (gpu && vram >= model.vram));
// Le plus puissant qui tient en entier sur la carte. Sans carte suffisante, aucun conseil : Standard convient.
export const advised = (models, pc) => (pc.gpu ? models.filter((m) => m.advise && pc.vram >= m.advise && suits(m, pc)).at(-1)?.id : undefined);
