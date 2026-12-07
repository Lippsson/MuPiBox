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

Das bringt die Box auf den Stand einer frischen Installation, nur **ohne WLAN**. Zurückgesetzt werden:

- alle Einstellungen, Konten und Zugänge (Spotify, Telegram, NAS, MQTT …), das Passwort der App und der Name der Box im Netzwerk,
- die Bibliothek, die Benutzer, die NFC-Zuordnungen, die Fotos und die Protokolle,
- **alle Mediendateien und Podcasts auf der Box** (ein eingebundenes NAS bleibt unberührt),
- alle [Erweiterungen](../erweiterungen/index.md) samt ihren Einstellungen,
- alle WLAN-Zugänge und alle Bluetooth-Kopplungen.

Es bleibt nur die installierte Version. Zur Bestätigung tippst du in der App das Wort **RESET** ein. Danach startet die Box von selbst neu und ist nur noch per Netzwerkkabel oder am Display erreichbar, bis du ein WLAN einrichtest. Bevor die Box etwas ändert, legt sie die bisherigen Einstellungen als `mupiboxconfig-before-reset-…json` in `/etc/mupibox/backup/` beiseite. Mediendateien, Bibliothek und WLAN-Zugänge sind danach weg.

> [!WARNING]
> Das lässt sich nicht rückgängig machen. Zieh vorher ein **volles Backup** (Konfiguration, Bibliothek und Medien), wenn du etwas davon noch brauchst.

## Wann sichern?

- **vor jedem Update** ([Updates](updates.md)),
- vor Änderungen mit dem JSON-Editor ([System- und Experteneinstellungen](system.md)),
- nach größeren Änderungen an der Bibliothek,
- vor einem Umzug der Box auf eine neue Speicherkarte.

> [!NOTE]
> Das Konfigurations-Backup enthält die Einstellungen **einschließlich** der darin gespeicherten Passwörter und Zugänge. Gib die Datei nicht aus der Hand, und hänge sie nicht an eine Fehlermeldung an. Wenn du Hilfe brauchst, nimm die **Support-Infos** unter **Über die Box**: Sie lassen Passwörter, Tokens und Konten weg ([Protokolle und Zustand](protokolle.md)).
