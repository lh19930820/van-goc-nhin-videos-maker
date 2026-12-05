---
name: create-vgn-reel
description: Orchestrates the end-to-end creation of one original Vạn Góc Nhìn Vietnamese Reel from a topic through script, storyboard, visuals, voiceover, subtitles, rendering, and quality review. Use when the user asks to create or produce a Reel.
---

# Create One Vạn Góc Nhìn Reel

This skill coordinates focused skills. It does not replace them.

## Preconditions
1. Read the project rules.
2. Check whether the reference-video analysis, approved style profile, character profile, brand settings, and voice profile exist.
3. If the reference video has not been analyzed, invoke `reference-video-analysis` first and stop for approval.
4. If voice has not been auditioned/approved, invoke `vietnamese-voiceover-subtitles` for voice audition and stop for approval.
5. Do not proceed past missing user approvals.

## Pipeline
1. Confirm the topic and any optional constraints.
2. Invoke `vietnamese-reels-script` to create an original Vietnamese script.
3. Present the script and estimated duration for review when the user requests approval or when editorial direction is ambiguous.
4. Invoke `consistent-cartoon-storyboard` using the approved script and style profile.
5. Generate images through the configured provider adapter. Preserve character consistency and record asset provenance.
6. Invoke `vietnamese-voiceover-subtitles` to generate final narration and timed subtitles.
7. Invoke `reels-rendering-quality-control` to assemble, render, and validate the video.
8. Present the preview, QC report, and any warnings. Wait for human approval before publishing.
9. Do not auto-publish unless the user explicitly requests it and the official publishing integration is configured and verified.

## Job record
Track a unique job ID, input topic, script version, style profile version, provider/model/voice versions, generated asset IDs, step statuses, retry counts, output path, QC report, and approval status.

## Failure policy
- Stop at the failed stage and explain the cause.
- Retry only with a bounded, explicit retry policy.
- Reuse successful upstream outputs when safe; do not regenerate everything unnecessarily.
- Never fabricate a successful output or publish result.

## Final response format
Report:
- Reel job ID and topic
- Final duration and technical export profile
- Voice profile used
- Number of scenes
- Output/preview location
- QC pass/fail/warnings
- Whether human approval is pending
