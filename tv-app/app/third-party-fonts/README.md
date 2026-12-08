# Fonts in the TV App

The TV App ships two fonts from Google Fonts, both under the SIL Open Font License 1.1 (the licence texts are here):

- **Sora** (SemiBold, Bold): the wordmark, page titles and row titles. `OFL-Sora.txt`
- **Inter** (Regular, Medium, SemiBold): everything else. `OFL-Inter.txt`

They are in `../src/main/res/font/`, cut down to Latin letters and the few symbols the app shows (★ ✓ · … “ ”) so they stay small (about 350 KB in all); other scripts fall back to the TV's own fonts. To make them again, run `pyftsubset` (from fonttools) on the Google Fonts TTFs with `--unicodes="U+0020-007E,U+00A0-024F,U+1E00-1EFF,U+2010-2027,U+2030-203A,U+2190-2193,U+2212,U+2605,U+2713,U+20AC"`.
