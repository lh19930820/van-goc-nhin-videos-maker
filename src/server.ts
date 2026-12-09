import { existsSync, mkdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { eq } from 'drizzle-orm';
import { createDatabase } from './db/client.js';
import { runMigrations } from './db/migrate.js';
import { fanpageConfigs } from './db/schema.js';
import { JobService } from './services/job-service.js';
import { PipelineWorker } from './services/pipeline-worker.js';
import { PublishWorker } from './services/publish-worker.js';
import { ReviewDashboardServer } from './ui/review-server.js';

function loadDotEnv(): void {
  const envPath = join(process.cwd(), '.env');
  if (!existsSync(envPath)) return;
  for (const line of readFileSync(envPath, 'utf8').split(/\r?\n/)) {
    const trimmed = line.trim();
    if (!trimmed || trimmed.startsWith('#')) continue;
    const eqIdx = trimmed.indexOf('=');
    if (eqIdx > 0) {
      const key = trimmed.slice(0, eqIdx).trim();
      const value = trimmed.slice(eqIdx + 1).trim();
      if (!(key in process.env)) {
        process.env[key] = value;
      }
    }
  }
}

async function main(): Promise<void> {
  loadDotEnv();

  const dataDir = join(process.cwd(), 'data');
  mkdirSync(dataDir, { recursive: true });
  const dbPath = process.env.DATABASE_PATH ?? join(dataDir, 'vgn.db');

  const { db, sqlite } = createDatabase(dbPath);
  runMigrations(sqlite);

  const jobSvc = new JobService(db, sqlite);
  const existingFanpage = db
    .select()
    .from(fanpageConfigs)
    .where(eq(fanpageConfigs.slug, 'van-goc-nhin'))
    .get();

  if (!existingFanpage) {
    jobSvc.createFanpageConfig({
      slug: 'van-goc-nhin',
      brandName: 'Vạn Góc Nhìn',
      slogan: 'Một thế giới, muôn cách nhìn.',
      characterReferencePath: 'dynamic-content-driven',
      styleProfile: { style: 'content-driven-dynamic' },
      voiceProvider: 'edge-tts',
      voiceId: 'vi-VN-HoaiMyNeural',
      voiceRate: '+0%',
      layoutConfig: { width: 1080, height: 1920 },
      musicPolicy: { mode: 'licensed_only' },
    });
  }

  const jobsOutDir = join(process.cwd(), 'assets', 'jobs');
  mkdirSync(jobsOutDir, { recursive: true });

  const worker = new PipelineWorker(db, sqlite, {
    outputBaseDir: jobsOutDir,
    mode: 'PRODUCTION',
    availableMusicTracks: [],
  });
  worker.start();

  const publishWorker = new PublishWorker(db, sqlite);
  publishWorker.start();

  const server = new ReviewDashboardServer(db, sqlite, new Map(), worker, undefined, publishWorker);
  const requestedPort = Number(process.env.PORT ?? 3000);
  const actualPort = await server.start(Number.isFinite(requestedPort) ? requestedPort : 3000);

  console.log(`Vạn Góc Nhìn AI Reels Factory đang chạy tại: http://127.0.0.1:${actualPort}`);

  const shutdown = async () => {
    worker.stop();
    publishWorker.stop();
    await server.stop();
    sqlite.close();
    process.exit(0);
  };
  process.on('SIGINT', () => void shutdown());
  process.on('SIGTERM', () => void shutdown());
}

main().catch((err) => {
  console.error('Failed to start server:', err);
  process.exit(1);
});
