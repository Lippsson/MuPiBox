# Handy-Stream: die Coversuche im Internet

Ein Handy schickt das Cover nicht per Bluetooth mit. Die Erweiterung **Handy-Stream** fragt deshalb im Internet danach: einmal für
jedes Album (oder jeden Titel), sie merkt sich das Ergebnis, und die Seite „Handy“ zeigt das Bild. Dieses Dokument beschreibt,

1. was man in der Webapp einstellen kann,
2. wie eine Quelle aufgebaut ist (Adresse, **Pfad zum Bild in der JSON-Antwort**, **erlaubte Bildadresse**, Namensvergleich),
3. wie man Änderungen **ausprobiert**, ohne Box und Handy (`tools/phone-cover-try.js`),
4. wie man eine neue Quelle einbaut (mit einem durchgerechneten Beispiel).

Der Code dazu steht in `extensions/phone/covers.js` (die Quellen und die Suche) und in `extensions/phone/api.js` (`lookupCover`).

## 1. Was man in der Webapp einstellt

Webapp → Erweiterungen → Handy-Stream.

| Einstellung | Bedeutung |
|---|---|
| **Cover im Internet suchen** | Hauptschalter. Aus: Es wird nichts gefragt, die Seite zeigt ein Handy-Symbol. |
| **Reihenfolge der Quellen** | Per Ziehen am Griff. Die oberste Quelle wird zuerst gefragt; **die erste mit Treffer gewinnt**, die übrigen werden dann nicht mehr gefragt. |
| **Apple (iTunes)**, **Sveriges Radio**, **ARD Audiothek** | Jede Quelle lässt sich einzeln ausschalten. Eine ausgeschaltete wird übersprungen, ihre Stelle in der Reihenfolge bleibt. |

Gespeichert wird das in den Einstellungen `coverOrder` (Text, z. B. `itunes,sr,ard`), `coverItunes`, `coverSr` und `coverArd`
(an/aus). Ein Name in `coverOrder`, der keine Quelle ist, wird ignoriert; eine Quelle, die dort fehlt, kommt ans Ende.

**Was passiert bei einer Änderung?** Die Box merkt sich pro Album, was gefunden wurde (auch „nichts gefunden“). Ändert man die
Quellen oder ihre Reihenfolge, vergisst sie das alles und fragt beim nächsten Durchlauf (alle 2 Sekunden) neu. Konnte keine Quelle
erreicht werden (kein Internet), merkt sie sich „kein Cover“ **nicht**, sondern fragt später noch einmal.

**Welche Quelle wofür?**

| Quelle | Kennt | Fragt mit |
|---|---|---|
| Apple (iTunes) | Musik: Alben und Singles | Interpret + Album (sonst Titel) |
| Sveriges Radio | Sendungen, Folgen und Kanäle von SR (schwedisch). Die SR-Play-App schickt den Titel der **Folge**; Interpret und Album sind dort nur eine Datumszeile | Titel der Folge, dann Name der Sendung / des Kanals |
| ARD Audiothek | Sendungen und Podcasts der ARD, auch von BR, NDR, WDR, SWR, HR, MDR, rbb, Deutschlandfunk (Hörbücher, Hörspiele) | Interpret, sonst Album, sonst Titel (die Podcast-Apps nennen die Sendung meist „Interpret“) |

Stellt man zum Beispiel **ARD Audiothek** nach oben, werden zuerst Hörbücher und Podcasts gesucht und Musik findet Apple erst danach.
Das ist schneller, wenn man fast nur Podcasts hört; bei Musik kostet es eine zusätzliche Frage.

## 2. Wie eine Quelle aufgebaut ist

Eine Quelle ist **Daten**, kein Code (mit einer Ausnahme, `rewrite`, unten). Sie steht in der Liste `SOURCES` in `covers.js`:

```js
{
  id: 'itunes',                 // der Name in coverOrder
  label: 'Apple (iTunes)',      // so heißt sie in der Webapp
  setting: 'coverItunes',       // der An/Aus-Schalter im Manifest
  steps: [ { ... }, { ... } ],  // eine oder mehrere Fragen, der Reihe nach
}
```

