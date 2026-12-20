## Förstå bättre med en server

Den lilla språkmodellen på boxen förstår ofta inte albumnamn som ”Aristocats”. Har du en NAS eller en annan dator i hemnätverket kan du låta en **Whisper-server** köra där (till exempel [Speaches](https://github.com/speaches-ai/speaches) som Docker-container; den har samma gränssnitt som OpenAI: `/v1/audio/transcriptions`). Då fungerar det så här:

- **Väckningsordet** känner boxen fortfarande igen själv. Det lämnar aldrig boxen.
- Efter ”Jag lyssnar.” spelar boxen in kommandot tills du slutar prata och skickar **bara den inspelningen** till servern i hemnätverket, inte till internet. Den skickar också namnen på dina album som ledtråd så att servern stavar dem rätt. Inspelningen raderas direkt efter att den skickats.
- Svarar servern inte känner boxen igen kommandot **själv** (kortet visar ”Servern svarar inte”).
- Servern behöver räknetid: på en NAS med svag processor tar modellen `base` några sekunder, `small` ofta för lång tid.

# Röststyrning

Tillägget **Röststyrning** får boxen att lyda tillrop. En **INMP441-mikrofon** lyssnar efter ett **väckningsord** (”Hej box”). Sedan gör boxen det du säger: välja och spela ett **album**, hitta en **låt** i albumen och spela den efter en fråga, **paus**, **nästa spår**, **föregående spår** och **stopp**.

Taligenkänningen körs **helt på boxen** (med [Vosk](https://alphacephei.com/vosk/)). Mikrofonen avlyssnas bara efter väckningsordet; inget spelas in, sparas eller skickas till internet. Bara inställningen behöver internet (se nedan). Vill du kan kommandona i stället kännas igen av en **server i ditt eget hemnätverk** (se ”Förstå bättre med en server”): då skickas bara inspelningen av kommandot dit, och först efter väckningsordet.

> [!WARNING]
> **INMP441 tillsammans med en I2S-förstärkare** (till exempel MuPiHAT) **störde uppspelningen** på en testbox (knaster, se ”Mikrofon och högtalare på samma anslutning”). En **USB-mikrofon** förväntas inte göra det.

## Det här behöver du

- tillägget, [installerat](installieren.md) under **Inställningar › System › Tillägg**
- en **INMP441**-mikrofonmodul (I2S, med 6 anslutningar)
- fyra sladdar till boxen, plus ström och jord
- internet för **första inställningen**: boxen hämtar taligenkänningen och språkmodellen en gång (tyska 45 MB, engelska 40 MB, svenska 290 MB). Det tar några minuter; tilläggets sida visar förloppet.

## Ansluta mikrofonen

Alla pinnar är de på 40-polsremsan (**GPIO-numret**, inte pinnummer):

| INMP441 | Raspberry Pi |
| --- | --- |
| **VDD** | 3,3 V |
| **GND** | Jord |
| **SCK** | GPIO 18 |
| **WS** | GPIO 19 |
| **SD** | GPIO 20 |
| **L/R** | Jord (vänster kanal) |

![Kopplingsschema: INMP441 på Raspberry Pi](sprachsteuerung-anschluss.svg)

Modulen behöver **3,3 V**, inte 5 V. **L/R** måste sitta på jord: boxen läser bara den **vänstra** kanalen; den högra används inte.

För att boxen ska se mikrofonen slår du på I2S i startfilen. Öppna `config.txt` (på DietPi `/boot/config.txt`, annars `/boot/firmware/config.txt`) och lägg till:

```
dtparam=i2s=on
dtoverlay=googlevoicehat-soundcard
```

**Starta sedan om** boxen. Tillägget ändrar **inte** den här filen själv. Tillägget reserverar inga GPIO-pinnar, eftersom I2S-kortet redan använder dem.

> [!WARNING]
> Har du redan en **I2S-förstärkare** (till exempel `dtoverlay=max98357a` på MuPiHAT)? Byt då **inte** ut det overlayet mot `googlevoicehat-soundcard`: på en testbox knastrade och stördes musiken efteråt. Använd i stället en **USB-mikrofon**.

## Mikrofon och högtalare på samma anslutning

En INMP441 och ett **I2S-ljudkort** (HiFiBerry, Pimoroni, …) behöver samma pinnar 18, 19, 20 och 21. Båda samtidigt går bara om kortet kan **inspelning och uppspelning i ett** (ett ”duplex”-overlay) och mikrofonen fungerar som dess ingång. Det är **inte möjligt med alla kort** och beror på overlayet. Med många kort återstår:

- en **USB-mikrofon** eller ett **USB-ljudkort** till (då går tillägget att använda även utan INMP441: skriv in USB-kortet under **Enhet**), eller
- låta högtalaren gå via **USB** eller hörlursutgången och ge I2S bara åt mikrofonen.

Om boxen ser mikrofonen visar kommandot `arecord -l` (via SSH). Ser du ett kort där hittar tillägget det själv när **Enhet** står på automatiskt.

## Så pratar du med boxen

Säg först **väckningsordet**. Boxen svarar **”Jag lyssnar.”** (musiken pausas under tiden). Först därefter säger du kommandot, till exempel: ”Spela Bibi och Tina.”

| Du säger | Boxen |
| --- | --- |
| ”spela *album*” | spelar albumet |
| ”spela låten *titel*”, ”hitta spåret *titel*” | söker låten i alla album och frågar |
| ”… i albumet *album*” efter låten | söker låten bara i det albumet |
| ”paus”, ”pausa” | pausar uppspelningen |
| ”fortsätt” | fortsätter en pausad uppspelning |
| ”nästa spår”, ”hoppa över” | nästa spår |
| ”föregående spår”, ”tillbaka” | föregående spår |
| ”stopp” | avslutar uppspelningen |

- **Frågor:** Är boxen osäker på ett album frågar den ”Menar du *album*?” och väntar på **ja** eller **nej**. Vid **nej** nämner den nästa bästa träff. En **låt** frågar den alltid om (”Menar du *titel* från *album*?”), om du inte stänger av frågan.
- Det som känns igen är **albumnamn och låttitlar** som de står i biblioteket. Jämförelsen är suddig och går på **ljudet**, eftersom namn som ”Pumuckl” ofta stavas fel av språkmodellen.
- Utan röst i boxen (talet är av eller saknas) frågar den ingenting och spelar **bara det som tydligt passar**.
- **Musiken lyssnar med.** Medan boxen lyssnar **pausas** musiken och fortsätter av sig själv efteråt om du inte sa något. Medan boxen själv talar är mikrofonen avstängd.

## Inställningar

Inställningarna finns i kortets detaljer under **Inställningar › System › Tillägg**:

| Inställning | Verkan |
| --- | --- |
| **Kommandospråk** | **Som boxen**, Deutsch, English eller Svenska. Varje språk hämtar en egen språkmodell en gång |
| **Väckningsord** | tomt: ”hallo box” (tyska), ”hey box” (engelska), ”hej box” (svenska). Egna ord måste finnas i språkmodellen; annars varnar sidan |
| **Enhet** | tomt: boxen hittar kortet själv. Annars namnet från `arecord -l`, till exempel `plughw:1,0` |
| **Förstärkning** | 1× till 16×. INMP441 är tyst: förstår boxen dåligt, ställ högre |
| **Pausa musiken medan boxen lyssnar** | på: musiken pausas så att mikrofonen förstår dig |
| **Fråga innan ett album spelas** | **Bara när den är osäker**, **Alltid** eller **Aldrig** (med ”Aldrig” spelas även låtar direkt) |
| **Tala svaren** | boxen säger ”Jag lyssnar.” och också ”Det hittade jag inte.” Frågor talas alltid |
| **Lyssna efter väckningsordet** | 6, 8 eller 12 sekunder |
| **Serverns adress** | tomt: boxen känner igen allt själv. Annars adressen till en Whisper-server i hemnätverket, till exempel `http://192.168.1.25:8123` |
| **Serverns modell** | tomt: `Systran/faster-whisper-base`. `tiny` är snabbare, `small` noggrannare men ofta för långsam på en NAS. Modellen måste vara laddad på servern |

En ändring gäller direkt.

Kortet visar också **statusen**: om mikrofonen är redo, om en **signal** kommer fram, vad boxen **senast hörde** och **senast gjorde**. Med **Lyssna nu** provar du utan väckningsord.

## Om något inte fungerar

- **”Ingen signal”:** Kontrollera kopplingen (SCK, WS, SD), att **L/R** sitter på jord och att I2S är på i `config.txt` och boxen har startats om.
- **Inget känns igen fast signalen finns:** Ställ **förstärkningen** högre, tala närmare mikrofonen och lite högre. En liten språkmodell förstår inte varje ord.
- **Väckningsordet känns inte igen:** Ta ett längre, vanligt ord. Sidan varnar när modellen inte alls känner till ett ord.
- **Boxen hör sig själv eller musiken:** Flytta mikrofonen bort från högtalaren, låt **Pausa musiken** vara på.
- **Inställningen avbryts:** Kontrollera boxens internet och ledigt utrymme på kortet; **Försök igen** fortsätter.
