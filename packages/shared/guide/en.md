## What it is

**Skald: Foundry Audio Deck** is a sound console for the game master (GM) of Foundry VTT. Skald has two parts: an app on the GM's computer and a module in Foundry.

The GM controls the sound on the console. The players hear the sound in Foundry. Each player sets their own volume.

You can open the console in three places:

- in the app window
- in a browser on this computer
- on a phone in the same Wi-Fi network

The skalds were the poets of old Scandinavia. They sang about the deeds of heroes.

## Terms

In this guide, each term has one meaning:

- **GM** is the person who runs the game in Foundry.
- **Console** is the screen on which the GM controls the sound.
- **Module** is the part of Skald that operates in Foundry.
- **Top bar** is the bar at the top of the console. It has the name of the world and the stop buttons.
- **Deck** is a player for one music track. The console has two decks: A and B.
- **Transition** is the change of the music from one deck to the other deck.
- **Cue** is a position in a track that you saved.
- **Loop** is a part of a track on a deck that repeats.
- **Layer** is an ambience track that plays now.
- **Pad** is a large button that starts a sound.
- **Table** is all the players who are not in a room.
- **Room** is a group of players who hear their own sound.
- **Whisper** is a sound for one player.
- **Click** is to push the mouse button or to touch the phone screen.

## How it works

1. The app finds the music in your folders. It does not change these files.
2. The app makes a small copy of each track. All the copies have an equal volume.
3. The copies go into the `skald-cache` folder in Foundry. Foundry sends them to the players.
4. The module gets the commands of the console and sends them to the players. The sound starts at the same time for all the players.

The path of a copy is different for each location of Foundry:

- **Foundry on this computer.** The app puts the copies into the **Data** folder. This is the fastest method.
- **Foundry on a server or The Forge.** The module uploads the copies to Foundry. First, it uploads the tracks from playlists and pads. The first upload of a large library is long. After that, the module uploads only new tracks.

> The app and the Foundry window of the GM operate on the same computer. The module connects to the app through this computer.

## First start

1. Install the app.
2. Start the app. The setup window opens.
3. Select the folder with your music.
4. Select the location of Foundry.
5. If Foundry is on a server or The Forge, enter its address. Example: `https://vtt.example.com`.
6. If the app did not find the Data folder, select this folder. It contains the folders `modules`, `systems` and `worlds`.
7. Install the **Skald** module in Foundry.
8. Enable the module in the world: "Manage Modules".
9. Open the world as the GM in a browser on this computer. The module connects automatically.
10. Make sure that the top bar of the console shows the name of the world.

If Foundry is on this computer, Skald can install the module. Open the section "Updates" in the settings of Skald. Click "Install module".

After the first start, Skald prepares the tracks. The top bar of the console shows the progress. You can use the console immediately. A track that is not ready does not play.

## Library

**Albums and folders.** "Albums" shows each folder with tracks as a tile. The discs of one album ("Disc 1", "CD 2") stay together. "Tree" shows the folders as they are on the disk.

**Track type.** The type controls how a track plays:

- **Music** plays on the decks.
- **Ambience** plays as a layer and repeats.
- **Sound** plays one time.

A short file gets the type "Sound" automatically. To change the type, right-click the track.

**Headphones.** The headphones button plays the track only for you. The players do not hear it.

**Track properties.** To open the properties, click the track. In the properties, you change the title, the volume, the start point and the cues.

**Dragging.** You can drag a track to a deck, to a playlist or to a pad. The button "Tracks ⇆" opens a list of tracks adjacent to the pads and playlists.

To change many tracks at the same time:

1. Click "Select".
2. Select the tracks.
3. Select an action: type, tags or playlist.

To delete a track from the library:

1. If the track plays, stop it.
2. Right-click the track.
3. Select "Delete from the library…".

The file stays on the disk. Skald does not add this track again automatically. The menu of a folder deletes the full folder from the library.

To get the track back, click "Put back" in the message. Later, open "Library" → "Deleted tracks" in the settings. The track comes back with its tags, cues, playlists and pads.

## Tags and filter

A tag is your mark on a track. Tags help you find tracks. The pad "Tag pool" also uses tags.

To put a tag on a track:

1. Right-click the track.
2. Open a tag category.
3. Select the tag.
4. If the tag does not exist, enter its name in the field. Skald makes the tag.

**Tags window.** The button "Tags" opens it. In the window, you change names, colors and categories. Examples of categories: "Scene", "Mood", "Sound".

