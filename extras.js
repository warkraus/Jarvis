// extras.js — Les modules de Jarvis :
// position & météo, mode touriste, téléphone (ntfy) & santé, bio-scan, banc de puissance & 0-100,
// atelier mécanique animé, mode fête, blind test, menu des modules.
(() => {
  'use strict';
  const J = window.JarvisCore;
  if (!J) return;
  const { S, $, esc, fmt, T } = J;
  const Car = window.Car;
  const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
  const num = (v, d) => { const n = parseFloat(String(v ?? '').replace(',', '.')); return Number.isFinite(n) ? n : d; };
  const avg = (l) => l.reduce((a, b) => a + b, 0) / l.length;
  const sum = (l) => l.reduce((a, b) => a + b, 0);
  const stored = (k, d) => { try { return JSON.parse(localStorage.getItem(k) || 'null') ?? d; } catch { return d; } };
  const store = (k, v) => { try { localStorage.setItem(k, JSON.stringify(v)); } catch {} };
  async function getJSON(url, ms = 8000) {
    const ctl = new AbortController();
    const t = setTimeout(() => ctl.abort(), ms);
    try { const r = await fetch(url, { signal: ctl.signal }); if (!r.ok) throw new Error('HTTP ' + r.status); return await r.json(); } finally { clearTimeout(t); }
  }
  const dist = (a, b) => {
    const R = 6371000, r = Math.PI / 180, dLat = (b.lat - a.lat) * r, dLon = (b.lon - a.lon) * r;
    const x = Math.sin(dLat / 2) ** 2 + Math.cos(a.lat * r) * Math.cos(b.lat * r) * Math.sin(dLon / 2) ** 2;
    return 2 * R * Math.asin(Math.sqrt(x));
  };
  const ago = (t) => { const m = Math.max(0, Math.round((Date.now() - t) / 60000)); return m < 60 ? `il y a ${m} min` : `il y a ${Math.round(m / 60)} h`; };
  const panel = (title, chip, body, cls = '') => `<div class="modp ${cls}"><div class="mh"><b>${title}</b>${chip}</div>${body}</div>`;

  // =====================================================================
  // 1. Position, météo, autonomie
  // =====================================================================
  const Geo = { pos: null, weather: null };

  function startGeo() {
    if (!navigator.geolocation) return;
    try {
      navigator.geolocation.watchPosition(
        (p) => { Geo.pos = { lat: p.coords.latitude, lon: p.coords.longitude, acc: p.coords.accuracy, t: Date.now() }; },
        () => {}, { enableHighAccuracy: true, maximumAge: 30000, timeout: 30000 });
    } catch {}
  }

  async function cityCoords(name) {
    const j = await getJSON(`https://geocoding-api.open-meteo.com/v1/search?name=${encodeURIComponent(name)}&count=1&language=fr&format=json`);
    const r = j.results && j.results[0];
    return r ? { lat: r.latitude, lon: r.longitude, label: [r.name, r.admin1, r.country].filter(Boolean).join(', ') } : null;
  }
  async function wherePoint(lieu) {
    if (lieu) return cityCoords(lieu);
    if (Geo.pos) return { lat: Geo.pos.lat, lon: Geo.pos.lon, label: 'votre position' };
    if (S.settings.city) return cityCoords(S.settings.city);
    return null;
  }

  const WMO = { 0: 'ciel dégagé', 1: 'plutôt dégagé', 2: 'partiellement nuageux', 3: 'couvert', 45: 'brouillard', 48: 'brouillard givrant', 51: 'bruine légère', 53: 'bruine', 55: 'bruine dense', 56: 'bruine verglaçante', 57: 'bruine verglaçante', 61: 'pluie faible', 63: 'pluie', 65: 'forte pluie', 66: 'pluie verglaçante', 67: 'pluie verglaçante', 71: 'neige faible', 73: 'neige', 75: 'forte neige', 77: 'grains de neige', 80: 'averses', 81: 'averses', 82: 'fortes averses', 85: 'averses de neige', 86: 'fortes averses de neige', 95: 'orage', 96: 'orage avec grêle', 99: 'orage avec grêle' };

  async function weather(pt) {
    const j = await getJSON(`https://api.open-meteo.com/v1/forecast?latitude=${pt.lat}&longitude=${pt.lon}&current=temperature_2m,apparent_temperature,weather_code,wind_speed_10m,precipitation&daily=weather_code,temperature_2m_max,temperature_2m_min,precipitation_probability_max&timezone=auto&forecast_days=3`);
    const c = j.current || {}, d = j.daily || {};
    const day = (i) => (d.time && d.time[i] ? { date: d.time[i], ciel: WMO[d.weather_code[i]] || '', min_c: d.temperature_2m_min[i], max_c: d.temperature_2m_max[i], risque_pluie_pct: d.precipitation_probability_max ? d.precipitation_probability_max[i] : null } : null);
    return { lieu: pt.label, maintenant: { temperature_c: c.temperature_2m, ressenti_c: c.apparent_temperature, ciel: WMO[c.weather_code] || '', vent_kmh: c.wind_speed_10m, precipitations_mm: c.precipitation }, aujourdhui: day(0), demain: day(1) };
  }

  async function refreshOutside() {
    try {
      const pt = await wherePoint();
      if (!pt) return;
      Geo.weather = await weather(pt);
      const t = Geo.weather.maintenant.temperature_c;
      if (t != null) $('outTemp').textContent = `${t < 0 ? '−' : '+'}${fmt(Math.abs(t), 1)} °C`;
    } catch {}
  }

  function rangeHook(d) {
    const el = $('range');
    if (d.fuel == null) { el.textContent = ''; return; }
    const km = (d.fuel / 100) * num(S.settings.tank, 40) / num(S.settings.conso, 5.5) * 100;
    el.innerHTML = `${Math.round(km)} <small>km</small>`;
  }

  async function reverse(pt) {
    const j = await getJSON(`https://nominatim.openstreetmap.org/reverse?format=jsonv2&lat=${pt.lat}&lon=${pt.lon}&accept-language=fr&zoom=16`);
    const a = j.address || {};
    return { rue: a.road || '', quartier: a.suburb || a.neighbourhood || '', ville: a.city || a.town || a.village || a.municipality || '', departement: a.county || '', region: a.state || '' };
  }

  async function nearby(pt, radius = 3000, limit = 8) {
    const p = new URLSearchParams({ action: 'query', format: 'json', origin: '*', generator: 'geosearch', ggscoord: `${pt.lat}|${pt.lon}`, ggsradius: String(radius), ggslimit: String(limit), prop: 'extracts|coordinates', exintro: '1', explaintext: '1', exsentences: '2', exlimit: String(limit) });
    const j = await getJSON('https://fr.wikipedia.org/w/api.php?' + p);
    return Object.values((j.query && j.query.pages) || {})
      .map((pg) => { const c = pg.coordinates && pg.coordinates[0]; return { nom: pg.title, distance_m: c ? Math.round(dist(pt, { lat: c.lat, lon: c.lon })) : null, resume: (pg.extract || '').slice(0, 320) }; })
      .sort((a, b) => (a.distance_m ?? 1e9) - (b.distance_m ?? 1e9));
  }

  J.registerTool({
    name: 'meteo',
    description: 'Météo actuelle et prévisions (aujourd\'hui, demain) à la position de la voiture, ou dans une ville donnée.',
    input_schema: { type: 'object', properties: { lieu: { type: 'string', description: 'Ville, si ce n\'est pas ici.' } } },
  }, async (input) => {
    const pt = await wherePoint(input.lieu);
    if (!pt) return { erreur: 'position inconnue : demande une ville, ou la localisation doit être autorisée dans le navigateur' };
    return weather(pt);
  });

  J.registerTool({
    name: 'ou_suis_je',
    description: 'Où se trouve la voiture (rue, ville) et les lieux remarquables autour (monuments, sites, curiosités), avec un court résumé de chacun.',
    input_schema: { type: 'object', properties: {} },
  }, async () => {
    if (!Geo.pos) return { erreur: 'position GPS indisponible (localisation non autorisée ou pas de signal)' };
    const [adr, lieux] = await Promise.all([reverse(Geo.pos).catch(() => null), nearby(Geo.pos).catch(() => [])]);
    return { adresse: adr, precision_m: Math.round(Geo.pos.acc || 0), lieux_proches: lieux.slice(0, 6) };
  });

  // ---- Mode touriste : Jarvis commente les lieux remarquables croisés en route ----
  const Tour = { said: new Set(), lastAt: 0, lastPt: null, busy: false };
  async function touristTick(force) {
    if (!S.settings.tourist || !S.started || Tour.busy || !Geo.pos) return;
    if (!force && (Date.now() - Tour.lastAt < 240000 || !J.idle(60000) || (Tour.lastPt && dist(Tour.lastPt, Geo.pos) < 400))) return;
    Tour.busy = true;
    try {
      Tour.lastPt = { ...Geo.pos };
      const p = (await nearby(Geo.pos, 2000, 10)).find((x) => x.resume && !Tour.said.has(x.nom));
      if (!p) return;
      Tour.said.add(p.nom);
      Tour.lastAt = Date.now();
      let line = '';
      try { line = await J.quickClaude(`[Mode touriste] Nous passons à environ ${p.distance_m} mètres de « ${p.nom} ». Ce qu'on en sait : ${p.resume} Présente-le en une ou deux phrases vivantes, comme un guide complice. Ne cite pas ta source.`, 160); } catch {}
      if (!line || /^RIEN/i.test(line)) line = `Nous passons près de ${p.nom}. ${p.resume.split(/(?<=\.)\s/)[0]}`;
      if (J.idle(0)) J.speakUp(line);
    } catch {} finally { Tour.busy = false; }
  }

  J.registerTool({
    name: 'mode_touriste',
    description: 'Active ou coupe le mode touriste : pendant la route, tu commentes de toi-même les lieux remarquables à proximité.',
    input_schema: { type: 'object', properties: { actif: { type: 'boolean' } }, required: ['actif'] },
  }, async (input) => {
    S.settings.tourist = !!input.actif;
    J.saveSettings();
    if (S.settings.tourist) setTimeout(() => touristTick(true), 4000);
    return { statut: S.settings.tourist ? 'mode touriste activé' : 'mode touriste coupé', position: Geo.pos ? 'disponible' : 'indisponible pour le moment (localisation non autorisée ?)' };
  });

  // =====================================================================
  // 2. Téléphone (ntfy) et santé
  // =====================================================================
  const NTFY = 'https://ntfy.sh';
  async function sendPhone(title, message, click) {
    const topic = S.settings.ntfy;
    if (!topic) throw new Error('code de liaison manquant');
    const body = { topic, title: title || J.NAME(), message: String(message || '').slice(0, 3800), tags: ['red_car'], click: click || location.href.split('#')[0] };
    const r = await fetch(NTFY + '/', { method: 'POST', body: JSON.stringify(body) });
    if (!r.ok) throw new Error('ntfy ' + r.status);
  }

  J.registerTool({
    name: 'envoyer_au_telephone',
    description: 'Envoie une notification sur son iPhone (appli ntfy) : programme de séance, liste, adresse, résumé de la conversation quand il dit « passe sur mon téléphone ». Toucher la notification ouvre Jarvis sur le téléphone.',
    input_schema: { type: 'object', properties: { titre: { type: 'string' }, message: { type: 'string', description: 'Texte complet, lisible sur téléphone (retours à la ligne permis).' }, lien: { type: 'string', description: 'Lien à ouvrir en touchant la notification (facultatif).' } }, required: ['message'] },
  }, async (input) => {
    try { await sendPhone(input.titre, input.message, input.lien); return { statut: 'envoyé sur le téléphone' }; }
    catch (e) { return { erreur: `envoi impossible (${e.message}) : vérifie l'appli ntfy et le code de liaison dans les réglages` }; }
  });

  const Health = { data: null, t: 0 };
  const HKEYS = { fc: 'fc', pouls: 'fc', hr: 'fc', bpm: 'fc', repos: 'fc_repos', fc_repos: 'fc_repos', sommeil: 'sommeil_h', sleep: 'sommeil_h', pas: 'pas', steps: 'pas', calories: 'calories', vfc: 'vfc', hrv: 'vfc', spo2: 'spo2', oxygene: 'spo2' };
  function parseHealth(txt) {
    const out = {};
    try { const j = JSON.parse(txt); if (j && typeof j === 'object') for (const [k, v] of Object.entries(j)) { const kk = HKEYS[k.toLowerCase()]; if (kk) out[kk] = num(v, null); } } catch {}
    const re = /([a-zA-Zéè_]+)\s*[=:]\s*(-?[\d.,]+)/g;
    let m;
    while ((m = re.exec(txt))) { const kk = HKEYS[m[1].toLowerCase()]; if (kk && out[kk] == null) out[kk] = num(m[2], null); }
    return Object.keys(out).length ? out : null;
  }
  async function pollHealth() {
    if (!S.settings.ntfy) return null;
    const ctl = new AbortController();
    const tm = setTimeout(() => ctl.abort(), 8000);
    try {
      const r = await fetch(`${NTFY}/${encodeURIComponent(S.settings.ntfy + '-sante')}/json?poll=1&since=24h`, { signal: ctl.signal });
      for (const l of (await r.text()).split('\n')) {
        let ev;
        try { ev = JSON.parse(l); } catch { continue; }
        if (ev.event !== 'message') continue;
        const d = parseHealth(ev.message || '');
        if (d && ev.time * 1000 >= Health.t) { Health.data = d; Health.t = ev.time * 1000; }
      }
    } catch {} finally { clearTimeout(tm); }
    return Health.data;
  }
  function healthSummary() {
    if (!Health.data) return null;
    const h = Health.data;
    return { pouls_bpm: h.fc ?? null, pouls_repos_bpm: h.fc_repos ?? null, sommeil_h: h.sommeil_h ?? null, pas: h.pas ?? null, vfc_ms: h.vfc ?? null, spo2_pct: h.spo2 ?? null, mesure: ago(Health.t) };
  }

  J.registerTool({
    name: 'donnees_sante',
    description: 'Dernières données santé envoyées par sa montre via le raccourci iPhone : pouls, pouls au repos, sommeil, pas. Pas en temps réel : précise l\'heure de la mesure.',
    input_schema: { type: 'object', properties: {} },
  }, async () => {
    await pollHealth();
    return healthSummary() || { disponible: false, aide: 'Aucune donnée reçue : le raccourci iPhone « Jarvis Santé » doit envoyer ses mesures sur le code de liaison suivi de « -sante ».' };
  });

  // =====================================================================
  // 3. Bio-scan : récupération musculaire et séances
  // =====================================================================
  const MUSCLES = [
    ['pectoraux', 'Pectoraux', 48], ['epaules', 'Épaules', 48], ['biceps', 'Biceps', 48], ['triceps', 'Triceps', 48], ['avant_bras', 'Avant-bras', 36],
    ['abdos', 'Abdos', 24], ['dos', 'Dos', 48], ['trapezes', 'Trapèzes', 48], ['lombaires', 'Lombaires', 72], ['fessiers', 'Fessiers', 72],
    ['quadriceps', 'Quadriceps', 72], ['ischios', 'Ischios', 72], ['mollets', 'Mollets', 48],
  ];
  const GROUPS = { jambes: ['quadriceps', 'ischios', 'fessiers', 'mollets'], bras: ['biceps', 'triceps', 'avant_bras'], push: ['pectoraux', 'epaules', 'triceps'], pull: ['dos', 'trapezes', 'biceps', 'avant_bras'], haut_du_corps: ['pectoraux', 'epaules', 'dos', 'trapezes', 'biceps', 'triceps'], corps_complet: MUSCLES.map((m) => m[0]) };
  const TR_KEY = 'jarvis.training.v1';

  function recovery() {
    const log = stored(TR_KEY, []), now = Date.now(), out = {};
    for (const [id, label, h] of MUSCLES) {
      const last = log.filter((s) => s.muscles.includes(id)).map((s) => Date.parse(s.date)).sort((a, b) => b - a)[0];
      out[id] = { label, pct: last ? Math.max(0, Math.min(100, Math.round((now - last) / 3600000 / h * 100))) : 100, derniere: last ? new Date(last).toISOString().slice(0, 10) : null };
    }
    return out;
  }
  const recColor = (p) => (p < 40 ? '#ff2a3a' : p < 75 ? '#ffb02e' : '#39f0a6');

  function bodySVG(rec) {
    const z = (id, shape) => { const r = rec[id]; const c = recColor(r ? r.pct : 100); return shape.replace('/>', ` fill="${c}" fill-opacity=".45" stroke="${c}" stroke-width="1.2"/>`); };
    const fig = (cx, back) => {
      const s = [];
      s.push(`<circle cx="${cx}" cy="24" r="13" fill="none" stroke="#53d8ff" stroke-opacity=".6"/>`);
      s.push(`<path d="M${cx - 8} 37 v8 M${cx + 8} 37 v8" stroke="#53d8ff" stroke-opacity=".5"/>`);
      s.push(z('epaules', `<circle cx="${cx - 28}" cy="56" r="10"/>`), z('epaules', `<circle cx="${cx + 28}" cy="56" r="10"/>`));
      if (!back) {
        s.push(z('pectoraux', `<rect x="${cx - 22}" y="48" width="20" height="26" rx="5"/>`), z('pectoraux', `<rect x="${cx + 2}" y="48" width="20" height="26" rx="5"/>`));
        s.push(z('abdos', `<rect x="${cx - 14}" y="78" width="28" height="46" rx="5"/>`));
        s.push(z('biceps', `<rect x="${cx - 42}" y="68" width="11" height="34" rx="5"/>`), z('biceps', `<rect x="${cx + 31}" y="68" width="11" height="34" rx="5"/>`));
        s.push(z('quadriceps', `<rect x="${cx - 22}" y="140" width="19" height="62" rx="7"/>`), z('quadriceps', `<rect x="${cx + 3}" y="140" width="19" height="62" rx="7"/>`));
      } else {
        s.push(z('trapezes', `<path d="M${cx - 20} 46 L${cx + 20} 46 L${cx} 68 Z"/>`));
        s.push(z('dos', `<rect x="${cx - 24}" y="66" width="48" height="42" rx="7"/>`));
        s.push(z('lombaires', `<rect x="${cx - 14}" y="111" width="28" height="18" rx="4"/>`));
        s.push(z('triceps', `<rect x="${cx - 42}" y="68" width="11" height="34" rx="5"/>`), z('triceps', `<rect x="${cx + 31}" y="68" width="11" height="34" rx="5"/>`));
        s.push(z('fessiers', `<rect x="${cx - 21}" y="133" width="42" height="24" rx="9"/>`));
        s.push(z('ischios', `<rect x="${cx - 22}" y="160" width="19" height="44" rx="7"/>`), z('ischios', `<rect x="${cx + 3}" y="160" width="19" height="44" rx="7"/>`));
      }
      s.push(z('avant_bras', `<rect x="${cx - 45}" y="106" width="10" height="32" rx="5"/>`), z('avant_bras', `<rect x="${cx + 35}" y="106" width="10" height="32" rx="5"/>`));
      s.push(z('mollets', `<rect x="${cx - 20}" y="210" width="15" height="50" rx="7"/>`), z('mollets', `<rect x="${cx + 5}" y="210" width="15" height="50" rx="7"/>`));
      s.push(`<text x="${cx}" y="284" text-anchor="middle" class="alab2">${back ? 'Arrière' : 'Avant'}</text>`);
      return s.join('');
    };
    return `<svg viewBox="0 0 230 296" aria-hidden="true">${fig(58, false)}${fig(172, true)}</svg>`;
  }

  function showBio() {
    const rec = recovery();
    const fresh = MUSCLES.filter(([id]) => !['avant_bras', 'abdos', 'mollets'].includes(id)).sort((a, b) => rec[b[0]].pct - rec[a[0]].pct).slice(0, 3).map((m) => m[1]);
    const h = healthSummary();
    J.showModule({
      name: 'bio', title: 'Bio-scan',
      render(box) {
        const list = MUSCLES.map(([id, label]) => { const p = rec[id].pct; return `<div><span style="text-align:left;font:14px var(--f)">${label}</span><i><u style="width:${p}%;background:${recColor(p)}"></u></i><span>${p} %</span></div>`; }).join('');
        const vit = h ? `<div class="vitals"><span>Pouls <b>${h.pouls_bpm ?? '—'}</b></span><span>Repos <b>${h.pouls_repos_bpm ?? '—'}</b></span><span>Sommeil <b>${h.sommeil_h != null ? fmt(h.sommeil_h, 1) + ' h' : '—'}</b></span><span>${h.mesure}</span></div>`
          : '<p class="mline">Santé : en attente des données de la montre (raccourci iPhone).</p>';
        box.innerHTML = panel('BIO-SCAN · SÉANCE', `<span class="chip on">Prêts : ${esc(fresh.join(', '))}</span>`, `<div class="bio">${bodySVG(rec)}<div class="mus">${list}</div></div>${vit}`);
      },
    });
    return { rec, fresh, h };
  }

  const MUSCLE_ENUM = [...MUSCLES.map((m) => m[0]), ...Object.keys(GROUPS)];
  J.registerTool({
    name: 'noter_seance',
    description: 'Enregistre une séance de sport (muscles travaillés), pour suivre la récupération.',
    input_schema: { type: 'object', properties: { muscles: { type: 'array', items: { type: 'string', enum: MUSCLE_ENUM } }, quand: { type: 'string', enum: ['aujourdhui', 'hier', 'avant-hier'] }, note: { type: 'string' } }, required: ['muscles'] },
  }, async (input) => {
    const ids = [...new Set((input.muscles || []).flatMap((m) => GROUPS[m] || [m]).filter((m) => MUSCLES.some((x) => x[0] === m)))];
    if (!ids.length) return { erreur: 'aucun muscle reconnu' };
    const days = input.quand === 'hier' ? 1 : input.quand === 'avant-hier' ? 2 : 0;
    const d = new Date(Date.now() - days * 86400000);
    if (days) d.setHours(18, 0, 0, 0);
    const log = stored(TR_KEY, []);
    log.push({ date: d.toISOString(), muscles: ids, note: input.note || '' });
    store(TR_KEY, log.slice(-120));
    return { statut: 'séance notée', muscles: ids, date: d.toISOString().slice(0, 10) };
  });

  J.registerTool({
    name: 'bio_scan',
    description: 'Affiche le bio-scan : récupération de chaque muscle (d\'après les séances notées) et données santé. À utiliser avant de conseiller une séance.',
    input_schema: { type: 'object', properties: {} },
  }, async () => {
    await pollHealth();
    const { rec, fresh, h } = showBio();
    const log = stored(TR_KEY, []);
    const last = log[log.length - 1];
    return {
      recuperation_pct: Object.fromEntries(MUSCLES.map(([id, label]) => [label, rec[id].pct])),
      les_plus_reposes: fresh,
      derniere_seance: last ? { date: last.date.slice(0, 10), muscles: last.muscles } : 'aucune séance notée',
      sante: h || 'pas de données de la montre',
      affichage: J.isMoving() ? 'à l\'arrêt seulement' : 'affiché',
    };
  });

  // =====================================================================
  // 4. Banc de puissance et chrono 0-100
  // =====================================================================
  const DY_KEY = 'jarvis.dyno.v1';
  const Dyno = { state: 'idle', kind: null, samples: [], result: null };

  function armDyno(kind) {
    Object.assign(Dyno, { state: 'armed', kind, samples: [], result: null, armedAt: Date.now(), below: 0, ready: false, t0: null, t50: null, prev: null, live: null });
    Car.setFast(true);
    if (Car.mode === 'demo') Car.simScript(kind === 'puissance' ? 'dyno' : 'launch', num(S.settings.mass, 1230));
    renderDyno();
  }
  function cancelDyno() { Dyno.state = 'idle'; Car.setFast(false); J.closeModule('dyno'); }

  function computePower(s) {
    if (s.length < 8) return { erreur: 'Mesure trop courte : gardez le pied au plancher plus longtemps.' };
    const m = num(S.settings.mass, 1230), g = 9.81, crr = 0.012, rho = 1.2, cda = 0.67, eta = 0.88, W = 0.75;
    const pts = [];
    for (const p of s) {
      const win = s.filter((q) => Math.abs(q.t - p.t) <= W);
      if (win.length < 4) continue;
      const mt = avg(win.map((q) => q.t)), mv = avg(win.map((q) => q.v));
      const den = sum(win.map((q) => (q.t - mt) ** 2));
      if (!den) continue;
      const a = sum(win.map((q) => (q.t - mt) * (q.v - mv))) / den;         // accélération (pente de la vitesse)
      const rpm = avg(win.map((q) => q.rpm));
      if (mv < 3 || rpm < 1000) continue;
      const pe = (m * a + crr * m * g + 0.5 * rho * cda * mv * mv) * mv / eta;  // puissance moteur en watts
      pts.push({ rpm, ch: pe / 735.5, nm: pe / (rpm * 2 * Math.PI / 60) });
    }
    if (pts.length < 4) return { erreur: 'Pas assez de points de mesure.' };
    const bins = {};
    for (const p of pts) { const k = Math.round(p.rpm / 250) * 250; (bins[k] = bins[k] || []).push(p); }
    let curve = Object.keys(bins).map(Number).sort((a, b) => a - b).map((k) => ({ rpm: k, ch: avg(bins[k].map((p) => p.ch)), nm: avg(bins[k].map((p) => p.nm)) }));
    curve = curve.map((c, i) => { const n = curve.slice(Math.max(0, i - 1), i + 2); return { rpm: c.rpm, ch: avg(n.map((x) => x.ch)), nm: avg(n.map((x) => x.nm)) }; });
    const pk = curve.reduce((a, b) => (b.ch > a.ch ? b : a)), tq = curve.reduce((a, b) => (b.nm > a.nm ? b : a));
    return { type: 'puissance', ch_max: Math.round(pk.ch), rpm_ch: pk.rpm, nm_max: Math.round(tq.nm), rpm_nm: tq.rpm, courbe: curve.map((c) => ({ rpm: c.rpm, ch: +c.ch.toFixed(1), nm: Math.round(c.nm) })), masse_kg: m, date: new Date().toISOString() };
  }

  function finishDyno(why) {
    Car.setFast(false);
    if (why === 'expired') Dyno.result = { erreur: 'Banc désarmé : aucune accélération détectée en 2 minutes.' };
    else if (Dyno.kind === 'puissance') Dyno.result = computePower(Dyno.samples);
    else Dyno.result = { type: '0-100', temps_s: +Dyno.time.toFixed(2), temps_0_50_s: Dyno.t50 != null ? +Dyno.t50.toFixed(2) : null, date: new Date().toISOString() };
    Dyno.state = 'done';
    const r = Dyno.result;
    if (!r.erreur) { const h = stored(DY_KEY, []); h.unshift({ ...r, courbe: undefined }); store(DY_KEY, h.slice(0, 10)); }
    renderDyno();
    let line;
    if (r.erreur) line = r.erreur;
    else if (r.type === 'puissance') line = `Mesure terminée, ${T()} : environ ${r.ch_max} chevaux à ${fmt(r.rpm_ch)} tours, et ${r.nm_max} newton-mètres à ${fmt(r.rpm_nm)} tours. C'est une estimation, mais la Polo ne démérite pas.`;
    else line = `Zéro à cent en ${fmt(r.temps_s, 1)} secondes, ${T()}${r.temps_0_50_s ? `, dont ${fmt(r.temps_0_50_s, 1)} pour atteindre 50` : ''}.`;
    J.speakUp(line);
  }

  function dynoHook(d) {
    if (Dyno.state !== 'armed' && Dyno.state !== 'running') return;
    const now = performance.now() / 1000;
    if (Dyno.state === 'armed' && Date.now() - Dyno.armedAt > 120000) { finishDyno('expired'); return; }
    if (Dyno.kind === 'puissance') {
      const wot = (d.throttle != null && d.throttle >= 70) || (d.load != null && d.load >= 90);
      if (Dyno.state === 'armed' && wot && d.rpm >= 1500 && d.speed > 5) { Dyno.state = 'running'; Dyno.samples = []; renderDyno(); }
      if (Dyno.state === 'running') {
        const last = Dyno.samples[Dyno.samples.length - 1];
        if (d.speed != null && d.rpm != null && (!last || now - last.t > 0.04)) Dyno.samples.push({ t: now, v: d.speed / 3.6, rpm: d.rpm });
        Dyno.live = d.rpm;
        Dyno.below = wot ? 0 : Dyno.below + 1;
        const shift = last && d.rpm < last.rpm - 600;
        if (Dyno.below >= 2 || shift || now - Dyno.samples[0].t > 25) { finishDyno('end'); return; }
      }
    } else {
      const v = d.speed ?? 0;
      if (Dyno.state === 'armed') {
        if (v <= 1) { Dyno.ready = true; Dyno.t0 = now; }
        else if (Dyno.ready && v >= 2) { Dyno.state = 'running'; Dyno.t50 = null; renderDyno(); }
      }
      if (Dyno.state === 'running') {
        const p = Dyno.prev;
        const cross = (target) => (p && p.v < target ? p.t + (target - p.v) / (v - p.v) * (now - p.t) : now) - Dyno.t0;
        if (Dyno.t50 == null && v >= 50) Dyno.t50 = cross(50);
        Dyno.live = v;
        if (v >= 100) { Dyno.time = cross(100); Dyno.prev = null; finishDyno('end'); return; }
        if (v <= 1 || now - Dyno.t0 > 40) { Dyno.state = 'armed'; Dyno.ready = v <= 1; Dyno.t0 = now; renderDyno(); }
      }
      Dyno.prev = { t: now, v };
    }
    const el = document.getElementById('dyLive');
    if (el && Dyno.live != null) el.firstChild.textContent = Dyno.kind === 'puissance' ? fmt(Math.round(Dyno.live / 25) * 25) : fmt(Dyno.live);
  }

  function chartSVG(curve) {
    const W = 508, H = 210, l = 44, r = 44, t = 12, b = 26;
    const r0 = Math.floor(curve[0].rpm / 1000) * 1000, r1 = Math.ceil(curve[curve.length - 1].rpm / 1000) * 1000;
    const chMax = Math.ceil(Math.max(...curve.map((c) => c.ch)) * 1.15 / 20) * 20, nmMax = Math.ceil(Math.max(...curve.map((c) => c.nm)) * 1.15 / 50) * 50;
    const X = (rpm) => l + (rpm - r0) / (r1 - r0 || 1) * (W - l - r), Yc = (ch) => H - b - ch / chMax * (H - t - b), Yn = (nm) => H - b - nm / nmMax * (H - t - b);
    let g = '';
    for (let k = r0; k <= r1; k += 1000) g += `<line class="cg" x1="${X(k)}" x2="${X(k)}" y1="${t}" y2="${H - b}"/><text class="ct" x="${X(k)}" y="${H - 6}" text-anchor="middle">${fmt(k)}</text>`;
    for (let c = 0; c <= chMax; c += chMax / 4) g += `<line class="cg" x1="${l}" x2="${W - r}" y1="${Yc(c)}" y2="${Yc(c)}"/><text class="ct" x="${l - 6}" y="${Yc(c) + 4}" text-anchor="end">${Math.round(c)}</text><text class="ct" x="${W - r + 6}" y="${Yc(c) + 4}">${Math.round(c / chMax * nmMax)}</text>`;
    const path = (f, Y) => curve.map((c, i) => `${i ? 'L' : 'M'}${X(c.rpm).toFixed(1)} ${Y(f(c)).toFixed(1)}`).join(' ');
    const pk = curve.reduce((a, c) => (c.ch > a.ch ? c : a));
    return `<svg viewBox="0 0 ${W} ${H}" aria-label="Courbes de puissance et de couple">${g}<text class="ct" x="${l}" y="${t + 2}" dx="4" fill="#39f0a6">ch</text><text class="ct" x="${W - r}" y="${t + 2}" dx="-4" text-anchor="end">N·m</text><path class="cn" d="${path((c) => c.nm, Yn)}"/><path class="cp" d="${path((c) => c.ch, Yc)}"/><circle cx="${X(pk.rpm)}" cy="${Yc(pk.ch)}" r="5" fill="#fff"/></svg>`;
  }

  function renderDyno() {
    J.showModule({
      name: 'dyno', title: 'Banc', driveSafe: true,
      render(box) {
        const isP = Dyno.kind === 'puissance';
        const title = isP ? 'BANC · PUISSANCE' : 'CHRONO · 0-100 KM/H';
        const chip = { armed: '<span class="chip on">ARMÉ</span>', running: '<span class="chip hot">MESURE</span>', done: '<span class="chip">RÉSULTAT</span>' }[Dyno.state] || '';
        const hist = stored(DY_KEY, []).filter((h) => h.type === (isP ? 'puissance' : '0-100')).slice(0, 3)
          .map((h) => `<span>${h.date.slice(5, 10).split('-').reverse().join('/')} · ${isP ? `${h.ch_max} ch · ${h.nm_max} N·m` : `${fmt(h.temps_s, 1)} s`}</span>`).join('');
        let body = '';
        if (Dyno.state === 'armed') {
          body = isP
            ? `<p class="mline">Engagez le <b>3e rapport</b>, stabilisez vers <b>2 000 tr/min</b>, puis <b>pied au plancher</b> jusqu'à 6 000 tr/min. Levez le pied pour finir.</p><div class="bignum" id="dyLive">PRÊT<small></small></div><p class="mline">Sur circuit ou route fermée uniquement. Masse prise en compte : <b>${fmt(num(S.settings.mass, 1230))} kg</b>.</p>`
            : `<p class="mline">À l'arrêt, puis <b>pied au plancher</b> : le chrono part au premier mouvement et s'arrête à 100 km/h.</p><div class="bignum" id="dyLive">PRÊT<small></small></div><p class="mline">Sur circuit ou route fermée uniquement.</p>`;
        } else if (Dyno.state === 'running') {
          body = `<div class="bignum" id="dyLive">${fmt(Dyno.live || 0)}<small> ${isP ? 'tr/min' : 'km/h'}</small></div><div class="order">${isP ? 'LEVEZ LE PIED POUR FINIR' : 'CHRONO EN COURS'}</div>`;
        } else if (Dyno.result && Dyno.result.erreur) {
          body = `<p class="mline">${esc(Dyno.result.erreur)}</p>`;
        } else if (Dyno.result && Dyno.result.type === 'puissance') {
          const r = Dyno.result;
          body = `<div class="chart">${chartSVG(r.courbe)}</div><div class="stats3"><div><em>Puissance max</em><b>${r.ch_max} <small>ch à ${fmt(r.rpm_ch)}</small></b></div><div><em>Couple max</em><b>${r.nm_max} <small>N·m à ${fmt(r.rpm_nm)}</small></b></div><div><em>Masse</em><b>${fmt(r.masse_kg)} <small>kg</small></b></div></div><p class="mline">Estimation calculée à partir de la vitesse et du régime.</p>`;
        } else if (Dyno.result) {
          const r = Dyno.result;
          body = `<div class="bignum">${fmt(r.temps_s, 1)}<small> s</small></div><div class="stats3"><div><em>0-50 km/h</em><b>${r.temps_0_50_s != null ? fmt(r.temps_0_50_s, 1) : '—'} <small>s</small></b></div><div><em>0-100 km/h</em><b>${fmt(r.temps_s, 2)} <small>s</small></b></div><div><em>Date</em><b>${r.date.slice(5, 10).split('-').reverse().join('/')}</b></div></div>`;
        }
        box.innerHTML = panel(title, chip, `${body}${hist ? `<div class="hist">Historique : ${hist}</div>` : ''}`, Dyno.state === 'running' ? 'amber' : '');
      },
    });
  }

  J.registerTool({
    name: 'mesure_performance',
    description: 'Banc de puissance (puissance et couple estimés pendant une accélération pied au plancher en 3e) ou chrono 0-100 km/h. armer = prépare la mesure, annuler, resultat = dernière mesure, historique.',
    input_schema: { type: 'object', properties: { type: { type: 'string', enum: ['puissance', '0_100'] }, action: { type: 'string', enum: ['armer', 'annuler', 'resultat', 'historique'] } }, required: ['action'] },
  }, async (input) => {
    const kind = input.type === '0_100' ? '0_100' : 'puissance';
    if (input.action === 'annuler') { cancelDyno(); return { statut: 'mesure annulée' }; }
    if (input.action === 'historique') return { historique: stored(DY_KEY, []) };
    if (input.action === 'resultat') return Dyno.result ? { ...Dyno.result, courbe: undefined } : { statut: 'aucune mesure dans cette session' };
    if (Car.mode === 'off') return { erreur: 'aucune donnée moteur : connecte le dongle OBD ou lance le mode démo' };
    armDyno(kind);
    return {
      statut: 'armé', type: kind, donnees: Car.mode === 'demo' ? 'mode démo : une mesure simulée va se dérouler' : 'OBD réel',
      consignes: kind === 'puissance' ? '3e rapport, vers 2 000 tr/min, puis pied au plancher jusqu\'à 6 000 tr/min ; lever le pied pour finir' : 'à l\'arrêt, pied au plancher jusqu\'à 100 km/h',
      securite: 'sur circuit ou route fermée uniquement', resultat: 'annoncé automatiquement à la fin',
    };
  });

  // =====================================================================
  // 5. Atelier : animations mécaniques
  // =====================================================================
  const ATEL = {
    turbo: {
      title: 'TURBO', caption: 'Les gaz d\'échappement font tourner la turbine ; sur le même axe, le compresseur aspire l\'air frais et le pousse, comprimé, vers le moteur.',
      svg: () => {
        const blades = (cx, cy, n, col) => Array.from({ length: n }, (_, i) => `<path d="M${cx} ${cy} q 22 -10 44 -6" transform="rotate(${(360 / n) * i} ${cx} ${cy})" stroke="${col}" stroke-width="3" fill="none"/>`).join('');
        return `<svg viewBox="0 0 508 300" aria-label="Animation du turbo">
          <path d="M24 280 C 70 280 80 230 92 205" class="flow" stroke="#ff7a2a" stroke-width="5" fill="none"/>
          <path d="M136 92 V 26" class="flow" stroke="#7a7f7c" stroke-width="5" fill="none"/>
          <path d="M498 150 H 446" class="flow" stroke="#53d8ff" stroke-width="5" fill="none"/>
          <path d="M372 92 V 26 H 300" class="flow" stroke="#39f0a6" stroke-width="5" fill="none"/>
          <line x1="190" y1="150" x2="318" y2="150" stroke="#9aa39e" stroke-width="8"/>
          <circle cx="136" cy="150" r="64" fill="#1a0a04" stroke="#ff7a2a" stroke-width="3"/>
          <g class="spin tspin" style="--spd:.6s">${blades(136, 150, 11, '#ff9a4a')}<circle cx="136" cy="150" r="10" fill="#ff7a2a"/></g>
          <circle cx="372" cy="150" r="64" fill="#03131a" stroke="#53d8ff" stroke-width="3"/>
          <g class="spin tspin" style="--spd:.6s">${blades(372, 150, 11, '#8fe8ff')}<circle cx="372" cy="150" r="10" fill="#53d8ff"/></g>
          <text class="alab" x="136" y="240" text-anchor="middle">TURBINE</text><text class="alab2" x="136" y="258" text-anchor="middle">gaz d'échappement chauds</text>
          <text class="alab" x="372" y="240" text-anchor="middle">COMPRESSEUR</text><text class="alab2" x="372" y="258" text-anchor="middle">air frais → comprimé</text>
          <text class="alab2" x="300" y="18" text-anchor="end">vers l'admission</text>
          <text class="alab" x="254" y="292" text-anchor="middle" id="turboLive"></text></svg>`;
      },
    },
    moteur: {
      title: 'MOTEUR 3 CYLINDRES', caption: 'Chaque piston enchaîne admission, compression, explosion et échappement. Les cylindres s\'allument dans l\'ordre 1-2-3, tous les 240° de vilebrequin. Animation ralentie.',
      svg: () => {
        const cyl = (i, x) => `<rect x="${x - 45}" y="28" width="90" height="170" fill="none" stroke="#5f6b66" stroke-width="2"/><rect id="ch${i}" x="${x - 43}" y="30" width="86" height="40" fill="#ff7a2a" opacity="0"/>
          <circle id="sp${i}" cx="${x}" cy="34" r="6" fill="#ffe14d" opacity="0"/><rect id="pi${i}" x="${x - 42}" y="80" width="84" height="38" rx="4" fill="#cfd6d2"/>
          <line id="ro${i}" x1="${x}" y1="110" x2="${x}" y2="250" stroke="#9aa39e" stroke-width="7" stroke-linecap="round"/><circle cx="${x}" cy="262" r="30" fill="none" stroke="#3b4541" stroke-width="2"/>
          <text class="alab" x="${x}" y="22" text-anchor="middle">Cyl. ${i + 1}</text><text class="alab2" id="st${i}" x="${x}" y="312" text-anchor="middle"></text>`;
        return `<svg viewBox="0 0 508 322" aria-label="Animation des pistons">${cyl(0, 110)}${cyl(1, 254)}${cyl(2, 398)}</svg>`;
      },
      animate: (box) => {
        const xs = [110, 254, 398], off = [0, 240, 480], r = 30, L = 132, crankY = 262;
        const names = ['Admission', 'Compression', 'Explosion', 'Échappement'];
        let th = 0, last = performance.now(), id;
        const frame = (now) => {
          th = (th + (now - last) / 1000 * 220) % 720; last = now;
          xs.forEach((x, i) => {
            const c = (th + off[i]) % 720, phi = c * Math.PI / 180;
            const px = x + r * Math.sin(phi), py = crankY - r * Math.cos(phi);
            const pinY = py - Math.sqrt(L * L - (r * Math.sin(phi)) ** 2);
            const top = pinY - 12;
            const q = (id2) => box.querySelector('#' + id2 + i);
            q('pi').setAttribute('y', top.toFixed(1));
            q('ro').setAttribute('x1', x); q('ro').setAttribute('y1', (top + 26).toFixed(1)); q('ro').setAttribute('x2', px.toFixed(1)); q('ro').setAttribute('y2', py.toFixed(1));
            const ch = q('ch'); ch.setAttribute('height', Math.max(0, top - 30).toFixed(1));
            const stroke = Math.floor(c / 180);
            ch.setAttribute('fill', ['#53d8ff', '#8a9590', '#ff7a2a', '#5f5f5f'][stroke]);
            ch.setAttribute('opacity', stroke === 2 ? Math.max(0.15, 0.8 - (c - 360) / 220).toFixed(2) : '0.25');
            q('sp').setAttribute('opacity', c >= 352 && c <= 385 ? '1' : '0');
            q('st').textContent = names[stroke];
          });
          id = requestAnimationFrame(frame);
        };
        id = requestAnimationFrame(frame);
        return () => cancelAnimationFrame(id);
      },
    },
    freins: {
      title: 'FREINS', caption: 'En appuyant sur la pédale, le liquide sous pression pousse les pistons de l\'étrier : les plaquettes pincent le disque, qui transforme la vitesse en chaleur.',
      svg: () => {
        const slots = Array.from({ length: 18 }, (_, i) => `<line x1="200" y1="62" x2="200" y2="96" transform="rotate(${i * 20} 200 160)" stroke="#2b3330" stroke-width="5"/>`).join('');
        const holes = Array.from({ length: 12 }, (_, i) => `<circle cx="200" cy="80" r="4" transform="rotate(${i * 30 + 10} 200 160)" fill="#0b0f0d"/>`).join('');
        return `<svg viewBox="0 0 508 320" aria-label="Animation des freins">
          <g class="spin" style="--spd:1.6s"><circle cx="200" cy="160" r="104" fill="#5f6863" stroke="#8a948f" stroke-width="3" class="disc"/>${slots}${holes}<circle cx="200" cy="160" r="40" fill="#1c2220" stroke="#8a948f"/><circle cx="200" cy="160" r="6" fill="#8a948f"/></g>
          <g transform="rotate(35 200 160)"><rect x="174" y="30" width="52" height="34" rx="6" fill="#d62a35" stroke="#ff6a73"/><rect class="pad" x="181" y="54" width="38" height="8" fill="#e8c98a"/></g>
          <path d="M282 92 C 340 70 380 70 470 70" class="flow" stroke="#ffb02e" stroke-width="4" fill="none"/>
          <text class="alab" x="350" y="190">Disque ventilé</text><text class="alab2" x="350" y="208">tourne avec la roue</text>
          <text class="alab" x="350" y="238">Étrier et plaquettes</text><text class="alab2" x="350" y="256">pincent le disque</text>
          <text class="alab2" x="470" y="58" text-anchor="end">liquide sous pression</text></svg>`;
      },
    },
    transmission: {
      title: 'TRANSMISSION', caption: 'Sur la Polo, le moteur et la boîte sont montés en travers : tout le couple part vers les roues avant (traction). Le différentiel laisse chaque roue tourner à sa vitesse en virage.',
      svg: () => {
        const wheel = (x, y, live) => `<g><rect x="${x}" y="${y}" width="30" height="62" rx="8" fill="#1c2220" stroke="${live ? '#39f0a6' : '#5f6b66'}" stroke-width="2"/>${live ? `<path d="M${x} ${y + 15} H ${x + 30} M${x} ${y + 31} H ${x + 30} M${x} ${y + 47} H ${x + 30}" stroke="#39f0a6" stroke-width="2" class="flow"/>` : ''}</g>`;
        return `<svg viewBox="0 0 508 320" aria-label="Animation de la transmission">
          <rect x="150" y="14" width="208" height="296" rx="40" fill="none" stroke="#3b4541" stroke-width="2"/>
          ${wheel(118, 52, true)}${wheel(360, 52, true)}${wheel(118, 226, false)}${wheel(360, 226, false)}
          <rect x="178" y="44" width="104" height="52" rx="6" fill="#0b1a14" stroke="#39f0a6"/><text class="alab" x="230" y="75" text-anchor="middle">Moteur</text>
          <rect x="286" y="50" width="44" height="40" rx="6" fill="#0b1a14" stroke="#53d8ff"/><text class="alab2" x="308" y="75" text-anchor="middle">Boîte</text>
          <circle cx="300" cy="112" r="12" fill="#0b1a14" stroke="#ffb02e" stroke-width="2"/>
          <path d="M288 112 H 150" class="flow" stroke="#39f0a6" stroke-width="5" fill="none"/><path d="M312 112 H 360" class="flow" stroke="#39f0a6" stroke-width="5" fill="none"/>
          <line x1="148" y1="257" x2="360" y2="257" stroke="#3b4541" stroke-width="4"/>
          <text class="alab" x="254" y="150" text-anchor="middle">100 % du couple</text><text class="alab2" x="254" y="168" text-anchor="middle">aux roues avant</text>
          <text class="alab2" x="254" y="296" text-anchor="middle">roues arrière libres</text><text class="alab2" x="300" y="138" text-anchor="middle">différentiel</text></svg>`;
      },
    },
  };

  function showAtelier(sujet) {
    const k = ATEL[sujet] ? sujet : 'turbo', a = ATEL[k];
    J.showModule({
      name: 'atelier', title: 'Atelier', sujet: k,
      render(box) {
        const tabs = Object.keys(ATEL).map((x) => `<button class="chip${x === k ? ' on' : ''}" data-atel="${x}">${ATEL[x].title.split(' ')[0]}</button>`).join('');
        const sub = `<p class="mline" style="margin-top:-4px"><b>${a.title}</b></p>`;
        box.innerHTML = panel('ATELIER', `<span style="display:flex;gap:6px">${tabs}</span>`, `${sub}<div class="atel">${a.svg()}</div><p class="mline">${esc(a.caption)}</p>`);
        if (a.animate) S.mediaCleanup = a.animate(box);
        turboLive(Car.data);
      },
    });
  }
  function turboLive(d) {
    if (!S.media || S.media.name !== 'atelier' || S.media.sujet !== 'turbo') return;
    const b = d.boost ?? 0;
    const spd = Math.max(0.12, 1.1 - Math.max(0, b + 0.7) * 0.5);
    document.querySelectorAll('.tspin').forEach((g) => g.style.setProperty('--spd', spd.toFixed(2) + 's'));
    const el = document.getElementById('turboLive');
    if (el) el.textContent = d.boost != null ? `Pression : ${fmt(b, 2)} bar` : '';
  }

  J.registerTool({
    name: 'montrer_mecanique',
    description: 'Affiche une animation pour expliquer un organe : turbo (turbine et compresseur), moteur (pistons, 4 temps, ordre d\'allumage), freins (disque, étrier, plaquettes), transmission (traction avant, différentiel). Visible à l\'arrêt.',
    input_schema: { type: 'object', properties: { sujet: { type: 'string', enum: Object.keys(ATEL) } }, required: ['sujet'] },
  }, async (input) => {
    showAtelier(input.sujet);
    return { statut: J.isMoving() ? 'prêt : s\'affichera à l\'arrêt' : 'animation affichée', sujet: input.sujet };
  });

  // =====================================================================
  // 6. Mode fête (boule à facettes)
  // =====================================================================
  const party = document.createElement('div');
  party.className = 'party';
  party.hidden = true;
  const facets = [];
  for (let y = -54; y <= 54; y += 12) for (let x = -54; x <= 54; x += 12) if (x * x + y * y < 56 * 56) facets.push(`<rect x="${75 + x}" y="${95 + y}" width="10" height="10" fill="${(x + y) % 24 === 0 ? '#ffffff' : (x * 7 + y * 3) % 5 === 0 ? '#c9d2ff' : '#8d96a8'}" ${(x * 3 + y) % 7 === 0 ? 'class="shine"' : ''}/>`);
  party.innerHTML = `<div class="beams"></div><div class="dball"><svg viewBox="0 0 150 160"><line x1="75" y1="0" x2="75" y2="38" stroke="#9aa39e" stroke-width="2"/><clipPath id="ballClip"><circle cx="75" cy="95" r="58"/></clipPath><g clip-path="url(#ballClip)"><circle cx="75" cy="95" r="58" fill="#3a4152"/>${facets.join('')}</g><circle cx="75" cy="95" r="58" fill="none" stroke="#ffffff" stroke-opacity=".5"/></svg></div>`;
  $('stage').appendChild(party);
  const Party = { on: false };
  function setParty(on, ambiance) {
    Party.on = !!on;
    party.hidden = !Party.on;
    if (Party.on) {
      const q = ambiance || 'disco hits';
      S.action = { kind: 'music', label: q, url: `https://open.spotify.com/search/${encodeURIComponent(q)}` };
      J.renderTop();
      J.chime(true);
    }
  }
  J.registerTool({
    name: 'mode_fete',
    description: 'Active ou coupe le mode fête : boule à facettes et jeux de lumière à l\'écran (à l\'arrêt) et playlist d\'ambiance.',
    input_schema: { type: 'object', properties: { actif: { type: 'boolean' }, ambiance: { type: 'string', description: 'Recherche Spotify, ex. « disco hits », « dance 2000 ».' } }, required: ['actif'] },
  }, async (input) => {
    setParty(input.actif, input.ambiance);
    return { statut: Party.on ? 'mode fête activé' : 'mode fête coupé', lumieres: J.isMoving() ? 'visibles à l\'arrêt seulement' : 'visibles', musique: Party.on ? 'bouton Spotify affiché' : null };
  });

  // =====================================================================
  // 7. Blind test (extraits Deezer)
  // =====================================================================
  const Game = { on: false, manche: 0, total: 5, score: '0', phase: 'idle', track: null, found: null, audio: new Audio() };

  function jsonp(url, ms = 8000) {
    return new Promise((resolve, reject) => {
      const cb = '__dz' + Math.random().toString(36).slice(2);
      const s = document.createElement('script');
      const done = (v, e) => { clearTimeout(t); delete window[cb]; s.remove(); if (e) reject(e); else resolve(v); };
      const t = setTimeout(() => done(null, new Error('délai dépassé')), ms);
      window[cb] = (data) => done(data);
      s.onerror = () => done(null, new Error('réseau'));
      s.src = `${url}${url.includes('?') ? '&' : '?'}output=jsonp&callback=${cb}`;
      document.head.appendChild(s);
    });
  }
  async function findTrack(titre, artiste) {
    const pick = (j) => ((j && j.data) || []).find((x) => x.preview);
    let t = pick(await jsonp(`https://api.deezer.com/search?q=${encodeURIComponent(`artist:"${artiste}" track:"${titre}"`)}&limit=5`));
    if (!t) t = pick(await jsonp(`https://api.deezer.com/search?q=${encodeURIComponent(`${titre} ${artiste}`)}&limit=5`));
    return t ? { preview: t.preview, titre: t.title, artiste: t.artist && t.artist.name, pochette: t.album && (t.album.cover_medium || t.album.cover) } : null;
  }
  function playPreview(url, seconds) {
    return new Promise((resolve) => {
      const a = Game.audio;
      let done = false;
      const fin = () => { if (done) return; done = true; clearTimeout(tm); a.pause(); resolve(); };
      const tm = setTimeout(fin, seconds * 1000);
      a.onended = fin; a.onerror = fin;
      a.src = url; a.volume = 0.9;
      a.play().catch(fin);
    });
  }
  function showGame() {
    J.showModule({
      name: 'game', title: 'Blind test',
      render(box) {
        const chip = `<span class="chip on">Manche ${Game.manche}/${Game.total} · Score ${esc(Game.score)}</span>`;
        let body;
        if (Game.phase === 'play') body = `<div class="game"><div class="eqbig">${Array.from({ length: 9 }, (_, i) => `<b style="animation-delay:${(i * 0.11).toFixed(2)}s"></b>`).join('')}</div><p class="mline">Extrait en cours…</p></div>`;
        else if (Game.phase === 'guess') body = '<div class="game"><div class="verdict ok">À VOUS !</div><p class="mline">Le titre et l\'artiste ?</p></div>';
        else if (Game.phase === 'result' && Game.track) body = `<div class="game"><div class="verdict ${Game.found ? 'ok' : 'ko'}">${Game.found ? '✓ TROUVÉ !' : 'RATÉ'}</div>${Game.track.pochette ? `<img src="${esc(Game.track.pochette)}" alt="" referrerpolicy="no-referrer">` : ''}<div class="song">${esc(Game.track.titre)}<small>${esc(Game.track.artiste || '')}</small></div></div>`;
        else body = '<div class="game"><p class="mline">Prêt pour la première manche.</p></div>';
        box.innerHTML = panel('BLIND TEST', chip, body);
      },
    });
  }

  J.registerTool({
    name: 'blind_test_extrait',
    description: 'Joue un extrait d\'une chanson pour le blind test (ne dis jamais le titre avant). Attend la fin de l\'extrait, puis renvoie la bonne réponse pour que tu puisses juger.',
    input_schema: { type: 'object', properties: { titre: { type: 'string' }, artiste: { type: 'string' }, manche: { type: 'integer' }, total: { type: 'integer' }, duree_s: { type: 'number' } }, required: ['titre', 'artiste'] },
  }, async (input) => {
    let tr;
    try { tr = await findTrack(input.titre, input.artiste); } catch { tr = null; }
    if (!tr) return { statut: 'extrait introuvable : choisis une autre chanson' };
    Object.assign(Game, { on: true, track: tr, phase: 'play', found: null, manche: input.manche || Game.manche + 1, total: input.total || Game.total });
    showGame();
    for (let i = 0; i < 48 && J.mouth.busy; i++) await sleep(250);   // la voix finit sa phrase avant la musique
    const dur = Math.min(25, Math.max(6, num(input.duree_s, 15)));
    await playPreview(tr.preview, dur);
    Game.phase = 'guess';
    showGame();
    return { statut: 'extrait joué', reponse_titre: tr.titre, reponse_artiste: tr.artiste, consigne: 'demande sa réponse sans révéler le titre' };
  });

  J.registerTool({
    name: 'blind_test_resultat',
    description: 'Affiche le verdict d\'une manche (trouvé ou raté) avec le titre, l\'artiste et le score.',
    input_schema: { type: 'object', properties: { trouve: { type: 'boolean' }, score: { type: 'string', description: 'ex. « 2/3 »' } }, required: ['trouve'] },
  }, async (input) => {
    Game.found = !!input.trouve;
    if (input.score) Game.score = input.score;
    Game.phase = 'result';
    showGame();
    if (Game.found) J.chime(true);
    return { statut: 'verdict affiché' };
  });

  // =====================================================================
  // 8. Menu des modules
  // =====================================================================
  const menu = document.createElement('div');
  menu.className = 'menu';
  menu.hidden = true;
  const TILES = [
    ['race', 'RACE', 'Compteur course, jauge turbo'],
    ['confort', 'CONFORT', 'Horloge et conversation'],
    ['banc', 'BANC', 'Puissance et couple estimés'],
    ['chrono', '0-100', 'Chrono d\'accélération'],
    ['bio', 'BIO-SCAN', 'Récupération et séance du jour'],
    ['atelier', 'ATELIER', 'Turbo, moteur, freins, transmission'],
    ['blind', 'BLIND TEST', 'Devinez la chanson'],
    ['fete', 'FÊTE', 'Boule à facettes et playlist'],
    ['meteo', 'MÉTÉO', 'Ici et maintenant'],
    ['touriste', 'TOURISTE', 'Commente les lieux croisés'],
    ['ou', 'OÙ SUIS-JE', 'Adresse et curiosités autour'],
    ['tel', 'TÉLÉPHONE', 'Envoie la conversation sur l\'iPhone'],
  ];
  menu.innerHTML = `<div class="mh"><b>MODULES</b><button class="x" data-menu="close" aria-label="Fermer">×</button></div><div class="tiles">${TILES.map(([id, n, d]) => `<button class="tile" data-menu="${id}"><b>${n}</b><span>${d}</span></button>`).join('')}</div>`;
  $('stage').appendChild(menu);

  function menuAction(id) {
    menu.hidden = true;
    const say = (t) => J.speakUp(t);
    switch (id) {
      case 'race': J.closeModule(); J.setView('sport'); break;
      case 'confort': J.closeModule(); J.setView('normal'); break;
      case 'banc': if (Car.mode === 'off') { say(`Il me faut les données moteur, ${T()} : branchez le dongle ou lancez le mode démo.`); break; } armDyno('puissance'); say(`Banc armé, ${T()}. Troisième rapport, pied au plancher dès deux mille tours. Sur circuit, naturellement.`); break;
      case 'chrono': if (Car.mode === 'off') { say(`Il me faut les données moteur, ${T()}.`); break; } armDyno('0_100'); say(`Chrono armé. Il partira au premier mouvement, ${T()}.`); break;
      case 'bio': showBio(); if (S.settings.apiKey) J.ask('Que me conseilles-tu de travailler aujourd\'hui à la salle ?'); break;
      case 'atelier': showAtelier('turbo'); break;
      case 'blind': J.ask('Lance un blind test'); break;
      case 'fete': setParty(!Party.on); say(Party.on ? 'Mode fête activé. Que la boule tourne !' : 'Fin de la fête. Retour au sérieux.'); break;
      case 'meteo': J.ask('Quel temps fait-il ?'); break;
      case 'touriste': S.settings.tourist = !S.settings.tourist; J.saveSettings(); say(S.settings.tourist ? `Mode touriste activé, ${T()}. Je vous signalerai les curiosités sur la route.` : 'Mode touriste coupé.'); if (S.settings.tourist) setTimeout(() => touristTick(true), 4000); break;
      case 'ou': J.ask('Où sommes-nous, et qu\'y a-t-il d\'intéressant autour ?'); break;
      case 'tel': J.ask('Passe sur mon téléphone'); break;
      default: break;
    }
  }

  // =====================================================================
  // Consignes et contexte pour Claude, crochets, boutons
  // =====================================================================
  J.addPrompt(`- meteo : la météo ici ou ailleurs (plus fiable et moins cher que la recherche web pour la météo).
- ou_suis_je : où l'on est et les curiosités autour. mode_touriste : active ou coupe les commentaires de lieux en route.
- envoyer_au_telephone : programme de séance, liste, adresse ; pour « passe sur mon téléphone », envoie un résumé utile de la conversation en cours et dis-le.
- donnees_sante : pouls, sommeil, pas envoyés par sa montre (pas en direct, précise l'heure). Tu n'es pas médecin.
- bio_scan, noter_seance : coach de musculation. Note les séances qu'il mentionne ; avant de conseiller une séance, fais un bio-scan ; propose un programme précis (exercices, séries, répétitions, repos) et propose de l'envoyer sur son téléphone. Conseils d'entraînement sérieux et prudents.
- mesure_performance : banc de puissance ou chrono 0-100. Rappelle une fois que cela se fait sur circuit ou route fermée. Le résultat est annoncé automatiquement à la fin : ne l'invente pas.
- montrer_mecanique : explique un organe avec son animation (turbo, moteur, freins, transmission). Pour une visite guidée, un organe à la fois, puis propose le suivant.
- mode_fete : boule à facettes et playlist ; les lumières ne s'affichent qu'à l'arrêt.
- Blind test : propose un thème et un nombre de manches. Pour chaque manche, choisis un titre très connu, appelle blind_test_extrait (ne révèle jamais le titre avant), écoute sa réponse, sois indulgent sur l'orthographe, puis blind_test_resultat avec le score. Ne cite jamais de paroles de chansons.`);

  J.addContext(() => {
    const p = [];
    if (Geo.weather && Geo.weather.maintenant.temperature_c != null) p.push(`Dehors : ${fmt(Geo.weather.maintenant.temperature_c, 1)} °C, ${Geo.weather.maintenant.ciel}.`);
    if (S.settings.tourist) p.push('Mode touriste actif.');
    if (Dyno.state === 'armed' || Dyno.state === 'running') p.push(`Mesure de performance en cours (${Dyno.kind === 'puissance' ? 'banc de puissance' : '0-100'}).`);
    if (Party.on) p.push('Mode fête actif.');
    if (Game.on) p.push(`Blind test en cours : manche ${Game.manche}/${Game.total}, score ${Game.score}.`);
    return p.join(' ');
  });

  J.onCar((d) => { dynoHook(d); rangeHook(d); turboLive(d); });
  J.onStart(() => {
    startGeo();
    setTimeout(refreshOutside, 3000);
    setInterval(refreshOutside, 15 * 60000);
    pollHealth();
    setInterval(pollHealth, 10 * 60000);
    setInterval(() => touristTick(false), 30000);
  });

  // Débloque le lecteur du blind test au premier toucher (exigé par iOS).
  $('boot').addEventListener('click', () => { try { Game.audio.src = 'data:audio/wav;base64,UklGRiQAAABXQVZFZm10IBAAAAABAAEAQB8AAEAfAAABAAgAZGF0YQAAAAA='; Game.audio.play().catch(() => {}); } catch {} });
  $('menuBtn').addEventListener('click', () => { menu.hidden = !menu.hidden; });
  $('setPhoneTest').addEventListener('click', async () => {
    S.settings.ntfy = $('setNtfy').value.trim() || S.settings.ntfy;
    try { await sendPhone('Test', `${J.NAME()} est bien relié à votre téléphone.`); J.toast('Notification envoyée : regarde ton iPhone.'); }
    catch (e) { J.toast('Envoi impossible : ' + e.message, 'alert'); }
  });
  document.addEventListener('click', (e) => {
    const m = e.target.closest('[data-menu]');
    if (m) { if (m.dataset.menu === 'close') menu.hidden = true; else menuAction(m.dataset.menu); return; }
    const a = e.target.closest('[data-atel]');
    if (a) showAtelier(a.dataset.atel);
  });
  document.addEventListener('keydown', (e) => { if (e.key === 'Escape') menu.hidden = true; });

  window.JarvisExtras = { Geo, Health, Dyno, Game, Party, showBio, showAtelier, armDyno, computePower, parseHealth, recovery, setParty, menuAction, pollHealth, refreshOutside, touristTick };
})();
