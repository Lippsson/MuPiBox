#!/usr/bin/env python3
"""Record episode 1 ("Ein Hörspiel auf die Box laden"): the app in a phone-sized window and the box display at 800 x 480.

    tools/video/.venv/Scripts/python.exe tools/video/record_folge01.py

What it does to the box: it uploads the demo album (tools/video/assets) through the app, starts it once on the display and deletes
the album again. It refuses to start while anything plays. Everything else in the library (NAS folders,
podcasts, radio) is hidden in the browser only: the answers of the box are filtered on their way to the page, nothing on the
box is touched.

Output: tools/video/build/folge01/{phone,display}.mp4 and timeline.json (start of every scene on each video).
"""
import glob
import json
import os
import shutil
import sys
import time

from playwright.sync_api import sync_playwright

import capture
import common

EPISODE = 'folge01'
SCRIPT = 'folge-01-hoerspiel-hochladen.md'
ALBUM_DIR = '/home/dietpi/MuPiBox/media/audiobook/Die kleine Eule'
PHONE = {'width': 390, 'height': 844, 'scale': 2}
DISPLAY = {'width': 800, 'height': 480, 'scale': 1.6}
GAP = 0.7           # silence after the narration of a scene
COVER_AT = (400, 240)   # the cover on the display (CSS pixels)
PAUSE_AT = (580, 247)   # the pause button of the player

# a ring where a finger would tap, and a dot for the pointer; both are drawn into the page so they show in the recording
MARKS_JS = """
(() => {
  const css = `#__dot{position:fixed;z-index:2147483647;width:26px;height:26px;margin:-13px 0 0 -13px;border-radius:50%;
    background:rgba(255,255,255,.35);border:3px solid #fff;pointer-events:none;box-shadow:0 0 10px rgba(0,0,0,.6);display:none}
    .__ring{position:fixed;z-index:2147483646;width:26px;height:26px;margin:-13px 0 0 -13px;border-radius:50%;
    border:5px solid #ffc933;pointer-events:none;animation:__r .75s ease-out forwards}
    @keyframes __r{from{transform:scale(.7);opacity:1}to{transform:scale(3.4);opacity:0}}
    .__hl{box-shadow:0 0 0 4px #ffc933,0 0 18px 6px rgba(255,201,51,.7)!important;border-radius:12px;animation:__p 1s ease-in-out infinite alternate}
    @keyframes __p{from{box-shadow:0 0 0 3px #ffc933,0 0 8px 2px rgba(255,201,51,.5)}to{box-shadow:0 0 0 5px #ffc933,0 0 24px 8px rgba(255,201,51,.8)}}`;
  const start = () => {
    if (document.getElementById('__marks')) return;
    const style = document.createElement('style'); style.id = '__marks'; style.textContent = css;
    const dot = document.createElement('div'); dot.id = '__dot';
    document.documentElement.append(style, dot);
    addEventListener('mousemove', e => { dot.style.display = 'block'; dot.style.left = e.clientX + 'px'; dot.style.top = e.clientY + 'px'; }, true);
    addEventListener('mousedown', e => {
      const ring = document.createElement('div'); ring.className = '__ring';
      ring.style.left = e.clientX + 'px'; ring.style.top = e.clientY + 'px';
      document.documentElement.append(ring); setTimeout(() => ring.remove(), 900);
    }, true);
  };
  if (document.documentElement) start(); else addEventListener('DOMContentLoaded', start);
  new MutationObserver(start).observe(document, {childList: true});
})();
"""