Eine Quelle hat einen oder mehrere **Schritte**. Der erste Schritt, aus dessen Antwort ein Bild kommt, gewinnt (Sveriges Radio hat
drei: die Folge, die Sendung, den Kanal). Ein Schritt hat diese Felder:

| Feld | Pflicht | Bedeutung |
|---|---|---|
| `url` | ja | Die Adresse der Frage. Darin: Platzhalter für das Handy, siehe unten. |
| `method` | nein | `GET` (Vorgabe) oder `POST`. |
| `headers` | nein | Zusätzliche Kopfzeilen, z. B. `{ 'content-type': 'application/json' }` (der `user-agent` ist immer `MuPiBox`). |
| `body` | nein | Der Körper eines POST als JSON-Objekt; Texte darin dürfen Platzhalter enthalten. |
| `cacheHours` | nein | Für Listen, die sich kaum ändern (alle Sendungen eines Senders): Die Antwort wird so viele Stunden behalten, statt für jeden Titel neu geholt. |
| `items` | nein | **Pfad zur Liste** der Einträge in der Antwort. Leer: Die Antwort selbst ist die Liste (oder, wenn sie ein Objekt ist, ein einziger Eintrag). |
| `image` | ja | **Pfad zum Bild** innerhalb eines Eintrags. |
| `allow` | ja | Regulärer Ausdruck: **die erlaubte Bildadresse**. Passt die Adresse nicht, wird der Eintrag übersprungen. |
| `rewrite` | nein | Funktion, die aus der gefundenen Adresse die verwendete macht (größere Fassung, anderer Bildserver). |
| `name`, `names`, `match` | nein | Der Eintrag muss zum Titel des Handys passen, siehe „Namensvergleich“. |

### Platzhalter in `url` und `body`

| Schreibweise | Wird zu |
|---|---|
| `{title}`, `{artist}`, `{album}` | der Titel, Interpret oder das Album, das das Handy meldet |
| `{artist\|album\|title}` | das **erste** davon, das nicht leer ist |
| `{artist+album\|title}` | alle genannten, die da sind, **mit Leerzeichen verbunden** (hier: Interpret, dann Album oder, wenn keins da ist, der Titel) |

In einer Adresse wird der Wert so umgeschrieben, dass er dort stehen darf (`Heast as net & so` → `Heast%20as%20net%20%26%20so`); im
`body` bleibt er, wie er ist. Jeder Wert wird auf 120 Zeichen gekürzt. **Ist ein Platzhalter leer** (das Handy meldet kein Album
und keinen Titel), wird dieser Schritt **übersprungen**: Eine Frage ins Leere wird nicht gestellt.

Platzhalter bestehen nur aus kleinen Buchstaben, `|` und `+`. GraphQL-Text wie `{ search(query: $q) { x } }` im `body` wird deshalb
nicht angefasst.

### Der Pfad zum Bild in der JSON-Antwort

Ein Pfad ist eine Folge von Namen, mit Punkten getrennt. Eine **Zahl** bedeutet „der Eintrag Nummer … einer Liste“ (die Zählung
beginnt bei 0). Endet der Weg ins Leere (Name fehlt, Wert ist kein Objekt), ist das Ergebnis „nichts“ und der Eintrag zählt nicht.

Es gibt zwei Schreibweisen, die dasselbe erreichen:

1. **Liste + Pfad im Eintrag** (der Normalfall, sucht den ersten passenden Eintrag): `items` zeigt auf die Liste, `image` auf das
   Bild **innerhalb eines Eintrags**.
2. **Ein einzelner Weg** ohne `items`: `image` ist der ganze Pfad ab der Antwort, z. B. `results.0.artworkUrl100`.

Echte Antworten und die Pfade, die die Erweiterung dafür benutzt (so sehen die drei eingebauten Quellen aus):

