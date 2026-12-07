import { createHash } from 'node:crypto';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { IncomingMessage, ServerResponse } from 'node:http';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { PassThrough } from 'node:stream';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { eq } from 'drizzle-orm';
import { MockTestImageProvider } from '../src/adapters/image-provider.js';
import { MockTestLlmProvider } from '../src/adapters/llm-provider.js';
import { MockTestSpeechAlignmentProvider } from '../src/adapters/speech-alignment-provider.js';
import { MockTestTtsProvider } from '../src/adapters/tts-provider.js';
import { createDatabase } from '../src/db/client.js';
import { runMigrations } from '../src/db/migrate.js';
import { fanpageConfigs, reelJobs } from '../src/db/schema.js';
import { JobService } from '../src/services/job-service.js';
import { PipelineWorker } from '../src/services/pipeline-worker.js';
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

describe('PipelineWorker — Auto Dispatch, Resume & Honest Production Failure', () => {
  let tempDir: string;

  beforeEach(() => {
    tempDir = mkdtempSync(join(tmpdir(), 'vgn-worker-dispatch-'));
  });

  afterEach(() => {
    try {
      rmSync(tempDir, { recursive: true, force: true });
    } catch {
      // ignore transient lock
    }
  });

  it('fails honestly in PRODUCTION mode when LLM_API_KEY is missing without faking completion or losing topic', async () => {
    const { db, sqlite } = createDatabase(join(tempDir, 'prod-fail.sqlite'));
    const prevLlm = process.env.LLM_API_KEY;
    delete process.env.LLM_API_KEY;

    try {
      runMigrations(sqlite);
      const now = new Date().toISOString();
      const charRef = join(process.cwd(), 'assets', 'characters', 'official', 'reference', 'official-character-reference.jpg');

      db.insert(fanpageConfigs).values({
        id: 'fp-w1',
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

      const jobSvc = new JobService(db, sqlite);
      const { job } = jobSvc.createReelJob({
        fanpageId: 'fp-w1',
        idempotencyKey: 'idem-stuck-1',
        topic: 'kỹ năng lắng nghe',
      });

      const worker = new PipelineWorker(db, sqlite, {
        outputBaseDir: join(tempDir, 'jobs'),
        mode: 'PRODUCTION',
      });

      const count = await worker.drainPendingJobs();
      expect(count).toBe(1);

      const updated = db.select().from(reelJobs).where(eq(reelJobs.id, job.id)).get()!;
      expect(updated.status).toBe('FAILED');
      expect(updated.topic).toBe('kỹ năng lắng nghe');
      expect(updated.errorMessage).toContain('LLM_API_KEY');
      expect(updated.finalVideoPath).toBeNull();
    } finally {
      if (prevLlm !== undefined) process.env.LLM_API_KEY = prevLlm;
      sqlite.close();
    }
  });

  it('resumes existing PENDING jobs and auto-dispatches POST /api/jobs to PENDING_APPROVAL with rendered MP4', async () => {
    const { db, sqlite } = createDatabase(join(tempDir, 'auto-dispatch.sqlite'));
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
        id: 'fp-w2',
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
      // Pre-existing PENDING job (simulating stuck job before worker existed)
      const { job: existingPending } = jobSvc.createReelJob({
        fanpageId: 'fp-w2',
        idempotencyKey: 'idem-existing-pending',
        topic: 'kỹ năng lắng nghe',
      });

      const worker = new PipelineWorker(db, sqlite, {
        outputBaseDir: join(tempDir, 'jobs'),
        mode: 'MOCK',
        providers: {
          llm: new MockTestLlmProvider((_call, prompt) => {
            const activeJob = db
              .select()
              .from(reelJobs)
              .where(eq(reelJobs.status, 'RUNNING'))
              .get()!;
            const topic = activeJob.topic;
            if (prompt.includes('coverHookText')) {
              return {
                coverHookText: `Góc nhìn về ${topic.slice(0, 20)}`,
                inVideoHookText: `Điều ít ai nhận ra về ${topic}`,
                style: 'CURIOSITY',
                reasoning: `Hooks for ${topic}`,
              };
            }
            if (prompt.includes('storyboardVersion')) {
              const svRow = sqlite
                .prepare('SELECT id FROM script_versions WHERE job_id = ? LIMIT 1')
                .get(activeJob.id) as { id: string };
              return {
                storyboardVersion: 1,
                jobId: activeJob.id,
                scriptVersionId: svRow.id,
                characterProfileId: 'concept-a-official-v1',
                totalScenes: 5,
                estimatedDurationSeconds: 16,
                scenes: [0, 1, 2, 3, 4].map((idx) => ({
                  sceneIndex: idx,
                  title: `${topic} - Cảnh ${idx + 1}`,
                  purpose: idx === 0 ? 'HOOK' : idx === 3 ? 'TURNING_POINT' : idx === 4 ? 'ENDING' : 'DEVELOPMENT',
                  dialogueText: `Đây là câu thoại số ${idx + 1} dành riêng cho chủ đề ${topic}.`,
                  sourceSegmentIndexes: [idx],
                  estimatedDurationSeconds: 3.2,
                  visualDescription: `${topic} - cảnh ${idx + 1}`,
                  characterAction: 'idle_breathing',
                  characterExpression: 'Tự nhiên',
                  cameraDirection: 'Medium',
                  backgroundDescription: 'Nền tối ấm',
                  lightingDescription: 'Ánh vàng dịu',
                  animationMode: 'AI_I2V',
                  animationPrompt: `Scene ${idx + 1}`,
                  transitionToNext: 'cut',
                  continuityNotes: 'Stickman Concept A',
                })),
              };
            }
            const segs = [0, 1, 2, 3, 4].map((idx) => ({
              segmentIndex: idx,
              text: `Đây là câu thoại số ${idx + 1} dành riêng cho chủ đề ${topic}.`,
              estimatedDurationSeconds: 3.2,
              purpose: (idx === 0 ? 'HOOK' : idx === 3 ? 'TURNING_POINT' : idx === 4 ? 'ENDING' : 'DEVELOPMENT') as
                | 'HOOK'
                | 'DEVELOPMENT'
                | 'TURNING_POINT'
                | 'ENDING',
            }));
            return {
              title: topic,
              topic,
              coreMessage: `Thông điệp về ${topic}`,
              hook: segs[0]!.text,
              body: `${segs[1]!.text} ${segs[2]!.text} ${segs[3]!.text}`,
              ending: segs[4]!.text,
              segments: segs,
              estimatedDurationSeconds: 16,
              totalWordCount: segs.map((s) => s.text.trim().split(/\s+/).length).reduce((a, b) => a + b, 0),
              tone: 'thoughtful-empathetic',
              language: 'vi',
              contentWarnings: [],
              factualClaims: [],
            };
          }),
          imageGen: new MockTestImageProvider((callIndex, input) => {
            const dir = join(tempDir, 'gen-imgs');
            mkdirSync(dir, { recursive: true });
            const out = join(dir, `${input.idempotencyKey}-${callIndex}.jpg`);
            writeFileSync(out, readFileSync(sceneImgs[(callIndex - 1) % sceneImgs.length]!));
            return { assetPath: out, width: 1280, height: 720, modelVersion: 'mock-img' };
          }),
          tts: new MockTestTtsProvider((_call, inp) => {
            mkdirSync(join(inp.outputPath, '..'), { recursive: true });
            writeFileSync(inp.outputPath, readFileSync(sampleAudio));
            return { filePath: inp.outputPath, durationSeconds: 16, checksum: sampleAudioSha };
          }),
          speechAlignment: new MockTestSpeechAlignmentProvider(() => [
            { text: 'Câu 1', startMs: 0, endMs: 3000 },
            { text: 'Câu 2', startMs: 3000, endMs: 6200 },
            { text: 'Câu 3', startMs: 6200, endMs: 9500 },
            { text: 'Câu 4', startMs: 9500, endMs: 12800 },
            { text: 'Câu 5', startMs: 12800, endMs: 15800 },
          ]),
          readiness: [],
        },
      });

      const server = new ReviewDashboardServer(db, sqlite, new Map(), worker);

      // 1. Existing PENDING job resumes via drainPendingJobs()
      const resumedCount = await worker.drainPendingJobs();
      expect(resumedCount).toBe(1);
      const resumedJob = db.select().from(reelJobs).where(eq(reelJobs.id, existingPending.id)).get()!;
      expect(resumedJob.errorMessage).toBeNull();
      expect(resumedJob.status).toBe('PENDING_APPROVAL');
      expect(resumedJob.currentStage).toBe('PENDING_REVIEW');
      expect(resumedJob.topic).toBe('kỹ năng lắng nghe');
      expect(resumedJob.finalVideoPath && existsSync(resumedJob.finalVideoPath)).toBe(true);

      // 2. New job via POST /api/jobs is auto-dispatched
      const postRes = await invoke(server, 'POST', '/api/jobs', {
        fanpageId: 'fp-w2',
        topic: 'cách vượt qua sự tự ti',
      });
      expect(postRes.statusCode).toBe(201);
      const createdId = (JSON.parse(postRes.body.toString('utf-8')) as { job: { id: string } }).job.id;

      // Wait briefly for async trigger() drain to finish
      const deadline = Date.now() + 60000;
      while (Date.now() < deadline) {
        const row = db.select().from(reelJobs).where(eq(reelJobs.id, createdId)).get()!;
        if (row.status === 'PENDING_APPROVAL' || row.status === 'FAILED') break;
        await new Promise((r) => setTimeout(r, 250));
      }

      const finalRow = db.select().from(reelJobs).where(eq(reelJobs.id, createdId)).get()!;
      expect(finalRow.status).toBe('PENDING_APPROVAL');
      expect(finalRow.topic).toBe('cách vượt qua sự tự ti');
      expect(finalRow.finalVideoPath && existsSync(finalRow.finalVideoPath)).toBe(true);
    } finally {
      sqlite.close();
    }
  }, 120000);
});
