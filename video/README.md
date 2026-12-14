# MyTvFlix videos

Remotion projects for the website's films. Run everything from this folder after `npm install`.

## Product film (`MyTvFlixProduct`, 1:21, narrated)

The voice, score, sound design and timing all come from one script,
[`scripts/product_audio.py`](scripts/product_audio.py). It:

1. speaks each narration cue with [Kokoro](https://github.com/thewh1teagle/kokoro-onnx), an offline neural voice (the model downloads once into `.cache/`),
2. aligns every word with Whisper, so animations land on the word,
3. composes the music and sound effects to those times, ducks them under the voice and masters to about −15 LUFS,
4. writes `public/product-mix.wav`, `src/product/timeline.json` and the website captions `../website/assets/mytvflix-product.vtt`.

```sh
npm run product:audio    # needs uv (https://docs.astral.sh/uv/); rerun after editing CUES
npm run studio           # preview and scrub in Remotion Studio
npm run product:render   # → ../website/assets/mytvflix-product.mp4
npm run product:poster   # → ../website/assets/mytvflix-product-poster.jpg
node scripts/stills.mjs <dir> 12.5 40 …   # quick QA stills at given seconds
```

Change the narration by editing `CUES` in `scripts/product_audio.py`. Scenes read their timing from
`timeline.json` by cue and event name, so they follow the new words. Set `MYTVFLIX_VOICE` (for
example `am_michael` or `bf_emma`) or `MYTVFLIX_VOICE_SPEED` to try another voice.

## Promo (`MyTvFlixPromo`, 0:28, music only)

```sh
npm run audio && npm run render && npm run poster
```