**Apple (iTunes)** — `GET https://itunes.apple.com/search?entity=album&limit=1&term=Hubert%20von%20Goisern%20Eswaramoi`

```json
{ "resultCount": 1,
  "results": [ { "collectionName": "Eswaramoi 1992-1998",
                 "artworkUrl60":  "https://is1-ssl.mzstatic.com/image/thumb/.../60x60bb.jpg",
                 "artworkUrl100": "https://is1-ssl.mzstatic.com/image/thumb/.../100x100bb.jpg" } ] }
```

`items: 'results'`, `image: 'artworkUrl100'` (gleichwertig: ohne `items`, `image: 'results.0.artworkUrl100'`). Apple nennt nur eine
kleine Fassung (100 px); `rewrite` ersetzt `100x100bb` durch `600x600bb`, die größere gibt es auf demselben Server.

**Sveriges Radio, Folge** — `GET https://web-api.sr.se/v1/search/episode?query=Molly%20Sand%C3%A9n%20%E2%80%93%20L%C3%A4ngtar%20efter%20n%C3%A4sta%20steg`

```json
{ "totalCount": 9,
  "hits": [ { "document": { "title": "Molly Sandén – Längtar efter nästa steg\n",
                            "programName": "P3 Musikdokumentär",
                            "imageUrl": "https://static-cdn.sr.se/images/5177/4d3f55f4-d62a-48d4-b4b0-ccbff060957f.jpg" } } ] }
```

`items: 'hits'`, `image: 'document.imageUrl'`, `name: 'document.title'`. Die Treffer sind lose (Stichwortsuche), darum muss der Titel
**genau** der des Handys sein (`match: 'equal'`, Groß-/Kleinschreibung, Satzzeichen und Zeilenumbruch am Ende zählen nicht). Das Bild ist
2048 × 1152; `rewrite` fragt den Bilddienst von SR nach 600 × 600 (`https://image-api.sr.se/v1/static/AA/<Zahl>/<Datei>?w=600&h=600&q=75`).

**Sveriges Radio, Sendung und Kanal** — `GET https://api.sr.se/api/v2/programs/index?format=json&pagination=false` (und `.../channels?...`)

```json
{ "programs": [ { "name": "Lundströms Bokradio", "programimage": "https://static-cdn.sr.se/images/4381/21c5755d-....jpg?preset=api-default-square" } ] }
{ "channels": [ { "name": "P3",                   "image":        "https://static-cdn.sr.se/images/164/1adb95c9-....jpg?preset=api-default-square" } ] }
```

`items: 'programs'`, `image: 'programimage'`, `name: 'name'` — und für die Kanäle `items: 'channels'`, `image: 'image'`. Beide Listen
sind ganz kurz (rund 500 und 50 Einträge) und ändern sich kaum, deshalb `cacheHours: 24`.

**ARD Audiothek** — `POST https://api.ardaudiothek.de/graphql` mit dem Körper `{ "query": "query($q: String, $limit: Int) { search(query: $q, limit: $limit) { programSets { nodes { title image { url } } } } }", "variables": { "q": "<Sendung>", "limit": 5 } }`

```json
{ "data": { "search": { "programSets": { "nodes": [
    { "title": "Radiowissen", "image": { "url": "https://api.ardmediathek.de/image-service/images/urn:ard:image:...?w={width}" } } ] } } } }
```

`items: 'data.search.programSets.nodes'`, `image: 'image.url'`, `name: 'title'`. Die Adresse enthält den Platzhalter `{width}` (die
Breite in Pixel, den der Dienst selbst nicht füllt); `rewrite` setzt 600 ein.

### Die erlaubte Bildadresse (`allow`)

Die Antwort eines Dienstes ist **fremder Text**. Die Seite „Handy“ lädt das Bild später in den Browser des Displays, darum
gilt: **Was nicht zu `allow` passt, wird weder geholt noch angezeigt.** Eine Quelle, die auf eine andere Adresse zeigt (ein
Tracking-Bild, eine Seite eines Dritten, `http://` statt `https://`), kann so kein Bild einschleusen.

