import React from "react";
import { AbsoluteFill, Audio, staticFile } from "remotion";
import { Cta, Home } from "./Closing";
import { Hook, Reveal } from "./Opening";
import { Folders, Names, Setup } from "./Setup";
import { TL } from "./timeline";
import { TvStage } from "./TvStage";
import { Backdrop, Finish } from "./ui";

export const PRODUCT_FPS = TL.fps;
export const PRODUCT_DURATION_FRAMES = TL.durationInFrames;

/**
 * MyTvFlix product film: narrated, scored and timed from src/product/timeline.json.
 * Regenerate the voice, music and timing with `npm run product:audio`.
 */
export const MyTvFlixProduct: React.FC = () => (
  <AbsoluteFill style={{ background: "#07090d" }}>
    <Backdrop />
    <Hook />
    <Reveal />
    <Setup />
    <Folders />
    <Names />
    <TvStage />
    <Home />
    <Cta />
    <Finish />
    <Audio src={staticFile("product-mix.wav")} />
  </AbsoluteFill>
);
