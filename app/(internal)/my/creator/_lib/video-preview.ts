// Draw a poster thumbnail from a video file in the browser, for the drone-clip
// grid. We load the file into an off-document <video>, seek a little way in
// (past any black lead-in), and paint that frame onto a canvas.
//
// We use the DJI .LRF proxy, not the 4K original: the originals are 10-bit
// H.264, which browsers cannot decode, while the proxy is 8-bit H.264 in a
// plain MP4 that decodes fine. The .LRF has no video MIME by extension, so we
// re-type the blob as video/mp4 (a slice, so no full copy) to let the browser
// recognise it.

const MAX_EDGE = 480; // cap the poster so a wall of thumbnails stays light

export async function videoPosterUrl(file: File, seekTo = 1): Promise<string | null> {
  if (typeof document === "undefined") return null;
  return new Promise((resolve) => {
    const typed = file.slice(0, file.size, "video/mp4");
    const url = URL.createObjectURL(typed);
    const video = document.createElement("video");
    video.muted = true;
    video.preload = "metadata";
    (video as HTMLVideoElement & { playsInline: boolean }).playsInline = true;

    let settled = false;
    const finish = (result: string | null) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      URL.revokeObjectURL(url);
      video.removeAttribute("src");
      video.load();
      resolve(result);
    };
    const timer = setTimeout(() => finish(null), 8000);

    video.onloadedmetadata = () => {
      const dur = Number.isFinite(video.duration) ? video.duration : seekTo * 2;
      // Seek a little in, but never past the midpoint of a short clip.
      const t = Math.max(0, Math.min(seekTo, dur / 2));
      try {
        video.currentTime = t;
      } catch {
        finish(null);
      }
    };

    video.onseeked = () => {
      if (settled) return;
      const w = video.videoWidth;
      const h = video.videoHeight;
      if (!w || !h) return finish(null);
      const scale = Math.min(1, MAX_EDGE / Math.max(w, h));
      const canvas = document.createElement("canvas");
      canvas.width = Math.max(1, Math.round(w * scale));
      canvas.height = Math.max(1, Math.round(h * scale));
      const ctx = canvas.getContext("2d");
      if (!ctx) return finish(null);
      try {
        ctx.drawImage(video, 0, 0, canvas.width, canvas.height);
      } catch {
        return finish(null);
      }
      canvas.toBlob((blob) => finish(blob ? URL.createObjectURL(blob) : null), "image/jpeg", 0.8);
    };

    video.onerror = () => finish(null);
    video.src = url;
  });
}
