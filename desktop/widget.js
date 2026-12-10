(() => {
  const params = new URLSearchParams(location.search);
  const SERVER_ORIGIN = params.get('origin') || 'http://localhost:47831';
  const DESKTOP_TOKEN = params.get('token') || '';
  const API_URL = `${SERVER_ORIGIN}/api/control-center/companion/summary`;
  const POLL_INTERVAL_MS = 2500;

  const rootEl = document.getElementById('widget-root');
  const connDot = document.getElementById('conn-dot');
  const statusBanner = document.getElementById('status-banner');
  const approvalBadge = document.getElementById('approval-badge');
  const approvalCountEl = document.getElementById('approval-count');
  const soundToggleBtn = document.getElementById('sound-toggle');
  const hideBtn = document.getElementById('hide-btn');
  const taskListEl = document.getElementById('task-list');

  let soundEnabled = true;
  let initialized = false;
  let lastReportedHeight = 0;
  let audioCtx = null;

  // 작업 ID별 이전 상태 저장 (단순 갱신 시간이 아닌 실제 상태 전환 감지용)
  const prevStateMap = new Map();

  const ACTIVE_STATUSES = new Set([
    'pending_delivery',
    'in_progress',
    'restarting',
    'revising',
    'cross_reviewing',
    'pending_permission',
    'pending_approval',
  ]);
  const ERROR_STATUSES = new Set(['failed', 'interrupted']);
  const STAGE_NAMES = ['접수', '작업', '검수', '커밋·워크', '완료'];

  function getAudioContext() {
    if (!audioCtx) {
      const Ctx = window.AudioContext || window.webkitAudioContext;
      if (Ctx) audioCtx = new Ctx();
    }
    if (audioCtx && audioCtx.state === 'suspended') {
      audioCtx.resume().catch(() => {});
    }
    return audioCtx;
  }

  function playTone(type) {
    if (!soundEnabled) return;
    try {
      const ctx = getAudioContext();
      if (!ctx) return;

      const now = ctx.currentTime;
      const notes = type === 'error'
        ? [
            { freq: 330, start: 0, dur: 0.14, wave: 'sawtooth', gain: 0.08 },
            { freq: 240, start: 0.16, dur: 0.22, wave: 'sawtooth', gain: 0.08 },
          ]
        : [
            { freq: 523.25, start: 0, dur: 0.11, wave: 'sine', gain: 0.1 },
            { freq: 659.25, start: 0.11, dur: 0.18, wave: 'sine', gain: 0.1 },
          ];

      for (const n of notes) {
        const osc = ctx.createOscillator();
        const gain = ctx.createGain();
        osc.type = n.wave;
        osc.frequency.setValueAtTime(n.freq, now + n.start);
        gain.gain.setValueAtTime(0.001, now + n.start);
        gain.gain.exponentialRampToValueAtTime(n.gain, now + n.start + 0.02);
        gain.gain.exponentialRampToValueAtTime(0.001, now + n.start + n.dur);
        osc.connect(gain);
        gain.connect(ctx.destination);
        osc.start(now + n.start);
        osc.stop(now + n.start + n.dur + 0.02);
      }
    } catch {
      // 오디오 장치 오류 시 무시하고 위젯 동작 유지
    }
  }

  function isFinalCompleted(order) {
    return order.status === 'approved' && Boolean(order.approvedAt || order.savedToArchive);
  }

  function resolveStage(order) {
    const status = order.status;
    if (ERROR_STATUSES.has(status)) {
      return {
        label: status === 'interrupted' ? '작업 중단' : '오류 발생',
        percent: 100,
        stepIndex: 1,
        fillClass: 'is-error',
        cardClass: 'is-error',
        labelClass: 'is-error',
      };
    }
    if (isFinalCompleted(order) || status === 'approved') {
      return {
        label: isFinalCompleted(order) ? '최종 완료' : '승인됨(마무리 중)',
        percent: isFinalCompleted(order) ? 100 : 95,
        stepIndex: 4,
        fillClass: 'is-done',
        cardClass: 'is-done',
        labelClass: 'is-done',
      };
    }
    if (status === 'pending_approval' || status === 'pending_permission') {
      return {
        label: status === 'pending_permission' ? '권한 승인 대기' : '승인 대기',
        percent: 88,
        stepIndex: 3,
        fillClass: 'is-approval',
        cardClass: 'is-approval',
        labelClass: 'is-approval',
      };
    }
    if (order.release && (status === 'in_progress' || status === 'restarting')) {
      return {
        label: '커밋·워크 실행',
        percent: 82,
        stepIndex: 3,
        fillClass: 'is-release',
        cardClass: '',
        labelClass: '',
      };
    }
    if (status === 'cross_reviewing') {
      return {
        label: '토순이 검수 중',
        percent: 65,
        stepIndex: 2,
        fillClass: 'is-review',
        cardClass: '',
        labelClass: '',
      };
    }
    if (status === 'revising') {
      return {
        label: '수정 보완 중',
        percent: 48,
        stepIndex: 1,
        fillClass: '',
        cardClass: '',
        labelClass: '',
      };
    }
    if (status === 'in_progress' || status === 'restarting') {
      return {
        label: status === 'restarting' ? '재시작·인계 중' : '작업 진행 중',
        percent: 36,
        stepIndex: 1,
        fillClass: '',
        cardClass: '',
        labelClass: '',
      };
    }
    return {
      label: '접수·배달 대기',
      percent: 12,
      stepIndex: 0,
      fillClass: '',
      cardClass: '',
      labelClass: '',
    };
  }

  function escapeHtml(str) {
    return String(str || '')
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;');
  }

  function renderTasks(orders, employees) {
    const empMap = new Map((employees || []).map((e) => [e.id, e.displayName || e.id]));
    const now = Date.now();

    // 활성 작업 우선, 최근 90초 이내 완료/오류 작업도 함께 표시
    const visibleOrders = (orders || []).filter((o) => {
      if (ACTIVE_STATUSES.has(o.status)) return true;
      const updatedMs = Date.parse(o.updatedAt || o.approvedAt || '');
      return Number.isFinite(updatedMs) && now - updatedMs <= 90000;
    });

    if (visibleOrders.length === 0) {
      taskListEl.innerHTML = '<div class="empty-state">진행 중인 작업이 없습니다</div>';
      return;
    }

    taskListEl.innerHTML = visibleOrders
      .map((order) => {
        const stage = resolveStage(order);
        const aiName = empMap.get(order.currentAssignee) || order.currentAssignee || '미배정';
        const stepsHtml = STAGE_NAMES.map((name, idx) => {
          const cls = idx < stage.stepIndex ? 'done' : idx === stage.stepIndex ? 'active' : '';
          return `<span class="${cls}">${name}</span>`;
        }).join('');

        return `
          <div class="task-card ${stage.cardClass}">
            <div class="task-top">
              <div class="task-title" title="${escapeHtml(order.title)}">${escapeHtml(order.title || '제목 없는 작업')}</div>
              <span class="task-ai">${escapeHtml(aiName)}</span>
            </div>
            <div class="task-meta">
              <span class="stage-label ${stage.labelClass}">${stage.label}</span>
              <span>${stage.percent}%</span>
            </div>
            <div class="progress-track">
              <div class="progress-fill ${stage.fillClass}" style="width: ${stage.percent}%"></div>
            </div>
            <div class="stage-steps">${stepsHtml}</div>
          </div>
        `;
      })
      .join('');
  }

  function processNotifications(orders) {
    let shouldPlayDone = false;
    let shouldPlayError = false;

    for (const order of orders || []) {
      const id = order.id;
      const status = order.status;
      const completed = isFinalCompleted(order);
      const prev = prevStateMap.get(id);

      if (initialized) {
        if (!prev) {
          if (completed) shouldPlayDone = true;
          else if (ERROR_STATUSES.has(status)) shouldPlayError = true;
        } else {
          if (!prev.completed && completed) {
            shouldPlayDone = true;
          } else if (prev.status !== status && ERROR_STATUSES.has(status)) {
            shouldPlayError = true;
          }
        }
      }

      prevStateMap.set(id, { status, completed });
    }

    if (!initialized) {
      initialized = true;
      return;
    }

    if (shouldPlayError) playTone('error');
    else if (shouldPlayDone) playTone('done');
  }

  function updateSoundButton() {
    soundToggleBtn.textContent = soundEnabled ? '🔊' : '🔇';
    soundToggleBtn.classList.toggle('muted', !soundEnabled);
    soundToggleBtn.title = soundEnabled ? '알림음 끄기' : '알림음 켜기';
  }

  async function pollSummary() {
    try {
      const headers = DESKTOP_TOKEN ? { 'x-magic-rabbit-desktop': DESKTOP_TOKEN } : {};
      const res = await fetch(API_URL, { cache: 'no-store', headers });
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      const data = await res.json();
      if (!data || !data.ok) throw new Error(data?.error || '응답 오류');

      connDot.className = 'conn-dot conn-ok';
      statusBanner.classList.add('hidden');

      const pendingCount = Number(data.counts?.pendingApproval || 0);
      if (pendingCount > 0) {
        approvalCountEl.textContent = String(pendingCount);
        approvalBadge.classList.remove('hidden');
      } else {
        approvalBadge.classList.add('hidden');
      }

      processNotifications(data.workOrders);
      renderTasks(data.workOrders, data.employees);
    } catch {
      connDot.className = 'conn-dot conn-err';
      statusBanner.textContent = '중앙제어실 연결 대기 중...';
      statusBanner.classList.remove('hidden');
    }
  }

  function syncHeight() {
    if (!window.magicRabbitWidget || !rootEl) return;
    const h = Math.ceil(rootEl.getBoundingClientRect().height);
    if (h > 0 && Math.abs(h - lastReportedHeight) >= 2) {
      lastReportedHeight = h;
      window.magicRabbitWidget.resizeHeight(h);
    }
  }

  if (typeof ResizeObserver !== 'undefined' && rootEl) {
    new ResizeObserver(syncHeight).observe(rootEl);
  }

  soundToggleBtn.addEventListener('click', async () => {
    soundEnabled = !soundEnabled;
    updateSoundButton();
    if (window.magicRabbitWidget?.saveSettings) {
      await window.magicRabbitWidget.saveSettings({ soundEnabled });
    }
  });

  hideBtn.addEventListener('click', () => {
    window.magicRabbitWidget?.hideWidget();
  });

  approvalBadge.addEventListener('click', () => {
    window.magicRabbitWidget?.focusMain();
  });

  async function init() {
    if (window.magicRabbitWidget?.getSettings) {
      try {
        const s = await window.magicRabbitWidget.getSettings();
        if (typeof s?.soundEnabled === 'boolean') {
          soundEnabled = s.soundEnabled;
        }
      } catch {}
    }
    updateSoundButton();
    window.magicRabbitWidget?.onSettingsUpdated?.((s) => {
      if (typeof s?.soundEnabled === 'boolean') {
        soundEnabled = s.soundEnabled;
        updateSoundButton();
      }
    });

    await pollSummary();
    syncHeight();
    setInterval(pollSummary, POLL_INTERVAL_MS);
  }

  void init();
})();
