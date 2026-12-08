# AGENTS.md

MyTvFlix plays the movies and series stored on a computer on a Google TV, over the home Wi-Fi. A **Server** (Node.js, the `mytvflix` command or the Windows installer) runs on the computer, and a **TV App** (Android) runs on the TV.

## Helping someone use MyTvFlix

If a person gave you this repository to help them install, set up or fix MyTvFlix, read **[docs/agents/user-support.md](docs/agents/user-support.md)**. It has the facts, the steps for Mac, Windows and the TV, every message the Doctor and the installer print with its fix, and what never to do.

The three most important points:

- **Start with the Doctor:** `mytvflix doctor` (or **Doctor** on the settings page at http://localhost:8800) finds most problems and prints the fix.
- **Never ask for their TMDB key**, and never suggest opening MyTvFlix to the internet.
- **Steps on the TV and in system dialogs are the person's to do.** Tell them exactly what to select, one step at a time.

The same help for people, with pictures: https://ythana.github.io/MyTvFlix/

## Working on the code

If you are changing MyTvFlix itself:

- [docs/development.md](docs/development.md): how the Server and TV App work, running from the source, tests, the HTTP API and releasing.
- [CONTRIBUTING.md](CONTRIBUTING.md): how to send a change.
- [GLOSSARY.md](GLOSSARY.md): the words used everywhere, in the code too (Library, Title, Media Folder, Match, Watch Progress…).
- [docs/adr/](docs/adr/): the main decisions and why.
- [CLAUDE.md](CLAUDE.md) and [docs/agents/](docs/agents/): the issue tracker and labels.

Checks before a pull request (what CI runs): `cd server && npm run typecheck && npm test && npm run check:pack`, and `cd tv-app && ./gradlew testDebugUnitTest assembleRelease`.
