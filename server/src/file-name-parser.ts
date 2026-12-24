// File Name Parser: turns a messy video file name (and the folders it sits in)
// into a guess of what it is: a Movie with a clean title and optional year, or
// an Episode of a Series with its season and episode numbers. Pure: no I/O.
import { languagesInFolderName, languagesInTags, type NamedLanguages } from "./language-hints.js";

export type MovieGuess = { kind: "movie"; title: string; year?: number };
export type EpisodeGuess = {
  kind: "episode";
  seriesTitle: string;
  seriesYear?: number;
  season: number;
  episode: number;
};
export type FileNameGuess = MovieGuess | EpisodeGuess;

/**
 * @param relativePath the video's path inside its Media Folder, with "/" separators,
 *   e.g. "Breaking Bad/Season 1/E01.mkv". Folder names supply the series title when
 *   the file name lacks one.
 */
export function parseFileName(relativePath: string): FileNameGuess {
  const segments = relativePath.split("/").filter((s) => s.length > 0);
  const fileName = segments.pop() ?? "";
  const folders = segments;
  const baseName = withoutSitePrefix(fileName.replace(/\.[A-Za-z0-9]{2,4}$/, ""));
  const name = spaced(baseName);

  const code = episodeCode(name);
  const seasonFromFolder = seasonFolderNumber(folders);
  if (code || seasonFromFolder !== undefined) {
    const before = code ? name.slice(0, code.index) : "";
    const season = code?.season ?? seasonFromFolder!;
    const episode = code?.episode ?? looseEpisodeNumber(name);
    if (episode !== undefined) {
      // The series title comes from the file name, or from the folders when the name has none.
      const fromName = cleanTitle(before);
      const series = fromName.title ? fromName : seriesFolderTitle(folders);
      if (series?.title) {
        return { kind: "episode", seriesTitle: series.title, seriesYear: series.year, season, episode };
      }
    }
  }

  const movie = cleanTitle(name);
  return { kind: "movie", title: movie.title || name.trim() || fileName, year: movie.year };
}

/**
 * What the file's name and then each folder it is in (nearest first) say about language.
 * Only tags count, not the title itself: "English Vinglish (2012) Hindi" is Hindi.
 *
 * @param path like parseFileName's, but may start with the Media Folder's own name,
 *   e.g. "Tamil Movies/Vikram (2022).mkv".
 */
export function namedLanguages(path: string): NamedLanguages[] {
  const [file = "", ...folders] = path.split("/").filter((s) => s.length > 0).reverse();
  const name = spaced(withoutSitePrefix(file.replace(/\.[A-Za-z0-9]{2,4}$/, "")));
  return [
    languagesInTags(tagsOf(name)),
    ...folders.map((folder) => {
      const folderName = spaced(withoutSitePrefix(folder));
      const sorting = languagesInFolderName(folderName);
      return sorting.languages.length > 0 || sorting.dubbed ? sorting : languagesInTags(tagsOf(folderName));
    }),
  ];
}

/** Everything in a name that comes after its title: for an Episode, around its episode code. */
function tagsOf(name: string): string {
  const code = episodeCode(name);
  if (!code) return cleanTitle(name).tags;
  // What follows the code is an Episode's name and tags; the code stands in for the title.
  return `${cleanTitle(name.slice(0, code.index)).tags} ${cleanTitle(name.slice(code.index).replace(/^s(\d+)[\s.]+e/i, "s$1e")).tags}`;
}

// ---------------------------------------------------------------------------
// Episode codes and Season folders

type EpisodeCode = { season: number; episode: number; index: number };

function episodeCode(name: string): EpisodeCode | undefined {
  // S01E02, s1e2, S01 E02, S01.E02, S01EP02
  const sxe = /(?<![\p{L}\p{N}])s(\d{1,2})[\s.]*e(?:p)?(\d{1,3})(?!\d)/iu.exec(name);
  if (sxe) return { season: Number(sxe[1]), episode: Number(sxe[2]), index: sxe.index };
  // 1x02 (but not a resolution such as 1920x1080)
  const nxn = /(?<![\p{L}\p{N}])(\d{1,2})x(\d{2,3})(?![\p{L}\p{N}])/iu.exec(name);
  if (nxn) return { season: Number(nxn[1]), episode: Number(nxn[2]), index: nxn.index };
  return undefined;
}

