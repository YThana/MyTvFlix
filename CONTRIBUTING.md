# Contributing to MyTvFlix

Thanks for helping. MyTvFlix is small and made for one job (a home Library on a Google TV), so the best way in is an issue first: say what you want to change and why, and we agree on it before you write code.

## Run the tests

The Server (Node.js 22.13 or newer):

```sh
cd server
npm install
npm run typecheck
npm test
```

The tests start the real Server on a random port, with tiny sample videos made by the bundled ffmpeg, and talk to it over its HTTP API only. TMDB is replaced by a fake, so they need no key and no internet.

The TV App (JDK 17 and the Android SDK):

```sh
cd tv-app
./gradlew testDebugUnitTest
```

These run on the computer, with no TV or emulator: the screens' logic (the ViewModels) against a fake Server. [docs/development.md](docs/development.md) has the rest: running from the source, building, and the HTTP API.

Every pull request runs the same checks on GitHub Actions, plus gitleaks over the history. A pull request is ready when they pass.

## Use the project's words

[GLOSSARY.md](GLOSSARY.md) defines the words MyTvFlix uses: Library, Media Folder, Title, Movie, Series, Episode, Version, Match, Watch Progress and so on. Use them as defined, in code, tests, messages and docs, so a Version is always one video file and a Title is never one. If a change needs a new word, add it to the glossary in the same pull request.

[docs/adr/](docs/adr/) records the main decisions and why they were made (for example, building MyTvFlix rather than using Jellyfin, and reading video details with ffmpeg). Read the ones near what you are changing. A change that goes against one needs a new ADR that replaces it.

## How work is tracked

Work is planned in [GitHub issues](https://github.com/YThana/MyTvFlix/issues), with these labels:

| Label | Meaning |
| --- | --- |
| `needs-triage` | New: the maintainer hasn't looked at it yet |
| `needs-info` | Waiting for more information from whoever opened it |
| `ready-for-agent` | Fully described, ready to build |
| `ready-for-human` | Needs a person: a decision, a design, or a check on a real TV |
| `wontfix` | Won't be done |

A larger piece of work is a spec issue with tickets under it. Each ticket says what to build and how to check it is done. A pull request names its ticket (`Closes #12`, or `Part of #12` when a check on a real TV is still to do).

## Pull requests

- Keep each one to one ticket, with tests for what it changes.
- In the description, show what changed (a short sketch or a diff of the shape) and the evidence: the test that now passes, a screenshot of a screen.
- Never commit secrets: TMDB keys, keystores, `local.properties` or `.env` files. gitleaks checks every pull request.
- Changes to what the TV App shows should follow the TV's D-pad: everything reachable with the arrows, OK and Back, and focus always visible.
