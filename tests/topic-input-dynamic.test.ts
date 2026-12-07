import { createHash } from 'node:crypto';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { IncomingMessage, ServerResponse } from 'node:http';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { PassThrough } from 'node:stream';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { MockTestImageProvider } from '../src/adapters/image-provider.js';
import { MockTestLlmProvider } from '../src/adapters/llm-provider.js';
import { MockTestSpeechAlignmentProvider } from '../src/adapters/speech-alignment-provider.js';
import { MockTestTtsProvider } from '../src/adapters/tts-provider.js';
import { createDatabase } from '../src/db/client.js';
import { runMigrations } from '../src/db/migrate.js';
import { fanpageConfigs, reelJobs } from '../src/db/schema.js';
import { eq } from 'drizzle-orm';
import { JobService } from '../src/services/job-service.js';
import { ProductionPipelineService } from '../src/services/production-pipeline-service.js';
import { ReviewDashboardServer } from '../src/ui/review-server.js';

function invoke(
  server: ReviewDashboardServer,
  method: string,
  url: string,
  body?: unknown,
): Promise<{ statusCode: number; body: Buffer }> {
  return new Promise((resolve, reject) => {
    const reqStream = new PassThrough();
    if (body !== undefined) reqStream.end(JSON.stringify(body));
    else reqStream.end();
    const req = Object.assign(reqStream, { method, url, headers: {} }) as unknown as IncomingMessage;
    const chunks: Buffer[] = [];
    let statusCode = 200;
    const resStream = new PassThrough();
    resStream.on('data', (c: Buffer) => chunks.push(c));
    resStream.on('end', () => resolve({ statusCode, body: Buffer.concat(chunks) }));
    resStream.on('error', reject);
    const origEnd = resStream.end.bind(resStream);
    const res = Object.assign(resStream, {
      writeHead(code: number) {
        statusCode = code;
        return this;
      },
      end(chunk?: string | Buffer) {
        if (chunk) chunks.push(Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk));
        origEnd();
        return this;
      },
    }) as unknown as ServerResponse;
    void server.dispatch(req, res).catch(reject);
  });
}