`allow` ist ein regulärer Ausdruck (JavaScript), der gegen die Adresse **so, wie sie in der Antwort steht** (vor `rewrite`)
geprüft wird. Regeln, die sich bewährt haben:

- Mit `^https:\/\/` beginnen (kein `http`, kein Teil in der Mitte). `^` am Anfang ist wichtig: Ohne ihn passt auch
  `https://böse.example/?u=https://static-cdn.sr.se/…`.
- Den **Servernamen festlegen**, nicht nur „irgendein Bild“: `^https:\/\/[a-z0-9-]+\.mzstatic\.com\/` (Apples Bildserver),
  `^https:\/\/static-cdn\.sr\.se\/`, `^https:\/\/api\.ardmediathek\.de\/`. Punkte im Namen mit `\.` schreiben, sonst steht der Punkt für
  „irgendein Zeichen“.
- Genauer ist besser: Bei der Folgensuche von SR ist es `^https:\/\/static-cdn\.sr\.se\/images\/\d+\/[\w-]+\.(?:jpe?g|png|webp)$`, damit
  `rewrite` den Pfad sicher zerlegen kann.
- `rewrite` darf die Adresse **auf einen anderen Server** umbiegen (SR: `static-cdn.sr.se` → `image-api.sr.se`). Die neue
  Adresse wird **nicht** noch einmal gegen `allow` geprüft: Sie kommt aus dem Code, nicht aus der Antwort. Darum steht `rewrite` im
  Code und nicht in den Einstellungen.

Der Browser des Displays zeigt nur Adressen, die die Erweiterung in der Zustandsantwort (`GET /api/ext/phone/now`, Feld `cover`)
liefert; ist das Feld leer, zeigt die Seite das Handy-Symbol.

### Der Namensvergleich (`name`, `names`, `match`)

Manche Quellen liefern **mehrere Treffer** für eine lose Suche (die ARD findet auf „Sofie“ zehn Sendungen). Damit nicht ein
fremdes Bild erscheint, kann ein Schritt verlangen, dass der Name des Eintrags zum Handy passt:

- `name`: der Pfad zum Namen **im Eintrag** (z. B. `title`, `document.title`, `name`);
- `names`: welche Angaben des Handys verglichen werden (`['artist', 'album', 'title']`);
- `match`: wie verglichen wird. Verglichen wird immer **nur der Wortlaut**: klein geschrieben, ohne Satzzeichen
  (`Lundströms Bokradio` = `lundströms bokradio`).

| `match` | Treffer, wenn … | Wann? |
|---|---|---|
| `equal` | der Name genau dem Text des Handys entspricht | lose Suche, aber der Titel ist eindeutig (SR-Folgen) |
| `either` | einer den anderen **enthält** (Handy-Text im Namen oder umgekehrt) | Die App hängt etwas an („Sendung – Folge 3“) oder kürzt (ARD) |
| `part` | gleich, oder der Name (ab sechs Buchstaben) steckt im Text des Handys; bei mehreren gewinnt der längste | lange Liste kurzer Namen (SR: „P3“ soll nicht jeden Titel mit „P3“ treffen) |

Ohne `name` gilt der **erste** Eintrag, dessen Bildadresse erlaubt ist (Apple: `limit=1`, die Suche ist schon genau genug).

## 3. Ausprobieren: `tools/phone-cover-try.js`

Man muss weder Box noch Handy haben: Das Skript läuft mit Node (ab 18) auf dem eigenen Rechner und benutzt dieselben Dateien
wie die Erweiterung (`extensions/phone/covers.js`).

### 3.1 `find`: die eingebauten Quellen wie auf der Box

```powershell
node tools/phone-cover-try.js find --artist "Hubert von Goisern" --album "Eswaramoi 1992-1998" --title "Koa Hiatamadl"
node tools/phone-cover-try.js find --title "Molly Sandén – Längtar efter nästa steg" --sources sr,ard
```

Ausgabe (Auszug): jede Frage, die gestellt wird, und was daraus wurde:

