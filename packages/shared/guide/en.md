## What it is

**Skald: Foundry Audio Deck** is a sound desk for the Foundry VTT game master. The skalds were the poet-storytellers of old Scandinavia: they sang of great deeds, and Skald runs the sound of yours. It is an app on the GM's computer plus a module for Foundry. You run the sound like a DJ: two decks with smooth transitions, playlists, ambience layers, one-shot sounds and big pad buttons. The players hear it all right in Foundry, each with their own volume sliders.

You can run the console from the app window, from a browser on this computer or from a phone on the same Wi-Fi network.

## How it works

1. The app finds the music in your folders. It never changes the files themselves.
2. Each track is converted once into a light format with even loudness and goes into Foundry, into the `skald-cache` folder. Foundry serves it to the players from there.
3. The module in the GM's Foundry window keeps in touch with the app. It takes the console's commands and passes them to every player, so the sound starts for everyone at the same moment.

How tracks get into Foundry depends on where it runs:

- **Foundry on this computer**: the app puts tracks straight into its **Data** folder. This is the fastest option.
- **Foundry on a server or The Forge**: the app prepares tracks locally, and the module on the GM's side uploads them to Foundry as ordinary file uploads. The first upload of a large library takes a while; after that only new tracks go up. Tracks from playlists and pads are uploaded first.

> The app and the GM's Foundry window must be open on the same computer: the module talks to the app through this computer.

## First start

1. Install and start the app. The setup wizard asks for your music folder and where Foundry runs.
2. **Foundry on this computer:** the wizard finds its Data folder by itself. If it doesn't, point to it: it is the folder that holds `modules`, `systems` and `worlds`.
3. **Foundry on a server or The Forge:** enter the address you open Foundry at, for example `https://vtt.example.com`. That is how the app recognizes the Foundry page and lets it connect to the console.
4. Wait while the tracks are prepared. The progress shows in the console's header. You can use the console right away; tracks that aren't ready simply don't play yet.
5. Install the **Skald** module in Foundry and enable it in your world (Manage Modules).
6. Open the world as the GM in a browser on this computer. The module connects by itself, and a green badge with the world's name appears in the console's header. If Foundry runs on a server, the module starts uploading tracks to it right away.

## Library

- **Albums and folders.** "Albums" shows each folder of tracks as its own tile, with the discs of one album ("Disc 1", "CD 2") kept together. "Tree" shows the folders as they are on disk.
- **The track type** decides how it plays: **Music** goes through the decks, **Ambience** loops as a layer, **Sound** plays once. Short files count as sounds from the start. Change the type in the track's properties or with a right click.
- **Tags** help you search and build "random track by tag" pads. The "Select" button marks many tracks at once, to give them a tag or a type or to add them to a playlist.
- **The headphones** on a track play it for you alone. That sound never reaches Foundry.
- **Track properties** (click a track): the title and other details, its loudness relative to the rest, the point it starts playing from, and its cues.
- You can drag tracks with the mouse onto the decks, into playlists and onto pads.
- The small library next to the pads and playlists opens the same menu with a right click.

## Decks and transitions

Music plays on two decks, **A** and **B**. While one is playing, you load the next track onto the other. The button at the bottom of the left column makes a **transition** from one deck to the other.

Kinds of transition:

- **Crossfade**: one piece of music fades out while the other fades in. Lasts 2 to 8 seconds.
- **Filter**: the outgoing music loses its high end and dies away, the new one comes in clean.
- **Cut**: a hard switch: the old music stops and the new one starts at once. You can pick a **stinger**, a short sound at the seam such as a hit or a gong.

The **crossfader**, the slider between A and B, can also be moved by hand.

On a deck's card:

- **The waveform.** A click on it moves playback to that spot. Drag across it with the mouse and that stretch will repeat.
- **Cues 1–4.** An empty cue remembers the current spot; a set one jumps to it. A right click clears a cue. For fine editing, use the pencil button.
- **A loop of 8, 16 or 32 seconds** repeats a stretch from the current spot, and the loop's ends are blended smoothly. Press again to release the loop and the track plays on.
- Buttons: play or pause, stop, loop the track, unload the track; the slider is the deck's volume.

**GM voice** lowers the music and ambience while you talk, and brings the volume back when you release the button.

## Playlists

A playlist puts tracks onto the decks in turn by itself, and every change of track is a real transition.

- **Manual**: a track loops until you press "Next" or the transition button.
- **Automix**: each track plays once, and the next one comes in a few seconds before the end.
- You can also shuffle the tracks, repeat the playlist and choose its own kind of transition.

If you load another track onto a deck or press a music pad, the playlist lets go of the decks but remembers its place. The "Resume" button brings it back.

Playlists are made in the "Playlists" tab on the right. Add tracks with the "+ Add tracks" button, by dragging them from the library or with a right click on a track.

