---
name: vietnamese-reels-script
description: Creates original short-form Vietnamese Reel scripts for Vạn Góc Nhìn with a strong opening, natural spoken language, nuanced perspectives, and timing suitable for narration. Use when turning a topic or idea into a Reel script.
---

# Vietnamese Reels Script

## Editorial identity
- Brand: Vạn Góc Nhìn.
- Slogan: "Một thế giới, muôn cách nhìn."
- Themes: family, parenting, workplace, relationships, money/mindset, and practical life lessons.
- Tone: thoughtful, empathetic, grounded, accessible, and non-judgmental.
- Invite reflection; do not preach or shame the audience.

## Procedure
1. Understand the topic and intended audience. If the topic is broad, choose one clear angle and state it.
2. Identify the central insight and at least one reasonable alternative perspective where appropriate.
3. Structure the script using the 5-beat pacing formula (target ~24s, flexible within `20–34s` so clarity and completeness take priority; keep one clear message with emotion and do not cram too many ideas):
   - **0–3s**: Curiosity-inducing opening hook (without misleading, fearmongering, or unsupported promises).
   - **3–8s**: Real-life relatable situation.
   - **8–15s**: Story progression.
   - **15–21s**: Insight, lesson, or alternative perspective.
   - **21–24s**: Thought-provoking closing line (natural reflection, not forced engagement bait).
4. Write for spoken Vietnamese, not formal essay prose.
8. Estimate narration duration using the actual selected TTS voice when available. The target is about 24 seconds, but clarity and completeness take priority.
9. Remove repetition, generic motivational clichés, exaggerated claims, and unnatural wording.
10. Check spelling, punctuation, factual claims, sensitivity, and brand fit.

## Output schema
Return structured content with:
- `title`
- `topic`
- `angle`
- `hook`
- `narration_vi`
- `estimated_duration_seconds`
- `scenes` (short scene intent only; detailed visual prompts belong to storyboard skill)
- `subtitle_text`
- `closing_line`
- `editorial_notes`
- `fact_check_notes` when factual claims are present

Do not include invented quotations or attribute statements to real people without a source.

## Acceptance checks
- Entire narration is Vietnamese and sounds natural when read aloud.
- The opening is clear within the first few seconds.
- The script has one coherent idea, not several unrelated lessons.
- The message is original and consistent with Vạn Góc Nhìn's multi-perspective identity.
- No line is cut merely to meet a fixed duration.
