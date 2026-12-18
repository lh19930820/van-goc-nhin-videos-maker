import { execFile } from 'node:child_process';
import { existsSync, statSync } from 'node:fs';
import { promisify } from 'node:util';
import {
  countVietnameseWords,
  ScriptContent,
  ScriptContentSchema,
  ScriptSegment,
} from '../domain/script-schemas.js';
import { LlmProvider, SpeechAlignmentProvider } from '../ports/providers.js';

const execFileAsync = promisify(execFile);

export type VideoIngestMode = 'REWRITE_ORIGINAL' | 'KEEP_TRANSCRIPT';

const THIRD_PARTY_CHANNEL_CTA_PATTERNS: RegExp[] = [
  /(?:hãy|nhớ|đừng quên|xin hãy)?\s*(?:like(?:\s*,?\s*share)?(?:\s*(?:và|&)\s*)?)?(?:subscribe|sub|đăng ký|theo dõi|follow)\s*(?:cho\s*)?(?:kênh|channel|fanpage|page)\s+[^.!?\n]+?(?:để không bỏ lỡ[^.!?\n]*)?(?:[.!?]|$)/gi,
  /(?:cảm ơn\s+(?:các\s+bạn|mọi\s+người)\s+đã\s+(?:xem|theo dõi)\s+video\s+(?:trên|của)\s+(?:kênh|channel|fanpage)\s+[^.!?\n]+?(?:[.!?]|$))/gi,
];

/**
 * Replaces third-party channel subscribe/follow outro CTAs (e.g. "Hãy subscribe cho kênh Ghiền Mì Gõ...")
 * with the active brand's Vietnamese CTA so third-party channel names never leak into generated videos.
 */
export function sanitizeChannelOutroCta(text: string, brandName = 'Vạn Góc Nhìn'): string {
  const replacement = `Hãy theo dõi kênh ${brandName} để không bỏ lỡ những góc nhìn mới nhé.`;
  let out = text;
  let replaced = false;
  for (const pattern of THIRD_PARTY_CHANNEL_CTA_PATTERNS) {
    out = out.replace(pattern, () => {
      replaced = true;
      return ` ${replacement} `;
    });
  }
  return replaced ? out.replace(/\s+/g, ' ').trim() : text;
}

export interface TranscribedVideoResult {
  readonly fullTranscript: string;
  readonly segments: ScriptSegment[];
  readonly durationSeconds: number;
}

/**
 * Splits a single text block into at least 2 parts (HOOK + ENDING) when Whisper
 * returns only one segment, preferring sentence boundaries.
 */
function splitIntoAtLeastTwo(text: string, totalDurationS: number): Array<{ text: string; durationS: number }> {
  const clean = text.trim();
  const sentences = clean
    .split(/(?<=[.!?…])\s+/)
    .map((s) => s.trim())
    .filter(Boolean);

  if (sentences.length >= 2) {
    const mid = Math.ceil(sentences.length / 2);
    const first = sentences.slice(0, mid).join(' ');
    const second = sentences.slice(mid).join(' ');
    const ratio = first.length / Math.max(1, first.length + second.length);
    return [
      { text: first, durationS: Math.max(1, Math.round(totalDurationS * ratio)) },
      { text: second, durationS: Math.max(1, Math.round(totalDurationS * (1 - ratio))) },
    ];
  }

  const words = clean.split(/\s+/).filter(Boolean);
  if (words.length >= 4) {
    const mid = Math.ceil(words.length / 2);
    return [
      { text: words.slice(0, mid).join(' '), durationS: Math.max(1, Math.round(totalDurationS / 2)) },
      { text: words.slice(mid).join(' '), durationS: Math.max(1, Math.round(totalDurationS / 2)) },
    ];
  }

  return [
    { text: clean, durationS: Math.max(1, Math.round(totalDurationS / 2)) },
    { text: clean, durationS: Math.max(1, Math.round(totalDurationS / 2)) },
  ];
}

