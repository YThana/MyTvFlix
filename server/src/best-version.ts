// Version selection: when a Movie or Episode has several Versions (files), the best one plays.
//
// Best = highest resolution (width × height), then highest bitrate. Bitrate is the file's
// average: its size over its duration. A Version that could not be probed counts as the
// lowest. Equal Versions are ordered by path, so the choice never flips between requests.

type Comparable = { path: string; size: number; durationSeconds: number | null; width: number | null; height: number | null };

/** The Versions ordered best first: the first one is the one that plays. */
export function bestFirst<V extends Comparable>(versions: V[]): V[] {
  return [...versions].sort(
    (a, b) => pixels(b) - pixels(a) || bitrate(b) - bitrate(a) || a.path.localeCompare(b.path),
  );
}

function pixels(v: Comparable): number {
  return (v.width ?? 0) * (v.height ?? 0);
}

/** Average bits per second over the whole file; 0 when the duration is unknown. */
function bitrate(v: Comparable): number {
  return v.durationSeconds ? (v.size * 8) / v.durationSeconds : 0;
}
