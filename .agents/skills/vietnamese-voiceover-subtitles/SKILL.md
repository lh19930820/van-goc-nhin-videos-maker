---
name: vietnamese-voiceover-subtitles
description: Produces Vietnamese narration audio and accurately synchronized Vietnamese subtitles, with a female Southern-preferred voice profile. Use when selecting/testing TTS voices, generating voiceover, transcribing audio, or creating subtitle timing.
---

# Vietnamese Voiceover and Subtitles

## Voice requirements
- Default preference: female Vietnamese voice; Southern Vietnamese pronunciation is preferred.
- A voice ID or provider label is not proof of a Southern accent. Audition sample phrases and obtain user approval.
- Keep the voice natural, clear, warm, conversational, and suitable for reflective short-form content.
- Store provider, voice ID, settings, sample approval, and usage/license notes in editable configuration.
- Never hardcode a voice ID throughout the codebase.
- Verify current provider terms, availability, rate limits, and commercial-use rights before production use. An unofficial or free endpoint is not automatically reliable or commercially licensed.

## Procedure
1. Check the approved voice profile. If none exists, generate short audition samples from the same Vietnamese test paragraph for candidate voices.
2. Ask the user to approve the voice before treating it as default.
3. Generate narration from the final approved script, not from an earlier draft.
4. Save audio metadata and provider/job identifiers.
5. Create subtitle segments from actual audio timing. Prefer word-level timestamps from a reliable alignment/transcription method; otherwise use phrase-level timestamps and validate them by playback.
6. Preserve Vietnamese diacritics and punctuation. Split captions into readable phrases; do not display long paragraphs.
7. Apply subtitle typography, position, emphasis, and safe margins from the approved reference style.
8. Mix voice and background music so narration remains clearly intelligible.
9. Re-render subtitles/audio whenever the narration changes.

## Failure handling
- Handle unavailable voices, provider timeouts, malformed audio, pronunciation errors, and alignment failures explicitly.
- Do not claim synchronization based only on dividing total duration evenly across sentences.
- Do not stretch or truncate speech to force a target duration. Adjust script or scene timing instead.

## Acceptance checks
- Vietnamese pronunciation is understandable and free of severe errors.
- Voice matches the user-approved profile.
- Subtitles preserve the spoken meaning and Vietnamese diacritics.
- Subtitle timing is checked against the generated audio.
- Narration is clearly audible above music.
- Usage rights and provider limitations are recorded.
