"""python3 -m unittest extensions/voice/test/test_listen.py  (needs no vosk, no microphone)"""
import array
import math
import importlib.util
import os
import subprocess
import tempfile
import unittest
import wave
from unittest import mock

HERE = os.path.dirname(os.path.abspath(__file__))
spec = importlib.util.spec_from_file_location("listen", os.path.join(HERE, "..", "listen.py"))
listen = importlib.util.module_from_spec(spec)
spec.loader.exec_module(listen)


def stereo(left, right):
    data = array.array("h")
    for a, b in zip(left, right):
        data.extend([a, b])
    return data.tobytes()


class LeftChannel(unittest.TestCase):
    def test_only_the_left_channel_is_used(self):
        raw = stereo([100, 200, 300], [-10, -20, -30])
        self.assertEqual(list(listen.left_channel(raw)), [100, 200, 300])

    def test_a_half_frame_is_dropped(self):
        raw = stereo([1, 2], [3, 4]) + b"\x01"
        self.assertEqual(len(listen.left_channel(raw)), 2)

    def test_gain_is_clamped(self):
        samples = array.array("h", [1000, -20000, 30000])
        self.assertEqual(list(listen.amplify(samples, 4)), [4000, -32768, 32767])
        self.assertEqual(list(listen.amplify(samples, 1)), [1000, -20000, 30000])

    def test_rms(self):
        self.assertEqual(listen.rms(array.array("h")), 0)
        self.assertEqual(listen.rms(array.array("h", [3, -3, 3, -3])), 3)


class WakeHeard(unittest.TestCase):
    def test_the_whole_word_or_its_last_word(self):
        self.assertTrue(listen.wake_heard("hallo box", "hallo box"))
        self.assertTrue(listen.wake_heard("[unk] hallo box", "hallo box"))
        self.assertTrue(listen.wake_heard("[unk] box", "hallo box"))
        self.assertFalse(listen.wake_heard("hallo", "hallo box"))
        self.assertFalse(listen.wake_heard("hallo hallo", "hallo box"))
        self.assertFalse(listen.wake_heard("", "hallo box"))
        self.assertFalse(listen.wake_heard("boxen", "hallo box"))

    def test_a_one_word_wake_word_needs_the_word(self):
        self.assertTrue(listen.wake_heard("computer", "computer"))
        self.assertFalse(listen.wake_heard("[unk]", "computer"))


class DcBlock(unittest.TestCase):
    def test_a_constant_offset_fades_away(self):
        out = listen.DcBlocker()(array.array("h", [-1300] * 8000))
        self.assertLess(abs(out[-1]), 5)
        self.assertLess(max(abs(v) for v in out[4000:]), 30)

    def test_a_tone_stays(self):
        tone = array.array("h", [int(8000 * math.sin(2 * math.pi * 440 * i / 16000)) for i in range(8000)])
        out = listen.DcBlocker()(tone)
        self.assertGreater(listen.rms(out[4000:]), 0.9 * listen.rms(tone[4000:]))

    def test_the_state_goes_over_to_the_next_chunk(self):
        block = listen.DcBlocker()
        block(array.array("h", [-1300] * 1600))
        self.assertLess(abs(block(array.array("h", [-1300] * 1600))[0]), 1300)


class WithoutWake(unittest.TestCase):
    def test_leftover_of_the_wake_word_goes(self):
        self.assertEqual(listen.without_wake("box spiel pumuckl", "hallo box"), "spiel pumuckl")
        self.assertEqual(listen.without_wake("hallo box spiel pumuckl", "hallo box"), "spiel pumuckl")
        self.assertEqual(listen.without_wake("box", "hallo box"), "")
        self.assertEqual(listen.without_wake("[unk] ja", "hallo box"), "ja")
        self.assertEqual(listen.without_wake("", "hallo box"), "")
        self.assertEqual(listen.without_wake("spiel die box", "hallo box"), "spiel die box")


def chunk(level, count=1600):
    """100 ms of mono 16 bit: a square wave of this height."""
    return array.array("h", [level, -level] * (count // 2)).tobytes()


class Recording(unittest.TestCase):
    def test_voiced_needs_some_chunks_that_are_louder_than_the_noise(self):
        self.assertFalse(listen.voiced([]))
        self.assertFalse(listen.voiced([chunk(10)] * 30))
        self.assertFalse(listen.voiced([chunk(10)] * 30 + [chunk(900)] * 2))
        self.assertTrue(listen.voiced([chunk(10)] * 30 + [chunk(900)] * 3))

    def test_a_quiet_microphone_is_made_loud_in_the_file(self):
        path = os.path.join(tempfile.mkdtemp(), "x.wav")
        listen.save_audio([chunk(200)] * 5, path)
        with wave.open(path, "rb") as w:
            self.assertEqual((w.getnchannels(), w.getsampwidth(), w.getframerate()), (1, 2, 16000))
            samples = array.array("h")
            samples.frombytes(w.readframes(w.getnframes()))
        self.assertEqual(len(samples), 8000)
        self.assertEqual(max(samples), 20000)  # (200 times 100 is the limit of the gain: 20000)
        if os.name != "nt":
            self.assertEqual(os.stat(path).st_mode & 0o077, 0)  # (a recording of the room: nobody else reads it)

    def test_the_gain_is_limited_and_silence_stays_silent(self):
        path = os.path.join(tempfile.mkdtemp(), "x.wav")
        listen.save_audio([chunk(50)], path)
        with wave.open(path, "rb") as w:
            samples = array.array("h")
            samples.frombytes(w.readframes(w.getnframes()))
        self.assertEqual(max(samples), 5000)  # (at most 100 times)
        listen.save_audio([chunk(0)], path)
        with wave.open(path, "rb") as w:
            self.assertEqual(w.getnframes(), 1600)


ARECORD = """**** List of CAPTURE Hardware Devices ****
card 0: Headphones [bcm2835 Headphones], device 0: bcm2835 Headphones [bcm2835 Headphones]
card 1: sndrpigooglevoi [snd_rpi_googlevoicehat_soundcard], device 0: Google voiceHAT SoundCard HiFi voicehat-hifi-0 []
"""


class FindDevice(unittest.TestCase):
    def test_prefers_the_microphone_on_i2s(self):
        with mock.patch.object(listen.subprocess, "run", return_value=subprocess.CompletedProcess([], 0, stdout=ARECORD)):
            self.assertEqual(listen.find_device(), "plughw:1,0")

    def test_first_card_when_nothing_looks_like_one(self):
        out = "card 2: Device [USB Audio Device], device 0: USB Audio [USB Audio]\n"
        with mock.patch.object(listen.subprocess, "run", return_value=subprocess.CompletedProcess([], 0, stdout=out)):
            self.assertEqual(listen.find_device(), "plughw:2,0")

    def test_none_without_a_card_or_without_arecord(self):
        with mock.patch.object(listen.subprocess, "run", return_value=subprocess.CompletedProcess([], 0, stdout="")):
            self.assertIsNone(listen.find_device())
        with mock.patch.object(listen.subprocess, "run", side_effect=FileNotFoundError()):
            self.assertIsNone(listen.find_device())


if __name__ == "__main__":
    unittest.main()