describe('Phase — Topic Input & Dynamic Content Generation Acceptance Tests', () => {
  let tempDir: string;

  beforeEach(() => {
    tempDir = mkdtempSync(join(tmpdir(), 'vgn-topic-input-'));
  });

  afterEach(() => {
    try {
      rmSync(tempDir, { recursive: true, force: true });
    } catch {
      // ignore transient lock
    }
  });

  it('validates Topic Input UI, rejects empty topics, preserves draft on refresh, and retains original topic on retry', async () => {
    const { db, sqlite } = createDatabase(join(tempDir, 'ui-retry.sqlite'));
    try {
      runMigrations(sqlite);
      const now = new Date().toISOString();
      const charRef = join(process.cwd(), 'assets', 'characters', 'official', 'reference', 'official-character-reference.jpg');

      db.insert(fanpageConfigs).values({
        id: 'fp-topic-1',
        slug: 'van-goc-nhin',
        brandName: 'Vạn Góc Nhìn',
        slogan: 'Một thế giới, muôn cách nhìn.',
        characterReferencePath: charRef,
        styleProfileJson: '{}',
        voiceProvider: 'edge-tts',
        voiceId: 'vi-VN-NamMinhNeural',
        voiceRate: '0%',
        layoutConfigJson: '{}',
        musicPolicyJson: '{}',
        createdAt: now,
        updatedAt: now,
      }).run();

      const server = new ReviewDashboardServer(db, sqlite);

      // 4. Refreshing the page must not silently replace or pre-fill a hardcoded topic
      const page1 = await invoke(server, 'GET', '/');
      const page2 = await invoke(server, 'GET', '/');
      expect(page1.statusCode).toBe(200);
      const html = page1.body.toString('utf-8');
      expect(html).toContain('id="topicPrompt"');
      expect(html).toContain('required');
      expect(html).toContain('placeholder=');
      expect(html).toContain('sessionStorage');
      expect(html).not.toContain('>Im lặng');
      expect(page2.body.toString('utf-8')).toContain('id="topicPrompt"');

      // 6. Empty / whitespace topic must be rejected
      const emptyRes = await invoke(server, 'POST', '/api/jobs', { topic: '   ' });
      expect(emptyRes.statusCode).toBe(400);

      const jobSvc = new JobService(db, sqlite);
      expect(() =>
        jobSvc.createReelJob({
          fanpageId: 'fp-topic-1',
          idempotencyKey: 'idem-empty',
          topic: '   ',
        }),
      ).toThrow();

      // Create Job A via HTTP
      const resA = await invoke(server, 'POST', '/api/jobs', {
        fanpageId: 'fp-topic-1',
        topic: 'Vì sao người trẻ hay thức khuya dù biết hại sức khỏe?',
        targetDurationSeconds: 24,
        tone: 'empathetic',
      });
      expect(resA.statusCode).toBe(201);
      const bodyA = JSON.parse(resA.body.toString('utf-8')) as { job: { id: string; topic: string } };
      expect(bodyA.job.topic).toBe('Vì sao người trẻ hay thức khuya dù biết hại sức khỏe?');

      // Verify immutable topic snapshot in DB
      const snapA = jobSvc.getTopicSnapshot(bodyA.job.id);
      expect(snapA.topic).toBe('Vì sao người trẻ hay thức khuya dù biết hại sức khỏe?');

      // 5. Simulate failure and retry -> original topic retained
      db.update(reelJobs)
        .set({ status: 'FAILED', errorMessage: 'Transient error' })
        .where(eq(reelJobs.id, bodyA.job.id))
        .run();

      const retryRes = await invoke(server, 'POST', `/api/jobs/${bodyA.job.id}/retry`);
      expect(retryRes.statusCode).toBe(200);
      const retriedBody = JSON.parse(retryRes.body.toString('utf-8')) as {
        job: { status: string; topic: string };
        topicSnapshot: { topic: string };
      };
      expect(retriedBody.job.status).toBe('PENDING');
      expect(retriedBody.job.topic).toBe('Vì sao người trẻ hay thức khuya dù biết hại sức khỏe?');
      expect(retriedBody.topicSnapshot.topic).toBe('Vì sao người trẻ hay thức khuya dù biết hại sức khỏe?');
    } finally {
      sqlite.close();
    }
  });

  it('produces independent Topic A and Topic B videos and rejects topic tampering on existing jobs', async () => {
    const { db, sqlite } = createDatabase(join(tempDir, 'ab-jobs.sqlite'));
    try {
      runMigrations(sqlite);
      const now = new Date().toISOString();
      const charRef = join(process.cwd(), 'assets', 'characters', 'official', 'reference', 'official-character-reference.jpg');
      const sampleAudio = join(process.cwd(), 'assets', 'experiments', 'voice-test', 'edge-tts__vi-VN-NamMinhNeural__default.mp3');
      const sampleAudioSha = createHash('sha256').update(readFileSync(sampleAudio)).digest('hex');
      const sceneImgs = [1, 2, 3, 4, 5].map((n) =>
        join(process.cwd(), 'assets', 'experiments', 'visual-consistency-test', `scene-0${n}.jpg`),
      );

      db.insert(fanpageConfigs).values({
        id: 'fp-ab',
        slug: 'van-goc-nhin',
        brandName: 'Vạn Góc Nhìn',
        slogan: 'Một thế giới, muôn cách nhìn.',
        characterReferencePath: charRef,
        styleProfileJson: '{}',
        voiceProvider: 'mock-tts',
        voiceId: 'vi-VN-NamMinhNeural',
        voiceRate: '0%',
        layoutConfigJson: '{}',
        musicPolicyJson: '{}',
        createdAt: now,
        updatedAt: now,
      }).run();

      const jobSvc = new JobService(db, sqlite);

      const topics = [
        {
          id: 'topic-a',
          topic: 'Nỗi sợ bị tụt hậu trong kỷ nguyên AI',
          hook: 'Thấy ai cũng nói về AI, đôi lúc bạn sợ mình đang bị bỏ lại phía sau.',
          dev1: 'Mỗi sáng mở điện thoại lại thấy hàng loạt công cụ mới ra đời.',
          dev2: 'Áp lực phải học thật nhanh khiến nhiều người quên mất giá trị cốt lõi của mình.',
          turning: 'Công nghệ thay đổi từng ngày, nhưng khả năng thấu hiểu con người vẫn thuộc về bạn.',
          ending: 'Học từng bước vững vàng quan trọng hơn chạy theo mọi xu hướng.',
        },
        {
          id: 'topic-b',
          topic: 'Cách giữ bình tĩnh khi bị góp ý trước đám đông',
          hook: 'Bị góp ý ngay giữa cuộc họp dễ khiến tim đập nhanh và muốn phản ứng ngay.',
          dev1: 'Bản năng tự vệ thường khiến ta nghe lời góp ý như một sự công kích.',
          dev2: 'Nhưng nếu trả lời khi đang nóng giận, thông điệp đúng cũng dễ trở nên căng thẳng.',
          turning: 'Hít một hơi sâu ba giây giúp bạn tách cảm xúc khỏi nội dung cần lắng nghe.',
          ending: 'Bình tĩnh tiếp nhận là dấu hiệu của sự trưởng thành.',
        },
      ];

      const results = [];
      for (const spec of topics) {
        const jobDir = join(tempDir, spec.id);
        mkdirSync(join(jobDir, 'scenes'), { recursive: true });
        mkdirSync(join(jobDir, 'audio'), { recursive: true });

        const { job } = jobSvc.createReelJob({
          fanpageId: 'fp-ab',
          idempotencyKey: `idem-${spec.id}`,
          topic: spec.topic,
        });
        const claimed = jobSvc.claimNextJob('worker-ab')!;

        const llm = new MockTestLlmProvider((_call, prompt) => {
          if (prompt.includes('coverHookText')) {
            return {
              coverHookText: `Góc nhìn về ${spec.topic.slice(0, 22)}`,
              inVideoHookText: `Điều ít ai nhận ra: ${spec.topic}`,
              style: 'CURIOSITY',
              reasoning: `Grounded in ${spec.topic}`,
            };
          }
          if (prompt.includes('storyboardVersion')) {
            const svRow = sqlite
              .prepare('SELECT id FROM script_versions WHERE job_id = ? LIMIT 1')
              .get(job.id) as { id: string };
            const segs = [
              { text: spec.hook, purpose: 'HOOK' as const },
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
              estimatedDurationSeconds: 16,
              scenes: segs.map((seg, idx) => ({
                sceneIndex: idx,
                title: `${spec.topic} - Cảnh ${idx + 1}`,
                purpose: seg.purpose,
                dialogueText: seg.text,
                sourceSegmentIndexes: [idx],
                estimatedDurationSeconds: 3.2,
                visualDescription: `${spec.topic} - cảnh ${idx + 1}`,
                characterAction: 'idle_breathing',
                characterExpression: 'Tự nhiên',
                cameraDirection: 'Medium',
                backgroundDescription: 'Nền tối ấm',
                lightingDescription: 'Ánh vàng dịu',
                animationMode: 'AI_I2V',
                animationPrompt: `Scene ${idx + 1} for ${spec.topic}`,
                transitionToNext: 'cut',
                continuityNotes: 'Stickman Concept A',
              })),
            };
          }
          const segs = [
            { segmentIndex: 0, text: spec.hook, estimatedDurationSeconds: 3.2, purpose: 'HOOK' as const },
            { segmentIndex: 1, text: spec.dev1, estimatedDurationSeconds: 3.2, purpose: 'DEVELOPMENT' as const },
            { segmentIndex: 2, text: spec.dev2, estimatedDurationSeconds: 3.2, purpose: 'DEVELOPMENT' as const },
            { segmentIndex: 3, text: spec.turning, estimatedDurationSeconds: 3.2, purpose: 'TURNING_POINT' as const },
            { segmentIndex: 4, text: spec.ending, estimatedDurationSeconds: 3.2, purpose: 'ENDING' as const },
          ];
          return {
            title: spec.topic,
            topic: spec.topic,
            coreMessage: spec.turning,
            hook: spec.hook,
            body: `${spec.dev1} ${spec.dev2} ${spec.turning}`,
            ending: spec.ending,
            segments: segs,
            estimatedDurationSeconds: 16,
            totalWordCount: segs.map((s) => s.text.trim().split(/\s+/).length).reduce((a, b) => a + b, 0),
            tone: 'thoughtful-empathetic',
            language: 'vi',
            contentWarnings: [],
            factualClaims: [],
          };
        });

        const pipeline = new ProductionPipelineService(db, sqlite, {
          llm,
          imageGen: new MockTestImageProvider((callIndex) => {
            const out = join(jobDir, 'scenes', `scene-${callIndex}.jpg`);
            writeFileSync(out, readFileSync(sceneImgs[(callIndex - 1) % sceneImgs.length]!));
            return { assetPath: out, width: 1280, height: 720, modelVersion: 'mock-img-v1' };
          }),
          tts: new MockTestTtsProvider(() => {
            const out = join(jobDir, 'audio', `${spec.id}.mp3`);
            writeFileSync(out, readFileSync(sampleAudio));
            return { filePath: out, durationSeconds: 16, checksum: sampleAudioSha };
          }),
          speechAlignment: new MockTestSpeechAlignmentProvider(() => [
            { text: spec.hook, startMs: 0, endMs: 3000 },
            { text: spec.dev1, startMs: 3000, endMs: 6200 },
            { text: spec.dev2, startMs: 6200, endMs: 9500 },
            { text: spec.turning, startMs: 9500, endMs: 12800 },
            { text: spec.ending, startMs: 12800, endMs: 15800 },
          ]),
          readiness: [],
        });

        // Verify TopicMismatchError if someone tries to pass a wrong topic on this job
        await expect(
          pipeline.runJob({
            jobId: job.id,
            workerId: 'worker-ab',
            leaseGeneration: claimed.leaseGeneration,
            topicInput: { topic: 'Chủ đề giả mạo khác', targetDurationSeconds: 20, tone: 'calm' },
            mood: 'REFLECTIVE',
            mode: 'MOCK',
            outputDir: jobDir,
            availableMusicTracks: [],
          }),
        ).rejects.toThrow(/TopicMismatchError/);

        const snap = jobSvc.getTopicSnapshot(job.id);
        const res = await pipeline.runJob({
          jobId: job.id,
          workerId: 'worker-ab',
          leaseGeneration: claimed.leaseGeneration,
          topicInput: {
            topic: snap.topic,
            targetDurationSeconds: snap.targetDurationSeconds,
            tone: snap.tone,
          },
          mood: 'REFLECTIVE',
          mode: 'MOCK',
          outputDir: jobDir,
          availableMusicTracks: [],
        });

        results.push(res);
      }

      const [resA, resB] = results as [typeof results[0], typeof results[0]];
      expect(resA.jobId).not.toBe(resB.jobId);
      expect(resA.checkpoint.topicSnapshot?.topic).toBe(topics[0]!.topic);
      expect(resB.checkpoint.topicSnapshot?.topic).toBe(topics[1]!.topic);
      expect(resA.checkpoint.scriptContent?.title).toBe(topics[0]!.topic);
      expect(resB.checkpoint.scriptContent?.title).toBe(topics[1]!.topic);
      expect(resA.checkpoint.hookTitle?.text).toContain(topics[0]!.topic);
      expect(resB.checkpoint.hookTitle?.text).toContain(topics[1]!.topic);
      expect(existsSync(resA.checkpoint.finalRenderResult!.outputPath)).toBe(true);
      expect(existsSync(resB.checkpoint.finalRenderResult!.outputPath)).toBe(true);
    } finally {
      sqlite.close();
    }
  }, 180000);
});
