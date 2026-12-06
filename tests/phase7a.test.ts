import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import { eq } from 'drizzle-orm';
import { createDatabase } from '../src/db/client.js';
import { runMigrations } from '../src/db/migrate.js';
import {
  fanpageConfigs,
  jobEventLogs,
  sceneAttempts,
  sceneRecords,
  scriptVersions
} from '../src/db/schema.js';
import { computeInputHash } from '../src/domain/hash.js';
import {
  assertJobTransition,
  assertSceneTransition,
  computeInvalidationOnSceneRetry,
  computeInvalidationOnScriptChange
} from '../src/domain/state-machine.js';
import { FanpageConfigInputSchema } from '../src/domain/schemas.js';
import { JobService } from '../src/services/job-service.js';

describe('Phase 7A — Core Foundation', () => {
  let ctx: ReturnType<typeof createDatabase>;
  let service: JobService;

  beforeEach(() => {
    ctx = createDatabase(':memory:');
    runMigrations(ctx.sqlite);
    service = new JobService(ctx.db, ctx.sqlite);
  });

  afterEach(() => {
    ctx.sqlite.close();
  });

  function seedFanpage() {
    return service.createFanpageConfig({
      slug: 'van-goc-nhin',
      brandName: 'Vạn Góc Nhìn',
      slogan: 'Một thế giới, muôn cách nhìn.',
      characterReferencePath: 'assets/characters/official/reference/official-character-reference.jpg',
      styleProfile: { theme: 'dark-amber', character: 'concept-a' },
      voiceProvider: 'edge-tts',
      voiceId: 'vi-VN-NamMinhNeural',
      voiceRate: '0%',
      layoutConfig: { width: 1080, height: 1920 },
      musicPolicy: { requireCommercialLicense: true }
    });
  }

  it('1. Database migrations create all 9 tables', () => {
    const tables = ctx.sqlite
      .prepare("SELECT name FROM sqlite_master WHERE type='table' ORDER BY name")
      .all() as Array<{ name: string }>;
    const names = tables.map((t) => t.name);
    expect(names).toEqual(
      expect.arrayContaining([
        'fanpage_configs',
        'reel_jobs',
        'script_versions',
        'scene_records',
        'scene_attempts',
        'audio_assets',
        'qc_reports',
        'approval_records',
        'job_event_logs'
      ])
    );
  });

  it('2. Schema validation rejects invalid fanpage slug', () => {
    expect(() =>
      FanpageConfigInputSchema.parse({
        slug: 'INVALID SLUG!',
        brandName: 'Test',
        slogan: 'Slogan',
        characterReferencePath: 'ref.jpg',
        styleProfile: {},
        voiceProvider: 'edge-tts',
        voiceId: 'vi-VN-NamMinhNeural',
        voiceRate: '0%',
        layoutConfig: {},
        musicPolicy: {}
      })
    ).toThrow();
  });

  it('3. State transitions enforce valid job and scene lifecycles', () => {
    expect(() => assertJobTransition('PENDING', 'RUNNING')).not.toThrow();
    expect(() => assertJobTransition('PENDING', 'APPROVED')).toThrow();
    expect(() => assertSceneTransition('PENDING', 'RUNNING')).not.toThrow();
    expect(() => assertSceneTransition('PENDING', 'COMPLETED')).toThrow();
  });

  it('4. Idempotency deduplicates duplicate job requests & hashes deterministically', () => {
    const fp = seedFanpage();
    const first = service.createReelJob({
      fanpageId: fp.id,
      idempotencyKey: 'idem-001',
      topic: 'Kiếm tiền tuy khó, tiết kiệm tiền còn khó hơn'
    });
    const second = service.createReelJob({
      fanpageId: fp.id,
      idempotencyKey: 'idem-001',
      topic: 'Kiếm tiền tuy khó, tiết kiệm tiền còn khó hơn'
    });

    expect(first.deduplicated).toBe(false);
    expect(second.deduplicated).toBe(true);
    expect(second.job.id).toBe(first.job.id);

    const h1 = computeInputHash({
      prompt: 'p1',
      referenceAssetChecksum: 'abc',
      scriptVersion: 1,
      styleProfileVersion: 'v1',
      providerModelVersion: 'm1',
      generationParams: { b: 2, a: 1 },
      sceneConfig: { aspect: '16:9' }
    });
    const h2 = computeInputHash({
      prompt: 'p1',
      referenceAssetChecksum: 'abc',
      scriptVersion: 1,
      styleProfileVersion: 'v1',
      providerModelVersion: 'm1',
      generationParams: { a: 1, b: 2 },
      sceneConfig: { aspect: '16:9' }
    });
    expect(h1).toBe(h2);
  });

  it('5 & 6. Atomic job claiming & concurrent worker protection', () => {
    const fp = seedFanpage();
    service.createReelJob({
      fanpageId: fp.id,
      idempotencyKey: 'idem-claim-1',
      topic: 'Topic 1'
    });

    const w1 = service.claimNextJob('worker-1');
    const w2 = service.claimNextJob('worker-2');

    expect(w1).not.toBeNull();
    expect(w1?.lockedBy).toBe('worker-1');
    expect(w1?.status).toBe('RUNNING');
    expect(w2).toBeNull();
  });

  it('7 & 8. Heartbeat & stale lock recovery', () => {
    const fp = seedFanpage();
    const { job } = service.createReelJob({
      fanpageId: fp.id,
      idempotencyKey: 'idem-hb-1',
      topic: 'Topic HB'
    });

    const claimed = service.claimNextJob('worker-1', '2026-12-06T00:00:00.000Z');
    const hbOk = service.heartbeatJob(job.id, 'worker-1', claimed!.leaseGeneration, '2026-12-06T00:00:15.000Z');
    const hbWrongWorker = service.heartbeatJob(job.id, 'worker-2', claimed!.leaseGeneration, '2026-12-06T00:00:20.000Z');
    expect(hbOk).toBe(true);
    expect(hbWrongWorker).toBe(false);

    const recovered = service.recoverStaleLocks('2026-12-06T00:02:30.000Z', '2026-12-06T00:03:00.000Z');
    expect(recovered).toBe(1);

    const reclaimed = service.claimNextJob('worker-2', '2026-12-06T00:03:01.000Z');
    expect(reclaimed?.lockedBy).toBe('worker-2');
  });

  it('9 & 10. Scene retry metadata & dependency invalidation', () => {
    const fp = seedFanpage();
    const { job } = service.createReelJob({
      fanpageId: fp.id,
      idempotencyKey: 'idem-scene-1',
      topic: 'Topic Scene'
    });

    const now = new Date().toISOString();
    ctx.db
      .insert(scriptVersions)
      .values({
        id: 'sv-1',
        jobId: job.id,
        version: 1,
        title: 'Title',
        narrationVi: 'Nội dung',
        subtitleText: 'Nội dung',
        estimatedDurationS: 24,
        createdAt: now
      })
      .run();

    ctx.db
      .insert(sceneRecords)
      .values({
        id: 'sc-1',
        jobId: job.id,
        scriptVersionId: 'sv-1',
        sceneIndex: 1,
        narrationSegment: 'Đoạn 1',
        durationS: 4,
        animationMode: '2D_RIG',
        imagePrompt: 'prompt',
        status: 'FAILED',
        createdAt: now,
        updatedAt: now
      })
      .run();

    const r1 = service.retryScene('sc-1', '2d-rig', { frameCount: 120 });
    const r2 = service.retryScene('sc-1', '2d-rig', { frameCount: 120 });
    expect(r1.attemptNumber).toBe(1);
    expect(r2.attemptNumber).toBe(2);

    const attempts = ctx.db.select().from(sceneAttempts).where(eq(sceneAttempts.sceneId, 'sc-1')).all();
    expect(attempts).toHaveLength(2);

    expect(computeInvalidationOnSceneRetry()).toEqual({
      keepUnaffectedScenes: true,
      keepVoiceAndSubtitles: true,
      regenerateScenes: false,
      regenerateVoiceAndSubtitles: false,
      invalidateFinalRender: true,
      invalidateQcReports: true,
      invalidateApprovals: true
    });

    expect(computeInvalidationOnScriptChange().regenerateVoiceAndSubtitles).toBe(true);
  });

  it('11 & 12. Config snapshot immutability & job event logs', () => {
    const fp = seedFanpage();
    const { job } = service.createReelJob({
      fanpageId: fp.id,
      idempotencyKey: 'idem-snap-1',
      topic: 'Topic Snapshot'
    });

    ctx.db
      .update(fanpageConfigs)
      .set({ voiceId: 'other-voice', updatedAt: new Date().toISOString() })
      .where(eq(fanpageConfigs.id, fp.id))
      .run();

    const snapshot = JSON.parse(job.configSnapshotJson) as { voiceId: string };
    expect(snapshot.voiceId).toBe('vi-VN-NamMinhNeural');

    const logs = ctx.db.select().from(jobEventLogs).where(eq(jobEventLogs.jobId, job.id)).all();
    expect(logs.length).toBeGreaterThanOrEqual(1);
  });
});
