export interface TopicJobSummary {
  id: string;
  topic: string;
  status: string;
  currentStage: string;
  errorMessage?: string | null;
  createdAt: string;
  latestVideoVersionId: string | null;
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
          <div class="job-row" data-job-id="${escapeHtml(j.id)}">
            <div>
              <div class="job-topic">${escapeHtml(j.topic)}</div>
              <div class="job-meta">${escapeHtml(j.id)} · ${escapeHtml(j.status)} · ${escapeHtml(j.currentStage)}</div>
              ${j.errorMessage ? `<div class="job-meta" style="color:#f87171;">${escapeHtml(j.errorMessage)}</div>` : ''}
            </div>
            <div class="job-actions">
              ${
                j.latestVideoVersionId
                  ? `<a class="btn-download-sm" href="/media/download/${encodeURIComponent(j.latestVideoVersionId)}">Tải video</a>
                     <a class="btn-link" href="/review/${encodeURIComponent(j.latestVideoVersionId)}">Review</a>`
                  : ''
              }
              ${
                j.status === 'FAILED'
                  ? `<button type="button" class="btn-retry" onclick="retryJob('${escapeHtml(j.id)}')">Retry</button>`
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
    .btn-retry { margin-top: 0; padding: 6px 12px; font-size: 12px; background: #d97706; }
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

        <label for="voiceId">2. Chọn giọng đọc AI *</label>
        <select id="voiceId" name="voiceId">
          <option value="vi-VN-NamMinhNeural">Nam Minh — Trầm ấm, truyền cảm (vi-VN-NamMinhNeural)</option>
          <option value="vi-VN-HoaiMyNeural">Hoài My — Nhẹ nhàng, dịu dàng (vi-VN-HoaiMyNeural)</option>
        </select>

        <button id="submitTopicBtn" type="submit">Tạo Kịch Bản &amp; Hook Title</button>
        <div id="formStatus" class="status" role="status"></div>
      </form>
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

    <section class="card">
      <h2>Lịch sử Job theo chủ đề</h2>
      <div id="jobHistory">${jobsHtml}</div>
    </section>
  </main>

  <script>
    (function initTwoStepFlow() {
      const DRAFT_KEY = 'vgn_topic_prompt_draft';
      const topicEl = document.getElementById('topicPrompt');
      const voiceEl = document.getElementById('voiceId');
      const formEl = document.getElementById('topicForm');
      const submitBtn = document.getElementById('submitTopicBtn');
      const statusEl = document.getElementById('formStatus');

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
          const res = await fetch('/api/drafts', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ topic, voiceId: voiceEl.value }),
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
            body: JSON.stringify({ hookTitleText: hookInput.value.trim() }),
          });
          const data = await res.json();
          if (!res.ok) {
            draftStatus.className = 'status error';
            draftStatus.textContent = data.error || 'Không thể bắt đầu làm video.';
            produceBtn.disabled = false;
            rewriteBtn.disabled = false;
            return;
          }
          draftStatus.textContent = 'Đã duyệt kịch bản! Đang chuyển sang Bước 2...';
          step2Card.classList.remove('hidden');
          step2VideoWrap.classList.add('hidden');
          step2RetryBtn.classList.add('hidden');
          step2Title.textContent = 'Đang sản xuất video...';
          step2Status.className = 'status';
          step2Status.textContent = 'Pipeline đang chạy (chia cảnh, tạo hình, lồng tiếng, subtitle, render MP4)...';
          step2Card.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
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

    async function retryJob(jobId) {
      const res = await fetch('/api/jobs/' + encodeURIComponent(jobId) + '/retry', { method: 'POST' });
      if (res.ok) location.reload();
      else {
        const data = await res.json().catch(() => ({}));
        alert(data.error || 'Retry failed');
      }
    }
  </script>
</body>
</html>`;
}
