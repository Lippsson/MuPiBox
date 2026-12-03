#!/usr/bin/env python3
"""Put an episode together: layout, cards, speech, subtitles -> one 1920 x 1080 mp4 plus an srt file.

    tools/video/.venv/Scripts/python.exe tools/video/compose.py folge01

Needs build/<episode>/{phone,display}.mp4 and timeline.json from the recording script.
"""
import json
import os
import re
import shutil
import subprocess
import sys

from playwright.sync_api import sync_playwright

import common

W, H = 1920, 1080
DISPLAY_POS = (60, 130)          # the display picture is 1280 x 768
PHONE_H = 940
PHONE_POS = None                 # set from the scaled width below
LEAD = 0.5                       # seconds before scene 1
TAIL = 1.2

EPISODES = {
    'folge01': {
        'script': 'folge-01-hoerspiel-hochladen.md',
        'number': 'Folge 1',
        'title': 'Ein Hörspiel auf die Box laden',
        'subtitle': 'Anleitung für Eltern und Bastler',
        'tip_scene': 13,
        'end_scene': 14,
        'tip_title': 'So sortiert die Box deine Hörspiele',
        'tree': [(0, 'Hörspiele'), (1, 'Die kleine Eule'), (2, 'Die Eule lernt fliegen'), (3, '01 Die Eule im Nest.mp3'),
                 (3, '02 Der erste Flügelschlag.mp3'), (3, 'cover.jpg')],
        'tip_hint': 'Interpret › Album › Titel: immer gleich geschrieben, dann bleibt alles ordentlich.',
        'chapters': {1: 'Einleitung', 2: 'Was du brauchst', 3: 'Hörspiel hochladen', 11: 'Auf dem Display abspielen', 13: 'Tipp: so sortiert die Box'},
        'description': 'Du möchtest ein eigenes Hörspiel auf deine MuPiBox laden? In dieser Folge zeige ich Schritt für Schritt, wie du Dateien '
                       'vom Handy über die App auf die Box bringst und am Display abspielst. Kein Technikwissen nötig.',
        'end_title': 'Nächste Folge',
        'end_text': 'Viele Hörspiele auf einmal über das Heimnetz kopieren',
    },
}

CSS = """
*{box-sizing:border-box} body{margin:0;font-family:'Segoe UI',Arial,sans-serif;color:#fff}
.bg{width:1920px;height:1080px;background:radial-gradient(circle at 25% 20%,#1e2f55,#0d1424 65%);position:relative;overflow:hidden}
.bezel{position:absolute;background:#05070b;border:3px solid #2b3550;box-shadow:0 18px 50px #0009}
.label{position:absolute;font-size:30px;font-weight:600;color:#9fb4e6;letter-spacing:.5px}
.card{width:1920px;height:1080px;background:radial-gradient(circle at 30% 25%,#27407a,#0d1424 70%);display:flex;flex-direction:column;align-items:center;justify-content:center;text-align:center}
.card .no{font-size:42px;color:#7cc4ff;letter-spacing:6px;text-transform:uppercase;margin-bottom:28px}
.card h1{font-size:104px;line-height:1.08;margin:0 120px 34px;font-weight:700}
.card .sub{font-size:44px;color:#c7d3f0}
.card .brand{position:absolute;top:60px;left:80px;font-size:54px;font-weight:700}
.card .brand b{color:#ff5a7a}
.tip{width:1280px;height:768px;background:rgba(10,15,28,.97);padding:60px 80px;border-radius:6px}
.tip h2{font-size:54px;margin:0 0 36px;color:#7cc4ff}
.tip .row{font-size:46px;line-height:1.5;white-space:nowrap}
.tip .row span.i{display:inline-block;width:70px}
.tip .hint{position:absolute;bottom:52px;left:80px;right:80px;font-size:34px;color:#c7d3f0}
"""


def html(body, extra=''):
    return f"<!doctype html><meta charset=utf-8><style>{CSS}{extra}</style>{body}"


