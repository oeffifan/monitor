'use strict';
process.env.DEMO = '1';
const test = require('node:test');
const assert = require('node:assert');
const { server, parseStationsCsv, searchStations } = require('../server.js');

test('Haltestellen-CSV wird nach DIVA gruppiert', () => {
  const csv = '\uFEFFDIVA;PlatformText;Municipality;MunicipalityID;Longitude;Latitude\n' +
    '60200627;Karlsplatz;Wien;90000;16,3699;48,2003\n60200627;Karlsplatz;Wien;90000;16.37;48.2\n60201104;Schlachthausgasse;Wien;90000;16.39;48.19\n';
  const list = parseStationsCsv(csv);
  assert.strictEqual(list.length, 2);
  assert.deepStrictEqual(list[0], { diva: '60200627', name: 'Karlsplatz', municipality: 'Wien', lat: 48.2003, lon: 16.3699 });
});

test('Suche ignoriert Groß-/Kleinschreibung und Umlaute', async () => {
  const r = await searchStations('schlachthaus');
  assert.strictEqual(r[0].name, 'Schlachthausgasse');
  assert.deepStrictEqual(await searchStations(''), []);
});

test('API-Endpunkte im Demo-Modus', async (t) => {
  await new Promise((r) => server.listen(0, '127.0.0.1', r));
  t.after(() => server.close());
  const base = `http://127.0.0.1:${server.address().port}`;
  const mon = await (await fetch(`${base}/api/monitor?diva=60201104`)).json();
  assert.ok(mon.data.monitors.length > 0);
  assert.ok(mon.data.monitors.every((m) => m.locationStop.properties.name === '60201104'));
  const dep = mon.data.monitors[0].lines[0].departures.departure[0].departureTime;
  assert.match(dep.timeReal, /^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d\.\d{3}[+-]\d{4}$/);
  assert.strictEqual((await fetch(`${base}/api/monitor`)).status, 400);
  assert.strictEqual((await fetch(`${base}/api/monitor?diva=abc`)).status, 400);
  const bikes = await (await fetch(`${base}/api/bikes?lat=48.1937&lon=16.3986&r=450&n=2`)).json();
  assert.strictEqual(bikes.stations.length, 2);
  assert.ok(bikes.stations[0].distance <= bikes.stations[1].distance);
  assert.strictEqual((await fetch(`${base}/api/bikes?lat=0&lon=0`)).status, 400);
  const tr = await (await fetch(`${base}/api/traffic?line=U3`)).json();
  assert.ok(tr.data.trafficInfos.length > 0);
  assert.strictEqual((await fetch(`${base}/../server.js`)).status, 200); // SPA-Fallback, keine Datei außerhalb
  const html = await (await fetch(`${base}/%2e%2e/server.js`)).text();
  assert.ok(!html.includes('createServer'));
  // kaputte URL-Kodierung und Nullbyte: 400 statt Serverfehler
  assert.strictEqual((await fetch(`${base}/%E0%A4%A`)).status, 400);
  assert.strictEqual((await fetch(`${base}/%00`)).status, 400);
  // Sicherheits-Header auf Seiten und API
  for (const u of ['/', '/app.js', '/api/health']) {
    const h = (await fetch(base + u)).headers;
    assert.match(h.get('content-security-policy') || '', /script-src 'self'/, u);
    assert.strictEqual(h.get('x-frame-options'), 'SAMEORIGIN', u);
    assert.strictEqual(h.get('x-content-type-options'), 'nosniff', u);
  }
});

test('Wetter-Zusammenfassung erkennt Regenbeginn und -ende', () => {
  const { summarizeWeather } = require('../server.js');
  const t0 = Date.parse('2026-12-10T18:00:00Z');
  const steps = (rr) => rr.map((v, i) => ({ t: t0 + i * 15 * 60_000, rr: v, temp: 5 }));
  assert.deepStrictEqual(summarizeWeather(steps([0, 0, 0.4, 0.2]), 5, 90, t0),
    { temp: 5, cloud: 90, raining: false, snow: false, startsIn: 30, endsIn: null });
  const r = summarizeWeather(steps([0.5, 0.3, 0, 0]), 0, 100, t0);
  assert.strictEqual(r.raining, true);
  assert.strictEqual(r.endsIn, 30);
  assert.strictEqual(summarizeWeather(steps([0.5]), -2, 100, t0).snow, false); // Temperatur der Stufe zählt (5 °C)
  // leichter Regen (echte Nowcast-Werte Wien, 10.12.2026) gilt als „regnet jetzt“
  const light = summarizeWeather(steps([0.04, 0.05, 0.05, 0.05, 0.06, 0.09, 0.1, 0.1]), 4, 100, t0);
  assert.strictEqual(light.raining, true);
  assert.strictEqual(light.startsIn, null);
  assert.strictEqual(summarizeWeather(steps([0.01, 0, 0, 0]), 4, 100, t0).raining, false);
});

