#!/usr/bin/env python3
"""Voice control: the microphone and the speech recogniser (Vosk), run by the API part of the extension (api.js) as a child process.

It reads the microphone (INMP441 on I2S, or any ALSA capture device) with `arecord` and listens in two ways:

  wake    only for the wake word ("hallo box"): a recogniser that knows nothing else, so it is cheap and does not guess
  listen  after the wake word (or when asked): the whole recogniser for a command, or - with a list of words - only those words
          (a yes or a no)

Reports go to stdout, one JSON object per line:
  {"event":"ready","device":"plughw:1,0","wake":"hallo box"}
  {"event":"wake"}                      the wake word was heard
  {"event":"text","text":"..."}         what was said in `listen` (an empty text: nothing was understood)
  {"event":"level","rms":123}           now and then: how loud the microphone is (to see that it hears anything)
  {"event":"near","text":"hallo"}       something that sounded like the wake word but was not (for the log)
  {"event":"error","code":"..."}
Commands arrive on stdin, one JSON object per line:
  {"cmd":"listen","seconds":8,"grammar":["ja","nein"],"replay":true}   (grammar optional; replay: the utterance with the wake word is heard again)
  {"cmd":"wake"}                         back to the wake word (a listen that is not wanted any more)
  {"cmd":"mute","on":true}               do not listen at all (while the box talks); {"cmd":"mute","on":false}
  {"cmd":"quit"}
"""
import argparse
import array
import json
import math
import os
import queue
import re
import subprocess
import sys
import threading
import time

RATE = 16000
CHUNK = 1600  # 100 ms of 16 bit samples
BACK = 2      # so many chunks before the first sound of the utterance with the wake word are given to the command recogniser too
KEEP = 60     # the last 6 seconds are kept for that


def emit(**event):
    sys.stdout.write(json.dumps(event, ensure_ascii=False) + "\n")
    sys.stdout.flush()


def find_device():
    """The capture card of a MEMS microphone on I2S if there is one, else the first capture card: `plughw:<card>,<device>`."""
    try:
        out = subprocess.run(["arecord", "-l"], capture_output=True, text=True, timeout=5).stdout
    except (OSError, subprocess.SubprocessError):
        return None
    cards = re.findall(r"^card (\d+): ([^\[]*)\[([^\]]*)\], device (\d+):", out, re.M)
    if not cards:
        return None
    for number, short, long_name, device in cards:
        if re.search(r"voice|i2s|inmp|sph0645|mems|googlevoice", f"{short} {long_name}", re.I):
            return f"plughw:{number},{device}"
    number, _short, _long, device = cards[0]
    return f"plughw:{number},{device}"


def open_microphone(device, channels):
    return subprocess.Popen(
        ["arecord", "-q", "-D", device, "-f", "S16_LE", "-r", str(RATE), "-c", str(channels), "-t", "raw"],
        stdout=subprocess.PIPE,
        stderr=subprocess.PIPE,
        bufsize=0,
    )


