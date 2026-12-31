// Paquet de cartes pour Anki (.apkg) : une base SQLite et une liste de médias, dans un zip. Tout se fait sur ce PC.
// Chaque question garde le même identifiant d'un envoi à l'autre : Anki la met à jour, sans doublon ni perte de progression.
import fs from "node:fs";
import path from "node:path";
import { createHash, randomUUID } from "node:crypto";
import { DatabaseSync } from "node:sqlite";
import { zipSync, strToU8 } from "fflate";
import { esc, linked } from "./export.js";

const MODEL = 1767175200000; // identifiant du type de carte « Potasse » : le changer dédoublerait toutes les cartes chez l'étudiant
const FIELDS = ["Question", "Réponse", "Source"];
const number = (text) => parseInt(createHash("sha1").update(text).digest("hex").slice(0, 12), 16); // tient dans un entier JavaScript
const LETTERS = "ABCDEFGH";

// Les questions d'un cours, en [identifiant, question, réponse, source], sans celles signalées comme fausses.
export function notes(deck) {
  return linked(deck).flatMap((part, p) => {
    const make = (list, t, sides) => list.flatMap((item, i) => {
      if (item.retire) return [];
      const place = [deck.name, part.lieu].filter(Boolean).join(", ");
      return [[`potasse/${deck.id}/${t}${p}/${i}`, ...sides(item), esc(place) + (item.extrait ? `<br>«\u00a0${esc(item.extrait)}\u00a0»` : "")]];
    });
    return [
      ...make(part.cartes, "c", (c) => [esc(c.question), esc(c.reponse)]),
      ...make(part.quiz, "q", (q) => {
        const right = q.choix[q.bonne], more = [q.pourquoi, q.explication].filter(Boolean).map(esc).join("<br>");
        if (q.genre === "erreur") return [`Trouve l'erreur :<br>${esc(q.question)}`, `<b>${esc(q.choix[0])}</b> est faux, il fallait <b>${esc(right)}</b>.<br>${more}`];
        if (q.choix.length === 2) return [`Vrai ou faux ?<br>${esc(q.question)}`, `<b>${esc(right)}</b><br>${more}`];
        return [`${esc(q.question)}<br><br>${q.choix.map((c, k) => `${LETTERS[k]}. ${esc(c)}`).join("<br>")}`, `<b>${LETTERS[q.bonne]}. ${esc(right)}</b><br>${more}`];
      }),
    ];
  });
}

// Tables lues par toutes les versions d'Anki (schéma 11).
const SCHEMA = `
CREATE TABLE col (id integer primary key, crt integer, mod integer, scm integer, ver integer, dty integer, usn integer, ls integer, conf text, models text, decks text, dconf text, tags text);
CREATE TABLE notes (id integer primary key, guid text, mid integer, mod integer, usn integer, tags text, flds text, sfld integer, csum integer, flags integer, data text);
CREATE TABLE cards (id integer primary key, nid integer, did integer, ord integer, mod integer, usn integer, type integer, queue integer, due integer, ivl integer, factor integer, reps integer, lapses integer, left integer, odue integer, odid integer, flags integer, data text);
CREATE TABLE revlog (id integer primary key, cid integer, usn integer, ease integer, ivl integer, lastIvl integer, factor integer, time integer, type integer);
CREATE TABLE graves (usn integer, oid integer, type integer);`;

const model = {
  id: MODEL, name: "Potasse", type: 0, mod: 1767175200, usn: -1, sortf: 0, did: 1, req: [[0, "any", [0]]], tags: [], vers: [], latexPre: "", latexPost: "",
  flds: FIELDS.map((name, ord) => ({ name, ord, sticky: false, rtl: false, font: "Arial", size: 20, media: [] })),
  tmpls: [{ name: "Carte 1", ord: 0, did: null, bqfmt: "", bafmt: "", qfmt: "{{Question}}", afmt: '{{FrontSide}}<hr id="answer">{{Réponse}}<div class="source">{{Source}}</div>' }],
  css: ".card{font:20px/1.5 system-ui,sans-serif;text-align:left;max-width:640px;margin:auto;padding:12px}.source{margin-top:1.2em;font-size:.75em;opacity:.75}",
};
const deckRow = (id, name) => ({ id, name, mod: 1767175200, usn: -1, desc: "", dyn: 0, collapsed: false, browserCollapsed: false, conf: 1, extendNew: 0, extendRev: 0, newToday: [0, 0], revToday: [0, 0], lrnToday: [0, 0], timeToday: [0, 0] });
const conf = { id: 1, name: "Default", mod: 0, usn: 0, maxTaken: 60, autoplay: true, timer: 0, replayq: true, dyn: false, new: { delays: [1, 10], ints: [1, 4, 0], initialFactor: 2500, order: 1, perDay: 20, bury: false }, rev: { perDay: 200, ease4: 1.3, ivlFct: 1, maxIvl: 36500, bury: false, hardFactor: 1.2 }, lapse: { delays: [10], mult: 0, minInt: 1, leechFails: 8, leechAction: 0 } };

// Écrit le paquet dans `file` et renvoie le nombre de cartes. decks : cours avec leur nom affiché.
export function toAnki(decks, file, now = Date.now()) {
  const sheets = decks.map((d) => ({ name: ["Potasse", d.folder, d.name].filter(Boolean).map((s) => s.replaceAll("::", ":")).join("::"), notes: notes(d) })).filter((s) => s.notes.length);
  const count = sheets.reduce((n, s) => n + s.notes.length, 0), tmp = path.join(path.dirname(file), `${randomUUID()}.anki2`);
  if (!count) return 0;
  const db = new DatabaseSync(tmp), sec = Math.floor(now / 1000);
  try {
    db.exec(SCHEMA);
    db.exec("BEGIN");
    const rows = Object.fromEntries([deckRow(1, "Default"), ...sheets.map((s) => deckRow(number(s.name), s.name))].map((d) => [d.id, d]));
    db.prepare("INSERT INTO col VALUES (1,?,?,?,11,0,0,0,?,?,?,?,'{}')").run(sec, now, now, JSON.stringify({ curDeck: 1, activeDecks: [1], curModel: MODEL, nextPos: count + 1, schedVer: 2 }), JSON.stringify({ [MODEL]: model }), JSON.stringify(rows), JSON.stringify({ 1: conf }));
    const note = db.prepare("INSERT INTO notes VALUES (?,?,?,?,-1,' Potasse ',?,?,?,0,'')"), card = db.prepare("INSERT INTO cards VALUES (?,?,?,0,?,-1,0,0,?,0,0,0,0,0,0,0,0,'')");
    let n = 0;
    for (const s of sheets) for (const [guid, ...fields] of s.notes) {
      const id = now + n++, first = fields[0].replace(/<[^>]*>/g, "");
      note.run(id, guid, MODEL, sec, fields.join("\x1f"), first, parseInt(createHash("sha1").update(first).digest("hex").slice(0, 8), 16));
      card.run(id, id, number(s.name), sec, n);
    }
    db.exec("COMMIT");
    db.close();
    fs.writeFileSync(file, zipSync({ "collection.anki2": new Uint8Array(fs.readFileSync(tmp)), media: strToU8("{}") }));
  } finally {
    if (db.isOpen !== false) try { db.close(); } catch { /* déjà fermée */ }
    fs.rmSync(tmp, { force: true });
  }
  return count;
}
