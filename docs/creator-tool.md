# Creator footage-upload tool (Phase 1)

The Creator section takes over the post-shoot handoff. A creator picks a shoot
in the hub, drops the card folder, and the tool sorts the footage and uploads
it straight to Dropbox in the standard layout, then marks the project
footage-in on monday. Dropbox stays the storage.

Route group: `app/(internal)/my/creator/`, linked from My Surroundings.
Owner: Billy Pavlock. Pilot users: Billy and Austin Tompkins.

## The metadata finding that shaped the design

Section 9 of the build handoff made verifying the camera tags the first task.
`scripts/creator-metadata-reader.mjs` reads a real card (uses `ffprobe` and
`exiftool`) and prints, per file, camera / fps / resolution / gamma / flag /
rating and where each value was read from.

Run against real cards on 2026-12-01 (A7S III clips, A7 III photos), it found:

- Camera, fps, resolution, and gamma read cleanly from the Sony sidecar XML
  (`C####M01.XML`).
- **There is no OK / NG / Keep clip flag on the A7 III, A7S III, or FX3.** That
  flag is an XDCAM / FX6-class camcorder feature; these mirrorless bodies do not
  write it. No flag/mark/status element in the sidecar, no shot marks, and all
  sidecars are structurally identical. In-camera photo ratings were all 0 and
  the A7 III may not support them at all.

So selects cannot come from the files. They come from the creator's **pick in
the hub** instead (today creators eyeball and drag in Finder). With no pick,
everything files as Unflagged and still uploads. On-Camera and B-Roll stay
split. To re-check a card at any time:

```bash
node scripts/creator-metadata-reader.mjs /path/to/card --full
```

## How it works

- **Pure planner** `lib/creator/plan.ts`: takes the scanned files plus the
  creator's picks and returns where each file lands, what is skipped, and the
  per-folder summary. No browser or Dropbox imports, so a future Mac helper app
  can reuse it.
- **Reading the card**: `_lib/scan.ts` uses the File System Access API
  (`showDirectoryPicker`, Chrome on Mac) to read the card in place. It never
  writes, moves, or deletes anything. It reads only the small Sony sidecar XML
  (camera/fps/resolution/gamma) and each file's size; the big media is streamed
  later, never held in memory.
- **Upload** `_lib/dropbox-upload.ts`: the server mints a short-lived Dropbox
  token (`/api/creator/dropbox-token`) from the existing refresh token; the
  browser uploads with Dropbox upload sessions in 48 MB chunks, a few files in
  parallel, and verifies each file's `content_hash` (computed during the
  upload, no second read). A manifest in Supabase lets a closed tab resume and
  skip finished files. Pause/resume supported.
- **Dropbox folder**: found from the monday All Projects column `text_mm7fcj2p`
  (`/api/creator/resolve-folder`). Project folders are never created (only the
  empty `Processed` folder, reserved for Phase 2). A missing or unknown path
  stops with a message.
- **Finish** `/api/creator/complete`: posts one monday update ("Raw footage
  uploaded" with counts and the folder link), ensures `Processed`, and
  finalizes the record. Idempotent, so a resumed tab never double-posts.
  Editors are not tagged and the Brief tool is not touched; the Done screen has
  a button to open Editor Direction in the Brief tool.

### Sorting (from metadata + picks)

| Signal | Lands in |
|---|---|
| Clip picked On-Camera | `RAW/<Camera> (<initials>)/On-Camera` |
| Clip picked B-Roll | `RAW/<Camera> (<initials>)/B-Roll Selects` |
| Clip, no pick | `RAW/<Camera> (<initials>)/Unflagged` |
| Clip picked NG | not uploaded, listed in the summary |
| Drone video and photos | `RAW/Drone (<initials>)` |
| External audio | `RAW/Audio` |
| Photos | `RAW/Photos (<initials>)` |
| Photos picked as selects | also copied to `Photo Selects (<initials>)` |

Camera labels: `ILCE-7M3` = A7 III, `ILCE-7SM3` = A7S III, `ILME-FX3` = FX3
(extend `CAMERA_LABELS` in `plan.ts`). Initials come from the signed-in user's
`team_profiles` name. Sony per-clip thumbnails (`M4ROOT/THMBNL`) are ignored.

## Data

Migration `supabase/migrations/20261201000000_creator_uploads.sql`:
`creator_uploads` (one per drop) and `creator_upload_files` (one per file, with
the resume state and the metadata read off the card, the seed for the later
archive index). RLS is by email; Billy and Justin can read all. No roles
system.

## Testing the end to end

1. Apply the migration to the database.
2. Confirm the Dropbox env vars are set (`DROPBOX_APP_KEY`,
   `DROPBOX_APP_SECRET`, `DROPBOX_REFRESH_TOKEN`, `DROPBOX_ROOT_PATH`, and
   optionally `DROPBOX_TEAM_NAMESPACE_ID`), plus `MONDAY_API_TOKEN` and
   `MONDAY_BOARD_ID_ALL_PROJECTS`.
3. In Chrome on a Mac, open `/my/creator`, pick a shoot, and choose a small
   card folder. Use a scratch project folder on monday, not a live client.
4. Check the plan (counts per destination, NG/deselected skipped, anything
   unrecognized), start the upload, and pause and resume partway.
5. Confirm in Dropbox that every file is in the right subfolder, NG clips are
   absent, one monday update was posted, and the `creator_uploads` record
   matches.

## Known limitations and Phase 2

- Both clips and photos show thumbnails in the picker. Photo thumbnails come
  from the JPEG preview embedded in the ARW (parsed out of the raw's TIFF
  structure, `_lib/raw-preview.ts`); the grid decodes them lazily as they
  scroll in and renders in pages, so thousands of photos stay responsive.
- Resume after a full page reload restarts any file that was mid-upload (the
  manifest still skips finished files). In-session pause/resume is exact.
- Phase 2 (out of scope here): an always-on office Mac watches for finished
  `creator_uploads`, pulls the selects, and writes to `Processed` (convert
  S-Log3, slow 60 fps non-On-Camera clips, leave 24 fps and talking clips).
