# Podcasts and radio

Both land in the category **Radio & podcasts** (or another one, if you choose so when adding).

## Podcasts

There are three ways to add a podcast:

- **Search podcasts** (**Library › Search podcasts**): enter a search term, pick the podcast from the hits.
- **Paste link** with the type **Podcast (RSS)**: you enter the podcast's RSS address.
- **Spotify**: podcasts that exist on Spotify can be added like any Spotify content ([Spotify](spotify.md)).

When opened, the box shows the **episode list**, newest episode first.

### Which episodes go on the box

When adding and editing you choose under **Which episodes on the box**: all, the newest or the first (oldest) N episodes, or an **own range**. The own range counts by date from the newest episode: **0 is the newest**, so 0 to 9 are the ten newest. When a new episode comes out, the range moves along with it. The preview below shows which episodes go on the box. A range saved before version 5.0.12 still counts from the oldest and is listed as **Range as before** until you choose something else.

### Saving episodes on the box (listening without internet)

The box can download podcast episodes to the SD card. They then play without internet too, for example in the car or on holiday.

**The newest episodes automatically:** choose how many under **Save on the box (listen without internet)**, when adding the podcast or later in its window in the **Library**.

| Choice | What the box saves |
| --- | --- |
| **Off** | no episodes automatically |
| **The newest episode**, **The 3 newest episodes** … **The 50 newest episodes** | that many of the newest episodes. New ones come by themselves, older ones go again |
| **All episodes** | all episodes, until the SD card is almost full |

If you narrowed the podcast down under **Which episodes on the box**, only those episodes count; the last choice is then called **All the chosen episodes**. Below the setting you see how many episodes are saved and how much space they take.

**Single episodes:** open the podcast under **Listen** and tap the save symbol next to the episode. A tick shows that it is saved; another tap deletes it from the box. An episode saved this way does not go when newer ones come.

Good to know:

- The files lie in the library under **other**, in a folder named after the podcast.
- The box always leaves 1 GB free on the SD card. If there is not enough room, it says **Not enough space on the SD card**.
- If you remove the podcast from the library, its saved episodes are deleted too.
- Podcasts from **Spotify** cannot be saved on the box.
- From the **ARD Audiothek** only episodes the ARD releases for download can be saved. The others have a lock and play only with internet. If the ARD takes an episode out of its offer, it is deleted from the box too.

### Listening progress and new episodes

For every episode the box remembers where it stopped and can mark new episodes. A dot on the podcast and on the episode shows what is new. A bar shows how far episodes that were started have been heard, a tick marks those heard to the end. All rules are on [Continue and “Now playing”](../bedienung/fortsetzen.md).

> [!NOTE]
> If the box cannot read a podcast's feed, the app says why instead of just showing “No episodes found”: server not found, reachable over IPv6 only (the box has no IPv6), not reachable, and the like.

## Radio

Radio stations come onto the box as a **stream address**:

- **Search radio stations** (**Library › Search radio stations**): enter a search term, pick the station.
- **Paste link** with the type **Radio stream**: you enter the address of the stream. It can also be a `.m3u` or `.pls` file: the box reads the stream address from it. As the **title** you enter the name of the station that appears on the display.

For radio the player shows **Live** instead of a progress bar. A radio station stops at once at the playtime limit, even if “Play track to the end” is set ([Daily limits](../spielzeit/tageslimits.md)).

> [!TIP]
> You can give a station's logo as the **cover**: enter the address of the picture when adding, or upload it ([Covers](cover.md)).
