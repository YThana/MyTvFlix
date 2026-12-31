# MyTvFlix

Watch the movies stored on a home computer on a Google TV, a phone or a tablet over the home Wi-Fi, without copying them to a pendrive.

## Language

**Server**:
The home computer (Mac or Windows) that holds the movies and streams them to the TV.
_Avoid_: PC, laptop, host, computer

**TV App**:
The MyTvFlix app installed on the Google TV, used to browse and play the Server's movies.
_Avoid_: client, player, receiver

**Web App**:
The pages the Server gives to the browser of a phone or tablet on the home Wi-Fi, to browse and play its movies there.
_Avoid_: website (that is the project's help site), mobile app, web client

**Approved TV**:
A TV the owner has allowed, on the Server's settings page, to watch while **Only approved TVs** is on. It proves it with a token the Server gave it when allowed; **Remove** takes that away.
_Avoid_: paired device, trusted device, whitelisted TV

**Approved browser**:
A phone's or tablet's browser the owner has allowed to use the Web App, with a QR code or on the Server's settings page. Unlike a TV, a browser always needs this, whether or not **Only approved TVs** is on; **Remove** takes it away.
_Avoid_: logged-in device, user, session

## Library

**Library**:
Everything the Server offers to the TV App: all its Movies and Series, merged from every Media Folder.
_Avoid_: collection, catalog, media

**Media Folder**:
A folder on the Server that the user chose to share; its contents make up the Library.
_Avoid_: source, share, directory, drive

**Title**:
Either a Movie or a Series: the thing shown as one poster on the TV.
_Avoid_: item, content, show

**Movie**:
A single standalone film, however many Versions of it exist.
_Avoid_: video, film, file

**Version**:
One video file of a Movie or Episode; when several Versions exist, the best-quality one plays.
_Avoid_: copy, file, edition

**Series**:
A show made of Episodes, grouped into Seasons.
_Avoid_: show, TV show, serial

**Season**:
A numbered group of Episodes within a Series.

**Episode**:
One numbered instalment of a Series, belonging to exactly one Season.
_Avoid_: part, chapter

**Intro**:
The opening titles and theme song of an Episode, which the player offers to skip. Found from a chapter named like one in the file, or else from the sound an Episode shares with others of its Season.
_Avoid_: opening, title sequence

**Credits**:
The closing credits at the end of an Episode, where the player offers the next Episode. Found from a chapter named like them in the file, or else from the sound an Episode shares with others of its Season.
_Avoid_: outro, ending, end titles

**Post-credits scene**:
A unique scene playing after an Episode's Credits. The TV App tells the viewer it is there, offers to skip to it, and never skips past it with auto-play.
_Avoid_: stinger, tag, epilogue, mid-credits

## Presentation

**Match**:
The online catalogue entry a Title is linked to, which supplies its Artwork and details; it can be wrong.
_Avoid_: lookup, metadata

**Original language**:
The language a Movie or Series was made in, as opposed to the languages it is dubbed into. It tells same-named Titles apart when choosing a Match.
_Avoid_: audio language (that of a Version's audio track), dub

**Artwork**:
The pictures shown for a Title or Episode: poster, background image and episode thumbnail.
_Avoid_: images, thumbnail (on its own), cover

**Watch Progress**:
How far into a Movie or Episode the household stopped, used to resume it. Shared by everyone; there are no profiles.
_Avoid_: resume point, bookmark, position

**Watched**:
A Movie or Episode that has been played to (almost) the end.
_Avoid_: seen, finished, completed

**Continue Watching**:
The Movies and Episodes with unfinished Watch Progress, plus the next unwatched Episode of a Series in progress.
_Avoid_: recently played, history
