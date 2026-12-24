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
5. Install the **Skald** module in Foundry and enable it in your world (Manage Modules). If Foundry is on this computer, Skald can install the module itself: settings, Updates section, the Install module button.
6. Open the world as the GM in a browser on this computer. The module connects by itself, and a green badge with the world's name appears in the console's header. If Foundry runs on a server, the module starts uploading tracks to it right away.

## Library

- **Albums and folders.** "Albums" shows each folder of tracks as its own tile, with the discs of one album ("Disc 1", "CD 2") kept together. "Tree" shows the folders as they are on disk.
- **The track type** decides how it plays: **Music** goes through the decks, **Ambience** loops as a layer, **Sound** plays once. Short files count as sounds from the start. Change the type in the track's properties or with a right click.
- **Tags** help you search and build "random track by tag" pads. The "Select" button marks many tracks at once, to give them tags or a type or to add them to a playlist. For one track, right-click it: open a category and tick what fits, or type a name in the field — if there is no such tag, it is created.
- **Tag categories.** The "Tags" button opens a window where tags are sorted into categories, for example "Scene", "Mood", "Sound". Names, the order of categories and colors are changed there too: a ready color, any color from the palette, or a code (`#4fb37a` or the numbers R, G, B). A tag without a color of its own takes its category's. The button with a smiley puts an emoji in front of the name: choose it in the sections or find it by a word, for example "snow" or "new year".
- **Filter by tags.** Press "By tags" and mark the tags: one click means wanted, a second one unwanted, a third clears the mark (a right click makes it unwanted at once). "Strict" keeps the tracks that have every wanted tag, "Soft" the ones that have at least one. A track with an unwanted tag is never shown. "Untagged" shows what is still to be sorted. The tracks beside playlists and pads have the same filter.
- **The headphones** on a track play it for you alone. That sound never reaches Foundry.
- **Track properties** (click a track): the title and other details, its loudness relative to the rest, the point it starts playing from, and its cues.
- **Delete a track** with a right click ("Delete from the library…"), in the track's properties, or many at once through "Select"; a folder's menu deletes the whole folder. The file stays on the disk: Skald only forgets the track and no longer adds it by itself. A track that is playing is not deleted: stop it first. To get deleted tracks back with all their tags, cues, playlists and pads, press "Put back" in the message right away, or later go to Settings → "Library" → "Deleted tracks".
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
- **Cues 1–4.** An empty cue remembers the current spot; a set one jumps to it. A right click clears a cue. For fine editing, use the pencil button. There you can also name a cue, say "Chorus" or "Fight starts": the name shows on the waveform and in the cue button's tooltip.
- **A loop** repeats a stretch of the track, and its ends are blended smoothly. Set one by dragging across the waveform or with the `L` key: eight seconds from the current spot. A "⟲ … · release" chip appears under the waveform: click it or press `L` again to release the loop, and the track plays on. Fine-tune the loop's ends and seam in the pencil window.
- Buttons: play or pause, stop, loop the track, unload the track; the slider is the deck's volume.

**GM voice** lowers the music and ambience while you talk. There is no need to hold the button: one press (or the `V` key) turns GM voice on, a second brings the volume back.

## Playlists

A playlist puts tracks onto the decks in turn by itself, and every change of track is a real transition.

- **Manual**: a track loops until you press "Next" or the transition button.
- **Automix**: each track plays once, and the next one comes in a few seconds before the end.
- You can also shuffle the tracks, repeat the playlist and choose its own kind of transition.

If you load another track onto a deck or press a music pad, the playlist lets go of the decks but remembers its place. The "Resume" button brings it back.

Playlists are made in the "Playlists" tab on the right. Add tracks with the "+ Add tracks" button, by dragging them from the library or with a right click on a track.

- **Folders.** Playlists go into folders, and folders into one another, up to three levels deep. The list shows as rows, where folders fold, or as tiles: a folder opens to show its folders and playlists. Drag a playlist or a folder onto another folder. To move it one level up, drag it onto "No folder", onto the back button or onto a step of the path above the open folder. Deleting a folder deletes nothing in it: everything moves to where the folder was.
- **From Foundry.** The "From Foundry" button brings over the playlists of the open world, music included. Details are in the section "Playlists from Foundry".
- **A right click** on a playlist: play through the decks, name, mode, folder, copy, a pad from it, delete. On a folder: a new playlist or folder inside, name, where to put it, delete. On a track in a playlist: play the playlist from this track, listen yourself, move it, take it out.

## Playlists from Foundry

The "From Foundry" button in the Playlists tab shows the playlists of the open world. Tick the ones you want and click "Import". Foundry's folders become Skald folders, and the mode, shuffle and transition length follow the playlist's settings. Nothing changes in Foundry itself.

