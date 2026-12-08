# Handy-Stream

Die Erweiterung **Handy-Stream** lässt ein **Handy, Tablet oder Notebook** seine Musik über den Lautsprecher der Box spielen: per Bluetooth, ohne Kabel. Solange das Gerät verbunden ist, zeigt das Display oben den Reiter **Handy**.

## Was du brauchst

- die Erweiterung, [installiert](installieren.md) unter **Einstellungen › System › Erweiterungen**
- Bluetooth an der Box (der Raspberry Pi 4 und 5 haben es eingebaut)

Die Box behält ihr Verhalten für Bluetooth-Kopfhörer ([Bluetooth](../hardware/bluetooth.md)): Das Handy ist ein **Sender**, der Kopfhörer ein **Empfänger**; beide können gleichzeitig verbunden sein.

## Das Handy koppeln

Das Koppeln ist nur einmal nötig, danach verbindet sich das Handy von selbst, sobald es in der Nähe ist.

1. Öffne **Einstellungen › Handy-Stream** und tippe auf **Handy koppeln**. Alternativ: ein Taster der Box, dem du die Aktion **(Handy-Stream) Handy koppeln** gegeben hast ([Buttons & GPIO Input](buttons.md)); die Box sagt dann „Bluetooth ist bereit“.
2. Die Box ist jetzt für ein, zwei oder fünf Minuten sichtbar (**Koppeln: so lange sichtbar**, in den Einstellungen der Erweiterung).
3. Wähle am Handy in den Bluetooth-Einstellungen die Box (sie heißt wie der **Name im Netzwerk** der Box).

Sobald das Handy gekoppelt ist, schließt die Box sich wieder; die Karte **Verbindung** zeigt den Zustand.

## Musik vom Handy hören

Starte am Handy irgendeine Musik oder ein Video: Der Ton kommt aus dem Lautsprecher der Box. Das Display zeigt den Reiter **Handy**. Ein Tipp darauf öffnet eine Seite mit dem Namen des Geräts, dem Titel (wenn das Handy ihn mitschickt) und den Tasten **Zurück**, **Play/Pause** und **Weiter**, die das Handy steuern.

Spielte die Box selbst gerade etwas, hält sie ihre Wiedergabe an, sobald das Handy beginnt (die Stelle bleibt erhalten). Mit der Option **Box pausieren, wenn das Handy spielt** lässt sich das ausschalten; dann hörst du beides gemischt. Die Lautstärke stellst du am Handy und an der Box ein.

Entfernt sich das Handy oder wird Bluetooth ausgeschaltet, verschwindet der Reiter.

## Einstellungen

| Einstellung | Wirkung |
| --- | --- |
| **Box pausieren, wenn das Handy spielt** | die eigene Wiedergabe der Box wird angehalten, sobald das Handy beginnt |
| **Koppeln: so lange sichtbar** | wie lange die Box nach dem Knopf (oder Taster) für neue Geräte sichtbar ist |
