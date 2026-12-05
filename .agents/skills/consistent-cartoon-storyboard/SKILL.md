---
name: consistent-cartoon-storyboard
description: Converts an approved Vietnamese Reel script and reference-video style profile into a scene-by-scene storyboard and image prompts while preserving recurring character consistency. Use when planning scenes or generating visual assets.
---

# Consistent Cartoon Storyboard

## Preconditions
- Read the approved reference-video analysis and current brand/character profile.
- If either is missing, do not invent a final style. Produce a provisional storyboard and identify what needs approval.
- Use the approved Official Character Reference (`assets/characters/official/reference/official-character-reference.jpg` — Concept A: pure black-and-white minimalist round-head stickman, single black ink line body, mitten hands, flat semi-circle feet, no hoodie/no extra colors).

## Procedure
1. Split the narration into visual beats. Use only as many scenes as needed; 5–6 scenes is a starting point, not a hard limit.
2. Map each narration segment to one scene and define its approximate in/out time.
3. For every scene, specify:
   - purpose and narration segment
   - character action, emotion, pose, and screen position
   - environment and relevant props
   - composition, camera framing, and visual hierarchy
   - background and palette based on the approved style profile
   - motion/transition idea
   - image prompt and negative constraints
4. Repeat invariant character descriptors in every image prompt or use a supported reference-image/character-reference mechanism.
5. Avoid changing face shape, clothing, body proportions, line weight, or palette between scenes.
6. Ensure the image communicates the spoken idea. Do not add unrelated decorative scenes.
7. Keep text out of generated images unless the chosen image model reliably renders Vietnamese text. Prefer adding titles/subtitles during video rendering.
8. Use original scene compositions. Do not recreate exact frames from the reference video.
9. If image generation fails, record the failure and retry with a controlled prompt adjustment. Do not silently substitute unrelated stock images.

## Required storyboard output
A structured scene list with IDs, narration mapping, approximate duration, visual description, character state, image prompt, negative prompt, motion instruction, and continuity notes.

## Acceptance checks
- The recurring character is visually consistent across all scenes.
- Every scene supports the narration.
- The sequence has a clear beginning, development, and ending.
- Visual style matches the approved style profile rather than a generic AI illustration aesthetic.
- No unauthorized copied artwork or assets are used.
