# NAS

Ein **NAS** ist ein Netzwerkspeicher im Heimnetz, zum Beispiel eine Fritz!Box mit Speicher oder ein Synology-Gerät. Hörspiele und Musik, die dort liegen, kann die Box abspielen, ohne dass sie auf der Speicherkarte Platz brauchen.

Die Einrichtung findest du unter **Bibliothek › NAS**.

## Anmeldung

Zuerst wählst du, wie die Box dein NAS erreicht:

- **Windows-Freigabe (SMB)**: so, wie ein Windows-PC auf das NAS zugreift. Synology, QNAP, eine FRITZ!Box mit USB-Speicher und ein Windows-PC mit freigegebenem Ordner können das ohne weitere Einrichtung. Für die meisten ist das der einfachste Weg.
- **WebDAV**: auf dem NAS muss dafür ein WebDAV-Server laufen (bei Synology zum Beispiel Port 5005, für HTTPS 5006).

| Feld | Bedeutung |
| --- | --- |
| **Freigabe** (SMB) | die Freigabe wie im Windows-Explorer, zum Beispiel `\\192.168.1.10\Musik`; auch `smb://192.168.1.10/Musik` geht. Steht ein Unterordner dahinter, öffnet die Seite den Ordnerbaum dort |
| **Domäne** (SMB) | meist leer; nur, wenn das NAS zu einer Windows-Domäne gehört |
| **Server (Adresse:Port)** (WebDAV) | Adresse des NAS mit dem WebDAV-Port, zum Beispiel `192.168.1.10:5005` |
| **HTTPS** (WebDAV) | verschlüsselt verbinden |
| **Benutzer** und **Passwort** | die Zugangsdaten für das NAS |
| **Anmeldung merken** | ohne diesen Schalter vergisst die Box das Passwort beim nächsten Neustart, der NAS-Reiter ist dann leer; gespeichert wird es verschlüsselt |

**Anmelden** verbindet die Box mit dem NAS. Danach zeigt die Seite Freigabe oder Server, Benutzer und Status. **Andere Anmeldung** wechselt zu einem anderen NAS oder Konto, **Abmelden** trennt die Verbindung.

> [!TIP]
> Nimm bei SMB die **IP-Adresse** des NAS. Den Windows-Namen eines Geräts (zum Beispiel `\\NAS`) kennt die Box oft nicht; ein Name mit `.local` oder `.fritz.box` geht meist.

Gut zu wissen bei SMB:

- Beim ersten Anmelden richtet die Box SMB ein (das Paket `cifs-utils`). Das dauert ein, zwei Minuten und braucht Internet.
- Die Box nutzt SMB2 und SMB3. Ein NAS, das nur das alte SMB1 kann, meldet die App; schalte dann SMB2 oder SMB3 auf dem NAS ein.
- Im Ordnerbaum ist die Freigabe der oberste Ordner. Ordner, die du vorher über WebDAV vom selben NAS gewählt hast, bleiben gewählt, wenn sie in dieser Freigabe liegen.
- Antwortet das NAS nicht mehr, spielt die Box die geladenen Ordner von der Speicherkarte und versucht es nach einer halben Minute wieder.
- Ein Cover, das du in der App für einen NAS-Ordner wählst, legt die Box auch per SMB in den Ordner, wenn der Benutzer dort schreiben darf.

## Ordner auswählen

Nach der Anmeldung zeigt die Box die Ordner des NAS als Baum. Für jeden Ordner legst du fest:

- **Anzeigen**: erscheint auf der Box. Du wählst dabei, wo: im Reiter NAS oder in Hörspiele, Musik oder Radio & Podcasts, neben den Inhalten von Speicherkarte und Spotify.
- **Ausblenden**: bleibt verborgen, auch alles darunter.
- **Laden**: wird auf die Speicherkarte kopiert, damit er auch ohne NAS spielt.

Praktisch dafür:

