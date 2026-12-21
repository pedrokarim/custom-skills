// À lancer dans un onglet dash.cloudflare.com déjà connecté, par evaluate_script (sourcePath).
// Lit la configuration posée juste avant dans la page :
//   window.trendConfig = { zone: "exemple.com", hosts: ["exemple.com", "www.exemple.com"], days: 30, countries: ["FR", "BE"] }
// `countries` est facultatif. Rend un objet JSON : totaux de la zone, pages HTML des hôtes
// demandés jour par jour, et ce qui compose le trafic des dernières 20 heures.
async () => {
  const cfg = window.trendConfig;
  if (!cfg?.zone) return { error: "window.trendConfig.zone manquant" };
  if (location.pathname.startsWith("/login")) return { error: "Cloudflare demande une connexion : laisser l'utilisateur se connecter dans cet onglet, sans le fermer" };
  const days = cfg.days ?? 30;
  const api = async (path, init) => {
    const r = await fetch(path, { credentials: "include", ...init });
    return { status: r.status, body: await r.json().catch(() => null) };
  };
  const gql = async (query, variables) => {
    const { status, body } = await api("/api/v4/graphql", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ query, variables }) });
    if (!body || body.errors) throw new Error(`graphql ${status} : ${body?.errors?.[0]?.message ?? "réponse vide"}`);
    return body.data.viewer.zones[0];
  };

  const zones = await api(`/api/v4/zones?name=${encodeURIComponent(cfg.zone)}`);
  if (zones.status === 403) return { error: "403 : la session du tableau de bord n'est pas ouverte dans cet onglet" };
  const zone = zones.body?.result?.[0];
  if (!zone) return { error: `zone ${cfg.zone} introuvable pour ce compte` };
  const z = zone.id;
  const day = 864e5;
  const isoDate = (t) => new Date(t).toISOString().slice(0, 10);

  // 1. Totaux de la zone : TOUS les sous-domaines et tous les robots confondus.
  const totals = await gql(
    `query($z:String!,$a:Date!,$b:Date!){viewer{zones(filter:{zoneTag:$z}){g:httpRequests1dGroups(limit:400,filter:{date_geq:$a,date_leq:$b},orderBy:[date_ASC]){dimensions{date} uniq{uniques} sum{requests pageViews threats responseStatusMap{edgeResponseStatus requests}}}}}}`,
    { z, a: isoDate(Date.now() - days * day), b: isoDate(Date.now()) },
  );
  const zoneDaily = totals.g.map((g) => {
    let s5 = 0;
    for (const x of g.sum.responseStatusMap) if (x.edgeResponseStatus >= 500) s5 += x.requests;
    return { day: g.dimensions.date, uniques: g.uniq.uniques, requests: g.sum.requests, pageViews: g.sum.pageViews, threats: g.sum.threats, errors5xx: s5 };
  });

  // 2. Pages HTML servies aux visiteurs (requestSource eyeball) des seuls hôtes demandés.
  //    Données échantillonnées : des comptes ronds, à lire comme une tendance.
  const hosts = cfg.hosts?.length ? cfg.hosts : [cfg.zone];
  const filterBase = `requestSource:"eyeball",clientRequestHTTPHost_in:$h,edgeResponseContentTypeName:"html"${cfg.countries?.length ? ",clientCountryName_in:$c" : ""}`;
  const vars = cfg.countries?.length ? ",$c:[string!]" : "";
  // Fenêtres de 7 jours : un jour coupé par deux fenêtres revient deux fois, on additionne.
  const hostByDay = new Map();
  const windowDays = 7;
  for (let end = 0; end < days; end += windowDays) {
    const a = new Date(Date.now() - Math.min(days, end + windowDays) * day).toISOString();
    const b = new Date(Date.now() - end * day).toISOString();
    const g = await gql(
      `query($z:String!,$a:Time!,$b:Time!,$h:[string!]${vars}){viewer{zones(filter:{zoneTag:$z}){g:httpRequestsAdaptiveGroups(limit:100,filter:{datetime_geq:$a,datetime_lt:$b,${filterBase}},orderBy:[date_ASC]){count dimensions{date}}}}}`,
      { z, a, b, h: hosts, c: cfg.countries },
    );
    for (const x of g.g) hostByDay.set(x.dimensions.date, (hostByDay.get(x.dimensions.date) ?? 0) + x.count);
  }
  const hostDaily = [...hostByDay.entries()].sort(([x], [y]) => x.localeCompare(y)).map(([day, htmlRequests]) => ({ day, htmlRequests }));

  // 3. Composition des 20 dernières heures sur ces hôtes : robots, pays, pages.
  const a = new Date(Date.now() - 20 * 3600e3).toISOString();
  const b = new Date().toISOString();
  const mix = await gql(
    `query($z:String!,$a:Time!,$b:Time!,$h:[string!]){viewer{zones(filter:{zoneTag:$z}){ua:httpRequestsAdaptiveGroups(limit:40,filter:{datetime_geq:$a,datetime_lt:$b,requestSource:"eyeball",clientRequestHTTPHost_in:$h,edgeResponseContentTypeName:"html"},orderBy:[count_DESC]){count dimensions{userAgent}} country:httpRequestsAdaptiveGroups(limit:12,filter:{datetime_geq:$a,datetime_lt:$b,requestSource:"eyeball",clientRequestHTTPHost_in:$h,edgeResponseContentTypeName:"html"},orderBy:[count_DESC]){count dimensions{clientCountryName}} path:httpRequestsAdaptiveGroups(limit:20,filter:{datetime_geq:$a,datetime_lt:$b,requestSource:"eyeball",clientRequestHTTPHost_in:$h,edgeResponseContentTypeName:"html"},orderBy:[count_DESC]){count dimensions{clientRequestPath}} zoneHosts:httpRequestsAdaptiveGroups(limit:12,filter:{datetime_geq:$a,datetime_lt:$b,requestSource:"eyeball"},orderBy:[count_DESC]){count dimensions{clientRequestHTTPHost}}}}}`,
    { z, a, b, h: hosts },
  );
    // Robots déclarés seulement : un robot qui se fait passer pour Chrome n'est pas compté.
  const botPattern = /bot|crawl|spider|slurp|curl|wget|python|node|go-http|axios|headless|semrush|ahrefs|exa\.ai|gpt|claude|perplexity|bytespider|petal|awario|mj12|dataforseo|scrapy|httpclient|java\/|externalhit|uptimerobot|preview|monitor/i;
  let botCount = 0;
  let total = 0;
  for (const x of mix.ua) {
    total += x.count;
    if (botPattern.test(x.dimensions.userAgent)) botCount += x.count;
  }
  return {
    zone: { name: zone.name, plan: zone.plan?.name },
    hosts,
    zoneDaily,
    hostDaily,
    last20h: {
      declaredBotShare: total ? Math.round((botCount / total) * 100) : 0,
      userAgents: mix.ua.slice(0, 20).map((x) => ({ count: x.count, ua: x.dimensions.userAgent.length > 160 ? `${x.dimensions.userAgent.slice(0, 70)} … ${x.dimensions.userAgent.slice(-85)}` : x.dimensions.userAgent, bot: botPattern.test(x.dimensions.userAgent) })),
      countries: mix.country.map((x) => ({ count: x.count, country: x.dimensions.clientCountryName })),
      paths: mix.path.map((x) => ({ count: x.count, path: x.dimensions.clientRequestPath.slice(0, 100) })),
      zoneHosts: mix.zoneHosts.map((x) => ({ count: x.count, host: x.dimensions.clientRequestHTTPHost })),
    },
  };
}
