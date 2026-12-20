# ClipVault Domain Glossary

ClipVault is a local-first Windows desktop curation studio where an external AI **Agent** turns short-video bookmarks into structured **Knowledge Cards** and playable local **Cinema Rooms**.

## Language

### Core Content & Curation

**Knowledge Card**:
A structured record distilled from a single short video or multi-image note, combining a **Memory Hook**, **Key Points**, **Plain Explainer**, **Keyframes**, **Hot Comments**, and optional local video playback.
_Avoid_: Post, record, note item, summary object

**Memory Hook**:
The one-to-two-line core takeaway displayed on the face of a **Knowledge Card** so the user immediately recalls why they saved the video without re-watching it.
_Avoid_: Abstract, intro, description, meta blurb

**Penetration Level**:
The depth tier (`L4`, `L3`, `L2`, `L1`, `L0`) measuring how thoroughly a video was analyzed—from full audio transcription plus visual **Keyframes** (`L4`) down to metadata-only fallback (`L1`) or cold-archive catalog entry (`L0`).
_Avoid_: Quality score, parse level, depth grade

**Cold Archive**:
Historical bookmarks that were indexed in metadata (`L0`) without deep transcription or local video caching, keeping the active library lean while remaining searchable for on-demand penetration.
_Avoid_: Trash, ignored items, backup table

**Cinema Room**:
The dual-pane reading and playback workspace of a **Knowledge Card**: local video player with an **Optical Timeline Ruler** on the left, synchronized **Key Points**, **Plain Explainer**, **Hot Comments**, and transcript on the right.
_Avoid_: Detail modal, drawer popup, video page

**Optical Timeline Ruler**:
The 92-tick precision video progress dial inside the **Cinema Room**, marking every AI **Key Point** with a 3-bar amber cluster and tracking the active playback position with a crimson playhead peak.
_Avoid_: Scrub bar, slider, progress line

### Creators & Viewing Focus

**Followed Creator**:
A creator explicitly tracked by the user in the **Creator Zone**, for whom the **Agent** selects up to 15 standout works from the past year plus all new uploads within the last 48 hours.
_Avoid_: Subscribed channel, VIP user, whitelist author

**Creator Zone**:
The dedicated full-screen iOS-style stacked deck showcasing works from **Followed Creators** ordered from newest (left) to oldest (right).
_Avoid_: Author tab, feed page

**Viewing Focus**:
User-controlled foreground display preferences—such as **Pinned Favorites** (prioritized categories/creators) and **Snoozed Items** (temporarily hidden categories, creators, or already-watched videos)—that clean up the screen without altering or stopping background **Agent** penetration.
_Avoid_: Blacklist, whitelist, ban list, block rule

**Snoozed Item**:
A category, creator, or individual video hidden from the current view by the user's **Viewing Focus**, defaulting to automatic reset on next app launch unless the user opts to remember it.
_Avoid_: Deleted item, blocked author, muted forever

**Pinned Favorite**:
A category or creator highlighted in **Viewing Focus** so its **Knowledge Cards** surface first during browsing.
_Avoid_: Whitelist, forced filter

### Agent Autonomy & Reliability

**Agent**:
Any external AI assistant (e.g. Doubao, Codex, Claude, DeepSeek Harness, Antigravity) connected to ClipVault via CLI or MCP to scan, download, transcribe, curate, and maintain the local library on the user's behalf.
_Avoid_: Bot, crawler, script

**Batch Contract**:
A small-chunk work package (default 3 videos per batch) that injects editorial rules and the user's style memory inline before the **Agent** writes summaries, preventing context drift.
_Avoid_: Prompt template, job payload

**Editorial Gate**:
The hard server-side validation check run before committing **Knowledge Cards** that rejects incomplete, hashtag-polluted, boilerplate, or timestamp-missing batches.
_Avoid_: Linter, warning check

**Repair Queue**:
The self-healing inventory of defective **Knowledge Cards** (`l1_degraded`, `duration_mismatch`, `missing_video`, `weak_keyframes`) queued for automatic re-fetch or precision **Keyframe** re-extraction by the **Agent**.
_Avoid_: Error log, failed list

**Storage Guard**:
The disk-usage monitor tracking total app, database, and local MP4 footprint against user-configured warning thresholds (`1G`/`3G`/`5G`/`8G`) and a ceiling (`10G` default), trimming oldest cached MP4 files while permanently preserving **Knowledge Cards** and **Keyframes**.
_Avoid_: Cache cleaner, disk quota

**Interactive Tour**:
The optional first-run guided walkthrough (`skip` / `brief` / `detailed`) using a soft dimmed backdrop with a luminous pink-rimmed heart spotlight and a built-in playable **Demo Video**.
_Avoid_: Pop-up tutorial, wizard
