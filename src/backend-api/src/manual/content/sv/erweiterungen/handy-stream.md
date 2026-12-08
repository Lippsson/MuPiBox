# Mobilströmning

Tillägget **Mobilströmning** låter en **mobil, platta eller bärbar dator** spela sin musik i boxens högtalare: via Bluetooth, utan sladd. Så länge enheten är ansluten visar displayen fliken **Handy** (mobil) högst upp.

## Det här behöver du

- tillägget, [installerat](installieren.md) under **Inställningar › System › Tillägg**
- Bluetooth på boxen (Raspberry Pi 4 och 5 har det inbyggt)

Boxen beter sig som förut med Bluetooth-hörlurar ([Bluetooth](../hardware/bluetooth.md)): mobilen är en **sändare**, hörlurarna en **mottagare**; båda kan vara anslutna samtidigt.

## Para ihop mobilen

Det behövs bara en gång; sedan ansluter mobilen av sig själv när den är i närheten.

1. Öppna **Inställningar › Handy-Stream** och tryck på **Handy koppeln** (para mobil). Eller använd en knapp på boxen som fått åtgärden **(Handy-Stream) Handy koppeln** ([Buttons & GPIO Input](buttons.md)); boxen säger då „Bluetooth är redo“.
2. Boxen är nu synlig i en, två eller fem minuter (**Koppeln: so lange sichtbar**, i tilläggets inställningar).
3. Välj boxen i mobilens Bluetooth-inställningar (den heter som boxens **nätverksnamn**).

Så fort mobilen är ihopparad stänger boxen igen; kortet **Verbindung** (anslutning) visar läget.

## Lyssna på mobilen

Starta valfri musik eller video på mobilen: ljudet kommer ur boxens högtalare. Displayen visar fliken **Handy**. Ett tryck öppnar en sida som är byggd som spelaren: **omslaget**, titel, artist och album, **förloppet**, knapparna **Föregående**, **Spela/Paus** och **Nästa** (de styr mobilen), boxens **volym** med **+** och **−** och listan över **spelade låtar**. En mobil skickar varken omslag eller spellista via Bluetooth, bara aktuell låt: boxen slår därför upp omslaget hos Apple (iTunes) och skickar artist och album dit (kan stängas av med **Cover im Internet suchen**); listan visar vad som spelats sedan mobilen anslöt. Volymen är boxens, som för allt den spelar.

Om boxen själv spelade pausar den sin uppspelning när mobilen börjar (platsen behålls). Alternativet **Box pausieren, wenn das Handy spielt** stänger av det; då hör du båda blandat. Ställ in volymen på mobilen och på boxen.

När mobilen går ur räckhåll eller Bluetooth stängs av försvinner fliken.

## Inställningar

| Inställning | Verkan |
| --- | --- |
| **Box pausieren, wenn das Handy spielt** | boxens egen uppspelning pausas så fort mobilen börjar |
| **Cover im Internet suchen** | boxen frågar Apple (iTunes) efter omslaget till albumet som spelas (artist och album skickas dit). Av: en mobilsymbol i stället för omslaget |
| **Koppeln: so lange sichtbar** | hur länge boxen är synlig för nya enheter efter knappen |
