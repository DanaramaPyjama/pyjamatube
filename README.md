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

## What it does

- **Newest videos** from every channel you follow, in one grid.
- **A YouTube row on Home** with the 20 newest you haven't watched. You can turn it off.
- **Resume and watched marks**, kept on this device. Hold OK on a video to change them.
- **More from this channel**, in a strip over the video, newest first. Press the More Videos button in the player.
- **Open it on your phone.** Press the QR Code button in the player and scan the code. It's made on your TV, so no website is told what you're watching.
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

A version of Realfin whose add-ons can play their own playlists (`app.play` with `playlist`). There's no helper or server to run.

---

# For skin makers

PyjamaTube has its own pages, so it works in any skin with no changes. These make it fit in better. [Skimpy Pyjamas](https://github.com/DanaramaPyjama/skimpy-pyjamas) is a working example of everything here.

| To | Use |
| --- | --- |
| Know that it's on | `!String.IsEmpty(Addon.Info(pyjamatube.ready))` |
| Open it | `ActivateWindow(addon.pyjamatube)` |
| Show the newest videos on a page of yours | `<content>Addon(pyjamatube.latest)</content>` |
| Check for new videos | `RunScript(pyjamatube.refresh)` |
| Know that an add-on's video is playing | `!Player.IsLibraryItem` |
| Know that it's one of PyjamaTube's | `!String.IsEmpty(Addon.Info(pyjamatube.playing))` |
| Open more from the same channel, over the video | `RunScript(pyjamatube.more)` |

## Home

A button that's only there when the add-on is on:

```xml
<control type="button" id="904">
  <visible>!String.IsEmpty(Addon.Info(pyjamatube.ready))</visible>
  <icon size="32">play</icon>
  <onclick>ActivateWindow(addon.pyjamatube)</onclick>
</control>
```

The row on Home is a normal row called `YouTube`, so your `home` window already shows it. Its titles are long and usually written on the picture too. To leave them off the cards:

```xml
<visible>!String.IsEqual(Row.Title,YouTube)</visible>
```

## Realfin's player

Videos play in Realfin's own player, with its usual controls, qualities and subtitles. Realfin's built-in player gets a More Videos button by itself. If your skin has its own `player` window, add one:

```xml
<control type="button" id="611">
  <visible>!Player.IsLibraryItem + !String.IsEmpty(Addon.Info(pyjamatube.playing))</visible>
  <onclick>RunScript(pyjamatube.more)</onclick>
</control>
```

Also hide anything that only makes sense for a title in the library, such as a cast list or an MDBList button:

```xml
<visible>Player.IsLibraryItem</visible>
```

If a button opens one of those, stop it there too:

```xml
<ondown condition="!Player.IsLibraryItem">noop</ondown>
```

## The hold-OK menu

The channels and settings menus are Realfin's own, so your `contextmenu` window draws them. `ListItem.Art(thumb)` is a channel's logo, and is empty for everything else.

## Its pages

A skin can replace any of its four pages, and the add-on doesn't need to change. Name a window `addon.pyjamatube.main`, `.results`, `.channel` or `.more`. Pages you leave alone keep the add-on's look.

[THEMING.md](pyjamatube/THEMING.md) lists what each page can show. For a finished one, see [`PyjamaTube.xml`](https://github.com/DanaramaPyjama/skimpy-pyjamas/blob/main/skimpy-pyjamas/PyjamaTube.xml) in Skimpy Pyjamas.

---

## Licence

GNU AGPL v3, in [LICENSE](LICENSE). The way it asks YouTube for a video follows [AIOStreams](https://github.com/Viren070/AIOStreams), which has the same licence.

Uses SponsorBlock data licensed under [CC BY-NC-SA 4.0](https://creativecommons.org/licenses/by-nc-sa/4.0/) from <https://sponsor.ajay.app/>.