```
  GET https://itunes.apple.com/search?entity=album&limit=1&term=Hubert%20von%20Goisern%20Eswaramoi%201992-1998
  itunes: picture https://is1-ssl.mzstatic.com/image/thumb/.../600x600bb.jpg
Cover: https://is1-ssl.mzstatic.com/image/thumb/.../600x600bb.jpg
```

Die Zeile nach der Frage sagt, was mit der Antwort geschah:

| Zeile | Bedeutung |
|---|---|
| `<quelle>: picture <adresse>` | Treffer, das ist das Bild (nach `rewrite`) |
| `<quelle>: no entry that fits` | Die Antwort kam, aber kein Eintrag hatte ein erlaubtes Bild oder den passenden Namen |
| `<quelle>: answer 404` (oder 410, 500) | Der Dienst hat die Frage abgelehnt; die Quelle ist für diese Frage verloren |
| `<quelle>: nothing to ask (a field the question needs is empty)` | Ein Platzhalter war leer (z. B. kein Titel angegeben) |
| `(list from the day before)` | Die Liste kam aus dem Zwischenspeicher |

`--sources` nimmt die Namen aus `coverOrder`; ohne die Angabe werden alle drei in der Standardreihenfolge gefragt.

### 3.2 `probe`: eine neue Quelle oder einen anderen Pfad erproben

`probe` stellt **eine** Frage, zeigt die Form der Antwort, listet alle Stellen, an denen **ein Bild stehen könnte**, und sagt,
was die Erweiterung mit den Angaben nähme. Nichts wird gespeichert, man ändert nur die Optionen, bis das Ergebnis stimmt.

```powershell
node tools/phone-cover-try.js probe "https://itunes.apple.com/search?entity=album&limit=3&term={artist+album|title}" `
  --artist "Hubert von Goisern" --album Eswaramoi `
  --items results --image artworkUrl100 --allow "^https://[a-z0-9-]+\.mzstatic\.com/"
```

| Option | Entspricht dem Feld |
|---|---|
| (erstes Argument) | `url`, mit denselben Platzhaltern |
| `--artist --album --title` | die Angaben, die das Handy melden würde |
| `--method POST --body '{...}'` | `method`, `body` (JSON, Platzhalter erlaubt) |
| `--items <pfad>` | `items` |
| `--image <pfad>` | `image` |
| `--allow <regex>` | `allow` (ohne Schrägstriche außen, Groß-/Kleinschreibung egal) |
| `--name <pfad> --names artist,album,title --match equal\|either\|part` | `name`, `names`, `match` |

Die Ausgabe hat drei Teile:

1. **Die Form der Antwort** (`results: list of 1`, `results.0.artworkUrl100 = "https://…"`, …): Hier liest man ab, wie die Pfade heißen.
2. **Stellen, die wie ein Bild aussehen** (`places that look like a picture`): alles, was mit `http` beginnt und nach Bild aussieht.
   Daraus nimmt man den Pfad. Beispiel: Steht dort `results.0.artworkUrl100`, dann ist `--items results --image artworkUrl100` richtig
   (der Teil bis zur Zahl ist `items`, der Rest `image`).
3. **Was die Erweiterung nähme** (`with --items … --image … the extension takes:`): die Bildadresse oder `(nothing: …)`. Dahinter
   steht, was die häufigsten Gründe sind: falscher Pfad, kein Eintrag, der zum Titel passt, oder eine nicht erlaubte Adresse.

`probe` wendet **kein `rewrite`** an (das ist Code): Man sieht die Adresse so, wie die Antwort sie liefert, im Beispiel die
`100x100bb`-Fassung. `find` zeigt die Adresse nach `rewrite`.

### 3.3 Was man ändern und ausprobieren kann