const SEASON_FOLDER = /^(?:season|series|s)\s*(\d{1,2})(?!\d)/i;

/** The season number of the nearest "Season 1" / "S01" folder the file is in. */
function seasonFolderNumber(folders: string[]): number | undefined {
  const parent = folders.at(-1);
  if (parent === undefined) return undefined;
  const match = SEASON_FOLDER.exec(spaced(withoutSitePrefix(parent)).trim());
  return match ? Number(match[1]) : undefined;
}

/** "E01", "Ep 3", "Episode 3" or a leading "01 - …" in a file inside a Season folder. */
function looseEpisodeNumber(name: string): number | undefined {
  const marked = /(?<![\p{L}\p{N}])e(?:p(?:isode)?)?\s*(\d{1,3})(?!\d)/iu.exec(name);
  if (marked) return Number(marked[1]);
  const leading = /^\s*(\d{1,3})(?!\d)/.exec(name);
  return leading ? Number(leading[1]) : undefined;
}

/** The nearest folder above the file (skipping Season folders) that names the Series. */
function seriesFolderTitle(folders: string[]): { title: string; year?: number } | undefined {
  for (const folder of [...folders].reverse()) {
    const name = spaced(withoutSitePrefix(folder));
    if (SEASON_FOLDER.test(name.trim())) continue;
    const code = episodeCode(name);
    const cleaned = cleanTitle(code ? name.slice(0, code.index) : name);
    if (cleaned.title) return cleaned;
  }
  return undefined;
}

// ---------------------------------------------------------------------------
// Cleaning a title

/** Site prefixes such as "www.1TamilMV.fr - " or "[www.Torrenting.com] - ". */
function withoutSitePrefix(name: string): string {
  return name
    .replace(/^\s*[[(]\s*(?:www\.)?[\w-]+(?:\.[\w-]+)*\.[a-z]{2,6}\s*[\])]\s*[-–—:_.]*\s*/i, "")
    .replace(/^\s*www\.[\w-]+(?:\.[\w-]+)*\.[a-z]{2,6}\s*[-–—:_]*\s*/i, "")
    .replace(/^\s*[\w-]+\.(?:com|net|org|fr|ws|xyz|lat|to|me|in|cc|co|io|tv|info|biz|mx|lol|pw|se|nz|ms|li|bz|uk|pics|ink|ru|live|art|boo|win|vip|sbs|cfd|bond|life|club|plus|onl|dad|guru|band|wtf)\s+[-–—:]\s*/i, "");
}

/** Makes dot- or underscore-separated names ("Black.Gold.2026.1080p") use spaces. */
function spaced(name: string): string {
  let text = name.replace(/_/g, " ");
  const spaces = (text.match(/ /g) ?? []).length;
  const dots = (text.match(/\./g) ?? []).length;
  // Keep dots in small decimals (5.1, 1.5GB, AAC2.0) and in names that already use spaces
  // (Mr. Smith), but not between other numbers ("2023.1080p").
  if (dots > spaces) text = text.replace(/(?<!(?<!\d)\d{1,2})\.|\.(?!\d{1,2}(?!\d))/g, " ");
  return text.replace(/\s+/g, " ");
}

const YEAR = /^(?:19|20)\d{2}$/;

