# Abfahrtsmonitor für Wiener Öffis

**Wann fährt die nächste U-Bahn, Straßenbahn oder der nächste Bus? Ein Blick auf den Bildschirm genügt.**

Der Abfahrtsmonitor macht aus einem Fernseher eine Abfahrtstafel für die Haltestellen in deiner Nähe.
Du richtest ihn einmal ein, danach läuft er von selbst, im Vorzimmer genauso wie im Büro.

![Abfahrtsmonitor mit zwei Haltestellen, Karte und Störungsmeldung](docs/monitor-light.jpg)

**Auf dieser Seite:** [Für wen?](#für-wen-ist-der-monitor) · [Was er zeigt](#was-der-monitor-zeigt) ·
[Darstellung](#so-kann-er-aussehen) · [So kommst du dazu](#in-drei-schritten-zum-eigenen-monitor) ·
[Häufige Fragen](#häufige-fragen) · [Technischer Teil](#technischer-teil-einrichtung-und-betrieb)

## Für wen ist der Monitor?

Für alle, die in Wien mit den Öffis unterwegs sind. Ein paar Beispiele:

- **Zu Hause:** Im Vorzimmer oder in der Küche siehst du, ob sich die nächste Bim noch ausgeht.
- **Im Wohnhaus oder in der WG:** Ein Bildschirm im Stiegenhaus oder Gemeinschaftsraum hilft allen.
- **Im Verein, in der Schule oder im Lokal:** Alle wissen, wann sie aufbrechen müssen, auf Wunsch auch auf Englisch.
- **In der Firma oder Ordination:** Im Büro, Foyer oder Wartebereich, auch mit großer Schrift und hohem Kontrast.

## Was der Monitor zeigt

- **Die nächsten Abfahrten in Echtzeit** für eine oder mehrere Haltestellen. Du bestimmst, welche Linien und
  Richtungen zu sehen sind.
- **„Jetzt losgehen“:** Der Monitor kennt den Fußweg zur Haltestelle und sagt, wann es Zeit ist aufzubrechen.
- **Störungen** auf deinen Linien sowie defekte Aufzüge und Rolltreppen.
- **Freie Räder** an den nächsten Stationen von WienMobil Rad.
- **Wetter** mit Hinweis, wenn es bald regnet oder schneit.
- **Eine Karte** mit deinem Standort und den Haltestellen.

Alles außer den Abfahrten kannst du ausschalten. Auf Wunsch zeigt der Monitor auch den nächsten Standort
von WienMobil Auto.

## So kann er aussehen

| Großanzeige: nur Abfahrten, von weitem lesbar | Einfache Ansicht mit hohem Kontrast |
|---|---|
| ![Großanzeige, nur Abfahrten](docs/monitor-gross.jpg) | ![Einfache Ansicht, weiße Schrift auf Schwarz](docs/monitor-simple-contrast.jpg) |
| **Dunkle Darstellung** | **Englisch, auch im Wechsel mit Deutsch** |
| ![Dunkle Darstellung](docs/monitor-dark.jpg) | ![Englische Anzeige](docs/monitor-english.jpg) |
| **Ohne Karte, mit WienMobil Rad** | **Viele Linien an einer Haltestelle** |
| ![Erdberg ohne Karte, mit freien Rädern](docs/monitor-erdberg.jpg) | ![Karlsplatz mit Karte](docs/monitor-karlsplatz.jpg) |

Du kannst den Monitor auch persönlich gestalten: mit eigenem Titel, Logo, eigenen Farben und eigener Schrift.

## In drei Schritten zum eigenen Monitor

1. **Bildschirm bereitstellen.** Ein vorhandener Fernseher reicht. Dahinter kommt ein kleiner Computer, etwa ein
   Raspberry Pi. Außerdem brauchst du Internet.
2. **Installieren.** Das ist einmal nötig und geht mit etwas Computererfahrung gut selbst.
   Die [Anleitung](#technischer-teil-einrichtung-und-betrieb) führt dich Schritt für Schritt durch.
3. **Haltestellen auswählen.** Das geht ohne Vorkenntnisse auf einer übersichtlichen Seite mit Live-Vorschau.
   Dann auf „Monitor starten“ klicken, fertig.

## Häufige Fragen

**Muss ich mich täglich darum kümmern?**
Nein. Der Monitor holt sich die Daten selbst. Mit dem empfohlenen Raspberry Pi startet er auch nach einem
Stromausfall von allein wieder.

**Was passiert, wenn das Internet ausfällt?**
Dann zeigt der Monitor die Abfahrten laut zuvor gespeichertem Fahrplan und weist darauf hin. Sobald die Verbindung
wieder da ist, kommen die Echtzeitdaten zurück.

**Kosten die Daten etwas?**
Nein. Abfahrten, Störungen, Räder, Wetter und Karte stammen aus frei zugänglichen Quellen. Du brauchst dafür
weder ein Konto noch einen Vertrag.

**Werden Daten über Personen gesammelt?**
Nein. Der Monitor hat keine Kamera-, Konto- oder Statistikfunktion und setzt keine Cookies.

**Kann ich mehrere Bildschirme betreiben?**
Ja. Jeder Bildschirm kann eigene Haltestellen und ein eigenes Aussehen haben.

**Welche Haltestellen gibt es?**
Alle Haltestellen aus dem offenen Verzeichnis der Wiener Linien. Der Monitor ist für Wien gemacht.

**Ist das ein Angebot der Wiener Linien?**
Nein, der Abfahrtsmonitor ist kein offizielles Produkt der Wiener Linien. Er nutzt deren offene Daten.

---

# Technischer Teil: Einrichtung und Betrieb

Ab hier geht es um Installation, Bedienung und Technik.

**Inhalt:** [Welche Variante?](#welche-variante-passt) · [Raspberry Pi](#einrichtung-mit-raspberry-pi-empfohlen) ·
[Zentraler Server](#zentraler-server-für-mehrere-bildschirme) · [Einstellungen](#einstellungen) ·
[Hilfe bei Problemen](#hilfe-bei-problemen) · [Technische Details](#technische-details)

## Welche Variante passt?

Der Monitor ist eine Webseite, die ein kleiner Server im eigenen Netzwerk ausliefert.

| Situation | Empfehlung |
|---|---|
| Ein Bildschirm | [Raspberry Pi](#einrichtung-mit-raspberry-pi-empfohlen) hinter dem Fernseher, Server und Anzeige in einem |
| Mehrere Bildschirme | [Zentraler Server](#zentraler-server-für-mehrere-bildschirme), jeder Bildschirm öffnet seinen Link |
| Nur ausprobieren | Node.js ab Version 18 installieren, im Projektordner `npm start` ausführen, `http://localhost:8080` öffnen |

> **Wichtig:** Die Weboberfläche hat keine Anmeldung. Betreibe den Server nur im eigenen Netzwerk und
> gib Port 8080 nicht ins Internet frei.

## Einrichtung mit Raspberry Pi (empfohlen)

### Das brauchst du

- Raspberry Pi 4 oder 5 (2 GB RAM reichen) mit offiziellem Netzteil
- microSD-Karte ab 16 GB
- Kabel von Micro-HDMI auf HDMI
- Netzwerk, am besten per LAN-Kabel, WLAN geht auch
- einmalig einen Laptop mit Kartenleser

### Schritt 1: Speicherkarte vorbereiten

1. [Raspberry Pi Imager](https://www.raspberrypi.com/software/) auf dem Laptop installieren und starten.
2. Das Gerät wählen und als Betriebssystem **Raspberry Pi OS (64-bit)** mit Desktop, nicht die Lite-Variante.
3. In den Anpassungen (je nach Version „Einstellungen bearbeiten“ oder eigene Schritte im Assistenten) festlegen:
   - Hostname: `abfahrtsmonitor`
   - Benutzername und Passwort (gut merken)
   - WLAN, falls kein Kabel verwendet wird
   - **SSH aktivieren**
4. Karte schreiben, in den Pi stecken und den Pi mit Fernseher und Strom verbinden.

### Schritt 2: Monitor installieren

1. Auf der GitHub-Seite dieses Projekts unter **Code → Download ZIP** die aktuelle Version herunterladen und
   auf dem Laptop entpacken. Den entpackten Ordner in `abfahrtsmonitor` umbenennen.
2. Am Laptop ein Terminal öffnen (Windows: PowerShell), in das Verzeichnis wechseln, in dem dieser Ordner liegt,
   und ihn auf den Pi kopieren:
   ```bash
   scp -r abfahrtsmonitor <benutzername>@abfahrtsmonitor.local:
   ```
3. Mit dem Pi verbinden und installieren:
   ```bash
   ssh <benutzername>@abfahrtsmonitor.local
   cd abfahrtsmonitor
   sudo bash deploy/install-raspberrypi.sh
   sudo reboot
   ```

Nach dem Neustart zeigt der Fernseher die Einrichtungsseite im Vollbild.

> **Mit Git:** Statt der Schritte 1 und 2 direkt am Pi `git clone <Repository-URL> abfahrtsmonitor` ausführen.
> Die Adresse steht auf der GitHub-Seite unter „Code“.

### Schritt 3: Haltestellen auswählen

![Einrichtungsseite mit Vorschau](docs/setup.jpg)

**Direkt am Fernseher:** Maus und Tastatur an den Pi anstecken, Haltestelle suchen, Linien auswählen und auf
**„Monitor starten“** klicken. Danach können Maus und Tastatur wieder weg.

**Vom Laptop aus:**

1. `http://abfahrtsmonitor.local:8080/?setup` öffnen.
2. Haltestellen und Aussehen wählen und auf **„Link kopieren“** klicken. Der Link enthält alle Einstellungen.
3. Den Link am Pi (per SSH wie in Schritt 2) eintragen und neu starten:
   ```bash
   sudo abfahrtsmonitor-set-url "<kopierter Link>"
   sudo reboot
   ```

### Was der Installer einrichtet

- den Server als Systemdienst `abfahrtsmonitor.service`, der beim Hochfahren und nach Fehlern selbst startet
- Chromium im Vollbild, automatische Anmeldung am Desktop, kein Bildschirmschoner
- einen täglichen Neustart um 04:00 Uhr (`/etc/cron.d/abfahrtsmonitor`)

**Aktualisieren:** die neue Version auf den Pi kopieren (oder `git pull`), den Installer erneut ausführen
und neu starten. Wurde der Monitor mit einem Link eingerichtet, diesen wieder mitgeben:

```bash
sudo bash deploy/install-raspberrypi.sh "<Monitor-Link>"
sudo reboot
```

## Zentraler Server für mehrere Bildschirme

### Server starten

Mit Docker, im Projektordner:

```bash
docker compose -f deploy/docker-compose.yml up -d
```

Ohne Docker mit Node.js ab Version 18, weitere Pakete sind nicht nötig:

```bash
npm start
```

### Bildschirme verbinden

1. Am Laptop `http://<server>:8080/?setup` öffnen, für jeden Bildschirm die Haltestellen wählen und
   den Link kopieren. Bildschirme mit gleichem Inhalt verwenden denselben Link.
2. Den Link am Bildschirm als Startseite hinterlegen:

| Gerät | So geht's |
|---|---|
| **Smart-TV oder Digital-Signage-Player** | Link im eingebauten Browser oder als Web-App öffnen. Der Browser muss aktuell sein. |
| **Android TV** | App „Fully Kiosk Browser“ installieren und den Link als Startseite setzen. |
| **Fire TV Stick** | Wie Android TV, aber nur bei Modellen mit Fire OS. Neuere Sticks mit Vega OS erlauben diese App nicht. |
| **PC oder Mini-PC** | Chrome oder Edge mit `--kiosk "<Monitor-Link>"` in den Autostart legen. |

## Einstellungen

**Öffnen:** Maus bewegen und auf das Zahnrad unten rechts klicken, oder Taste `S` drücken.

| Einstellung | Wirkung |
|---|---|
| **Linien und Richtungen** | Antippen blendet sie aus. Fahrten mit abweichendem Ziel, etwa zur Remise, haben einen eigenen Schalter. |
| **Nächste Abfahrt** | Blendet Zeilen aus, deren nächste Abfahrt erst später als in der gewählten Zeit kommt (10 bis 120 Minuten). |
| **Schriftgröße** | Bei „Groß“ und „Sehr groß“ blättert die Anzeige alle 10 Sekunden, wenn nicht alles Platz hat. |
| **Darstellung** | Dunkel, hell, hoher Kontrast oder automatisch nach Tageszeit. |
| **Sprache** | Deutsch, Englisch oder beide im Wechsel alle 15 Sekunden. |
| **Standort des Bildschirms** | Grundlage für Fußwege und „Jetzt losgehen“. Für lange Wege im Haus gibt es eine zusätzliche Gehzeit. |
| **Großanzeige / Einfache Ansicht** | Nur Abfahrten im Vollbild / nur die nächste Abfahrt je Richtung. |
| **Firmen-Design** | Akzentfarbe, Farbe der Kopfzeile und Schrift. Die Linienfarben bleiben unverändert. |

**Eigenes Logo:** Bilddatei nach `public/brand/` kopieren und in der Einrichtung zum Beispiel `brand/logo.svg` eintragen.

**Eigene Schrift:** Schriftdatei als `public/brand/font.woff2` ablegen und in der Einrichtung
„Eigene Firmenschrift“ wählen.

Am Raspberry Pi liegt der Ordner unter `/opt/abfahrtsmonitor/public/brand/`. Bei Docker die Dateien vor dem Bauen
in `public/brand/` legen und mit `docker compose -f deploy/docker-compose.yml up -d --build` neu bauen.
Für fremde Logos und Schriften brauchst du die nötigen Rechte.

**Was die Symbole bedeuten:**

- **Grüne Wellen** neben der Minute: Echtzeit. Ohne Wellen gilt die Zeit laut Fahrplan.
- **Blinkender Stern:** fährt gerade ab.
- **Graue Zeit:** zu Fuß nicht mehr erreichbar.
- **Eiswürfel** (Juni bis September): klimatisiertes Fahrzeug.

## Hilfe bei Problemen

| Problem | Lösung |
|---|---|
| `abfahrtsmonitor.local` wird nicht gefunden | Die IP-Adresse des Pi verwenden. Sie steht im Router oder am Pi nach `hostname -I`. |
| „Keine Echtzeitdaten · Fahrplan“ | Die Echtzeitdaten sind nicht erreichbar. Internet und [Netzwerk-Freigaben](#netzwerk-freigaben) prüfen. |
| Karte bleibt leer | Der Bildschirm selbst braucht Zugriff auf `mapsneu.wien.gv.at`. |
| Bildschirm zeigt keinen Monitor | Am Pi den Dienst prüfen (siehe unten) und neu starten. |

```bash
sudo systemctl status abfahrtsmonitor    # läuft der Dienst?
journalctl -u abfahrtsmonitor -f         # Protokoll ansehen
```

`http://<server>:8080/api/health` zeigt, ob der Server läuft, und eignet sich für eine automatische Überwachung.

## Technische Details

Die Wiener-Linien-Schnittstelle erlaubt keine direkten Browser-Abfragen (kein CORS). Deshalb läuft ein
kleiner Node-Server (`server.js`) als Proxy. Er cached die Antworten, damit auch viele Bildschirme das
Abfragelimit nicht ausreizen, und liefert bei kurzen Ausfällen die letzten Daten weiter.
Texte und API-Antworten werden gzip-komprimiert übertragen. Ein Monitor braucht damit je nach Haltestellen
rund 10 bis 20 MB pro Tag (ohne Kartenkacheln, die direkt von basemap.at kommen).

### Fahrplan bei Ausfällen

Fällt die Echtzeit-Schnittstelle aus, antwortet `/api/monitor` mit Abfahrten aus den GTFS-Fahrplandaten
(`plan.js`, `message.planned: true`). Der Feed (`ogd_realtime/doku/ogd/gtfs/gtfs.zip`, ca. 95 MB) wird
beim Start und danach täglich bedingt geladen (ETag), im Datenordner gespeichert und nur für die
angezeigten Haltestellen zu einem kleinen Index verarbeitet, der auch einen Neustart ohne Internet übersteht.
Ist der Feed abgelaufen (z. B. beim Fahrplanwechsel, bevor die Wiener Linien den neuen veröffentlichen),
nimmt der Rückfall bis zu sechs Wochen lang den gleichen Wochentag aus den letzten vier gültigen Wochen,
bevorzugt einen Tag ohne Feiertagsausnahmen. `/api/health` zeigt das Ende der Gültigkeit (`validUntil`).

Zusätzlich speichert der Browser den Fahrplan der eigenen Haltestellen für 48 Stunden. So läuft der Monitor
auch weiter, wenn der Server selbst nicht erreichbar ist.

### Schnittstellen des Servers

| Endpunkt | Quelle | Cache |
|---|---|---|
| `GET /api/stations?q=…` | `wienerlinien-ogd-haltestellen.csv` | 24 h |
| `GET /api/monitor?diva=…` | `ogd_realtime/monitor?diva=…&activateTrafficInfo=…` | 15 s |
| `GET /api/traffic?line=…` | `ogd_realtime/trafficInfoList?relatedLine=…` | 60 s |
| `GET /api/weather?lat=…&lon=…` | GeoSphere Austria `nowcast-v1-15min-1km` + `nwp-v2-1h-1km` | 10 min |
| `GET /api/bikes?lat=…&lon=…` | nextbike GBFS `nextbike_wr` (station_information + station_status) | 60 s |
| `GET /api/plan?diva=…` | Fahrplan (GTFS) der nächsten 48 h, kompakt zum Speichern im Browser | – |
| `GET /api/cars?lat=…&lon=…` | Standort-CSV WienMobil Auto (Mobilitätsdaten Österreich, `CARS_CSV`) | 24 h |

### Umgebungsvariablen

| Variable | Bedeutung | Standard |
|---|---|---|
| `PORT` | Port des Servers | `8080` |
| `HOST` | Adresse, auf der der Server lauscht | `0.0.0.0` |
| `DATA_DIR` | Ordner für die Fahrplandaten | systemd-`StateDirectory` bzw. Temp-Ordner |
| `PLAN_FALLBACK=0` | schaltet den Fahrplan bei Ausfällen ab | eingeschaltet |
| `DEMO=1` | erfundene Beispieldaten, kein Internet nötig | aus |

### Netzwerk-Freigaben

Falls eine Firewall ausgehende Verbindungen filtert, diese Adressen per HTTPS freigeben:

| Adresse | Wofür | Zugriff durch |
|---|---|---|
| `www.wienerlinien.at` | Abfahrten, Störungen, Fahrplan | Server |
| `gbfs.nextbike.net` | WienMobil Rad | Server |
| `dataset.api.hub.geosphere.at` | Wetter | Server |
| `cipfileshareprod.blob.core.windows.net` | WienMobil Auto (nur wenn eingeschaltet) | Server |
| `mapsneu.wien.gv.at` | Karte | Bildschirm |

### Entwicklung

```bash
npm run demo          # Demo-Modus mit erfundenen Beispieldaten
npm test
npm run screenshots   # Screenshots nach docs/ (Server mit Live-Daten muss laufen: npm start; benötigt Playwright)
```

Sicherheitslücken bitte wie in [SECURITY.md](SECURITY.md) beschrieben melden.

Eingebundene Bibliotheken: [Leaflet](https://leafletjs.com) 1.9.4 (BSD-2-Clause),
Schrift [Inter](https://rsms.me/inter/) (SIL Open Font License), beide lokal, ohne CDN.

**Datenquellen:** [Wiener Linien Open Data](https://www.data.gv.at/katalog/dataset/wiener-linien-echtzeitdaten-via-datendrehscheibe-wien) (CC BY 4.0),
WienMobil Rad über den offenen GBFS-Feed von nextbike,
[WienMobil Auto](https://mobilitaetsdaten.gv.at/daten/standorte-von-carsharing-wm-auto) über Mobilitätsdaten Österreich,
Wetter von GeoSphere Austria (CC BY 4.0), Karte von [basemap.at](https://basemap.at) (CC BY 4.0).

## Lizenz

Der Code steht unter der [MIT-Lizenz](LICENSE). Ausgenommen sind mitgelieferte Komponenten mit eigener Lizenz:
[Leaflet](public/vendor/leaflet/LICENSE) (BSD-2-Clause) und die Schrift [Inter](public/fonts/LICENSE-Inter.txt) (SIL OFL 1.1).
Für die Daten gelten die Bedingungen der jeweiligen Anbieter.
