## Besser verstehen mit einem Server

Das kleine Sprachmodell auf der Box versteht Albumnamen wie „Aristocats“ oft nicht. Wer ein NAS oder einen anderen Rechner im Heimnetz hat, kann dort einen **Whisper-Server** laufen lassen (zum Beispiel [Speaches](https://github.com/speaches-ai/speaches) als Docker-Container; er spricht die gleiche Schnittstelle wie OpenAI: `/v1/audio/transcriptions`). Dann geht es so:

- Das **Weckwort** erkennt weiter die Box selbst. Es verlässt die Box nie.
- Nach „Ich höre.“ nimmt die Box den Befehl bis zur Sprechpause auf und schickt **nur diese Aufnahme** an den Server im Heimnetz, nicht ins Internet. Dazu schickt sie die Namen deiner Alben als Hinweis, damit der Server sie richtig schreibt. Die Aufnahme wird nach dem Senden sofort gelöscht.
- Antwortet der Server nicht, erkennt die Box den Befehl **selbst** (die Karte zeigt „Server antwortet nicht“).
- Der Server braucht Rechenzeit: auf einem NAS mit schwacher CPU dauert das Modell `base` einige Sekunden, `small` oft zu lange.

# Sprachsteuerung

Die Erweiterung **Sprachsteuerung** lässt die Box auf Zuruf gehorchen. Ein **INMP441-Mikrofon** hört auf ein **Weckwort** („Hallo Box“). Danach führt die Box aus, was du sagst: ein **Album** auswählen und abspielen, einen **Titel** in den Alben finden und nach einer Rückfrage abspielen, **Pause**, **nächster Titel**, **vorheriger Titel** und **Stopp**.

Die Spracherkennung läuft **ganz auf der Box** (mit [Vosk](https://alphacephei.com/vosk/)). Das Mikrofon wird nur auf das Weckwort abgehört; nichts wird aufgenommen, gespeichert oder ins Internet geschickt. Das Internet braucht nur die Einrichtung (siehe unten). Wer will, lässt die Befehle von einem **Server im eigenen Heimnetz** erkennen (siehe „Besser verstehen mit einem Server“): Dann wird nur die Aufnahme des Befehls dorthin geschickt, und erst nach dem Weckwort.

> [!WARNING]
> Die Erkennung mit einem **INMP441 zusammen mit einem I2S-Verstärker** (zum Beispiel der MuPiHAT) hat auf einer Testbox die **Wiedergabe gestört** (Knacken, siehe „Mikrofon und Lautsprecher am selben Anschluss“). Mit einem **USB-Mikrofon** ist das nicht zu erwarten.

## Was du brauchst

- die Erweiterung, [installiert](installieren.md) unter **Einstellungen › System › Erweiterungen**
- ein **INMP441**-Mikrofonmodul (I2S, mit 6 Anschlüssen)
- vier Kabel zum Anschluss der Box, dazu Strom und Masse
- ein Internet für die **Ersteinrichtung**: Die Box lädt einmalig die Spracherkennung und das Sprachmodell (Deutsch 45 MB, Englisch 40 MB, Schwedisch 290 MB). Das dauert einige Minuten; die Seite der Erweiterung zeigt den Fortschritt.

## Das Mikrofon anschließen

Alle Pins sind die der 40-poligen Leiste (die **GPIO-Nummer**, nicht die Pin-Nummer):

| INMP441 | Raspberry Pi |
| --- | --- |
| **VDD** | 3,3 V |
| **GND** | Masse |
| **SCK** | GPIO 18 |
| **WS** | GPIO 19 |
| **SD** | GPIO 20 |
| **L/R** | Masse (linker Kanal) |

![Anschlussbild: INMP441 am Raspberry Pi](sprachsteuerung-anschluss.svg)

Das Modul braucht **3,3 V**, nicht 5 V. **L/R** muss an Masse hängen: Die Box liest nur den **linken** Kanal; der rechte bleibt ungenutzt.

Damit die Box das Mikrofon sieht, schaltest du I2S in der Startdatei ein. Öffne `config.txt` (bei DietPi unter `/boot/config.txt`, sonst unter `/boot/firmware/config.txt`) und trage ein:

```
dtparam=i2s=on
dtoverlay=googlevoicehat-soundcard
```

Danach die Box **neu starten**. Die Erweiterung ändert diese Datei **nicht** selbst. Die Erweiterung meldet sich nicht bei den GPIO-Pins an, weil die I2S-Karte sie schon belegt.

> [!WARNING]
> Hast du schon einen **I2S-Verstärker** (zum Beispiel `dtoverlay=max98357a` auf der MuPiHAT)? Dann ersetze dieses Overlay **nicht** durch `googlevoicehat-soundcard`: Auf einer Testbox knackte und störte danach die Musik. Nimm dann ein **USB-Mikrofon**.

## Mikrofon und Lautsprecher am selben Anschluss

Ein INMP441 und eine **I2S-Soundkarte** (HiFiBerry, Pimoroni, …) brauchen dieselben Pins 18, 19, 20 und 21. Beide gleichzeitig geht nur, wenn die Karte **Aufnahme und Wiedergabe in einem** kann (ein „Duplex“-Overlay) und das Mikrofon als deren Eingang arbeitet. Das ist **nicht bei jeder Karte möglich** und hängt vom Overlay ab. Bei vielen Karten bleibt nur:

- ein **USB-Mikrofon** oder eine **USB-Soundkarte** zusätzlich (dann ist die Erweiterung auch ohne INMP441 zu gebrauchen: trage bei **Gerät** die USB-Karte ein), oder
- den Lautsprecher über **USB** oder den Kopfhörerausgang laufen lassen und I2S nur dem Mikrofon geben.

Ob die Box das Mikrofon sieht, zeigt der Befehl `arecord -l` (per SSH). Siehst du dort eine Karte, steht die Erweiterung unter **Gerät** auf automatisch und findet sie selbst.

## So sprichst du mit der Box

Sage zuerst das **Weckwort**. Die Box antwortet **„Ich höre.“** (die Musik wird dabei angehalten). Erst danach sagst du den Befehl, zum Beispiel: „Spiel Bibi und Tina.“

| Du sagst | Die Box |
| --- | --- |
| „spiel *Album*“, „ich möchte *Album* hören“ | spielt das Album |
| „spiel den Titel *Titel*“, „finde das Lied *Titel*“ | sucht den Titel in allen Alben und fragt nach |
| „… im Album *Album*“ nach dem Titel | sucht den Titel nur in diesem Album |
| „Pause“, „anhalten“ | hält die Wiedergabe an |
| „weiter“ | setzt eine angehaltene Wiedergabe fort |
| „nächster Titel“ | zum nächsten Titel |
| „vorheriger Titel“, „zurück“ | zum vorherigen Titel |
| „Stopp“, „aus“ | beendet die Wiedergabe |

- **Rückfragen:** Ist die Box beim Album nicht sicher, fragt sie „Meinst du *Album*?“ und wartet auf **ja** oder **nein**. Bei **nein** nennt sie den nächstbesten Treffer. Einen **Titel** fragt sie immer nach („Meinst du *Titel* aus *Album*?“), außer du schaltest die Rückfrage aus.
- Erkannt werden **Albumnamen und Titel**, wie sie in der Mediathek stehen. Der Vergleich ist unscharf und achtet auf den **Klang**, weil Namen wie „Pumuckl“ vom Sprachmodell oft falsch geschrieben werden.
- Ohne Stimme der Box (die Sprachausgabe ist aus oder fehlt) fragt die Box nichts und spielt **nur, was eindeutig passt**.
- **Die Musik hört mit.** Solange die Box zuhört, wird die Musik **angehalten** und geht danach von selbst weiter, wenn du nichts gesagt hast. Während die Box selbst spricht, ist das Mikrofon abgeschaltet.

## Einstellungen

Die Einstellungen stehen in den Details der Karte unter **Einstellungen › System › Erweiterungen**:

| Einstellung | Wirkung |
| --- | --- |
| **Sprache der Befehle** | **Wie die Box**, Deutsch, English oder Svenska. Jede Sprache lädt einmal ein eigenes Sprachmodell |
| **Weckwort** | leer: „hallo box“ (Deutsch), „hey box“ (Englisch), „hej box“ (Schwedisch). Eigene Wörter müssen im Sprachmodell vorkommen; sonst warnt die Seite |
| **Gerät** | leer: die Box findet die Karte selbst. Sonst der Name aus `arecord -l`, zum Beispiel `plughw:1,0` |
| **Verstärkung** | 1× bis 16×. Der INMP441 ist leise: Versteht die Box schlecht, höher stellen |
| **Musik pausieren, solange die Box zuhört** | an: die Musik wird angehalten, damit das Mikrofon dich versteht |
| **Rückfrage bei Alben** | **Nur wenn unsicher**, **Immer** oder **Nie** (Titel werden bei „Nie“ sofort gespielt) |
| **Antworten sprechen** | die Box sagt „Ich höre.“ und auch „Das habe ich nicht gefunden.“ Rückfragen werden immer gesprochen |
| **Zuhören nach dem Weckwort** | 6, 8 oder 12 Sekunden |
| **Adresse des Servers** | leer: die Box erkennt alles selbst. Sonst die Adresse eines Whisper-Servers im Heimnetz, zum Beispiel `http://192.168.1.25:8123` |
| **Modell des Servers** | leer: `Systran/faster-whisper-base`. `tiny` ist schneller, `small` genauer, aber auf einem NAS oft zu langsam. Das Modell muss auf dem Server geladen sein |

Eine Änderung gilt sofort.

Die Karte zeigt außerdem den **Status**: ob das Mikrofon bereit ist, ob ein **Signal** ankommt, was die Box **zuletzt gehört** und **zuletzt getan** hat. Mit **Jetzt zuhören** probierst du es ohne Weckwort aus.

## Wenn etwas nicht geht

- **„Kein Signal“:** Prüfe die Verdrahtung (SCK, WS, SD), dass **L/R** an Masse hängt, und dass I2S in `config.txt` eingeschaltet ist und die Box neu gestartet wurde.
- **Nichts erkannt, obwohl das Signal da ist:** Stelle die **Verstärkung** höher, sprich näher am Mikrofon und etwas lauter. Ein kleines Sprachmodell versteht nicht jedes Wort.
- **Das Weckwort wird nicht erkannt:** Nimm ein längeres, gebräuchliches Wort. Die Seite warnt, wenn das Modell ein Wort gar nicht kennt.
- **Die Box hört sich selbst oder die Musik:** Mikrofon weiter vom Lautsprecher weg, **Musik pausieren** angeschaltet lassen.
- **Die Einrichtung bricht ab:** Prüfe das Internet der Box und den freien Platz auf der Karte; **Neu versuchen** setzt sie fort.
