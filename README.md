# Neustart für LG webOS

Eine kleine App für LG-Fernseher mit [Homebrew Channel](https://github.com/webosbrew/webos-homebrew-channel) und Root: Sie zeigt, **wie der Fernseher gestartet ist**, und startet ihn mit einem Druck neu, normal oder abgesichert.

*created by page437 with [claude.ai](https://claude.ai)*

## Bedienung

| Taste | Wirkung |
|---|---|
| Hoch / Runter | Zeile wählen |
| OK | Schalter umlegen, neu starten oder schließen |
| Links / Rechts | abgesicherten Modus aus- oder einschalten |
| Zurück | schließen, ohne etwas zu ändern |

Der Zeiger der Magic Remote geht auch. Der Schalter gilt erst, wenn man wirklich neu startet.

## Was die Anzeige bedeutet

- **Normal gestartet:** alles läuft wie gewohnt.
- **Abgesichert gestartet (Failsafe):** SSH, Update-Sperre und Startprogramme fehlen. Meistens hilft ein normaler Neustart.
- **Der Fernseher startet noch:** kurz warten. Geht er jetzt aus, startet er beim nächsten Mal abgesichert.

Dazu kommen Laufzeit, IP-Adresse, SSH, Update-Sperre und die Zahl der Startprogramme (`/var/lib/webosbrew/init.d`).

**Alle Infos anzeigen** öffnet eine zweite Seite: Modell, webOS, Firmware, Temperatur, Netzwerk und WLAN-Empfang, freier Speicher, Zugänge und alle selbst installierten Apps mit Version. Die App schickt nichts davon irgendwohin.

Der Schalter „Failsafe Mode“ im Homebrew Channel zeigt nur, was für den **nächsten** Start eingestellt ist. Nach einem abgesicherten Start steht er schnell wieder auf „aus“. Diese App erkennt deshalb an den Spuren des Startprogramms, wie der Fernseher **wirklich** gestartet ist.

## Bauen und testen

- `npm run build` baut `dist/io.github.page437.neustart_<version>_all.ipk` (Node, Python und tar, keine LG-Werkzeuge).
- `npm test` prüft die Bedienung in Chromium mit einem nachgeahmten Fernseher (Playwright nötig, siehe `test/browser.js`).

Benutzt auf einem Fernseher mit webOS 6. Inoffiziell, ohne Verbindung zu LG oder webosbrew. Lizenz: [MIT](LICENSE).
