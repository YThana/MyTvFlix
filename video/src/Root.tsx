import React from "react";
import { Composition } from "remotion";
import { MyTvFlixPromo, PROMO_DURATION_FRAMES, PROMO_FPS } from "./MyTvFlixPromo";
import { MyTvFlixProduct, PRODUCT_DURATION_FRAMES, PRODUCT_FPS } from "./product/ProductFilm";

export const RemotionRoot: React.FC = () => (
  <>
    <Composition
      id="MyTvFlixPromo"
      component={MyTvFlixPromo}
      durationInFrames={PROMO_DURATION_FRAMES}
      fps={PROMO_FPS}
      width={1920}
      height={1080}
    />
    <Composition
      id="MyTvFlixProduct"
      component={MyTvFlixProduct}
      durationInFrames={PRODUCT_DURATION_FRAMES}
      fps={PRODUCT_FPS}
      width={1920}
      height={1080}
    />
  </>
);
