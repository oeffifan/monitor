#!/usr/bin/env node
// Live-Prüfung aller externen Schnittstellen über den eigenen Server (ohne Demo-Modus).
// Läuft täglich in GitHub Actions; schlägt fehl, wenn sich eine API so ändert,
// dass der Monitor sie nicht mehr versteht.
'use strict';
const { spawn } = require('node:child_process');

const PORT = 18080 + Math.floor(Math.random() * 1000);
const BASE = `http://127.0.0.1:${PORT}`;
const results = [];
const ok = (name, detail) => results.push({ name, ok: true, detail });
const fail = (name, detail) => results.push({ name, ok: false, detail });

async function get(path) {
  const r = await fetch(BASE + path, { signal: AbortSignal.timeout(30_000) });
  const body = await r.json().catch(() => null);
  if (!r.ok) throw new Error(`HTTP ${r.status} ${body && body.error ? body.error : ''}`);
  return body;
}

async function check(name, fn) {
  try { ok(name, await fn()); } catch (e) { fail(name, e.message); }
}
const need = (cond, msg) => { if (!cond) throw new Error(msg); };

async function main() {
  const srv = spawn(process.execPath, ['server.js'], { env: { ...process.env, PORT: String(PORT), HOST: '127.0.0.1', DEMO: '', PLAN_FALLBACK: '0' }, stdio: ['ignore', 'inherit', 'inherit'] });
  try {
    for (let i = 0; i < 50; i++) {
      try { await fetch(BASE + '/api/health'); break; } catch { await new Promise((r) => setTimeout(r, 200)); }
    }
    await check('Wiener Linien: Haltestellen-CSV', async () => {
      const j = await get('/api/stations?q=Karlsplatz');
      need(Array.isArray(j.stations) && j.stations.some((s) => s.diva === '60200657' && s.name === 'Karlsplatz'), 'Karlsplatz (DIVA 60200657) nicht gefunden – Spalten im CSV geändert?');
      return `${j.stations.length} Treffer`;
    });
    await check('Wiener Linien: Echtzeit-Monitor', async () => {
      const j = await get('/api/monitor?diva=60200657');
      const mons = j && j.data && j.data.monitors;
      need(Array.isArray(mons) && mons.length, 'keine monitors im Ergebnis');
      const lines = mons.flatMap((m) => m.lines || []);
      need(lines.length, 'keine lines');
      const deps = lines.flatMap((l) => (l.departures && l.departures.departure) || []);
      need(deps.length, 'keine departures');
      const d = deps.find((x) => x.departureTime && (x.departureTime.timeReal || x.departureTime.timePlanned));
      need(d, 'departureTime.timeReal/timePlanned fehlen');
      need(Number.isFinite(Date.parse(d.departureTime.timeReal || d.departureTime.timePlanned)), 'Zeitformat unbekannt');
      need(lines.every((l) => l.name && 'towards' in l), 'lines ohne name/towards');
      need(mons.every((m) => m.locationStop && m.locationStop.geometry), 'locationStop.geometry fehlt');
      return `${lines.length} Richtungen, ${deps.length} Abfahrten`;
    });
    await check('Wiener Linien: Störungen', async () => {
      const j = await get('/api/traffic?line=U1,U2,U3,U4,U6');
      need(j && j.data && Array.isArray(j.data.trafficInfos || []), 'trafficInfos fehlt');
      return `${(j.data.trafficInfos || []).length} Meldungen`;
    });
    await check('Wiener Linien: Fahrplandaten (GTFS)', async () => {
      const os = require('node:os');
      const fs = require('node:fs');
      const path = require('node:path');
      const { pipeline } = require('node:stream/promises');
      const { Readable } = require('node:stream');
      const plan = require('../plan.js');
      const file = path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'gtfs-')), 'gtfs.zip');
      const r = await fetch(process.env.GTFS_URL || 'https://www.wienerlinien.at/ogd_realtime/doku/ogd/gtfs/gtfs.zip', { signal: AbortSignal.timeout(600_000) });
      need(r.ok && r.body, `Download HTTP ${r.status}`);
      await pipeline(Readable.fromWeb(r.body), fs.createWriteStream(file));
      const mb = Math.round(fs.statSync(file).size / 1e6);
      const t0 = Date.now();
      const idx = await plan.buildIndex(file, [{ diva: '60200657', name: 'Karlsplatz', lat: 48.2003, lon: 16.3699 }]);
      const k = idx.divas['60200657'];
      need(k.stops > 0, 'Karlsplatz nicht in stops.txt gefunden');
      need(k.deps.length > 100, `nur ${k.deps.length} Fahrplanzeiten am Karlsplatz`);
      // Fahrplan für die nächsten 24 Stunden (in 30-Minuten-Schritten) muss Abfahrten liefern
      let hits = 0;
      for (let h = 0; h < 48; h++) if (plan.planMonitor(idx, ['60200657'], Date.now() + h * 1_800_000)) hits++;
      need(hits >= 30, `Fahrplan liefert nur in ${hits}/48 Zeitfenstern Abfahrten (Feed abgelaufen?)`);
      // Ersatzwoche hält den Monitor am Laufen, der Check soll einen abgelaufenen Feed trotzdem melden
      const until = plan.validUntil(idx);
      const today = new Intl.DateTimeFormat('sv-SE', { timeZone: 'Europe/Vienna' }).format(new Date()).replace(/-/g, '');
      need(!until || until >= today, `Feed nur gültig bis ${until} (Monitor nutzt Ersatzwoche, neuer Feed fehlt)`);
      const lines = new Set(Object.values(idx.routes).map((x) => x.n));
      return `${mb} MB, Zuordnung ${k.how} (${k.stops} Haltepunkte), ${k.deps.length} Zeiten, Linien ${[...lines].sort().join(' ')}, Index in ${Math.round((Date.now() - t0) / 1000)} s`;
    });
    await check('nextbike GBFS (WienMobil Rad)', async () => {
      const j = await get('/api/bikes?lat=48.2003&lon=16.3699&r=800&n=3');
      need(Array.isArray(j.stations) && j.stations.length, 'keine Radstationen um den Karlsplatz');
      need(j.stations.every((s) => Number.isFinite(s.bikes) && s.name), 'Felder bikes/name fehlen');
      return `${j.stations.length} Stationen`;
    });
    await check('WienMobil Auto Standorte (Mobilitätsdaten)', async () => {
      const j = await get('/api/cars?lat=48.2098&lon=16.3578&r=1500&n=5');
      need(Array.isArray(j.stations) && j.stations.length, 'keine Carsharing-Standorte beim Rathaus (CSV-Link evtl. erneuert)');
      need(j.stations.every((s) => s.name && Number.isFinite(s.lat) && Number.isFinite(s.lon)), 'Felder name/lat/lon fehlen');
      return `${j.stations.length} Standorte`;
    });
    await check('GeoSphere Wetter', async () => {
      const j = await get('/api/weather?lat=48.2003&lon=16.3699');
      need(Number.isFinite(j.temp), 'keine Temperatur');
      need(typeof j.raining === 'boolean', 'raining fehlt');
      return `${j.temp} °C, ${j.raining ? 'Regen' : 'trocken'}`;
    });
    await check('basemap.at Kacheln', async () => {
      const r = await fetch('https://mapsneu.wien.gv.at/basemap/bmapgrau/normal/google3857/15/11360/17874.png', { signal: AbortSignal.timeout(30_000) });
      need(r.ok && /image\//.test(r.headers.get('content-type') || ''), `HTTP ${r.status} ${r.headers.get('content-type')}`);
      return 'Kachel geladen';
    });
  } finally {
    srv.kill();
  }
  const lines = results.map((r) => `- ${r.ok ? '✅' : '❌'} **${r.name}**: ${r.detail}`);
  const report = `## API-Check ${new Date().toISOString()}\n\n${lines.join('\n')}\n`;
  console.log(report);
  if (process.env.GITHUB_STEP_SUMMARY) require('node:fs').appendFileSync(process.env.GITHUB_STEP_SUMMARY, report);
  require('node:fs').writeFileSync('api-check-report.md', report);
  process.exit(results.every((r) => r.ok) ? 0 : 1);
}
main();
