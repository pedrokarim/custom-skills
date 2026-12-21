#!/usr/bin/env node
// Assemble le dossier d'analyse en une page HTML locale et autonome : le rapport (report.md)
// avec ses graphiques posés dans le texte.
//
//   node render.mjs <dossier>
//
// Dans report.md, une ligne `<!-- chart:<id> -->` place un graphique à cet endroit :
//   kpis          chiffres clés de la dernière semaine complète, avec leur courbe
//   core-weekly   action cœur par semaine, dernière semaine complète mise en avant
//   actives-split actifs par semaine, habitués et nouveaux empilés
//   median        médiane par actif, semaine par semaine
//   daily         action cœur par jour (42 jours) et sa moyenne sur 7 jours
//   cohorts       carte de chaleur des cohortes
//   kinds         petits multiples des actions secondaires ; kinds:a,b pour choisir lesquelles
//   series:<nom>  une série de series/<nom>.json
//   group:<a>,<b> plusieurs séries de series/ côte à côte (petits multiples)
//
// Une série : {"label","unit","note","type":"column"|"line"|"ranked","highlight":[index],"points":[["2026-12-01",123,partiel?],…]}
// Pour "ranked", les points sont [["nom", valeur], …]. Aucun graphique placé : tous à la fin.
// Aucune dépendance.
import { readFileSync, writeFileSync, existsSync, readdirSync } from "node:fs";
import { join } from "node:path";

const dir = process.argv[2];
if (!dir) {
  console.error("usage : node render.mjs <dossier>");
  process.exit(1);
}
const read = (f) => readFileSync(join(dir, f), "utf8");
const esc = (s) => String(s).replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
const fmt = (n) => (Number.isFinite(n) ? Math.round(n).toLocaleString("fr-FR") : "–");
const pct = (a, b) => (b ? Math.round(((a - b) / b) * 100) : null);
const shortDate = (iso) => {
  const m = String(iso).match(/^\d{4}-(\d{2})-(\d{2})$/);
  return m ? `${m[2]}/${m[1]}` : String(iso);
};
const signed = (p) => (p === null ? "" : p > 0 ? `+${p} %` : p < 0 ? `−${-p} %` : "stable");

// Un maximum rond pour l'axe.
function niceMax(v) {
  if (v <= 0) return 1;
  const e = 10 ** Math.floor(Math.log10(v));
  for (const m of [1, 1.2, 1.5, 2, 2.5, 3, 4, 5, 6, 8, 10]) if (m * e >= v) return m * e;
  return 10 * e;
}

// ——— Graphiques SVG ———
const W = 640, H = 220, PL = 48, PR = 10, PT = 18, PB = 28;

function axes(max, labels, step, w, h) {
  const ph = h - PT - PB;
  const y = (v) => PT + ph * (1 - v / max);
  const grid = [0, max / 2, max].map((t) => `<line x1="${PL}" x2="${w - PR}" y1="${y(t)}" y2="${y(t)}" class="grid${t === 0 ? " base" : ""}"/><text x="${PL - 8}" y="${y(t) + 4}" class="tick" text-anchor="end">${fmt(t)}</text>`).join("");
  const every = Math.ceil(labels.length / (w < 500 ? 4 : 8));
  // Une date sur `every`, et la dernière si elle ne touche pas la précédente.
  const lastIdx = labels.length - 1;
  const shown = (i) => i % every === 0 || (i === lastIdx && lastIdx % every >= every / 2);
  const xs = labels.map((l, i) => (shown(i) ? `<text x="${PL + step * (i + 0.5)}" y="${h - 8}" class="tick" text-anchor="middle">${esc(shortDate(l))}</text>` : "")).join("");
  return { y, ph, svg: grid + xs };
}

// Barre à sommet arrondi, posée sur la ligne de base.
function barPath(x, yTop, w, yBase) {
  const h = Math.max(0, yBase - yTop);
  if (h <= 0) return "";
  const r = Math.min(4, w / 2, h);
  return `M${x},${yBase}V${yTop + r}Q${x},${yTop} ${x + r},${yTop}H${x + w - r}Q${x + w},${yTop} ${x + w},${yTop + r}V${yBase}Z`;
}

