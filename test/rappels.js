// Rappels de révision pour le calendrier de l'iPhone : un fichier par heure et par choix de jours, rangés dans docs/rappels.
// Des fichiers prêts à l'avance, parce qu'un iPhone n'ouvre bien un calendrier que depuis une vraie adresse https.
// À relancer après un changement ici : node test/rappels.js
import fs from "node:fs";
import { pathToFileURL } from "node:url";

// Premier jour : un lundi, ou un samedi pour le week-end. L'heure est sans fuseau : celle du téléphone.
export const DAYS = { jours: ["20261228", "FREQ=DAILY"], semaine: ["20261228", "FREQ=WEEKLY;BYDAY=MO,TU,WE,TH,FR"], weekend: ["20270102", "FREQ=WEEKLY;BYDAY=SA,SU"] };
export const TIMES = Array.from({ length: 32 }, (_, i) => `${String(7 + (i >> 1)).padStart(2, "0")}${i % 2 ? "30" : "00"}`); // de 7 h à 22 h 30
export const ics = (time, days) => ["BEGIN:VCALENDAR", "VERSION:2.0", "PRODID:-//Potasse//FR", "BEGIN:VEVENT", `UID:${time}-${days}@potasse`, "DTSTAMP:20261228T000000Z",
  `DTSTART:${DAYS[days][0]}T${time}00`, "DURATION:PT15M", `RRULE:${DAYS[days][1]}`, "SUMMARY:Réviser avec Potasse", "DESCRIPTION:Ouvre Potasse depuis son icône.", "TRANSP:TRANSPARENT",
  "BEGIN:VALARM", "ACTION:DISPLAY", "DESCRIPTION:Réviser avec Potasse", "TRIGGER:PT0M", "END:VALARM", "END:VEVENT", "END:VCALENDAR", ""].join("\r\n");
export const all = Object.keys(DAYS).flatMap((days) => TIMES.map((time) => [`${time}-${days}.ics`, ics(time, days)]));

if (import.meta.url === pathToFileURL(process.argv[1]).href) {
  const dir = new URL("../docs/rappels/", import.meta.url);
  fs.rmSync(dir, { recursive: true, force: true });
  fs.mkdirSync(dir);
  for (const [name, text] of all) fs.writeFileSync(new URL(name, dir), text);
}
