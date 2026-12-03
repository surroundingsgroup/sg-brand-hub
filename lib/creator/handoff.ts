// Compose the editor handoff from the creator's post-shoot review: map the
// per-file stars, selects and notes onto each brief deliverable's "Creator
// Post-Shoot Notes". Pure (no I/O). The Hub POSTs the result to the Brief tool's
// /api/creator-handoff, which fills the Editor Direction tab.
//
// The mapping is a sensible first pass that the creator reviews and tweaks in
// the Editor Direction tab before syncing; it is not meant to be final prose.

import type { ScannedFile, FilePick } from "./plan";

// A deliverable to hand off, as read from the brief / its monday sub-item.
export type HandoffDeliverable = {
  subitemId?: string | null;
  type: string; // e.g. "Social Drone Reel", "Photos", "Micro Content", "Raw Video Files", "Main Video"
  title?: string | null;
};

export type DeliverableNote = {
  subitem_id: string | null;
  type: string;
  creator_notes: string;
};

export type HandoffInput = {
  files: ScannedFile[]; // the included files (what will upload)
  picks: Record<string, FilePick>;
  stars: Record<string, boolean>;
  comments: Record<string, string>;
};

const isPhoto = (type: string) => /photo/i.test(type);
const isDrone = (type: string) => /drone/i.test(type);
const isRaw = (type: string) => /footage|raw/i.test(type);

/** Per-deliverable Creator Post-Shoot Notes, matched to the deliverable's type. */
export function buildDeliverableNotes(input: HandoffInput, deliverables: HandoffDeliverable[]): DeliverableNote[] {
  const { files, picks, stars, comments } = input;
  const noteOf = (rp: string) => (comments[rp] ?? "").trim();
  const bullets = (list: ScannedFile[]) =>
    list
      .map((f) => {
        const n = noteOf(f.relativePath);
        return `- ${f.name}${n ? ` — ${n}` : ""}`;
      })
      .join("\n");

  const clips = files.filter((f) => f.kind === "video");
  const droneClips = clips.filter((f) => f.isDrone);
  const camClips = clips.filter((f) => !f.isDrone);
  const photos = files.filter((f) => f.kind === "photo");
  const selectedPhotos = photos.filter((f) => picks[f.relativePath] === "select");
  const starred = (list: ScannedFile[]) => list.filter((f) => stars[f.relativePath]);
  const plural = (n: number, one: string, many = one + "s") => `${n} ${n === 1 ? one : many}`;

  return deliverables.map((d) => {
    const lines: string[] = [];
    if (isPhoto(d.type)) {
      lines.push(`${plural(photos.length, "photo")} uploaded, ${plural(selectedPhotos.length, "select")}.`);
      if (selectedPhotos.length) lines.push(`Selects:\n${bullets(selectedPhotos)}`);
    } else {
      // Video-type deliverable: pick the relevant clip pool.
      const pool = isDrone(d.type) ? droneClips : isRaw(d.type) ? clips : camClips.length ? camClips : clips;
      const keepers = starred(pool);
      lines.push(`${plural(pool.length, "clip")}${isDrone(d.type) ? " (drone)" : ""} uploaded, ${plural(keepers.length, "starred", "starred")}.`);
      if (keepers.length) lines.push(`Starred keepers:\n${bullets(keepers)}`);
    }
    // Any file notes not already surfaced above, so nothing the creator typed is lost.
    const surfaced = new Set<string>();
    (isPhoto(d.type) ? selectedPhotos : starred(isDrone(d.type) ? droneClips : clips)).forEach((f) => surfaced.add(f.relativePath));
    const otherNotes = files.filter((f) => !surfaced.has(f.relativePath) && noteOf(f.relativePath));
    if (otherNotes.length) lines.push(`Other notes:\n${bullets(otherNotes)}`);

    return { subitem_id: d.subitemId ?? null, type: d.type, creator_notes: lines.join("\n\n") };
  });
}
