import { createHash } from 'node:crypto';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { OpenAiCompatibleImageAdapter, MockTestImageProvider } from '../src/adapters/image-provider.js';
import { MockTestLlmProvider, OpenAiCompatibleLlmAdapter } from '../src/adapters/llm-provider.js';
import { MockTestSpeechAlignmentProvider } from '../src/adapters/speech-alignment-provider.js';
import { MockTestTtsProvider } from '../src/adapters/tts-provider.js';
import { createDatabase } from '../src/db/client.js';
import { runMigrations } from '../src/db/migrate.js';
import { fanpageConfigs } from '../src/db/schema.js';
import { JobService } from '../src/services/job-service.js';
import { ProductionPipelineService } from '../src/services/production-pipeline-service.js';
import { ReviewDashboardServer } from '../src/ui/review-server.js';
import { renderReviewDashboardHtml } from '../src/ui/review-dashboard.js';

interface TopicSpec {
  id: string;
  topic: string;
  tone: string;
  targetAudience: string;
  preferredAngle: string;
  targetDurationSeconds: number;
  hookLine: string;
  dev1: string;
  dev2: string;
  turning: string;
  ending: string;
  coverHook: string;
  inVideoHook: string;
}

const FIVE_TOPICS: TopicSpec[] = [
  {
    id: 'study-pressure',
    topic: 'Áp lực điểm số của học sinh',
    tone: 'empathetic',
    targetAudience: 'Phụ huynh và học sinh',
    preferredAngle: 'So sánh điểm số không phản ánh hết năng lực',
    targetDurationSeconds: 20,
    hookLine: 'Một bài kiểm tra thấp điểm không định nghĩa cả tương lai con trẻ.',
    dev1: 'Nhiều bạn trẻ thức khuya học bài chỉ vì sợ làm gia đình thất vọng.',
    dev2: 'Khi áp lực tích tụ quá lâu, niềm vui học hỏi dần biến thành nỗi sợ.',
    turning: 'Nhưng nếu ta nhìn nhận điểm số như phản hồi chứ không phải phán xét.',
    ending: 'Một thế giới, muôn cách nhìn.',
    coverHook: 'Điểm số thấp không định nghĩa con',
    inVideoHook: 'Áp lực điểm số đang lấy đi niềm vui học tập',
  },
  {
    id: 'procrastination',
    topic: 'Thói quen trì hoãn công việc',
    tone: 'reflective',
    targetAudience: 'Người đi làm trẻ',
    preferredAngle: 'Trì hoãn thường bắt nguồn từ nỗi sợ làm chưa đủ tốt',
    targetDurationSeconds: 20,
    hookLine: 'Trì hoãn không phải lúc nào cũng do lười biếng như bạn vẫn nghĩ.',
    dev1: 'Đôi khi ta chần chừ cả buổi chỉ vì sợ bắt đầu rồi làm không hoàn hảo.',
    dev2: 'Càng né tránh, đầu óc càng nặng nề và tự trách bản thân nhiều hơn.',
    turning: 'Hãy thử chia nhỏ bước đầu tiên chỉ mất năm phút để phá vỡ sự ì ạch.',
    ending: 'Bắt đầu chậm vẫn hơn đứng yên.',
    coverHook: 'Vì sao bạn hay trì hoãn việc?',
    inVideoHook: 'Trì hoãn thường đến từ nỗi sợ thất bại',
  },
  {
    id: 'social-comparison',
    topic: 'So sánh bản thân trên mạng xã hội',
    tone: 'calm',
    targetAudience: 'Gen Z và Millennials',
    preferredAngle: 'Mạng xã hội chỉ chiếu đoạn highlight của người khác',
    targetDurationSeconds: 20,
    hookLine: 'Lướt mạng vài phút, bạn bỗng thấy mình tụt lại phía sau tất cả.',
    dev1: 'Chúng ta thường lấy hậu trường mệt mỏi của mình so với sân khấu rực rỡ của họ.',
    dev2: 'Sự so sánh âm thầm ấy khiến những bước tiến nhỏ mỗi ngày trở nên vô nghĩa.',
    turning: 'Mỗi người có một múi giờ riêng để trưởng thành và tìm thấy nhịp sống của mình.',
    ending: 'Bình yên bắt đầu khi bạn ngừng chạy theo thước đo của người khác.',
    coverHook: 'Đừng so sánh hậu trường với sân khấu',
    inVideoHook: 'Mạng xã hội chỉ cho thấy phần rực rỡ nhất',
  },
  {
    id: 'city-loneliness',
    topic: 'Sự cô đơn giữa thành phố đông đúc',
    tone: 'warm',
    targetAudience: 'Người sống xa quê',
    preferredAngle: 'Cô đơn không phải thiếu người quanh ta, mà là thiếu người hiểu ta',
    targetDurationSeconds: 20,
    hookLine: 'Giữa dòng người kẹt xe mỗi tối, vẫn có những người thấy mình lạc lõng.',
    dev1: 'Cả ngày nói chuyện với đồng nghiệp, tối về căn phòng nhỏ lại lặng thinh.',
    dev2: 'Đôi khi ta ngại nhắn tin cho bạn cũ vì sợ làm phiền nhịp sống bận rộn.',
    turning: 'Chỉ một cuộc gọi hỏi thăm chân thành cũng đủ sưởi ấm cả buổi tối dài.',
    ending: 'Kết nối thật luôn bắt đầu từ một lời hỏi thăm giản dị.',
    coverHook: 'Cô đơn giữa thành phố triệu người',
    inVideoHook: 'Ở nơi đông người nhất vẫn có thể thấy lạc lõng',
  },
  {
    id: 'saying-no',
    topic: 'Học cách nói lời từ chối khéo léo',
    tone: 'practical',
    targetAudience: 'Nhân viên văn phòng',
    preferredAngle: 'Từ chối đúng lúc giúp giữ ranh giới và sự tôn trọng lâu dài',
    targetDurationSeconds: 20,
    hookLine: 'Gật đầu cho mọi yêu cầu dễ khiến bạn kiệt sức trước khi kịp nhận ra.',
    dev1: 'Vì sợ mất lòng, nhiều người ôm hết việc ngoài giờ rồi tự chịu áp lực.',
    dev2: 'Khi quá tải, chất lượng công việc giảm và sự bực dọc cũng dễ nảy sinh.',
    turning: 'Nói không với một việc không phù hợp là cách nói có với trách nhiệm của chính mình.',
    ending: 'Ranh giới rõ ràng giúp các mối quan hệ bền vững hơn.',
    coverHook: 'Biết từ chối để giữ ranh giới',
    inVideoHook: 'Gật đầu mọi lúc không làm bạn được quý hơn',
  },
];