class Actor:
    """Moves a visible pointer and taps, like a person would."""

    def __init__(self, page):
        self.page = page
        self.page.mouse.move(40, 40)

    def point_of(self, target):
        if isinstance(target, tuple):
            return target
        box = target.bounding_box()
        return box['x'] + box['width'] / 2, box['y'] + box['height'] / 2

    def tap(self, target, pause=0.4):
        x, y = self.point_of(target)
        self.page.mouse.move(x, y, steps=22)
        self.page.wait_for_timeout(int(pause * 1000))
        self.page.mouse.down()
        self.page.wait_for_timeout(90)
        self.page.mouse.up()

    def reveal(self, locator, block='center'):
        locator.evaluate(f"e => e.scrollIntoView({{behavior: 'smooth', block: '{block}'}})")
        self.page.wait_for_timeout(1100)


def idle_or_exit():
    if not common.box_is_quiet():
        raise SystemExit('The box is playing something - not recording. Try again when it is quiet.')


def reset_album():
    common.ssh(f'rm -rf "{ALBUM_DIR}"')


def wait_for(page, predicate_js, seconds):
    try:
        page.wait_for_function(predicate_js, timeout=int(seconds * 1000))
        return True
    except Exception:
        return False


def run():
    scenes = common.make_speech(EPISODE, common.read_scenes(SCRIPT))
    out = common.episode_dir(EPISODE)
    for old in glob.glob(os.path.join(out, 'video-*')):
        shutil.rmtree(old, ignore_errors=True)
    tracks = sorted(glob.glob(os.path.join(common.ASSETS, '*.mp3')))
    cover = os.path.join(common.ASSETS, 'cover.jpg')
    if len(tracks) < 2 or not os.path.exists(cover):
        raise SystemExit('demo assets missing: run tools/video/make_demo_assets.py')

    idle_or_exit()
    common.tidy_box()

    timeline = {'scenes': []}
    with sync_playwright() as p:
        # one browser per device scale: with --force-device-scale-factor Chrome's screencast frames come out in full resolution
        browsers = {scale: p.chromium.launch(args=[f'--force-device-scale-factor={scale}']) for scale in (PHONE['scale'], DISPLAY['scale'])}

        def context(size):
            ctx = browsers[size['scale']].new_context(
                viewport={'width': size['width'], 'height': size['height']}, device_scale_factor=size['scale'], locale='de-DE')
            ctx.add_init_script(MARKS_JS)
            # hide the real library: nothing of the owner's NAS, podcasts or radio ends up in a public video
            ctx.route('**/api/data', lambda r: r.fulfill(json=[]))
            ctx.route('**/api/nas/artists*', lambda r: r.fulfill(json=[]))
            return ctx

        phone_ctx = context(PHONE)
        phone = phone_ctx.new_page()
        display_ctx = context(DISPLAY)
        disp = display_ctx.new_page()
        cap_phone = capture.Capture(phone_ctx, phone, os.path.join(out, 'frames-phone'),
                                    round(PHONE['width'] * PHONE['scale']), round(PHONE['height'] * PHONE['scale']))
        cap_display = capture.Capture(display_ctx, disp, os.path.join(out, 'frames-display'),
                                      round(DISPLAY['width'] * DISPLAY['scale']), round(DISPLAY['height'] * DISPLAY['scale']))

        finger = Actor(phone)
        hand = Actor(disp)

        phone.goto(common.BASE + '/app/')
        phone.wait_for_timeout(800)
        if phone.locator('button[type=submit]').count():       # the welcome page
            phone.locator('button[type=submit]').first.click()
        phone.wait_for_timeout(1500)
        disp.goto(common.DISPLAY_URL)
        disp.wait_for_timeout(3000)
        cap_phone.start()
        cap_display.start()
        phone.wait_for_timeout(600)

        def scene_1():
            pass

        def scene_2():
            pass

        def scene_3():
            finger.tap(phone.get_by_role('button', name='Bibliothek').first)
            phone.wait_for_timeout(900)

        def scene_4():
            finger.tap(phone.get_by_role('button', name='Hinzufügen').first)
            phone.wait_for_timeout(1200)
            finger.tap(phone.get_by_text('Vom Gerät hochladen').first)
            phone.wait_for_timeout(900)

        def scene_5():
            finger.tap(phone.get_by_role('button', name='Hörspiele').first)

        def scene_6():
            finger.tap(phone.locator('#u-artist'))
            phone.keyboard.type('Die kleine Eule', delay=85)
            phone.wait_for_timeout(500)
            finger.tap(phone.locator('#u-album'))
            phone.keyboard.type('Die Eule lernt fliegen', delay=85)
            phone.keyboard.press('Tab')

        def scene_7():
            button = phone.get_by_role('button', name='Titel wählen')
            finger.reveal(button)
            with phone.expect_file_chooser() as chooser:
                finger.tap(button)
            chooser.value.set_files(tracks)
            phone.wait_for_timeout(600)

        def scene_8():
            button = phone.get_by_role('button', name='Cover wählen')
            finger.reveal(button, 'start')
            with phone.expect_file_chooser() as chooser:
                finger.tap(button)
            chooser.value.set_files(cover)
            phone.wait_for_timeout(600)

        def scene_9():
            row = phone.get_by_text('Frei auf der SD-Karte').first
            finger.reveal(row)
            row.evaluate("e => (e.parentElement || e).classList.add('__hl')")

        def scene_10():
            phone.evaluate("document.querySelectorAll('.__hl').forEach(e => e.classList.remove('__hl'))")
            button = phone.get_by_role('button', name='Hochladen')
            finger.reveal(button)
            finger.tap(button)
            phone.wait_for_timeout(1500)

        def scene_11():
            appeared = wait_for(disp, "() => [...document.images].some(i => i.src.includes('library'))", 20)
            if not appeared:
                disp.reload()
                disp.wait_for_timeout(2500)
            disp.wait_for_timeout(600)
            hand.tap(COVER_AT)
            disp.wait_for_timeout(1500)
            hand.tap(COVER_AT)
            disp.wait_for_timeout(1500)

        def scene_12():
            pass

        def scene_13():
            pass

        def scene_14():
            # the titles are long enough to run on until here: pause on the player (only when it is the page that shows)
            if '/player' in disp.url:
                hand.tap(PAUSE_AT)

        actions = {n: fn for n, fn in ((int(k.split('_')[1]), v) for k, v in list(locals().items()) if k.startswith('scene_') and callable(v))}

        t_first = None
        try:
            for scene in scenes:
                t0 = time.time()
                t_first = t_first or t0
                actions[scene['n']]()
                length = scene['audio_seconds'] + GAP
                if scene['n'] == len(scenes):
                    length += 1.5
                left = length - (time.time() - t0)
                if left > 0:
                    phone.wait_for_timeout(int(left * 1000))
                else:
                    print(f"scene {scene['n']}: action took {-left:.1f} s longer than the narration")
                timeline['scenes'].append({'n': scene['n'], 'start': t0, 'end': time.time()})
                print(f"scene {scene['n']:2d} done", flush=True)
        finally:
            cap_phone.stop()
            cap_display.stop()
            phone_ctx.close()
            display_ctx.close()
            for browser in browsers.values():
                browser.close()

    # seconds into each video where scene 1 begins, and every scene relative to scene 1
    base = timeline['scenes'][0]['start']
    timeline['phone_offset'] = base - cap_phone.first
    timeline['display_offset'] = base - cap_display.first
    for scene in timeline['scenes']:
        scene['start'] -= base
        scene['end'] -= base
    cap_phone.encode(os.path.join(out, 'phone.mp4'))
    cap_display.encode(os.path.join(out, 'display.mp4'))
    json.dump(timeline, open(os.path.join(out, 'timeline.json'), 'w'), indent=1)

    # paused, or ended by itself: tidy up the box (player, album, listening log)
    common.tidy_box()
    print('box quiet after the recording:', common.box_is_quiet())
    print('demo album gone:', common.ssh('ls /home/dietpi/MuPiBox/media/audiobook') == '')


if __name__ == '__main__':
    sys.exit(run())