function columns({ points, highlight = [], labelled = [], unit = "", w = W, h = H }) {
  const max = niceMax(Math.max(...points.map((p) => p.value)));
  const step = (w - PL - PR) / points.length;
  const bw = Math.min(46, step * 0.64);
  const { y, ph, svg } = axes(max, points.map((p) => p.label), step, w, h);
  const marks = points
    .map((p, i) => {
      const on = highlight.includes(i);
      const cls = p.partial ? "m-partial" : on || !highlight.length ? "m-accent" : "m-muted";
      const x = PL + step * i + (step - bw) / 2;
      // Valeur écrite sur les barres mises en avant et sur celles qu'on veut repérer (le pic).
      const label = on || labelled.includes(i) ? `<text x="${x + bw / 2}" y="${y(p.value) - 7}" class="direct${on ? "" : " quiet"}" text-anchor="middle">${fmt(p.value)}</text>` : "";
      const tipText = `${shortDate(p.label)} · ${fmt(p.value)}${unit ? ` ${unit}` : ""}${p.partial ? " (en cours)" : ""}`;
      return `<path d="${barPath(x, y(p.value), bw, y(0))}" class="${cls}"/>${label}<rect x="${x - 3}" y="${PT}" width="${bw + 6}" height="${ph}" class="hit" data-tip="${esc(tipText)}"/>`;
    })
    .join("");
  return `<svg viewBox="0 0 ${w} ${h}" role="img">${svg}${marks}</svg>`;
}

function stacked({ points, names }) {
  const max = niceMax(Math.max(...points.map((p) => p.parts.reduce((s, v) => s + v, 0))));
  const step = (W - PL - PR) / points.length;
  const bw = Math.min(46, step * 0.64);
  const { y, ph, svg } = axes(max, points.map((p) => p.label), step, W, H);
  const marks = points
    .map((p, i) => {
      const x = PL + step * i + (step - bw) / 2;
      let base = 0;
      let out = "";
      const lastPart = p.parts.reduce((last, v, k) => (v > 0 ? k : last), -1);
      p.parts.forEach((v, k) => {
        if (v <= 0) return;
        const top = base + v;
        // 2 px de fond entre deux segments empilés.
        const yb = y(base) - (base > 0 ? 1 : 0);
        const yt = y(top) + (k === lastPart ? 0 : 1);
        const cls = `s${k + 1}${p.partial ? " is-partial" : ""}`;
        out += k === lastPart ? `<path d="${barPath(x, yt, bw, yb)}" class="${cls}"/>` : `<rect x="${x}" y="${yt}" width="${bw}" height="${Math.max(0, yb - yt)}" class="${cls}"/>`;
        base = top;
      });
      const tipText = `${shortDate(p.label)}${p.partial ? " (en cours)" : ""} · ${names.map((n, k) => `${n} ${fmt(p.parts[k])}`).join(" · ")}`;
      return out + `<rect x="${x - 3}" y="${PT}" width="${bw + 6}" height="${ph}" class="hit" data-tip="${esc(tipText)}"/>`;
    })
    .join("");
  const legend = names.map((n, k) => `<span class="key"><i class="s${k + 1}"></i>${esc(n)}</span>`).join("");
  return `<div class="legend">${legend}</div><svg viewBox="0 0 ${W} ${H}" role="img">${svg}${marks}</svg>`;
}

function line({ points, avg = null, unit = "", bars = false, w = W, h = H }) {
  const values = points.map((p) => p.value).concat(avg ? avg.filter((v) => v !== null) : []);
  const max = niceMax(Math.max(...values));
  const step = (w - PL - PR) / points.length;
  const { y, ph, svg } = axes(max, points.map((p) => p.label), step, w, h);
  const x = (i) => PL + step * (i + 0.5);
  const path = (vals) => "M" + vals.map((v, i) => (v === null ? null : `${x(i).toFixed(1)},${y(v).toFixed(1)}`)).filter(Boolean).join(" L");
  const full = points.filter((p) => !p.partial);
  const barsSvg = bars ? points.map((p, i) => `<path d="${barPath(x(i) - Math.min(9, step * 0.32), y(p.value), Math.min(18, step * 0.64), y(0))}" class="${p.partial ? "m-partial" : "m-soft"}"/>`).join("") : "";
  const main = bars ? "" : `<path d="${path(full.map((p) => p.value))}" class="ln"/>`;
  const avgSvg = avg ? `<path d="${path(avg)}" class="ln"/>` : "";
  const li = full.length - 1;
  const lastDot = !bars && li >= 0 ? `<circle cx="${x(li)}" cy="${y(full[li].value)}" r="4" class="dot"/>` : "";
  const hits = points
    .map((p, i) => {
      const tipText = `${shortDate(p.label)} · ${fmt(p.value)}${unit ? ` ${unit}` : ""}${avg && avg[i] !== null ? ` · moyenne sur 7 jours : ${fmt(avg[i])}` : ""}${p.partial ? " (en cours)" : ""}`;
      return `<rect x="${(x(i) - step / 2).toFixed(1)}" y="${PT}" width="${step.toFixed(1)}" height="${ph}" class="hit" data-x="${x(i).toFixed(1)}" data-tip="${esc(tipText)}"/>`;
    })
    .join("");
  return `<svg viewBox="0 0 ${w} ${h}" role="img">${svg}${barsSvg}${main}${avgSvg}${lastDot}<line class="cross" y1="${PT}" y2="${PT + ph}" x1="${PL}" x2="${PL}"/>${hits}</svg>`;
}

