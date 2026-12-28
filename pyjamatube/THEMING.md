# Theming PyjamaTube

The whole look is in three files:

| File | What it holds |
| --- | --- |
| `PyjamaTube.xml` | The cards and the layout of every page |
| `colors.xml` | The colours |
| `fonts.xml` | The text sizes |

It's written like a Realfin skin. To make a style, change those files and copy them over the ones in the `pyjamatube` folder. Leave `main.xml`, `results.xml`, `channel.xml`, `more.xml` and `qr.xml` alone: they only open the pages. An update to PyjamaTube replaces these files, so keep a copy of yours.

**Tiles.** `VideoCard` is one video, 570 x 321, and three fit across. To change the size, change it in `VideoCard`, then set `width` in each page's `<itemlayout>` to the tile plus the gap.

## Pieces that have to stay

`Backdrop`, `MainPage`, `ResultsPage`, `ChannelPage`, `MoreShade`, `MorePage` and `QrPage` must keep their names. `MainPage` needs a list with id `41`, `MorePage` a list with id `51`, `QrPage` a button with id `61`, and `ResultsPage` and `ChannelPage` a button with id `11`, because that's where each page starts.

## What each page can show

| Page | Lists | Text |
| --- | --- | --- |
| `MainPage` | `Addon(latest)`, `Addon(channels)` | `status`, `any`, `hasfollowed` |
| `ResultsPage` | `Addon(foundchannels)`, `Addon(foundvideos)` | `query`, `resultsnote`, `haschannels`, `hasvideos` |
| `ChannelPage` | `Addon(channelvideos)` | `channel`, `followtext`, `following`, `channelnote`, `haschannelvideos` |
| `MorePage`, over a video | `Addon(more)` | `morename`, `morenote`, `hasmore` |
| `QrPage`, over a video | None | `qrlink` |

Text is `$INFO[Addon.Info(status)]`. The ones starting with `has`, and `any` and `following`, are empty for no.

The highlighted video is `Container(41).ListItem`, which is how the title at the top works.

On a video: `ListItem.Title`, `.Label2` (channel, or age on a channel's page), `.Plot` (channel, age and length), `.Meta` (length), `.Badge` (`watched` or empty), `.Art(thumb)`, `.IsResumable`, and a `progress` control. On a channel: `.Title`, `.Label2` (search only) and `.Art(thumb)`.

Buttons can run `RunScript(search)`, `RunScript(channels)`, `RunScript(settings)` and, on a channel's page, `RunScript(follow)`.

## In a skin

A skin can replace any of the five pages with its own. Name the window after the page, and put `pyjamatube.` in front of every list, text and script:

| Page | Window |
| --- | --- |
| Newest videos | `<window name="addon.pyjamatube.main">` |
| Search results | `<window name="addon.pyjamatube.results">` |
| One channel | `<window name="addon.pyjamatube.channel">` |
| More from this channel | `<window name="addon.pyjamatube.more">` |
| QR code of the video | `<window name="addon.pyjamatube.qr">` |

So `Addon(latest)` becomes `Addon(pyjamatube.latest)`, `Addon.Info(status)` becomes `Addon.Info(pyjamatube.status)`, and `RunScript(search)` becomes `RunScript(pyjamatube.search)`. An update to PyjamaTube doesn't touch a skin's own pages.

The channels and settings menus are Realfin's own, so the skin's `contextmenu` draws them. `ListItem.Art(thumb)` is a channel's logo.

The same lists and scripts work on the skin's other pages too:

| To | Use |
| --- | --- |
| Show the latest videos | `<content>Addon(pyjamatube.latest)</content>` |
| Check for new videos | `RunScript(pyjamatube.refresh)` |
| Open PyjamaTube | `ActivateWindow(addon.pyjamatube)` |
| Show the video's QR code | `RunScript(pyjamatube.qr)`, when `Addon.Info(pyjamatube.qrready)` isn't empty |
| Know that it's on | `!String.IsEmpty(Addon.Info(pyjamatube.ready))` |
| Know that an add-on's video is playing | `!Player.IsLibraryItem` |