Skald first looks for the playlists' sounds in its library: by file path, by file name and by title. Click a playlist in the window to see what was found. For the sounds the library lacks, choose a way:

- **Convert into Skald.** The sound becomes an ordinary track: converted once to Opus at even loudness, like the whole library. Takes time and room for the copies.
- **Play Foundry's files as they are.** No conversion: Skald only measures the loudness and draws the waveform, and Foundry plays its own file. It's quick, and nothing is uploaded to the Foundry server. Loudness is evened out while playing, but a very quiet track may stay a little quieter than the rest: it can be raised by 6 dB at most.
- **Leave them out.** Only tracks already in the library go into the playlists.

Where Skald gets the files:

- **Foundry on this computer**: straight from its Data folder. Nothing is copied or downloaded.
- **Foundry on a server or The Forge**: the module on the game master's side downloads them while the import runs, so keep Foundry open. Skald keeps the downloaded file to draw the waveform and cut loops from. This needs the module in Foundry to be the same version as the app.

You can hide the window while sounds are being taken: the import finishes by itself, and the playlists appear. If some sounds could not be taken, the window lists them. Check that they open in Foundry and run the import again: it finds the sounds already taken in the library.

The sounds taken lie in the library in the "Foundry" folder, under the same paths as in Foundry. A repeated import finds them and doesn't take them twice. You can change the way later: in the track's properties, or with a right click on a track, a selection or a whole folder, under "How it plays in Foundry". While a track is being prepared again, it can't be started.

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
- **Tag pool**: a random track by tags each time, never the previous one again. Tags are marked as in the library's filter: wanted, unwanted, strict or soft. For example: "Battle" and "Epic", but no "Song". The small button on the pad skips a track.
- **Playlist**: start a playlist.
- **Ambience layer** and **Ambience scene**: turn on one layer or a whole set of layers.
- **Sound**: play a sound.

To add and change pads, press "Edit". To move a pad you don't need it: drag the pad onto another cell, and if that one is taken, the two pads swap places. You can simply drag a track onto a cell. Projects are saved to a file and loaded from a file through the "⋮" menu.

**A right click** on a pad: start or stop it, edit, listen yourself, rename, copy, move to another page, remove. On an empty cell: add a pad there. On a page tab: name, grid size, new page, delete.

Every pad has a **"Plays"** setting: at the table, in a room, or whispered to one player (see "Rooms and whispers"). Music and playlists aren't whispered: they can only go to a room. To play a pad in a room once without changing it, drag the pad onto the room or onto a player.

**Pressing again.** What pressing a pad does while it plays is chosen with the "Press again" button above the pads (or "⋮" → "Pressing a pad again…"), separately for music, ambience and sounds: **"Restart"** ("Once more" for sounds), **"Stop"** ("Turn off" for ambience) or **"Nothing"**. By default music starts over, ambience turns off, and a sound plays once more. A single pad can have its own choice in its window. A track's type — music, ambience or sound — can also be changed in a pad's right-click menu; the pad changes its look by itself.

## Rooms and whispers

You can send sound to some players instead of everyone. Above the decks on the left there is a **"Decks | Rooms"** switch: on "Rooms" the table and the rooms take the decks' place, while the pads, playlists and library stay on the right to drag from. On a phone the rooms are a screen of their own, "Rooms".

**Players** are shown as tokens: their characters' tokens from Foundry (with no character, the player's avatar or the first letter of their name in their colour). The dot on a token tells whether the player hears sound: green, they do; yellow, the browser waits for a first click in the Foundry window; red, an error; grey, the player is offline. Click a token for a menu: whisper to the player, where they listen, and what is whispered to them now.

**A room** takes players away from the table to their own music and ambience: one hero's vision, say, or a split party. A room is built like a deck: a jog with its number and the music's cover, a display with its name, music, time and playlist, a fader for the music's volume (like a deck's, it keeps the volume from track to track), and below them the players' tokens and the ambience layers.

- Click **"New room"** and drag players' tokens into it. A token can be dragged back to the table or into another room, or the place picked in the token's menu.
- The **"The table"** switch: "Off", the room's players hear only the room; "On", they hear the table, with the room's sounds added, like a heartbeat or a voice in their head.
- **What to play in a room.** Drag a track, playlist or pad onto the room, or press **"Play"** and pick from a list: playlists, music, ambience, sounds, pads. This works from a phone too, where nothing can be dragged. Music becomes the room's music and crossfades, ambience becomes its layer (tap it in the list again to turn it off), a sound plays only there.
- A **playlist** leads the room's music the way the decks lead the table: in manual mode the track repeats until you press "Next track"; in auto mode the tracks follow one another with a crossfade. The decks and the table's playlist are left alone. Change or stop the room's music by hand and the playlist lets go.
- A **pad** plays in the room once; the pad itself doesn't change.
- **A right click** does the same from anywhere: a track has "Only for", a playlist "Play in the room «…»", a pad "Play in the room «…»" and "Whisper to …".
- The room's buttons: "Next track" (while a playlist plays), stop the music, headphones to listen to the room, and "⋯" to rename it (or double-click the name), send everyone back to the table, or remove the room: its sounds fade out and its players go back to the table.
- When a player moves, what they stop hearing fades out over 2 seconds, and what they hear now comes in at the right place in the track.
- Rooms and who is in them are kept between sessions. What played in them is not, just like the decks.

