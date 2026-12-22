#!/usr/bin/env node
// Einfache Sicherheitsprüfung für CI und PR-Reviews.
// Schlägt fehl bei typischen Backdoor-Mustern, neuen Abhängigkeiten oder unbekannten Hosts.
'use strict';
const { execFileSync } = require('node:child_process');
const fs = require('node:fs');

const ALLOWED_HOSTS = new Set([
  'www.wienerlinien.at', 'gbfs.nextbike.net', 'mapsneu.wien.gv.at', 'dataset.api.hub.geosphere.at',
  'localhost', '127.0.0.1', 'github.com', 'leafletjs.com', 'basemap.at', 'www.basemap.at',
  'creativecommons.org', 'www.raspberrypi.com', 'abfahrtsmonitor.local', 'rsms.me', 'data.wien.gv.at', 'www.data.gv.at', 'data.geosphere.at', 'nextbike.net', 'www.nextbike.at',
  'cipfileshareprod.blob.core.windows.net', 'mobilitaetsdaten.gv.at', 'www.mobilitaetsdaten.gv.at',
]);
const SKIP = [/^docs\//, /^public\/vendor\//, /^public\/fonts\//, /^fixtures\//, /\.(png|jpg|svg|woff2?|ico)$/i, /^scripts\/security-check\.js$/];
const RULES = [
  [/\beval\s*\(/, 'eval()'],
  [/\bnew\s+Function\s*\(/, 'new Function()'],
  [/child_process/, 'child_process (Prozesse starten)'],
  [/\b(?:execSync|spawnSync|execFile)\s*\(/, 'Prozessaufruf'],
  [/(?:curl|wget)[^\n|]*\|\s*(?:ba|z)?sh/, 'curl | sh'],
  [/[A-Za-z0-9+/]{300,}={0,2}/, 'sehr langer Base64-Block (verschleierter Code?)'],
  [/\\x[0-9a-f]{2}(?:\\x[0-9a-f]{2}){15,}/i, 'Hex-kodierte Zeichenkette'],
  [/document\.cookie|localStorage\.getItem\(['"]token/i, 'Zugriff auf Cookies/Tokens'],
  [/(?:api[_-]?key|secret|password|token)\s*[:=]\s*['"][^'"]{12,}['"]/i, 'mögliches Geheimnis im Code'],
];
// Für diese Dateien sind einzelne Regeln erwartet (z. B. Installer)
const EXPECTED = { 'deploy/install-raspberrypi.sh': ['Prozessaufruf'], 'scripts/api-check.js': ['child_process (Prozesse starten)'] };

const files = execFileSync('git', ['ls-files'], { encoding: 'utf8' }).split('\n').filter(Boolean)
  .filter((f) => !SKIP.some((r) => r.test(f)));
const problems = [];
for (const f of files) {
  let text;
  try { text = fs.readFileSync(f, 'utf8'); } catch { continue; }
  for (const [re, what] of RULES) {
    if ((EXPECTED[f] || []).includes(what)) continue;
    if (re.test(text)) problems.push(`${f}: ${what}`);
  }
  if (/^\.github\//.test(f) && /pull_request_target/.test(text)) problems.push(`${f}: pull_request_target in Workflow`);
  if (/^\.github\/workflows\//.test(f)) {
    for (const m of text.matchAll(/uses:\s*([^\s#]+)/g)) {
      if (!/@[0-9a-f]{40}$/.test(m[1])) problems.push(`${f}: Action nicht auf Commit-SHA gepinnt (${m[1]})`);
    }
  }
  for (const m of text.matchAll(/https?:\/\/([a-zA-Z0-9.-]+)/g)) {
    const host = m[1].toLowerCase();
    if (!ALLOWED_HOSTS.has(host) && !host.endsWith('.example')) problems.push(`${f}: unbekannter Host ${host}`);
  }
}
const pkg = JSON.parse(fs.readFileSync('package.json', 'utf8'));
for (const k of ['dependencies', 'devDependencies', 'optionalDependencies']) {
  if (pkg[k] && Object.keys(pkg[k]).length) problems.push(`package.json: ${k} hinzugefügt (Projekt ist bewusst ohne Abhängigkeiten)`);
}
for (const k of ['preinstall', 'install', 'postinstall', 'prepare']) {
  if (pkg.scripts && pkg.scripts[k]) problems.push(`package.json: Lifecycle-Script „${k}“`);
}
if (problems.length) {
  console.error('Sicherheitsprüfung fehlgeschlagen:\n- ' + [...new Set(problems)].join('\n- '));
  process.exit(1);
}
console.log(`Sicherheitsprüfung ok (${files.length} Dateien).`);
