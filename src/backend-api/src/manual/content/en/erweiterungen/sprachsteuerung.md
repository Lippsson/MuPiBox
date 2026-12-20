## Understanding better with a server

The small language model on the box often does not understand album names such as “Aristocats”. If you have a NAS or another computer on your home network, you can run a **Whisper server** there (for example [Speaches](https://github.com/speaches-ai/speaches) as a Docker container; it speaks the same interface as OpenAI: `/v1/audio/transcriptions`). Then it works like this:

- The **wake word** is still recognised by the box itself. It never leaves the box.
- After “I am listening.” the box records the command until you stop talking and sends **only this recording** to the server on the home network, not to the Internet. It also sends the names of your albums as a hint so that the server spells them right. The recording is deleted right after it was sent.
- If the server does not answer, the box recognises the command **itself** (the card shows “Server does not answer”).
- The server needs computing time: on a NAS with a weak CPU the `base` model takes a few seconds, `small` often too long.

# Voice control

The extension **Voice control** makes the box obey a spoken command. An **INMP441 microphone** listens for a **wake word** (“Hey Box”). After that the box does what you say: choose and play an **album**, find a **track** in the albums and play it after a question, **pause**, **next track**, **previous track** and **stop**.

The speech recognition runs **entirely on the box** (with [Vosk](https://alphacephei.com/vosk/)). The microphone is only listened to for the wake word; nothing is recorded, stored or sent to the Internet. Only the set-up needs the Internet (see below). If you like, the commands can be recognised by a **server in your own home network** (see “Understanding better with a server”): then only the recording of the command is sent there, and only after the wake word.

> [!WARNING]
> The **INMP441 together with an I2S amplifier** (for example the MuPiHAT) **disturbed the playback** on a test box (crackling, see “Microphone and speaker on the same connector”). A **USB microphone** is not expected to do that.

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

The module needs **3.3 V**, not 5 V. **L/R** must be on ground: the box reads only the **left** channel; the right one stays unused.

So that the box sees the microphone, switch I2S on in the boot file. Open `config.txt` (on DietPi `/boot/config.txt`, otherwise `/boot/firmware/config.txt`) and add:

```
dtparam=i2s=on
dtoverlay=googlevoicehat-soundcard
```

Then **restart** the box. The extension does **not** change this file itself. The extension does not claim any GPIO pins, because the I2S card already occupies them.

> [!WARNING]
> Do you already have an **I2S amplifier** (for example `dtoverlay=max98357a` on the MuPiHAT)? Then do **not** replace that overlay with `googlevoicehat-soundcard`: on a test box the music crackled and was disturbed afterwards. Use a **USB microphone** instead.

## Microphone and speaker on the same connector

An INMP441 and an **I2S sound card** (HiFiBerry, Pimoroni, …) need the same pins 18, 19, 20 and 21. Both at the same time only works if the card can do **recording and playback in one** (a “duplex” overlay) and the microphone works as its input. This is **not possible with every card** and depends on the overlay. With many cards what remains is:

- an additional **USB microphone** or **USB sound card** (then the extension is useful without an INMP441: enter the USB card under **Device**), or
- let the speaker run over **USB** or the headphone output and give I2S to the microphone only.

Whether the box sees the microphone is shown by the command `arecord -l` (over SSH). If you see a card there, the extension finds it by itself with **Device** left on automatic.

## How to talk to the box

Say the **wake word** first. The box answers **“I am listening.”** (the music is paused meanwhile). Only then you say the command, for example: “Play Bibi and Tina.”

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
| **Gain** | 1× to 16×. The INMP441 is quiet: if the box understands badly, turn it up |
| **Pause the music while the box listens** | on: the music is paused so that the microphone understands you |
| **Ask before playing an album** | **Only when unsure**, **Always** or **Never** (with “Never” tracks are played at once too) |
| **Speak the answers** | the box says “I am listening.” and also “I couldn't find that.” Questions are always spoken |
| **Listening after the wake word** | 6, 8 or 12 seconds |
| **Address of the server** | empty: the box recognises everything itself. Otherwise the address of a Whisper server on the home network, for example `http://192.168.1.25:8123` |
| **Model of the server** | empty: `Systran/faster-whisper-base`. `tiny` is faster, `small` more exact, but often too slow on a NAS. The model must be loaded on the server |

A change takes effect at once.

The card also shows the **status**: whether the microphone is ready, whether a **signal** arrives, what the box **last heard** and **last did**. With **Listen now** you try it without the wake word.

## If something does not work

- **“No signal”:** Check the wiring (SCK, WS, SD), that **L/R** is on ground, and that I2S is switched on in `config.txt` and the box was restarted.
- **Nothing recognised although the signal is there:** Turn the **gain** up, speak closer to the microphone and a little louder. A small language model does not understand every word.
- **The wake word is not recognised:** Take a longer, common word. The page warns when the model does not know a word at all.
- **The box hears itself or the music:** Move the microphone away from the speaker, keep **Pause the music** switched on.
- **The set-up stops:** Check the box's Internet connection and the free space on the card; **Try again** continues it.
