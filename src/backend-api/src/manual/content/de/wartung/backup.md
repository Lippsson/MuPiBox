# Backup

**Einstellungen › System › Backup**

## Sichern

| Art | Inhalt |
| --- | --- |
| **Konfigurations-Backup** | die Einstellungen (`mupiboxconfig.json`), die Bibliothek (`data.json`), die eigenen Cover und die Einstellungen der installierten [Erweiterungen](../erweiterungen/index.md) (etwa die Pins der Tasten oder der Ort beim Wetter) |
| **Voll-Backup** | zusätzlich **alle Medien der SD-Karte** und die hochgeladenen Fotos und Videos ([Fotos](../fotos/hochladen.md#sicherung)). Kann mehrere GB groß werden und dauern |

Tippe bei der gewünschten Art auf **Herunterladen**. Die Datei landet auf deinem PC oder Handy. Bewahre sie nicht nur auf der Box selbst auf.

## Einspielen

Tippe unter **Einspielen** auf **Backup-Datei wählen**, wähle die Datei und tippe auf **Backup einspielen**. Das geht mit Backups dieser App und des früheren Admin-Interface (bis MuPiBox 5.0). Danach startet die Box neu.

Die Erweiterungen selbst stecken nicht im Backup, nur ihre Einstellungen. Fehlen nach dem Einspielen Erweiterungen auf der Box, nennt die App sie: Installiere sie unter **Einstellungen › System › Erweiterungen** neu, ihre Einstellungen sind dann schon da. Ein Backup von MuPiBox 5.1 lässt sich nicht auf einer Box mit 5.0 einspielen; aktualisiere die Box vorher.

> [!WARNING]
> Das Einspielen **überschreibt** die aktuellen Einstellungen und die Bibliothek. Es ist als Rückweg gedacht, wenn etwas kaputt ist, und nicht als Änderung im Betrieb.

## MuPiBox zurücksetzen

**Einstellungen › System › Über die Box › MuPiBox zurücksetzen**

Das lädt alle Einstellungen so, wie sie nach einer frischen Neuinstallation sind. Zurückgesetzt werden die Einstellungen der Box (Lautstärke, Aussehen, Zeiten, Konten und Zugänge wie Spotify), die Einstellungen der [Erweiterungen](../erweiterungen/index.md) und eigene Start-, Abschied- und Akkubilder. Es **bleiben**: das Passwort der App, der Name der Box im Netzwerk, die Bibliothek mit allen Medien, die Benutzer, die zugeordneten NFC-Tags und die Erweiterungen selbst.

Mit dem Schalter **Auch die Bibliothek leeren** verschwinden zusätzlich die Einträge der Bibliothek. Die Mediendateien auf der Box bleiben dabei erhalten. Bevor die Box etwas ändert, legt sie die bisherigen Einstellungen als `mupiboxconfig-before-reset-…json` in `/etc/mupibox/backup/` beiseite. Danach fragt die App, ob die Box neu starten soll. Erst dann gilt alles überall.

> [!WARNING]
> In der App lässt sich das nicht rückgängig machen. Zieh vorher ein **Konfigurations-Backup**, wenn du die Einstellungen noch brauchst.

## Wann sichern?

- **vor jedem Update** ([Updates](updates.md)),
- vor Änderungen mit dem JSON-Editor ([System- und Experteneinstellungen](system.md)),
- nach größeren Änderungen an der Bibliothek,
- vor einem Umzug der Box auf eine neue Speicherkarte.

> [!NOTE]
> Das Konfigurations-Backup enthält die Einstellungen **einschließlich** der darin gespeicherten Passwörter und Zugänge. Gib die Datei nicht aus der Hand, und hänge sie nicht an eine Fehlermeldung an. Wenn du Hilfe brauchst, nimm die **Support-Infos** unter **Über die Box**: Sie lassen Passwörter, Tokens und Konten weg ([Protokolle und Zustand](protokolle.md)).
