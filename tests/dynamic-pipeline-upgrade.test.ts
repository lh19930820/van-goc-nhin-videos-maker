import { describe, expect, it } from 'vitest';
import {
  computeSpeechDrivenSceneTimings,
  deriveMoodFromScript,
  deriveVoiceProfileForStyle,
} from '../src/domain/production-context.js';
import { SpeechAlignmentResultSchema } from '../src/domain/audio-schemas.js';
import { ScriptContentSchema } from '../src/domain/script-schemas.js';
import { DEFAULT_DYNAMIC_CHARACTER_PROFILE, StoryboardSchema } from '../src/domain/storyboard-schemas.js';
import { SubtitleGenerator, splitVietnameseSemanticChunks } from '../src/engine/subtitle-generator.js';
import { TimelineBuilder } from '../src/engine/timeline-builder.js';
import { ImagePromptBuilder } from '../src/prompts/vgn-image-prompt.js';
import { buildVgnSemanticVisualPrompt, VGN_SEMANTIC_VISUAL_PROMPT_VERSION } from '../src/prompts/vgn-semantic-visual-prompt.js';
import { buildVgnStoryboardPrompt, VGN_STORYBOARD_PROMPT_VERSION } from '../src/prompts/vgn-storyboard-prompt.js';

describe('Full Dynamic Pipeline Upgrade (Phases D1-D4)', () => {
  it('D1: derives dynamic voice profile and music mood from script editorialStyle', () => {
    const script = ScriptContentSchema.parse({
      title: 'KHOẢNG LẶNG SAU CUỘC GỌI',
      topic: 'Cha mẹ và con cái',
      coreMessage: 'Đừng đợi rảnh mới gọi về nhà.',
      hook: 'Bạn có bao giờ thấy cuộc gọi nhỡ từ mẹ nhưng tự nhủ để tối gọi lại?',
      body: 'Bữa cơm tối nguội dần.',
      ending: 'Có những cuộc gọi chỉ mất ba phút, nhưng người nghe đã đợi cả ngày.',
      estimatedDurationSeconds: 26,
      totalWordCount: 38,
      language: 'vi',
      tone: 'thoughtful-empathetic',
      editorialStyle: 'EMOTIONAL',
      targetAudience: { primaryAgeGroup: '19-25', secondary: '36-50' },
      suggestedMood: 'EMOTIONAL',
      segments: [
        { segmentIndex: 0, text: 'Bạn có bao giờ thấy cuộc gọi nhỡ từ mẹ nhưng tự nhủ để tối gọi lại?', estimatedDurationSeconds: 8, purpose: 'HOOK' },
        { segmentIndex: 1, text: 'Bữa cơm tối nguội dần trên bàn ăn.', estimatedDurationSeconds: 8, purpose: 'DEVELOPMENT' },
        { segmentIndex: 2, text: 'Có những cuộc gọi chỉ mất ba phút, nhưng người nghe đã đợi cả ngày.', estimatedDurationSeconds: 10, purpose: 'ENDING' },
      ],
    });

    expect(deriveMoodFromScript(script, 'REFLECTIVE')).toBe('EMOTIONAL');
    expect(deriveVoiceProfileForStyle('EMOTIONAL').rate).toBe('+5%');
    expect(deriveVoiceProfileForStyle('SURPRISING').rate).toBe('+12%');
    expect(deriveVoiceProfileForStyle('DEEP_THOUGHT').rate).toBe('+10%');
  });

  it('D2: splits Vietnamese subtitles at semantic boundaries and locks to word-level timestamps', () => {
    const text = 'Chiếc xe máy cũ chết máy giữa ngã tư ngập nước, nhưng anh vẫn cố lau mặt rồi bẻ lái đi tiếp.';
    const chunks = splitVietnameseSemanticChunks(text, 55);
    expect(chunks.length).toBeGreaterThanOrEqual(2);
    expect(chunks[0]!.endsWith(',')).toBe(true);

    const wordsList = text.split(' ');
    const words = wordsList.map((w, idx) => ({
      word: w,
      startTime: Number((idx * 0.25).toFixed(2)),
      endTime: Number(((idx + 1) * 0.25).toFixed(2)),
    }));
    const alignment = SpeechAlignmentResultSchema.parse({
      audioAssetId: 'a1',
      scriptVersionId: 'sv1',
      alignmentProvider: 'faster-whisper-local',
      modelVersion: 'v1',
      alignmentLevel: 'WORD_LEVEL',
      segments: [
        {
          segmentIndex: 0,
          text,
          startTime: 0,
          endTime: wordsList.length * 0.25,
          words,
        },
      ],
    });

    const cues = new SubtitleGenerator().buildCues(alignment, { maxCharsPerLine: 28, maxLines: 2 });
    expect(cues.length).toBeGreaterThanOrEqual(2);
    expect(cues[0]!.startTime).toBe(0);
    expect(cues[0]!.endTime).toBeLessThan(cues[cues.length - 1]!.endTime);
    expect(cues[cues.length - 1]!.endTime).toBeCloseTo(wordsList.length * 0.25, 2);
  });

  it('D3: computes contiguous speech-driven multi-beat scene timings and diverse cameraMotion', () => {
    const storyboard = StoryboardSchema.parse({
      storyboardVersion: 1,
      jobId: 'job-1',
      scriptVersionId: 'sv-1',
      characterProfileId: 'story-cast-v1',
      totalScenes: 3,
      estimatedDurationSeconds: 12,
      scenes: [
        {
          sceneIndex: 0,
          title: 'Hook beat',
          purpose: 'HOOK',
          dialogueText: 'Câu mở đầu',
          sourceSegmentIndexes: [0],
          estimatedDurationSeconds: 4,
          visualDescription: 'Wide shot of rain at intersection',
          characterAction: 'thinking',
          characterExpression: 'tense',
          cameraDirection: 'Wide shot',
          backgroundDescription: 'Flooded street at night',
          lightingDescription: 'Cool blue streetlamp light',
          animationMode: '2D_RIG',
          animationPrompt: 'Subtle motion',
          transitionToNext: 'cut',
          continuityNotes: 'Keep rain',
        },
        {
          sceneIndex: 1,
          title: 'Beat 2a',
          purpose: 'DEVELOPMENT',
          dialogueText: 'Đoạn phát triển dài',
          sourceSegmentIndexes: [1],
          estimatedDurationSeconds: 4,
          visualDescription: 'Medium shot of father checking phone',
          characterAction: 'thinking',
          characterExpression: 'worried',
          cameraDirection: 'Medium shot',
          backgroundDescription: 'Under awning',
          lightingDescription: 'Warm phone glow',
          animationMode: '2D_RIG',
          animationPrompt: 'Subtle motion',
          transitionToNext: 'crossfade',
          continuityNotes: 'Same raincoat',
        },
        {
          sceneIndex: 2,
          title: 'Beat 2b',
          purpose: 'ENDING',
          dialogueText: 'Đoạn phát triển dài',
          sourceSegmentIndexes: [1],
          estimatedDurationSeconds: 4,
          visualDescription: 'Close-up of hands gripping handlebars',
          characterAction: 'walking',
          characterExpression: 'determined',
          cameraDirection: 'Close-up',
          backgroundDescription: 'Rain droplets on bike',
          lightingDescription: 'Dramatic side light',
          animationMode: '2D_RIG',
          animationPrompt: 'Subtle motion',
          transitionToNext: 'fade_out',
          continuityNotes: 'Same raincoat',
        },
      ],
    });

    const alignment = SpeechAlignmentResultSchema.parse({
      audioAssetId: 'a1',
      scriptVersionId: 'sv-1',
      alignmentProvider: 'faster-whisper-local',
      modelVersion: 'v1',
      alignmentLevel: 'SEGMENT_LEVEL',
      segments: [
        { segmentIndex: 0, text: 'Câu mở đầu', startTime: 0, endTime: 3.5 },
        { segmentIndex: 1, text: 'Đoạn phát triển dài', startTime: 3.5, endTime: 11.5 },
      ],
    });

    const timings = computeSpeechDrivenSceneTimings(storyboard, alignment, 11.5);
    expect(timings).toHaveLength(3);
    expect(timings[0]!.durationS).toBeCloseTo(3.5, 1);
    expect(timings[1]!.durationS).toBeCloseTo(4.0, 1);
    expect(timings[2]!.durationS).toBeCloseTo(4.0, 1);
    expect(timings[2]!.endTime).toBeCloseTo(11.5, 2);

    const timeline = new TimelineBuilder().build(
      storyboard,
      timings.map((t) => ({ sceneIndex: t.sceneIndex, durationS: t.durationS })),
    );
    expect(timeline.scenes.every((s) => s.cameraMotion !== 'static')).toBe(true);
    expect(timeline.totalDuration).toBeCloseTo(11.5, 2);
  });

  it('D4: storyboard v2.3 encourages multi-beat visual splitting, semantic metaphor, and compact image prompt', () => {
    expect(VGN_STORYBOARD_PROMPT_VERSION).toBe('vgn-storyboard-v2.3');
    expect(VGN_SEMANTIC_VISUAL_PROMPT_VERSION).toBe('vgn-semantic-visual-v1');
    const script = ScriptContentSchema.parse({
      title: 'NGƯỜI HÙNG DƯỚI LỚP ÁO ƯỚT',
      topic: 'Người hùng đời thường',
      coreMessage: 'Lòng tốt thầm lặng.',
      hook: 'Đừng tìm siêu anh hùng trên màn ảnh.',
      body: 'Chiếc xe máy chết máy giữa ngã tư ngập nước.',
      ending: 'Anh đứng dậy làm cả bầu trời của con.',
      estimatedDurationSeconds: 20,
      totalWordCount: 28,
      language: 'vi',
      tone: 'thoughtful-empathetic',
      segments: [
        { segmentIndex: 0, text: 'Đừng tìm siêu anh hùng trên màn ảnh.', estimatedDurationSeconds: 6, purpose: 'HOOK' },
        { segmentIndex: 1, text: 'Chiếc xe máy chết máy giữa ngã tư ngập nước.', estimatedDurationSeconds: 8, purpose: 'DEVELOPMENT' },
        { segmentIndex: 2, text: 'Anh đứng dậy làm cả bầu trời của con.', estimatedDurationSeconds: 6, purpose: 'ENDING' },
      ],
    });

    const sbPrompt = buildVgnStoryboardPrompt({ script });
    expect(sbPrompt).toContain('TÁCH THÀNH 2–3 CẢNH');

    const imgPrompt = new ImagePromptBuilder().build(
      {
        sceneIndex: 0,
        title: 'Test',
        purpose: 'HOOK',
        dialogueText: 'Test',
        sourceSegmentIndexes: [0],
        estimatedDurationSeconds: 5,
        visualDescription: 'A Vietnamese father standing beside a stalled motorbike in rain',
        characterAction: 'thinking',
        characterExpression: 'tired yet calm',
        cameraDirection: 'Wide establishing shot',
        backgroundDescription: 'Flooded city intersection at dusk',
        lightingDescription: 'Warm headlights against cool rain',
        animationMode: '2D_RIG',
        animationPrompt: 'Subtle zoom',
        transitionToNext: 'cut',
        continuityNotes: 'Keep faded blue raincoat',
      },
      DEFAULT_DYNAMIC_CHARACTER_PROFILE,
      {
        storyboard: {
          storyboardVersion: 1,
          jobId: 'j1',
          scriptVersionId: 's1',
          characterProfileId: 'dynamic-story-cast',
          visualStyle: 'warm 2D editorial storybook illustration',
          characterProfiles: [
            {
              characterId: 'char_main',
              name: 'Ba',
              role: 'main',
              ageGender: '42-year-old Vietnamese man',
              facialFeatures: 'weathered warm face',
              hairstyle: 'short wet black hair',
              clothing: 'faded blue raincoat',
              bodyProportions: 'natural proportions',
              renderingStyle: 'warm 2D editorial storybook illustration',
            },
          ],
          totalScenes: 2,
          estimatedDurationSeconds: 10,
          scenes: [],
        } as never,
      },
    );
    expect(imgPrompt.prompt.length).toBeLessThan(1500);
  });

  it('D5: semantic analysis flows into Scene Planner and ImagePromptBuilder without raw Vietnamese script', () => {
    const script = ScriptContentSchema.parse({
      title: 'KHOẢNG LẶNG',
      topic: 'Sự im lặng',
      coreMessage: 'Im lặng không phải vô tâm.',
      hook: 'Có những người im lặng không phải vì hết chuyện để nói.',
      body: 'Họ chỉ đang tự thu mình lại để khỏi làm phiền ai.',
      ending: 'Đôi khi lắng nghe là cách thương tử tế nhất.',
      estimatedDurationSeconds: 18,
      totalWordCount: 30,
      language: 'vi',
      tone: 'thoughtful-empathetic',
      segments: [
        { segmentIndex: 0, text: 'Có những người im lặng không phải vì hết chuyện để nói.', estimatedDurationSeconds: 6, purpose: 'HOOK' },
        { segmentIndex: 1, text: 'Họ chỉ đang tự thu mình lại để khỏi làm phiền ai.', estimatedDurationSeconds: 6, purpose: 'DEVELOPMENT' },
        { segmentIndex: 2, text: 'Đôi khi lắng nghe là cách thương tử tế nhất.', estimatedDurationSeconds: 6, purpose: 'ENDING' },
      ],
    });

    const semanticPrompt = buildVgnSemanticVisualPrompt({ script });
    expect(semanticPrompt).toContain('coreMeaning');
    expect(semanticPrompt).toContain('visualMetaphor');

    const sbPrompt = buildVgnStoryboardPrompt({
      script,
      semanticPlan: {
        segments: [
          {
            segmentIndex: 0,
            coreMeaning: 'Silence hides unspoken emotional weight',
            emotionalTone: 'quiet restraint',
            visualMetaphor: 'an untouched cup of tea cooling beside a fogged window',
            suggestedShotFocus: 'symbolic_object',
          },
        ],
      },
    });
    expect(sbPrompt).toContain('Semantic Analysis: coreMeaning="Silence hides unspoken emotional weight"');
    expect(sbPrompt).toContain('visualMetaphor="an untouched cup of tea cooling beside a fogged window"');

    const built = new ImagePromptBuilder().build(
      {
        sceneIndex: 0,
        title: 'Cooling tea',
        purpose: 'HOOK',
        dialogueText: 'Có những người im lặng không phải vì hết chuyện để nói.',
        sourceSegmentIndexes: [0],
        estimatedDurationSeconds: 6,
        semanticAnalysis: {
          coreMeaning: 'Silence hides unspoken emotional weight',
          emotionalTone: 'quiet restraint',
          visualMetaphor: 'an untouched cup of tea cooling beside a fogged window',
        },
        visualDescription: 'A ceramic tea cup with fading steam on a wooden table by a rainy window',
        characterAction: 'thinking',
        characterExpression: 'quiet',
        cameraDirection: 'Medium close-up',
        backgroundDescription: 'Quiet wooden room at dusk',
        lightingDescription: 'Soft cool window light',
        requiresCharacter: false,
        characterIds: [],
        animationMode: '2D_RIG',
        animationPrompt: 'Subtle camera push-in',
        transitionToNext: 'cut',
        continuityNotes: 'Keep warm wood tone',
      },
      DEFAULT_DYNAMIC_CHARACTER_PROFILE,
      {
        storyboard: {
          storyboardVersion: 1,
          jobId: 'j2',
          scriptVersionId: 's2',
          characterProfileId: 'dynamic-story-cast',
          visualStyle: 'warm 2D editorial storybook illustration',
          characterProfiles: [],
          totalScenes: 2,
          estimatedDurationSeconds: 12,
          scenes: [],
        } as never,
      },
    );

    expect(built.prompt).toContain('Semantic Intent & Mood: Silence hides unspoken emotional weight (quiet restraint)');
    expect(built.prompt).toContain('Framing Safety: 16:9 widescreen, full head with generous headroom above head');
    expect(built.prompt).not.toContain('Có những người im lặng');
  });

  it('D6: ScriptService normalizes duplicate ENDING/HOOK segment labels from LLM output', async () => {
    const { createDatabase } = await import('../src/db/client.js');
    const { runMigrations } = await import('../src/db/migrate.js');
    const { JobService } = await import('../src/services/job-service.js');
    const { ScriptService } = await import('../src/services/script-service.js');
    const { MockTestLlmProvider } = await import('../src/adapters/llm-provider.js');
    const { mkdtempSync, rmSync } = await import('node:fs');
    const { tmpdir } = await import('node:os');
    const { join } = await import('node:path');

    const dir = mkdtempSync(join(tmpdir(), 'vgn-d6-'));
    try {
      const ctx = createDatabase(join(dir, 'test.db'));
      runMigrations(ctx.sqlite);
      const jobSvc = new JobService(ctx.db, ctx.sqlite);
      const fp = jobSvc.createFanpageConfig({
        slug: 'vgn',
        brandName: 'Vạn Góc Nhìn',
        slogan: 'Một thế giới, muôn cách nhìn.',
        characterReferencePath: 'dynamic',
        styleProfile: {},
        voiceProvider: 'edge-tts',
        voiceId: 'vi-VN-HoaiMyNeural',
        voiceRate: '+0%',
        layoutConfig: { width: 1080, height: 1920 },
        musicPolicy: {},
      });
      const { job } = jobSvc.createReelJob({
        fanpageId: fp.id,
        topic: 'Thử nghiệm duplicate ENDING',
        idempotencyKey: 'd6-dup-ending',
      });
      const mockLlm = new MockTestLlmProvider(() => ({
        title: 'KHOẢNG LẶNG CUỐI NGÀY',
        topic: 'Thử nghiệm duplicate ENDING',
        coreMessage: 'Sống chậm lại để lắng nghe.',
        hook: 'Đôi khi ta chạy nhanh đến mức quên mất mình đang tìm gì.',
        body: 'Một câu chuyện nhỏ về sự lắng lại.',
        ending: 'Bình yên nằm ở nhịp thở hiện tại.',
        estimatedDurationSeconds: 30,
        totalWordCount: 50,
        language: 'vi',
        tone: 'thoughtful-empathetic',
        segments: [
          { segmentIndex: 0, text: 'Đôi khi ta chạy nhanh đến mức quên mất mình đang tìm gì.', estimatedDurationSeconds: 6, purpose: 'HOOK' },
          { segmentIndex: 1, text: 'Mỗi sáng thức dậy lại lao vào những cuộc đua không tên.', estimatedDurationSeconds: 8, purpose: 'DEVELOPMENT' },
          { segmentIndex: 2, text: 'Cho đến một buổi chiều mưa đứng chờ trước hiên nhà.', estimatedDurationSeconds: 8, purpose: 'ENDING' },
          { segmentIndex: 3, text: 'Bình yên nằm ở nhịp thở hiện tại.', estimatedDurationSeconds: 8, purpose: 'ENDING' },
        ],
      }));
      const scriptSvc = new ScriptService(ctx.db, ctx.sqlite, mockLlm);
      const res = await scriptSvc.generateScript(job.id, {
        topic: 'Thử nghiệm duplicate ENDING',
        tone: 'thoughtful-empathetic',
      });
      expect(res.content.segments.filter((s) => s.purpose === 'ENDING')).toHaveLength(1);
      expect(res.content.segments[2]!.purpose).toBe('DEVELOPMENT');
      expect(res.content.segments[3]!.purpose).toBe('ENDING');
      ctx.sqlite.close();
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });

  it('D7: repairJsonOutsideStrings fixes trailing/duplicate commas, comments, unquoted keys without breaking URLs', async () => {
    const { repairJsonOutsideStrings } = await import('../src/adapters/llm-provider.js');
    const broken = `{
      // comment from LLM
      visualStyle: "warm illustration",
      "url": "https://example.com/a//b",
      "scenes": [
        { "sceneIndex": 0, },
        ,
      ],
    }`;
    const fixed = repairJsonOutsideStrings(broken);
    const parsed = JSON.parse(fixed) as { visualStyle: string; url: string; scenes: Array<{ sceneIndex: number }> };
    expect(parsed.visualStyle).toBe('warm illustration');
    expect(parsed.url).toBe('https://example.com/a//b');
    expect(parsed.scenes).toHaveLength(1);
  });
});
