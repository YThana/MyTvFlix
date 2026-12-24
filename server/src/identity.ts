// The identity rule: the one place that decides when two files are the same
// Movie, Series or Episode, and the stable API ids derived from that.
//
// - Movie:   its catalogue id once it has a Match, otherwise its normalised title and year.
// - Series:  its catalogue id once it has a Match, otherwise its normalised title.
// - Episode: its Series identity plus season and episode numbers.
//
// Versions (files) attach to these identities, so ids never depend on a file's path:
// moving or renaming a file keeps its Movie or Episode, and two copies of the same
// Movie in different folders are one Movie. Two differently named files that match
// the same catalogue entry are one Movie (or Series) too.
import { createHash } from "node:crypto";
import type { FileNameGuess } from "./file-name-parser.js";

export type Identity = {
  /** The identity key, e.g. "movie:black gold:2026". */
  key: string;
  /** Stable id for the API, derived from the key. */
  id: string;
};

/** Lowercase, Unicode-normalised, punctuation-free title: "Spider-Man: No Way Home" → "spider man no way home". */
export function normaliseTitle(title: string): string {
  return title
    .normalize("NFKC")
    .toLowerCase()
    .replace(/&/g, " and ")
    .replace(/[^\p{L}\p{M}\p{N}]+/gu, " ")
    .trim();
}

export function movieIdentity(title: string, year: number | undefined): Identity {
  return identity(`movie:${normaliseTitle(title)}:${year ?? ""}`);
}

export function seriesIdentity(title: string): Identity {
  return identity(`series:${normaliseTitle(title)}`);
}

export function episodeIdentity(series: Identity, season: number, episode: number): Identity {
  return identity(`${series.key}:s${season}e${episode}`);
}

/** A matched Movie or Series: its identity is the catalogue id alone, whatever its files are called. */
export function matchedIdentity(kind: "movie" | "series", catalogueId: string): Identity {
  return identity(`${kind}:catalogue:${catalogueId}`);
}

/** Whether a parsed file belongs to a Movie or a Series (an Episode's file belongs to its Series). */
export function titleKindOf(guess: FileNameGuess): "movie" | "series" {
  return guess.kind === "movie" ? "movie" : "series";
}

/** The Title a parsed file's name points to, before any Match. */
export function nameIdentityOf(guess: FileNameGuess): Identity {
  return guess.kind === "movie" ? movieIdentity(guess.title, guess.year) : seriesIdentity(guess.seriesTitle);
}

/**
 * What the Matcher remembers a catalogue lookup by: the name, plus the languages looked for
 * (e.g. "movie:black gold:2026|ta"), so same-named Titles in different languages each get
 * their own Match. Names never contain "|" (see normaliseTitle).
 */
export function lookupKeyOf(guess: FileNameGuess, languages: string[]): string {
  const { key } = nameIdentityOf(guess);
  return languages.length > 0 ? `${key}|${languages.join("+")}` : key;
}

/**
 * The Title (and Episode, if any) a parsed file belongs to: the catalogue id of the
 * Title's Match when it has one, otherwise its name.
 */
export function identityOf(guess: FileNameGuess, catalogueId?: string): { title: Identity; episode?: Identity } {
  const title = catalogueId
    ? matchedIdentity(titleKindOf(guess), catalogueId)
    : nameIdentityOf(guess);
  if (guess.kind === "movie") return { title };
  return { title, episode: episodeIdentity(title, guess.season, guess.episode) };
}

function identity(key: string): Identity {
  return { key, id: createHash("sha256").update(key).digest("base64url").slice(0, 16) };
}
