---
name: reels-rendering-quality-control
description: Renders and validates final vertical Reels, checking video format, scene timing, Vietnamese audio, subtitle synchronization, visual consistency, and export integrity. Use when implementing or running the rendering pipeline or reviewing generated MP4s.
---

# Reels Rendering and Quality Control

## Required inputs
- Approved script and storyboard.
- Generated scene assets.
- Final Vietnamese narration audio.
- Timed Vietnamese subtitles.
- Approved style profile and brand settings.
- Music asset with documented usage rights.

If a required input is missing, report the blocker. Do not silently create placeholder content in a production job.

## Rendering defaults
- Aspect ratio: 9:16.
- Resolution: 1080x1920.
- Frame rate: 30 fps.
- Container: MP4.
- Video: H.264.
- Audio: AAC.
- Target duration: approximately 24 seconds, flexible when narration requires it.

All settings must be configurable. Do not scatter export constants across modules.

## Procedure
1. Validate that every storyboard scene has a usable asset and narration time range.
2. Build a timeline from actual narration/subtitle timing.
3. Apply approved scene transitions and subtle motion (for example pan/zoom) without distracting from the story.
4. Add title and subtitles as render-time overlays to preserve Vietnamese text quality.
5. Respect safe areas for Facebook Reels UI overlays.
6. Mix narration and licensed music with intelligible voice priority; avoid clipping.
7. Render to a temporary output path, then validate before marking the job complete.
8. Validate:
   - file exists and is non-empty
   - MP4 is readable
   - resolution, aspect ratio, frame rate, codecs
   - duration is within configured tolerance
   - audio stream exists and is audible
   - no unintended black/frozen sections
   - subtitle timestamps fall within the audio/video timeline
   - no missing scene assets
9. Generate a QC report with pass/fail/warning for each check.
10. Only promote the temporary file to final output if required checks pass.

## Job reliability
- Use explicit job states, step-level logs, retry policy, and resumable execution.
- Make generation/rendering idempotent where possible.
- Do not mark failed steps as successful or hide provider errors.
- Keep intermediate assets and job metadata for debugging, with a configurable cleanup policy.

## Acceptance checks
- The final file meets the configured technical profile.
- Vietnamese narration and subtitles are synchronized.
- Visual continuity matches the approved style profile.
- Audio is clear and not clipped.
- QC results are visible to the user.
- Human preview/approval remains available before publishing.