export function buildSegmentsFromTranscript(
  rawSegments: ReadonlyArray<{ text: string; startMs: number; endMs: number }>,
  brandName = 'Vạn Góc Nhìn',
): ScriptSegment[] {
  const nonEmpty = rawSegments
    .map((s) => ({
      text: sanitizeChannelOutroCta(s.text.trim(), brandName),
      durationS: Math.max(1, Math.min(20, Math.round((s.endMs - s.startMs) / 1000) || 2)),
    }))
    .filter((s) => s.text.length > 0);

  if (nonEmpty.length === 0) {
    throw new Error('Không nhận diện được lời thoại tiếng Việt trong video.');
  }

  // Group short consecutive fragments (~< 4s) so each segment is a readable beat,
  // while keeping at least 2 segments.
  const grouped: Array<{ text: string; durationS: number }> = [];
  for (const item of nonEmpty) {
    const prev = grouped[grouped.length - 1];
    if (
      prev &&
      prev.durationS + item.durationS <= 12 &&
      nonEmpty.length > 2 &&
      grouped.length < 8 &&
      (prev.durationS < 4 || item.text.split(/\s+/).length < 6)
    ) {
      prev.text = `${prev.text} ${item.text}`.replace(/\s+/g, ' ').trim();
      prev.durationS = Math.min(20, prev.durationS + item.durationS);
    } else {
      grouped.push({ ...item });
    }
  }

  const finalParts =
    grouped.length >= 2 ? grouped : splitIntoAtLeastTwo(grouped[0]!.text, grouped[0]!.durationS);

  return finalParts.map((part, idx) => ({
    segmentIndex: idx,
    text: part.text,
    estimatedDurationSeconds: Math.max(1, Math.min(20, part.durationS)),
    purpose: idx === 0 ? 'HOOK' : idx === finalParts.length - 1 ? 'ENDING' : 'DEVELOPMENT',
  }));
}

export class VideoIngestService {
  async proofreadWhisperTranscriptSegments(
    segments: ScriptSegment[],
    llmProvider?: LlmProvider,
    brandName = 'Vạn Góc Nhìn',
  ): Promise<ScriptSegment[]> {
    if (!llmProvider || llmProvider.name === 'mock-test-llm' || segments.length === 0) {
      return segments;
    }
    try {
      const res = await llmProvider.generateStructured<{
        segments?: Array<{ segmentIndex?: number; text?: string }>;
      }>({
        prompt: [
          `Bạn là biên tập viên chính tả tiếng Việt.`,
          `Nhiệm vụ DUY NHẤT: Sửa các lỗi chính tả, lỗi dấu thanh hoặc lỗi nhận diện đồng âm do Whisper Speech-to-Text gây ra trong các đoạn lời thoại dưới đây (ví dụ: "Ngèo" -> "Nghèo", "chia tay giúp đỡ" -> "chìa tay giúp đỡ", "lúc nể lúc kinh" -> "lúc nể lúc khinh", "chọn vẹn" -> "trọn vẹn", "lạc thinh" -> "lặng thinh", "khoa mình" -> "khoe mình").`,
          `QUY TẮC BẮT BUỘC:`,
          `- GIỮ NGUYÊN số lượng đoạn (${segments.length} đoạn) và đúng thứ tự segmentIndex.`,
          `- KHÔNG viết lại, KHÔNG đổi văn phong, KHÔNG thêm bớt ý hoặc câu mới.`,
          `- Chỉ sửa từ sai chính tả / sai thanh điệu / sai đồng âm rõ ràng theo ngữ cảnh.`,
          ``,
          `Danh sách đoạn gốc:`,
          JSON.stringify(segments.map((s) => ({ segmentIndex: s.segmentIndex, text: s.text }))),
          ``,
          `Trả về DUY NHẤT JSON hợp lệ:`,
          `{ "segments": [ { "segmentIndex": 0, "text": "..." } ] }`,
        ].join('\n'),
        schemaName: 'WhisperSpellcheckSchema',
        policy: { maxRetries: 1, timeoutMs: 20000, backoffMs: 500 },
      });

      const corrected = res?.segments;
      if (!Array.isArray(corrected) || corrected.length !== segments.length) {
        return segments;
      }

      return segments.map((orig, idx) => {
        const cand = corrected[idx]?.text;
        const cleaned = typeof cand === 'string' && cand.trim().length > 0 ? cand.trim() : orig.text;
        return {
          ...orig,
          text: sanitizeChannelOutroCta(cleaned, brandName),
        };
      });
    } catch {
      return segments;
    }
  }

  async extractAudioAndTranscribe(
    videoPath: string,
    wavOutPath: string,
    alignmentProvider: SpeechAlignmentProvider,
    brandName = 'Vạn Góc Nhìn',
    llmProvider?: LlmProvider,
  ): Promise<TranscribedVideoResult> {
    if (!existsSync(videoPath) || statSync(videoPath).size <= 0) {
      throw new Error('File video upload không tồn tại hoặc rỗng.');
    }

    // Verify video contains an audio stream via ffprobe
    let probeJson: {
      format?: { duration?: string };
      streams?: Array<{ codec_type?: string }>;
    };
    try {
      const { stdout } = await execFileAsync('ffprobe', [
        '-v',
        'quiet',
        '-print_format',
        'json',
        '-show_format',
        '-show_streams',
        videoPath,
      ]);
      probeJson = JSON.parse(stdout) as typeof probeJson;
    } catch (err) {
      throw new Error(`Không đọc được file video (ffprobe failed): ${(err as Error).message}`);
    }

    const hasAudio = probeJson.streams?.some((s) => s.codec_type === 'audio');
    if (!hasAudio) {
      throw new Error('Video không có luồng âm thanh (audio) để bóc băng lời thoại.');
    }

    // Extract 16kHz mono WAV for Whisper
    await execFileAsync('ffmpeg', [
      '-y',
      '-i',
      videoPath,
      '-vn',
      '-ac',
      '1',
      '-ar',
      '16000',
      wavOutPath,
    ]);

    const aligned = await alignmentProvider.align({
      audioPath: wavOutPath,
      expectedText: '',
    });

    const rawSegments = buildSegmentsFromTranscript(aligned, brandName);
    const segments = await this.proofreadWhisperTranscriptSegments(rawSegments, llmProvider, brandName);
    const fullTranscript = segments.map((s) => s.text).join(' ');
    const durationSeconds =
      Number(probeJson.format?.duration ?? 0) > 0
        ? Math.round(Number(probeJson.format?.duration))
        : segments.reduce((a, s) => a + s.estimatedDurationSeconds, 0);

    return {
      fullTranscript,
      segments,
      durationSeconds: Math.max(5, durationSeconds),
    };
  }

