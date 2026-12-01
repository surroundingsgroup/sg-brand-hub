import { ImageResponse } from "next/og";
import { SG_MARK_AMBER } from "./pwa-mark";

// One drawing for every app-icon size: charcoal tile (SG brand kit #0F0F0F)
// with the Surroundings Group S-mark in amber (S-ribbon + two triangles),
// centered inside the safe zone so Android's maskable crop never clips it.
export function hubIcon(size: number): ImageResponse {
  return new ImageResponse(
    (
      <div
        style={{
          width: "100%",
          height: "100%",
          display: "flex",
          alignItems: "center",
          justifyContent: "center",
          background: "#0F0F0F",
        }}
      >
        {/* eslint-disable-next-line @next/next/no-img-element */}
        <img src={SG_MARK_AMBER} width={size * 0.72} height={size * 0.72} style={{ objectFit: "contain" }} alt="" />
      </div>
    ),
    { width: size, height: size }
  );
}