**A whisper** is a sound or ambience only one player hears (and you). Drag a track or a pad onto a player's token, pick "Whisper…" in the token's menu, or "Whisper to …" in a track's or pad's menu. The number on a token is how many sounds are whispered to them now. Music and playlists aren't whispered: rooms are for that.

**What you hear.** By default the GM hears the table and every whisper. The headphones button on a room switches you to it; the players aren't affected. The same button on the table takes you back to it.

Rooms and whispers need the Skald module 0.16 or newer in every client of the world. An older module would play such sounds to everyone, so Skald won't start them until the module is updated.

## Foundry scenes

Pads can be tied to Foundry scenes: a scene's sound then starts by itself.

- **To tie a pad.** "Edit" above the pads → the pad → the line **"Start with a Foundry scene"** → choose the scene. A pad may have several scenes, and a scene several pads: music, an ambience scene and a door creak, say. Such a pad shows a small hills icon.
- **The GM activates a scene** — its pads start for everyone. A scene changes only what is prepared for it: with a music pad, the music changes through the usual transition on the decks (with several, the first one plays); with ambience, the table's ambience changes to the scene's layers; its sounds play once. Music that already plays does not start over.
- **A scene with no pads** changes nothing: the table plays on.
- **A player is pulled to another scene** while the old one stays active. If that scene has pads, Skald makes a room named after it, moves the player there and starts the scene's pads in it; more players on that scene join the same room. A player back on the active scene is back at the table, and a room with no players goes away. If that scene is later activated for everyone, its room goes away too and the scene plays at the table. Players in rooms you made yourself are never moved.
- **When the world has just opened** or the console reconnects, nothing starts by itself — only a change of the active scene does.
- The hills button above the pads (or "⋮" → "Foundry scenes…") opens a window where this can be turned off, with which pads each scene starts.
- If a scene's settings in Foundry name a playlist of its own, Foundry starts it too. To keep two playlists from playing at once, clear the scene's Playlist field — Skald warns about it.

Needs the Skald module 0.16.1 or newer.

## The panel in Foundry

The GM has a **Skald** panel in Foundry's Playlists tab:

- what is playing on the decks, the time and the playlist;
- pause and play for each deck, transition, "Next" in the playlist, fade out and stop;
- the ambience layers, each removable with its cross;
- the gold **"Pads"** button under the controls: a window with the whole grid of a pad page and a list of pages opens right under it, and the pads play as on the console (pressing again follows the same rules) and move when dragged onto another cell. Take the window by its header to put it anywhere on the screen, and Skald remembers the place; a double click on the header or the pin icon puts it back under the button. Close it with its cross or the same "Pads" button, and under the button with `Esc` too;
- a button that opens the console in a browser, and a button with this guide.

If the app isn't running, the panel says "offline". If sound is still playing then, you can stop it for everyone with the **"Stop sound for everyone"** button.

## Foundry over http:// on a server

Foundry runs on a server and opens at an address like `http://203.0.113.5:30000`: not `https://` and not on this computer. Then the module won't connect to Skald, even with everything set up right. The Skald panel says the console isn't connected, and the browser doesn't ask anything. This is how Chrome, Edge and other Chromium browsers protect you: they don't let `http://` sites connect to apps on the computer. A Foundry on this computer, on The Forge or at any `https://` address isn't affected.

You allow it in the game master's browser only, and only once. Players don't connect to Skald and need to do nothing. In Skald's settings, when the address starts with `http://`, these steps are shown with Copy buttons.

1. Copy the address `chrome://flags/#unsafely-treat-insecure-origin-as-secure` and paste it into the address bar of a new tab in the browser you play in. The browser won't open this page from a link, and Skald can't open it for you. Edge turns the address into `edge://flags/…` by itself.
2. The page highlights the setting **Insecure origins treated as secure**. Paste the Foundry address into its box: just the start, `http://`, the server address and the port, for example `http://203.0.113.5:30000`, with no `/game` and no slash at the end. Separate several addresses with commas.
3. Choose **Enabled** to the right of the box.
4. Click **Relaunch** at the bottom of the page (in Edge, **Restart**). The browser restarts and brings your tabs back.
5. Open Foundry. If the browser asks whether the site may connect to devices on your local network or to apps on this device, allow it. In a few seconds the Skald panel shows the console as connected.

