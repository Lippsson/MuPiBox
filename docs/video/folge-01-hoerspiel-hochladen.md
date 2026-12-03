# Folge 1 (Pilot): Ein Hörspiel auf die Box laden

**Ziel:** Zuschauer laden ein eigenes Hörspiel vom Handy auf die Box und starten es am Display.
**Länge:** etwa 3:30 Minuten.
**Version:** aufgenommen mit MuPiBox 5.0.18 (stable).
**Quelle im Handbuch:** Inhalte › Eigene Hörspiele und Musik (Abschnitt „Aus der App hochladen“).
**Bild:** Display links (800 x 480, 1.6x), App rechts (Handy-Fenster). Siehe [README](README.md).

Diese Tabelle ist die einzige Quelle für Sprechtext und Untertitel: `tools/video/compose.py` liest sie ein. Spalten: Nummer, Bild, Aktion, Sprechtext (wörtlich), ungefähre Sekunden.

## Voraussetzungen für die Aufnahme

- Box mit Display, nichts spielt gerade. Das Aufnahmeskript prüft das und bricht sonst ab.
- Demo-Dateien aus `tools/video/make_demo_assets.py`: zwei kurze Titel und ein Cover. Interpret „Die kleine Eule“, Album „Die Eule lernt fliegen“. Alles erfunden.
- Die Bibliothek der Box ist leer, wenn das Video beginnt: Das Skript filtert im Browser alle echten Inhalte (NAS, Podcasts, Radio) weg. An der Box ändert es nichts außer dem Demo-Album, das es vor und nach der Aufnahme löscht.

## Szenen

| # | Bild | Aktion | Sprechtext | ca. s |
| --- | --- | --- | --- | --- |
| 1 | Titelkarte, dann Display (leer) | Titel „Ein Hörspiel auf die Box laden“ einblenden, dann das noch leere Display zeigen | Du hast eine MuPiBox und möchtest ein eigenes Hörspiel darauf hören? Das geht in wenigen Minuten, und du brauchst dafür kein Technikwissen. Ich zeige dir, wie. | 15 |
| 2 | Display + App (Startseite) | Beide Bilder nebeneinander | Du brauchst zwei Dinge: die Dateien des Hörspiels, zum Beispiel MP3-Dateien von einer Hörspiel-CD, auf deinem Handy oder Computer. Und die Box muss im selben WLAN sein wie dein Handy. | 20 |
| 3 | App | Tippmarke auf „Bibliothek“ | Öffne die MuPiBox-App und tippe unten auf Bibliothek. | 8 |
| 4 | App | Tippmarke auf „Hinzufügen“, dann auf „Vom Gerät hochladen“ | Oben findest du den Knopf Hinzufügen. Tippe darauf und dann auf Vom Gerät hochladen. | 10 |
| 5 | App | Kategorie „Hörspiele“ antippen | Als Erstes wählst du die Kategorie. Sie bestimmt, unter welchem Reiter das Hörspiel später auf dem Display erscheint. Wir nehmen Hörspiele. | 12 |
| 6 | App | „Die kleine Eule“ bei Interpret, „Die Eule lernt fliegen“ bei Album eintippen | Jetzt trägst du ein, wie es heißt. Bei Interpret steht der Name der Serie oder der Person, bei Album der Titel der Folge. Aus diesen beiden Angaben legt die Box die Ordner selbst an. | 18 |
| 7 | App | „Titel wählen“, zwei Dateien auswählen | Mit Titel wählen suchst du die Dateien auf deinem Handy aus. Du kannst auch mehrere auf einmal auswählen. | 12 |
| 8 | App | „Cover wählen“, Bild auswählen | Mit Cover wählen gibst du dem Hörspiel ein Bild. Das ist das Bild, das du später auf dem Display siehst. Du kannst diesen Schritt auch überspringen, dann zeigt die Box ein Ersatzbild. | 14 |
| 9 | App (Zeile „Frei auf der SD-Karte“) | Die Zeile „Frei auf der SD-Karte“ hervorheben | Bevor du hochlädst, siehst du hier, wie viel Platz auf der Speicherkarte der Box noch frei ist. Das ist praktisch, wenn du viele Hörspiele laden möchtest. | 10 |
| 10 | App | Tippmarke auf „Hochladen“, Meldung erscheint | Jetzt tippe auf Hochladen. Die Box kopiert die Dateien auf ihre Speicherkarte, bei kleinen Dateien dauert das nur einen Moment. Eine Meldung zeigt dir, dass alles angekommen ist. | 12 |
| 11 | Display | Das neue Cover erscheint, Tippmarke auf das Cover, dann auf das Album | Das Hörspiel erscheint von selbst auf dem Display der Box. Du musst nichts neu starten. Tippe auf das Bild der Serie und dann auf das Album, und es geht los. | 14 |
| 12 | Display (Player) | Wiedergabe läuft | Fertig. Dein Hörspiel läuft jetzt direkt von der Box, auch ohne Internet. | 8 |
| 13 | Infokarte über dem Display | Ordnerstruktur einblenden: Hörspiele › Interpret › Album › Titel | Ein kleiner Tipp: Die Box sortiert alles nach Interpret, Album und Titel. Wenn du die Namen immer gleich schreibst, bleibt deine Sammlung ordentlich. | 12 |
| 14 | Endkarte | Nächste Folge einblenden | Wenn du viele Hörspiele auf einmal laden willst, geht es über das Heimnetz noch bequemer, wie auf einen USB-Stick. Wie das geht, zeige ich dir in der nächsten Folge. Bis bald. | 14 |

## Nachbereitung

- Demo-Album von der Box löschen. Das macht das Aufnahmeskript selbst.
- Untertitel: Sprechtext 1:1 als SRT und als eingebrannte Zeile, Zeitmarken aus der erzeugten Sprachdatei.
- YouTube-Kapitel: Szene 2 (Vorbereitung), 3 bis 10 (Hochladen), 11 bis 12 (Abspielen).