def pick_channel(raw, channels, channel, gain):
    """The samples of one channel (or both mixed), 16 bit mono, with the gain."""
    samples = array.array("h")
    samples.frombytes(raw[: len(raw) - len(raw) % (2 * channels)])
    if channels == 2:
        if channel == "right":
            samples = samples[1::2]
        elif channel == "both":
            samples = array.array("h", ((a + b) // 2 for a, b in zip(samples[0::2], samples[1::2])))
        else:
            samples = samples[0::2]
    if gain != 1:
        samples = array.array("h", (max(-32768, min(32767, int(s * gain))) for s in samples))
    return samples


class DcBlocker:
    """Takes the constant part (the offset of the microphone: -1300 on a tested INMP441) off the samples: y = x - x[-1] + 0.995 y[-1]."""

    def __init__(self, pole=0.995):
        self.pole = pole
        self.x = 0
        self.y = 0.0

    def __call__(self, samples):
        out = array.array("h")
        x, y, pole = self.x, self.y, self.pole
        for s in samples:
            y = s - x + pole * y
            x = s
            out.append(max(-32768, min(32767, int(y))))
        self.x, self.y = x, y
        return out


def rms(samples):
    return int(math.sqrt(sum(s * s for s in samples) / len(samples))) if samples else 0


def wake_heard(text, wake):
    """The wake word is in the text - or only its last word: the start of "hallo box" is often lost, "box" is what the microphone gets."""
    words = text.split()
    parts = wake.split()
    return " ".join(parts) in " ".join(words) or (len(parts) > 1 and parts[-1] in words)


def without_wake(text, wake):
    """The text without the words of the wake word at its start (the recogniser may still hear the end of it: "box spiel pumuckl")."""
    words = [w for w in text.split() if w != "[unk]"]  # (a grammar recogniser writes [unk] for what it does not know)
    parts = set(wake.split())
    while words and words[0] in parts:
        words.pop(0)
    return " ".join(words)


def main():
    parser = argparse.ArgumentParser()
    parser.add_argument("--model", required=True, help="folder of the Vosk model")
    parser.add_argument("--wake", required=True)
    parser.add_argument("--device", default="")
    parser.add_argument("--channel", default="left", choices=["left", "right", "both"])
    parser.add_argument("--gain", type=float, default=1.0)
    args = parser.parse_args()

    try:
        from vosk import KaldiRecognizer, Model, SetLogLevel
    except ImportError:
        emit(event="error", code="vosk is not installed")
        return 3
    SetLogLevel(-1)
    if not os.path.isdir(args.model):
        emit(event="error", code="the speech model is missing")
        return 3
    model = Model(args.model)
    wake = " ".join(args.wake.lower().split())
    unknown = [w for w in wake.split() if model.vosk_model_find_word(w) < 0]
    if unknown:
        # (still run: the box answers to what it can; the page shows the word that the model does not know)
        emit(event="error", code="the model does not know the wake word: " + " ".join(unknown))

    device = args.device or find_device()
    if not device:
        emit(event="error", code="no microphone found (arecord -l shows no capture card)")
        return 2
    channels = 2  # (the I2S microphone sits on the left or the right channel of a stereo stream: the other one is silence)
    mic = open_microphone(device, channels)

    commands = queue.Queue()
    blocker = DcBlocker()

    def read_commands():
        for line in sys.stdin:
            try:
                commands.put(json.loads(line))
            except ValueError:
                continue
        commands.put({"cmd": "quit"})

    threading.Thread(target=read_commands, daemon=True).start()

    wake_rec = KaldiRecognizer(model, RATE, json.dumps([wake, "[unk]"]))
    listen_rec = None
    mode = "wake"
    muted = False
    deadline = 0.0
    deaf_until = 0.0  # (after a wake the wake recogniser is reset and must not fire again at once)
    ring = []  # (number, samples) of the last chunks
    count = 0
    speech_from = None  # number of the chunk where the sound of the utterance now going on began
    last_level = time.time()
    level_sum = 0
    level_count = 0
    emit(event="ready", device=device, wake=wake)

    while True:
        while not commands.empty():
            command = commands.get()
            name = command.get("cmd")
            if name == "quit":
                mic.kill()
                return 0
            if name == "mute":
                muted = bool(command.get("on"))
                wake_rec.Reset()
            elif name == "wake":
                mode = "wake"
                wake_rec.Reset()
            elif name == "listen":
                words = command.get("grammar")
                listen_rec = KaldiRecognizer(model, RATE, json.dumps(words + ["[unk]"])) if isinstance(words, list) and words else KaldiRecognizer(model, RATE)
                mode = "listen"
                # (the words that follow the wake word in the same breath: the command recogniser hears the whole utterance again,
                # "hallo box spiel pumuckl", and the wake word is cut off its text)
                if command.get("replay") and speech_from is not None:
                    for number, old in ring:
                        if number >= speech_from - BACK:
                            listen_rec.AcceptWaveform(old)
                speech_from = None
                deadline = time.time() + max(2.0, min(20.0, float(command.get("seconds", 8))))
        raw = mic.stdout.read(CHUNK * 2 * channels)
        if not raw:
            code = (mic.stderr.read() or b"").decode("utf-8", "replace").strip().splitlines()
            emit(event="error", code=(code[-1] if code else "the microphone stopped")[:160])
            return 2
        samples = pick_channel(raw, channels, args.channel, 1)
        samples = blocker(samples)
        if args.gain != 1:
            samples = array.array("h", (max(-32768, min(32767, int(v * args.gain))) for v in samples))
        if not samples:
            continue
        level_sum += rms(samples)
        level_count += 1
        if time.time() - last_level >= 2:
            emit(event="level", rms=level_sum // max(1, level_count))
            last_level, level_sum, level_count = time.time(), 0, 0
        if muted:
            continue
        data = samples.tobytes()
        count += 1
        ring.append((count, data))
        if len(ring) > KEEP:
            ring.pop(0)
        if mode == "wake":
            if time.time() < deaf_until:
                continue
            final = wake_rec.AcceptWaveform(data)
            heard = json.loads(wake_rec.Result() if final else wake_rec.PartialResult())
            text = heard.get("text") or heard.get("partial") or ""
            if final and text.replace("[unk]", "").strip() and not wake_heard(text, wake):
                # (a near miss: the log shows what the wake word recogniser made of it - only words of the wake word, nothing else is known to it)
                emit(event="near", text=text)
            if final or not text:
                speech_from = None
            elif speech_from is None:
                speech_from = count
            if wake_heard(text, wake):
                wake_rec.Reset()
                deaf_until = time.time() + 1.5
                emit(event="wake")
        else:
            final = listen_rec.AcceptWaveform(data)
            if final:
                text = without_wake(json.loads(listen_rec.Result()).get("text") or "", wake)
                if text:
                    mode = "wake"
                    wake_rec.Reset()
                    deaf_until = time.time() + 0.8
                    emit(event="text", text=text)
                    continue
            if time.time() > deadline:
                text = without_wake(json.loads(listen_rec.FinalResult()).get("text") or "", wake)
                mode = "wake"
                wake_rec.Reset()
                deaf_until = time.time() + 0.8
                emit(event="text", text=text)


if __name__ == "__main__":
    try:
        sys.exit(main())
    except KeyboardInterrupt:
        sys.exit(0)
