# Sicherheit

Bitte Sicherheitslücken **nicht** als öffentliches Issue melden, sondern direkt an die Maintainer
(GitHub: „Report a vulnerability“ im Reiter Security).

Grundsätze des Projekts:

- Keine npm-Abhängigkeiten. Der Server nutzt nur Node-Bordmittel, das Frontend hat nur das mitgelieferte Leaflet.
- Externe Hosts sind auf Wiener Linien, nextbike, GeoSphere Austria und basemap.at beschränkt.
  `scripts/security-check.js` prüft das in jeder CI.
- GitHub-Actions sind auf Commit-SHAs festgelegt und laufen mit minimalen Rechten. `pull_request_target` wird nicht verwendet.
- Jeder Pull Request wird vor dem Merge auf Backdoors, verschleierten Code, neue Hosts und neue Abhängigkeiten geprüft.
- Der Server sendet eine Content-Security-Policy (nur eigene Skripte, keine fremden Frames) sowie `X-Frame-Options`, `nosniff` und `Referrer-Policy: no-referrer`.
- Texte aus fremden Datenquellen werden nie als HTML eingefügt, sondern escaped oder über `DOMParser` in reinen Text gewandelt.