| Änderung | Wirkung / was man prüfen sollte |
|---|---|
| `--image artworkUrl60` statt `artworkUrl100` | kleineres Bild; stimmt der Pfad, ändert sich nur die Größe in der Adresse |
| `--items results` ändern (z. B. `result`) | `(nothing …)` und `--items points at something that is not a list`: der Pfad zur Liste ist falsch |
| Im Pfad eine Zahl ändern (`results.1.…`) | der zweite statt des ersten Eintrags; so sieht man, ob die Antwort überhaupt mehrere hat |
| `limit=1` → `limit=5` in der Adresse | Apple liefert mehr Einträge; ohne `name` wird trotzdem der erste mit erlaubtem Bild genommen |
| `entity=album` → `entity=song` (iTunes) | andere Einträge: `artworkUrl100` gibt es dort auch, der Pfad bleibt gleich, die Treffer ändern sich |
| `country=DE` an die iTunes-Adresse | Stores unterscheiden sich; manche Alben gibt es nur in einem |
| `--allow` zu eng (`…\.example\.com`, der Dienst liefert `cdn.example.net`) | `(nothing …)`: die Adresse ist da, aber nicht erlaubt; zuerst mit `^https://` probieren, dann den Servernamen eintragen |
| `--allow` weglassen | `^https?://`: alles erlaubt; **nur zum Probieren**, nie so in `SOURCES` |
| `--match equal` → `either` → `part` | von streng zu locker; bei zu locker erscheinen falsche Bilder, bei zu streng gar keine |
| `--names title` → `artist,album,title` | womit der Eintrag verglichen wird |
| SR: `--image programimagewide` statt `programimage` | die breite Fassung (16:9) statt der quadratischen; auf dem Display wird ein Quadrat gezeigt, darum nimmt die Erweiterung `programimage` |
| SR: `--image programimagetemplate` | dieselbe Datei **ohne** `?preset=…`, also in voller Größe (zu groß für einen Pi) |

Zeigt `probe` nichts, obwohl die Webseite des Dienstes Bilder hat, antwortet der Dienst oft mit **HTML** statt JSON (`the answer is
not JSON`): Dann gibt es dort keine Schnittstelle, die die Erweiterung lesen kann. Die Erweiterung liest nur JSON.

## 4. Eine neue Quelle einbauen (Beispiel)

Die Webapp lässt die **eingebauten** Quellen ein- und ausschalten und umsortieren. Eine **neue** Quelle ist eine Änderung am Code
(sie braucht eine geprüfte Adresse und eine geprüfte `allow`-Regel); sie besteht aber aus wenigen Zeilen. Als Beispiel eine
**erfundene** Quelle `br` für einen Dienst, der auf `https://api.example-br.de/search?q=<Text>` mit
`{ "items": [ { "name": "…", "cover": { "url": "https://img.example-br.de/….jpg" } } ] }` antwortet. (Der **Bayerische Rundfunk**
selbst ist schon über die ARD Audiothek abgedeckt: Dort liefert z. B. „radioWissen“ die Sendung „Radiowissen“ von Bayern 2 mit Bild.
Das Beispiel ist also nur eine Vorlage, keine fertige BR-Quelle.)

1. **Schnittstelle prüfen.** `node tools/phone-cover-try.js probe "https://api.example-br.de/search?q={artist|album|title}" --artist "radioWissen"`
   Ist die Antwort JSON? Welche Stellen sehen wie ein Bild aus? Hier: `items.0.cover.url`, die Liste ist `items`, im Eintrag
   `cover.url`, der Name `name`.
2. **Optionen so lange ändern, bis `probe` das richtige Bild nennt:**
   `--items items --image cover.url --allow "^https://img\.example-br\.de/" --name name --names artist,album,title --match either`
3. **In `SOURCES` eintragen** (`extensions/phone/covers.js`):

   ```js
   {
     id: 'br',
     label: 'BR',
     setting: 'coverBr',
     steps: [
       {
         url: 'https://api.example-br.de/search?q={artist|album|title}',
         items: 'items',
         name: 'name',
         names: ['artist', 'album', 'title'],
         match: 'either',
         image: 'cover.url',
         allow: /^https:\/\/img\.example-br\.de\//i,
       },
     ],
   },
   ```

