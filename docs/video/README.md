# MuPiBox video tutorials

Working folder for the tutorial series. One folder or file per episode, scripts first, recordings later.

## Decisions (2026-12-03)

| Topic | Decision |
| --- | --- |
| Audience | Parents without technical knowledge, plus tinkerers. Explain every step; no jargon without a short explanation. |
| Language | German narration, synthetic voice. English and Swedish later as subtitles only. |
| Platform | YouTube, 16:9, 1920 x 1080. |
| Content | Screen only: web app and box display. No hardware footage for now. |
| Display | Shown as 800 x 480, exactly like the 5" display (`tools/screen-800x480.html`). |

## Picture layout (1920 x 1080)

- Left: box display, 800 x 480 scaled 1.6x = 1280 x 768.
- Right: web app in a phone-sized window (390 x 844 scaled to about 1.1x).
- Below the display: a subtitle bar for the narration (burned in as a fallback, SRT file as the real subtitles).
- Click and tap marks (a ring) are drawn into the recording so viewers see where to tap.

## Rules for every episode

1. **Demo data only.** No real Spotify account, Wi-Fi password, NAS address or real album covers. Demo audio and covers are generated.
2. **Fresh state.** Each recording starts from a known box state (script resets the demo content afterwards).
3. **Short.** 3 to 6 minutes, one topic. No menu tour; one goal per episode.
4. **Narration without menu details that change.** Say what to do and why; the on-screen marks show where.
5. **Idle check on a real box before recording** (nothing playing).

## Episode file format

Each episode is one Markdown file `folge-NN-name.md` with: goal, prerequisites, and a scene table (picture source, action, narration, duration). Narration text is the single source for the synthetic voice and the subtitles.

## Series outline

1. Getting started: what is the box, first start, WLAN, app, display basics
2. Adding content: own files, Spotify, podcasts and radio, NAS, TIDAL, cover, manage
3. All settings: themes, parents area, users, network, photos, hardware
4. Extensions: weather, NFC, others
5. Short help clips: no sound, app not reachable, Spotify problems

Pilot: [folge-01-hoerspiel-hochladen.md](folge-01-hoerspiel-hochladen.md)