def make_cards(cfg, phone_w, out):
    cards = {}
    px = W - 70 - phone_w
    bg = html(f"""<div class=bg>
      <div class=label style="left:46px;top:58px">Das Display der MuPiBox</div>
      <div class=bezel style="left:{DISPLAY_POS[0]-14}px;top:{DISPLAY_POS[1]-14}px;width:{1280+28}px;height:{768+28}px;border-radius:22px"></div>
      <div class=bezel style="left:{px-14}px;top:{(H-PHONE_H)//2-14}px;width:{phone_w+28}px;height:{PHONE_H+28}px;border-radius:38px"></div>
    </div>""")
    cards['bg'] = (bg, W, H)
    cards['title'] = (html(f"""<div class=card><div class=brand>Mu<b>Pi</b>Box</div><div class=no>{cfg['number']}</div>
      <h1>{cfg['title']}</h1><div class=sub>{cfg['subtitle']}</div></div>"""), W, H)
    rows = ''.join(f"<div class=row style='padding-left:{lvl*60}px'><span class=i>{'📁' if not t.endswith(('.mp3', '.jpg')) else ('🎵' if t.endswith('.mp3') else '🖼️')}</span>{t}</div>"
                   for lvl, t in cfg['tree'])
    cards['tip'] = (html(f"<div class=tip><h2>{cfg['tip_title']}</h2>{rows}<div class=hint>{cfg['tip_hint']}</div></div>"), 1280, 768)
    cards['end'] = (html(f"""<div class=card><div class=brand>Mu<b>Pi</b>Box</div><div class=no>{cfg['end_title']}</div>
      <h1>{cfg['end_text']}</h1><div class=sub>Danke fürs Zuschauen</div></div>"""), W, H)
    with sync_playwright() as p:
        browser = p.chromium.launch()
        for name, (page_html, w, h) in cards.items():
            page = browser.new_page(viewport={'width': w, 'height': h})
            page.set_content(page_html)
            page.wait_for_timeout(300)
            page.screenshot(path=os.path.join(out, f'card-{name}.png'))
            page.close()
        browser.close()


def ts(seconds, sep=','):
    ms = round(seconds * 1000)
    return f"{ms // 3600000:02d}:{ms // 60000 % 60:02d}:{ms // 1000 % 60:02d}{sep}{ms % 1000:03d}"


def cues(scenes, starts):
    """[(start, end, text)] one cue per sentence; times from the voice when the sentence count matches, else proportional."""
    result = []
    for scene in scenes:
        sentences = re.split(r'(?<=[.!?])\s+', scene['text'].strip())
        t0 = starts[scene['n']]
        bounds = scene['bounds']
        if len(bounds) == len(sentences):
            spans = [(b['start'], b['end']) for b in bounds]
        else:
            total = sum(len(s) for s in sentences)
            spans, at = [], 0.0
            for s in sentences:
                length = scene['audio_seconds'] * len(s) / total
                spans.append((at, at + length))
                at += length
        for text, (a, b) in zip(sentences, spans):
            result.append((t0 + a, t0 + max(b, a + 0.8), text))
    # a cue stays until the next begins, so the picture never flickers between sentences
    for i in range(len(result) - 1):
        if result[i + 1][0] - result[i][1] < 0.6:
            result[i] = (result[i][0], result[i + 1][0] - 0.02, result[i][2])
    return result


def write_subtitles(cues_, out):
    with open(os.path.join(out, 'subtitles.srt'), 'w', encoding='utf-8') as f:
        for i, (a, b, text) in enumerate(cues_, 1):
            f.write(f"{i}\n{ts(a)} --> {ts(b)}\n{text}\n\n")
    ass = ["[Script Info]", "ScriptType: v4.00+", f"PlayResX: {W}", f"PlayResY: {H}", "WrapStyle: 0", "",
           "[V4+ Styles]",
           "Format: Name,Fontname,Fontsize,PrimaryColour,SecondaryColour,OutlineColour,BackColour,Bold,Italic,Underline,StrikeOut,ScaleX,ScaleY,Spacing,Angle,BorderStyle,Outline,Shadow,Alignment,MarginL,MarginR,MarginV,Encoding",
           # under the display: 60 px left, 580 px right (the phone), centred
           "Style: Default,Segoe UI Semibold,38,&H00FFFFFF,&H000000FF,&H00101010,&H80000000,0,0,0,0,100,100,0,0,1,3,1,2,70,590,52,1",
           "", "[Events]", "Format: Layer,Start,End,Style,Name,MarginL,MarginR,MarginV,Effect,Text"]
    for a, b, text in cues_:
        ass.append(f"Dialogue: 0,{ts(a, '.')[1:-1]},{ts(b, '.')[1:-1]},Default,,0,0,0,,{text}")
    open(os.path.join(out, 'subtitles.ass'), 'w', encoding='utf-8').write('\n'.join(ass) + '\n')


