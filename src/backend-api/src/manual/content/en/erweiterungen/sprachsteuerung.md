# Voice control

The extension **Voice control** makes the box obey a spoken command. An **INMP441 microphone** listens for a **wake word** (“Hey Box”). After that the box does what you say: choose and play an **album**, find a **track** in the albums and play it after a question, **pause**, **next track**, **previous track** and **stop**.

The speech recognition runs **entirely on the box** (with [Vosk](https://alphacephei.com/vosk/)). The microphone is only listened to for the wake word; nothing is recorded, stored or sent to the Internet. Only the set-up needs the Internet (see below).

> [!WARNING]
> This extension has **not been tried on real hardware yet**. In particular the combination with an **I2S sound card** (see “Microphone and speaker on the same connector”) can cause trouble.

## What you need

- the extension, [installed](installieren.md) under **Settings › System › Extensions**
- an **INMP441** microphone module (I2S, with 6 connections)
- four wires to the box, plus power and ground
- Internet for the **first set-up**: the box downloads the speech recognition and the language model once (German 45 MB, English 40 MB, Swedish 290 MB). It takes a few minutes; the extension's page shows the progress.

## Connecting the microphone

All pins are those of the 40-pin header (the **GPIO number**, not the pin number):

| INMP441 | Raspberry Pi |
| --- | --- |
| **VDD** | 3.3 V |
| **GND** | Ground |
| **SCK** | GPIO 18 |
| **WS** | GPIO 19 |
| **SD** | GPIO 20 |
| **L/R** | Ground (left channel) |

![Wiring diagram: INMP441 on the Raspberry Pi](sprachsteuerung-anschluss.svg)

The module needs **3.3 V**, not 5 V. If **L/R** is on 3.3 V, the microphone uses the **right** channel; then set **Channel of the microphone** accordingly.

So that the box sees the microphone, switch I2S on in the boot file. Open `config.txt` (on DietPi `/boot/config.txt`, otherwise `/boot/firmware/config.txt`) and add:

```
dtparam=i2s=on
dtoverlay=googlevoicehat-soundcard
```

Then **restart** the box. The extension does **not** change this file itself. The extension does not claim any GPIO pins, because the I2S card already occupies them.

## Microphone and speaker on the same connector

An INMP441 and an **I2S sound card** (HiFiBerry, Pimoroni, …) need the same pins 18, 19, 20 and 21. Both at the same time only works if the card can do **recording and playback in one** (a “duplex” overlay) and the microphone works as its input. This is **not possible with every card** and depends on the overlay. With many cards what remains is:

- an additional **USB microphone** or **USB sound card** (then the extension is useful without an INMP441: enter the USB card under **Device**), or
- let the speaker run over **USB** or the headphone output and give I2S to the microphone only.

Whether the box sees the microphone is shown by the command `arecord -l` (over SSH). If you see a card there, the extension finds it by itself with **Device** left on automatic.

## How to talk to the box

Say the **wake word** first, then the command, for example: “Hey Box, play Bibi and Tina.”

| You say | The box |
| --- | --- |
| “play *album*” | plays the album |
| “play the track *title*”, “find the song *title*” | looks for the track in all albums and asks |
| “… in the album *album*” after the track | looks for the track in that album only |
| “pause”, “hold on” | pauses playback |
| “resume”, “continue” | resumes a paused playback |
| “next track”, “skip” | next track |
| “previous track”, “go back” | previous track |
| “stop” | ends playback |

- **Questions:** If the box is not sure about an album, it asks “Do you mean *album*?” and waits for **yes** or **no**. On **no** it names the next best match. A **track** it always asks about (“Do you mean *title* from *album*?”), unless you turn the question off.
- What is recognised are **album names and track titles** as they are in the library. The comparison is fuzzy and goes by **sound**, because names like “Pumuckl” are often spelled wrongly by the language model.
- Without a voice on the box (speech output is off or missing) it asks nothing and plays **only what matches clearly**.
- **The music listens along.** While the box listens, the music is **paused** and goes on by itself afterwards if you said nothing. While the box speaks itself, the microphone is switched off.

## Settings

The settings are in the details of the card under **Settings › System › Extensions**:

| Setting | Effect |
| --- | --- |
| **Language of the commands** | **Like the box**, Deutsch, English or Svenska. Each language downloads a language model of its own once |
| **Wake word** | empty: “hallo box” (German), “hey box” (English), “hej box” (Swedish). Words of your own must exist in the language model; otherwise the page warns |
| **Device** | empty: the box finds the card by itself. Otherwise the name from `arecord -l`, for example `plughw:1,0` |
| **Channel of the microphone** | left, right or both |
| **Gain** | 1× to 16×. The INMP441 is quiet: if the box understands badly, turn it up |
| **Pause the music while the box listens** | on: the music is paused so that the microphone understands you |
| **Ask before playing an album** | **Only when unsure**, **Always** or **Never** (with “Never” tracks are played at once too) |
| **Speak the answers** | the box also says “I couldn't find that.” Questions are always spoken |
| **Listening after the wake word** | 6, 8 or 12 seconds |

A change takes effect at once.

The card also shows the **status**: whether the microphone is ready, whether a **signal** arrives, what the box **last heard** and **last did**. With **Listen now** you try it without the wake word.

## If something does not work

- **“No signal”:** Check the wiring (SCK, WS, SD), that **L/R** matches the set **channel**, and that I2S is switched on in `config.txt` and the box was restarted.
- **Nothing recognised although the signal is there:** Turn the **gain** up, speak closer to the microphone and a little louder. A small language model does not understand every word.
- **The wake word is not recognised:** Take a longer, common word. The page warns when the model does not know a word at all.
- **The box hears itself or the music:** Move the microphone away from the speaker, keep **Pause the music** switched on.
- **The set-up stops:** Check the box's Internet connection and the free space on the card; **Try again** continues it.
