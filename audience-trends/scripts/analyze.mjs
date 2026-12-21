#!/usr/bin/env node
// Calcule les tendances d'usage à partir d'un export d'activité au format JSONL.
//
// Une ligne par action : {"u":"<utilisateur, de préférence haché>","t":"<date ISO>","k":"<type>","n":<quantité, 1 par défaut>}
//
//   node analyze.mjs activity.jsonl --core pack_open --label "boosters ouverts" --out <dossier> [--now 2026-12-21] [--tz-offset 60]
//
// --core   : l'action qui définit « jouer » (ouvrir un booster, écouter un titre, poster…).
//            Un utilisateur est « actif » une semaine s'il l'a faite au moins une fois.
// --label  : nom lisible de cette action dans le rapport (« boosters ouverts »).
// --kind-labels : noms lisibles des autres types, « market_sale=Ventes,trade=Échanges ».
// --since : ignorer ce qui précède (essais avant le lancement), date ISO.
// --tz-offset : décalage en minutes ajouté aux dates avant de les ranger (60 = Paris en hiver).
//
// Écrit <out>/metrics.json et <out>/tables.md. Aucune dépendance.
import { readFileSync, writeFileSync, mkdirSync } from "node:fs";
import { join } from "node:path";

const args = process.argv.slice(2);
const option = (name, fallback) => {
  const i = args.indexOf(`--${name}`);
  return i >= 0 ? args[i + 1] : fallback;
};
const input = args.find((a, i) => !a.startsWith("--") && !args[i - 1]?.startsWith("--"));
const core = option("core");
const coreLabel = option("label", core);
const kindLabels = Object.fromEntries(
  (option("kind-labels", "") || "").split(",").filter(Boolean).map((pair) => pair.split("=").map((x) => x.trim())),
);
const out = option("out", ".");
const tzOffset = Number(option("tz-offset", "0")) * 60_000;
if (!input || !core) {
  console.error("usage : node analyze.mjs activity.jsonl --core <type> --out <dossier> [--now <date>] [--tz-offset <minutes>]");
  process.exit(1);
}

const DAY = 86_400_000;
const WEEK = 7 * DAY;
const now = new Date(option("now", new Date().toISOString())).getTime() + tzOffset;
const since = option("since") ? new Date(option("since")).getTime() : -Infinity;

const rows = [];
for (const line of readFileSync(input, "utf8").split("\n")) {
  if (!line.trim()) continue;
  const r = JSON.parse(line);
  const t = new Date(r.t).getTime() + tzOffset;
  if (Number.isNaN(t) || t > now || t < since) continue;
  rows.push({ u: String(r.u), t, k: String(r.k), n: Number(r.n ?? 1) });
}
if (!rows.some((r) => r.k === core)) {
  console.error(`aucune ligne de type « ${core} » : vérifier --core (types présents : ${[...new Set(rows.map((r) => r.k))].join(", ")})`);
  process.exit(1);
}
rows.sort((a, b) => a.t - b.t);

// Semaines du lundi au lundi, dans le fuseau demandé.
const mondayOf = (t) => {
  const d = new Date(t);
  d.setUTCHours(0, 0, 0, 0);
  return d.getTime() - ((d.getUTCDay() + 6) % 7) * DAY;
};
const dayOf = (t) => {
  const d = new Date(t);
  d.setUTCHours(0, 0, 0, 0);
  return d.getTime();
};
const iso = (t) => new Date(t).toISOString().slice(0, 10);
const median = (xs) => {
  if (!xs.length) return 0;
  const s = [...xs].sort((a, b) => a - b);
  const m = Math.floor(s.length / 2);
  return s.length % 2 ? s[m] : Math.round((s[m - 1] + s[m]) / 2);
};

const firstCore = new Map();
for (const r of rows) if (r.k === core && !firstCore.has(r.u)) firstCore.set(r.u, r.t);

const kinds = [...new Set(rows.map((r) => r.k))].sort();
const weeks = new Map();
for (const r of rows) {
  const w = mondayOf(r.t);
  if (!weeks.has(w)) weeks.set(w, { kinds: new Map(), coreByUser: new Map() });
  const wk = weeks.get(w);
  const k = wk.kinds.get(r.k) ?? { total: 0, users: new Set() };
  k.total += r.n;
  k.users.add(r.u);
  wk.kinds.set(r.k, k);
  if (r.k === core) wk.coreByUser.set(r.u, (wk.coreByUser.get(r.u) ?? 0) + r.n);
}