describe('Fully Dynamic Multi-Topic AI Reels Factory', () => {
  let tempDir: string;

  beforeEach(() => {
    tempDir = mkdtempSync(join(tmpdir(), 'vgn-dynamic-5topics-'));
  });

  afterEach(() => {
    try {
      rmSync(tempDir, { recursive: true, force: true });
    } catch {
      // Ignore transient Windows file lock on temp dir cleanup
    }
  });

  it('blocks PRODUCTION mode when mock providers or missing credentials are used (never falls back to demo data)', async () => {
    const imgAdapter = new OpenAiCompatibleImageAdapter({ apiKey: '' });
    await expect(
      imgAdapter.generateSceneImage({
        prompt: 'test',
        referenceImagePath: 'official-character-reference.jpg',
        aspectRatio: '16:9',
        idempotencyKey: 'k1',
      }),
    ).rejects.toThrow(/Missing IMAGE_API_KEY/);

    const llmAdapter = new OpenAiCompatibleLlmAdapter({ apiKey: '' });
    await expect(
      llmAdapter.generateStructured({ prompt: 'test', schemaName: 'ScriptContentSchema' }),
    ).rejects.toThrow(/Missing LLM_API_KEY/);

    const { db, sqlite } = createDatabase(join(tempDir, 'prod-guard.sqlite'));
    try {
      runMigrations(sqlite);
      const svc = new ProductionPipelineService(db, sqlite, {
        llm: new MockTestLlmProvider(() => ({})),
        imageGen: new MockTestImageProvider(() => ({
          assetPath: 'x.jpg',
          width: 1280,
          height: 720,
          modelVersion: 'mock',
        })),
        tts: new MockTestTtsProvider(() => ({
          filePath: 'a.mp3',
          durationSeconds: 10,
          checksum: '0'.repeat(64),
        })),
        speechAlignment: new MockTestSpeechAlignmentProvider(() => []),
        readiness: [
          {
            role: 'LLM',
            providerName: 'mock-test-llm',
            tier: 'PRODUCTION',
            commercialLicensed: true,
            notes: 'mislabelled mock',
          },
        ],
      });

      await expect(
        svc.runJob({
          jobId: 'j-prod-block',
          workerId: 'w1',
          leaseGeneration: 1,
          topicInput: { topic: 'Chủ đề bất kỳ', targetDurationSeconds: 24, tone: 'calm' },
          mood: 'CALM',
          mode: 'PRODUCTION',
          outputDir: join(tempDir, 'out-block'),
          availableMusicTracks: [],
        }),
      ).rejects.toThrow(/ProductionReadinessError/);
    } finally {
      sqlite.close();
    }
  });

  it('produces 5 distinct, topic-grounded Reels, independent Cover & In-Video hooks, and matching preview posters', async () => {
    const { db, sqlite } = createDatabase(join(tempDir, '5topics.sqlite'));
    try {
      runMigrations(sqlite);
      const now = new Date().toISOString();

      const charRefPath = join(
        process.cwd(),
        'assets',
        'characters',
        'official',
        'reference',
        'official-character-reference.jpg',
      );
      expect(existsSync(charRefPath)).toBe(true);

      db.insert(fanpageConfigs)
        .values({
          id: 'fp-dynamic',
          slug: 'van-goc-nhin',
          brandName: 'Vạn Góc Nhìn',
          slogan: 'Một thế giới, muôn cách nhìn.',
          characterReferencePath: charRefPath,
          styleProfileJson: '{}',
          voiceProvider: 'mock-tts',
          voiceId: 'vi-VN-NamMinhNeural',
          voiceRate: '0%',
          layoutConfigJson: '{}',
          musicPolicyJson: '{}',
          createdAt: now,
          updatedAt: now,
        })
        .run();

      const sampleAudio = join(
        process.cwd(),
        'assets',
        'experiments',
        'voice-test',
        'edge-tts__vi-VN-NamMinhNeural__default.mp3',
      );
      expect(existsSync(sampleAudio)).toBe(true);
      const sampleAudioSha = createHash('sha256').update(readFileSync(sampleAudio)).digest('hex');

      const baseSceneImages = [1, 2, 3, 4, 5].map((n) =>
        join(process.cwd(), 'assets', 'experiments', 'visual-consistency-test', `scene-0${n}.jpg`),
      );
      for (const p of baseSceneImages) expect(existsSync(p)).toBe(true);

      const jobSvc = new JobService(db, sqlite);

      const seenScripts = new Set<string>();
      const seenCoverHooks = new Set<string>();
      const seenVideoHooks = new Set<string>();
      const seenCoverShas = new Set<string>();

      for (const spec of FIVE_TOPICS) {
        const jobDir = join(tempDir, spec.id);
        mkdirSync(join(jobDir, 'scenes'), { recursive: true });
        mkdirSync(join(jobDir, 'audio'), { recursive: true });

        const { job } = jobSvc.createReelJob({
          fanpageId: 'fp-dynamic',
          idempotencyKey: `idem-${spec.id}`,
          topic: spec.topic,
        });
        const leased = jobSvc.claimNextJob('worker-dynamic')!;

        const llm = new MockTestLlmProvider((_call, prompt) => {
          if (prompt.includes('coverHookText')) {
            return {
              coverHookText: spec.coverHook,
              inVideoHookText: spec.inVideoHook,
              style: 'CURIOSITY',
              reasoning: `Dynamic hooks for ${spec.topic}`,
            };
          }
          if (prompt.includes('storyboardVersion')) {
            const svRow = sqlite
              .prepare('SELECT id FROM script_versions WHERE job_id = ? LIMIT 1')
              .get(job.id) as { id: string };
            const segs = [
              { text: spec.hookLine, purpose: 'HOOK' as const },
              { text: spec.dev1, purpose: 'DEVELOPMENT' as const },
              { text: spec.dev2, purpose: 'DEVELOPMENT' as const },
              { text: spec.turning, purpose: 'TURNING_POINT' as const },
              { text: spec.ending, purpose: 'ENDING' as const },
            ];
            return {
              storyboardVersion: 1,
              jobId: job.id,
              scriptVersionId: svRow.id,
              characterProfileId: 'concept-a-official-v1',
              totalScenes: 5,
              estimatedDurationSeconds: 16.0,
              scenes: segs.map((seg, idx) => ({
                sceneIndex: idx,
                title: `${spec.topic} - Cảnh ${idx + 1}`,
                purpose: seg.purpose,
                dialogueText: seg.text,
                sourceSegmentIndexes: [idx],
                estimatedDurationSeconds: 3.2,
                visualDescription: `${spec.topic} - phân cảnh ${idx + 1} Stickman Concept A`,
                characterAction: 'idle_breathing',
                characterExpression: 'Tự nhiên',
                cameraDirection: 'Medium',
                backgroundDescription: 'Nền tối xám đen ấm áp',
                lightingDescription: 'Ánh sáng vàng hổ phách dịu',
                animationMode: 'AI_I2V',
                animationPrompt: `Scene ${idx + 1} for ${spec.topic}`,
                transitionToNext: 'cut',
                continuityNotes: 'Stickman Concept A',
              })),
            };
          }
          const segs = [
            { segmentIndex: 0, text: spec.hookLine, estimatedDurationSeconds: 4, purpose: 'HOOK' as const },
            { segmentIndex: 1, text: spec.dev1, estimatedDurationSeconds: 4, purpose: 'DEVELOPMENT' as const },
            { segmentIndex: 2, text: spec.dev2, estimatedDurationSeconds: 4, purpose: 'DEVELOPMENT' as const },
            { segmentIndex: 3, text: spec.turning, estimatedDurationSeconds: 4, purpose: 'TURNING_POINT' as const },
            { segmentIndex: 4, text: spec.ending, estimatedDurationSeconds: 4, purpose: 'ENDING' as const },
          ];
          const totalWordCount = segs
            .map((s) => s.text.trim().split(/\s+/).length)
            .reduce((a, b) => a + b, 0);
          return {
            title: spec.topic,
            topic: spec.topic,
            coreMessage: spec.preferredAngle,
            hook: spec.hookLine,
            body: `${spec.dev1} ${spec.dev2} ${spec.turning}`,
            ending: spec.ending,
            segments: segs,
            estimatedDurationSeconds: 20,
            totalWordCount,
            tone: spec.tone,
            language: 'vi',
            contentWarnings: [],
            factualClaims: [],
          };
        });

        const imageGen = new MockTestImageProvider((callIndex) => {
          const src = baseSceneImages[(callIndex - 1) % baseSceneImages.length]!;
          const out = join(jobDir, 'scenes', `${spec.id}-scene-${callIndex}.jpg`);
          writeFileSync(out, readFileSync(src));
          return { assetPath: out, width: 1280, height: 720, modelVersion: 'mock-scene-v1' };
        });

        const tts = new MockTestTtsProvider(() => {
          const out = join(jobDir, 'audio', `${spec.id}.mp3`);
          writeFileSync(out, readFileSync(sampleAudio));
          return { filePath: out, durationSeconds: 16, checksum: sampleAudioSha };
        });

        const speechAlignment = new MockTestSpeechAlignmentProvider(() => [
          { text: spec.hookLine, startMs: 0, endMs: 3000 },
          { text: spec.dev1, startMs: 3000, endMs: 6200 },
          { text: spec.dev2, startMs: 6200, endMs: 9500 },
          { text: spec.turning, startMs: 9500, endMs: 12800 },
          { text: spec.ending, startMs: 12800, endMs: 15800 },
        ]);

        const pipeline = new ProductionPipelineService(db, sqlite, {
          llm,
          imageGen,
          tts,
          speechAlignment,
          readiness: [],
        });

        const res = await pipeline.runJob({
          jobId: job.id,
          workerId: 'worker-dynamic',
          leaseGeneration: leased.leaseGeneration,
          topicInput: {
            topic: spec.topic,
            tone: spec.tone,
            targetAudience: spec.targetAudience,
            preferredAngle: spec.preferredAngle,
            targetDurationSeconds: spec.targetDurationSeconds,
          },
          mood: 'REFLECTIVE',
          mode: 'MOCK',
          outputDir: jobDir,
          availableMusicTracks: [],
        });

        expect(res.status).toBe('PENDING_REVIEW');
        expect(res.checkpoint.scriptContent?.topic).toBe(spec.topic);
        expect(res.checkpoint.coverHookTitle?.text).toBe(spec.coverHook);
        expect(res.checkpoint.hookTitle?.text).toBe(spec.inVideoHook);
        expect(res.checkpoint.coverHookTitle?.text).not.toBe(res.checkpoint.hookTitle?.text);
        expect(res.checkpoint.coverMetadata?.videoVersionId).toBe(res.checkpoint.finalRenderResult?.videoVersionId);
        expect(res.checkpoint.coverMetadata?.sourceScriptVersionId).toBe(res.checkpoint.scriptVersionId);

        const narrationText = res.checkpoint.scriptContent!.segments.map((s) => s.text).join(' ');
        expect(narrationText).not.toContain('Im lặng là giữ bình yên');

        seenScripts.add(narrationText);
        seenCoverHooks.add(res.checkpoint.coverHookTitle!.text);
        seenVideoHooks.add(res.checkpoint.hookTitle!.text);
        seenCoverShas.add(res.checkpoint.coverMetadata!.coverPngSha256);

        // Verify ReviewDashboardServer auto-resolves this job's cover and sets <video poster>
        const reviewServer = new ReviewDashboardServer(db, sqlite);
        const vvId = res.checkpoint.finalRenderResult!.videoVersionId;
        const apiStream = await (async () => {
          const { PassThrough } = await import('node:stream');
          const req = Object.assign(new PassThrough(), { method: 'GET', url: `/api/reviews/${vvId}` });
          req.end();
          const chunks: Buffer[] = [];
          const resStream = new PassThrough();
          const origEnd = resStream.end.bind(resStream);
          const mockRes = Object.assign(resStream, {
            writeHead: () => mockRes,
            end: (c?: string | Buffer) => {
              if (c) chunks.push(Buffer.isBuffer(c) ? c : Buffer.from(c));
              origEnd();
              return mockRes;
            },
          });
          await reviewServer.dispatch(req as never, mockRes as never);
          return JSON.parse(Buffer.concat(chunks).toString('utf-8'));
        })();

        expect(apiStream.hasCover).toBe(true);
        expect(apiStream.coverVideoVersionId).toBe(vvId);
        expect(apiStream.coverMatchesVideoVersion).toBe(true);

        const html = renderReviewDashboardHtml(apiStream);
        expect(html).toContain(`poster="/media/cover/${encodeURIComponent(vvId)}"`);
      }

      expect(seenScripts.size).toBe(5);
      expect(seenCoverHooks.size).toBe(5);
      expect(seenVideoHooks.size).toBe(5);
      expect(seenCoverShas.size).toBe(5);
    } finally {
      sqlite.close();
    }
  }, 360000);
});