> If Foundry's address or port changes, enter the new one in the setting. To undo it all, choose **Default** there and relaunch the browser.

If it didn't work:

- **The browser asked nothing, and the panel still says it isn't connected.** Click the icon left of the site address and open the site settings. Local network access (or access to apps on the device) must be allowed. Then reload the page.
- **The address in the setting has a path** (`/game`, `/join`) or a slash at the end. Only the start is needed: `http://address:port`.
- **Foundry is open in another browser**, not the one where you changed the setting. Change it in every browser the game master opens Foundry in.

The lasting fix is to open Foundry over `https://`. It takes a domain and a certificate, set up by whoever runs the server. Foundry can use a certificate itself (the SSL fields in Foundry's settings), or Caddy or nginx goes in front of it. Then the browser needs no setting, and Skald's settings get the new `https://` address.

## Console on a phone

Open on your phone the address from the app's settings, section "Console on a phone". The phone must be on the same Wi-Fi network. The console can't be reached from the internet or over a VPN, so no stranger can control your sound.

## For players

- Browsers don't let sites play sound before the first click. After entering the world, click anywhere in the Foundry window.
- Volume is set in Foundry's Playlists tab: **Music** is the music from the decks, **Environment** is the ambience, **Interface** is the one-shot sounds.
- The GM sees on the console whether each player hears the sound. If someone doesn't, the reason is shown there too.

## Your own themes and languages

Themes and translations made by other GMs install in **Settings → Your own themes and languages**: "Install from .zip…" for an archive you were sent, or "Install from a folder…". A theme turns on at once and joins the theme list; a translation joins the Language list. Whatever a translation lacks shows in English.

Your own theme or translation needs no programming: "Make a theme" or "Make a translation" creates a folder from the template and opens it. A theme's colours are in theme.json, the rest in theme.css; a translation's texts are in strings.json. The console shows each change the moment you save the file. If something is wrong in a theme or translation, the settings say so under it. In detail on GitHub: docs/themes.md and docs/languages.md.

## Updates

Once a day the console asks GitHub whether a new version is out. You can switch this off in the settings. When there is one, a button with its number appears in the console's header.

1. Click that button, or Check for updates in the settings, Updates section. A window opens with the version number and a What's new link.
2. If Foundry is on this same computer, choose what to update: **The app and the Foundry module** or **Only the app**. The choice is remembered.
3. Click **Download**. The console works as usual while the file downloads. Skald checks the file against the release's checksum.
4. Click **Restart and update**. Skald closes for about a minute and opens as the new version. If you chose the module too, Skald puts it into Foundry's folder by itself and reminds you to reload the world (F5).

> Don't update during a game: while Skald restarts, you cannot control the sound. You can download ahead of time and restart later. The Later button closes the window; the download is kept.

- **A copy run from a folder, not installed.** Instead of a quiet update, the regular installer opens. It puts Skald among your programs; the library and settings stay as they are. Later updates install by themselves.
- **Linux.** An AppImage updates itself. A .deb package is installed by the system, which asks for your password.
- **The module in Foundry on a server or The Forge** is updated in Foundry itself: the setup screen, Add-on Modules tab, Update button. If the module is older than the app, the console's header reminds you.
- **Only the module.** Skald's settings, Updates section, show which module the Foundry on this computer has, with an Update module button.

## If something is wrong

- **"Foundry is not connected".** Open the world as the GM and check that the module is enabled. The app's address is set in the module's settings; usually it is `ws://localhost:30100/ws`.
- **Foundry is on a server and the module doesn't connect.** Check that the app's settings have exactly the address you open Foundry at. If the browser asked whether the site may connect to devices on your local network, allow it.
- **Foundry opens over `http://` from a server.** The browser keeps such sites away from apps on the computer. How to let it through: see the section "Foundry over http:// on a server". The module notices this itself and says so in the Skald panel.
- **A track is "uploading to Foundry".** It is ready but not yet uploaded to the Foundry server. Uploading goes on while the world is open for the GM. If a track takes a long time, look at the log: usually the server is short of space.
- **"Can't hear: …"**: a player hasn't clicked in the Foundry window yet, or has an error, and its text is shown next to the name.
- **A track is "queued" or shows "error".** Wait until it is prepared. For a track with an error, press **"error, retry"** (or "Prepare again" in the track's menu): the app tries once more. If the error stays, hover over it to see the reason. The file may be damaged.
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
