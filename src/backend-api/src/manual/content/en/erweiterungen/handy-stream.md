# Phone stream

The extension **Phone stream** lets a **phone, tablet or laptop** play its music through the speaker of the box: over Bluetooth, without a cable. As long as the device is connected, the display shows the tab **Handy** (Phone) at the top.

## What you need

- the extension, [installed](installieren.md) under **Settings › System › Extensions**
- Bluetooth on the box (the Raspberry Pi 4 and 5 have it built in)

The box keeps its behaviour for Bluetooth headphones ([Bluetooth](../hardware/bluetooth.md)): the phone is a **sender**, the headphones a **receiver**; both can be connected at the same time.

## Pairing the phone

Pairing is needed only once; after that the phone connects by itself as soon as it is near.

1. Open **Settings › Handy-Stream** and tap **Handy koppeln** (pair phone). Or use a button of the box that you gave the action **(Handy-Stream) Handy koppeln** ([Buttons & GPIO Input](buttons.md)); the box then says "Bluetooth is ready".
2. The box is now visible for one, two or five minutes (**Pairing: visible for**, in the settings of the extension).
3. On the phone, choose the box in the Bluetooth settings (it is named like the **network name** of the box).

As soon as the phone is paired, the box closes again; the card **Verbindung** (connection) shows the state.

## Listening to the phone

Start any music or video on the phone: the sound comes from the speaker of the box. The display shows the tab **Handy**. A tap on it opens a page built like the player: the **cover**, title, artist and album, the **progress**, the keys **Previous**, **Play/Pause** and **Next** (they control the phone), the **volume** of the box with **+** and **−**, and the list of the **tracks played**. A phone sends neither cover nor playlist over Bluetooth, only the current track: the box therefore looks the cover up at Apple (iTunes), sending artist and album (can be switched off with **Search cover on the internet**); the list shows what was played since the phone connected. The volume is that of the box, as for everything it plays.

If the box itself was playing, it pauses its playback as soon as the phone starts (the place is kept). The option **Pause the box when the phone plays** turns that off; you then hear both mixed. Set the volume on the phone and on the box.

When the phone moves away or Bluetooth is switched off, the tab disappears.

## Settings

| Setting | Effect |
| --- | --- |
| **Pause the box when the phone plays** | the box's own playback is paused as soon as the phone starts |
| **Search cover on the internet** | the box asks Apple (iTunes) for the cover of the album that is playing (artist and album are sent there). Off: a phone symbol instead of the cover |
| **Pairing: visible for** | how long the box is visible to new devices after the button (or the pairing button) |
