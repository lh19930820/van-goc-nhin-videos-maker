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

  it('D4: storyboard v2.1 encourages multi-beat visual splitting and image prompt stays compact', () => {
    expect(VGN_STORYBOARD_PROMPT_VERSION).toBe('vgn-storyboard-v2.1');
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
});