- **Folders.** Playlists go into folders, and folders into one another, up to three levels deep. The list shows as rows, where folders fold, or as tiles: a folder opens to show its folders and playlists. Drag a playlist or a folder onto another folder. To move it one level up, drag it onto "No folder", onto the back button or onto a step of the path above the open folder. Deleting a folder deletes nothing in it: everything moves to where the folder was.
- **From Foundry.** The "From Foundry" button brings over the playlists of the open world. Skald looks for their sounds in the library and shows how many it found. Foundry's folders become Skald folders, and the mode, shuffle and transition length follow the playlist's settings. Nothing changes in Foundry itself. If Foundry runs on this computer and some sounds lie in its folders outside the library, the window offers to add those folders to the library.
- **A right click** on a playlist: play through the decks, name, mode, folder, copy, a pad from it, delete. On a folder: a new playlist or folder inside, name, where to put it, delete. On a track in a playlist: play the playlist from this track, listen yourself, move it, take it out.

## Ambience and sounds

- **Ambience** is background layers: rain, a tavern, a forest. Up to six layers play at once, each with its own volume.
- **A sound** plays once: a door, thunder, a bell. A sound can be allowed to lower the music and ambience while it plays.
- **Three sliders** set the overall volume of music, ambience and sounds for every player.
- **Fade out** brings everything down over 2.5 seconds. **Panic stop** means silence at once.
- **A right click** on a layer: remove it, pick its volume, make a pad of it, or gather all playing layers into one scene pad.

## Pads

Pads are big buttons for live play. They are laid out on pages, and pages are gathered into projects, for example one per adventure.

What a pad can do:

- **Track**: play it at once with a transition, or load it onto a free deck.
- **Tag pool**: a random track with the chosen tags each time, never the previous one again. The small button on the pad skips a track.
- **Playlist**: start a playlist.
- **Ambience layer** and **Ambience scene**: turn on one layer or a whole set of layers.
- **Sound**: play a sound.

To add, change and rearrange pads, press "Edit". You can simply drag a track onto a cell. Projects are saved to a file and loaded from a file through the "⋮" menu.

**A right click** on a pad: start or stop it, edit, listen yourself, rename, copy, move to another page, remove. On an empty cell: add a pad there. On a page tab: name, grid size, new page, delete.

## The panel in Foundry

The GM has a **Skald** panel in Foundry's Playlists tab:

- what is playing on the decks, the time and the playlist;
- pause and play for each deck, transition, "Next" in the playlist, fade out and stop;
- the ambience layers, each removable with its cross;
- a button that opens the console in a browser, and a button with this guide.

If the app isn't running, the panel says "offline". If sound is still playing then, you can stop it for everyone with the **"Stop sound for everyone"** button.

## Console on a phone

Open on your phone the address from the app's settings, section "Console on a phone". The phone must be on the same Wi-Fi network. The console can't be reached from the internet or over a VPN, so no stranger can control your sound.

## For players

- Browsers don't let sites play sound before the first click. After entering the world, click anywhere in the Foundry window.
- Volume is set in Foundry's Playlists tab: **Music** is the music from the decks, **Environment** is the ambience, **Interface** is the one-shot sounds.
- The GM sees on the console whether each player hears the sound. If someone doesn't, the reason is shown there too.

## If something is wrong

- **"Foundry is not connected".** Open the world as the GM and check that the module is enabled. The app's address is set in the module's settings; usually it is `ws://localhost:30100/ws`.
- **Foundry is on a server and the module doesn't connect.** Check that the app's settings have exactly the address you open Foundry at. If the browser asked whether the site may connect to devices on your local network, allow it.
- **A track is "uploading to Foundry".** It is ready but not yet uploaded to the Foundry server. Uploading goes on while the world is open for the GM. If a track takes a long time, look at the log: usually the server is short of space.
- **"Can't hear: …"**: a player hasn't clicked in the Foundry window yet, or has an error, and its text is shown next to the name.
- **A track is "queued" or shows "error".** Wait until it is prepared. If the error stays, hover over it to see the reason. The file may be damaged.
- **You moved the Data folder.** Enter the new one in the settings: the ready tracks move by themselves, nothing is converted again.
- **Backup and log** are in the app's settings. A copy of the database is saved by itself once a day. The log helps find out what went wrong.

## Keyboard shortcuts

The keys work in the console on a computer. They don't fire while you are typing in a field or a window is open.

- `Space`: transition to the other deck
- `←` / `→`: crossfader towards deck A or B; with `Shift`, all the way
- `1`–`4`: jump to a cue on the playing deck; with `Shift`, set the cue at the current spot
- `Q` / `W`: pause or play deck A or B
- `L`: an 8-second loop on the playing deck; again to release
- `N`: next track in the playlist
- `V`: GM voice
- `Shift` + `S`: fade everything out
- `/`: search the library
- `?`: this guide
- `Esc`: close a window
