#!/usr/bin/env bash
# ---------------------------------------------------------------------------
#  Abfahrtsmonitor – Ein-Befehl-Installation für Raspberry Pi (Kiosk-Modus)
#
#  Getestet für Raspberry Pi OS (Bookworm/Trixie, Desktop-Variante, 64 Bit).
#  Richtet ein:
#    1. den Abfahrtsmonitor als Systemdienst (startet automatisch)
#    2. Chromium im Vollbild, das nach dem Hochfahren den Monitor öffnet
#    3. kein Bildschirmschoner, keine Fehlermeldungen, nächtlicher Neustart
#
#  Aufruf (im entpackten Projektordner):
#    sudo ./deploy/install-raspberrypi.sh                 # Einrichtung am TV
#    sudo ./deploy/install-raspberrypi.sh "<Monitor-Link>" # Link aus der Einrichtung
# ---------------------------------------------------------------------------
set -euo pipefail

APP_DIR=/opt/abfahrtsmonitor
CONF_DIR=/etc/abfahrtsmonitor
PORT="${PORT:-8080}"
KIOSK_URL="${1:-}"
SRC_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"

say()  { printf '\n\033[1;31m▶\033[0m \033[1m%s\033[0m\n' "$*"; }
fail() { printf '\n\033[1;31m✖ %s\033[0m\n' "$*" >&2; exit 1; }

[ "$(id -u)" -eq 0 ] || fail "Bitte mit sudo ausführen: sudo $0 $*"
[ -f "$SRC_DIR/server.js" ] || fail "server.js nicht gefunden – Skript bitte aus dem Projektordner starten."

# Benutzer, der am Bildschirm angemeldet ist (Desktop-Autologin)
KIOSK_USER="${SUDO_USER:-}"
if [ -z "$KIOSK_USER" ] || [ "$KIOSK_USER" = "root" ]; then
  KIOSK_USER="$(getent passwd 1000 | cut -d: -f1)"
fi
[ -n "$KIOSK_USER" ] || fail "Kein Desktop-Benutzer gefunden."
KIOSK_HOME="$(getent passwd "$KIOSK_USER" | cut -d: -f6)"

say "Pakete installieren (Node.js, Chromium) …"
apt-get update -qq
apt-get install -y -qq nodejs curl unclutter >/dev/null 2>&1 || apt-get install -y -qq nodejs curl >/dev/null
if ! command -v chromium >/dev/null && ! command -v chromium-browser >/dev/null; then
  apt-get install -y -qq chromium >/dev/null 2>&1 || apt-get install -y -qq chromium-browser >/dev/null
fi
NODE_MAJOR="$(node -p 'process.versions.node.split(".")[0]')"
[ "$NODE_MAJOR" -ge 18 ] || fail "Node.js $NODE_MAJOR ist zu alt (mindestens 18 nötig)."
CHROMIUM="$(command -v chromium || command -v chromium-browser)"

say "Abfahrtsmonitor nach $APP_DIR kopieren …"
mkdir -p "$APP_DIR" "$CONF_DIR"
cp -r "$SRC_DIR/server.js" "$SRC_DIR/plan.js" "$SRC_DIR/package.json" "$SRC_DIR/public" "$SRC_DIR/fixtures" "$APP_DIR/"
id abfahrtsmonitor >/dev/null 2>&1 || useradd --system --no-create-home --shell /usr/sbin/nologin abfahrtsmonitor

say "Systemdienst einrichten …"
cat > /etc/systemd/system/abfahrtsmonitor.service <<UNIT
[Unit]
Description=Abfahrtsmonitor (Wiener Öffis, Echtzeit)
After=network-online.target
Wants=network-online.target

[Service]
User=abfahrtsmonitor
# Fahrplandaten (GTFS) für den Rückfall ohne Internet, landet in /var/lib/abfahrtsmonitor
StateDirectory=abfahrtsmonitor
WorkingDirectory=$APP_DIR
Environment=PORT=$PORT
Environment=HOST=0.0.0.0
EnvironmentFile=-$CONF_DIR/env
ExecStart=$(command -v node) $APP_DIR/server.js
Restart=always
RestartSec=5
NoNewPrivileges=true
ProtectSystem=strict
ProtectHome=true
PrivateTmp=true

[Install]
WantedBy=multi-user.target
UNIT
systemctl daemon-reload
systemctl enable --now abfahrtsmonitor.service

# Startseite des Kiosks: eigener Link oder die Einrichtungsseite
if [ -n "$KIOSK_URL" ]; then
  # Link von einem anderen Rechner? -> Pfad + Konfiguration auf den lokalen Server umbiegen
  KIOSK_URL="http://localhost:$PORT/$(printf '%s' "$KIOSK_URL" | sed -E 's#^https?://[^/]+/?##')"
else
  KIOSK_URL="http://localhost:$PORT/"
fi
echo "$KIOSK_URL" > "$CONF_DIR/kiosk-url"

