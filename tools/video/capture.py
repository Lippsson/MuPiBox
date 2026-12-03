"""Screen capture of a Playwright page at full device resolution.

Playwright's own video records at CSS-pixel size. A browser started with --force-device-scale-factor=N hands Chrome's screencast
frames out at N times that size, so this records the frames itself (Chrome sends one whenever the picture changes, with the
time it was made) and encodes them to a constant-frame-rate mp4 afterwards.
"""
import base64
import os
import shutil
import subprocess
import time

import common


class Capture:
    def __init__(self, context, page, folder, max_width, max_height, quality=92):
        self.folder = folder
        shutil.rmtree(folder, ignore_errors=True)
        os.makedirs(folder)
        self.frames = []         # (timestamp in seconds since the epoch, path)
        self.size = (max_width, max_height)
        self.quality = quality
        self.cdp = context.new_cdp_session(page)
        self.cdp.on('Page.screencastFrame', self._on_frame)

    def _on_frame(self, event):
        path = os.path.join(self.folder, f'{len(self.frames):06d}.jpg')
        with open(path, 'wb') as f:
            f.write(base64.b64decode(event['data']))
        self.frames.append((event['metadata']['timestamp'], path))
        self.cdp.send('Page.screencastFrameAck', {'sessionId': event['sessionId']})

    def start(self):
        self.cdp.send('Page.startScreencast', {'format': 'jpeg', 'quality': self.quality,
                                               'maxWidth': self.size[0], 'maxHeight': self.size[1]})

    def stop(self):
        self.cdp.send('Page.stopScreencast')
        self.ended = time.time()

    @property
    def first(self):
        return self.frames[0][0]

    def encode(self, out_path):
        """Constant 25 fps mp4: every frame stays until the next one arrived."""
        listing = os.path.join(self.folder, 'frames.txt')
        with open(listing, 'w', encoding='utf-8') as f:
            f.write('ffconcat version 1.0\n')
            for i, (ts, path) in enumerate(self.frames):
                nxt = self.frames[i + 1][0] if i + 1 < len(self.frames) else self.ended
                f.write(f"file '{os.path.basename(path)}'\nduration {max(nxt - ts, 0.001):.4f}\n")
            f.write(f"file '{os.path.basename(self.frames[-1][1])}'\n")
        subprocess.run([common.ffmpeg_tool('ffmpeg'), '-y', '-hide_banner', '-loglevel', 'error', '-f', 'concat', '-safe', '0',
                        '-i', listing, '-vf', 'fps=25,scale=in_range=full:out_range=tv,format=yuv420p', '-c:v', 'libx264', '-crf', '12', '-preset', 'fast', out_path],
                       check=True)
        shutil.rmtree(self.folder, ignore_errors=True)