  async buildVerbatimScriptContent(input: {
    topicHint: string;
    transcribed: TranscribedVideoResult;
    llmProvider: LlmProvider;
  }): Promise<ScriptContent> {
    const { transcribed, llmProvider } = input;
    const segments = transcribed.segments;
    const totalWordCount = Math.max(1, countVietnameseWords(transcribed.fullTranscript));
    const hook = segments[0]!.text;
    const ending = segments[segments.length - 1]!.text;
    const body =
      segments.length > 2
        ? segments
            .slice(1, -1)
            .map((s) => s.text)
            .join(' ')
        : transcribed.fullTranscript;

    let title = input.topicHint.trim().toUpperCase().slice(0, 110) || 'GÓC NHÌN MỚI';
    if (title.length < 3) title = 'GÓC NHÌN MỚI';
    let topic = input.topicHint.trim().length >= 3 ? input.topicHint.trim() : hook.slice(0, 80);
    let coreMessage = ending;
    let editorialStyle: 'DEEP_THOUGHT' | 'EMOTIONAL' | 'SURPRISING' = 'DEEP_THOUGHT';
    let suggestedMood: 'CALM' | 'EMOTIONAL' | 'INSPIRATIONAL' | 'TENSE' | 'REFLECTIVE' | 'POSITIVE' = 'REFLECTIVE';

    if (llmProvider.name !== 'mock-test-llm') {
      try {
        const meta = await llmProvider.generateStructured<{
          title?: string;
          topic?: string;
          coreMessage?: string;
          editorialStyle?: 'DEEP_THOUGHT' | 'EMOTIONAL' | 'SURPRISING';
          suggestedMood?: 'CALM' | 'EMOTIONAL' | 'INSPIRATIONAL' | 'TENSE' | 'REFLECTIVE' | 'POSITIVE';
        }>({
          prompt: [
            `Phân tích đoạn lời thoại tiếng Việt sau đây để tạo metadata (KHÔNG sửa lời thoại):`,
            `"${transcribed.fullTranscript}"`,
            `Trả về JSON hợp lệ:`,
            `{`,
            `  "title": "TIÊU ĐỀ HOOK IN HOA 4-7 TỪ TIẾNG VIỆT",`,
            `  "topic": "chủ đề ngắn gọn 1 câu",`,
            `  "coreMessage": "thông điệp cốt lõi 1 câu",`,
            `  "editorialStyle": "DEEP_THOUGHT | EMOTIONAL | SURPRISING",`,
            `  "suggestedMood": "CALM | EMOTIONAL | INSPIRATIONAL | TENSE | REFLECTIVE | POSITIVE"`,
            `}`,
          ].join('\n'),
          schemaName: 'VideoTranscriptMetadataSchema',
          policy: { maxRetries: 1, timeoutMs: 20000, backoffMs: 500 },
        });
        if (meta?.title && meta.title.trim().length >= 2) title = meta.title.trim().slice(0, 110);
        if (meta?.topic && meta.topic.trim().length >= 3) topic = meta.topic.trim();
        if (meta?.coreMessage && meta.coreMessage.trim().length >= 3) coreMessage = meta.coreMessage.trim();
        if (meta?.editorialStyle) editorialStyle = meta.editorialStyle;
        if (meta?.suggestedMood) suggestedMood = meta.suggestedMood;
      } catch {
        // Fallback to deterministic metadata derived from transcript
      }
    }

    return ScriptContentSchema.parse({
      title,
      topic,
      coreMessage,
      hook,
      body,
      ending,
      estimatedDurationSeconds: transcribed.durationSeconds,
      totalWordCount,
      language: 'vi',
      tone: 'thoughtful-empathetic',
      editorialStyle,
      suggestedMood,
      contentWarnings: [],
      factualClaims: [],
      segments,
    });
  }
}

