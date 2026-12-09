import { existsSync, readFileSync, statSync } from 'node:fs';

export interface MetaPublisherConfig {
  appId?: string;
  appSecret?: string;
  pageId: string;
  pageAccessToken: string;
  graphApiVersion?: string;
}

export interface MetaPublishResult {
  pageId: string;
  videoId: string;
  postId: string;
  success: boolean;
}

export class MetaPublishError extends Error {
  constructor(
    public readonly category: 'EXPIRED_TOKEN' | 'MISSING_PERMISSIONS' | 'TRANSIENT' | 'FATAL' | 'CONFIG_ERROR',
    message: string,
    public readonly statusCode?: number,
    public readonly fbErrorCode?: number,
  ) {
    super(message);
    this.name = 'MetaPublishError';
  }
}

export interface MetaReelsPublisher {
  validateConfig(): void;
  checkPermissions(): Promise<{ valid: boolean; pageName?: string; permissions?: string[] }>;
  publishReelFromFile(input: {
    localFilePath: string;
    caption: string;
    scheduledPublishTimeUnix?: number;
    onSessionStarted?: (videoId: string) => Promise<void> | void;
  }): Promise<MetaPublishResult>;
  publishReelFromUrl?(input: { videoUrl: string; caption: string }): Promise<MetaPublishResult>;
  reconcileVideoStatus(videoId: string): Promise<{ published: boolean; postId?: string; status?: string }>;
}

export function loadMetaConfigFromEnv(): MetaPublisherConfig {
  return {
    appId: process.env.META_APP_ID ?? '',
    appSecret: process.env.META_APP_SECRET ?? '',
    pageId: process.env.META_PAGE_ID ?? '',
    pageAccessToken: process.env.META_PAGE_ACCESS_TOKEN ?? '',
    graphApiVersion: process.env.META_GRAPH_API_VERSION ?? 'v21.0',
  };
}

export function validateMetaConfig(cfg: MetaPublisherConfig): void {
  const missing: string[] = [];
  if (!cfg.pageId.trim()) missing.push('META_PAGE_ID');
  if (!cfg.pageAccessToken.trim()) missing.push('META_PAGE_ACCESS_TOKEN');
  if (missing.length > 0) {
    throw new MetaPublishError('CONFIG_ERROR', `Missing Meta Facebook configuration: ${missing.join(', ')}`);
  }
}

function classifyMetaError(status: number, bodyText: string): MetaPublishError {
  let fbCode: number | undefined;
  let fbMsg = bodyText;
  try {
    const parsed = JSON.parse(bodyText) as { error?: { code?: number; message?: string } };
    fbCode = parsed.error?.code;
    if (parsed.error?.message) fbMsg = parsed.error.message;
  } catch {
    // raw text
  }

  if (fbCode === 190 || status === 401) {
    return new MetaPublishError('EXPIRED_TOKEN', `Meta Page Access Token expired or invalid: ${fbMsg}`, status, fbCode);
  }
  if (fbCode === 10 || fbCode === 200 || status === 403) {
    return new MetaPublishError(
      'MISSING_PERMISSIONS',
      `Meta missing required Page/Reels permissions (pages_manage_posts, pages_read_engagement): ${fbMsg}`,
      status,
      fbCode,
    );
  }
  if (status >= 500 || status === 429 || fbCode === 1 || fbCode === 2) {
    return new MetaPublishError('TRANSIENT', `Meta transient API error (${status}): ${fbMsg}`, status, fbCode);
  }
  return new MetaPublishError('FATAL', `Meta API error (${status}): ${fbMsg}`, status, fbCode);
}

export class MetaGraphReelsPublisher implements MetaReelsPublisher {
  private readonly cfg: MetaPublisherConfig;

  constructor(config?: Partial<MetaPublisherConfig>) {
    const env = loadMetaConfigFromEnv();
    this.cfg = {
      appId: config?.appId ?? env.appId,
      appSecret: config?.appSecret ?? env.appSecret,
      pageId: config?.pageId ?? env.pageId,
      pageAccessToken: config?.pageAccessToken ?? env.pageAccessToken,
      graphApiVersion: config?.graphApiVersion ?? env.graphApiVersion ?? 'v21.0',
    };
  }

