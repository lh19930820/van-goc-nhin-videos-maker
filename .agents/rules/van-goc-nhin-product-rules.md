---
trigger: always_on
---

# Vạn Góc Nhìn AI Reels Factory — Project Rules

## 1. Product identity
- This workspace builds an AI-assisted production system for original Vietnamese Facebook Reels for the Vạn Góc Nhìn brand.
- Brand slogan: "Một thế giới, muôn cách nhìn."
- Core editorial values: thoughtful, empathetic, multi-perspective, practical, non-judgmental. Do not present one-sided moral judgments as universal truth.
- The primary product is a finished Vietnamese-language Reel, not a generic image/video generator.

## 2. Non-negotiable input and output
- Initial setup input includes the user's reference video, brand settings, character reference, preferred Vietnamese voice profile, and music/licensing policy.
- Per-video input is normally a topic or idea. Optional user-provided source material or script may be supplied.
- Every completed Reel must contain Vietnamese narration, synchronized Vietnamese subtitles, scene visuals in the approved reference style, a consistent recurring character when the selected format uses one, suitable licensed background music, and a final MP4.
- Default target: vertical 9:16, 1080x1920, 30 fps, H.264 video, AAC audio, approximately 24 seconds. Duration is a target, not a reason to truncate speech or desynchronize subtitles.
- Never mark a video complete merely because an MP4 file exists. Run the quality checks defined by the project.

## 3. Reference-video fidelity
- Treat the user-provided sample video as the primary visual and editorial reference.
- Analyze it before implementing image generation or video rendering. Record observable facts separately from assumptions.
- Match the reference's visual language: illustration style, palette, composition, character proportions, scene rhythm, title treatment, subtitle treatment, transitions, motion, narration pace, and sound balance.
- "Similar style" means a coherent visual/editorial treatment, not copying protected frames, exact artwork, dialogue, music, logos, or other assets.
- When ingesting or transcribing uploaded/reference videos, automatically strip or replace any third-party channel names, subscribe/follow outro CTAs (e.g., "Hãy subscribe cho kênh ...", "Đăng ký kênh ...", "Theo dõi kênh ..."), watermarks, or creator handles with the active `fanpageConfigs.brandName`.
- Do not invent details about the reference if the file is unavailable or cannot be inspected. Ask the user to attach it to the workspace.
- Keep the approved reference analysis and brand settings as versioned, editable configuration rather than scattered constants.

## 4. Originality, language, and editorial quality
- All generated narration, scripts, scene descriptions, and captions must be natural Vietnamese.
- Prefer concise spoken Vietnamese. Avoid machine-translated phrasing, awkward Sino-Vietnamese constructions, filler, and unsupported factual claims.
- The default voice preference is female Vietnamese, with Southern Vietnamese pronunciation preferred. Do not claim a voice is Southern-accented until it has been auditioned and approved by the user.
- Generate original scripts. Do not copy another creator's script or paraphrase a reference video so closely that it remains substantially the same expression.
- Preserve nuance and avoid misinformation, defamation, harassment, discriminatory content, or manipulative engagement bait.

## 5. No hardcoding and no fake functionality
- Never hardcode scripts, topics, generated assets, voice IDs, API keys, file paths, schedules, provider responses, publishing results, or sample data as production behavior.
- Use environment variables for secrets and validated configuration for changeable settings.
- Use provider interfaces/adapters for LLM, image generation, TTS, storage, rendering, and publishing.
- Do not pretend a provider is connected, a job succeeded, a file was generated, or a post was published when it was not.
- Mocks and fixtures are allowed only in tests or clearly labeled development/demo mode.
- If a requested capability is not implemented, state that clearly and show its status in the UI.

## 6. Engineering discipline
- Follow the approved architecture and written specifications. If implementation reveals a conflict, stop and propose an update before silently changing architecture.
- Use TypeScript strict mode. Validate all external input and provider output at system boundaries.
- Keep business logic out of UI components. Separate API routes/controllers, application services, domain logic, provider adapters, persistence, and rendering orchestration.
- Make long-running generation tasks asynchronous, observable, retryable, and resumable.
- Use explicit job states and idempotency protections to prevent duplicate generation or publishing.
- Log actionable errors without exposing secrets or private user content unnecessarily.
- Add tests for business rules, failure paths, retries, timing, subtitle synchronization, and output validation.

## 7. Human approval and publishing safety
- The MVP must support preview and human approval before export/publishing.
- Do not automatically publish to Facebook unless the user explicitly enables it and the official Meta integration, permissions, Page access, and required configuration have been verified.
- Never claim monetization eligibility or guaranteed revenue. Use assets with documented usage rights and keep provenance/license metadata.
- Publishing must be a separate provider/workflow from video generation.

## 8. Workflow and communication
- Work in small, reviewable phases. Before a phase that changes architecture or creates substantial code, present the plan and acceptance criteria.
- Do not proceed to the next phase when the user has asked for review or approval first.
- When requirements are ambiguous, ask one focused question rather than guessing.
- At the end of each task, report: files changed, behavior implemented, checks run, known gaps, and the next approval needed.