function ranked({ points, unit = "" }) {
  const sorted = [...points].sort((a, b) => b.value - a.value);
  const max = Math.max(...sorted.map((p) => p.value));
  const total = sorted.reduce((s, p) => s + p.value, 0);
  return `<div class="ranked">${sorted
    .map((p, i) => `<div class="rank-row" data-tip="${esc(`${p.label} · ${fmt(p.value)}${unit ? ` ${unit}` : ""} · ${Math.round((p.value / total) * 100)} % du total`)}"><span class="rank-name" title="${esc(p.label)}">${esc(p.label)}</span><span class="rank-track"><span class="rank-bar${i === 0 ? " is-top" : ""}" style="width:${((p.value / max) * 100).toFixed(1)}%"></span></span><span class="rank-value">${fmt(p.value)}</span></div>`)
    .join("")}</div>`;
}

function sparkline(values) {
  const w = 120, h = 36;
  const max = Math.max(...values, 1);
  const step = w / Math.max(1, values.length - 1);
  const pts = values.map((v, i) => [i * step, h - 4 - (h - 8) * (v / max)]);
  const last = pts.at(-1);
  return `<svg viewBox="0 0 ${w} ${h}" class="spark" preserveAspectRatio="none" aria-hidden="true"><path d="M${pts.map(([a, b]) => `${a.toFixed(1)},${b.toFixed(1)}`).join(" L")}" class="ln" vector-effect="non-scaling-stroke"/></svg><span class="spark-end" style="left:${((last[0] / w) * 100).toFixed(1)}%;top:${((last[1] / h) * 100).toFixed(1)}%"></span>`;
}