  validateConfig(): void {
    validateMetaConfig(this.cfg);
  }

  async checkPermissions(): Promise<{ valid: boolean; pageName?: string; permissions?: string[] }> {
    this.validateConfig();
    const ver = this.cfg.graphApiVersion ?? 'v21.0';
    const pageRes = await fetch(
      `https://graph.facebook.com/${ver}/${encodeURIComponent(this.cfg.pageId)}?fields=id,name&access_token=${encodeURIComponent(this.cfg.pageAccessToken)}`,
    );
    if (!pageRes.ok) {
      throw classifyMetaError(pageRes.status, await pageRes.text().catch(() => ''));
    }
    const pageJson = (await pageRes.json()) as { id?: string; name?: string };
    return {
      valid: Boolean(pageJson.id),
      pageName: pageJson.name,
    };
  }

  async publishReelFromFile(input: {
    localFilePath: string;
    caption: string;
    scheduledPublishTimeUnix?: number;
    onSessionStarted?: (videoId: string) => Promise<void> | void;
  }): Promise<MetaPublishResult> {
    this.validateConfig();
    if (!existsSync(input.localFilePath)) {
      throw new MetaPublishError('FATAL', `Local MP4 file not found: ${input.localFilePath}`);
    }
    const fileSize = statSync(input.localFilePath).size;
    if (fileSize <= 0) {
      throw new MetaPublishError('FATAL', `Local MP4 file is empty: ${input.localFilePath}`);
    }
    const fileBytes = readFileSync(input.localFilePath);

    const ver = this.cfg.graphApiVersion ?? 'v21.0';
    const baseEdge = `https://graph.facebook.com/${ver}/${encodeURIComponent(this.cfg.pageId)}/video_reels`;

    // Phase 1: Start upload session
    const startRes = await fetch(baseEdge, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        upload_phase: 'start',
        access_token: this.cfg.pageAccessToken,
      }),
    });
    if (!startRes.ok) {
      throw classifyMetaError(startRes.status, await startRes.text().catch(() => ''));
    }
    const startJson = (await startRes.json()) as { video_id?: string; upload_url?: string };
    if (!startJson.video_id || !startJson.upload_url) {
      throw new MetaPublishError('FATAL', 'Meta start phase did not return video_id and upload_url');
    }

    if (input.onSessionStarted) {
      await input.onSessionStarted(startJson.video_id);
    }

    // Phase 2: Direct binary upload to rupload.facebook.com
    const uploadController = new AbortController();
    const uploadTimer = setTimeout(() => uploadController.abort(), 120_000);
    try {
      const uploadRes = await fetch(startJson.upload_url, {
        method: 'POST',
        headers: {
          Authorization: `OAuth ${this.cfg.pageAccessToken}`,
          offset: '0',
          file_size: String(fileSize),
        },
        body: fileBytes,
        signal: uploadController.signal,
      });
      if (!uploadRes.ok) {
        throw classifyMetaError(uploadRes.status, await uploadRes.text().catch(() => ''));
      }
    } catch (err) {
      if (err instanceof MetaPublishError) throw err;
      if (err instanceof Error && err.name === 'AbortError') {
        throw new MetaPublishError('TRANSIENT', 'Meta direct binary upload timed out after 120000ms');
      }
      throw new MetaPublishError('TRANSIENT', `Meta binary upload network error: ${(err as Error).message}`);
    } finally {
      clearTimeout(uploadTimer);
    }

    // Phase 3: Finish & publish (or schedule natively on Meta) Reel with caption
    const finishBody: Record<string, unknown> = {
      upload_phase: 'finish',
      video_id: startJson.video_id,
      description: input.caption,
      access_token: this.cfg.pageAccessToken,
    };
    if (typeof input.scheduledPublishTimeUnix === 'number' && Number.isFinite(input.scheduledPublishTimeUnix)) {
      finishBody['video_state'] = 'SCHEDULED';
      finishBody['scheduled_publish_time'] = Math.floor(input.scheduledPublishTimeUnix);
    } else {
      finishBody['video_state'] = 'PUBLISHED';
    }

    const finishRes = await fetch(baseEdge, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(finishBody),
    });
    if (!finishRes.ok) {
      throw classifyMetaError(finishRes.status, await finishRes.text().catch(() => ''));
    }
    const finishJson = (await finishRes.json()) as { success?: boolean; post_id?: string };
    if (!finishJson.success) {
      throw new MetaPublishError('FATAL', `Meta finish phase did not confirm success: ${JSON.stringify(finishJson)}`);
    }

    return {
      pageId: this.cfg.pageId,
      videoId: startJson.video_id,
      postId: finishJson.post_id ?? startJson.video_id,
      success: true,
    };
  }

  async publishReelFromUrl(input: {
    videoUrl: string;
    caption: string;
    scheduledPublishTimeUnix?: number;
  }): Promise<MetaPublishResult> {
    this.validateConfig();
    const ver = this.cfg.graphApiVersion ?? 'v21.0';
    const baseEdge = `https://graph.facebook.com/${ver}/${encodeURIComponent(this.cfg.pageId)}/video_reels`;

    // Phase 1: Start upload session
    const startRes = await fetch(baseEdge, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        upload_phase: 'start',
        access_token: this.cfg.pageAccessToken,
      }),
    });
    if (!startRes.ok) {
      throw classifyMetaError(startRes.status, await startRes.text().catch(() => ''));
    }
    const startJson = (await startRes.json()) as { video_id?: string; upload_url?: string };
    if (!startJson.video_id || !startJson.upload_url) {
      throw new MetaPublishError('FATAL', 'Meta start phase did not return video_id and upload_url');
    }

    // Phase 2: Hosted URL transfer to rupload.facebook.com
    const uploadRes = await fetch(startJson.upload_url, {
      method: 'POST',
      headers: {
        Authorization: `OAuth ${this.cfg.pageAccessToken}`,
        file_url: input.videoUrl,
      },
    });
    if (!uploadRes.ok) {
      throw classifyMetaError(uploadRes.status, await uploadRes.text().catch(() => ''));
    }

    // Phase 3: Finish & publish (or schedule natively on Meta) Reel with caption
    const finishBody: Record<string, unknown> = {
      upload_phase: 'finish',
      video_id: startJson.video_id,
      description: input.caption,
      access_token: this.cfg.pageAccessToken,
    };
    if (typeof input.scheduledPublishTimeUnix === 'number' && Number.isFinite(input.scheduledPublishTimeUnix)) {
      finishBody['video_state'] = 'SCHEDULED';
      finishBody['scheduled_publish_time'] = Math.floor(input.scheduledPublishTimeUnix);
    } else {
      finishBody['video_state'] = 'PUBLISHED';
    }

    const finishRes = await fetch(baseEdge, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(finishBody),
    });
    if (!finishRes.ok) {
      throw classifyMetaError(finishRes.status, await finishRes.text().catch(() => ''));
    }
    const finishJson = (await finishRes.json()) as { success?: boolean; post_id?: string };
    if (!finishJson.success) {
      throw new MetaPublishError('FATAL', `Meta finish phase did not confirm success: ${JSON.stringify(finishJson)}`);
    }

    return {
      pageId: this.cfg.pageId,
      videoId: startJson.video_id,
      postId: finishJson.post_id ?? startJson.video_id,
      success: true,
    };
  }

  async reconcileVideoStatus(
    videoId: string,
  ): Promise<{ published: boolean; postId?: string; status?: string }> {
    this.validateConfig();
    const ver = this.cfg.graphApiVersion ?? 'v21.0';
    const res = await fetch(
      `https://graph.facebook.com/${ver}/${encodeURIComponent(videoId)}?fields=id,status,permalink_url&access_token=${encodeURIComponent(this.cfg.pageAccessToken)}`,
    );
    if (!res.ok) {
      throw classifyMetaError(res.status, await res.text().catch(() => ''));
    }
    const json = (await res.json()) as {
      id?: string;
      status?: { video_status?: string; publishing_phase?: { status?: string } };
    };
    const vStatus = json.status?.video_status ?? json.status?.publishing_phase?.status ?? '';
    const published = /ready|complete|published/i.test(vStatus);
    return { published, postId: json.id, status: vStatus };
  }
}
