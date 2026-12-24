// Language Hints: works out which language a Title was probably made in, from what the
// Server already sees, so that a Movie isn't given the Match of a same-named one in
// another language. Pure: no I/O. Languages are ISO 639-1 codes ("ta"), as TMDB uses.
//
// A hint can be wrong (a dubbed copy) or missing, so it only ever chooses between
// catalogue entries that fit the name equally well.
import type { ProbeResult } from "./probe.js";

const NAMES: Record<string, string> = {
  tamil: "ta", telugu: "te", hindi: "hi", malayalam: "ml", kannada: "kn", bengali: "bn", marathi: "mr", punjabi: "pa",
  english: "en", korean: "ko", japanese: "ja", chinese: "zh", french: "fr", spanish: "es", german: "de",
};
/** Short forms used as tags in file names; too short to trust as a folder's whole name. */
const SHORT_NAMES: Record<string, string> = { tam: "ta", tel: "te", hin: "hi", mal: "ml", kan: "kn", eng: "en" };

const SUBTITLES = /^(?:subs?|subbed|subtitles?)$/;
const DUBBED = /^(?:dub|dubbed)$/;
/** Words that go with a language in the name of a folder of videos ("Tamil Movies", "New Hindi Films 2024"). */
const FOLDER_WORD =
  /^(?:movies?|films?|cinemas?|series|serials?|shows?|tv|web|videos?|collections?|dub|dubbed|audio|hd|4k|new|old|latest|my|\d+)$/;

/** What a name says about language: the languages it lists, and whether it says the video is dubbed. */
export type NamedLanguages = { languages: string[]; dubbed: boolean };

/** Reads the languages in a name's tags ("Tamil + Telugu 1080p"), leaving out those of subtitles ("English Subs"). */
export function languagesInTags(tags: string): NamedLanguages {
  const words = wordsOf(tags);
  const languages = words.flatMap((word, i) => {
    const language = languageNamed(word) ?? (Object.hasOwn(SHORT_NAMES, word) ? SHORT_NAMES[word] : undefined);
    return language && !SUBTITLES.test(words[i + 1] ?? "") ? [language] : [];
  });
  return { languages: unique(languages), dubbed: words.some((w) => DUBBED.test(w)) };
}

/** The language of a folder that sorts videos by language ("Tamil", "Tamil Movies"), but not of "The French Dispatch". */
export function languagesInFolderName(name: string): NamedLanguages {
  const words = wordsOf(name);
  if (!words.every((w) => languageNamed(w) || FOLDER_WORD.test(w))) return { languages: [], dubbed: false };
  return {
    languages: unique(words.flatMap((w) => languageNamed(w) ?? [])),
    dubbed: words.some((w) => DUBBED.test(w)),
  };
}

/**
 * The languages one Version's Title may have been made in; empty when nothing says.
 * The file's name counts most, then its folders (nearest first), then its audio tracks:
 * each can narrow down the ones before it ("Kannada/X (Tamil + Kannada)" is Kannada) but
 * not contradict them. A name that says "dubbed" says the languages are not the original.
 */
export function languageHints(named: NamedLanguages[], probe: ProbeResult | undefined): string[] {
  if (named.some((n) => n.dubbed)) return [];
  let hints: string[] = [];
  for (const languages of [...named.map((n) => n.languages), audioLanguages(probe)]) {
    if (hints.length === 0) hints = languages;
    else if (languages.length > 0) {
      const both = hints.filter((l) => languages.includes(l));
      if (both.length > 0) hints = both;
    }
  }
  return [...hints].sort();
}

/**
 * Settles the hints of files with the same name together: a file that is less sure (no hint,
 * or several languages) takes the hint of a surer one, when only one fits. This keeps the
 * Versions of a Movie, and the Episodes of a Series, on the same Match.
 */
export function settleHints(hints: string[][]): string[][] {
  const distinct = [...new Map(hints.map((h) => [h.join("+"), h])).values()].filter((h) => h.length > 0);
  const within = (a: string[], b: string[]) => b.length === 0 || (a.length < b.length && a.every((l) => b.includes(l)));
  const surest = distinct.filter((h) => !distinct.some((other) => within(other, h)));
  return hints.map((h) => {
    const fitting = surest.filter((s) => within(s, h));
    return fitting.length === 1 ? fitting[0]! : h;
  });
}

/**
 * The languages of the audio tracks, leaving out English: it is the most common dub, and
 * what many tools write when they don't know.
 */
function audioLanguages(probe: ProbeResult | undefined): string[] {
  return unique((probe?.audioTracks ?? []).flatMap((track) => languageOfCode(track.language) ?? [])).filter((l) => l !== "en");
}

/** "tam" → "ta", "ger" and "deu" → "de"; undefined for codes that name no language ("mul"). */
function languageOfCode(code: string | null): string | undefined {
  if (!code || !/^[a-z]{2,3}$/i.test(code)) return undefined;
  const { language } = new Intl.Locale(code);
  return language.length === 2 ? language : undefined;
}

function languageNamed(word: string): string | undefined {
  return Object.hasOwn(NAMES, word) ? NAMES[word] : undefined;
}

function wordsOf(name: string): string[] {
  return name.toLowerCase().split(/[^\p{L}\p{M}\p{N}]+/u).filter((w) => w.length > 0);
}

function unique(languages: string[]): string[] {
  return [...new Set(languages)];
}
