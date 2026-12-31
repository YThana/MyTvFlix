// Reads the fragmented MP4 that ffmpeg writes to a pipe, as it comes: first the header (what every
// piece needs), then one fragment per keyframe, each with when its picture is first shown.

export type Fragment = {
  data: Buffer;
  /** When its first picture is shown, in seconds; undefined for a fragment with sound only. */
  shownAt: number | undefined;
};

export class FragmentReader {
  private chunks: Buffer[] = [];
  private length = 0;
  /** Bytes needed before there is anything more to read. */
  private needed = 8;
  private header: Buffer[] = [];
  private headerDone = false;
  private timescale = 1;
  private moof: Buffer | undefined;

  constructor(
    private readonly onHeader: (header: Buffer) => void,
    private readonly onFragment: (fragment: Fragment) => void,
  ) {}

  push(chunk: Buffer): void {
    this.chunks.push(chunk);
    this.length += chunk.length;
    if (this.length < this.needed) return;
    let data = this.chunks.length === 1 ? this.chunks[0]! : Buffer.concat(this.chunks);
    while (data.length >= 8) {
      const size = data.readUInt32BE(0);
      if (size < 8) throw new Error("Unexpected MP4 box from ffmpeg");
      if (data.length < size) break;
      // Copied out, so that a small piece doesn't hold on to the whole chunk it came in.
      this.box(data.toString("latin1", 4, 8), Buffer.from(data.subarray(0, size)));
      data = data.subarray(size);
    }
    this.chunks = data.length > 0 ? [data] : [];
    this.length = data.length;
    this.needed = data.length >= 8 ? data.readUInt32BE(0) : 8;
  }

  private box(type: string, data: Buffer): void {
    if (type === "ftyp" || type === "moov") {
      this.header.push(data);
      if (type === "moov" && !this.headerDone) {
        this.headerDone = true;
        this.timescale = videoTimescale(data);
        this.onHeader(Buffer.concat(this.header));
      }
    } else if (type === "moof") {
      this.moof = data;
    } else if (type === "mdat" && this.moof) {
      const time = firstShown(this.moof);
      this.onFragment({ data: Buffer.concat([this.moof, data]), shownAt: time === undefined ? undefined : time / this.timescale });
      this.moof = undefined;
    }
  }
}

/** ffmpeg numbers the tracks as they are mapped, and the video is mapped first. */
const VIDEO_TRACK = 1;

/** The boxes inside a box, from [start]: their type, and where their content is. */
function* boxesIn(data: Buffer, start: number, end: number): Generator<{ type: string; from: number; to: number }> {
  for (let at = start; at + 8 <= end; ) {
    const size = data.readUInt32BE(at);
    if (size < 8) return;
    yield { type: data.toString("latin1", at + 4, at + 8), from: at + 8, to: at + size };
    at += size;
  }
}

/** The video track's units of time per second (moov → first trak → mdia → mdhd). */
function videoTimescale(moov: Buffer): number {
  for (const trak of boxesIn(moov, 8, moov.length)) {
    if (trak.type !== "trak") continue;
    for (const mdia of boxesIn(moov, trak.from, trak.to)) {
      if (mdia.type !== "mdia") continue;
      for (const mdhd of boxesIn(moov, mdia.from, mdia.to)) {
        if (mdhd.type === "mdhd") return moov.readUInt32BE(mdhd.from + (moov[mdhd.from] === 1 ? 20 : 12));
      }
    }
  }
  throw new Error("No video track from ffmpeg");
}

/** When the fragment's first picture is shown: its decode time (tfdt) plus the picture's own offset (trun). */
function firstShown(moof: Buffer): number | undefined {
  for (const traf of boxesIn(moof, 8, moof.length)) {
    if (traf.type !== "traf") continue;
    let decodeTime = 0;
    for (const box of boxesIn(moof, traf.from, traf.to)) {
      if (box.type === "tfhd" && moof.readUInt32BE(box.from + 4) !== VIDEO_TRACK) break;
      if (box.type === "tfdt") {
        decodeTime = moof[box.from] === 1 ? Number(moof.readBigUInt64BE(box.from + 4)) : moof.readUInt32BE(box.from + 4);
      }
      if (box.type === "trun") return decodeTime + firstOffset(moof, box.from);
    }
  }
  return undefined;
}

function firstOffset(moof: Buffer, trun: number): number {
  const flags = moof.readUInt32BE(trun) & 0xffffff;
  if (!(flags & 0x800)) return 0; // no offsets: shown when decoded
  let at = trun + 8;
  for (const field of [0x1, 0x4, 0x100, 0x200, 0x400]) if (flags & field) at += 4;
  return moof.readInt32BE(at);
}
