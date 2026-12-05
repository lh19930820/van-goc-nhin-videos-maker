---
name: reference-video-analysis
description: Inspects the user's sample Reel and converts its visual, editorial, narration, subtitle, and audio characteristics into a measurable style specification. Use before designing or changing storyboard, image generation, voice, subtitle, or rendering behavior.
---

# Reference Video Analysis

## Goal
Create a grounded, reusable style specification from the actual user-provided reference video. Do not rely on memory, filename, or a textual description when the video file is available.

## Preconditions
1. Locate the actual video file in the current workspace.
2. If it is missing, ask the user to add it. Do not fabricate an analysis.
3. Inspect metadata and representative frames; inspect the full timeline when needed.
4. Listen to the audio or use speech transcription/audio analysis when available. Clearly label anything that could not be verified.

## Procedure
1. Record technical metadata: duration, dimensions, aspect ratio, frame rate, video/audio codecs, audio sample rate, and channel count.
2. Divide the video into meaningful scenes. Record approximate start/end time and the visual change in each scene.
3. Analyze the visual language:
   - illustration/rendering style
   - palette and contrast
   - character silhouette, proportions, clothing, face, and recurring details
   - backgrounds, props, composition, and camera framing
   - title placement, typography, colors, outline/shadow, and safe margins
   - subtitle position, typography, line length, emphasis, and timing
   - transitions, zoom/pan, motion, and pacing
4. Analyze audio:
   - language and pronunciation
   - perceived voice gender/presentation, pitch, pace, energy, emotional tone
   - narration-to-music balance
   - music mood, rhythm, and transition points
5. Separate findings into:
   - Observed: directly verified from the file
   - Estimated: approximate measurements
   - Unknown: cannot be established reliably
   - Recommendation: proposed implementation choice
6. Create or update `docs/13-reference-video-analysis.md`.
7. Create a concise machine-readable style profile only after the user approves the analysis. Keep it versioned and editable; do not bury style settings in code constants.
8. Present a short confirmation summary and ask the user to approve the style profile before implementation.

## Required deliverable
The report must include a scene breakdown table, technical metadata, visual rules, narration/audio rules, subtitle/title rules, reusable character constraints, uncertainties, and acceptance checks.

## Acceptance checks
- Every claim about the sample is supported by inspection.
- Unknown details are explicitly marked unknown.
- The analysis distinguishes style inspiration from copying protected expression/assets.
- The resulting style profile is actionable for storyboard, image, voice, subtitle, and rendering modules.
