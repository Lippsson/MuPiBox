#!/usr/bin/env python3
"""List the ElevenLabs voices you can use and make a German test clip of each one you name.

    tools/video/.venv/Scripts/python.exe tools/video/voices.py                 # list
    tools/video/.venv/Scripts/python.exe tools/video/voices.py ID [ID ...]     # test clips in tools/video/build/voice-tests/
    echo ID > tools/video/elevenlabs.voice                                    # choose the voice for the episodes
"""
import os
import sys

import common

TEXT = ('Du hast eine Mupi-Box und möchtest ein eigenes Hörspiel darauf hören? Das geht in wenigen Minuten, '
        'und du brauchst dafür kein Technikwissen. Ich zeige dir, wie.')

if not common.eleven_key():
    raise SystemExit(f'No key: put the ElevenLabs API key into {common.KEY_FILE}')
if len(sys.argv) == 1:
    for v in common.eleven_request('/v1/voices')['voices']:
        labels = v.get('labels') or {}
        print(f"{v['voice_id']}  {v['name']:<22} {v.get('category', ''):<12} {labels.get('gender', '')}, {labels.get('age', '')}, {labels.get('accent', '')}, {labels.get('descriptive', '')}")
else:
    out = os.path.join(common.BUILD, 'voice-tests')
    os.makedirs(out, exist_ok=True)
    for vid in sys.argv[1:]:
        path = os.path.join(out, f'{vid}.mp3')
        common._synth_eleven(TEXT, path, vid)
        print('wrote', path)
