#!/usr/bin/env node
// Assemble le dossier d'analyse en une page HTML locale : le rapport (report.md), puis les
// graphiques tirés de metrics.json et des séries de sources (series/*.json).
//
//   node render.mjs <dossier>
//
// Une série de source : {"label":"…","unit":"…","note":"…","points":[["2026-12-01",123],…]}
// Aucune dépendance. La page est autonome : elle s'ouvre sans serveur.
import { readFileSync, writeFileSync, existsSync, readdirSync } from "node:fs";
import { join } from "node:path";

const dir = process.argv[2];
if (!dir) {
  console.error("usage : node render.mjs <dossier>");
  process.exit(1);
}
const read = (f) => readFileSync(join(dir, f), "utf8");
const esc = (s) => String(s).replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");

// Markdown réduit : titres, paragraphes, listes, tableaux, gras, italique, code, liens.
function inline(s) {
  return esc(s)
    .replace(/`([^`]+)`/g, "<code>$1</code>")
    .replace(/\*\*([^*]+)\*\*/g, "<strong>$1</strong>")
    .replace(/(^|[^*])\*([^*\s][^*]*)\*/g, "$1<em>$2</em>")
    .replace(/\[([^\]]+)\]\(([^)\s]+)\)/g, '<a href="$2">$1</a>');
}
function markdown(md) {
  const out = [];
  const lines = md.replace(/\r/g, "").split("\n");
  let i = 0;
  while (i < lines.length) {
    const line = lines[i];
    if (!line.trim()) { i++; continue; }
    const h = line.match(/^(#{1,4})\s+(.*)/);
    if (h) { out.push(`<h${h[1].length}>${inline(h[2])}</h${h[1].length}>`); i++; continue; }
    if (line.startsWith("|")) {
      const block = [];
      while (i < lines.length && lines[i].startsWith("|")) block.push(lines[i++]);
      const cells = (l) => l.replace(/^\||\|$/g, "").split("|").map((c) => c.trim());
      const [head, , ...body] = block;
      out.push(`<div class="table"><table><thead><tr>${cells(head).map((c) => `<th>${inline(c)}</th>`).join("")}</tr></thead><tbody>${body.map((r) => `<tr>${cells(r).map((c) => `<td>${inline(c)}</td>`).join("")}</tr>`).join("")}</tbody></table></div>`);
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
    if (line.startsWith(">")) {
      const block = [];
      while (i < lines.length && lines[i].startsWith(">")) block.push(lines[i++].replace(/^>\s?/, ""));
      out.push(`<blockquote>${inline(block.join(" "))}</blockquote>`);
      continue;
    }
    const para = [];
    while (i < lines.length && lines[i].trim() && !/^(#|\||>|\s*([-*]|\d+\.)\s)/.test(lines[i])) para.push(lines[i++]);
    out.push(`<p>${inline(para.join(" "))}</p>`);
  }
  return out.join("\n");
}

// Histogramme en SVG : une barre par point, la dernière valeur partielle en clair.
function bars({ title, unit, note, points }) {
  const W = 720, H = 180, padL = 44, padB = 26, padT = 12;
  const max = Math.max(1, ...points.map((p) => p.value));
  const step = (W - padL) / Math.max(1, points.length);
  const bw = Math.max(2, step * 0.72);
  const y = (v) => padT + (H - padT - padB) * (1 - v / max);
  const ticks = [0, max / 2, max].map((v) => Math.round(v));
  const labelEvery = Math.ceil(points.length / 8);
  const rects = points
    .map((p, i) => {
      const x = padL + i * step + (step - bw) / 2;
      const label = i % labelEvery === 0 ? `<text x="${x + bw / 2}" y="${H - 8}" class="axis" text-anchor="middle">${esc(p.label.slice(5))}</text>` : "";
      return `<rect x="${x.toFixed(1)}" y="${y(p.value).toFixed(1)}" width="${bw.toFixed(1)}" height="${(H - padB - y(p.value)).toFixed(1)}" class="${p.partial ? "bar partial" : "bar"}"><title>${esc(p.label)} : ${p.value.toLocaleString("fr-FR")}${p.partial ? " (partiel)" : ""}</title></rect>${label}`;
    })
    .join("");
  const grid = ticks.map((t) => `<line x1="${padL}" x2="${W}" y1="${y(t)}" y2="${y(t)}" class="grid"/><text x="${padL - 6}" y="${y(t) + 4}" class="axis" text-anchor="end">${t.toLocaleString("fr-FR")}</text>`).join("");
  return `<figure><figcaption><strong>${esc(title)}</strong>${unit ? ` <span class="unit">${esc(unit)}</span>` : ""}</figcaption><div class="chart"><svg viewBox="0 0 ${W} ${H}" role="img" aria-label="${esc(title)}">${grid}${rects}</svg></div>${note ? `<p class="note">${inline(note)}</p>` : ""}</figure>`;
}

const charts = [];
if (existsSync(join(dir, "metrics.json"))) {
  const m = JSON.parse(read("metrics.json"));
  const label = m.coreLabel ?? m.core;
  const wk = m.weekly.map((w) => ({ label: w.week, partial: w.partial }));
  charts.push(bars({ title: `${label[0].toUpperCase()}${label.slice(1)} par semaine`, unit: "", points: m.weekly.map((w, i) => ({ ...wk[i], value: w.core })) }));
  charts.push(bars({ title: "Actifs par semaine", unit: "personnes", points: m.weekly.map((w, i) => ({ ...wk[i], value: w.active })) }));
  charts.push(bars({ title: "Nouveaux par semaine", unit: "personnes, premier geste", points: m.weekly.map((w, i) => ({ ...wk[i], value: w.newUsers })) }));
  charts.push(bars({ title: "Médiane par actif", unit: "volume par personne", points: m.weekly.map((w, i) => ({ ...wk[i], value: w.medianPerActive })) }));
  charts.push(bars({ title: `${label[0].toUpperCase()}${label.slice(1)} par jour`, unit: "42 derniers jours", points: m.daily.map((d) => ({ label: d.day, value: d.core, partial: d.partial })) }));
}
const seriesDir = join(dir, "series");
if (existsSync(seriesDir)) {
  for (const f of readdirSync(seriesDir).filter((f) => f.endsWith(".json")).sort()) {
    const s = JSON.parse(readFileSync(join(seriesDir, f), "utf8"));
    charts.push(bars({ title: s.label, unit: s.unit, note: s.note, points: s.points.map(([label, value, partial]) => ({ label, value, partial: Boolean(partial) })) }));
  }
}

const report = existsSync(join(dir, "report.md")) ? read("report.md") : "# Analyse\n\nreport.md manquant.";
const title = (report.match(/^#\s+(.*)/m) ?? [, "Analyse"])[1];
const html = `<!doctype html>
<html lang="fr"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1">
<title>${esc(title)}</title>
<style>
:root{color-scheme:light dark;--fg:#1d1b19;--muted:#6b645d;--bg:#faf8f5;--line:#e4dfd8;--bar:#c4573f;--soft:#e9b8a9}
@media (prefers-color-scheme:dark){:root{--fg:#ece8e2;--muted:#a59d94;--bg:#171513;--line:#2f2b27;--bar:#e67260;--soft:#6b3a31}}
*{box-sizing:border-box}body{margin:0;background:var(--bg);color:var(--fg);font:16px/1.55 system-ui,-apple-system,"Segoe UI",sans-serif}
main{max-width:860px;margin:0 auto;padding:40px 20px 80px}h1{font-size:30px;line-height:1.2;margin:0 0 8px}h2{font-size:21px;margin:40px 0 10px}h3{font-size:17px;margin:24px 0 6px}
p,li{max-width:72ch}a{color:var(--bar)}code{font-size:.9em;background:var(--line);padding:1px 5px;border-radius:4px;word-break:break-word}
blockquote{margin:16px 0;padding:4px 16px;border-left:3px solid var(--line);color:var(--muted)}
.table{overflow-x:auto;overflow-y:hidden;margin:12px 0}table{border-collapse:collapse;font-size:14px;min-width:100%}th,td{padding:6px 10px;border-bottom:1px solid var(--line);text-align:right;white-space:nowrap}th:first-child,td:first-child{text-align:left}th{color:var(--muted);font-weight:600}
figure{margin:28px 0}figcaption{margin-bottom:6px}.unit,.note{color:var(--muted);font-size:14px}.chart{overflow-x:auto;overflow-y:hidden}svg{width:100%;min-width:560px;height:auto;display:block}
.bar{fill:var(--bar)}.bar.partial{fill:var(--soft)}.grid{stroke:var(--line)}.axis{fill:var(--muted);font-size:11px}
</style></head><body><main>
${markdown(report)}
${charts.length ? `<h2>Graphiques</h2><p class="note">Barre claire : période en cours, pas encore terminée. Survoler une barre pour lire sa valeur.</p>${charts.join("\n")}` : ""}
</main></body></html>`;
writeFileSync(join(dir, "index.html"), html);
console.log(`écrit : ${join(dir, "index.html")}`);