say "Kiosk-Start für Benutzer '$KIOSK_USER' einrichten …"
cat > /usr/local/bin/abfahrtsmonitor-kiosk <<KIOSK
#!/usr/bin/env bash
# Startet Chromium im Vollbild mit dem Abfahrtsmonitor.
URL="\$(cat $CONF_DIR/kiosk-url 2>/dev/null || echo http://localhost:$PORT/)"
for i in \$(seq 1 60); do curl -fs http://localhost:$PORT/api/health >/dev/null && break; sleep 1; done
PROFILE="\$HOME/.config/abfahrtsmonitor-chromium"
# "Chromium wurde nicht korrekt beendet"-Hinweis unterdrücken
sed -i 's/"exited_cleanly":false/"exited_cleanly":true/; s/"exit_type":"[^"]*"/"exit_type":"Normal"/' "\$PROFILE/Default/Preferences" 2>/dev/null || true
command -v unclutter >/dev/null && [ -n "\${DISPLAY:-}" ] && unclutter -idle 1 -root &
exec $CHROMIUM --kiosk "\$URL" \\
  --user-data-dir="\$PROFILE" \\
  --noerrdialogs --disable-infobars --disable-session-crashed-bubble \\
  --disable-features=Translate,TranslateUI --no-first-run --password-store=basic \\
  --check-for-update-interval=31536000 --autoplay-policy=no-user-gesture-required \\
  --overscroll-history-navigation=0 --disable-pinch
KIOSK
chmod 755 /usr/local/bin/abfahrtsmonitor-kiosk

# Autostart: labwc (aktuelles Raspberry Pi OS), wayfire (ältere Bookworm-Versionen), X11/LXDE
install -d -o "$KIOSK_USER" -g "$KIOSK_USER" "$KIOSK_HOME/.config/labwc" "$KIOSK_HOME/.config/autostart"
LABWC_AUTOSTART="$KIOSK_HOME/.config/labwc/autostart"
touch "$LABWC_AUTOSTART"
grep -q abfahrtsmonitor-kiosk "$LABWC_AUTOSTART" || echo "/usr/local/bin/abfahrtsmonitor-kiosk &" >> "$LABWC_AUTOSTART"
cat > "$KIOSK_HOME/.config/autostart/abfahrtsmonitor.desktop" <<DESKTOP
[Desktop Entry]
Type=Application
Name=Abfahrtsmonitor
Exec=/usr/local/bin/abfahrtsmonitor-kiosk
X-GNOME-Autostart-enabled=true
DESKTOP
WAYFIRE_INI="$KIOSK_HOME/.config/wayfire.ini"
if [ -f "$WAYFIRE_INI" ] && ! grep -q abfahrtsmonitor "$WAYFIRE_INI"; then
  printf '\n[autostart]\nabfahrtsmonitor = /usr/local/bin/abfahrtsmonitor-kiosk\n' >> "$WAYFIRE_INI"
fi
chown -R "$KIOSK_USER:$KIOSK_USER" "$KIOSK_HOME/.config"

say "Autologin, Bildschirmschoner und nächtlichen Neustart einstellen …"
if command -v raspi-config >/dev/null; then
  raspi-config nonint do_boot_behaviour B4 || true   # Desktop mit Autologin
  raspi-config nonint do_blanking 1 || true          # Bildschirm nie abschalten
fi
cat > /etc/cron.d/abfahrtsmonitor <<CRON
# Täglicher Neustart um 04:00 Uhr für zuverlässigen Dauerbetrieb
0 4 * * * root /sbin/shutdown -r now
CRON

cat > /usr/local/bin/abfahrtsmonitor-set-url <<SETURL
#!/usr/bin/env bash
# Setzt den Monitor-Link für den Kiosk und startet Chromium neu.
set -e
[ "\$(id -u)" -eq 0 ] || { echo "Bitte mit sudo ausführen."; exit 1; }
[ -n "\${1:-}" ] || { echo "Aufruf: sudo abfahrtsmonitor-set-url \"<Link aus der Einrichtung>\""; exit 1; }
echo "http://localhost:$PORT/\$(printf '%s' "\$1" | sed -E 's#^https?://[^/]+/?##')" > $CONF_DIR/kiosk-url
pkill -f abfahrtsmonitor-chromium || true
echo "Gespeichert. Der Monitor startet beim nächsten Neustart (sudo reboot) mit dem neuen Link."
SETURL
chmod 755 /usr/local/bin/abfahrtsmonitor-set-url

IP="$(hostname -I 2>/dev/null | awk '{print $1}')"
say "Fertig!"
cat <<DONE

  Der Monitor startet nach einem Neustart automatisch im Vollbild:   sudo reboot

  • Einrichtung am TV:      Maus bewegen → Zahnrad, oder Taste S
  • Einrichtung vom Laptop: http://${IP:-<IP-des-Pi>}:$PORT/?setup
      → Haltestellen wählen, „Link kopieren“, dann am Pi:
        sudo abfahrtsmonitor-set-url "<Link>"

DONE
