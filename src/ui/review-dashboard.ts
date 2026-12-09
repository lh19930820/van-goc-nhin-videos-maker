import { PublishQueueItemView } from '../services/publish-queue-service.js';

export interface ReviewDashboardViewModel {
  videoVersionId: string;
  jobId: string;
  assemblyVersion: number;
  reviewStatus: string;
  hookTitleText: string;
  scriptTitle: string;
  narrationText: string;
  subtitlePreview: string;
  durationS: number;
  width: number;
  height: number;
  fps: number;
  codec: string;
  checksumSha256: string;
  qcStatus: 'QUALITY_PASS' | 'QUALITY_WARNING' | 'VALIDATION_ERROR';
  qcWarnings: string[];
  loudnessLufs: number | null;
  truePeakDbTp: number | null;
  hasCover: boolean;
  coverVideoVersionId?: string | null;
  coverMatchesVideoVersion?: boolean;
  publishItem?: PublishQueueItemView | null;
  publishQueue?: PublishQueueItemView[];
  history: Array<{
    videoVersionId: string;
    reviewStatus: string;
    reviewerId: string | null;
    reviewedAt: string | null;
    feedback: string | null;
  }>;
}

function escapeHtml(s: string): string {
  return s
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

export function renderReviewDashboardHtml(vm: ReviewDashboardViewModel): string {
  const qcBadgeClass =
    vm.qcStatus === 'QUALITY_PASS'
      ? 'badge-pass'
      : vm.qcStatus === 'QUALITY_WARNING'
        ? 'badge-warn'
        : 'badge-err';
  const approveDisabled = vm.qcStatus === 'VALIDATION_ERROR' || vm.reviewStatus !== 'PENDING_REVIEW';
  const actionsDisabled = vm.reviewStatus !== 'PENDING_REVIEW';

  return `<!DOCTYPE html>
<html lang="vi">
<head>
  <meta charset="UTF-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1.0" />
  <title>Vạn Góc Nhìn — Human Review (${escapeHtml(vm.videoVersionId)})</title>
  <style>
    :root {
      --bg: #0e0e11;
      --card: #17171c;
      --border: #2a2a33;
      --text: #f3f3f5;
      --muted: #9ca3af;
      --amber: #f5b942;
      --green: #22c55e;
      --red: #ef4444;
    }
    * { box-sizing: border-box; }
    body {
      margin: 0;
      font-family: 'Segoe UI', system-ui, sans-serif;
      background: var(--bg);
      color: var(--text);
      line-height: 1.5;
    }
    header {
      padding: 16px 24px;
      border-bottom: 1px solid var(--border);
      display: flex;
      justify-content: space-between;
      align-items: center;
      flex-wrap: wrap;
      gap: 12px;
    }
    .brand { font-weight: 700; font-size: 18px; color: var(--amber); }
    .slogan { font-size: 13px; color: var(--muted); }
    .container {
      max-width: 1200px;
      margin: 24px auto;
      padding: 0 16px;
      display: grid;
      grid-template-columns: 1.1fr 1fr;
      gap: 24px;
    }
    @media (max-width: 768px) {
      .container { grid-template-columns: 1fr; }
    }
    .card {
      background: var(--card);
      border: 1px solid var(--border);
      border-radius: 12px;
      padding: 20px;
      margin-bottom: 20px;
    }
    h2 { margin: 0 0 12px; font-size: 16px; color: var(--amber); }
    .media-grid {
      display: grid;
      grid-template-columns: 1fr 1fr;
      gap: 16px;
      align-items: start;
    }
    @media (max-width: 640px) {
      .media-grid { grid-template-columns: 1fr; }
    }
    video, img.cover {
      width: 100%;
      border-radius: 8px;
      background: #000;
      border: 1px solid var(--border);
    }
    .badge {
      display: inline-block;
      padding: 4px 10px;
      border-radius: 999px;
      font-size: 12px;
      font-weight: 600;
    }
    .badge-pass { background: rgba(34,197,94,0.15); color: #4ade80; border: 1px solid #22c55e; }
    .badge-warn { background: rgba(245,185,66,0.15); color: #fbbf24; border: 1px solid #f59e0b; }
    .badge-err { background: rgba(239,68,68,0.15); color: #f87171; border: 1px solid #ef4444; }
    .meta-row { display: flex; justify-content: space-between; padding: 6px 0; border-bottom: 1px solid #22222a; font-size: 13px; }
    .meta-row span:first-child { color: var(--muted); }
    pre {
      background: #101014;
      padding: 12px;
      border-radius: 8px;
      overflow-x: auto;
      font-size: 13px;
      white-space: pre-wrap;
      border: 1px solid #22222a;
    }
    .actions { display: flex; gap: 10px; flex-wrap: wrap; margin-top: 14px; }
    button {
      padding: 10px 16px;
      border-radius: 8px;
      border: none;
      font-weight: 600;
      cursor: pointer;
      font-size: 14px;
    }
    button:disabled { opacity: 0.45; cursor: not-allowed; }
    .btn-approve { background: var(--green); color: #052e16; }
    .btn-regen { background: var(--amber); color: #271a04; }
    .btn-reject { background: var(--red); color: #fff; }
    textarea, input {
      width: 100%;
      background: #101014;
      color: var(--text);
      border: 1px solid var(--border);
      border-radius: 8px;
      padding: 10px;
      margin-top: 8px;
      font-family: inherit;
    }
  </style>
</head>
<body>
  <header>
    <div>
      <div class="brand">Vạn Góc Nhìn — Human Review</div>
      <div class="slogan">Một thế giới, muôn cách nhìn.</div>
    </div>
    <div>
      <span class="badge ${qcBadgeClass}">${escapeHtml(vm.qcStatus)}</span>
      <span class="badge" style="border:1px solid #444;margin-left:8px;">${escapeHtml(vm.reviewStatus)}</span>
    </div>
  </header>

  <main class="container">
    <section>
      <div class="card">
        <h2>Video & Cover Preview (v${vm.assemblyVersion})</h2>
        <div class="media-grid">
          <div>
            <div style="font-size:12px;color:var(--muted);margin-bottom:6px;">Final MP4 (${vm.width}×${vm.height} @ ${vm.fps}fps)</div>
            <video id="reelPlayer" controls playsinline preload="metadata"${vm.hasCover ? ` poster="/media/cover/${encodeURIComponent(vm.videoVersionId)}"` : ''} src="/media/video/${encodeURIComponent(vm.videoVersionId)}"></video>
          </div>
          <div>
            <div style="font-size:12px;color:var(--muted);margin-bottom:6px;">Pre-Playback Hook Cover</div>
            ${vm.hasCover ? `<img class="cover" alt="Hook Cover" src="/media/cover/${encodeURIComponent(vm.videoVersionId)}" />` : `<div style="padding:24px;border:1px dashed var(--border);border-radius:8px;color:var(--muted);">No cover attached</div>`}
          </div>
        </div>
      </div>

      <div class="card">
        <h2>Technical Metadata & Final QC</h2>
        <div class="meta-row"><span>Video Version ID</span><code>${escapeHtml(vm.videoVersionId)}</code></div>
        ${vm.coverVideoVersionId ? `<div class="meta-row"><span>Cover Version ID</span><code>${escapeHtml(vm.coverVideoVersionId)}</code></div>` : ''}
        <div class="meta-row"><span>Duration</span><span>${vm.durationS.toFixed(2)}s</span></div>
        <div class="meta-row"><span>Codec / Format</span><span>${escapeHtml(vm.codec)} / ${vm.width}×${vm.height}</span></div>
        <div class="meta-row"><span>Loudness / True Peak</span><span>${vm.loudnessLufs ?? 'n/a'} LUFS / ${vm.truePeakDbTp ?? 'n/a'} dBTP</span></div>
        <div class="meta-row"><span>SHA-256</span><code style="font-size:11px;">${escapeHtml(vm.checksumSha256)}</code></div>
        ${vm.qcWarnings.length > 0 ? `<div style="margin-top:10px;color:#fbbf24;font-size:13px;">Warnings: ${vm.qcWarnings.map(escapeHtml).join('; ')}</div>` : ''}
      </div>
    </section>

    <section>
      <div class="card">
        <h2>Hook Title & Script</h2>
        <div style="font-size:15px;font-weight:600;color:#fff;margin-bottom:8px;">${escapeHtml(vm.hookTitleText)}</div>
        <div style="font-size:13px;color:var(--muted);margin-bottom:6px;">Script: ${escapeHtml(vm.scriptTitle)}</div>
        <pre>${escapeHtml(vm.narrationText)}</pre>
        <h2>Subtitle Preview</h2>
        <pre>${escapeHtml(vm.subtitlePreview)}</pre>
      </div>

      <div class="card">
        <h2>Human Approval Decision</h2>
        <input id="reviewerId" type="text" placeholder="Reviewer ID (e.g. editor-1)" value="reviewer-admin" />
        <textarea id="reason" rows="3" placeholder="Required for REJECT or REQUEST_REGENERATION..."></textarea>
        <div class="actions">
          <button class="btn-approve" ${approveDisabled ? 'disabled' : ''} onclick="submitDecision('APPROVE')">APPROVE</button>
          <button class="btn-regen" ${actionsDisabled ? 'disabled' : ''} onclick="submitDecision('REQUEST_REGENERATION')">REQUEST REGENERATION</button>
          <button class="btn-reject" ${actionsDisabled ? 'disabled' : ''} onclick="submitDecision('REJECT')">REJECT</button>
        </div>
        <div id="statusMsg" style="margin-top:10px;font-size:13px;"></div>
      </div>

      <div class="card">
        <h2>Facebook Reels Publishing (FIFO · Asia/Ho_Chi_Minh)</h2>
        ${
          vm.publishItem && vm.publishItem.status !== 'cancelled'
            ? `<div class="meta-row"><span>Status</span><strong>${escapeHtml(vm.publishItem.status.toUpperCase())}</strong></div>
               <div class="meta-row"><span>Scheduled Slot</span><span>${escapeHtml(vm.publishItem.scheduledLocalDisplay)}</span></div>
               <div class="meta-row"><span>Queue Position</span><span>${vm.publishItem.queuePosition ?? '—'}</span></div>
               ${vm.publishItem.facebookPostId ? `<div class="meta-row"><span>Facebook Post ID</span><code>${escapeHtml(vm.publishItem.facebookPostId)}</code></div>` : ''}
               ${vm.publishItem.lastError ? `<div style="margin-top:8px;color:#f87171;font-size:13px;">Error: ${escapeHtml(vm.publishItem.lastError)}</div>` : ''}`
            : `<div style="font-size:13px;color:var(--muted);margin-bottom:10px;">Chưa xếp lịch đăng. Bấm <strong>Publish</strong> để hệ thống tự động xếp vào khung giờ trống tiếp theo (07:00, 10:45, 19:00).</div>`
        }
        <div class="actions">
          <button
            id="publishBtn"
            type="button"
            class="btn-approve"
            ${vm.publishItem && vm.publishItem.status !== 'cancelled' ? 'disabled' : ''}
            onclick="schedulePublish()"
          >${vm.publishItem && vm.publishItem.status !== 'cancelled' ? 'Scheduled / Published' : 'Publish'}</button>
        </div>
        <div id="publishStatusMsg" style="margin-top:10px;font-size:13px;"></div>
      </div>

      <div class="card">
        <h2>Publish Queue</h2>
        ${
          vm.publishQueue && vm.publishQueue.length > 0
            ? vm.publishQueue
                .map(
                  (q) =>
                    `<div class="meta-row" style="flex-direction:column;align-items:flex-start;gap:4px;">
                      <div><strong>#${q.queuePosition ?? '-'} · ${escapeHtml(q.status.toUpperCase())}</strong> · ${escapeHtml(q.scheduledLocalDisplay)}</div>
                      <div style="font-size:12px;color:var(--muted);">Video: <a style="color:var(--amber);" href="/review/${encodeURIComponent(q.videoVersionId)}">${escapeHtml(q.videoVersionId)}</a></div>
                      <div style="font-size:12px;color:#d1d5db;">${escapeHtml(q.caption.slice(0, 120))}${q.caption.length > 120 ? '...' : ''}</div>
                      ${q.lastError ? `<div style="font-size:12px;color:#f87171;">${escapeHtml(q.lastError)}</div>` : ''}
                    </div>`,
                )
                .join('')
            : `<div style="font-size:13px;color:var(--muted);">Chưa có video nào trong hàng đợi đăng bài.</div>`
        }
      </div>

      <div class="card">
        <h2>Version & Review History</h2>
        ${vm.history.map((h) => `<div class="meta-row"><span>${escapeHtml(h.videoVersionId)} (${escapeHtml(h.reviewStatus)})</span><span>${escapeHtml(h.feedback ?? h.reviewerId ?? 'Pending')}</span></div>`).join('')}
      </div>
    </section>
  </main>

  <script>
    (function initPosterBehavior() {
      const player = document.getElementById('reelPlayer');
      if (!player || !player.getAttribute('poster')) return;
      let hasStarted = false;
      player.addEventListener('play', () => {
        hasStarted = true;
      });
      const maybeRestorePoster = () => {
        if (hasStarted && player.paused && player.currentTime === 0) {
          hasStarted = false;
          player.load();
        }
      };
      player.addEventListener('pause', maybeRestorePoster);
      player.addEventListener('seeked', maybeRestorePoster);
    })();

    async function submitDecision(action) {
      const reviewerId = document.getElementById('reviewerId').value.trim();
      const reason = document.getElementById('reason').value.trim();
      if ((action === 'REJECT' || action === 'REQUEST_REGENERATION') && reason.length < 3) {
        alert('Vui lòng nhập lý do rõ ràng (ít nhất 3 ký tự).');
        return;
      }
      if (!confirm('Xác nhận thực hiện ' + action + ' cho phiên bản ${escapeHtml(vm.videoVersionId)}?')) return;
      const res = await fetch('/api/reviews/${encodeURIComponent(vm.videoVersionId)}/decision', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ action, reviewerId, reason: reason || undefined })
      });
      const data = await res.json();
      document.getElementById('statusMsg').textContent = res.ok ? 'Saved: ' + data.reviewStatus : 'Error: ' + (data.error || res.status);
      if (res.ok) location.reload();
    }

    async function schedulePublish() {
      const btn = document.getElementById('publishBtn');
      const msg = document.getElementById('publishStatusMsg');
      btn.disabled = true;
      msg.textContent = 'Đang xếp lịch đăng Facebook Reels...';
      try {
        const res = await fetch('/api/publish/schedule', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ videoVersionId: '${escapeHtml(vm.videoVersionId)}' })
        });
        const data = await res.json();
        if (!res.ok) {
          msg.style.color = '#f87171';
          msg.textContent = 'Lỗi: ' + (data.error || res.status);
          btn.disabled = false;
          return;
        }
        msg.style.color = '#4ade80';
        msg.textContent = 'Đã xếp lịch: ' + data.item.scheduledLocalDisplay;
        location.reload();
      } catch (err) {
        msg.style.color = '#f87171';
        msg.textContent = 'Lỗi kết nối: ' + (err && err.message ? err.message : String(err));
        btn.disabled = false;
      }
    }
  </script>
</body>
</html>`;
}