test('WienMobil-Auto-CSV: Koordinaten mit Komma, BOM und unsaubere Titel', () => {
  const { parseCarsCsv } = require('../server.js');
  const csv = '﻿Bezirk;Adresse;Titel;Koordinaten;Link\n' +
    '1010;Lichtenfelsgasse 1;Rathaus U;48.209872, 16.357805;https://x.example/\n' +
    '1090;Spittelauer Lände ;Bahnhof Spittelau, Nordbergbrücke,;48.2357, 16.3589 ;https://x.example/\n' +
    '1220;Guido-Lammer-Gasse 89;Guido-Lammer-Gasse 89 (Parkspur bei U-Bahn Zugang;48.23, 16.50;https://x.example/\n' +
    '1010;kaputt;Ohne Koordinaten;;https://x.example/\n' +
    '1020;Taborstraße neben 114;Bruno Marek Allee #1;48.227985642029786, 16.390417646893912;https://x.example/\n' +
    '1020;Taborstraße neben 114;Bruno Marek Allee #2;48.22798121015716, 16.390359724315157;https://x.example/\n' +
    '1020;Taborstraße neben 114;Bruno Marek Allee #3;48.22797583209287, 16.39031319238545;https://x.example/\n';
  const list = parseCarsCsv(csv);
  assert.strictEqual(list.length, 4);
  assert.strictEqual(list[3].name, 'Bruno Marek Allee'); // „#1–#3“ am selben Ort → ein Standort
  assert.deepStrictEqual(list[0], { id: '48.20987,16.35780', name: 'Rathaus U', address: 'Lichtenfelsgasse 1', lat: 48.209872, lon: 16.357805 });
  assert.strictEqual(list[1].name, 'Bahnhof Spittelau, Nordbergbrücke');
  assert.strictEqual(list[1].address, 'Spittelauer Lände');
  assert.strictEqual(list[2].name, 'Guido-Lammer-Gasse 89 (Parkspur bei U-Bahn Zugang)');
});

test('WienMobil-Auto-Endpunkt im Demo-Modus', async (t) => {
  const { server: srv } = require('../server.js');
  await new Promise((r) => srv.listen(0, '127.0.0.1', r));
  t.after(() => srv.close());
  const base = `http://127.0.0.1:${srv.address().port}`;
  const j = await (await fetch(`${base}/api/cars?lat=48.1937&lon=16.3986&r=600&n=2`)).json();
  assert.strictEqual(j.stations.length, 1);
  assert.strictEqual(j.stations[0].name, 'Schlachthausgasse U');
  assert.strictEqual((await fetch(`${base}/api/cars?lat=0&lon=0`)).status, 400);
});

test('Antworten werden nur auf Wunsch gzip-komprimiert und bleiben inhaltlich gleich', async (t) => {
  const http = require('node:http');
  const fs = require('node:fs');
  const path = require('node:path');
  const { gunzipSync } = require('node:zlib');
  await new Promise((r) => server.listen(0, '127.0.0.1', r));
  t.after(() => server.close());
  const get = (url, encoding, method = 'GET') => new Promise((resolve, reject) => {
    const headers = encoding ? { 'Accept-Encoding': encoding } : {};
    http.request({ host: '127.0.0.1', port: server.address().port, path: url, method, headers, agent: false }, (res) => {
      const chunks = [];
      res.on('data', (c) => chunks.push(c));
      res.on('end', () => resolve({ headers: res.headers, body: Buffer.concat(chunks) }));
    }).on('error', reject).end();
  });

  for (const url of ['/app.js', '/', '/api/monitor?diva=60201104', '/api/traffic?line=U3']) {
    const plain = await get(url);
    const zipped = await get(url, 'gzip, deflate, br');
    assert.strictEqual(plain.headers['content-encoding'], undefined, url);
    assert.strictEqual(zipped.headers['content-encoding'], 'gzip', url);
    assert.strictEqual(zipped.headers.vary, 'Accept-Encoding', url);
    assert.strictEqual(zipped.headers['content-type'], plain.headers['content-type'], url);
    assert.strictEqual(Number(zipped.headers['content-length']), zipped.body.length, url);
    assert.ok(zipped.body.length < plain.body.length / 2, url);
    assert.ok(gunzipSync(zipped.body).equals(plain.body), url);
  }
  const font = '/fonts/inter-latin-wght-normal.woff2'; // schon komprimiert
  const f = await get(font, 'gzip');
  assert.strictEqual(f.headers['content-encoding'], undefined);
  assert.ok(f.body.equals(fs.readFileSync(path.join(__dirname, '../public', font))));
  assert.strictEqual((await get('/api/health', 'gzip')).headers['content-encoding'], undefined); // zu klein
  assert.strictEqual((await get('/app.js', 'gzip;q=0')).headers['content-encoding'], undefined);
  assert.strictEqual((await get('/app.js', 'gzip', 'HEAD')).body.length, 0);
});
