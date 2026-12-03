#!/usr/bin/env python3
"""Generate the demo content for the tutorial videos (invented, no third-party rights).

    tools/video/.venv/Scripts/python.exe tools/video/make_demo_assets.py

Writes tools/video/assets/: two short audio tracks (spoken text, edge-tts) and a cover picture.
Artist "Die kleine Eule", album "Die Eule lernt fliegen".
"""
import asyncio
import os

import edge_tts
from playwright.sync_api import sync_playwright

HERE = os.path.dirname(os.path.abspath(__file__))
OUT = os.path.join(HERE, 'assets')

TRACKS = [
    ('01 Die Eule im Nest.mp3',
     'Die kleine Eule saß hoch oben im Nest und schaute in den Sternenhimmel. '
     'Der Mond schien hell, und der Wind raschelte leise in den Tannen. '
     'Unten im Wald schliefen die Hasen, die Rehe und die Igel. '
     'Nur die kleine Eule war noch wach, denn heute Nacht wollte sie zum ersten Mal fliegen. '
     'Ihr Herz klopfte aufgeregt, und ihre Flügel kribbelten bis in die Federspitzen.'),
    ('02 Der erste Flügelschlag.mp3',
     'Sie breitete die Flügel aus, holte tief Luft und schlug einmal kräftig. '
     'Und schon schwebte sie über den Tannen. Hu-huu, rief sie fröhlich, ich kann fliegen! '
     'Der Mond lächelte, die Sterne funkelten, und die kleine Eule drehte eine große Runde über den ganzen Wald. '
     'Dann flog sie zurück in ihr Nest, kuschelte sich in die Federn und schlief glücklich ein.'),
]

COVER = """<!doctype html><meta charset=utf-8>
<style>
 body{margin:0;width:600px;height:600px;background:linear-gradient(#1b2a6b,#4a2f7a 70%,#e8a14a);
  display:flex;align-items:center;justify-content:center;font-family:Segoe UI,Arial,sans-serif;overflow:hidden}
 .moon{position:absolute;top:30px;right:50px;width:110px;height:110px;border-radius:50%;background:#f7f0c8;box-shadow:0 0 60px #f7f0c8aa}
 .star{position:absolute;width:6px;height:6px;border-radius:50%;background:#fff}
 .branch{position:absolute;left:0;right:0;bottom:130px;height:22px;background:#3a2412;border-radius:11px}
 .owl{position:absolute;left:215px;bottom:140px;width:170px;height:190px}
 .body{position:absolute;inset:40px 0 0 0;background:#8b5a2b;border-radius:80px 80px 60px 60px}
 .belly{position:absolute;left:35px;right:35px;bottom:12px;height:100px;background:#e9cfa0;border-radius:60px}
 .ear{position:absolute;top:10px;width:0;height:0;border-left:22px solid transparent;border-right:22px solid transparent;border-bottom:50px solid #8b5a2b}
 .eye{position:absolute;top:70px;width:52px;height:52px;border-radius:50%;background:#fff;border:5px solid #f0b429}
 .eye:after{content:"";position:absolute;left:14px;top:14px;width:20px;height:20px;border-radius:50%;background:#111}
 .beak{position:absolute;left:73px;top:120px;width:0;height:0;border-left:12px solid transparent;border-right:12px solid transparent;border-top:24px solid #f0842c}
 h1{position:absolute;top:170px;margin:0;width:100%;text-align:center;color:#fff;font-size:44px;text-shadow:0 3px 8px #0008;line-height:1.1}
 h2{position:absolute;bottom:36px;margin:0;width:100%;text-align:center;color:#fff;font-size:28px;font-weight:400;opacity:.9}
</style>
<div class=moon></div>
<div class=star style="left:60px;top:60px"></div><div class=star style="left:180px;top:120px"></div>
<div class=star style="left:330px;top:40px"></div><div class=star style="left:470px;top:150px"></div>
<div class=star style="left:540px;top:60px"></div><div class=star style="left:120px;top:200px"></div>
<h1>Die Eule<br>lernt fliegen</h1>
<div class=branch></div>
<div class=owl><div class=ear style="left:20px"></div><div class=ear style="right:20px"></div>
<div class=body></div><div class=belly></div>
<div class=eye style="left:22px"></div><div class=eye style="right:22px"></div><div class=beak></div></div>
<h2>Die kleine Eule</h2>
"""


async def speak(path, text):
    # a different voice than the narrator (Tanja) so the demo audio is easy to tell apart
    await edge_tts.Communicate(text, 'de-DE-ChristophNeural').save(path)


def main():
    os.makedirs(OUT, exist_ok=True)
    for name, text in TRACKS:
        asyncio.run(speak(os.path.join(OUT, name), text))
        print('wrote', name)
    with sync_playwright() as p:
        browser = p.chromium.launch()
        page = browser.new_page(viewport={'width': 600, 'height': 600})
        page.set_content(COVER)
        page.screenshot(path=os.path.join(OUT, 'cover.jpg'), type='jpeg', quality=90)
        browser.close()
    print('wrote cover.jpg')


if __name__ == '__main__':
    main()