def run(episode):
    cfg = EPISODES[episode]
    out = common.episode_dir(episode)
    scenes = common.make_speech(episode, common.read_scenes(cfg['script']))
    timeline = json.load(open(os.path.join(out, 'timeline.json')))
    by_n = {s['n']: s for s in timeline['scenes']}
    starts = {n: by_n[n]['start'] + LEAD for n in by_n}
    ends = {n: by_n[n]['end'] + LEAD for n in by_n}
    total = ends[max(ends)] + TAIL

    phone_w = round(780 * PHONE_H / 1688)
    phone_w += phone_w % 2
    make_cards(cfg, phone_w, out)
    write_subtitles(cues(scenes, starts), out)

    ffmpeg = common.ffmpeg_tool('ffmpeg')
    inputs = ['-loop', '1', '-framerate', '25', '-i', 'card-bg.png',
              '-i', 'phone.mp4', '-i', 'display.mp4',
              '-loop', '1', '-framerate', '25', '-i', 'card-title.png',
              '-loop', '1', '-framerate', '25', '-i', 'card-tip.png',
              '-loop', '1', '-framerate', '25', '-i', 'card-end.png']
    for scene in scenes:
        inputs += ['-i', os.path.join('audio', f"{scene['n']:02d}.mp3")]

    px = W - 70 - phone_w
    py = (H - PHONE_H) // 2
    ptrim = timeline['phone_offset'] - LEAD
    dtrim = timeline['display_offset'] - LEAD
    tip, end = cfg['tip_scene'], cfg['end_scene']
    tip_a, tip_b = starts[tip] + 0.4, ends[tip] - 0.3
    end_a = starts[end] + 3.2
    parts = [
        f"[1:v]trim=start={ptrim:.3f}:duration={total:.3f},setpts=PTS-STARTPTS,scale={phone_w}:{PHONE_H}:flags=lanczos,fps=25[ph]",
        f"[2:v]trim=start={dtrim:.3f}:duration={total:.3f},setpts=PTS-STARTPTS,scale=1280:768:flags=lanczos,fps=25[dp]",
        f"[0:v][dp]overlay={DISPLAY_POS[0]}:{DISPLAY_POS[1]}:shortest=0[v1]",
        f"[v1][ph]overlay={px}:{py}[v2]",
        f"[3:v]format=rgba,fade=in:st=0:d=0.01:alpha=1,fade=out:st=4.2:d=0.6:alpha=1[title]",
        f"[4:v]format=rgba,fade=in:st=0:d=0.4:alpha=1,fade=out:st={tip_b - tip_a - 0.4:.2f}:d=0.4:alpha=1,setpts=PTS+{tip_a:.2f}/TB[tip]",
        f"[5:v]format=rgba,fade=in:st=0:d=0.8:alpha=1,setpts=PTS+{end_a:.2f}/TB[endc]",
        f"[v2][title]overlay=0:0:enable='between(t,0,4.8)':eof_action=pass[v3]",
        f"[v3][tip]overlay={DISPLAY_POS[0]}:{DISPLAY_POS[1]}:enable='between(t,{tip_a:.2f},{tip_b:.2f})':eof_action=pass[v4]",
        f"[v4][endc]overlay=0:0:enable='gte(t,{end_a:.2f})':eof_action=pass[v5]",
        # (a drive-relative fonts folder: no colon to escape)
        "[v5]ass=subtitles.ass:fontsdir=/Windows/Fonts,scale=in_range=full:out_range=tv,format=yuv420p[vout]",
    ]
    audio_labels = []
    for i, scene in enumerate(scenes):
        ms = round(starts[scene['n']] * 1000)
        parts.append(f"[{6 + i}:a]adelay={ms}|{ms},aresample=48000[a{i}]")
        audio_labels.append(f"[a{i}]")
    parts.append(f"{''.join(audio_labels)}amix=inputs={len(scenes)}:normalize=0,loudnorm=I=-16:TP=-1.5:LRA=11,apad=whole_dur={total:.2f}[aout]")
    with open(os.path.join(out, 'filters.txt'), 'w', encoding='utf-8') as f:
        f.write(';\n'.join(parts))

    result = os.path.join(out, f'{episode}.mp4')
    cmd = [ffmpeg, '-y', '-hide_banner', '-loglevel', 'warning', *inputs, '-/filter_complex', 'filters.txt',
           '-map', '[vout]', '-map', '[aout]', '-t', f'{total:.2f}', '-c:v', 'libx264', '-crf', '18', '-preset', 'medium',
           '-c:a', 'aac', '-b:a', '192k', '-ar', '48000', '-ac', '2', '-movflags', '+faststart', os.path.basename(result)]
    subprocess.run(cmd, cwd=out, check=True)
    print('wrote', result, f'({total:.0f} s)')
    # YouTube: description with chapters, and the title card as thumbnail
    def mmss(sec):
        return f"{int(sec) // 60}:{int(sec) % 60:02d}"
    lines = [f"{cfg['number']}: {cfg['title']}", '', cfg['description'], '', 'Kapitel:']
    for n, name in sorted(cfg['chapters'].items()):
        lines.append(f"{mmss(0 if n == 1 else starts[n])} {name}")
    with open(os.path.join(out, 'youtube.txt'), 'w', encoding='utf-8') as f:
        f.write(chr(10).join(lines) + chr(10))
    shutil.copy(os.path.join(out, 'card-title.png'), os.path.join(out, 'thumbnail.png'))
    print(chr(10).join(lines))


if __name__ == '__main__':
    run(sys.argv[1] if len(sys.argv) > 1 else 'folge01')