4. **Im Manifest** (`extensions/phone/manifest.json`):
   - unter `settings`: `"coverBr": { "type": "boolean", "default": true }`;
   - unter `ui.items` beim Eintrag `coverOrder` in `choices`: `{ "value": "br", "label": "BR" }`, und
     `coverOrder`s `default` (in `settings`) um `br` verlängern: `"itunes,sr,ard,br"`;
   - ein Schalter `{ "key": "coverBr", "label": "BR", "help": "…" }` unter den anderen Quellen.
5. **Texte übersetzen.** Der Hilfetext des neuen Schalters kommt (auf Deutsch) in alle Sprachdateien
   `src/backend-api/src/mupi-app/i18n/<Sprache>.json` (der Schlüssel ist der deutsche Text) und in `_source.json`. Markennamen wie „BR“
   brauchen keine Übersetzung.
6. **Testen.** In `extensions/phone/test/phone.test.js` einen Test nach dem Muster „the picture in an answer“ schreiben
   (`covers.pickCover(step, antwort, track)` mit einer echten Antwort, einer mit fremdem Bildserver und einer ohne Treffer).
   `node --test extensions/phone/test/phone.test.js`.
7. **Version erhöhen** (`manifest.json`), packen (`node tools/mpx/pack.mjs phone`), `docs/handy-stream-cover.md` ergänzen.

## 5. Grenzen und Hinweise

- **Nur JSON**, nur `GET` oder `POST`, keine Anmeldung, keine Schlüssel in der Adresse: Dienste, die einen Schlüssel brauchen,
  gehören nicht in ein Programm, das auf vielen Boxen läuft.
- **Eine Frage pro Titel und Quelle**, nie öfter (der Zwischenspeicher hält die letzten 100 Alben). Die Dienste sind öffentliche
  Schnittstellen: Nutzungsbedingungen beachten; die Erweiterung meldet sich mit `user-agent: MuPiBox`.
- **Inoffizielle Schnittstellen können sich ändern.** Die Folgensuche von Sveriges Radio (`web-api.sr.se`) ist die Suche der
  Webseite; die offene SR-Schnittstelle hat keine Suche mehr (Antwort 410). Ändert SR die Antwort, fällt dieser Schritt still aus
  (`no entry that fits` oder `answer 4xx`), und die nächsten Schritte werden gefragt. `phone-cover-try.js find` zeigt es sofort.
- **Der Titel muss etwas sagen.** Meldet eine App weder Interpret noch Album noch Titel, wird nichts gefragt.
- **Eigene Quellen ohne Code in der Webapp** (Adresse, Pfad und erlaubte Bildadresse als Eingabefelder) gibt es nicht: Eine
  Eingabe der Webapp wäre eine **Adresse, die die Box abruft**, und eine **Regel, die fremde Bilder zulässt**. Beides sind
  Sicherheitsentscheidungen; sie sollen jemand prüfen, bevor sie auf einer Box laufen. Soll es das trotzdem geben, sind die
  Felder aus Abschnitt 2 genau das, was man eintragen würde (`url`, `items`, `image`, `allow`, `name`, `match`); `probe` ist
  schon der Prüfstand dafür.

## 6. Wo was steht

| Datei | Inhalt |
|---|---|
| `extensions/phone/covers.js` | `SOURCES`, `sourceOrder`, `fill`, `getPath`, `pickCover`, `createCoverFinder` |
| `extensions/phone/api.js` | `lookupCover` (wann gefragt wird, Zwischenspeicher, `coverKey`), `readSettings` |
| `extensions/phone/manifest.json` | die Einstellungen `coverLookup`, `coverOrder`, `coverItunes`, `coverSr`, `coverArd` und die Karte „Cover-Quellen“ |
| `tools/phone-cover-try.js` | das Skript zum Ausprobieren (`find`, `probe`) |
| `extensions/phone/test/phone.test.js` | die Tests (`covers.*`, „the finder …“, „the box asks the sources …“) |