const weekKeys = [];
for (let w = mondayOf(rows[0].t); w <= mondayOf(now); w += WEEK) weekKeys.push(w);

const weekly = weekKeys.map((w) => {
  const wk = weeks.get(w) ?? { kinds: new Map(), coreByUser: new Map() };
  const perUser = [...wk.coreByUser.values()];
  const total = perUser.reduce((s, n) => s + n, 0);
  const top5 = [...perUser].sort((a, b) => b - a).slice(0, 5).reduce((s, n) => s + n, 0);
  const newUsers = [...wk.coreByUser.keys()].filter((u) => mondayOf(firstCore.get(u)) === w).length;
  const days = Math.min(7, Math.max(0, (now - w) / DAY));
  return {
    week: iso(w),
    days: Math.round(days * 10) / 10,
    partial: days < 7,
    core: total,
    active: perUser.length,
    newUsers,
    returning: perUser.length - newUsers,
    medianPerActive: median(perUser),
    top5Share: total ? Math.round((top5 / total) * 100) : 0,
    kinds: Object.fromEntries(kinds.map((k) => [k, { total: wk.kinds.get(k)?.total ?? 0, users: wk.kinds.get(k)?.users.size ?? 0 }])),
  };
});

// Cohortes : semaine du premier geste « core », puis part encore active chaque semaine suivante.
const activeByWeek = new Map(weekKeys.map((w) => [w, new Set(weeks.get(w)?.coreByUser.keys() ?? [])]));
const cohorts = weekKeys
  .map((w) => {
    const members = [...firstCore.entries()].filter(([, t]) => mondayOf(t) === w).map(([u]) => u);
    if (!members.length) return null;
    const retention = [];
    for (let next = w + WEEK; next <= mondayOf(now); next += WEEK) {
      const active = activeByWeek.get(next) ?? new Set();
      const kept = members.filter((u) => active.has(u)).length;
      retention.push({ week: iso(next), kept, share: Math.round((kept / members.length) * 100), partial: now - next < WEEK });
    }
    return { cohort: iso(w), size: members.length, retention };
  })
  .filter(Boolean);

// Série quotidienne des 42 derniers jours.
const daily = [];
for (let d = dayOf(now) - 41 * DAY; d <= dayOf(now); d += DAY) {
  const users = new Set();
  let total = 0;
  for (const r of rows) {
    if (r.k !== core || r.t < d || r.t >= d + DAY) continue;
    users.add(r.u);
    total += r.n;
  }
  daily.push({ day: iso(d), core: total, active: users.size, partial: now - d < DAY });
}

const last7 = new Set(rows.filter((r) => r.k === core && r.t >= now - 7 * DAY).map((r) => r.u));
const full = weekly.filter((w) => !w.partial);
const last = full.at(-1);
const prev = full.at(-2);
const peak = full.reduce((best, w) => (w.core > (best?.core ?? -1) ? w : best), null);
const pct = (a, b) => (b ? Math.round(((a - b) / b) * 100) : null);

// Signaux automatiques : des faits à vérifier, pas des conclusions.
const signals = [];
if (last && prev) {
  const change = pct(last.core, prev.core);
  if (change !== null && change <= -15) signals.push({ level: "warn", id: "core_drop", text: `Volume « ${coreLabel} » en baisse de ${-change} % sur la dernière semaine complète (${prev.core} → ${last.core}).` });
  if (change !== null && change >= 15) signals.push({ level: "good", id: "core_rise", text: `Volume « ${coreLabel} » en hausse de ${change} % sur la dernière semaine complète (${prev.core} → ${last.core}).` });
  const activeChange = pct(last.active, prev.active);
  const medianChange = pct(last.medianPerActive, prev.medianPerActive);
  if (Math.abs(activeChange ?? 0) < 10 && (medianChange ?? 0) <= -15)
    signals.push({ level: "warn", id: "intensity_drop", text: `Autant d'actifs (${prev.active} → ${last.active}) mais moins d'usage par personne (médiane ${prev.medianPerActive} → ${last.medianPerActive}) : lassitude plutôt que départs.` });
  if ((activeChange ?? 0) <= -15) signals.push({ level: "warn", id: "actives_drop", text: `Actifs en baisse de ${-activeChange} % (${prev.active} → ${last.active}).` });
}
if (peak && last && peak !== last) signals.push({ level: "info", id: "vs_peak", text: `Dernière semaine complète ${-pct(last.core, peak.core)} % sous le pic (${peak.week} : ${peak.core}).` });
const recentNew = full.slice(-2).reduce((s, w) => s + w.newUsers, 0);
const earlierNew = full.slice(-6, -2);
const earlierAvg = earlierNew.length ? earlierNew.reduce((s, w) => s + w.newUsers, 0) / earlierNew.length : 0;
if (full.length >= 4 && recentNew <= Math.max(2, earlierAvg * 0.5))
  signals.push({ level: "warn", id: "acquisition_stall", text: `Acquisition à l'arrêt : ${recentNew} arrivée(s) sur les deux dernières semaines complètes, contre ${earlierAvg.toFixed(1)} par semaine avant.` });