**Tag color.** You can use a color from the list, a color from the palette or a color code. Example of a code: `#4fb37a`. A tag without its own color uses the color of its category.

**Emoji.** The button with a smiley puts an emoji before the name. To find an emoji, enter a word. Example: "snow".

**Filter.** The button "By tags" opens it. The mark of a tag changes with each click:

- First click: the tag is wanted.
- Second click: the tag is unwanted.
- Third click: no mark.

A right-click immediately sets the mark "unwanted". A track with an unwanted tag does not show in the list.

The filter mode controls which tracks you see:

- **Strict**: tracks that have all the wanted tags.
- **Soft**: tracks that have one or more of the wanted tags.
- **Untagged**: tracks that have no tags.

## Decks and transitions

The music plays on two decks: **A** and **B**. While one deck plays, load the next track on the other deck. Then make a transition.

To make a transition, click the large button at the bottom of the left column.

Types of transition:

- **Crossfade.** The old music fades out, and at the same time the new music fades in. The transition continues for 2 to 8 seconds.
- **Filter.** The old music loses its high sounds and fades out. The new music has its full sound immediately.
- **Cut.** The old music stops, and the new music starts immediately. You can add a stinger to a cut. A stinger is a short sound at the moment of the change, for example a hit or a gong.

The **crossfader** is the slider between A and B. It changes the volume of the two decks manually.

Parts of a deck:

- **Waveform.** Click the waveform to play the track from that position.
- **Cues 1–4.** Click an empty cue to save the position. Click a set cue to go to its position. A right-click erases the cue.
- **Pencil.** It opens the accurate adjustment of the cues and the loop. There, you can give a cue a name.
- **Slider.** It changes the volume of the deck.
- **Buttons.** They start the track, pause it, stop it, repeat it and remove it from the deck.

**Loop.** To set a loop, drag across the waveform. The `L` key sets a loop of 8 seconds from the current position. To release the loop, press `L` again. The track continues from the same position.

**GM voice.** This button decreases the volume of the music and the ambience while you speak. The first click turns it on, and the second click brings the volume back.

## Playlists

A playlist loads its tracks on the decks in turn. It makes a transition between the tracks.

To make a playlist:

1. Open the tab "Playlists".
2. Click "New playlist".
3. Enter the name.
4. Press the `Enter` key.
5. Click the round "+" button adjacent to the start button.
6. Select tracks in the library.

You can also drag a track to a playlist. A right-click on a track opens a menu that has "To playlist".

Playlist modes:

- **Manual.** The track repeats. The button "Next" or the transition button starts the next track.
- **Automix.** Each track plays one time. The next track starts some seconds before the end.
- **Shuffle.** The playlist starts with a different track each time. The tracks play in a random sequence.
- **Repeat.** After the last track, the playlist starts again.

You can change the mode while the playlist plays. Each playlist has its own transition type and its own transition length.

Playlist buttons:

- **The large round button** starts the playlist. While the playlist plays, it pauses the music and continues it.
- **Name.** Click it to rename the playlist.
- **Folder.** Click it to move the playlist.
- **The "⋯" button** opens other actions: rooms, copy, pad, delete.

Playlist tracks:

- To start with one track, click its cover.
- To change the sequence, drag a track. On a phone, open the "⋯" menu of the track.
- To find a track, enter its title in the field above the list.
- To see the track that plays, click the counter adjacent to the field.

You can drag a track from the playlist to a deck, to a room or to a different playlist.

**Playlist and decks.** The playlist releases the decks if you start other music. It remembers its position. To bring the playlist back, click "Resume".

**Folders.** Playlists stay in folders. A folder can be in a different folder, with a maximum of three levels.

- To move a playlist or a folder, drag it to a different folder.
- To remove a playlist from a folder, drag it to "No folder".
- If you delete a folder, its playlists stay. They move one level up.

## Playlists from Foundry

Skald can import playlists from the open world of Foundry. The playlists in Foundry do not change.

1. Open the world in Foundry as the GM.
2. Open the tab "Playlists" on the console.
3. Click "From Foundry".
4. Select the playlists.
5. Select a method for the sounds that are not in the library of Skald.
6. Click "Import".

> **CAUTION.** If Foundry is on a server, do not close it during the import. The module downloads the files while the Foundry window is open.

First, Skald looks for the sounds in its library. It compares the file path, the file name and the title. To see what Skald found, click a playlist.

Methods for the sounds that are not in the library:

- **Convert into Skald.** Skald makes a copy with an equal volume. This uses time and disk space.
- **Play Foundry's files as they are.** Skald only measures the volume, and Foundry plays its own file. This is a fast method. Skald increases the volume of a quiet track by a maximum of 6 dB.
- **Leave them out.** The playlist gets only the tracks that are in the library.

If Foundry is on this computer, Skald reads the files in the Data folder. If Foundry is on a server, the module downloads the files. For this, the module and the app must have the same version.

You can hide the import window. The import continues, and the playlists show automatically.

If Skald did not get some sounds, the window shows a list of them:

1. Make sure that these files open in Foundry.
2. Start the import again. Skald gets only the sounds that it does not have.

The sounds from Foundry are in the "Foundry" folder of the library. To change the method, right-click a track. Then select "How it plays in Foundry". While Skald prepares the track, the track does not play.

## Ambience and sounds

**Ambience** is a background: rain, a tavern, a forest. A maximum of six layers can play at the same time. Each layer has its own volume.

**A sound** plays one time: a door, thunder, a bell. In the track properties, you can let a sound decrease the volume of the music and the ambience.

**Total volume.** The knobs "Music", "Ambience" and "Sounds" change the volume for all the players.

**Stop.** "Fade out" stops all the sound in 2.5 seconds. "Panic stop" stops all the sound immediately.

A right-click on a layer opens a menu:

- remove the layer
- select the volume
- make a pad from the layer
- make one pad from all the layers
- open the track properties

**A part in a loop.** A layer can repeat only a part of the file. This is useful if the file has silence or a fade at its ends.

1. Open the properties of the ambience track.
2. Select "Only a part".
3. Set the start of the part on the waveform, where the sound is stable.
4. Set the end of the part on the waveform, where the sound is stable.
5. Click "Listen to the seam". Only you hear this sound.
6. Click "Save". A layer that plays goes to the new part immediately.

The file on the disk does not change. For a track longer than 10 minutes, Skald first makes a copy of the part. Until the copy is ready, the full file plays.

## Pads

Pads are on pages. Pages are in projects. For example, one project is one adventure.

Types of pads:

- **Track** starts music with a transition or loads it on the free deck.
- **Tag pool** starts a random track that has the wanted tags. The small button on the pad starts a different track.
- **Playlist** starts a playlist.
- **Ambience layer** starts one layer.
- **Ambience scene** starts some layers.
- **Sound** starts a sound.

To add or change a pad:

1. Click "Edit" above the pads.
2. Click a pad or an empty cell.
3. Select the type of the pad.
4. Select a track, tags or a playlist.
5. Save the pad.

You can also drag a track to a cell. To move a pad, drag it to a different cell. If the cell is not empty, the two pads change places.

A right-click opens the menu of a pad, of an empty cell and of a page. The menu "⋮" saves a project to a file and loads a project from a file.

**Where it plays.** In the pad window, you select the place: the table, a room or a whisper. Music and playlists do not play as a whisper. To play a pad in a room one time, drag the pad to the room.

**Click again.** You select what a pad does when it plays and you click it again. Click "Press again" above the pads. Then select an action for music, for ambience and for sounds:

- **Restart**: the pad starts the track from the beginning. For sounds, the name of this action is "Once more".
- **Stop**: the pad stops the track. For ambience, the name of this action is "Turn off".
- **Nothing**: the pad changes nothing.

In the pad window, you can select a different action for that pad.

## Rooms and whispers

Use a room when some players hear a different sound. Examples: a vision of one hero, two groups in different places.

To see the rooms, click "Rooms" above the decks. On a phone, click "Rooms" at the bottom of the screen.

**Tokens.** A token shows a player. On it, you see the token of the character or the avatar of the player. The dot on the token shows the status:

- Green dot: the player hears the sound.
- Yellow dot: the browser of the player waits for the first click in the Foundry window.
- Red dot: the player has an error.
- Grey dot: the player is not online.

To make a room:

1. Click "New room".
2. Enter the name.
3. Press the `Enter` key.
4. Drag the tokens of the players to the room.
5. Drag a track, a playlist or a pad to the room.

On a phone, click a token to move the player. To select the sound, click "Play" in the room.

The sound in a room works as follows:

- New music replaces the old music with a crossfade.
- Ambience becomes a layer of the room.
- A sound or a pad plays one time.
- A playlist changes the music in the room. It does not change the decks.

**The table in a room.** This switch has two positions:

- **Off**: the players in the room hear only the room.
- **On**: the players in the room hear the table and the room.

Room buttons:

- **Next track** starts the next track of the playlist.
- **Stop** stops the music of the room.
- **Headphones** play this room for you. The sound of the players does not change.
- **The "⋯" button** opens a menu: rename the room, send all the players to the table, remove the room.

When you remove a room, its sound fades out. The players go back to the table. Skald keeps the rooms and the list of players until the next game. It does not keep the music of the rooms.

**Whisper.** To play a sound for one player, drag a track or a pad to their token. The menu of the token and the menu of the track have the same command. The number on a token shows how many sounds only this player hears. Music and playlists do not play as a whisper.

**What the GM hears.** The GM hears the table and all the whispers. To listen to a room, click its headphones. To listen to the table again, click the headphones of the table.

> Rooms and whispers work with the Skald module 0.16 or newer. An older module plays such a sound to all the players. Thus, Skald does not start this sound with an older module.

## Foundry scenes

Skald can start pads when the GM activates a scene in Foundry.

To connect a pad to a scene:

1. Click "Edit" above the pads.
2. Click a pad.
3. Find the line "Start with a Foundry scene".
4. Select one or more scenes.
5. Save the pad.

Such a pad has an icon with mountains. One scene can start more than one pad.

When the GM activates a scene, Skald does as follows:

- It starts the pads of the scene for all the players.
- It changes the music with a transition. If the scene has more than one music pad, the first pad plays.
- It replaces the ambience layers with the layers of the scene.
- It does not start again music that plays now.
- If the scene has no pads, it changes nothing.

When the GM moves one player to a different scene, Skald does as follows:

- It makes a room with the name of that scene.
- It moves the player to this room.
- It starts the pads of that scene in the room.
- When the player goes back to the active scene, it moves the player to the table.
- It removes the empty room.

Skald does not change the rooms that you made. Skald does not start pads when you open the world.

To turn off the pads for all the scenes, click the button with mountains above the pads. The window shows the scenes and their pads.

**The playlist of a scene in Foundry.** Foundry starts the playlist that is in the settings of the scene. Then two playlists play at the same time. To play only one, clear the field "Playlist" in the settings of the scene.

> Scenes work with the Skald module 0.16.1 or newer.

## The panel in Foundry

The **Skald** panel is in the tab "Playlists" in Foundry. Only the GM sees it.

Parts of the panel:

- the tracks on the decks, the time and the playlist
- the buttons for pause, transition, next track and stop
- the ambience layers with crosses (a cross removes a layer)
- the button "Pads"
- the button that opens the console in a browser
- the button that opens this guide

**Pads window.** The button "Pads" opens a window with the pads. The pads in the window work the same as on the console.

- To move the window, drag it by its top edge. Skald remembers the position of the window.
- To put the window back below the button, click the pin icon.
- To close the window, click the cross.

If the app does not operate, the panel shows "offline". If a sound continues to play, click "Stop sound for everyone".

## Foundry over http:// on a server

Read this section if the address of your Foundry starts with `http://` and Foundry is on a server. Example of an address: `http://203.0.113.5:30000`.

Chrome, Edge and similar browsers protect your computer. They do not let such sites connect to apps on the computer. Thus, the module does not connect to Skald. The browser does not ask you a question about this.

You can permit this connection. Do this one time in the browser of the GM. The players change nothing.

1. Copy the address `chrome://flags/#unsafely-treat-insecure-origin-as-secure`.
2. Open a new tab in the browser in which you play.
3. Paste the address into the address bar. Edge changes the start of the address automatically.
4. Find the setting **Insecure origins treated as secure**. The page shows it in a different color.
5. Paste the start of the Foundry address into the field: `http://`, the server address and the port. Example: `http://203.0.113.5:30000`.
6. Select **Enabled** to the right of the field.
7. Click **Relaunch** at the bottom of the page. In Edge, the name of this button is **Restart**.
8. Open Foundry.
9. If the browser asks about access to the local network, permit the access.

After some seconds, the Skald panel shows that the console is connected. The settings of Skald show the same steps with "Copy" buttons.

If the Foundry address changed, do the steps again with the new address. To cancel the change, select **Default** in this setting. Then restart the browser.

If the module does not connect:

- **Access to the local network is closed.** Click the icon to the left of the site address. Open the site settings. Permit access to the local network. Reload the page.
- **The setting contains unwanted text.** Remove `/game`, `/join` and the slash at the end from the address.
- **Foundry is open in a different browser.** Change the setting in each browser in which the GM opens Foundry.

