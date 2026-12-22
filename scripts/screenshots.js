// Erstellt die Screenshots für die README mit echten Live-Daten und basemap.at-Karte:
//   npm start   und danach   npm run screenshots
// Einzelne Bilder: ONLY=erdberg npm run screenshots
'use strict';
const { chromium } = require('playwright');
const path = require('node:path');

const BASE = process.env.BASE_URL || 'http://localhost:8080';
const OUT = process.argv[2] || path.join(__dirname, '..', 'docs');
const DSF = Number(process.env.DSF || 2);
const enc = (c) => Buffer.from(JSON.stringify(c)).toString('base64url');

const ERDBERG = { d: '60200289', n: 'Erdberg' };
const SCHLACHTHAUSGASSE = { d: '60201199', n: 'Schlachthausgasse' };
const KARLSPLATZ = { d: '60200657', n: 'Karlsplatz' };
const STEPHANSPLATZ = { d: '60201320', n: 'Stephansplatz' };
const SCHWEDENPLATZ = { d: '60201198', n: 'Schwedenplatz' };
const HERE = [48.1931, 16.4112]; // Beispielstandort zwischen den beiden Haltestellen

const shots = [
  { file: 'monitor-dark.jpg', cfg: { t: 'Büro Erdberg', s: [ERDBERG, SCHLACHTHAUSGASSE] } },
  { file: 'monitor-erdberg.jpg', go: true, cfg: { t: 'Erdberg', th: 'light', m: false, h: HERE, um: false, s: [ERDBERG] } },
  { file: 'monitor-light.jpg', cfg: { t: 'Büro Erdberg', th: 'light', lg: 'brand/beispiel-logo.svg', h: HERE, s: [ERDBERG, SCHLACHTHAUSGASSE] } },
  { file: 'monitor-karlsplatz.jpg', cfg: { t: 'Foyer Karlsplatz', th: 'light', s: [KARLSPLATZ] } },
  { file: 'monitor-summer.jpg', q: '&summer=1', cfg: { t: 'Büro Erdberg', th: 'light', s: [ERDBERG, SCHLACHTHAUSGASSE] } },
  { file: 'monitor-simple-contrast.jpg', cfg: { t: 'Eingang', th: 'contrast', sv: true, h: HERE, s: [ERDBERG, SCHLACHTHAUSGASSE] } },
  { file: 'monitor-english.jpg', cfg: { t: 'Main entrance', th: 'light', ln: 'en', h: HERE, s: [ERDBERG, SCHLACHTHAUSGASSE] } },
  { file: 'monitor-gross.jpg', cfg: { t: 'Foyer Karlsplatz', th: 'light', xl: true, s: [KARLSPLATZ] } },
  { file: 'monitor-three.jpg', cfg: { t: 'Lobby', th: 'light', c: 2, s: [ERDBERG, STEPHANSPLATZ, SCHWEDENPLATZ] } },
].filter((s) => s.file.includes(process.env.ONLY || ''));

// Alle sichtbaren Kartenkacheln fertig geladen (ohne Karte sofort erfüllt)
const mapReady = (page) => page.waitForFunction(() =>
  [...document.querySelectorAll('.leaflet-tile')].every((t) => t.classList.contains('leaflet-tile-loaded')), null, { timeout: 30000 });

(async () => {
  const browser = await chromium.launch();
  const ctx = await browser.newContext({ viewport: { width: 1920, height: 1080 }, deviceScaleFactor: DSF, locale: 'de-AT', timezoneId: 'Europe/Vienna' });
  const page = await ctx.newPage();
  page.on('console', (m) => { if (m.type() === 'error') console.error('console:', m.text()); });
  page.on('pageerror', (e) => console.error('pageerror:', e.message));
  for (const s of shots) {
    await page.goto(`${BASE}/?config=${enc(s.cfg)}${s.q || ''}`);
    await page.waitForSelector('.row');
    await page.waitForTimeout(3000); // Räder und Störungen kommen kurz nach den Abfahrten
    // go: erst aufnehmen, wenn gerade „Jetzt losgehen“ angezeigt wird
    if (s.go) await page.waitForSelector('.go-now', { timeout: 8 * 60000 });
    await mapReady(page);
    await page.screenshot({ path: path.join(OUT, s.file), quality: 85 });
    console.log('✓', s.file);
  }
  // Setup-Seite mit Suche
  if (!'setup.jpg'.includes(process.env.ONLY || '')) { await browser.close(); return; }
  await page.goto(`${BASE}/?setup&config=${enc({ t: 'Büro Erdberg', th: 'light', h: HERE, s: [SCHLACHTHAUSGASSE] })}`);
  await page.fill('#cfg-search', 'Erdb');
  await page.waitForSelector('#cfg-results li[data-diva]');
  await page.waitForSelector('.chip');
  await page.waitForTimeout(3000);
  await mapReady(page);
  await page.screenshot({ path: path.join(OUT, 'setup.jpg'), fullPage: true, quality: 85 });
  console.log('✓ setup.jpg');
  await browser.close();
})().catch((e) => { console.error(e); process.exit(1); });