function inline(s) {
  return esc(s)
    .replace(/`([^`]+)`/g, "<code>$1</code>")
    .replace(/\*\*([^*]+)\*\*/g, "<strong>$1</strong>")
    .replace(/(^|[^*])\*([^*\s][^*]*)\*/g, "$1<em>$2</em>")
    .replace(/\[([^\]]+)\]\(([^)\s]+)\)/g, '<a href="$2">$1</a>');
}

// Petits multiples : autant de colonnes qu'il faut pour remplir chaque ligne.
function multiples(items) {
  const n = items.length;
  const cols = n <= 3 ? n : n % 3 === 0 ? 3 : n % 2 === 0 ? 2 : 3;
  return `<div class="multiples" style="--cols:${cols}">${items.join("")}</div>`;
}

function figure(title, body, { unit = "", note = "", scroll = true } = {}) {
  return `<figure class="viz"><figcaption><span class="viz-title">${esc(title)}</span>${unit ? `<span class="viz-unit">${esc(unit)}</span>` : ""}</figcaption><div class="plot${scroll ? " scroll" : ""}">${body}</div><p class="viz-note">${note ? inline(note) : ""}</p></figure>`;
}

// ——— Graphiques tirés de metrics.json ———
const charts = new Map();
const m = existsSync(join(dir, "metrics.json")) ? JSON.parse(read("metrics.json")) : null;
if (m) {
  const name = m.coreLabel ?? m.core;
  const Name = name[0].toUpperCase() + name.slice(1);
  const weeks = m.weekly;
  const full = weeks.filter((w) => !w.partial);
  const last = full.at(-1);
  const prev = full.at(-2);
  const lastIdx = weeks.indexOf(last);
  const wk = (w) => ({ label: w.week, partial: w.partial });

  if (last && prev) {
    const before = full.slice(-6, -2);
    const newAvg = before.length ? before.reduce((s, w) => s + w.newUsers, 0) / before.length : prev.newUsers;
    const tiles = [
      { label: Name, value: last.core, delta: signed(pct(last.core, prev.core)), sub: `contre ${fmt(prev.core)}`, series: full.map((w) => w.core), down: last.core < prev.core },
      { label: "Actifs", value: last.active, delta: signed(pct(last.active, prev.active)), sub: `contre ${fmt(prev.active)}`, series: full.map((w) => w.active), down: last.active < prev.active },
      { label: `${Name} par actif`, value: last.medianPerActive, delta: signed(pct(last.medianPerActive, prev.medianPerActive)), sub: `contre ${fmt(prev.medianPerActive)}, médiane`, series: full.map((w) => w.medianPerActive), down: last.medianPerActive < prev.medianPerActive },
      { label: "Nouveaux", value: last.newUsers, delta: "", sub: `contre ${newAvg.toFixed(1).replace(".", ",")} par semaine avant`, series: full.map((w) => w.newUsers), down: last.newUsers < newAvg },
    ];
    charts.set(
      "kpis",
      `<div class="kpis">${tiles
        .map((t) => `<div class="kpi"><span class="kpi-label">${esc(t.label)}</span><span class="kpi-value">${fmt(t.value)}</span><span class="kpi-delta${t.down ? " is-down" : ""}">${t.delta ? `<b>${esc(t.delta)}</b> ` : ""}${esc(t.sub)}</span><span class="spark-box">${sparkline(t.series)}</span></div>`)
        .join("")}</div><p class="kpi-foot">Semaine du ${shortDate(last.week)}, comparée à celle du ${shortDate(prev.week)} ; les courbes suivent toutes les semaines complètes. ${fmt(m.totals.activeLast7)} personnes actives ces 7 derniers jours, sur ${fmt(m.totals.everActive)} venues au moins une fois (${m.totals.activeLast7Share} %).</p>`,
    );
  }
  charts.set("core-weekly", figure(`${Name} par semaine`, columns({ points: weeks.map((w) => ({ ...wk(w), value: w.core })), highlight: lastIdx >= 0 ? [lastIdx] : [], labelled: [weeks.indexOf(full.reduce((a, b) => (b.core > a.core ? b : a), full[0]))], unit: name }), { unit: "semaines du lundi", note: "En couleur : la dernière semaine complète, avec le pic pour repère. Hachurée : la semaine en cours." }));
  charts.set("actives-split", figure("Actifs par semaine", stacked({ points: weeks.map((w) => ({ ...wk(w), parts: [w.returning, w.newUsers] })), names: ["Habitués", "Nouveaux"] }), { unit: "personnes" }));
  charts.set("median", figure(`${Name} par actif`, line({ points: full.map((w) => ({ label: w.week, value: w.medianPerActive })), unit: name }), { unit: "médiane, semaines complètes" }));
  const avg = m.daily.map((d, i) => (i < 6 || d.partial ? null : m.daily.slice(i - 6, i + 1).reduce((s, x) => s + x.core, 0) / 7));
  charts.set("daily", figure(`${Name} par jour`, line({ points: m.daily.map((d) => ({ label: d.day, value: d.core, partial: d.partial })), avg, bars: true, unit: name }), { unit: "42 derniers jours", note: "Barres : chaque jour. Courbe : moyenne sur 7 jours." }));

  const maxRet = Math.max(0, ...m.cohorts.map((c) => c.retention.length));
  const rows = m.cohorts
    .map((c) => {
      const cells = Array.from({ length: maxRet }, (_, i) => {
        const r = c.retention[i];
        if (!r) return `<td class="empty"></td>`;
        const level = Math.min(6, Math.round((r.share / 100) * 6));
        return `<td class="heat h${level}${r.partial ? " is-partial" : ""}${c.size < 5 ? " is-small" : ""}" data-tip="${esc(`Arrivés la semaine du ${shortDate(c.cohort)} (${c.size}) · S+${i + 1} : ${r.kept} encore actifs, ${r.share} %${r.partial ? " (semaine en cours)" : ""}`)}">${r.share}</td>`;
      }).join("");
      return `<tr><th scope="row">${esc(shortDate(c.cohort))}</th><td class="size">${c.size}</td>${cells}</tr>`;
    })
    .join("");
  charts.set("cohorts", figure("Ce qui reste de chaque cohorte", `<table class="cohorts"><thead><tr><th>Arrivée</th><th>Taille</th>${Array.from({ length: maxRet }, (_, i) => `<th>S+${i + 1}</th>`).join("")}</tr></thead><tbody>${rows}</tbody></table>`, { unit: "% encore actifs, semaine après semaine", note: "En italique et plus pâle : semaine en cours. En gris : cohortes de moins de 5 personnes." }));

  // `kinds` seul : toutes les actions secondaires utiles ; `kinds:a,b` : celles-là, dans cet ordre.
  const allKinds = Object.keys(full[0]?.kinds ?? {}).filter((k) => k !== m.core && full.some((w) => w.kinds[k].total >= 5));
  charts.set("kinds", (list) => {
    const kinds = list ? list.split(",").map((k) => k.trim()).filter((k) => full[0]?.kinds[k]) : allKinds;
    const labels = m.kindLabels ?? {};
    return multiples(kinds.map((k) => figure(labels[k] ?? k, line({ points: full.map((w) => ({ label: w.week, value: w.kinds[k].total })), w: 300, h: 190 }), { unit: "par semaine", scroll: false })));
  });
}

// ——— Séries des autres sources ———
const seriesDir = join(dir, "series");
const series = new Map();
if (existsSync(seriesDir)) for (const f of readdirSync(seriesDir).filter((f) => f.endsWith(".json")).sort()) series.set(f.replace(/\.json$/, ""), JSON.parse(readFileSync(join(seriesDir, f), "utf8")));
function seriesChart(key, small = false) {
  const s = series.get(key);
  if (!s) return `<p class="viz-note">Série introuvable : ${esc(key)}</p>`;
  const points = s.points.map(([label, value, partial]) => ({ label, value, partial: Boolean(partial) }));
  const size = small ? { w: 300, h: 190 } : {};
  const body = s.type === "ranked" ? ranked({ points, unit: s.unit }) : s.type === "line" ? line({ points, unit: s.unit, ...size }) : columns({ points, highlight: s.highlight ?? [], unit: s.unit, ...size });
  return figure(s.label, body, { unit: s.unit, note: s.note, scroll: !small && s.type !== "ranked" });
}

// ——— Markdown réduit ———
const placed = new Set();
function placeholder(id) {
  placed.add(id);
  if (id.startsWith("series:")) return seriesChart(id.slice(7));
  if (id.startsWith("group:")) return multiples(id.slice(6).split(",").map((k) => seriesChart(k.trim(), true)));
  const [key, arg] = id.split(/:(.*)/s);
  const chart = charts.get(key);
  if (typeof chart === "function") return chart(arg);
  return chart ?? `<p class="viz-note">Graphique inconnu : ${esc(id)}</p>`;
}
function markdown(md) {
  const out = [];
  const lines = md.replace(/\r/g, "").split("\n");
  let i = 0;
  while (i < lines.length) {
    const line = lines[i];
    if (!line.trim()) { i++; continue; }
    const ph = line.match(/^<!--\s*chart:(\S+)\s*-->$/);
    if (ph) { out.push(placeholder(ph[1])); i++; continue; }
    // Tout autre commentaire HTML est une note de rédaction : il ne s'affiche pas.
    if (line.startsWith("<!--")) { while (i < lines.length && !lines[i].includes("-->")) i++; i++; continue; }
    const h = line.match(/^(#{1,4})\s+(.*)/);
    if (h) { out.push(`<h${h[1].length}>${inline(h[2])}</h${h[1].length}>`); i++; continue; }
    if (line.startsWith("|")) {
      const block = [];
      while (i < lines.length && lines[i].startsWith("|")) block.push(lines[i++]);
      const cells = (l) => l.replace(/^\||\|$/g, "").split("|").map((c) => c.trim());
      const [head, , ...body] = block;
      out.push(`<div class="table-scroll"><table class="data"><thead><tr>${cells(head).map((c) => `<th>${inline(c)}</th>`).join("")}</tr></thead><tbody>${body.map((r) => `<tr>${cells(r).map((c) => `<td>${inline(c)}</td>`).join("")}</tr>`).join("")}</tbody></table></div>`);
      continue;
    }
    if (/^\s*([-*]|\d+\.)\s/.test(line)) {
      const ordered = /^\s*\d+\./.test(line);
      const items = [];
      while (i < lines.length && /^\s*([-*]|\d+\.)\s/.test(lines[i])) {
        let item = lines[i++].replace(/^\s*([-*]|\d+\.)\s/, "");
        while (i < lines.length && /^\s{2,}\S/.test(lines[i]) && !/^\s*([-*]|\d+\.)\s/.test(lines[i])) item += " " + lines[i++].trim();
        items.push(`<li>${inline(item)}</li>`);
      }
      out.push(ordered ? `<ol>${items.join("")}</ol>` : `<ul>${items.join("")}</ul>`);
      continue;
    }
    const para = [];
    while (i < lines.length && lines[i].trim() && !/^(#|\||<!--|\s*([-*]|\d+\.)\s)/.test(lines[i])) para.push(lines[i++]);
    // Le paragraphe qui suit le titre est le verdict : il passe en chapeau.
    const isLead = out.length === 1 && out[0].startsWith("<h1");
    out.push(`<p${isLead ? ' class="lead"' : ""}>${inline(para.join(" "))}</p>`);
  }
  return out.join("\n");
}

const report = existsSync(join(dir, "report.md")) ? read("report.md") : "# Analyse\n\nreport.md manquant.";
const title = (report.match(/^#\s+(.*)/m) ?? [, "Analyse"])[1];
let body = markdown(report);
if (!placed.size) body += `\n<h2>Graphiques</h2>\n${[...charts.values()].map((c) => (typeof c === "function" ? c() : c)).join("\n")}\n${[...series.keys()].map((k) => seriesChart(k)).join("\n")}`;

// Couleurs : palette de référence validée du skill dataviz (bleu, orange) et sa rampe bleue
// pour les cohortes ; le sombre a ses propres pas, pas une inversion.
const html = `<!doctype html>
<html lang="fr"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1">
<title>${esc(title)}</title>
<style>
:root{color-scheme:light;
  --bg:#f5f3ef;--surface:#ffffff;--ink:#1b1a18;--ink-2:#5c574f;--ink-3:#7a746b;--line:#e7e2da;--line-2:#d5cdc1;
  --accent:#257de0;--accent-soft:#b6d5f8;--muted:#cbd3dd;--s1:#257de0;--s2:#f47230;--down:#b4400b;
  --h0:#eef4fc;--h1:#cce3fd;--h2:#9dc8f7;--h3:#6aabf1;--h4:#519ced;--h5:#1b64be;--h6:#0f4a96;
  --h0-ink:#1b1a18;--h1-ink:#1b1a18;--h2-ink:#1b1a18;--h3-ink:#1b1a18;--h4-ink:#1b1a18;--h5-ink:#ffffff;--h6-ink:#ffffff}
@media (prefers-color-scheme:dark){:root{color-scheme:dark;
  --bg:#131211;--surface:#1c1b19;--ink:#efebe5;--ink-2:#aea79d;--ink-3:#8c857b;--line:#2c2a27;--line-2:#3b3834;
  --accent:#338ced;--accent-soft:#1f3e66;--muted:#3b434e;--s1:#338ced;--s2:#e76624;--down:#f2925f;
  --h0:#1c2531;--h1:#0e3d7e;--h2:#0f4a96;--h3:#1757ac;--h4:#1b64be;--h5:#519ced;--h6:#84b9f3;
  --h0-ink:#efebe5;--h1-ink:#ffffff;--h2-ink:#ffffff;--h3-ink:#ffffff;--h4-ink:#ffffff;--h5-ink:#0f0f0f;--h6-ink:#0f0f0f}}
*{box-sizing:border-box}
html{background:var(--bg)}
body{margin:0;color:var(--ink);font:16.5px/1.62 "Segoe UI Variable Text","Segoe UI",system-ui,-apple-system,"Helvetica Neue",sans-serif;font-variant-numeric:tabular-nums}
main{max-width:920px;margin:0 auto;padding:64px 28px 110px}
h1{font:700 clamp(32px,5vw,52px)/1.04 "Segoe UI Variable Display","Segoe UI",system-ui,sans-serif;letter-spacing:-.025em;margin:0 0 22px;max-width:18ch}
h2{font:650 25px/1.25 "Segoe UI Variable Display","Segoe UI",system-ui,sans-serif;letter-spacing:-.012em;margin:72px 0 14px}
h3{font-size:18px;margin:28px 0 8px}
p,li{max-width:68ch}
p{margin:0 0 14px}
.lead{font-size:clamp(18.5px,2.1vw,22px);line-height:1.5;max-width:58ch;margin:0 0 36px;color:var(--ink)}
ul,ol{padding-left:22px;margin:0 0 16px}li{margin:7px 0}
ol li{padding-left:4px}ol li::marker{font-weight:700;color:var(--accent)}
a{color:var(--accent)}strong{font-weight:650}
code{font-family:inherit;font-size:.93em;background:var(--line);padding:1px 6px;border-radius:5px;overflow-wrap:anywhere}
.table-scroll{overflow-x:auto;overflow-y:hidden;margin:18px 0 24px}
table.data{border-collapse:collapse;font-size:14.5px;min-width:100%}
table.data th,table.data td{padding:9px 12px;border-bottom:1px solid var(--line);text-align:right;white-space:nowrap}
table.data th:first-child,table.data td:first-child{text-align:left}
table.data th{color:var(--ink-2);font-weight:600;border-bottom-color:var(--line-2)}
table.data tbody tr:hover td{background:var(--surface)}
.kpis{display:grid;grid-template-columns:repeat(4,minmax(0,1fr));gap:1px;background:var(--line);border:1px solid var(--line);border-radius:16px;overflow:hidden;margin:0 0 12px}
.kpi{background:var(--surface);padding:20px 20px 16px;display:flex;flex-direction:column;gap:6px;min-width:0}
.kpi-label{font-size:14px;color:var(--ink-2);line-height:1.3}
.kpi-value{font:700 36px/1 "Segoe UI Variable Display","Segoe UI",system-ui,sans-serif;letter-spacing:-.025em;margin-top:2px}
.kpi-delta{font-size:13.5px;color:var(--ink-2);line-height:1.35}.kpi-delta b{font-weight:650;color:var(--ink)}.kpi-delta.is-down b{color:var(--down)}
.spark-box{position:relative;display:block;height:36px;margin-top:auto;padding-top:10px;box-sizing:content-box}
.spark{display:block;width:100%;height:36px}.spark .ln{stroke-width:1.75}
.spark-end{position:absolute;width:8px;height:8px;margin:5px 0 0 -4px;border-radius:50%;background:var(--accent);box-shadow:0 0 0 2px var(--surface);transform:translateY(-4px)}
.kpi-foot{font-size:14px;color:var(--ink-2);margin:0}
figure.viz{margin:24px 0 32px;background:var(--surface);border:1px solid var(--line);border-radius:16px;padding:20px 22px 16px;min-width:0}
figcaption{display:flex;flex-wrap:wrap;align-items:baseline;gap:2px 10px;margin-bottom:12px}
.viz-title{font-weight:650;font-size:16.5px}.viz-unit{color:var(--ink-3);font-size:14px}
.viz-note{color:var(--ink-3);font-size:13.5px;margin:10px 0 0}
.plot{position:relative;min-width:0}
.plot svg{display:block;width:100%;height:auto;overflow:visible}
.grid{stroke:var(--line);stroke-width:1}.grid.base{stroke:var(--line-2)}
.tick{fill:var(--ink-3);font-size:11.5px}.direct{fill:var(--ink);font-size:12.5px;font-weight:650}.direct.quiet{fill:var(--ink-2);font-weight:500}
.m-accent{fill:var(--accent)}.m-muted{fill:var(--muted)}.m-soft{fill:var(--accent-soft)}
.m-partial{fill:url(#hatch);stroke:var(--line-2);stroke-width:1}
.s1{fill:var(--s1);background:var(--s1)}.s2{fill:var(--s2);background:var(--s2)}
.is-partial{opacity:.45}
.ln{fill:none;stroke:var(--accent);stroke-width:2;stroke-linejoin:round;stroke-linecap:round}
.dot{fill:var(--accent);stroke:var(--surface);stroke-width:2}
.hit{fill:transparent}
.cross{stroke:var(--ink-3);stroke-width:1;stroke-dasharray:3 3;pointer-events:none;opacity:0}.cross.on{opacity:1}
.legend{display:flex;gap:18px;font-size:14px;color:var(--ink-2);margin:-4px 0 6px}
.key{display:inline-flex;align-items:center;gap:7px}.key i{width:12px;height:12px;border-radius:3px;display:inline-block}
.multiples{display:grid;grid-template-columns:repeat(var(--cols,2),minmax(0,1fr));gap:16px;margin:24px 0 32px}
/* Petits multiples : titre, graphique et note alignés d'une carte à l'autre. */
.multiples figure.viz{margin:0;display:grid;grid-template-rows:subgrid;grid-row:span 3;row-gap:0}.multiples figcaption{flex-direction:column;gap:0}.multiples .tick{font-size:14px}.multiples .direct{font-size:15px}
.viz-note:empty{display:none}.multiples .viz-note:empty{display:block;margin:0}
.ranked{display:grid;gap:8px}
.rank-row{display:grid;grid-template-columns:minmax(0,10em) minmax(0,1fr) 4.2em;align-items:center;gap:14px;font-size:14.5px}
.rank-name{overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
.rank-track{height:16px;min-width:0}
.rank-bar{display:block;height:100%;background:var(--muted);border-radius:0 4px 4px 0}.rank-bar.is-top{background:var(--accent)}
.rank-value{text-align:right;color:var(--ink-2)}
table.cohorts{border-collapse:separate;border-spacing:3px;font-size:13.5px}
table.cohorts th{color:var(--ink-2);font-weight:600;padding:4px 8px;text-align:center;white-space:nowrap}
table.cohorts th:first-child,table.cohorts tbody th{text-align:left;padding-left:0}
table.cohorts td{min-width:50px;height:36px;text-align:center;border-radius:6px}
table.cohorts td.size{color:var(--ink-2);text-align:right;padding-right:12px;min-width:0}
.heat.h0{background:var(--h0);color:var(--h0-ink)}.heat.h1{background:var(--h1);color:var(--h1-ink)}.heat.h2{background:var(--h2);color:var(--h2-ink)}.heat.h3{background:var(--h3);color:var(--h3-ink)}
.heat.h4{background:var(--h4);color:var(--h4-ink)}.heat.h5{background:var(--h5);color:var(--h5-ink)}.heat.h6{background:var(--h6);color:var(--h6-ink)}
.heat.is-partial{opacity:.5;font-style:italic}.heat.is-small{background:var(--line);color:var(--ink-2)}
.plot.scroll{overflow-x:auto;overflow-y:hidden}
#tip{position:fixed;z-index:10;pointer-events:none;background:var(--ink);color:var(--bg);font-size:13px;line-height:1.4;padding:7px 10px;border-radius:8px;max-width:min(320px,80vw);opacity:0;transition:opacity .12s}
#tip.on{opacity:1}
@media (max-width:760px){.multiples{grid-template-columns:minmax(0,1fr)}main{padding:40px 18px 80px}h2{margin-top:56px}.kpis{grid-template-columns:repeat(2,minmax(0,1fr))}.kpi{padding:16px 14px 12px}.kpi-value{font-size:32px}figure.viz{padding:16px 14px 12px}.plot.scroll>svg{min-width:540px}.kpi-label{min-height:2.6em}.ranked{gap:12px}.rank-row{grid-template-columns:minmax(0,1fr) auto;gap:4px 10px}.rank-name{white-space:normal}.rank-track{grid-column:1/-1;grid-row:2;height:10px}.rank-value{grid-column:2;grid-row:1}}
@media (prefers-reduced-motion:reduce){#tip{transition:none}}
</style></head><body>
<svg width="0" height="0" style="position:absolute" aria-hidden="true"><defs><pattern id="hatch" width="6" height="6" patternUnits="userSpaceOnUse" patternTransform="rotate(45)"><line x1="0" y1="0" x2="0" y2="6" style="stroke:var(--accent);stroke-width:2;opacity:.4"/></pattern></defs></svg>
<main>
${body}
</main>
<div id="tip" role="status"></div>
<script>
// Infobulle et repère vertical : tout élément porteur de data-tip.
const tip = document.getElementById("tip");
const hideCross = () => document.querySelectorAll(".cross.on").forEach((c) => c.classList.remove("on"));
document.addEventListener("pointermove", (e) => {
  const t = e.target.closest("[data-tip]");
  hideCross();
  if (!t) { tip.classList.remove("on"); return; }
  tip.textContent = t.dataset.tip;
  tip.classList.add("on");
  const r = tip.getBoundingClientRect();
  tip.style.left = Math.max(8, Math.min(e.clientX + 14, innerWidth - r.width - 8)) + "px";
  tip.style.top = (e.clientY - r.height - 12 < 8 ? e.clientY + 18 : e.clientY - r.height - 12) + "px";
  if (t.dataset.x) { const c = t.closest("svg").querySelector(".cross"); if (c) { c.setAttribute("x1", t.dataset.x); c.setAttribute("x2", t.dataset.x); c.classList.add("on"); } }
});
document.addEventListener("pointerleave", () => { tip.classList.remove("on"); hideCross(); });
addEventListener("scroll", () => { tip.classList.remove("on"); hideCross(); }, { passive: true });
</script>
</body></html>`;
writeFileSync(join(dir, "index.html"), html);
console.log(`écrit : ${join(dir, "index.html")}`);
