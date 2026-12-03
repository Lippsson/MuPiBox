"""Shared helpers for the tutorial video pipeline (scenes, paths, ffmpeg, speech)."""
import asyncio
import glob
import json
import os
import re
import subprocess

HERE = os.path.dirname(os.path.abspath(__file__))
ROOT = os.path.dirname(os.path.dirname(HERE))
SCRIPT_DIR = os.path.join(ROOT, 'docs', 'video')
BUILD = os.path.join(HERE, 'build')          # ignored by git
ASSETS = os.path.join(HERE, 'assets')

BOX = '192.168.1.128'
BASE = f'http://{BOX}'
DISPLAY_URL = f'http://{BOX}:8200/home'
SSH_KEY = os.path.expanduser('~/.ssh/mupibox_pi5')

VOICE = 'de-DE-TanjaNeural'
# the written word and the way the voice should say it (subtitles keep the written word)
SPOKEN = [
    ('MuPiBox-App', 'Mupi-Box-App'),
    ('MuPiBox', 'Mupi-Box'),
    ('MP3', 'M P drei'),
    ('WLAN', 'W-LAN'),
    ('SD-Karte', 'S D-Karte'),
    ('CD', 'C D'),
    ('USB', 'U S B'),
]


def ffmpeg_tool(name='ffmpeg'):
    """ffmpeg / ffprobe: on the PATH, or in the WinGet package folder."""
    found = subprocess.run(['where', name], capture_output=True, text=True)
    if found.returncode == 0:
        return found.stdout.splitlines()[0].strip()
    base = os.path.expandvars(r'%LOCALAPPDATA%\Microsoft\WinGet\Packages')
    hits = glob.glob(os.path.join(base, 'Gyan.FFmpeg*', '*', 'bin', name + '.exe'))
    if not hits:
        raise SystemExit(f'{name} not found (winget install Gyan.FFmpeg)')
    return hits[0]


def episode_dir(episode):
    path = os.path.join(BUILD, episode)
    os.makedirs(path, exist_ok=True)
    return path


def read_scenes(md_name):
    """The scene table of an episode file: [{n, picture, action, text, seconds}]."""
    scenes = []
    with open(os.path.join(SCRIPT_DIR, md_name), encoding='utf-8') as f:
        for line in f:
            m = re.match(r'^\|\s*(\d+)\s*\|(.*)\|\s*$', line)
            if not m:
                continue
            cells = [c.strip() for c in m.group(2).split('|')]
            if len(cells) != 4:
                continue
            scenes.append({'n': int(m.group(1)), 'picture': cells[0], 'action': cells[1], 'text': cells[2], 'seconds': float(cells[3])})
    if not scenes:
        raise SystemExit(f'no scene table in {md_name}')
    return scenes


def spoken(text):
    for written, said in SPOKEN:
        text = text.replace(written, said)
    return text


def duration(path):
    out = subprocess.run([ffmpeg_tool('ffprobe'), '-v', 'error', '-show_entries', 'format=duration', '-of', 'csv=p=0', path],
                         capture_output=True, text=True, check=True)
    return float(out.stdout.strip())


async def _synth(said, mp3):
    """Speak `said` into `mp3`; returns the sentences with their start and end in seconds."""
    import edge_tts
    try:
        talk = edge_tts.Communicate(said, VOICE, rate='-5%', boundary='SentenceBoundary')
    except TypeError:
        talk = edge_tts.Communicate(said, VOICE, rate='-5%')
    bounds = []
    with open(mp3, 'wb') as f:
        async for chunk in talk.stream():
            if chunk['type'] == 'audio':
                f.write(chunk['data'])
            elif chunk['type'] == 'SentenceBoundary':
                start = chunk['offset'] / 1e7
                bounds.append({'start': start, 'end': start + chunk['duration'] / 1e7, 'text': chunk['text']})
    return bounds


def make_speech(episode, scenes):
    """One mp3 per scene (edge-tts, Tanja) and audio.json with lengths and sentence times. Re-uses files whose text did not change."""
    folder = os.path.join(episode_dir(episode), 'audio')
    os.makedirs(folder, exist_ok=True)
    index_path = os.path.join(folder, 'audio.json')
    index = json.load(open(index_path, encoding='utf-8')) if os.path.exists(index_path) else {}
    for scene in scenes:
        mp3 = os.path.join(folder, f"{scene['n']:02d}.mp3")
        said = spoken(scene['text'])
        entry = index.get(str(scene['n']))
        if not (entry and entry['said'] == said and entry['voice'] == VOICE and 'bounds' in entry and os.path.exists(mp3)):
            entry = {'said': said, 'voice': VOICE, 'bounds': asyncio.run(_synth(said, mp3))}
        entry['seconds'] = duration(mp3)
        index[str(scene['n'])] = entry
        scene['mp3'] = mp3
        scene['audio_seconds'] = entry['seconds']
        scene['bounds'] = entry['bounds']
    json.dump(index, open(index_path, 'w', encoding='utf-8'), ensure_ascii=False, indent=1)
    return scenes


def ssh(command, check=True):
    """Run a command on the box (no tty, key from the user's ssh folder)."""
    result = subprocess.run(['ssh', '-i', SSH_KEY, '-o', 'IdentitiesOnly=yes', '-o', 'BatchMode=yes', '-o', 'ConnectTimeout=8',
                             f'dietpi@{BOX}', command], capture_output=True, text=True)
    if check and result.returncode != 0:
        raise SystemExit(f'ssh failed: {command}\n{result.stderr}')
    return result.stdout.strip()


def box_is_quiet():
    """True when nothing sounds: no stream open, or only a paused (corked) one."""
    out = ssh('pactl list sink-inputs | grep -c "Corked: no" || true')
    return out in ('', '0')


def ssh_script(script):
    """Run a shell script on the box (sent as bytes: no Windows line-ending changes)."""
    result = subprocess.run(['ssh', '-i', SSH_KEY, '-o', 'IdentitiesOnly=yes', '-o', 'BatchMode=yes', f'dietpi@{BOX}', 'bash -s'],
                            input=script.encode('utf-8'), capture_output=True)
    if result.returncode != 0:
        print('box script failed:', result.stderr.decode('utf-8', 'replace')[-400:])
    return result.stdout.decode('utf-8', 'replace').strip()


# after a recording: let the player drop its (paused) track, remove the demo album and its lines in the listening log
TIDY = r"""
for s in /tmp/mupibox-mpv-*.sock; do [ -S "$s" ] && python3 - "$s" <<'PY'
import socket, sys
c = socket.socket(socket.AF_UNIX); c.connect(sys.argv[1]); c.send(b'{"command":["stop"]}' + bytes([10])); c.settimeout(2); c.recv(200)
PY
done
rm -rf "/home/dietpi/MuPiBox/media/audiobook/Die kleine Eule"
cd /home/dietpi/.mupibox/data/logs
grep -v '"album":"Die Eule lernt fliegen"' play_log.jsonl > /tmp/play_log.new && cat /tmp/play_log.new > play_log.jsonl
"""


def tidy_box():
    ssh_script(TIDY)