The most reliable method is to open Foundry at an `https://` address. For this, a domain and a certificate are necessary. The owner of the server installs them. Foundry can use the certificate (the SSL fields in its settings), or an app in front of it, for example Caddy. After that, enter the new address in the settings of Skald.

## Console on a phone

1. Connect the phone to the same Wi-Fi network.
2. Open the settings of Skald on the computer.
3. Find the section "Console on a phone".
4. Open the address from this section in the browser of the phone.

> The console does not work from the internet or through a VPN. Thus, other people cannot control your sound.

## For players

1. Go into the Foundry world.
2. Click anywhere in the Foundry window. Before the first click, the browser does not play sound.
3. Open the tab "Playlists" in Foundry.
4. Set the volume with the three sliders.

The sliders in Foundry:

- **Music**: the music from the decks.
- **Environment**: the ambience.
- **Interface**: the sounds.

> The GM sees on the console which players hear the sound. If a player does not hear the sound, the console shows the cause.

## Your own themes and languages

A theme changes the appearance of the console. A translation changes the language of the console. Other GMs also make themes and translations.

To install a theme or a translation:

1. Open "Your own themes and languages" in the settings.
2. Click "Install from .zip…" or "Install from a folder…".
3. If you installed a translation, select it in the list "Language".

Skald uses a new theme immediately. If a translation does not have a text, the console shows this text in English.

To make your own theme or translation:

1. Click "Make a theme" or "Make a translation". Skald makes a folder with files and opens it.
2. Change the files. A theme has its colors in `theme.json` and its styles in `theme.css`. A translation has its texts in `strings.json`.
3. Save the file. The console shows the changes immediately.

If a file has an error, the settings show it below the theme or the translation. The full instructions are on GitHub: `docs/themes.md` and `docs/languages.md`.

## Updates

One time each day, Skald looks for a new version on GitHub. You can turn this off in the settings. If there is a new version, the top bar of the console shows a button with its number.

> **CAUTION.** Do not update Skald during a game. While the app restarts, you cannot control the sound.

1. Click the button with the version number.
2. If Foundry is on this computer, select "The app and the Foundry module" or "Only the app".
3. Click "Download". During the download, the console works.
4. Click "Restart and update". Skald closes for approximately one minute.
5. If you updated the module, reload the world in Foundry with the `F5` key.

You can download a new version before you install it. The button "Later" closes the window, and the downloaded file stays. Skald examines this file with a checksum.

Other conditions:

- **Skald starts from a folder and is not installed.** The usual installer opens. The library and the settings stay.
- **Linux.** An AppImage updates automatically. For a .deb package, the system asks for the password.
- **Foundry on a server or The Forge.** Open the setup screen of Foundry. Select the tab "Add-on Modules". Click "Update" for the Skald module.
- **Only the module.** Open the section "Updates" in the settings of Skald. Click "Update module".

## If something does not work

- **"Foundry is not connected".** Open the world as the GM. Make sure that the module is enabled. Examine the app address in the module settings: `ws://localhost:30100/ws`.
- **Foundry is on a server, and the module does not connect.** Examine the Foundry address in the settings of Skald. It must be the same as the address in the browser. If the browser asks about access to the local network, permit the access.
- **The Foundry address starts with `http://`.** Do the steps in the section "Foundry over http:// on a server".
- **A track shows "uploading to Foundry".** Do not close the world during the upload. If the upload does not end, open the log. The usual cause: the server has no free space.
- **"Cannot hear: …".** Ask the player to click in the Foundry window. If the player has an error, the console shows it adjacent to the name.
- **A track shows "queued".** Wait until Skald prepares the track.
- **A track shows an error.** Click "error, retry". If the error stays, point to it with the mouse to see the cause. Make sure that the file is not damaged.
- **You moved the Data folder.** Select the new folder in the settings. Skald moves the prepared tracks automatically.

Skald saves a copy of its database each day. The backup and the log are in the settings.

## Keyboard shortcuts

The keys work in the console on a computer. They do not work when you type in a field or when a window is open.

- `Space`: transition to the other deck
- `←` / `→`: crossfader to deck A or B (with `Shift`, to the end)
- `1`–`4`: go to a cue on the deck that plays (with `Shift`, set the cue)
- `Q` / `W`: pause or play on deck A or B
- `L`: set a loop of 8 seconds, or release the loop
- `N`: next track of the playlist
- `V`: "GM voice"
- `Shift` + `S`: "Fade out"
- `/`: search in the library
- `?`: this guide
- `Esc`: close the window
