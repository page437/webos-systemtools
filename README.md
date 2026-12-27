# Systemtools für LG webOS

Eine kleine App für LG-Fernseher mit [Homebrew Channel](https://github.com/webosbrew/webos-homebrew-channel) und Root: Sie zeigt, **wie der Fernseher gestartet ist** und **wie stark CPU und RAM ausgelastet sind**, macht auf Knopfdruck einen **Kaltstart** (normal oder abgesichert) und legt fest, **was nach dem Einschalten erscheint**.

**Neue Kennung ab 1.6.0:** `io.github.page437.systemtools` (vorher `io.github.page437.neustart`). Der Fernseher hält sie für eine neue App: Systemtools neu installieren und die alte Fassung löschen. Startbildschirm und Start-App bleiben eingestellt.

*created by page437 with assistance from [Claude](https://claude.ai)*

## Bedienung

| Taste | Wirkung |
|---|---|
| Hoch / Runter | Zeile wählen |
| OK | Schalter umlegen, neu starten oder schließen |
| Links / Rechts | abgesicherten Modus aus- oder einschalten |
| Zurück | schließen, ohne etwas zu ändern |

Der Zeiger der Magic Remote geht auch. Der Schalter gilt erst, wenn man wirklich neu startet.

## Startbildschirm und Start-App

- **Startbildschirm:** wechselt zwischen dem LG-Menü und einem eigenen Launcher. Unterstützt wird zurzeit LUMA Apps Only. LGs Dateien bleiben unverändert, der Wechsel zurück stellt alles wieder her.
- **Sicherheitsnetz:** Startet der Fernseher abgesichert (Failsafe), erscheint das originale LG-Menü, sonst der eigene Launcher. Stürzt der Launcher beim Einschalten ab, wird nach etwa einer Minute automatisch auf das LG-Menü umgeschaltet. Wurde er gelöscht, kommt es sofort.
- **Nach einem Update des Launchers** zeigt die Zeile „bitte erneuern“. Einmal OK richtet die neue Fassung ein.
- **Nach dem Kaltstart öffnen:** eine App oder ein HDMI-Eingang, der nach dem Kaltstart von selbst aufgeht. Das geht nur mit dem eigenen Launcher als Startbildschirm.
- Die Seite zeigt auch den letzten Eingang, den der Fernseher gespeichert hat.

Beides gilt nach einem Kaltstart. Mit „Quick Start+“ geht der Fernseher beim Ausschalten nur in den Standby und kommt ohne Kaltstart zurück.

## Was die Anzeige bedeutet

- **Normal gestartet:** alles läuft wie gewohnt.
- **Abgesichert gestartet (Failsafe):** SSH, Update-Sperre und Startprogramme fehlen. Meistens hilft ein normaler Neustart.
- **Der Fernseher startet noch:** kurz warten. Geht er jetzt aus, startet er beim nächsten Mal abgesichert.

Zwei Balken zeigen die **Auslastung von CPU und RAM**, alle fünf Sekunden neu gemessen. Ab 90 % werden sie orange. Beim RAM zählt nur, was Apps wirklich belegen, der Zwischenspeicher des Systems gilt als frei.

**RAM freigeben** beendet die Apps, die der Fernseher im Hintergrund im Speicher hält, und zeigt danach, wie viel das gebracht hat. Startbildschirm, Eingänge und AirPlay bleiben an. Manche Apps lädt der Fernseher später von selbst wieder vor.

Dazu kommen Laufzeit, IP-Adresse, SSH, Update-Sperre und die Zahl der Startprogramme (`/var/lib/webosbrew/init.d`).

**Alle Infos anzeigen** öffnet eine zweite Seite: Modell, webOS, Firmware, Temperatur, Netzwerk und WLAN-Empfang, freier Speicher, Zugänge und alle selbst installierten Apps mit Version. Die App schickt nichts davon irgendwohin.

Der Schalter „Failsafe Mode“ im Homebrew Channel zeigt nur, was für den **nächsten** Start eingestellt ist. Nach einem abgesicherten Start steht er schnell wieder auf „aus“. Diese App erkennt deshalb an den Spuren des Startprogramms, wie der Fernseher **wirklich** gestartet ist.

## Bauen und testen

- `npm run build` baut `dist/io.github.page437.systemtools_<version>_all.ipk` (Node, Python und tar, keine LG-Werkzeuge).
- `npm test` prüft die Bedienung in Chromium mit einem nachgeahmten Fernseher (Playwright nötig, siehe `test/browser.js`).

Benutzt auf einem Fernseher mit webOS 6. Inoffiziell, ohne Verbindung zu LG oder webosbrew. Lizenz: [MIT](LICENSE).
