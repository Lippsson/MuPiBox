# Poddar och radio

Båda hamnar i kategorin **Radio & poddar** (eller en annan om du väljer det när du lägger till).

## Poddar

Det finns tre sätt att lägga till en podd:

- **Sök poddar** (**Bibliotek › Sök poddar**): skriv ett sökord, välj podden bland träffarna.
- **Klistra in länk** med typen **Podcast (RSS)**: du anger poddens RSS-adress.
- **Spotify**: poddar som finns hos Spotify går att lägga till som allt Spotify-innehåll ([Spotify](spotify.md)).

När den öppnas visar boxen **avsnittslistan**, nyaste avsnitt först.

### Vilka avsnitt på boxen

När du lägger till och redigerar väljer du under **Vilka avsnitt på boxen**: alla, de nyaste eller de första (äldsta) N avsnitten, eller ett **eget område**. Det egna området räknar efter datum från det nyaste avsnittet: **0 är det nyaste**, 0 till 9 är alltså de tio nyaste. Kommer ett nytt avsnitt till följer området med. Förhandsvisningen under visar vilka avsnitt som kommer till boxen. Ett område som sparades före version 5.0.12 räknar fortfarande från det äldsta och står som **Område som förut** i valet tills du väljer något annat.

### Spara avsnitt på boxen (lyssna utan internet)

Boxen kan ladda ner poddavsnitt till minneskortet. De spelas då även utan internet, till exempel i bilen eller på semestern.

**Automatiskt de senaste avsnitten:** välj antalet under **Spara på boxen (lyssna utan internet)**, när du lägger till podden eller senare i poddens fönster i **Bibliotek**.

| Val | Vad boxen sparar |
| --- | --- |
| **Av** | inga avsnitt automatiskt |
| **Det senaste avsnittet**, **De 3 senaste avsnitten** … **De 50 senaste avsnitten** | så många av de nyaste avsnitten. Nya kommer av sig själva, äldre försvinner igen |
| **Alla avsnitt** | alla avsnitt, tills minneskortet nästan är fullt |

Har du begränsat podden under **Vilka avsnitt på boxen** räknas bara de avsnitten; det sista valet heter då **Alla valda avsnitt**. Under inställningen står hur många avsnitt som är sparade och hur mycket plats de tar.

**Enskilda avsnitt:** öppna podden under **Lyssna** och tryck på spara-symbolen bredvid avsnittet. En bock visar att avsnittet är sparat; ett tryck till raderar det från boxen. Ett avsnitt som du har sparat så här försvinner inte när nyare kommer.

Bra att veta:

- Filerna ligger i mediabiblioteket under **other**, i en mapp med poddens namn.
- Boxen lämnar alltid 1 GB ledigt på minneskortet. Räcker platsen inte står där **För lite utrymme på SD-kortet**.
- Tar du bort podden ur biblioteket raderas även dess sparade avsnitt.
- Poddar från **Spotify** går inte att spara på boxen.
- Från **ARD Audiothek** går bara de avsnitt att spara som ARD släpper för nedladdning. De andra har ett hänglås och spelas bara med internet. Tar ARD bort ett avsnitt ur sitt utbud raderas det även på boxen.

### Lyssnarstatus och nya avsnitt

Boxen kommer ihåg för varje avsnitt var det slutade och kan markera nya avsnitt. En prick på podden och på avsnittet visar nyheter. Vid påbörjade avsnitt visar ett fält hur långt man har lyssnat, vid avsnitt som lyssnats till slut en bock. Alla regler står under [Fortsätt och ”Körs just nu”](../bedienung/fortsetzen.md).

> [!NOTE]
> Kan boxen inte läsa en poddes flöde säger appen varför, i stället för att bara visa ”Inga avsnitt hittades”: servern hittades inte, nås bara via IPv6 (boxen har inget IPv6), går inte att nå och liknande.

## Radio

Radiokanaler kommer till boxen som **strömadress**:

- **Sök radiokanaler** (**Bibliotek › Sök radiokanaler**): skriv ett sökord, välj kanalen.
- **Klistra in länk** med typen **Radioström**: du anger strömmens adress. Det får också vara en `.m3u`- eller `.pls`-fil: boxen läser strömadressen därur. Som **titel** anger du kanalens namn som visas på displayen.

För radio visar spelaren indikeringen **Live** i stället för ett förloppsfält. En radiokanal stannar vid speltidsgränsen direkt, även om ”Spela färdigt spåret” är inställt ([Dagsgränser](../spielzeit/tageslimits.md)).

> [!TIP]
> En kanals logotyp kan du ange som **omslag**: skriv in bildens adress när du lägger till eller ladda upp den ([Omslag](cover.md)).
