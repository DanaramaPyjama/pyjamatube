# PyjamaTube

An add-on for Realfin, the Jellyfin client for Android TV. Follow YouTube channels without an account, and see their newest videos in one place, newest first.

By DanaramaPyjama. Not made by or connected to YouTube or Google.

![A grid of the newest videos from followed channels](images/newest-videos.jpg)
*The newest videos from every channel you follow*

![A YouTube row on Realfin's Home, with the selected video in the background](images/home-row.jpg)
*The row on Home, shown in the [Skimpy Pyjamas](https://github.com/DanaramaPyjama/skimpy-pyjamas) skin*

## Setting it up

1. **Add it.** Settings > Add-ons > Get More Add-ons > Add from a Link, and type `DanaramaPyjama/pyjamatube`.
2. **Turn it on** in Settings > Add-ons.
3. **Open it**, choose **Search** and find a channel. It has its own tab, or a play button in the bar on Home if you use [Skimpy Pyjamas](https://github.com/DanaramaPyjama/skimpy-pyjamas).
4. **Open the channel** and press **Follow**.

You can also type a YouTube link into Search to play it.

**Searching what you follow:** on the results page, the filter button switches the same search between **All of YouTube** and **Channels I follow**. It's remembered for next time. To search one channel, open it and choose **Search**.

## What it does

- **Newest videos** from every channel you follow, in one grid.
- **A filter** for all of them, only the ones you haven't watched, or everything you've watched.
- **A YouTube row on Home** with the 20 newest you haven't watched. You can turn it off.
- **Resume and watched marks**, kept on this device. Hold OK on a video to change them.
- **More from this channel**, in a strip over the video, newest first. Press the More Videos button in the player.
- **Open it on your phone.** Press the QR Code button in the player and scan the code. It's made on your TV, so no website is told what you're watching.
- **Chapters**, in Realfin's own chapter list and seek bar, with YouTube's pictures. Not every video has them.
- **Sponsor skipping**, if you turn it on.
- **Subtitles** in English and the video's own language, when YouTube provides them.

## Settings

The cog on PyjamaTube's page has:

| Setting | Starts as |
| --- | --- |
| Highest quality, 480p to 4K | 1080p |
| HDR | Off |
| Sound: original language, or English when there's a dub | Original |
| Newest on Home | On |

In Settings > Add-ons > PyjamaTube:

- **Skip sponsors** starts off. It can skip just sponsors, or self-promotion and reminders to subscribe as well. The times come from [SponsorBlock](https://sponsor.ajay.app), where viewers send them in, so not every video has them. It's told a short code that many videos share, not which one you're watching. To see something it skipped, go back, and it won't skip it again.
- **Show messages** starts on. Turn it off to hide the short messages when a video opens or a sponsor is skipped. You'll still be told if something goes wrong.
- **Show Shorts** starts off.
- **YouTube row delay on Home** starts at 3.5 seconds. If Home opens scrolled down to the YouTube row, choose a longer delay. It takes effect the next time Realfin starts.

## What doesn't work

- Live streams.
- Private and members-only videos, and probably age-restricted ones.
- Some videos have no subtitles here, even if YouTube shows them.

YouTube doesn't officially support playing its videos this way. Changes on YouTube's side can stop it working until PyjamaTube is updated.

## Needs

A version of Realfin whose add-ons can play their own playlists (`app.play` with `playlist`). Chapters need one with `app.player.update`; without it, everything else still works. There's no helper or server to run.

---

# Buttons for your skin

Realfin's built-in player gets the More Videos and QR Code buttons by itself. You only need to add them if your skin has its own `player` window. All of these hide themselves when they don't apply.

**Home.** Opens PyjamaTube:

```xml
<control type="button" id="904">
  <visible>!String.IsEmpty(Addon.Info(pyjamatube.ready))</visible>
  <icon size="32">play</icon>
  <onclick>ActivateWindow(addon.pyjamatube)</onclick>
</control>
```

**The player: more from the same channel.** In the `player` window, with your other buttons:

```xml
<control type="button" id="611">
  <visible>!Player.IsLibraryItem + !String.IsEmpty(Addon.Info(pyjamatube.playing))</visible>
  <onclick>RunScript(pyjamatube.more)</onclick>
</control>
```

**The player: a QR code of the video.**

```xml
<control type="button" id="613">
  <visible>!Player.IsLibraryItem + !String.IsEmpty(Addon.Info(pyjamatube.qrready))</visible>
  <onclick>RunScript(pyjamatube.qr)</onclick>
</control>
```

---

## Licence

GNU AGPL v3, in [LICENSE](LICENSE). The way it asks YouTube for a video follows [AIOStreams](https://github.com/Viren070/AIOStreams), which has the same licence.

Uses SponsorBlock data licensed under [CC BY-NC-SA 4.0](https://creativecommons.org/licenses/by-nc-sa/4.0/) from <https://sponsor.ajay.app/>.