/** Tags that always end the title: quality, source, codec, audio, sizes, subtitles, most language names. */
const STRONG_TAG = new RegExp(
  "^(?:" +
    [
      // resolution and quality
      "\\d{3,4}[pi]", "\\d{3,4}x\\d{3,4}", "4k", "8k", "uhd", "fhd", "hdr(?:10\\+?)?", "dv", "sdr", "10bit", "8bit", "hq", "hd",
      // source
      "hd-?rip", "web-?rip", "web-?dl", "web", "blu-?ray", "br-?rip", "bd-?rip", "dvd-?rip", "dvd-?scr", "dvd", "hdtv",
      "hd-?cam", "cam-?rip", "hd-?ts", "hd-?tc", "pre-?dvd", "remux", "untouched", "proper", "repack",
      "extended", "unrated", "uncut", "imax", "hybrid", "amzn", "nf", "hotstar", "zee5", "sonyliv",
      // video codec
      "x\\.?26[45]", "h\\.?26[45]", "hevc", "avc", "xvid", "divx", "av1", "vp9",
      // audio
      "aac(?:\\d\\.\\d)?", "ac3", "e-?ac3", "dd\\+?(?:\\d\\.\\d)?", "ddp(?:\\d\\.\\d)?", "dts(?:-?hd)?(?:-?ma)?", "truehd",
      "atmos", "mp3", "flac", "opus", "\\d\\.\\d", "\\d+kbps", "\\d\\.\\dch",
      // sizes
      "\\d+(?:\\.\\d+)?(?:gb|mb)",
      // subtitles
      "e?subs?", "msubs?", "hc", "hardsubs?",
      // languages
      "tamil", "telugu", "hindi", "malayalam", "kannada", "bengali", "marathi", "punjabi", "tam", "tel", "hin", "mal", "kan",
      "dubbed", "multi",
    ].join("|") +
    ")$",
  "i",
);

/** Tags that are also ordinary title words: they end the title only when followed by more tags. */
const WEAK_TAG = /^(?:true|org|original|dual|audio|english|eng|korean|japanese|chinese|french|spanish|german)$/i;

/**
 * Cleans a raw name into a title and optional year: strips bracketed noise and
 * everything from the first year or tag onwards. `tags` is that noise and what
 * comes after the title.
 */
function cleanTitle(raw: string): { title: string; year?: number; tags: string } {
  // Brackets: a year in brackets is kept as a year; any other bracketed text is noise
  // that ends the title. An unclosed bracket swallows the rest of the name.
  type Token = { kind: "word" | "year" | "noise"; text: string };
  const tokens: Token[] = [];
  for (const match of raw.matchAll(/[[(]([^\])]*)(?:[\])]|$)|[^\s[(]+/g)) {
    const inner = match[1]?.trim();
    if (inner === undefined) tokens.push({ kind: "word", text: match[0] });
    else tokens.push({ kind: YEAR.test(inner) ? "year" : "noise", text: inner });
  }

  // The title ends at the first tag or noise group (never at the very first word).
  // A weak tag ("True", "English") ends it only when more tags follow it.
  const bare = (t: Token) => t.text.replace(/^[-–—]+|[-–—,]+$/g, "");
  const isTag = (i: number): boolean => {
    const token = tokens[i];
    if (!token) return false;
    if (token.kind === "noise") return true;
    if (token.kind !== "word") return false;
    if (STRONG_TAG.test(bare(token))) return true;
    if (WEAK_TAG.test(bare(token))) {
      const next = tokens[i + 1];
      return next === undefined || next.kind === "year" || YEAR.test(next.text) || isTag(i + 1);
    }
    return false;
  };
  let end = tokens.length;
  for (let i = 1; i < tokens.length; i++) {
    if (isTag(i)) {
      end = i;
      break;
    }
  }

  // Year: a bracketed one wins; otherwise the last plain year before the tags,
  // as long as some title is left in front of it ("1917 2019", "Blade Runner 2049 2017").
  let yearIndex = -1;
  for (let i = 1; i < end; i++) {
    if (tokens[i]!.kind === "year") {
      yearIndex = i;
      break;
    }
    if (YEAR.test(tokens[i]!.text)) yearIndex = i;
  }
  const title = tokens
    .slice(0, yearIndex > 0 ? yearIndex : end)
    .filter((t) => t.kind === "word")
    .map((t) => t.text)
    .join(" ")
    .replace(/(?:^|\s)[-–—]+(?=\s|$)/g, " ")
    .replace(/^[\s\-–—:,.]+|[\s\-–—:,]+$/g, "")
    .replace(/\s+/g, " ")
    .trim();
  const tags = tokens
    .filter((t, i) => t.kind === "noise" || (t.kind === "word" && i >= end))
    .map((t) => t.text)
    .join(" ");
  return { title, year: yearIndex > 0 ? Number(tokens[yearIndex]!.text) : undefined, tags };
}