- Das Suchfeld **In den angezeigten Ordnern suchen** findet Ordner auch tief unter den angezeigten Ordnern, zum Beispiel in „Hörspiele“ eine Serie zum Laden. Dafür hält die Box einen Suchindex nur dieser Ordner; zeigst du andere an, baut sie ihn neu. **Index aktualisieren** liest die Ordner neu ein, wenn sich auf dem NAS etwas geändert hat.
- Solange kein Ordner angezeigt ist, gibt es keinen Index und die Suche findet nichts – den ersten Ordner wählst du im Baum.
- **Nur die Auswahl zeigen** listet nur die Ordner, die du angezeigt, ausgeblendet oder zum Laden markiert hast.
- **Alle anzeigen**, **Keine anzeigen**, **Alle laden** und **Keine laden** markieren schnell.

Mit **Auswahl speichern** übernimmst du die Wahl. **Ausgewählte herunterladen** kopiert die Ordner, die zum Laden markiert sind, auf die Speicherkarte; ein Balken zeigt den Fortschritt, **Download abbrechen** hält an. **Cover neu laden** holt die Cover erneut.

> [!NOTE]
> Vor dem Herunterladen prüft die Box, ob alles auf die Speicherkarte passt. Bricht ein Download ab, starte **Ausgewählte herunterladen** noch einmal: Dateien, die schon vollständig auf der Box sind, werden übersprungen. Ein Ordner spielt erst dann ohne NAS, wenn er ganz geladen ist.

## Filter

Über dem Ordnerbaum steht der Bereich **Filter**. Ein Filter lässt Titel mit einem bestimmten Wert in einem ID3-Tag aus: Sie erscheinen in den gewählten Ordnern nicht mehr in der Playlist und werden nicht abgespielt. Das Symbol mit dem Trichter neben **Ordner** schaltet den Bereich ein und aus.

1. **+ Filter** antippen.
2. Den **ID3-Tag** wählen, zum Beispiel Sprache, Alter oder Genre. Mit **Eigenes Feld …** geht jedes andere Feld, das du in den Dateien setzt (etwa mit Mp3tag).
3. Den **Wert** eintragen, der ausgeblendet werden soll, zum Beispiel `swe` oder `14-18`. Groß- und Kleinschreibung spielt keine Rolle; beim Jahr zählen die ersten vier Ziffern.
4. Die **Ordner** wählen, für die der Filter gilt. Zur Wahl stehen die angezeigten Ordner des NAS und, darunter, die Ordner der Bibliothek auf der Box (Speicherkarte: Hörbücher, Musik, Sonstiges). Der Filter gilt auch für alles darunter.

Gespeichert wird sofort. Ein Filter betrifft die Titelliste der Ordner; was gerade spielt, läuft weiter. Ein Album, in dem alle Titel gefiltert sind, erscheint nicht mehr in der Liste – auch ein Ordner nicht, in dem nichts Abspielbares übrig bleibt. Ein Album mit nur einer Datei wird nie gefiltert (es kann ein CUE-Album sein). Die Box liest dazu die Tags der Titel beim ersten Mal vom NAS und merkt sie sich. Kann sie die Tags einer Datei nicht lesen, spielt die Datei wie bisher.

## Profile

Ein **Profil** merkt sich die Ordner-Auswahl (Anzeigen, Ausblenden, Laden) für ein NAS und Konto, nicht das Passwort. **Auswahl als Profil speichern** legt ein neues an, zum Beispiel für jedes Kind eines. Mit **Laden** neben einem Profil wechselst du zu dessen Auswahl, **Löschen** entfernt es. Das Profil „Standard“ bleibt immer.

Auf dem Display erscheinen die angezeigten Ordner im Reiter **NAS** oder in der Kategorie, die du gewählt hast. Den Reiter NAS kannst du bei Bedarf ausblenden ([Die Startseite](../bedienung/startseite.md)).

Fotos vom NAS wählst du getrennt davon unter **Bibliothek › Fotos** ([NAS-Ordner](../fotos/nas-ordner.md)).
