import {
  AVAILABLE_VIETNAMESE_VOICES,
  VOICE_PREVIEW_SAMPLE_TEXT,
} from '../services/voice-preview-service.js';

export interface TopicJobSummary {
  id: string;
  topic: string;
  status: string;
  currentStage: string;
  errorMessage?: string | null;
  createdAt: string;
  latestVideoVersionId: string | null;
  publishStatus?: string | null;
  publishScheduledAt?: string | null;
  publishError?: string | null;
}

export interface TopicInputPageViewModel {
  fanpageId: string;
  brandName: string;
  slogan: string;
  jobs: TopicJobSummary[];
}

function escapeHtml(s: string): string {
  return s
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

export function renderTopicInputPageHtml(vm: TopicInputPageViewModel): string {
  const jobsHtml =
    vm.jobs.length > 0
      ? vm.jobs
          .map(
            (j) => `
          <div
            class="job-row"
            data-job-id="${escapeHtml(j.id)}"
            data-job-status="${escapeHtml(j.status)}"
            data-has-video="${j.latestVideoVersionId ? '1' : '0'}"
            data-publish-status="${escapeHtml(j.publishStatus ?? 'none')}"
          >
            <div>
              <div class="job-topic">${escapeHtml(j.topic)}</div>
              <div class="job-meta">${escapeHtml(j.id)} · ${escapeHtml(j.status)} · ${escapeHtml(j.currentStage)}</div>
              ${
                j.publishStatus && j.publishStatus !== 'cancelled'
                  ? j.publishStatus === 'published'
                    ? `<div class="job-meta" style="color:#4ade80;font-weight:600;">Đã Publish · ${escapeHtml(j.publishScheduledAt ?? '')}</div>`
                    : j.publishStatus === 'failed'
                      ? `<div class="job-meta" style="color:#f87171;">Publish lỗi: ${escapeHtml(j.publishError ?? 'Failed')}</div>`
                      : `<div class="job-meta" style="color:#fbbf24;font-weight:600;">Đang xếp lịch (${escapeHtml(j.publishStatus)}) · ${escapeHtml(j.publishScheduledAt ?? '')}</div>`
                  : j.latestVideoVersionId
                    ? `<div class="job-meta" style="color:#9ca3af;">Chưa Publish</div>`
                    : ''
              }
              ${j.errorMessage ? `<div class="job-meta" style="color:#f87171;">${escapeHtml(j.errorMessage)}</div>` : ''}
            </div>
            <div class="job-actions">
              ${
                j.latestVideoVersionId
                  ? `${
                      !j.publishStatus || j.publishStatus === 'cancelled'
                        ? `<button type="button" class="btn-publish-sm" onclick="publishFromHistory('${escapeHtml(j.latestVideoVersionId)}', this, false)">Publish</button>`
                        : j.publishStatus === 'failed'
                          ? `<button type="button" class="btn-publish-sm" style="background:#d97706;" onclick="publishFromHistory('${escapeHtml(j.latestVideoVersionId)}', this, true)">Post lại</button>`
                          : ''
                    }
                     <a class="btn-download-sm" href="/media/download/${encodeURIComponent(j.latestVideoVersionId)}">Tải video</a>
                     <a class="btn-link" href="/review/${encodeURIComponent(j.latestVideoVersionId)}">Review</a>`
                  : ''
              }
              ${
                j.status === 'FAILED'
                  ? `<button type="button" class="btn-retry" onclick="retryJob('${escapeHtml(j.id)}')">Retry</button>`
                  : ''
              }
              ${
                j.status === 'PENDING'
                  ? `<button type="button" class="btn-retry" onclick="startPendingJob('${escapeHtml(j.id)}', this)">Start lại</button>`
                  : ''
              }
              ${
                j.status !== 'RUNNING' && j.status !== 'QC_RUNNING'
                  ? `<button type="button" class="btn-delete-sm" onclick="deleteHistoryJob('${escapeHtml(j.id)}', this)">Xóa</button>`
                  : ''
              }
            </div>
          </div>`,
          )
          .join('')
      : `<div class="empty-msg">Chưa có job nào. Nhập chủ đề mới để bắt đầu.</div>`;

  return `<!DOCTYPE html>
<html lang="vi">
<head>
  <meta charset="UTF-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1.0" />
  <title>${escapeHtml(vm.brandName)} — Tạo Video Từ Chủ Đề</title>
  <style>
    :root { --bg: #0f1014; --card: #181a20; --border: #2b2e3b; --text: #f3f4f6; --muted: #9ca3af; --accent: #f59e0b; --primary: #4f46e5; --green: #16a34a; }
    * { box-sizing: border-box; }
    body { margin: 0; font-family: 'Segoe UI', system-ui, sans-serif; background: var(--bg); color: var(--text); }
    header { padding: 16px 24px; border-bottom: 1px solid var(--border); background: #14161b; }
    .brand { font-size: 18px; font-weight: 700; color: var(--accent); }
    .slogan { font-size: 12px; color: var(--muted); }
    main { max-width: 920px; margin: 24px auto; padding: 0 20px; display: grid; gap: 20px; }
    .card { background: var(--card); border: 1px solid var(--border); border-radius: 12px; padding: 20px; }
    h2 { margin: 0 0 12px; font-size: 16px; }
    label { display: block; font-size: 13px; font-weight: 600; margin: 12px 0 6px; color: #d1d5db; }
    textarea, input, select {
      width: 100%; background: #101217; color: var(--text); border: 1px solid var(--border);
      border-radius: 8px; padding: 10px 12px; font-family: inherit; font-size: 14px;
    }
    button, .btn-primary-link {
      margin-top: 16px; padding: 11px 18px; border: none; border-radius: 8px;
      background: var(--primary); color: #fff; font-weight: 700; cursor: pointer; font-size: 14px;
      text-decoration: none; display: inline-block;
    }
    button:disabled { opacity: 0.5; cursor: not-allowed; }
    .btn-green { background: var(--green); }
    .btn-secondary { background: #374151; }
    .btn-row { display: flex; flex-wrap: wrap; gap: 12px; align-items: center; margin-top: 8px; }
    .status { margin-top: 12px; font-size: 13px; color: #fbbf24; }
    .status.error { color: #f87171; }
    .preview-box {
      background: #101217; border: 1px solid var(--border); border-radius: 8px; padding: 14px;
      margin-top: 8px; line-height: 1.6; font-size: 14px;
    }
    .segment-item { padding: 8px 0; border-bottom: 1px solid #222530; }
    .segment-item:last-child { border-bottom: none; }
    .segment-tag { font-size: 11px; font-weight: 700; color: var(--accent); margin-right: 6px; }
    .hidden { display: none !important; }
    .step-badge {
      display: inline-block; padding: 3px 10px; border-radius: 999px; font-size: 12px;
      font-weight: 700; background: #262938; color: var(--accent); margin-bottom: 10px;
    }
    .video-wrap { margin-top: 14px; display: flex; flex-direction: column; align-items: flex-start; gap: 12px; }
    video { max-width: 320px; width: 100%; border-radius: 10px; border: 1px solid var(--border); background: #000; }
    .job-row {
      display: flex; justify-content: space-between; align-items: center; gap: 12px;
      padding: 12px 0; border-bottom: 1px solid var(--border);
    }
    .job-row:last-child { border-bottom: none; }
    .job-topic { font-weight: 600; font-size: 14px; }
    .job-meta { font-size: 12px; color: var(--muted); margin-top: 3px; }
    .job-actions { display: flex; gap: 10px; align-items: center; }
    .btn-link { color: var(--accent); text-decoration: none; font-size: 13px; font-weight: 600; }
    .btn-download-sm {
      background: var(--green); color: #fff; text-decoration: none; font-size: 12px;
      font-weight: 700; padding: 6px 10px; border-radius: 6px;
    }
    .btn-publish-sm {
      margin-top: 0; background: #2563eb; color: #fff; font-size: 12px;
      font-weight: 700; padding: 6px 10px; border-radius: 6px;
    }
    .btn-retry { margin-top: 0; padding: 6px 12px; font-size: 12px; background: #d97706; }
    .btn-delete-sm {
      margin-top: 0; padding: 6px 10px; font-size: 12px; font-weight: 700;
      background: #991b1b; color: #fff; border-radius: 6px;
    }
    .btn-cancel-sm { margin-top: 0; padding: 5px 10px; font-size: 12px; background: #374151; color: #f3f4f6; }
    .voice-list { display: flex; flex-direction: column; gap: 10px; margin-top: 6px; }
    .voice-card {
      background: #101217; border: 1px solid var(--border); border-radius: 10px; padding: 12px 14px;
      display: flex; justify-content: space-between; align-items: center; gap: 12px; flex-wrap: wrap;
    }
    .voice-card.selected { border-color: var(--accent); background: #181a24; }
    .voice-select-label {
      display: flex; align-items: flex-start; gap: 10px; cursor: pointer; flex: 1; min-width: 220px; margin: 0;
      color: var(--text); font-weight: 400;
    }
    .voice-select-label input[type="radio"] { width: auto; margin-top: 4px; accent-color: var(--accent); }
    .voice-name { font-size: 14px; font-weight: 700; color: #fff; }
    .voice-gender {
      display: inline-block; font-size: 11px; font-weight: 700; padding: 1px 7px; border-radius: 999px;
      margin-left: 6px; background: #262938; color: var(--accent);
    }
    .voice-desc { font-size: 12px; color: var(--muted); margin-top: 2px; }
    .voice-license { font-size: 11px; color: #9ca3af; margin-top: 2px; }
    .voice-preview-controls { display: flex; align-items: center; gap: 6px; flex-wrap: wrap; }
    .btn-voice-preview {
      margin-top: 0; padding: 6px 12px; font-size: 12px; font-weight: 700; border-radius: 6px;
      background: #2563eb; color: #fff;
    }
    .btn-voice-ctrl {
      margin-top: 0; padding: 6px 10px; font-size: 12px; font-weight: 600; border-radius: 6px;
      background: #374151; color: #f3f4f6;
    }
    .voice-preview-status { font-size: 11px; color: var(--muted); margin-top: 4px; width: 100%; }
    .voice-preview-status.error { color: #f87171; }
    .voice-preview-status.playing { color: #4ade80; }
    .voice-sample-note { font-size: 12px; color: var(--muted); margin-top: 6px; font-style: italic; }
    .queue-active-box {
      background: #101217; border: 1px solid #3b3f54; border-radius: 10px; padding: 14px; margin-top: 8px;
    }
    .progress-track {
      width: 100%; height: 8px; background: #262938; border-radius: 999px; overflow: hidden; margin-top: 10px;
    }
    .progress-fill { height: 100%; background: var(--accent); transition: width 0.3s ease; }
    .queue-item {
      display: flex; justify-content: space-between; align-items: center; gap: 12px;
      padding: 10px 12px; background: #101217; border: 1px solid var(--border); border-radius: 8px; margin-top: 8px;
    }
    .queue-pos { font-weight: 700; color: var(--accent); font-size: 13px; min-width: 24px; }
    .queue-footer { margin-top: 12px; font-size: 12px; color: var(--muted); display: flex; justify-content: space-between; }
    .empty-msg { color: var(--muted); font-size: 13px; }
  </style>
</head>
<body>
  <header>
    <div class="brand">${escapeHtml(vm.brandName)} — Tạo Video Từ Chủ Đề</div>
    <div class="slogan">${escapeHtml(vm.slogan)}</div>
  </header>

  <main>
    <!-- BƯỚC 1: NHẬP CHỦ ĐỀ & CHỌN GIỌNG ĐỌC -->
    <!-- HÀNG ĐỢI TẠO VIDEO (FIFO QUEUE) -->
    <section id="jobQueueCard" class="card hidden">
      <div style="display:flex;justify-content:space-between;align-items:center;gap:12px;">
        <div class="step-badge" style="margin:0;">Tiến trình tạo video · Hàng đợi FIFO</div>
        <span id="queueHeaderSummary" style="font-size:12px;color:var(--muted);"></span>
      </div>
      <div id="queueActiveContainer" style="margin-top:10px;"></div>
      <div id="queueWaitingContainer" style="margin-top:12px;"></div>
      <div id="queueFooter" class="queue-footer"></div>
    </section>

    <section class="card">
      <div class="step-badge">Bước 1 · Nhập chủ đề &amp; Tạo kịch bản</div>
      <h2>Tạo Video Mới Từ Chủ Đề</h2>
      <form id="topicForm" novalidate>
        <label for="topicPrompt">1. Nhập chủ đề / ý tưởng *</label>
        <textarea
          id="topicPrompt"
          name="topic"
          rows="3"
          required
          placeholder="Ví dụ: Cho mượn tiền là cách nhanh nhất để mất bạn..."
        ></textarea>

        <label for="topicContext">2. Chọn bối cảnh câu chuyện (giúp AI đi đúng hướng, không lan man)</label>
        <select id="topicContext" name="context">
          <option value="">Tự động theo chủ đề (AI tự chọn)</option>
          <option value="Công sở và sự nghiệp (đồng nghiệp, sếp, áp lực KPI, môi trường làm việc)">Công sở / Sự nghiệp</option>
          <option value="Gia đình và khoảng cách thế hệ (cha mẹ, con cái, người thân, bữa cơm nhà)">Gia đình</option>
          <option value="Tình bạn và mối quan hệ xã hội (bạn thân, tiền bạc, sự tin tưởng, ranh giới)">Bạn bè / Mối quan hệ</option>
          <option value="Tuổi trẻ và hành trình trưởng thành (lựa chọn, cô đơn, áp lực đồng trang lứa)">Tuổi trẻ / Trưởng thành</option>
          <option value="Tâm lý và cách đối nhân xử thế (ứng xử hàng ngày, ranh giới cá nhân, lời nói)">Tâm lý / Đối nhân xử thế</option>
          <option value="Triết lý sống và chiêm nghiệm cuộc đời (góc nhìn sâu sắc, buông bỏ, bình yên)">Triết lý sống / Chiêm nghiệm</option>
        </select>

        <label>3. Chọn giọng đọc AI * <span style="font-weight:400;font-size:12px;">(bấm "Nghe thử" không làm đổi giọng đang chọn)</span></label>
        <input type="hidden" id="voiceId" name="voiceId" value="${AVAILABLE_VIETNAMESE_VOICES[0]!.voiceId}" />
        <div class="voice-list" id="voiceSelectorList">
          ${AVAILABLE_VIETNAMESE_VOICES.map(
            (v, idx) => `
          <div class="voice-card${idx === 0 ? ' selected' : ''}" data-voice-card="${escapeHtml(v.voiceId)}">
            <label class="voice-select-label">
              <input type="radio" name="voiceChoice" value="${escapeHtml(v.voiceId)}" ${idx === 0 ? 'checked' : ''} />
              <div>
                <div class="voice-name">${escapeHtml(v.name)}<span class="voice-gender">${escapeHtml(v.gender)}</span></div>
                <div class="voice-desc">${escapeHtml(v.characteristics)} · <code>${escapeHtml(v.voiceId)}</code></div>
                <div class="voice-license">${escapeHtml(v.licenseNote)}</div>
              </div>
            </label>
            <div class="voice-preview-controls">
              <button type="button" class="btn-voice-preview" data-preview-toggle="${escapeHtml(v.voiceId)}">▶ Nghe thử</button>
              <button type="button" class="btn-voice-ctrl hidden" data-preview-replay="${escapeHtml(v.voiceId)}">↻ Phát lại</button>
              <button type="button" class="btn-voice-ctrl hidden" data-preview-stop="${escapeHtml(v.voiceId)}">■ Dừng</button>
            </div>
            <div class="voice-preview-status" data-preview-status="${escapeHtml(v.voiceId)}"></div>
          </div>`,
          ).join('')}
        </div>
        <div class="voice-sample-note">Mẫu nghe thử chung: "${escapeHtml(VOICE_PREVIEW_SAMPLE_TEXT)}"</div>

        <button id="submitTopicBtn" type="submit">Tạo Kịch Bản &amp; Hook Title</button>
        <div id="formStatus" class="status" role="status"></div>
      </form>

      <hr style="border:none;border-top:1px solid var(--border);margin:20px 0;" />
      <div class="step-badge" style="background:#1f2937;color:#93c5fd;">Hoặc · Tạo từ Video có sẵn (.mp4)</div>
      <div id="videoUploadBlock">
        <label for="sourceVideoFile">Chọn file Video (.mp4, tối đa 100MB)</label>
        <input id="sourceVideoFile" type="file" accept="video/mp4,.mp4" />

        <label for="sourceVideoMode">Chế độ xử lý nội dung</label>
        <select id="sourceVideoMode">
          <option value="REWRITE_ORIGINAL">Viết lại thành kịch bản gốc mới (Khuyến nghị — chuẩn bản quyền)</option>
          <option value="KEEP_TRANSCRIPT">Giữ nguyên lời thoại, chỉ đổi ảnh &amp; giọng đọc (dùng cho video của chính bạn)</option>
        </select>

        <button id="uploadVideoBtn" type="button" class="btn-secondary" style="background:#2563eb;color:#fff;">Bóc băng &amp; Tạo Video Mới</button>
        <div id="videoUploadStatus" class="status" role="status"></div>
      </div>
    </section>

    <!-- XEM TRƯỚC HOOK TITLE & NỘI DUNG KỊCH BẢN -->
    <section id="draftPreviewCard" class="card hidden">
      <div class="step-badge">Xem trước &amp; Duyệt nội dung</div>
      <h2>Hook Title &amp; Kịch bản đề xuất</h2>

      <label for="previewHookTitle">Hook Title (có thể chỉnh sửa trước khi làm video)</label>
      <input id="previewHookTitle" type="text" />

      <label>Nội dung kịch bản</label>
      <div id="previewScriptContent" class="preview-box"></div>

      <div style="display:flex;justify-content:space-between;align-items:center;margin-top:14px;">
        <label for="previewCaption" style="margin:0;">Caption Facebook Reels chuẩn SEO (tối ưu View &amp; Follow)</label>
        <button id="copyCaptionBtn" type="button" class="btn-secondary" style="margin-top:0;padding:6px 12px;font-size:12px;">Copy Caption</button>
      </div>
      <textarea id="previewCaption" rows="6" style="margin-top:6px;"></textarea>

      <div class="btn-row">
        <button id="produceVideoBtn" type="button" class="btn-green">Làm video</button>
        <button id="rewriteDraftBtn" type="button" class="btn-secondary">Chưa thích, viết lại kịch bản</button>
      </div>
      <div id="draftStatus" class="status" role="status"></div>
    </section>

    <!-- BƯỚC 2: TIẾN TRÌNH & TẢI VIDEO -->
    <section id="step2Card" class="card hidden">
      <div class="step-badge">Bước 2 · Render &amp; Tải video</div>
      <h2 id="step2Title">Đang sản xuất video...</h2>
      <div id="step2Status" class="status">Đang khởi chạy pipeline...</div>
      <button id="step2RetryBtn" type="button" class="btn-retry hidden" style="margin-top:12px;">Thử lại (Retry)</button>
      <div id="step2VideoWrap" class="video-wrap hidden">
        <video id="step2VideoPlayer" controls playsinline></video>
        <div class="btn-row">
          <a id="downloadVideoBtn" class="btn-primary-link btn-green" href="#" download>Tải video (MP4)</a>
          <button id="step2CopyCaptionBtn" type="button" class="btn-secondary">Copy Caption đăng bài</button>
          <a id="openReviewBtn" class="btn-primary-link btn-secondary" href="#">Mở trang Review chi tiết</a>
        </div>
      </div>
    </section>

    <!-- HÀNG ĐỢI TẠO VIDEO (FIFO QUEUE) -->
    <section id="jobQueueCard" class="card hidden">
      <div style="display:flex;justify-content:space-between;align-items:center;gap:12px;">
        <div class="step-badge" style="margin:0;">Tiến trình tạo video · Hàng đợi FIFO</div>
        <span id="queueHeaderSummary" style="font-size:12px;color:var(--muted);"></span>
      </div>
      <div id="queueActiveContainer" style="margin-top:10px;"></div>
      <div id="queueWaitingContainer" style="margin-top:12px;"></div>
      <div id="queueFooter" class="queue-footer"></div>
    </section>

    <section class="card">
      <div style="display:flex;justify-content:space-between;align-items:center;flex-wrap:wrap;gap:12px;margin-bottom:12px;">
        <h2 style="margin:0;">Lịch sử Job theo chủ đề</h2>
        <div style="display:flex;align-items:center;gap:8px;">
          <label for="historyStatusFilter" style="margin:0;font-size:12px;color:var(--muted);">Lọc trạng thái:</label>
          <select id="historyStatusFilter" style="width:auto;padding:6px 10px;font-size:13px;">
            <option value="all">Tất cả</option>
            <option value="READY">Đã xong video</option>
            <option value="UNPUBLISHED">Chưa Publish</option>
            <option value="PUBLISHING">Đang xếp lịch Publish</option>
            <option value="PUBLISHED">Đã Publish</option>
            <option value="ACTIVE">Đang chạy / Chờ</option>
            <option value="FAILED">Lỗi (FAILED)</option>
          </select>
        </div>
      </div>
      <div id="jobHistory">${jobsHtml}</div>
      <div id="historyPagination" style="display:flex;justify-content:space-between;align-items:center;gap:12px;margin-top:14px;padding-top:12px;border-top:1px solid var(--border);font-size:13px;color:var(--muted);">
        <button id="histPrevBtn" type="button" class="btn-secondary" style="margin-top:0;padding:6px 12px;font-size:12px;">Trang trước</button>
        <span id="histPageInfo">Trang 1 / 1</span>
        <button id="histNextBtn" type="button" class="btn-secondary" style="margin-top:0;padding:6px 12px;font-size:12px;">Trang sau</button>
      </div>
    </section>
  </main>

  <script>
    (function initTwoStepFlow() {
      const DRAFT_KEY = 'vgn_topic_prompt_draft';
      const topicEl = document.getElementById('topicPrompt');
      const contextEl = document.getElementById('topicContext');
      const voiceEl = document.getElementById('voiceId');
      const formEl = document.getElementById('topicForm');
      const submitBtn = document.getElementById('submitTopicBtn');
      const statusEl = document.getElementById('formStatus');
      const videoFileEl = document.getElementById('sourceVideoFile');
      const videoModeEl = document.getElementById('sourceVideoMode');
      const uploadVideoBtn = document.getElementById('uploadVideoBtn');
      const videoUploadStatus = document.getElementById('videoUploadStatus');

      const draftCard = document.getElementById('draftPreviewCard');
      const hookInput = document.getElementById('previewHookTitle');
      const scriptBox = document.getElementById('previewScriptContent');
      const captionInput = document.getElementById('previewCaption');
      const copyCaptionBtn = document.getElementById('copyCaptionBtn');
      const step2CopyCaptionBtn = document.getElementById('step2CopyCaptionBtn');
      const produceBtn = document.getElementById('produceVideoBtn');
      const rewriteBtn = document.getElementById('rewriteDraftBtn');
      const draftStatus = document.getElementById('draftStatus');

      const step2Card = document.getElementById('step2Card');
      const step2Title = document.getElementById('step2Title');
      const step2Status = document.getElementById('step2Status');
      const step2RetryBtn = document.getElementById('step2RetryBtn');
      const step2VideoWrap = document.getElementById('step2VideoWrap');
      const step2Player = document.getElementById('step2VideoPlayer');
      const downloadBtn = document.getElementById('downloadVideoBtn');
      const reviewBtn = document.getElementById('openReviewBtn');

      let currentJobId = null;
      let step2PollTimer = null;

      const savedDraft = sessionStorage.getItem(DRAFT_KEY);
      if (savedDraft !== null) topicEl.value = savedDraft;
      topicEl.addEventListener('input', () => sessionStorage.setItem(DRAFT_KEY, topicEl.value));

      function renderScriptPreview(data) {
        currentJobId = data.jobId;
        hookInput.value = data.hookTitle || (data.script && data.script.title) || '';
        captionInput.value = data.caption || '';
        const sc = data.script || {};
        const segs = Array.isArray(sc.segments) ? sc.segments : [];
        let html = '<div style="margin-bottom:8px;"><strong>Tiêu đề:</strong> ' + escapeClient(sc.title || '') + '</div>';
        html += '<div style="margin-bottom:10px;color:#d1d5db;"><strong>Thông điệp:</strong> ' + escapeClient(sc.coreMessage || '') + '</div>';
        for (const seg of segs) {
          html += '<div class="segment-item"><span class="segment-tag">[' + escapeClient(seg.purpose || '') + ']</span>' + escapeClient(seg.text || '') + '</div>';
        }
        scriptBox.innerHTML = html;
        draftCard.classList.remove('hidden');
        draftStatus.textContent = '';
        draftCard.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
      }

      function escapeClient(str) {
        return String(str)
          .replace(/&/g, '&amp;')
          .replace(/</g, '&lt;')
          .replace(/>/g, '&gt;')
          .replace(/"/g, '&quot;');
      }

      async function copyCaptionText(btnEl) {
        const txt = (captionInput.value || '').trim();
        if (!txt) return;
        try {
          await navigator.clipboard.writeText(txt);
          const orig = btnEl.textContent;
          btnEl.textContent = 'Đã copy!';
          setTimeout(() => { btnEl.textContent = orig; }, 1800);
        } catch {
          captionInput.select();
          document.execCommand('copy');
        }
      }

      copyCaptionBtn.addEventListener('click', () => copyCaptionText(copyCaptionBtn));
      step2CopyCaptionBtn.addEventListener('click', () => copyCaptionText(step2CopyCaptionBtn));

      formEl.addEventListener('submit', async (e) => {
        e.preventDefault();
        const topic = topicEl.value.trim();
        if (topic.length < 3) {
          statusEl.className = 'status error';
          statusEl.textContent = 'Vui lòng nhập chủ đề (tối thiểu 3 ký tự, không để trống).';
          return;
        }
        submitBtn.disabled = true;
        statusEl.className = 'status';
        statusEl.textContent = 'AI đang viết kịch bản và tạo Hook Title...';
        try {
          const payload = { topic, voiceId: voiceEl.value };
          if (contextEl && contextEl.value) payload.context = contextEl.value;
          const res = await fetch('/api/drafts', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify(payload),
          });
          const data = await res.json();
          if (!res.ok) {
            statusEl.className = 'status error';
            statusEl.textContent = data.error || 'Không thể tạo kịch bản.';
            return;
          }
          sessionStorage.removeItem(DRAFT_KEY);
          statusEl.textContent = 'Đã tạo xong kịch bản & Hook Title. Hãy xem lại bên dưới!';
          renderScriptPreview(data);
        } catch (err) {
          statusEl.className = 'status error';
          statusEl.textContent = 'Lỗi kết nối: ' + (err && err.message ? err.message : String(err));
        } finally {
          submitBtn.disabled = false;
        }
      });

      if (uploadVideoBtn) {
        uploadVideoBtn.addEventListener('click', async () => {
          const file = videoFileEl && videoFileEl.files && videoFileEl.files[0];
          if (!file) {
            videoUploadStatus.className = 'status error';
            videoUploadStatus.textContent = 'Vui lòng chọn một file video (.mp4).';
            return;
          }
          uploadVideoBtn.disabled = true;
          videoUploadStatus.className = 'status';
          videoUploadStatus.textContent = 'Đang tải video, bóc băng lời thoại và tạo kịch bản... (có thể mất 20–40 giây)';
          try {
            const res = await fetch('/api/drafts/from-video', {
              method: 'POST',
              headers: {
                'Content-Type': file.type || 'video/mp4',
                'X-File-Name': encodeURIComponent(file.name),
                'X-Voice-Id': encodeURIComponent(voiceEl.value),
                'X-Video-Mode': videoModeEl ? videoModeEl.value : 'REWRITE_ORIGINAL',
                'X-Topic-Context': contextEl && contextEl.value ? encodeURIComponent(contextEl.value) : '',
              },
              body: file,
            });
            const data = await res.json();
            if (!res.ok) {
              videoUploadStatus.className = 'status error';
              videoUploadStatus.textContent = data.error || 'Không thể xử lý video tải lên.';
              return;
            }
            videoUploadStatus.textContent =
              data.mode === 'KEEP_TRANSCRIPT'
                ? 'Đã bóc băng & giữ nguyên lời thoại. Hãy xem lại bên dưới trước khi bấm Làm video!'
                : 'Đã rút ý tưởng từ video và viết lại kịch bản gốc mới. Hãy xem lại bên dưới!';
            renderScriptPreview(data);
          } catch (err) {
            videoUploadStatus.className = 'status error';
            videoUploadStatus.textContent = 'Lỗi kết nối: ' + (err && err.message ? err.message : String(err));
          } finally {
            uploadVideoBtn.disabled = false;
          }
        });
      }

      rewriteBtn.addEventListener('click', async () => {
        if (!currentJobId) return;
        rewriteBtn.disabled = true;
        produceBtn.disabled = true;
        draftStatus.className = 'status';
        draftStatus.textContent = 'AI đang viết lại kịch bản mới hay hơn...';
        try {
          const res = await fetch('/api/drafts/' + encodeURIComponent(currentJobId) + '/rewrite', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({}),
          });
          const data = await res.json();
          if (!res.ok) {
            draftStatus.className = 'status error';
            draftStatus.textContent = data.error || 'Không thể viết lại kịch bản.';
            return;
          }
          renderScriptPreview(data);
          draftStatus.textContent = 'Đã viết lại kịch bản mới!';
        } catch (err) {
          draftStatus.className = 'status error';
          draftStatus.textContent = 'Lỗi kết nối: ' + (err && err.message ? err.message : String(err));
        } finally {
          rewriteBtn.disabled = false;
          produceBtn.disabled = false;
        }
      });

      produceBtn.addEventListener('click', async () => {
        if (!currentJobId) return;
        produceBtn.disabled = true;
        rewriteBtn.disabled = true;
        draftStatus.className = 'status';
        draftStatus.textContent = 'Đang gửi lệnh làm video...';
        try {
          const res = await fetch('/api/drafts/' + encodeURIComponent(currentJobId) + '/produce', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({
              hookTitleText: hookInput.value.trim(),
              captionText: captionInput.value.trim(),
            }),
          });
          const data = await res.json();
          if (!res.ok) {
            draftStatus.className = 'status error';
            draftStatus.textContent = data.error || 'Không thể bắt đầu làm video.';
            produceBtn.disabled = false;
            rewriteBtn.disabled = false;
            return;
          }
          draftStatus.textContent = 'Đã đưa vào hàng đợi sản xuất! Bạn có thể nhập tiếp chủ đề khác ở Bước 1.';
          step2Card.classList.remove('hidden');
          step2VideoWrap.classList.add('hidden');
          step2RetryBtn.classList.add('hidden');
          step2Title.textContent = 'Đang xếp hàng / sản xuất video...';
          step2Status.className = 'status';
          step2Status.textContent = 'Đã nhận yêu cầu! Xem tiến độ trực tiếp ở bảng Hàng đợi bên dưới.';
          topicEl.value = '';
          produceBtn.disabled = false;
          rewriteBtn.disabled = false;
          sessionStorage.removeItem(DRAFT_KEY);
          if (typeof window.__refreshVideoQueue === 'function') window.__refreshVideoQueue();
          startPollingJobForStep2(currentJobId);
        } catch (err) {
          draftStatus.className = 'status error';
          draftStatus.textContent = 'Lỗi kết nối: ' + (err && err.message ? err.message : String(err));
          produceBtn.disabled = false;
          rewriteBtn.disabled = false;
        }
      });

      step2RetryBtn.addEventListener('click', async () => {
        if (!currentJobId) return;
        step2RetryBtn.disabled = true;
        step2Status.className = 'status';
        step2Status.textContent = 'Đang thử chạy lại pipeline...';
        try {
          const res = await fetch('/api/jobs/' + encodeURIComponent(currentJobId) + '/retry', {
            method: 'POST',
          });
          if (!res.ok) {
            const errData = await res.json().catch(() => ({}));
            step2Status.className = 'status error';
            step2Status.textContent = errData.error || 'Không thể retry job.';
            return;
          }
          step2RetryBtn.classList.add('hidden');
          step2Title.textContent = 'Đang sản xuất video...';
          startPollingJobForStep2(currentJobId);
        } finally {
          step2RetryBtn.disabled = false;
        }
      });

      function startPollingJobForStep2(jobId) {
        if (step2PollTimer) clearInterval(step2PollTimer);
        step2PollTimer = setInterval(async () => {
          try {
            const res = await fetch('/api/jobs');
            if (!res.ok) return;
            const data = await res.json();
            const job = (data.jobs || []).find((j) => j.id === jobId);
            if (!job) return;
            step2Status.textContent = 'Trạng thái: ' + job.status + ' · Bước hiện tại: ' + job.currentStage;
            const isFinished =
              job.status === 'PENDING_APPROVAL' ||
              job.status === 'APPROVED' ||
              job.currentStage === 'PENDING_REVIEW';
            if (job.latestVideoVersionId && isFinished) {
              clearInterval(step2PollTimer);
              step2PollTimer = null;
              step2RetryBtn.classList.add('hidden');
              step2Title.textContent = 'Video đã hoàn tất!';
              step2Status.textContent = 'Sẵn sàng xem trước và tải về.';
              step2Player.src = '/media/video/' + encodeURIComponent(job.latestVideoVersionId);
              downloadBtn.href = '/media/download/' + encodeURIComponent(job.latestVideoVersionId);
              reviewBtn.href = '/review/' + encodeURIComponent(job.latestVideoVersionId);
              step2VideoWrap.classList.remove('hidden');
            } else if (job.status === 'FAILED') {
              clearInterval(step2PollTimer);
              step2PollTimer = null;
              step2VideoWrap.classList.add('hidden');
              step2Title.textContent = 'Quá trình làm video gặp lỗi';
              step2Status.className = 'status error';
              step2Status.textContent = job.errorMessage || 'Job failed';
              step2RetryBtn.classList.remove('hidden');
            }
          } catch {
            // ignore transient poll error
          }
        }, 2500);
      }
    })();

    async function cancelQueuedJob(jobId, btnEl) {
      if (btnEl) btnEl.disabled = true;
      try {
        const res = await fetch('/api/jobs/' + encodeURIComponent(jobId) + '/cancel', { method: 'POST' });
        if (!res.ok) {
          const d = await res.json().catch(() => ({}));
          alert(d.error || 'Không thể hủy job');
          if (btnEl) btnEl.disabled = false;
          return;
        }
        if (typeof window.__refreshVideoQueue === 'function') window.__refreshVideoQueue();
      } catch {
        if (btnEl) btnEl.disabled = false;
      }
    }

    (function initVideoQueuePanel() {
      const card = document.getElementById('jobQueueCard');
      const activeBox = document.getElementById('queueActiveContainer');
      const waitingBox = document.getElementById('queueWaitingContainer');
      const summaryEl = document.getElementById('queueHeaderSummary');
      const footerEl = document.getElementById('queueFooter');
      if (!card || !activeBox || !waitingBox) return;

      function esc(s) {
        return String(s || '')
          .replace(/&/g, '&amp;')
          .replace(/</g, '&lt;')
          .replace(/>/g, '&gt;')
          .replace(/"/g, '&quot;');
      }

      async function refreshQueue() {
        try {
          const res = await fetch('/api/jobs/queue');
          if (!res.ok) return;
          const data = await res.json();
          const active = data.activeJob;
          const queued = data.queuedJobs || [];
          const counts = data.counts || { processing: 0, queued: 0, total: 0 };

          if (counts.total === 0) {
            card.classList.add('hidden');
            return;
          }
          card.classList.remove('hidden');
          summaryEl.textContent = 'FIFO · Xử lý lần lượt';

          if (active) {
            const pctText =
              typeof active.progressPercent === 'number'
                ? active.progressPercent + '%'
                : 'Đang xử lý...';
            const barWidth =
              typeof active.progressPercent === 'number' ? active.progressPercent : 0;
            const detail = active.subDetail ? ' · ' + esc(active.subDetail) : '';
            activeBox.innerHTML =
              '<div style="font-size:12px;font-weight:700;color:var(--green);margin-bottom:4px;">● Đang hoạt động</div>' +
              '<div class="queue-active-box">' +
              '<div style="display:flex;justify-content:space-between;align-items:flex-start;gap:10px;">' +
              '<div><div class="job-topic">' + esc(active.topic) + '</div>' +
              '<div class="job-meta">' + esc(active.stepLabel) + detail + ' · Job #' + esc(active.shortId) + '</div></div>' +
              '<div style="display:flex;align-items:center;gap:8px;">' +
              '<span style="font-weight:700;color:var(--accent);font-size:14px;">' + pctText + '</span>' +
              '<button type="button" class="btn-cancel-sm" onclick="cancelQueuedJob(\\'' + esc(active.id) + '\\', this)">Hủy</button>' +
              '</div></div>' +
              (typeof active.progressPercent === 'number'
                ? '<div class="progress-track"><div class="progress-fill" style="width:' + barWidth + '%"></div></div>'
                : '') +
              '</div>';
          } else {
            activeBox.innerHTML = '<div class="empty-msg">Đang chuẩn bị nhận job tiếp theo...</div>';
          }

          if (queued.length > 0) {
            waitingBox.innerHTML =
              '<div style="font-size:12px;font-weight:700;color:var(--muted);margin-bottom:4px;">Hàng đợi (' + queued.length + ')</div>' +
              queued
                .map(
                  (q) =>
                    '<div class="queue-item">' +
                    '<div style="display:flex;align-items:center;gap:10px;">' +
                    '<span class="queue-pos">' + String(q.queuePosition).padStart(2, '0') + '</span>' +
                    '<div><div class="job-topic">' + esc(q.topic) + '</div>' +
                    '<div class="job-meta">Đang chờ (QUEUED) · Job #' + esc(q.shortId) + '</div></div>' +
                    '</div>' +
                    '<button type="button" class="btn-cancel-sm" onclick="cancelQueuedJob(\\'' + esc(q.id) + '\\', this)">Hủy</button>' +
                    '</div>',
                )
                .join('');
          } else {
            waitingBox.innerHTML = '';
          }

          footerEl.innerHTML =
            '<span>' + counts.processing + ' đang xử lý · ' + counts.queued + ' đang chờ</span>' +
            '<span>' + counts.total + ' yêu cầu</span>';
        } catch {
          // ignore transient poll error
        }
      }

      window.__refreshVideoQueue = refreshQueue;
      refreshQueue();
      setInterval(refreshQueue, 2500);
    })();

    async function retryJob(jobId) {
      const res = await fetch('/api/jobs/' + encodeURIComponent(jobId) + '/retry', { method: 'POST' });
      if (res.ok) location.reload();
      else {
        const data = await res.json().catch(() => ({}));
        alert(data.error || 'Retry failed');
      }
    }

    async function startPendingJob(jobId, btnEl) {
      if (btnEl) {
        btnEl.disabled = true;
        btnEl.textContent = 'Đang chạy...';
      }
      try {
        const res = await fetch('/api/jobs/' + encodeURIComponent(jobId) + '/start', { method: 'POST' });
        if (res.ok) location.reload();
        else {
          const data = await res.json().catch(() => ({}));
          alert(data.error || 'Start lại thất bại');
          if (btnEl) {
            btnEl.disabled = false;
            btnEl.textContent = 'Start lại';
          }
        }
      } catch (err) {
        alert(err && err.message ? err.message : 'Start lại thất bại');
        if (btnEl) {
          btnEl.disabled = false;
          btnEl.textContent = 'Start lại';
        }
      }
    }

    async function publishFromHistory(videoVersionId, btnEl, retryFailed) {
      if (btnEl) btnEl.disabled = true;
      try {
        const res = await fetch('/api/publish/schedule', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify(retryFailed ? { videoVersionId, retryFailed: true } : { videoVersionId }),
        });
        const data = await res.json().catch(() => ({}));
        if (!res.ok) {
          alert(data.error || 'Publish failed');
          if (btnEl) btnEl.disabled = false;
          return;
        }
        location.reload();
      } catch (err) {
        alert(err && err.message ? err.message : 'Publish failed');
        if (btnEl) btnEl.disabled = false;
      }
    }
    async function deleteHistoryJob(jobId, btnEl) {
      if (!confirm('Bạn có chắc muốn xóa job này khỏi lịch sử?')) return;
      if (btnEl) btnEl.disabled = true;
      try {
        const res = await fetch('/api/jobs/' + encodeURIComponent(jobId), { method: 'DELETE' });
        const data = await res.json().catch(() => ({}));
        if (!res.ok) {
          alert(data.error || 'Không thể xóa job');
          if (btnEl) btnEl.disabled = false;
          return;
        }
        location.reload();
      } catch (err) {
        alert(err && err.message ? err.message : 'Không thể xóa job');
        if (btnEl) btnEl.disabled = false;
      }
    }
    (function initHistoryFilterAndPagination() {
      const PAGE_SIZE = 8;
      const filterEl = document.getElementById('historyStatusFilter');
      const prevBtn = document.getElementById('histPrevBtn');
      const nextBtn = document.getElementById('histNextBtn');
      const pageInfo = document.getElementById('histPageInfo');
      const paginationEl = document.getElementById('historyPagination');
      const allRows = Array.from(document.querySelectorAll('#jobHistory .job-row'));

      if (!filterEl || allRows.length === 0) {
        if (paginationEl) paginationEl.style.display = 'none';
        return;
      }

      let currentPage = 1;

      function matchesFilter(row, filterVal) {
        const jobStatus = row.getAttribute('data-job-status') || '';
        const hasVideo = row.getAttribute('data-has-video') === '1';
        const pubStatus = row.getAttribute('data-publish-status') || 'none';
        if (filterVal === 'all') return true;
        if (filterVal === 'READY') return hasVideo;
        if (filterVal === 'UNPUBLISHED') return hasVideo && (pubStatus === 'none' || pubStatus === 'cancelled');
        if (filterVal === 'PUBLISHING') return pubStatus === 'pending' || pubStatus === 'uploading' || pubStatus === 'publishing';
        if (filterVal === 'PUBLISHED') return pubStatus === 'published';
        if (filterVal === 'ACTIVE') return jobStatus === 'PENDING' || jobStatus === 'RUNNING' || jobStatus === 'QC_RUNNING';
        if (filterVal === 'FAILED') return jobStatus === 'FAILED' || pubStatus === 'failed';
        return true;
      }

      function renderPage() {
        const val = filterEl.value;
        const matched = allRows.filter((r) => matchesFilter(r, val));
        const totalPages = Math.max(1, Math.ceil(matched.length / PAGE_SIZE));
        if (currentPage > totalPages) currentPage = totalPages;
        const start = (currentPage - 1) * PAGE_SIZE;
        const end = start + PAGE_SIZE;

        for (const r of allRows) r.style.display = 'none';
        matched.slice(start, end).forEach((r) => {
          r.style.display = 'flex';
        });

        pageInfo.textContent = 'Trang ' + currentPage + ' / ' + totalPages + ' (' + matched.length + ' job)';
        prevBtn.disabled = currentPage <= 1;
        nextBtn.disabled = currentPage >= totalPages;
      }

      filterEl.addEventListener('change', () => {
        currentPage = 1;
        renderPage();
      });
      prevBtn.addEventListener('click', () => {
        if (currentPage > 1) {
          currentPage -= 1;
          renderPage();
        }
      });
      nextBtn.addEventListener('click', () => {
        currentPage += 1;
        renderPage();
      });

      renderPage();
    })();

    (function initVoicePreviewAndSelector() {
      const hiddenVoiceInput = document.getElementById('voiceId');
      const cards = Array.from(document.querySelectorAll('[data-voice-card]'));
      const radios = Array.from(document.querySelectorAll('input[name="voiceChoice"]'));
      const toggleBtns = Array.from(document.querySelectorAll('[data-preview-toggle]'));
      const replayBtns = Array.from(document.querySelectorAll('[data-preview-replay]'));
      const stopBtns = Array.from(document.querySelectorAll('[data-preview-stop]'));
      if (!hiddenVoiceInput || cards.length === 0) return;

      const blobUrls = new Map();
      const durations = new Map();
      let activeVoiceId = null;
      let activeAudio = null;

      radios.forEach((r) => {
        r.addEventListener('change', () => {
          if (!r.checked) return;
          hiddenVoiceInput.value = r.value;
          cards.forEach((c) => {
            c.classList.toggle('selected', c.getAttribute('data-voice-card') === r.value);
          });
        });
      });

      function getEls(vid) {
        return {
          toggle: document.querySelector('[data-preview-toggle="' + vid + '"]'),
          replay: document.querySelector('[data-preview-replay="' + vid + '"]'),
          stop: document.querySelector('[data-preview-stop="' + vid + '"]'),
          status: document.querySelector('[data-preview-status="' + vid + '"]'),
        };
      }

      function resetUi(vid) {
        const els = getEls(vid);
        if (els.toggle) {
          els.toggle.disabled = false;
          els.toggle.textContent = '▶ Nghe thử';
        }
        if (els.stop) els.stop.classList.add('hidden');
        if (els.replay) els.replay.classList.toggle('hidden', !blobUrls.has(vid));
        if (els.status && !els.status.classList.contains('error')) {
          els.status.className = 'voice-preview-status';
          els.status.textContent = durations.has(vid) ? 'Đã tải mẫu (' + durations.get(vid) + 's)' : '';
        }
      }

      function stopCurrent() {
        if (activeAudio) {
          try {
            activeAudio.pause();
            activeAudio.currentTime = 0;
          } catch {}
          activeAudio = null;
        }
        if (activeVoiceId) {
          const prev = activeVoiceId;
          activeVoiceId = null;
          resetUi(prev);
        }
      }

      async function playVoice(vid, forceRestart) {
        if (activeVoiceId === vid && activeAudio && !forceRestart) {
          if (activeAudio.paused) {
            await activeAudio.play().catch(() => {});
            const els = getEls(vid);
            if (els.toggle) els.toggle.textContent = '⏸ Tạm dừng';
            if (els.stop) els.stop.classList.remove('hidden');
            if (els.status) {
              els.status.className = 'voice-preview-status playing';
              els.status.textContent = 'Đang phát mẫu giọng...';
            }
          } else {
            activeAudio.pause();
            const els = getEls(vid);
            if (els.toggle) els.toggle.textContent = '▶ Tiếp tục';
            if (els.status) {
              els.status.className = 'voice-preview-status';
              els.status.textContent = 'Đã tạm dừng.';
            }
          }
          return;
        }

        // Only one preview plays at a time
        stopCurrent();
        const els = getEls(vid);
        if (els.status) {
          els.status.className = 'voice-preview-status';
          els.status.textContent = 'Đang tạo/tải mẫu giọng...';
        }
        if (els.toggle) {
          els.toggle.disabled = true;
          els.toggle.textContent = 'Đang tải...';
        }

        try {
          let objUrl = blobUrls.get(vid);
          let cacheTag = '';
          if (!objUrl) {
            const res = await fetch('/api/voices/preview/' + encodeURIComponent(vid));
            if (!res.ok) {
              const errData = await res.json().catch(() => ({}));
              throw new Error(errData.error || 'Không thể tải mẫu giọng (' + res.status + ')');
            }
            const durHeader = res.headers.get('X-Voice-Duration-S');
            if (durHeader) durations.set(vid, durHeader);
            cacheTag = res.headers.get('X-Voice-Preview-Cache') === 'HIT' ? ' (cache)' : '';
            const blob = await res.blob();
            objUrl = URL.createObjectURL(blob);
            blobUrls.set(vid, objUrl);
          }

          const audio = new Audio(objUrl);
          activeAudio = audio;
          activeVoiceId = vid;

          audio.addEventListener('ended', () => {
            if (activeAudio !== audio) return;
            activeAudio = null;
            activeVoiceId = null;
            resetUi(vid);
            const cur = getEls(vid);
            if (cur.status) {
              cur.status.className = 'voice-preview-status';
              cur.status.textContent = 'Đã phát xong' + (durations.has(vid) ? ' (' + durations.get(vid) + 's)' : '') + '.';
            }
          });

          audio.addEventListener('error', () => {
            if (activeAudio !== audio) return;
            activeAudio = null;
            activeVoiceId = null;
            const cur = getEls(vid);
            if (cur.toggle) {
              cur.toggle.disabled = false;
              cur.toggle.textContent = '▶ Nghe thử';
            }
            if (cur.stop) cur.stop.classList.add('hidden');
            if (cur.status) {
              cur.status.className = 'voice-preview-status error';
              cur.status.textContent = 'Lỗi phát âm thanh mẫu.';
            }
          });

          await audio.play();
          if (els.toggle) {
            els.toggle.disabled = false;
            els.toggle.textContent = '⏸ Tạm dừng';
          }
          if (els.replay) els.replay.classList.remove('hidden');
          if (els.stop) els.stop.classList.remove('hidden');
          if (els.status) {
            els.status.className = 'voice-preview-status playing';
            els.status.textContent = 'Đang phát' + (durations.has(vid) ? ' (' + durations.get(vid) + 's)' : '') + cacheTag + '...';
          }
        } catch (err) {
          activeAudio = null;
          activeVoiceId = null;
          if (els.toggle) {
            els.toggle.disabled = false;
            els.toggle.textContent = '▶ Nghe thử';
          }
          if (els.stop) els.stop.classList.add('hidden');
          if (els.status) {
            els.status.className = 'voice-preview-status error';
            els.status.textContent = 'Lỗi: ' + (err && err.message ? err.message : String(err));
          }
        }
      }

      toggleBtns.forEach((btn) => {
        btn.addEventListener('click', (e) => {
          e.preventDefault();
          e.stopPropagation();
          playVoice(btn.getAttribute('data-preview-toggle'), false);
        });
      });
      replayBtns.forEach((btn) => {
        btn.addEventListener('click', (e) => {
          e.preventDefault();
          e.stopPropagation();
          playVoice(btn.getAttribute('data-preview-replay'), true);
        });
      });
      stopBtns.forEach((btn) => {
        btn.addEventListener('click', (e) => {
          e.preventDefault();
          e.stopPropagation();
          stopCurrent();
        });
      });
    })();
  </script>
</body>
</html>`;
}