if (last && last.top5Share >= 50) signals.push({ level: "warn", id: "concentration", text: `Les 5 plus gros utilisateurs font ${last.top5Share} % du volume : l'activité tient sur quelques personnes.` });
// La plus grosse cohorte (souvent le lancement) : une cohorte de deux personnes ne dit rien.
const biggest = cohorts.reduce((best, c) => (c.size > (best?.size ?? 0) ? c : best), null);
if (biggest) {
  const lastFull = biggest.retention.filter((r) => !r.partial).at(-1);
  if (lastFull) signals.push({ level: "info", id: "biggest_cohort", text: `Plus grosse cohorte (${biggest.cohort}, ${biggest.size} personnes) : ${lastFull.share} % encore actives la semaine du ${lastFull.week}.` });
}

const metrics = {
  generatedAt: new Date().toISOString(),
  core,
  coreLabel,
  kindLabels,
  now: iso(now),
  totals: { everActive: firstCore.size, activeLast7: last7.size, activeLast7Share: firstCore.size ? Math.round((last7.size / firstCore.size) * 100) : 0 },
  weekly,
  cohorts,
  daily,
  signals,
};
mkdirSync(out, { recursive: true });
writeFileSync(join(out, "metrics.json"), JSON.stringify(metrics, null, 2));

// Tableaux prêts à coller dans le rapport.
const otherKinds = kinds.filter((k) => k !== core);
const lines = [];
lines.push(`| Semaine du | ${coreLabel} | Actifs | Nouveaux | Revenus | Médiane / actif | Part des 5 premiers | ${otherKinds.map((k) => kindLabels[k] ?? k).join(" | ")} |`);
lines.push(`|---|---|---|---|---|---|---|${otherKinds.map(() => "---|").join("")}`);
for (const w of weekly) {
  const label = w.partial ? `${w.week} (${w.days} j)` : w.week;
  lines.push(`| ${label} | ${w.core} | ${w.active} | ${w.newUsers} | ${w.returning} | ${w.medianPerActive} | ${w.top5Share} % | ${otherKinds.map((k) => w.kinds[k].total).join(" | ")} |`);
}
lines.push("");
const maxRet = Math.max(0, ...cohorts.map((c) => c.retention.length));
lines.push(`| Cohorte | Taille | ${Array.from({ length: maxRet }, (_, i) => `S+${i + 1}`).join(" | ")} |`);
lines.push(`|---|---|${Array.from({ length: maxRet }, () => "---|").join("")}`);
for (const c of cohorts) {
  const cells = Array.from({ length: maxRet }, (_, i) => {
    const r = c.retention[i];
    return r ? `${r.share} %${r.partial ? "*" : ""}` : "";
  });
  lines.push(`| ${c.cohort} | ${c.size} | ${cells.join(" | ")} |`);
}
lines.push("");
lines.push("\\* semaine en cours, pas encore terminée.");
lines.push("");
lines.push(`Actifs sur les 7 derniers jours : ${last7.size} sur ${firstCore.size} personnes venues au moins une fois (${metrics.totals.activeLast7Share} %).`);
writeFileSync(join(out, "tables.md"), lines.join("\n") + "\n");

for (const s of signals) console.log(`[${s.level}] ${s.text}`);
console.log(`écrit : ${join(out, "metrics.json")}, ${join(out, "tables.md")}`);
