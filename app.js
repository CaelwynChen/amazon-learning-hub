/**
 * 一人亚马逊跨境学习工作台前端主控引擎
 * 支持：局域网多设备 SSE 实时协同 + 本地离线缓存 + GitHub Secret Gist 免费云同步
 */
(function () {
  // 公网访问口令锁（本机 localhost / 局域网 Wi-Fi 免输；公网访问需口令，一次解锁后本机记住）
  const PASSCODE_HASH = '09f3e4b2006743ca48e8ecece2c445bbb10763120adace726be527041697e34e';
  const AUTH_STORAGE_KEY = 'amz_solo_hub_unlocked_v1';
  const hostNow = window.location.hostname || '';
  const isLocalPrivate =
    hostNow === 'localhost' ||
    hostNow === '127.0.0.1' ||
    hostNow === '' ||
    /^192\.168\./.test(hostNow) ||
    /^10\./.test(hostNow) ||
    /^172\.(1[6-9]|2\d|3[01])\./.test(hostNow);

  async function sha256Hex(str) {
    const buf = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(str));
    return Array.from(new Uint8Array(buf))
      .map(b => b.toString(16).padStart(2, '0'))
      .join('');
  }

  function setupAuthGate() {
    const gate = document.getElementById('auth-gate');
    const appEl = document.getElementById('app');
    if (!gate || isLocalPrivate || localStorage.getItem(AUTH_STORAGE_KEY) === PASSCODE_HASH) {
      return;
    }
    appEl.classList.add('hidden');
    gate.classList.remove('hidden');
    const form = document.getElementById('auth-gate-form');
    const inp = document.getElementById('auth-gate-input');
    const err = document.getElementById('auth-gate-err');
    setTimeout(() => inp && inp.focus(), 50);
    form.addEventListener('submit', async ev => {
      ev.preventDefault();
      const val = (inp.value || '').trim();
      try {
        const h = await sha256Hex(val);
        if (h === PASSCODE_HASH) {
          localStorage.setItem(AUTH_STORAGE_KEY, PASSCODE_HASH);
          gate.classList.add('hidden');
          appEl.classList.remove('hidden');
        } else {
          err.textContent = '❌ 口令不正确，请重新输入';
          inp.select();
        }
      } catch (_) {
        err.textContent = '请在 HTTPS 环境下解锁';
      }
    });
  }
  setupAuthGate();

  const DATA = window.CURRICULUM_DATA;
  if (!DATA) {
    document.getElementById('view-container').innerHTML =
      '<div class="card">课程数据未生成，请先运行 <code>node scripts/build-data.js</code></div>';
    return;
  }

  // Flatten lessons for quick index
  const ALL_LESSONS = [];
  const LESSON_MAP = {};
  DATA.modules.forEach(mod => {
    mod.lessons.forEach(les => {
      ALL_LESSONS.push(les);
      LESSON_MAP[les.id] = les;
    });
  });

  const LOCAL_STORAGE_KEY = 'amz_solo_hub_state_v1';
  const LOCAL_VIDEOS_KEY = 'amz_solo_hub_videos_v1';
  const GIST_CONFIG_KEY = 'amz_solo_hub_gist_cfg_v1';
  const CLIENT_ID = 'client_' + Math.random().toString(36).slice(2, 10);

  function detectDeviceName() {
    const ua = navigator.userAgent;
    if (/iPad/i.test(ua)) return 'iPad 平板端';
    if (/iPhone/i.test(ua)) return 'iPhone 手机端';
    if (/Android/i.test(ua)) return 'Android 移动端';
    if (/Mac/i.test(ua)) return 'Mac 桌面端';
    if (/Win/i.test(ua)) return 'Windows 桌面端';
    return 'Web 学习终端';
  }
  const DEVICE_NAME = detectDeviceName();

  // Application State
  let appView = 'roadmap'; // roadmap | reader | videos | kanban | labs | launch | resources
  let sidebarFilter = 'all';
  let kanbanModFilter = 'all';
  let activeLab = 'bid'; // bid | funnel | pacvue | compare
  let compareSubTab = 'scvc'; // scvc | asin | jpcal
  let resourceTypeFilter = 'all';

  // Video Learning Library State
  let videos = loadLocalVideos();
  let videoCatFilter = 'all';
  let videoPlatFilter = 'all';
  let videoStatusFilter = 'all';
  let videoTagFilter = '';
  let videoQuery = '';
  let activeVideoDetailId = null;

  const VIDEO_CATEGORIES = {
    m1: { label: '🛡️ 1.平台规则', badge: 'badge-danger' },
    m2: { label: '🏪 2.基础运营', badge: 'badge-accent' },
    m3: { label: '📊 3.广告与Pacvue', badge: 'badge-primary' },
    m4: { label: '🎯 4.广告投放技巧', badge: 'badge-purple' },
    m5: { label: '🚀 5.新品上架与推广', badge: 'badge-success' },
    general: { label: '💡 选品与综合认知', badge: '' }
  };

  const PLATFORM_META = {
    douyin: { label: '🎵 抖音', cls: 'plat-douyin' },
    xiaohongshu: { label: '📕 小红书', cls: 'plat-xiaohongshu' },
    local: { label: '📁 本地视频', cls: 'plat-local' },
    bilibili: { label: '📺 B站', cls: 'plat-local' },
    tiktok: { label: '🎵 TikTok', cls: 'plat-douyin' },
    other: { label: '🔗 网页视频', cls: 'plat-local' }
  };

  function loadLocalVideos() {
    try {
      const raw = localStorage.getItem(LOCAL_VIDEOS_KEY);
      if (raw) {
        const arr = JSON.parse(raw);
        if (Array.isArray(arr)) return arr;
      }
    } catch (_) {}
    return [];
  }

  function saveLocalVideos() {
    try {
      localStorage.setItem(LOCAL_VIDEOS_KEY, JSON.stringify(videos));
    } catch (_) {}
    const badge = document.getElementById('nav-video-count');
    if (badge) badge.textContent = String(videos.length);
  }

  function escHtml(s) {
    return String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  }

  function fmtMetric(n) {
    if (n === null || n === undefined || n === '') return '—';
    const num = Number(n);
    if (Number.isNaN(num)) return '—';
    if (num >= 10000) return (num / 10000).toFixed(1) + '万';
    return num.toLocaleString();
  }

  function fmtDuration(sec) {
    if (!sec || sec <= 0) return '';
    const m = Math.floor(sec / 60);
    const s = Math.round(sec % 60);
    return `${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}`;
  }

  let networkInfo = {
    mode: 'static-local',
    primaryUrl: window.location.origin,
    lanUrls: [],
    connectedCount: 1,
    connectedDevices: [DEVICE_NAME]
  };
  let serverOnline = false;

  let state = loadLocalState();

  function loadLocalState() {
    try {
      const raw = localStorage.getItem(LOCAL_STORAGE_KEY);
      if (raw) return JSON.parse(raw);
    } catch (_) {}
    return {
      version: 1,
      updatedAt: Date.now(),
      lastDevice: DEVICE_NAME,
      activeLessonId: '1.1',
      lessonStatus: { '1.1': 'in_progress' },
      checkedItems: {},
      notes: {},
      bookmarks: {},
      quizResults: {},
      studyDays: [new Date().toISOString().slice(0, 10)]
    };
  }

  function saveLocalState() {
    try {
      localStorage.setItem(LOCAL_STORAGE_KEY, JSON.stringify(state));
    } catch (_) {}
  }

  function getLessonStatus(id) {
    return (state.lessonStatus && state.lessonStatus[id]) || 'todo';
  }

  const STATUS_META = {
    todo: { label: '待学习', badge: '' },
    in_progress: { label: '学习中', badge: 'badge-primary' },
    mastered: { label: '已掌握', badge: 'badge-success' },
    review: { label: '重点复习', badge: 'badge-accent' }
  };

  function showToast(msg) {
    const el = document.getElementById('toast');
    el.textContent = msg;
    el.classList.remove('hidden');
    clearTimeout(showToast._t);
    showToast._t = setTimeout(() => el.classList.add('hidden'), 2400);
  }

  // Real-time Server Sync + SSE
  let syncTimer = null;
  async function pushStateToServer(patch, immediate = false) {
    state.updatedAt = Date.now();
    state.lastDevice = DEVICE_NAME;
    saveLocalState();
    updateSidebarProgress();

    const sendNow = async () => {
      if (!serverOnline) return;
      try {
        await fetch('/api/state', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            ...patch,
            clientId: CLIENT_ID,
            deviceName: DEVICE_NAME
          })
        });
      } catch (_) {
        setSyncUi(false);
      }
    };

    if (immediate) {
      clearTimeout(syncTimer);
      await sendNow();
    } else {
      clearTimeout(syncTimer);
      syncTimer = setTimeout(sendNow, 350);
    }
  }

  function setSyncUi(online, count) {
    serverOnline = online;
    const dot = document.getElementById('sync-dot');
    const txt = document.getElementById('sync-status-text');
    if (online) {
      dot.classList.remove('offline');
      const n = count || networkInfo.connectedCount || 1;
      txt.textContent = n > 1 ? `多端实时协同 (${n}台在线)` : '局域网协同已连接';
    } else {
      dot.classList.add('offline');
      const gistCfg = loadGistConfig();
      txt.textContent = gistCfg.gistId ? '云端 Gist 模式' : '本地离线存储';
    }
  }

  async function initServerConnection() {
    try {
      const [netRes, stRes, vidRes] = await Promise.all([
        fetch('/api/network-info'),
        fetch('/api/state'),
        fetch('/api/videos').catch(() => null)
      ]);
      if (netRes.ok && stRes.ok) {
        networkInfo = await netRes.json();
        const remoteState = await stRes.json();
        state = { ...state, ...remoteState };
        saveLocalState();
        if (vidRes && vidRes.ok) {
          const vData = await vidRes.json();
          if (Array.isArray(vData.videos)) {
            videos = vData.videos;
            saveLocalVideos();
          }
        }
        setSyncUi(true, networkInfo.connectedCount);
        renderAll();

        // Connect SSE
        const es = new EventSource(`/api/events?device=${encodeURIComponent(DEVICE_NAME)}`);
        es.addEventListener('presence', ev => {
          try {
            const p = JSON.parse(ev.data);
            networkInfo.connectedCount = p.connectedCount;
            networkInfo.connectedDevices = p.devices;
            setSyncUi(true, p.connectedCount);
          } catch (_) {}
        });
        es.addEventListener('videos_update', ev => {
          try {
            const payload = JSON.parse(ev.data);
            if (Array.isArray(payload.videos)) {
              videos = payload.videos;
              saveLocalVideos();
              if (appView === 'videos') renderVideosView();
            }
          } catch (_) {}
        });
        es.addEventListener('state_update', ev => {
          try {
            const incoming = JSON.parse(ev.data);
            if (incoming.clientId === CLIENT_ID) return;
            state = { ...state, ...incoming };
            saveLocalState();
            updateSidebarProgress();
            renderSidebarTree();
            // Avoid clobbering active typing textarea if focused
            const activeEl = document.activeElement;
            if (activeEl && activeEl.id === 'lesson-note-input') {
              const curId = state.activeLessonId;
              if (incoming.notes && incoming.notes[curId] !== undefined && incoming.notes[curId] !== activeEl.value) {
                activeEl.value = incoming.notes[curId];
              }
            } else {
              renderMainStage();
            }
            showToast(`🔄 已同步来自「${incoming.lastDevice || '其他设备'}」的最新学习进度`);
          } catch (_) {}
        });
        es.onerror = () => setSyncUi(false);
        return;
      }
    } catch (_) {}
    setSyncUi(false);
    renderAll();
  }

  // Progress Stats Calculation
  function computeMetrics() {
    const mastered = ALL_LESSONS.filter(l => getLessonStatus(l.id) === 'mastered').length;
    const inProg = ALL_LESSONS.filter(l => getLessonStatus(l.id) === 'in_progress').length;
    const review = ALL_LESSONS.filter(l => getLessonStatus(l.id) === 'review').length;

    let checkedCount = 0;
    ALL_LESSONS.forEach(l => {
      l.checklist.forEach(c => {
        if (state.checkedItems && state.checkedItems[c.id]) checkedCount++;
      });
    });

    let quizAnswered = 0;
    let quizCorrect = 0;
    ALL_LESSONS.forEach(l => {
      const res = (state.quizResults && state.quizResults[l.id]) || {};
      l.quizzes.forEach((q, idx) => {
        if (res[idx] !== undefined) {
          quizAnswered++;
          if (res[idx] === q.answer) quizCorrect++;
        }
      });
    });

    const lessonPct = mastered / DATA.stats.totalLessons;
    const checkPct = DATA.stats.totalChecklists ? checkedCount / DATA.stats.totalChecklists : 0;
    const overallPct = Math.round((lessonPct * 0.65 + checkPct * 0.35) * 100);

    return {
      mastered,
      inProg,
      review,
      checkedCount,
      quizAnswered,
      quizCorrect,
      overallPct
    };
  }

  function updateSidebarProgress() {
    const m = computeMetrics();
    document.getElementById('sidebar-pct').textContent = `${m.overallPct}%`;
    document.getElementById('sidebar-bar').style.width = `${m.overallPct}%`;
    document.getElementById('sidebar-meta').textContent =
      `已掌握 ${m.mastered} / ${DATA.stats.totalLessons} 课 · 实操打钩 ${m.checkedCount} / ${DATA.stats.totalChecklists}`;
  }

  function renderSidebarTree() {
    const container = document.getElementById('sidebar-tree');
    let html = '';
    DATA.modules.forEach(mod => {
      const filtered = mod.lessons.filter(les => {
        if (sidebarFilter === 'todo') return getLessonStatus(les.id) !== 'mastered';
        if (sidebarFilter === 'bookmark') return !!(state.bookmarks && state.bookmarks[les.id]);
        return true;
      });
      if (filtered.length === 0) return;

      const modDone = mod.lessons.filter(l => getLessonStatus(l.id) === 'mastered').length;
      html += `<div class="tree-mod">
        <div class="tree-mod-header">
          <span>${mod.icon} ${mod.num}. ${mod.shortTitle}</span>
          <span class="badge">${modDone}/${mod.lessons.length}</span>
        </div>`;
      filtered.forEach(les => {
        const st = getLessonStatus(les.id);
        const isAct = appView === 'reader' && state.activeLessonId === les.id;
        const star = state.bookmarks && state.bookmarks[les.id] ? '⭐ ' : '';
        html += `<div class="tree-lesson ${isAct ? 'active' : ''}" data-open-lesson="${les.id}">
          <span class="status-dot ${st}"></span>
          <span class="tree-lesson-title" title="${les.id} ${les.title}">${star}${les.id} ${les.title}</span>
        </div>`;
      });
      html += `</div>`;
    });
    container.innerHTML = html || '<div style="padding:16px;font-size:12px;color:var(--text-muted)">暂无匹配课时</div>';

    container.querySelectorAll('[data-open-lesson]').forEach(el => {
      el.addEventListener('click', () => {
        openLesson(el.getAttribute('data-open-lesson'));
        closeMobileSidebar();
      });
    });
  }

  function switchView(view) {
    appView = view;
    document.querySelectorAll('.nav-tab, .m-tab').forEach(btn => {
      btn.classList.toggle('active', btn.getAttribute('data-view') === view);
    });
    renderSidebarTree();
    renderMainStage();
    document.getElementById('stage').scrollTop = 0;
  }

  function openLesson(lessonId) {
    if (!LESSON_MAP[lessonId]) return;
    state.activeLessonId = lessonId;
    if (getLessonStatus(lessonId) === 'todo') {
      state.lessonStatus[lessonId] = 'in_progress';
    }
    pushStateToServer({
      activeLessonId: lessonId,
      lessonStatus: { [lessonId]: state.lessonStatus[lessonId] }
    });
    switchView('reader');
  }

  // ==================== VIEW 1: ROADMAP ====================
  function renderRoadmapView() {
    const m = computeMetrics();
    const activeLesson = LESSON_MAP[state.activeLessonId] || ALL_LESSONS[0];

    let html = `
      <div class="hero-banner">
        <div>
          <div class="hero-title">一人亚马逊 0→1 全流程实战学习路线图</div>
          <div class="hero-desc">
            纯线上 0 成本自学体系 · 以<strong>日本站 (Amazon.co.jp)</strong>为核心延伸欧美站点 · 融合亚马逊卖家大学、Amazon Ads Academy、Pacvue 实战与生财有术精华。
          </div>
        </div>
        <div style="display:flex;gap:10px;flex-wrap:wrap">
          <button class="btn" style="background:#fff;color:#1e3a8a" id="hero-continue-btn">
            ▶ 继续学习：${activeLesson.id} ${activeLesson.title.slice(0, 16)}...
          </button>
          <button class="btn" style="background:rgba(255,255,255,0.18);border:1px solid rgba(255,255,255,0.4)" id="hero-labs-btn">
            🧪 打开模拟实验室
          </button>
        </div>
      </div>

      <div class="hero-stats">
        <div class="stat-box">
          <div class="stat-val">${m.overallPct}%</div>
          <div class="stat-lbl">综合通关进度 (${DATA.stats.totalHours} 小时体系课)</div>
        </div>
        <div class="stat-box">
          <div class="stat-val">${m.mastered} / ${DATA.stats.totalLessons}</div>
          <div class="stat-lbl">已掌握核心课时 (${m.inProg} 节学习中)</div>
        </div>
        <div class="stat-box">
          <div class="stat-val">${m.checkedCount} / ${DATA.stats.totalChecklists}</div>
          <div class="stat-lbl">实操通关清单达成项</div>
        </div>
        <div class="stat-box">
          <div class="stat-val">${m.quizAnswered ? Math.round((m.quizCorrect / m.quizAnswered) * 100) + '%' : '待挑战'}</div>
          <div class="stat-lbl">随堂情景自测正确率 (${m.quizCorrect}/${DATA.stats.totalQuizzes})</div>
        </div>
      </div>
    `;

    DATA.modules.forEach(mod => {
      const doneCount = mod.lessons.filter(l => getLessonStatus(l.id) === 'mastered').length;
      const pct = Math.round((doneCount / mod.lessons.length) * 100);
      html += `
        <div class="card roadmap-mod-card">
          <div class="rm-header">
            <div class="rm-title">
              <span style="font-size:22px">${mod.icon}</span>
              <span>${mod.title}</span>
            </div>
            <span class="badge badge-primary">阶段完成度 ${doneCount} / ${mod.lessons.length} (${pct}%)</span>
          </div>
          ${mod.summary ? `<div class="rm-summary">💡 ${mod.summary}</div>` : ''}
          <div class="rm-lessons-grid">
            ${mod.lessons
              .map(les => {
                const st = getLessonStatus(les.id);
                const stMeta = STATUS_META[st];
                const doneChecks = les.checklist.filter(c => state.checkedItems && state.checkedItems[c.id]).length;
                return `
                  <div class="rm-lesson-item" data-goto-lesson="${les.id}">
                    <div>
                      <div class="rm-l-top">
                        <span class="rm-l-id">LESSON ${les.id} · ⏱ ${les.duration}</span>
                        <span class="badge ${stMeta.badge}">${stMeta.label}</span>
                      </div>
                      <div class="rm-l-name">${les.title}</div>
                    </div>
                    <div>
                      <div class="rm-l-tags">
                        ${les.tags.slice(0, 3).map(t => `<span class="badge">${t}</span>`).join('')}
                        <span class="badge">✓ ${doneChecks}/${les.checklist.length} 清单</span>
                      </div>
                    </div>
                  </div>
                `;
              })
              .join('')}
          </div>
        </div>
      `;
    });

    const wrap = document.getElementById('view-container');
    wrap.innerHTML = html;

    document.getElementById('hero-continue-btn').addEventListener('click', () => openLesson(activeLesson.id));
    document.getElementById('hero-labs-btn').addEventListener('click', () => switchView('labs'));
    wrap.querySelectorAll('[data-goto-lesson]').forEach(el => {
      el.addEventListener('click', () => openLesson(el.getAttribute('data-goto-lesson')));
    });
  }

  // ==================== VIEW 2: COURSE READER ====================
  function renderReaderView() {
    const les = LESSON_MAP[state.activeLessonId] || ALL_LESSONS[0];
    const mod = DATA.modules.find(m => m.id === les.moduleId);
    const curIdx = ALL_LESSONS.findIndex(l => l.id === les.id);
    const prevLes = curIdx > 0 ? ALL_LESSONS[curIdx - 1] : null;
    const nextLes = curIdx < ALL_LESSONS.length - 1 ? ALL_LESSONS[curIdx + 1] : null;
    const st = getLessonStatus(les.id);
    const isBookmarked = !!(state.bookmarks && state.bookmarks[les.id]);
    const quizSaved = (state.quizResults && state.quizResults[les.id]) || {};
    const savedNote = (state.notes && state.notes[les.id]) || '';

    const html = `
      <div class="reader-layout">
        <div class="card reader-main">
          <div class="reader-header">
            <div style="display:flex;justify-content:space-between;align-items:center;flex-wrap:wrap;gap:8px">
              <div style="display:flex;gap:6px;align-items:center;flex-wrap:wrap">
                <span class="badge badge-primary">${mod.icon} 模块 ${mod.num} · ${mod.shortTitle}</span>
                <span class="badge">⏱ ${les.duration}</span>
                <span class="badge badge-purple">${les.difficulty}</span>
              </div>
              <div style="display:flex;gap:8px;align-items:center">
                <button class="btn-ghost btn-sm" id="btn-bookmark-lesson">
                  ${isBookmarked ? '⭐ 已收藏重点' : '☆ 收藏本节'}
                </button>
                <a href="./curriculum/${mod.file}" target="_blank" class="btn-ghost btn-sm" style="text-decoration:none">
                  📄 Markdown 原文
                </a>
              </div>
            </div>

            <h1 class="reader-title">${les.id} ${les.title}</h1>

            <div class="reader-toolbar">
              <div style="display:flex;gap:5px;flex-wrap:wrap">
                ${les.tags.map(t => `<span class="badge"># ${t}</span>`).join('')}
              </div>
              <div class="status-group" id="reader-status-group">
                <button class="st-btn ${st === 'todo' ? 'active' : ''}" data-st="todo">待学习</button>
                <button class="st-btn ${st === 'in_progress' ? 'active' : ''}" data-st="in_progress">🔥 学习中</button>
                <button class="st-btn ${st === 'mastered' ? 'active' : ''}" data-st="mastered">✅ 已掌握</button>
                <button class="st-btn ${st === 'review' ? 'active' : ''}" data-st="review">📌 需复习</button>
              </div>
            </div>
          </div>

          <!-- 正文深度讲义 -->
          <article class="md-body">${les.html}</article>

          <!-- 配套 0元课程与生财资料 -->
          ${
            les.resources.length
              ? `<section class="section-block">
                  <h3>🎁 本节配套 0 元官方课程与生财有术实战资料</h3>
                  <div class="res-grid">
                    ${les.resources
                      .map(
                        r => `<a class="res-card" href="${r.url}" target="_blank" rel="noopener noreferrer">
                          <span class="badge ${r.sourceType.includes('生财') ? 'badge-accent' : 'badge-primary'}">${r.sourceType}</span>
                          <div class="res-card-title">${r.title} ↗</div>
                          <div class="res-card-desc">${r.desc}</div>
                        </a>`
                      )
                      .join('')}
                  </div>
                </section>`
              : ''
          }

          <!-- 随堂情景自测 -->
          ${
            les.quizzes.length
              ? `<section class="section-block" id="quiz-section">
                  <h3>🧠 本节实战情景自测（检验是否真学透）</h3>
                  ${les.quizzes
                    .map((q, qIdx) => {
                      const picked = quizSaved[qIdx];
                      const answered = picked !== undefined;
                      return `<div class="quiz-card" data-qidx="${qIdx}">
                        <div class="quiz-q">Q${qIdx + 1}. ${q.q}</div>
                        ${q.options
                          .map((opt, oIdx) => {
                            let cls = '';
                            if (answered) {
                              if (oIdx === q.answer) cls = 'correct';
                              else if (oIdx === picked) cls = 'wrong';
                            }
                            return `<button class="quiz-opt ${cls}" data-qpick="${qIdx}:${oIdx}">
                              ${String.fromCharCode(65 + oIdx)}. ${opt}
                            </button>`;
                          })
                          .join('')}
                        ${
                          answered
                            ? `<div class="quiz-explain">
                                <strong>${picked === q.answer ? '✅ 回答正确！' : `❌ 选错啦，正确答案是 ${String.fromCharCode(65 + q.answer)}。`}</strong>
                                ${q.explain}
                              </div>`
                            : ''
                        }
                      </div>`;
                    })
                    .join('')}
                </section>`
              : ''
          }

          <div class="reader-nav-footer">
            ${
              prevLes
                ? `<button class="btn-ghost" data-nav-lesson="${prevLes.id}">← 上一节：${prevLes.id} ${prevLes.title.slice(0, 14)}...</button>`
                : '<span></span>'
            }
            <div style="display:flex;gap:8px">
              ${
                st !== 'mastered'
                  ? `<button class="btn" style="background:var(--success)" id="btn-complete-next">✅ 标记已掌握${nextLes ? '并进入下一节 →' : ''}</button>`
                  : nextLes
                  ? `<button class="btn" data-nav-lesson="${nextLes.id}">下一节：${nextLes.id} ${nextLes.title.slice(0, 14)}... →</button>`
                  : ''
              }
            </div>
          </div>
        </div>

        <!-- 右侧伴学工作台：通关清单 + 多端同步随堂笔记 -->
        <div class="reader-side">
          <div class="card">
            <h3 style="font-size:15px;margin-bottom:10px;display:flex;justify-content:space-between;align-items:center">
              <span>☑️ 本节通关实操清单</span>
              <span class="badge badge-success" id="checklist-counter">
                ${les.checklist.filter(c => state.checkedItems && state.checkedItems[c.id]).length}/${les.checklist.length}
              </span>
            </h3>
            <div id="lesson-checklist-box">
              ${les.checklist
                .map(c => {
                  const checked = !!(state.checkedItems && state.checkedItems[c.id]);
                  return `<label class="check-item ${checked ? 'done' : ''}">
                    <input type="checkbox" data-check-id="${c.id}" ${checked ? 'checked' : ''} />
                    <span>${c.html}</span>
                  </label>`;
                })
                .join('')}
            </div>
          </div>

          <div class="card">
            <h3 style="font-size:15px;margin-bottom:8px">📝 随堂笔记（多设备实时同步）</h3>
            <textarea id="lesson-note-input" class="notes-textarea" placeholder="记录本节你的重点思考、日本站选词灵感或公式总结... 手机/平板/电脑自动实时同步">${savedNote}</textarea>
            <div class="notes-meta">
              <span id="note-sync-hint">自动保存并推送到所有在线设备</span>
              <span>${les.id} 专属笔记</span>
            </div>
          </div>

          <div class="card" style="background:linear-gradient(135deg,var(--primary-soft),transparent)">
            <div style="font-size:13px;font-weight:700;margin-bottom:6px">🧪 边学边练交互工具</div>
            <div style="font-size:12px;color:var(--text-sec);margin-bottom:10px">
              不用花钱开真实店铺，直接用内置沙盘演练抢位溢价、盈亏平衡 ACOS、Pacvue 分时规则与 90 天推品表。
            </div>
            <div style="display:flex;gap:6px;flex-wrap:wrap">
              <button class="btn-ghost btn-sm" id="side-goto-labs">打开模拟实验室</button>
              <button class="btn-ghost btn-sm" id="side-goto-launch">90天推品生成器</button>
            </div>
          </div>
        </div>
      </div>
    `;

    const wrap = document.getElementById('view-container');
    wrap.innerHTML = html;

    // Event bindings
    document.getElementById('btn-bookmark-lesson').addEventListener('click', () => {
      state.bookmarks = state.bookmarks || {};
      state.bookmarks[les.id] = !state.bookmarks[les.id];
      pushStateToServer({ bookmarks: { [les.id]: state.bookmarks[les.id] } }, true);
      renderSidebarTree();
      renderReaderView();
      showToast(state.bookmarks[les.id] ? '⭐ 已加入重点收藏' : '已取消收藏');
    });

    document.querySelectorAll('#reader-status-group .st-btn').forEach(btn => {
      btn.addEventListener('click', () => {
        const nextSt = btn.getAttribute('data-st');
        state.lessonStatus[les.id] = nextSt;
        pushStateToServer({ lessonStatus: { [les.id]: nextSt } }, true);
        renderSidebarTree();
        renderReaderView();
        showToast(`状态已更新为：${STATUS_META[nextSt].label}`);
      });
    });

    wrap.querySelectorAll('[data-check-id]').forEach(chk => {
      chk.addEventListener('change', () => {
        const cid = chk.getAttribute('data-check-id');
        state.checkedItems = state.checkedItems || {};
        state.checkedItems[cid] = chk.checked;
        chk.closest('.check-item').classList.toggle('done', chk.checked);
        const doneCount = les.checklist.filter(c => state.checkedItems[c.id]).length;
        document.getElementById('checklist-counter').textContent = `${doneCount}/${les.checklist.length}`;
        pushStateToServer({ checkedItems: { [cid]: chk.checked } });
      });
    });

    wrap.querySelectorAll('[data-qpick]').forEach(btn => {
      btn.addEventListener('click', () => {
        const [qIdx, oIdx] = btn.getAttribute('data-qpick').split(':').map(Number);
        state.quizResults = state.quizResults || {};
        state.quizResults[les.id] = state.quizResults[les.id] || {};
        state.quizResults[les.id][qIdx] = oIdx;
        pushStateToServer({ quizResults: { [les.id]: state.quizResults[les.id] } }, true);
        const scrollY = document.getElementById('stage').scrollTop;
        renderReaderView();
        document.getElementById('stage').scrollTop = scrollY;
      });
    });

    const noteInput = document.getElementById('lesson-note-input');
    const noteHint = document.getElementById('note-sync-hint');
    noteInput.addEventListener('input', () => {
      state.notes = state.notes || {};
      state.notes[les.id] = noteInput.value;
      noteHint.textContent = '正在同步...';
      pushStateToServer({ notes: { [les.id]: noteInput.value } });
      clearTimeout(noteInput._ht);
      noteInput._ht = setTimeout(() => {
        noteHint.textContent = `✓ 已保存 (${new Date().toTimeString().slice(0, 8)})`;
      }, 450);
    });

    wrap.querySelectorAll('[data-nav-lesson]').forEach(b => {
      b.addEventListener('click', () => openLesson(b.getAttribute('data-nav-lesson')));
    });

    const completeNextBtn = document.getElementById('btn-complete-next');
    if (completeNextBtn) {
      completeNextBtn.addEventListener('click', () => {
        state.lessonStatus[les.id] = 'mastered';
        pushStateToServer({ lessonStatus: { [les.id]: 'mastered' } }, true);
        showToast(`🎉 恭喜掌握《${les.id} ${les.title}》！`);
        if (nextLes) openLesson(nextLes.id);
        else {
          renderSidebarTree();
          renderReaderView();
        }
      });
    }

    document.getElementById('side-goto-labs').addEventListener('click', () => switchView('labs'));
    document.getElementById('side-goto-launch').addEventListener('click', () => switchView('launch'));
  }

  // ==================== VIEW 3: KANBAN ====================
  function renderKanbanView() {
    const cols = [
      { key: 'todo', title: '📋 待学习', color: 'var(--text-muted)' },
      { key: 'in_progress', title: '🔥 学习中', color: 'var(--primary)' },
      { key: 'mastered', title: '✅ 已掌握', color: 'var(--success)' },
      { key: 'review', title: '📌 重点复习', color: 'var(--accent)' }
    ];

    const filteredLessons = ALL_LESSONS.filter(
      l => kanbanModFilter === 'all' || l.moduleId === kanbanModFilter
    );

    const html = `
      <div style="margin-bottom:16px">
        <h2 style="font-size:20px;font-weight:800;margin-bottom:6px">📋 学习进度协同看板（多设备同步流转）</h2>
        <p style="font-size:13px;color:var(--text-sec)">按掌握程度管理全部 22 节核心课程，点击卡片标题直接进入精读，点击底部按钮流转学习状态。</p>
      </div>

      <div class="kanban-filters">
        <button class="btn-ghost btn-sm ${kanbanModFilter === 'all' ? 'badge-primary' : ''}" data-kmod="all">全部模块 (22)</button>
        ${DATA.modules
          .map(
            m =>
              `<button class="btn-ghost btn-sm ${kanbanModFilter === m.id ? 'badge-primary' : ''}" data-kmod="${m.id}">${m.icon} ${m.num}. ${m.shortTitle}</button>`
          )
          .join('')}
      </div>

      <div class="kanban-grid">
        ${cols
          .map(col => {
            const list = filteredLessons.filter(l => getLessonStatus(l.id) === col.key);
            return `
              <div class="kanban-col">
                <div class="kanban-col-head">
                  <span style="color:${col.color}">${col.title}</span>
                  <span class="badge">${list.length}</span>
                </div>
                ${list
                  .map(les => {
                    const hasNote = !!(state.notes && state.notes[les.id] && state.notes[les.id].trim());
                    const doneChecks = les.checklist.filter(c => state.checkedItems && state.checkedItems[c.id]).length;
                    return `
                      <div class="k-card">
                        <div style="display:flex;justify-content:space-between;align-items:center">
                          <span class="badge">${les.moduleNum}.${les.moduleShortTitle}</span>
                          <span style="font-size:11px;color:var(--text-muted)">⏱ ${les.duration}</span>
                        </div>
                        <div class="k-card-title" data-kopen="${les.id}">${les.id} ${les.title}</div>
                        <div style="display:flex;gap:6px;flex-wrap:wrap;font-size:11px;color:var(--text-muted)">
                          <span>✓ 清单 ${doneChecks}/${les.checklist.length}</span>
                          ${hasNote ? '<span class="badge badge-purple">📝 有笔记</span>' : ''}
                        </div>
                        <div class="k-actions">
                          ${cols
                            .filter(c => c.key !== col.key)
                            .map(
                              c =>
                                `<button data-kmove="${les.id}:${c.key}">移至${c.title.slice(2).trim()}</button>`
                            )
                            .join('')}
                        </div>
                      </div>
                    `;
                  })
                  .join('')}
              </div>
            `;
          })
          .join('')}
      </div>
    `;

    const wrap = document.getElementById('view-container');
    wrap.innerHTML = html;

    wrap.querySelectorAll('[data-kmod]').forEach(b => {
      b.addEventListener('click', () => {
        kanbanModFilter = b.getAttribute('data-kmod');
        renderKanbanView();
      });
    });
    wrap.querySelectorAll('[data-kopen]').forEach(el => {
      el.addEventListener('click', () => openLesson(el.getAttribute('data-kopen')));
    });
    wrap.querySelectorAll('[data-kmove]').forEach(btn => {
      btn.addEventListener('click', () => {
        const [lid, targetSt] = btn.getAttribute('data-kmove').split(':');
        state.lessonStatus[lid] = targetSt;
        pushStateToServer({ lessonStatus: { [lid]: targetSt } }, true);
        renderSidebarTree();
        renderKanbanView();
        showToast(`${lid} 已移至「${STATUS_META[targetSt].label}」`);
      });
    });
  }

  // ==================== VIEW 4: INTERACTIVE LABS ====================
  function renderLabsView() {
    const html = `
      <div style="margin-bottom:16px">
        <h2 style="font-size:20px;font-weight:800;margin-bottom:6px">🧪 零成本亚马逊运营与广告模拟实验室</h2>
        <p style="font-size:13px;color:var(--text-sec)">不用花一分钱开店买软件，在这里亲手演算广告位溢价抢位公式、盈亏平衡 ACOS 漏斗诊断、Pacvue 分时与自动化规则、以及 SC/VC/日本站活动沙盘。</p>
      </div>

      <div class="lab-tabs">
        <button class="lab-tab ${activeLab === 'bid' ? 'active' : ''}" data-lab="bid">🎯 Lab 1: 抢广告位与溢价计算器</button>
        <button class="lab-tab ${activeLab === 'funnel' ? 'active' : ''}" data-lab="funnel">🩺 Lab 2: 盈亏平衡 ACOS 与五象限诊断仪</button>
        <button class="lab-tab ${activeLab === 'pacvue' ? 'active' : ''}" data-lab="pacvue">🤖 Lab 3: Pacvue 分时调价 & 自动化规则沙盘</button>
        <button class="lab-tab ${activeLab === 'compare' ? 'active' : ''}" data-lab="compare">🗾 Lab 4: SC/VC · 父子ASIN · 日本站大促速查台</button>
      </div>

      <div id="lab-body"></div>
    `;

    const wrap = document.getElementById('view-container');
    wrap.innerHTML = html;

    wrap.querySelectorAll('[data-lab]').forEach(b => {
      b.addEventListener('click', () => {
        activeLab = b.getAttribute('data-lab');
        renderLabsView();
      });
    });

    if (activeLab === 'bid') renderLabBid();
    else if (activeLab === 'funnel') renderLabFunnel();
    else if (activeLab === 'pacvue') renderLabPacvue();
    else renderLabCompare();
  }

  // Lab 1: Placement Bidding Calculator
  function renderLabBid() {
    const box = document.getElementById('lab-body');
    box.innerHTML = `
      <div class="lab-grid-2">
        <div class="card">
          <div style="display:flex;justify-content:space-between;align-items:center;margin-bottom:12px;flex-wrap:wrap;gap:6px">
            <h3 style="font-size:16px">⚙️ 竞价策略与广告位溢价参数设置</h3>
            <div style="display:flex;gap:6px">
              <button class="btn-ghost btn-sm" id="preset-pro">✨ 高手卡首页C位模板</button>
              <button class="btn-ghost btn-sm" id="preset-trap">💥 新手误开叠加爆雷演示</button>
            </div>
          </div>

          <div class="form-row">
            <label><span>站点币种</span></label>
            <select id="bid-currency" class="form-input">
              <option value="JPY">🇯🇵 日本站日元 (JPY 円)</option>
              <option value="USD">🇺🇸 美国站美元 (USD $)</option>
            </select>
          </div>

          <div class="form-row">
            <label><span>基础竞价 (Base Bid)</span><strong id="lbl-base-bid">60 円</strong></label>
            <input type="number" id="inp-base-bid" class="form-input" value="60" min="1" step="1" />
          </div>

          <div class="form-row">
            <label><span>动态竞价策略 (Bidding Strategy)</span></label>
            <select id="inp-bid-strategy" class="form-input">
              <option value="down">动态竞价 - 仅降低 (Down Only · 最高乘数 1.0x · 推荐稳健卡位)</option>
              <option value="updown">动态竞价 - 提高和降低 (Up & Down · 首页最高再×2.0x，其余×1.5x)</option>
              <option value="fixed">固定竞价 (Fixed Bids · 恒定 1.0x · 常用于新品强测收录)</option>
            </select>
          </div>

          <div class="form-row">
            <label><span>搜索结果顶部（首页）溢价 (Top of Search 0%~900%)</span><strong id="lbl-tos">200%</strong></label>
            <input type="range" id="inp-tos" min="0" max="900" step="10" value="200" />
          </div>

          <div class="form-row">
            <label><span>商品页面溢价 (Product Pages 0%~900%)</span><strong id="lbl-pp">0%</strong></label>
            <input type="range" id="inp-pp" min="0" max="900" step="10" value="0" />
          </div>
        </div>

        <div class="card">
          <h3 style="font-size:16px;margin-bottom:12px">📊 三大广告位最高实际出价演算结果</h3>
          <div id="bid-calc-results"></div>
        </div>
      </div>
    `;

    const calc = () => {
      const cur = document.getElementById('bid-currency').value;
      const sym = cur === 'JPY' ? ' 円' : ' $';
      const fmt = v => (cur === 'JPY' ? Math.round(v).toLocaleString() + ' 円' : '$' + v.toFixed(2));
      const base = Math.max(0.01, Number(document.getElementById('inp-base-bid').value) || 0);
      const strat = document.getElementById('inp-bid-strategy').value;
      const tos = Number(document.getElementById('inp-tos').value);
      const pp = Number(document.getElementById('inp-pp').value);

      document.getElementById('lbl-base-bid').textContent = fmt(base);
      document.getElementById('lbl-tos').textContent = `+${tos}%`;
      document.getElementById('lbl-pp').textContent = `+${pp}%`;

      const multTos = strat === 'updown' ? 2.0 : 1.0;
      const multOther = strat === 'updown' ? 1.5 : 1.0;

      const maxTos = base * (1 + tos / 100) * multTos;
      const maxRos = base * 1.0 * multOther;
      const maxPp = base * (1 + pp / 100) * multOther;
      const maxAll = Math.max(maxTos, maxRos, maxPp, 1);

      let advice = '';
      if (strat === 'updown' && tos >= 100) {
        advice = `<div class="md-quote" style="background:var(--danger-soft);border-color:var(--danger)">
          ⚠️ <strong>双重乘数叠加高危预警！</strong>你同时开启了 <code>+${tos}%</code> 首页溢价和「提高和降低（2.0x）」，导致首页单次点击上限飙到了基础价的 <strong>${((1 + tos / 100) * 2).toFixed(1)} 倍（${fmt(maxTos)}）</strong>！极易瞬间击穿日预算，建议切回「仅降低」！
        </div>`;
      } else if (tos >= 100 && pp === 0 && strat === 'down') {
        advice = `<div class="md-quote" style="background:var(--success-soft);border-color:var(--success)">
          ✅ <strong>教科书级卡首页顶部结构！</strong>详情页与其余位置被严格锁死在低成本捡漏线（${fmt(maxPp)}），而搜索首页顶部拥有 <strong>${fmt(maxTos)}</strong> 强竞争力精准冲刺关键词自然排名！
        </div>`;
      } else {
        advice = `<div class="md-quote">
          💡 提示：搜索结果其余位置（Rest of Search）不支持单独设溢价，始终按基础出价 × 动态系数计算。若广告位报告显示商品详情页花费大不出单，请尝试压低基础竞价并上调首页顶部溢价。
        </div>`;
      }

      document.getElementById('bid-calc-results').innerHTML = `
        <div class="placement-bar-card">
          <div class="p-bar-head"><span>🥇 搜索结果顶部（首页 Top of Search）</span><span style="color:var(--primary)">${fmt(maxTos)}</span></div>
          <div class="p-bar-formula">公式：${fmt(base)} × (1 + ${tos}%) × 动态乘数 ${multTos}x</div>
          <div class="progress-track"><div class="progress-fill" style="width:${Math.round((maxTos / maxAll) * 100)}%"></div></div>
        </div>

        <div class="placement-bar-card">
          <div class="p-bar-head"><span>🥈 搜索结果其余位置（Rest of Search）</span><span>${fmt(maxRos)}</span></div>
          <div class="p-bar-formula">公式：${fmt(base)} × (无独立溢价 100%) × 动态乘数 ${multOther}x</div>
          <div class="progress-track"><div class="progress-fill" style="width:${Math.round((maxRos / maxAll) * 100)}%"></div></div>
        </div>

        <div class="placement-bar-card">
          <div class="p-bar-head"><span>🥉 商品详情页面（Product Pages）</span><span>${fmt(maxPp)}</span></div>
          <div class="p-bar-formula">公式：${fmt(base)} × (1 + ${pp}%) × 动态乘数 ${multOther}x</div>
          <div class="progress-track"><div class="progress-fill" style="width:${Math.round((maxPp / maxAll) * 100)}%"></div></div>
        </div>
        ${advice}
      `;
    };

    ['bid-currency', 'inp-base-bid', 'inp-bid-strategy', 'inp-tos', 'inp-pp'].forEach(id => {
      document.getElementById(id).addEventListener('input', calc);
    });
    document.getElementById('bid-currency').addEventListener('change', () => {
      const cur = document.getElementById('bid-currency').value;
      document.getElementById('inp-base-bid').value = cur === 'JPY' ? 60 : 0.6;
      document.getElementById('inp-base-bid').step = cur === 'JPY' ? 5 : 0.05;
      calc();
    });
    document.getElementById('preset-pro').addEventListener('click', () => {
      const cur = document.getElementById('bid-currency').value;
      document.getElementById('inp-base-bid').value = cur === 'JPY' ? 50 : 0.5;
      document.getElementById('inp-bid-strategy').value = 'down';
      document.getElementById('inp-tos').value = 200;
      document.getElementById('inp-pp').value = 0;
      calc();
    });
    document.getElementById('preset-trap').addEventListener('click', () => {
      const cur = document.getElementById('bid-currency').value;
      document.getElementById('inp-base-bid').value = cur === 'JPY' ? 90 : 0.9;
      document.getElementById('inp-bid-strategy').value = 'updown';
      document.getElementById('inp-tos').value = 200;
      document.getElementById('inp-pp').value = 50;
      calc();
    });
    calc();
  }

  // Lab 2: Funnel & Breakeven ACOS Doctor
  function renderLabFunnel() {
    const box = document.getElementById('lab-body');
    box.innerHTML = `
      <div class="lab-grid-2">
        <div class="card">
          <h3 style="font-size:16px;margin-bottom:12px">💴 单品成本结构与广告实测数据输入（以日本站日元为例）</h3>
          <div style="display:grid;grid-template-columns:1fr 1fr;gap:10px">
            <div class="form-row">
              <label>前台含税售价 (円)</label>
              <input type="number" id="fn-price" class="form-input" value="2980" />
            </div>
            <div class="form-row">
              <label>采购+头程含逆算税 (円)</label>
              <input type="number" id="fn-cogs" class="form-input" value="780" />
            </div>
            <div class="form-row">
              <label>平台佣金比例 (%)</label>
              <input type="number" id="fn-ref" class="form-input" value="15" />
            </div>
            <div class="form-row">
              <label>FBA配送费+退损预留 (円)</label>
              <input type="number" id="fn-fba" class="form-input" value="580" />
            </div>
          </div>
          <hr class="md-hr" style="margin:10px 0 14px;border:none;border-top:1px dashed var(--border)" />
          <div style="display:grid;grid-template-columns:1fr 1fr;gap:10px">
            <div class="form-row">
              <label>广告曝光量 (Impressions)</label>
              <input type="number" id="fn-imp" class="form-input" value="18000" />
            </div>
            <div class="form-row">
              <label>广告点击量 (Clicks)</label>
              <input type="number" id="fn-clk" class="form-input" value="180" />
            </div>
            <div class="form-row">
              <label>广告总花费 (Spend 円)</label>
              <input type="number" id="fn-spend" class="form-input" value="13500" />
            </div>
            <div class="form-row">
              <label>广告成交单数 (Ad Orders)</label>
              <input type="number" id="fn-adord" class="form-input" value="18" />
            </div>
            <div class="form-row" style="grid-column:span 2">
              <label>同期免费自然成交单数 (Organic Orders · 用于核算 TACOS 飞轮健康度)</label>
              <input type="number" id="fn-orgord" class="form-input" value="27" />
            </div>
          </div>
        </div>

        <div class="card">
          <h3 style="font-size:16px;margin-bottom:12px">🩺 自动漏斗演算与五象限智能处方</h3>
          <div id="fn-output"></div>
        </div>
      </div>
    `;

    const calc = () => {
      const price = Math.max(1, Number(document.getElementById('fn-price').value) || 1);
      const cogs = Number(document.getElementById('fn-cogs').value) || 0;
      const refPct = Number(document.getElementById('fn-ref').value) || 15;
      const fba = Number(document.getElementById('fn-fba').value) || 0;

      const imp = Math.max(1, Number(document.getElementById('fn-imp').value) || 1);
      const clk = Math.max(0, Number(document.getElementById('fn-clk').value) || 0);
      const spend = Math.max(0, Number(document.getElementById('fn-spend').value) || 0);
      const adOrd = Math.max(0, Number(document.getElementById('fn-adord').value) || 0);
      const orgOrd = Math.max(0, Number(document.getElementById('fn-orgord').value) || 0);

      const refFee = (price * refPct) / 100;
      const unitProfitBeforeAd = price - cogs - refFee - fba;
      const breakevenAcos = (unitProfitBeforeAd / price) * 100;

      const ctr = (clk / imp) * 100;
      const cpc = clk > 0 ? spend / clk : 0;
      const cvr = clk > 0 ? (adOrd / clk) * 100 : 0;
      const adSales = adOrd * price;
      const totalSales = (adOrd + orgOrd) * price;
      const acos = adSales > 0 ? (spend / adSales) * 100 : 999;
      const roas = spend > 0 ? adSales / spend : 0;
      const tacos = totalSales > 0 ? (spend / totalSales) * 100 : 999;
      const netProfit = (adOrd + orgOrd) * unitProfitBeforeAd - spend;

      const diagnoses = [];
      if (ctr < 0.35) {
        diagnoses.push('⚠️ <strong>低点击率警报 (CTR < 0.35%)</strong>：先查广告位报告是否掉进商品详情页泥潭；若在搜索位仍低，请立即开启亮绿 Coupon / 日本站积分标，并优化主图差异化与标题前 35 字。');
      } else {
        diagnoses.push('✅ <strong>点击率表现健康</strong>：主图、首屏优惠标识对买家具有合格吸引力。');
      }

      if (clk >= 15 && cvr < 5) {
        diagnoses.push('🚨 <strong>高点击低转化失血症状 (CVR < 5%)</strong>：流量进来不买单！优先进搜索词报告精准否定规格不符废词，并立即检查首页是否新增差评、五点尺寸说明与日系场景图是否缺失。');
      } else if (cvr >= 10) {
        diagnoses.push('✅ <strong>页面转化承接力优秀 (CVR ≥ 10%)</strong>：这款产品在当前关键词下非常受买家认可，具备冲击首页自然位的核心底子！');
      }

      if (acos <= breakevenAcos) {
        diagnoses.push(`🎉 <strong>广告直接盈利 (实际 ACOS ${acos.toFixed(1)}% ≤ 盈亏线 ${breakevenAcos.toFixed(1)}%)</strong>：每出一笔广告单都在直接净赚钱！请检查该活动是否下午预算撞线，若有请果断加预算放量！`);
      } else if (tacos <= 18 && orgOrd > adOrd) {
        diagnoses.push(`📈 <strong>战略飞轮健康盈利中</strong>：虽然广告单本身微亏（ACOS ${acos.toFixed(1)}% > 盈亏线 ${breakevenAcos.toFixed(1)}%），但成功撬动了 ${orgOrd} 单免费自然单，使全局 <strong>TACOS 仅 ${tacos.toFixed(1)}%</strong>，全盘净赚 <strong>${Math.round(netProfit).toLocaleString()} 円</strong>！可对高消耗词每次微降价 10% 进一步增厚利润。`);
      } else {
        diagnoses.push(`🛑 <strong>全局亏损预警 (ACOS ${acos === 999 ? '无产出' : acos.toFixed(1) + '%'} 且 TACOS 高达 ${tacos === 999 ? '无产出' : tacos.toFixed(1) + '%'})</strong>：广告费未能带动足够自然单回血，本期净损益 <strong>${Math.round(netProfit).toLocaleString()} 円</strong>。切勿盲目充钱砸大词，立即洗搜索词否废词并执行阶梯降竞价！`);
      }

      document.getElementById('fn-output').innerHTML = `
        <div class="kpi-grid">
          <div class="kpi-tile">
            <div class="v" style="color:var(--purple)">${breakevenAcos.toFixed(1)}%</div>
            <div class="k">盈亏平衡 ACOS (毛利 ${Math.round(unitProfitBeforeAd)}円)</div>
          </div>
          <div class="kpi-tile">
            <div class="v" style="color:${acos <= breakevenAcos ? 'var(--success)' : 'var(--danger)'}">${adSales > 0 ? acos.toFixed(1) + '%' : '∞'}</div>
            <div class="k">实际广告 ACOS (ROAS ${roas.toFixed(2)})</div>
          </div>
          <div class="kpi-tile">
            <div class="v" style="color:${tacos <= 18 ? 'var(--success)' : 'var(--accent)'}">${totalSales > 0 ? tacos.toFixed(1) + '%' : '∞'}</div>
            <div class="k">全局综合 TACOS (含自然单)</div>
          </div>
          <div class="kpi-tile">
            <div class="v">${ctr.toFixed(2)}%</div>
            <div class="k">点击率 CTR (CPC ${Math.round(cpc)}円)</div>
          </div>
          <div class="kpi-tile">
            <div class="v">${cvr.toFixed(1)}%</div>
            <div class="k">广告转化率 CVR</div>
          </div>
          <div class="kpi-tile">
            <div class="v" style="color:${netProfit >= 0 ? 'var(--success)' : 'var(--danger)'}">${Math.round(netProfit).toLocaleString()} 円</div>
            <div class="k">扣除广告后总净利润</div>
          </div>
        </div>
        <div style="display:flex;flex-direction:column;gap:8px;font-size:13px">
          ${diagnoses.map(d => `<div class="placement-bar-card" style="margin:0">${d}</div>`).join('')}
        </div>
      `;
    };

    ['fn-price', 'fn-cogs', 'fn-ref', 'fn-fba', 'fn-imp', 'fn-clk', 'fn-spend', 'fn-adord', 'fn-orgord'].forEach(
      id => document.getElementById(id).addEventListener('input', calc)
    );
    calc();
  }

  // Lab 3: Pacvue Dayparting & Automated Rules Simulator
  function renderLabPacvue() {
    const box = document.getElementById('lab-body');
    // Default Tokyo JST 24h bid multiplier template
    const hours = Array.from({ length: 24 }, (_, h) => {
      if (h >= 1 && h <= 5) return 0.6;
      if ((h >= 7 && h <= 9) || h === 12) return 1.1;
      if (h >= 20 && h <= 23) return 1.25;
      return 1.0;
    });

    box.innerHTML = `
      <div class="card" style="margin-bottom:18px">
        <div style="display:flex;justify-content:space-between;align-items:center;flex-wrap:wrap;gap:8px;margin-bottom:10px">
          <div>
            <h3 style="font-size:16px">🕒 Pacvue 分时调价 (Dayparting) · 日本东京时间 (JST) 24小时矩阵</h3>
            <p style="font-size:12.5px;color:var(--text-sec)">点击任意小时格子可循环切换竞价系数（<code>0.6x 凌晨防偷跑</code> → <code>1.0x 平峰基准</code> → <code>1.25x 晚间高转化抢位</code>），直观演练错峰收割。</p>
          </div>
          <div style="display:flex;gap:6px">
            <button class="btn-ghost btn-sm" id="dp-tpl-jp">🇯🇵 日本通勤+晚高峰标准模板</button>
            <button class="btn-ghost btn-sm" id="dp-tpl-sov">⚡ 抓竞品16点断预算错峰收割模板</button>
          </div>
        </div>
        <div class="daypart-grid" id="dp-grid"></div>
        <div id="dp-summary" style="font-size:12.5px;color:var(--text-sec)"></div>
      </div>

      <div class="card">
        <h3 style="font-size:16px;margin-bottom:8px">🤖 Pacvue 自动化规则引擎 & 安全护栏 (Guardrails) 模拟运行器</h3>
        <p style="font-size:12.5px;color:var(--text-sec);margin-bottom:14px">调节下方规则阈值与最高/最低竞价护栏，实时观察 Pacvue 如何对账户内 5 条典型投放对象执行零售联动与自动调优：</p>

        <div style="display:grid;grid-template-columns:repeat(auto-fit,minmax(170px,1fr));gap:10px;margin-bottom:14px">
          <div class="form-row">
            <label>目标盈亏 ACOS 阈值 (%)</label>
            <input type="number" id="pv-target-acos" class="form-input" value="32" />
          </div>
          <div class="form-row">
            <label>最高竞价护栏 Max Bid (円)</label>
            <input type="number" id="pv-max-bid" class="form-input" value="150" />
          </div>
          <div class="form-row">
            <label>最低竞价护栏 Min Bid (円)</label>
            <input type="number" id="pv-min-bid" class="form-input" value="35" />
          </div>
          <div class="form-row">
            <label>库存断货熔断警戒天数 (天)</label>
            <input type="number" id="pv-min-stock" class="form-input" value="7" />
          </div>
        </div>

        <div class="table-wrap" id="pv-sim-table"></div>
      </div>
    `;

    const sampleTargets = [
      { tag: 'Non-Brand · 核心精准', kw: '折りたたみ傘 軽量 自動開閉', bid: 142, clicks: 68, orders: 14, acos: 16.5, sov: '14% (偏低)', stockDays: 32 },
      { tag: 'Non-Brand · 次核心词', kw: '日傘 完全遮光 晴雨兼用', bid: 110, clicks: 45, orders: 4, acos: 48.0, sov: '26%', stockDays: 28 },
      { tag: 'Auto · 自动紧密搜索词', kw: '折り畳み傘 メンズ 大きい (真实买家词)', bid: 65, clicks: 19, orders: 4, acos: 19.2, sov: '-', stockDays: 32, isAutoHarvest: true },
      { tag: 'Broad · 广泛泛流量词', kw: '傘 おしゃれ ビニール', bid: 38, clicks: 24, orders: 0, acos: 999, sov: '-', stockDays: 25 },
      { tag: 'Hero SKU · 濒临断货子体', kw: '超軽量 カーボン 折りたたみ傘 (爆款黑)', bid: 120, clicks: 90, orders: 16, acos: 21.0, sov: '38%', stockDays: 4 }
    ];

    const renderDp = () => {
      const baseBid = 80;
      const grid = document.getElementById('dp-grid');
      grid.innerHTML = hours
        .map((mult, h) => {
          const cls = mult < 0.9 ? 'low' : mult > 1.15 ? 'peak' : 'norm';
          return `<div class="dp-cell ${cls}" data-hour="${h}">
            <div>${String(h).padStart(2, '0')}:00</div>
            <div style="font-size:13px;margin:2px 0">${mult}x</div>
            <div style="font-size:10px">${Math.round(baseBid * mult)}円</div>
          </div>`;
        })
        .join('');
      grid.querySelectorAll('[data-hour]').forEach(el => {
        el.addEventListener('click', () => {
          const idx = Number(el.getAttribute('data-hour'));
          hours[idx] = hours[idx] === 0.6 ? 1.0 : hours[idx] === 1.0 ? 1.25 : 0.6;
          renderDp();
        });
      });
      const peakHrs = hours.filter(m => m > 1.15).length;
      const lowHrs = hours.filter(m => m < 0.9).length;
      document.getElementById('dp-summary').innerHTML =
        `当前基准出价 80 円演示：已设 <strong>${lowHrs} 个凌晨防偷跑降价时段 (48円)</strong>、<strong>${peakHrs} 个黄金高转化冲刺时段 (100円)</strong>，确保预算集中消耗在日本买家真实下单高峰。`;
    };

    const runRules = () => {
      const targetAcos = Number(document.getElementById('pv-target-acos').value) || 32;
      const maxBid = Number(document.getElementById('pv-max-bid').value) || 150;
      const minBid = Number(document.getElementById('pv-min-bid').value) || 35;
      const minStock = Number(document.getElementById('pv-min-stock').value) || 7;

      const rowsHtml = sampleTargets
        .map(t => {
          let action = '';
          let badgeCls = 'badge';
          if (t.stockDays < minStock) {
            action = `🛑 触发【零售库存联动熔断】：FBA仅剩 ${t.stockDays} 天 (<${minStock}天)，自动降价 40% 并暂停泛词，防断货空烧！`;
            badgeCls = 'badge-danger';
          } else if (t.isAutoHarvest && t.orders >= 2 && t.acos <= targetAcos) {
            action = `🌾 触发【Search Term 自动拓词收割】：自动提炼转入「手动精准冲榜仓」并在原自动组加精准否定隔离！`;
            badgeCls = 'badge-success';
          } else if (t.orders === 0 && t.clicks >= 20) {
            const next = Math.max(minBid, Math.round(t.bid * 0.75));
            action = `✂️ 触发【高点击0单止损】：点击≥20未出单，出价下调至 ${next} 円（受最低护栏 ${minBid} 円保护）并标记人工核查精准否定`;
            badgeCls = 'badge-accent';
          } else if (t.acos > targetAcos && t.clicks >= 15) {
            const next = Math.max(minBid, Math.round(t.bid * 0.88));
            action = `📉 触发【高 ACOS 阶梯微降】：ACOS ${t.acos}% > ${targetAcos}%，排除近48h归因延迟后阶梯下调 -12% → ${next} 円`;
            badgeCls = 'badge-accent';
          } else if (t.acos <= targetAcos * 0.65 && t.orders >= 3) {
            const rawNext = Math.round(t.bid * 1.15);
            const capped = Math.min(maxBid, rawNext);
            const hitCap = rawNext > maxBid ? `（已触发 Max Bid ${maxBid}円封顶护栏！）` : '';
            action = `🚀 触发【明星低 ACOS 抢 SOV 声量】：上调 +15% → ${capped} 円 ${hitCap}`;
            badgeCls = 'badge-primary';
          } else {
            action = `✓ 表现平稳，维持当前竞价 ${t.bid} 円继续观察`;
          }

          return `<tr>
            <td><span class="badge">${t.tag}</span><br/><strong>${t.kw}</strong></td>
            <td>${t.bid} 円<br/><small style="color:var(--text-muted)">库存 ${t.stockDays}天</small></td>
            <td>点击 ${t.clicks} / 订单 ${t.orders}<br/>ACOS: <strong>${t.acos === 999 ? '无转化' : t.acos + '%'}</strong></td>
            <td><span class="badge ${badgeCls}" style="white-space:normal;text-align:left;line-height:1.45;padding:5px 8px">${action}</span></td>
          </tr>`;
        })
        .join('');

      document.getElementById('pv-sim-table').innerHTML = `
        <table class="md-table">
          <thead><tr><th>Pacvue 自定义 Tag & 投放词</th><th>当前出价/库存</th><th>近14天数据(已剔除48h延迟)</th><th>Pacvue 规则引擎自动执行结果</th></tr></thead>
          <tbody>${rowsHtml}</tbody>
        </table>
      `;
    };

    document.getElementById('dp-tpl-jp').addEventListener('click', () => {
      for (let h = 0; h < 24; h++) {
        hours[h] = h >= 1 && h <= 5 ? 0.6 : (h >= 7 && h <= 9) || h === 12 ? 1.1 : h >= 20 && h <= 23 ? 1.25 : 1.0;
      }
      renderDp();
    });
    document.getElementById('dp-tpl-sov').addEventListener('click', () => {
      for (let h = 0; h < 24; h++) {
        hours[h] = h < 6 ? 0.6 : h < 16 ? 0.85 : 1.25;
      }
      renderDp();
    });
    ['pv-target-acos', 'pv-max-bid', 'pv-min-bid', 'pv-min-stock'].forEach(id =>
      document.getElementById(id).addEventListener('input', runRules)
    );

    renderDp();
    runRules();
  }

  // Lab 4: SC vs VC, Parent/Child ASIN, Japan Promo Calendar Quick Workbench
  function renderLabCompare() {
    const box = document.getElementById('lab-body');
    let content = '';

    if (compareSubTab === 'scvc') {
      content = `
        <h3 style="font-size:16px;margin-bottom:10px">🏪 SC 店铺 (3P 卖家) vs VC 店铺 (1P 亚马逊自营供应商) 核心决策对照</h3>
        <div class="table-wrap">
          <table class="md-table">
            <thead><tr><th>核心维度</th><th>SC 店铺 (Seller Central · 一人起步首选)</th><th>VC 店铺 (Vendor Central · 官方邀约制)</th></tr></thead>
            <tbody>
              <tr><td><strong>商业模式与前台显示</strong></td><td>B2C 第三方零售；显示「第三方店铺名销售，Amazon配送」</td><td>B2B 批发给亚马逊；显示<strong>「Amazon.co.jp が販売、発送します（自营）」</strong></td></tr>
              <tr><td><strong>前台最终定价权</strong></td><td><strong>100% 卖家自主掌控</strong>（注意避免短期暴涨丢购物车）</td><td><strong>亚马逊算法掌控</strong>（自动跟跌全网低价，可能击穿预期毛利）</td></tr>
              <tr><td><strong>发货与库存模式</strong></td><td>卖家自主备货发 FBA 仓或 FBM 自发货，自担仓储超龄费</td><td>每周系统自动下发 <strong>PO 采购单</strong>交货至自营仓，迟交/贴标违规扣罚 Chargeback</td></tr>
              <tr><td><strong>回款账期与现金流</strong></td><td>约 <strong>14 天</strong>滚动回款，现金流周转极快</td><td>通常 <strong>60 ~ 90 天</strong>长账期，且含 Co-op 营销返点与货损预留扣款</td></tr>
              <tr><td><strong>广告与异常熔断</strong></td><td>有黄金购物车即可投 SP；品牌备案后解锁 SB/SBV/SD</td><td>原生解锁 SP/SB/SD；但若商品被判不赚钱打入 <strong>CRaP 名单</strong>将被停采禁投广告</td></tr>
            </tbody>
          </table>
        </div>
      `;
    } else if (compareSubTab === 'asin') {
      content = `
        <h3 style="font-size:16px;margin-bottom:10px">🧬 父 ASIN vs 子 ASIN 变体合并与「删父体隔离差评」互动演示</h3>
        <div class="lab-grid-2">
          <div class="placement-bar-card">
            <div style="font-weight:700;margin-bottom:6px">📦 合并状态下（共享同一个虚拟 Parent ASIN）</div>
            <ul class="md-list">
              <li><strong>虚拟父 ASIN (B0PARENT)</strong>：不可购买、无价格、无 FBA 库存、不能投 SP 广告。</li>
              <li><strong>子 ASIN A (经典黑 · 80条 4.6星好评)</strong> + <strong>子 ASIN B (新款紫 · 0评刚上架)</strong> → 合并后新款紫直接共享 <strong>80条 4.6星</strong> 高信任背书快速出单！</li>
            </ul>
          </div>
          <div class="placement-bar-card">
            <div style="font-weight:700;margin-bottom:6px;color:var(--danger)">✂️ 突发差评拆变体急救＆违规红线</div>
            <ul class="md-list">
              <li><strong>拆变体保爆款</strong>：若子体 B 因色差连来差评拉垮总星级，在后台库存里<strong>仅删除虚拟父 SKU</strong>（绝不删子 SKU！），A 与 B 立即解绑，各自带走自身评价，瞬间保住子体 A 的 4.6 星！</li>
              <li><strong>封号红线</strong>：严禁把不同功能产品（如手机壳+充电线）或过期僵尸老链接强绑变体蹭评论！</li>
            </ul>
          </div>
        </div>
      `;
    } else {
      content = `
        <h3 style="font-size:16px;margin-bottom:10px">🗾 亚马逊日本站 (Amazon.co.jp) 全年活动节奏与防折上折铁律</h3>
        <div class="md-quote" style="margin-bottom:14px">
          🔔 <strong>核心考点</strong>：① 原月度大促「タイムセール祭り」已正式更名为 <strong>「Amazon スマイルSALE（微笑特卖）」</strong>；② 日常善用 <strong>Amazon ポイント（积分）+ クーポン（绿标优惠券）</strong> 促转化且不拉低 30 天最低参考价；③ <strong>大促上线前夜必关重叠 Coupon 严防折上折血亏！</strong>
        </div>
        <div class="table-wrap">
          <table class="md-table">
            <thead><tr><th>时间节点</th><th>日本站核心活动名称</th><th>消费特征与运营/广告节奏（附美欧对照）</th></tr></thead>
            <tbody>
              <tr><td><strong>1 月初</strong></td><td><strong>Amazon 初売り（新年初卖 & 福袋）</strong></td><td>元旦年终奖消费潮，适合组合套装（对比：法国1月冬季法定打折季 Soldes）</td></tr>
              <tr><td><strong>3~4 月</strong></td><td><strong>新生活セール（开学/入职/搬家第一旺季）</strong></td><td><strong>日本上半年超级旺季！</strong>家居收纳、厨卫、小家电、通勤品需 1 月底入仓（对比：欧美春季大促）</td></tr>
              <tr><td><strong>每月固定</strong></td><td><strong>月度 Amazon スマイルSALE + 积分翻倍</strong></td><td>日本买家习惯平日加购、等月度微笑特卖凑满 10,000 日元集中下单，是新品阶梯冲榜节拍器！</td></tr>
              <tr><td><strong>7 月</strong></td><td><strong>Amazon Prime Day（会员年中盛典）</strong></td><td>全球 S 级大促（日/美/欧同步），提前 2-3 周用广告蓄水加购，大促日放开高投产词预算（美国站紧接返校季）</td></tr>
              <tr><td><strong>10 月</strong></td><td><strong>Prime 感謝祭（秋季会员大促）</strong></td><td>Q4 旺季前哨战，抢占主词首页自然排位（对应美欧站 Prime Big Deal Days）</td></tr>
              <tr><td><strong>11~12 月</strong></td><td><strong>ブラックフライデー (黑五) & 年末大扫除</strong></td><td>日本冬季奖金发放 + 圣诞礼赠 + 年末大扫除收纳刚需，全年最高转化巅峰期！</td></tr>
            </tbody>
          </table>
        </div>
      `;
    }

    box.innerHTML = `
      <div class="card">
        <div style="display:flex;gap:8px;flex-wrap:wrap;margin-bottom:16px">
          <button class="btn-ghost btn-sm ${compareSubTab === 'scvc' ? 'badge-primary' : ''}" data-csub="scvc">🏪 SC vs VC 店铺对比</button>
          <button class="btn-ghost btn-sm ${compareSubTab === 'asin' ? 'badge-primary' : ''}" data-csub="asin">🧬 父子 ASIN 变体沙盘</button>
          <button class="btn-ghost btn-sm ${compareSubTab === 'jpcal' ? 'badge-primary' : ''}" data-csub="jpcal">🗾 日本站全年促销与スマイルSALE日历</button>
        </div>
        ${content}
      </div>
    `;
    box.querySelectorAll('[data-csub]').forEach(b => {
      b.addEventListener('click', () => {
        compareSubTab = b.getAttribute('data-csub');
        renderLabCompare();
      });
    });
  }

  // ==================== VIEW 5: 90-DAY NEW LAUNCH PLAYBOOK GENERATOR ====================
  function renderLaunchView() {
    const wrap = document.getElementById('view-container');
    wrap.innerHTML = `
      <div style="margin-bottom:16px">
        <h2 style="font-size:20px;font-weight:800;margin-bottom:6px">🚀 新品上架与黄金 90 天推广节奏推演器</h2>
        <p style="font-size:13px;color:var(--text-sec)">输入你模拟练习的目标站点客单价、毛利率与 90 天总推广预算，系统自动拆解 Stage 0~3 四阶段的<strong>预算分配、每日广告活动组合额度、主打关键词层级与日本站促销卡点计划</strong>。</p>
      </div>

      <div class="card" style="margin-bottom:18px">
        <div style="display:grid;grid-template-columns:repeat(auto-fit,minmax(190px,1fr));gap:12px">
          <div class="form-row">
            <label>演练目标站点</label>
            <select id="lp-site" class="form-input">
              <option value="JP">🇯🇵 日本站 (Amazon.co.jp · 日元)</option>
              <option value="US">🇺🇸 美国站 (Amazon.com · 美元)</option>
            </select>
          </div>
          <div class="form-row">
            <label>目标日常售价</label>
            <input type="number" id="lp-price" class="form-input" value="2980" />
          </div>
          <div class="form-row">
            <label>广告前净毛利率 (%)</label>
            <input type="number" id="lp-margin" class="form-input" value="38" />
          </div>
          <div class="form-row">
            <label>90天总推广广告预算池</label>
            <input type="number" id="lp-budget" class="form-input" value="300000" />
          </div>
          <div class="form-row">
            <label>预估平均点击成本 (CPC)</label>
            <input type="number" id="lp-cpc" class="form-input" value="65" />
          </div>
        </div>
      </div>

      <div id="lp-result"></div>
    `;

    const generate = () => {
      const isJp = document.getElementById('lp-site').value === 'JP';
      const fmt = v => (isJp ? Math.round(v).toLocaleString() + ' 円' : '$' + v.toFixed(2));
      const price = Math.max(1, Number(document.getElementById('lp-price').value) || 2980);
      const margin = Math.max(5, Number(document.getElementById('lp-margin').value) || 38);
      const totalBudget = Math.max(100, Number(document.getElementById('lp-budget').value) || 300000);
      const cpc = Math.max(0.1, Number(document.getElementById('lp-cpc').value) || 65);

      // 3 active spend stages: Stage 1 (14 days, 15%), Stage 2 (28 days, 35%), Stage 3 (48 days, 50%)
      const b1 = totalBudget * 0.15;
      const d1 = b1 / 14;
      const clk1 = Math.round(d1 / cpc);

      const b2 = totalBudget * 0.35;
      const d2 = b2 / 28;
      const clk2 = Math.round(d2 / cpc);

      const b3 = totalBudget * 0.5;
      const d3 = b3 / 48;
      const clk3 = Math.round(d3 / cpc);

      document.getElementById('lp-result').innerHTML = `
        <div class="kpi-grid" style="margin-bottom:18px">
          <div class="kpi-tile"><div class="v">${margin}%</div><div class="k">单品盈亏平衡 ACOS 线</div></div>
          <div class="kpi-tile"><div class="v" style="color:var(--primary)">${fmt(d1)}/天</div><div class="k">Stage 1 日均预算 (约${clk1}次点击/天)</div></div>
          <div class="kpi-tile"><div class="v" style="color:var(--purple)">${fmt(d2)}/天</div><div class="k">Stage 2 日均预算 (约${clk2}次点击/天)</div></div>
          <div class="kpi-tile"><div class="v" style="color:var(--success)">${fmt(d3)}/天</div><div class="k">Stage 3 日均滚动预算 (约${clk3}次点击/天)</div></div>
        </div>

        <div class="card">
          <h3 style="font-size:16px;margin-bottom:12px">📅 新品从建链到稳态盈利四阶段全景执行表</h3>
          <div class="table-wrap">
            <table class="md-table">
              <thead>
                <tr>
                  <th>阶段周期</th>
                  <th>预算切分与日限额</th>
                  <th>广告活动架构与每日额度拆解</th>
                  <th>关键词推进策略</th>
                  <th>促销活动与运营风控重点</th>
                </tr>
              </thead>
              <tbody>
                <tr>
                  <td><strong>Stage 0：上架前筹备锁期</strong><br/><span class="badge">Day -14 ~ Day 0</span></td>
                  <td><strong>0 花费</strong><br/>（严禁图没齐就裸奔开广告！）</td>
                  <td>暂不开启广告；完成三级词库反查与竞品软柿子 ASIN 靶库收集</td>
                  <td>完成标题、五点、后台 <code>&lt;250 Bytes</code> Search Terms 埋词</td>
                  <td>• 核验合规认证 (${isJp ? 'PSE/技适/食卫法/J-PlatPat' : 'USPTO/CPC/FCC'})<br/>• <strong>锁定未来开售日 (Launch Date)</strong> 等 FBA 可售库存到位 + 七图/A+ 点亮后统一放开<br/>• 品牌卖家备好 Vine 计划</td>
                </tr>
                <tr>
                  <td><strong>Stage 1：冷启动收录与破零期</strong><br/><span class="badge badge-primary">Week 1~2 (14天)</span></td>
                  <td>总计 <strong>${fmt(b1)} (15%)</strong><br/>日均：<strong>${fmt(d1)}/天</strong></td>
                  <td>• <strong>SP 自动探路组</strong>：${fmt(d1 * 0.35)}/天 (仅降低/固定，测收录真伪)<br/>• <strong>SP 手动精准长尾组</strong>：${fmt(d1 * 0.65)}/天 (仅降低 + 首页溢价 30%~50%)</td>
                  <td>只打 <strong>10~15 个 L1 精准属性长尾词</strong>${isJp ? '（覆盖片假名+日式汉字）' : ''}，绝不碰一级泛大词！第 3、7、14 天洗搜索词否掉跑偏词</td>
                  <td>• 开启 <strong>10%~15% 绿标 Coupon</strong> ${isJp ? '+ <strong>3%~5% Amazon Points 积分</strong>' : ''}<br/>• 提报 Vine 争取回评首批 5~10 条种子绿标评<br/>• 容忍 ACOS 高于 ${margin}%（重点看收录与长尾 CVR ≥ 10%）</td>
                </tr>
                <tr>
                  <td><strong>Stage 2：爬坡放量与词位攻坚期</strong><br/><span class="badge badge-purple">Week 3~6 (28天)</span></td>
                  <td>总计 <strong>${fmt(b2)} (35%)</strong><br/>日均：<strong>${fmt(d2)}/天</strong></td>
                  <td>• <strong>SP 手动精准次核心冲榜仓</strong>：${fmt(d2 * 0.45)}/天 (低基础价+高顶部溢价卡首页)<br/>• <strong>SP 广泛拓词仓 (+修饰符)</strong>：${fmt(d2 * 0.15)}/天<br/>• <strong>SP 自动捡漏仓</strong>：${fmt(d2 * 0.15)}/天<br/>• <strong>SP ASIN 定投软柿子 + SBV 视频</strong>：${fmt(d2 * 0.25)}/天</td>
                  <td>L1 词稳首页；集中弹药把 <strong>3~8 个 L2 次核心中型流量词</strong>自然排名推上第 1 页！</td>
                  <td>• 评论破 15+ 条后可分次小幅提价 3%~5%<br/>• <strong>衔接首场 ${isJp ? '月度 Amazon スマイルSALE (挂Prime专享折扣，当天必关重叠Coupon!)' : 'Prime 专享折扣 / LD 秒杀'}</strong> 脉冲拉升 BSR<br/>• <strong>Day 20 核算日销流速，及时触发第二批补货防断货！</strong></td>
                </tr>
                <tr>
                  <td><strong>Stage 3：核心词卡位与稳态盈利期</strong><br/><span class="badge badge-success">Week 7~12 (48天)</span></td>
                  <td>总计 <strong>${fmt(b3)} (50%)</strong><br/>日均：<strong>${fmt(d3)}/天</strong><br/><small>(由销售回款滚动支撑)</small></td>
                  <td>• <strong>SP 核心词与利润词精准仓</strong>：${fmt(d3 * 0.45)}/天<br/>• <strong>SP 广泛+自动长尾低价仓</strong>：${fmt(d3 * 0.2)}/天<br/>• <strong>ASIN 进攻+自家变体闭环防守仓</strong>：${fmt(d3 * 0.1)}/天<br/>• <strong>SBV 视频 / SB 旗舰店</strong>：${fmt(d3 * 0.15)}/天<br/>• <strong>SD 浏览未购 30天再营销追单</strong>：${fmt(d3 * 0.1)}/天</td>
                  <td>择优独立建单词活动仰攻 <strong>1~3 个 L3 类目大词</strong>前两页；开启品牌词防御；自然单占比突破 60%+</td>
                  <td>• 整体 ACOS 压回 <strong>${margin}% 以下</strong>，<strong>全局 TACOS 收敛至 8%~15%</strong> 进入厚利期<br/>• 若用 Pacvue：开启 ${isJp ? '东京晚间 20-23点' : '当地晚高峰'} Dayparting 加权 + SOV 监控 + 库存护栏</td>
                </tr>
              </tbody>
            </table>
          </div>
        </div>
      `;
    };

    ['lp-site', 'lp-price', 'lp-margin', 'lp-budget', 'lp-cpc'].forEach(id =>
      document.getElementById(id).addEventListener('input', generate)
    );
    document.getElementById('lp-site').addEventListener('change', () => {
      const isJp = document.getElementById('lp-site').value === 'JP';
      document.getElementById('lp-price').value = isJp ? 2980 : 24.99;
      document.getElementById('lp-budget').value = isJp ? 300000 : 2500;
      document.getElementById('lp-cpc').value = isJp ? 65 : 0.95;
      generate();
    });
    generate();
  }

  // ==================== VIEW 6: FREE RESOURCES HUB ====================
  function renderResourcesView() {
    const allLessonRes = [];
    ALL_LESSONS.forEach(les => {
      les.resources.forEach(r => {
        allLessonRes.push({ ...r, lessonId: les.id, lessonTitle: les.title });
      });
    });
    const filtered = allLessonRes.filter(r => {
      if (resourceTypeFilter === 'official') return !r.sourceType.includes('生财');
      if (resourceTypeFilter === 'scys') return r.sourceType.includes('生财');
      return true;
    });

    const wrap = document.getElementById('view-container');
    wrap.innerHTML = `
      <div style="margin-bottom:16px">
        <h2 style="font-size:20px;font-weight:800;margin-bottom:6px">🎁 0 元纯线上免费官方课程与生财有术跨境精华总库</h2>
        <p style="font-size:13px;color:var(--text-sec)">所有外部平台均为官方免费公开课或您已解锁的生财有术实战资产，按模块分类直达。</p>
      </div>

      <div class="card" style="margin-bottom:20px">
        <article class="md-body">${DATA.freeIndexHtml}</article>
      </div>

      <div class="card">
        <div style="display:flex;justify-content:space-between;align-items:center;flex-wrap:wrap;gap:10px;margin-bottom:14px">
          <h3 style="font-size:16px">🔗 全部 22 节随堂配套资料卡片速查 (${filtered.length})</h3>
          <div style="display:flex;gap:6px">
            <button class="btn-ghost btn-sm ${resourceTypeFilter === 'all' ? 'badge-primary' : ''}" data-rf="all">全部资料</button>
            <button class="btn-ghost btn-sm ${resourceTypeFilter === 'official' ? 'badge-primary' : ''}" data-rf="official">官方免费课 / 工具</button>
            <button class="btn-ghost btn-sm ${resourceTypeFilter === 'scys' ? 'badge-primary' : ''}" data-rf="scys">生财有术实战帖</button>
          </div>
        </div>
        <div class="res-grid">
          ${filtered
            .map(
              r => `<a class="res-card" href="${r.url}" target="_blank" rel="noopener noreferrer">
                <div style="display:flex;justify-content:space-between;gap:4px">
                  <span class="badge ${r.sourceType.includes('生财') ? 'badge-accent' : 'badge-primary'}">${r.sourceType}</span>
                  <span class="badge">课 ${r.lessonId}</span>
                </div>
                <div class="res-card-title">${r.title} ↗</div>
                <div class="res-card-desc">${r.desc}</div>
              </a>`
            )
            .join('')}
        </div>
      </div>
    `;

    wrap.querySelectorAll('[data-rf]').forEach(b => {
      b.addEventListener('click', () => {
        resourceTypeFilter = b.getAttribute('data-rf');
        renderResourcesView();
      });
    });
  }

  // ==================== VIEW 2.5: VIDEO LEARNING LIBRARY (抖音/小红书爆款口播拆解馆) ====================
  function renderVideosView() {
    saveLocalVideos();
    const allHashtags = {};
    videos.forEach(v => {
      (v.hashtags || []).forEach(t => {
        allHashtags[t] = (allHashtags[t] || 0) + 1;
      });
    });
    const topTags = Object.entries(allHashtags)
      .sort((a, b) => b[1] - a[1])
      .slice(0, 14)
      .map(x => x[0]);

    const kw = videoQuery.trim().toLowerCase();
    const filtered = videos.filter(v => {
      if (videoCatFilter !== 'all' && v.moduleCategory !== videoCatFilter) return false;
      if (videoPlatFilter !== 'all' && v.platform !== videoPlatFilter) return false;
      if (videoStatusFilter !== 'all' && v.studyStatus !== videoStatusFilter) return false;
      if (videoTagFilter && !(v.hashtags || []).includes(videoTagFilter)) return false;
      if (kw) {
        const hay = `${v.title} ${v.author} ${v.description} ${v.transcript} ${v.aiSummary} ${v.userNote} ${(v.hashtags || []).join(' ')}`.toLowerCase();
        if (!hay.includes(kw)) return false;
      }
      return true;
    });

    const wrap = document.getElementById('view-container');
    wrap.innerHTML = `
      <div style="display:flex;justify-content:space-between;align-items:flex-start;flex-wrap:wrap;gap:12px;margin-bottom:16px">
        <div>
          <h2 style="font-size:20px;font-weight:800;margin-bottom:4px">🎬 抖音 / 小红书爆款视频口播学习库 (${videos.length} 条)</h2>
          <p style="font-size:13px;color:var(--text-sec)">
            粘贴分享链接自动通过本机 <strong>TikHub API + Get笔记</strong> 抓取封面、互动数据与口播逐字稿，智能归入亚马逊五大模块并支持一键访问源视频网页。
          </p>
        </div>
        <div style="display:flex;gap:8px;flex-wrap:wrap">
          <button class="btn" id="btn-vlib-add-link">＋ 粘贴抖音/小红书链接抓取</button>
          <button class="btn-ghost" id="btn-vlib-upload-local">📤 上传本地视频归档</button>
        </div>
      </div>

      <!-- 五大模块分类筛选胶囊 -->
      <div class="video-cat-pills">
        <button class="btn-ghost btn-sm ${videoCatFilter === 'all' ? 'badge-primary' : ''}" data-vcat="all">全部模块 (${videos.length})</button>
        ${Object.entries(VIDEO_CATEGORIES)
          .map(([k, meta]) => {
            const cnt = videos.filter(v => v.moduleCategory === k).length;
            return `<button class="btn-ghost btn-sm ${videoCatFilter === k ? 'badge-primary' : ''}" data-vcat="${k}">${meta.label} (${cnt})</button>`;
          })
          .join('')}
      </div>

      <!-- 搜索与平台/状态/话题标签过滤栏 -->
      <div class="card" style="padding:14px;margin-bottom:18px">
        <div class="video-toolbar" style="margin-bottom:${topTags.length ? '10px' : '0'}">
          <input type="text" id="vlib-search" class="form-input" style="max-width:360px" placeholder="🔍 搜索视频标题、作者、口播逐字稿内容或学习笔记..." value="${escHtml(videoQuery)}" />
          <div style="display:flex;gap:8px;flex-wrap:wrap">
            <select id="vlib-plat" class="form-input" style="width:auto">
              <option value="all" ${videoPlatFilter === 'all' ? 'selected' : ''}>全部平台</option>
              <option value="douyin" ${videoPlatFilter === 'douyin' ? 'selected' : ''}>🎵 抖音</option>
              <option value="xiaohongshu" ${videoPlatFilter === 'xiaohongshu' ? 'selected' : ''}>📕 小红书</option>
              <option value="local" ${videoPlatFilter === 'local' ? 'selected' : ''}>📁 本地上传</option>
            </select>
            <select id="vlib-status" class="form-input" style="width:auto">
              <option value="all" ${videoStatusFilter === 'all' ? 'selected' : ''}>全部状态</option>
              <option value="unread" ${videoStatusFilter === 'unread' ? 'selected' : ''}>🕒 待拆解学习</option>
              <option value="studied" ${videoStatusFilter === 'studied' ? 'selected' : ''}>✅ 已学完拆解</option>
              <option value="starred" ${videoStatusFilter === 'starred' ? 'selected' : ''}>⭐ 重点收藏</option>
            </select>
          </div>
        </div>
        ${
          topTags.length
            ? `<div style="display:flex;gap:6px;flex-wrap:wrap;align-items:center">
                <span style="font-size:11.5px;color:var(--text-muted)">话题标签筛选：</span>
                ${
                  videoTagFilter
                    ? `<button class="badge badge-danger" style="border:none;cursor:pointer" data-vtag="">✕ 清除 #${escHtml(videoTagFilter)}</button>`
                    : ''
                }
                ${topTags
                  .map(
                    t =>
                      `<button class="badge ${videoTagFilter === t ? 'badge-primary' : ''}" style="border:none;cursor:pointer" data-vtag="${escHtml(t)}">#${escHtml(t)}</button>`
                  )
                  .join('')}
              </div>`
            : ''
        }
      </div>

      ${
        filtered.length === 0
          ? `<div class="card" style="text-align:center;padding:48px 20px">
              <div style="font-size:42px;margin-bottom:10px">🎬</div>
              <h3 style="font-size:17px;margin-bottom:6px">${videos.length === 0 ? '你的爆款视频口播库还是空的' : '没有匹配当前筛选条件的视频'}</h3>
              <p style="font-size:13px;color:var(--text-sec);max-width:520px;margin:0 auto 18px">
                刷抖音或小红书看到讲亚马逊选品、日本站活动、广告打法好的视频，直接复制分享链接点下方按钮（或直接发在聊天窗口给 AI），即可自动抓取封面、点赞收藏数据与完整口播逐字稿！
              </p>
              <button class="btn" id="btn-empty-add-video">＋ 粘贴第一条抖音 / 小红书视频链接</button>
            </div>`
          : `<div class="video-grid">
              ${filtered
                .map(v => {
                  const pMeta = PLATFORM_META[v.platform] || PLATFORM_META.other;
                  const cMeta = VIDEO_CATEGORIES[v.moduleCategory] || VIDEO_CATEGORIES.general;
                  const hasTrans = Boolean(v.transcript && v.transcript.trim());
                  const durStr = fmtDuration(v.durationSec);
                  const snippet = (v.transcript || v.description || v.aiSummary || '').replace(/\s+/g, ' ').trim().slice(0, 88);
                  const dateStr = v.createdAt ? v.createdAt.slice(0, 10) : '';
                  const stBadge =
                    v.studyStatus === 'starred'
                      ? '⭐ 重点'
                      : v.studyStatus === 'studied'
                      ? '✅ 已学'
                      : '🕒 待学';

                  return `
                    <div class="vcard">
                      <div class="vcard-cover-wrap" data-vopen="${escHtml(v.id)}">
                        ${
                          v.coverUrl
                            ? `<img class="vcard-cover" src="${escHtml(v.coverUrl)}" alt="视频封面" loading="lazy" />`
                            : `<div class="vcard-cover-placeholder"><span>🎬</span><small style="font-size:12px">${escHtml(pMeta.label)}</small></div>`
                        }
                        <span class="vcard-platform-pill ${pMeta.cls}">${pMeta.label}</span>
                        <span class="vcard-transcript-pill ${hasTrans ? '' : 'pending'}">${hasTrans ? '🎙️ 口播已提取' : '口播待补'}</span>
                        ${durStr ? `<span class="vcard-dur">${durStr}</span>` : ''}
                      </div>

                      <div class="vcard-body">
                        <div>
                          <div class="vcard-title" data-vopen="${escHtml(v.id)}">${escHtml(v.title)}</div>
                          <div class="vcard-author-row" style="margin-top:4px">
                            <span>@${escHtml(v.author || '未知作者')} · ${dateStr}</span>
                            <span class="badge">${stBadge}</span>
                          </div>
                        </div>

                        <div class="vcard-metrics">
                          <div class="vm-item"><b>${fmtMetric(v.metrics && v.metrics.likes)}</b><small>👍 点赞</small></div>
                          <div class="vm-item"><b>${fmtMetric(v.metrics && v.metrics.saves)}</b><small>⭐ 收藏</small></div>
                          <div class="vm-item"><b>${fmtMetric(v.metrics && v.metrics.comments)}</b><small>💬 评论</small></div>
                          <div class="vm-item"><b>${fmtMetric(v.metrics && v.metrics.shares)}</b><small>↗ 转发</small></div>
                        </div>

                        ${snippet ? `<div class="vcard-snippet">${escHtml(snippet)}...</div>` : ''}

                        <div class="vcard-tags">
                          <span class="badge ${cMeta.badge}">${cMeta.label}</span>
                          ${(v.hashtags || [])
                            .slice(0, 3)
                            .map(t => `<span class="badge">#${escHtml(t)}</span>`)
                            .join('')}
                        </div>

                        <div class="vcard-footer">
                          <button class="btn-ghost btn-sm" data-vopen="${escHtml(v.id)}">📖 看口播全文与笔记</button>
                          ${
                            v.webUrl
                              ? `<a href="${escHtml(v.webUrl)}" target="_blank" rel="noopener noreferrer" class="btn btn-sm" style="text-decoration:none">🔗 源视频网页 ↗</a>`
                              : ''
                          }
                        </div>
                      </div>
                    </div>
                  `;
                })
                .join('')}
            </div>`
      }
    `;

    document.getElementById('btn-vlib-add-link').addEventListener('click', () => openVideoAddModal('link'));
    document.getElementById('btn-vlib-upload-local').addEventListener('click', () => openVideoAddModal('local'));
    const emptyBtn = document.getElementById('btn-empty-add-video');
    if (emptyBtn) emptyBtn.addEventListener('click', () => openVideoAddModal('link'));

    wrap.querySelectorAll('[data-vcat]').forEach(b => {
      b.addEventListener('click', () => {
        videoCatFilter = b.getAttribute('data-vcat');
        renderVideosView();
      });
    });
    wrap.querySelectorAll('[data-vtag]').forEach(b => {
      b.addEventListener('click', () => {
        const tg = b.getAttribute('data-vtag');
        videoTagFilter = videoTagFilter === tg ? '' : tg;
        renderVideosView();
      });
    });
    document.getElementById('vlib-plat').addEventListener('change', e => {
      videoPlatFilter = e.target.value;
      renderVideosView();
    });
    document.getElementById('vlib-status').addEventListener('change', e => {
      videoStatusFilter = e.target.value;
      renderVideosView();
    });
    const searchEl = document.getElementById('vlib-search');
    searchEl.addEventListener('input', e => {
      videoQuery = e.target.value;
      const pos = e.target.selectionStart;
      renderVideosView();
      const nextInput = document.getElementById('vlib-search');
      if (nextInput) {
        nextInput.focus();
        try {
          nextInput.setSelectionRange(pos, pos);
        } catch (_) {}
      }
    });

    wrap.querySelectorAll('[data-vopen]').forEach(el => {
      el.addEventListener('click', () => openVideoDetailModal(el.getAttribute('data-vopen')));
    });
  }

  async function openVideoAddModal(defaultTab = 'link') {
    const modal = document.getElementById('video-add-modal');
    const body = document.getElementById('video-add-body');
    modal.classList.remove('hidden');

    let activeTab = defaultTab;
    let doctor = { tikhub: { configured: false, source: '检测中' }, getnote: { installed: false, message: '检测中' } };

    const renderBody = () => {
      const catOptions = `
        <option value="">✨ 根据正文与口播自动智能归类</option>
        ${Object.entries(VIDEO_CATEGORIES)
          .map(([k, m]) => `<option value="${k}">${m.label}</option>`)
          .join('')}
      `;

      body.innerHTML = `
        <div style="display:flex;gap:8px;margin-bottom:14px">
          <button class="lab-tab ${activeTab === 'link' ? 'active' : ''}" data-vatab="link" style="flex:1">🔗 粘贴抖音 / 小红书链接一键抓取</button>
          <button class="lab-tab ${activeTab === 'local' ? 'active' : ''}" data-vatab="local" style="flex:1">📤 上传本地视频文件 / 手动归档</button>
        </div>

        ${
          activeTab === 'link'
            ? `
              <div class="placement-bar-card" style="margin-bottom:14px;font-size:12px">
                <div style="display:flex;justify-content:space-between;align-items:center;flex-wrap:wrap;gap:6px">
                  <div>
                    <span class="badge ${doctor.tikhub.configured ? 'badge-success' : 'badge-accent'}">
                      TikHub API：${doctor.tikhub.configured ? `已就绪 (${escHtml(doctor.tikhub.source)})` : '待配置凭证'}
                    </span>
                    <span class="badge ${doctor.getnote.installed ? 'badge-primary' : 'badge-accent'}" style="margin-left:6px">
                      Get笔记口播引擎：${escHtml(doctor.getnote.message)}
                    </span>
                  </div>
                  <button type="button" class="btn-ghost btn-sm" id="btn-toggle-tik-cfg">⚙️ ${doctor.tikhub.configured ? '更新' : '配置'} TikHub 密钥</button>
                </div>
                <div id="tik-cfg-drawer" class="hidden" style="margin-top:10px;padding-top:10px;border-top:1px dashed var(--border)">
                  <div style="display:flex;gap:8px">
                    <input type="password" id="inp-tikhub-key" class="form-input" placeholder="粘贴 TikHub API Bearer Token（将以600私密权限仅存本机）" />
                    <button type="button" class="btn btn-sm" id="btn-save-tik-key">保存</button>
                  </div>
                </div>
              </div>

              <form id="form-collect-link">
                <div class="form-row">
                  <label><span>抖音 / 小红书分享链接或整段复制口令文案 *</span></label>
                  <textarea id="vc-share-input" class="notes-textarea" style="min-height:92px" required placeholder="直接粘贴从抖音或小红书点击「分享 -> 复制链接」出来的整段文字即可，例如：&#10;3.85 复制打开抖音，看看【xxx的作品】... https://v.douyin.com/xxxx/&#10;或 https://www.xiaohongshu.com/explore/xxxx?xsec_token=..."></textarea>
                </div>
                <div class="lab-grid-2" style="gap:12px">
                  <div class="form-row">
                    <label>归属亚马逊学习模块分类</label>
                    <select id="vc-cat" class="form-input">${catOptions}</select>
                  </div>
                  <div class="form-row">
                    <label>附加自定义标签（空格或逗号分隔）</label>
                    <input type="text" id="vc-tags" class="form-input" placeholder="例如：日本站选品 广告卡位 必看" />
                  </div>
                </div>
                <div class="form-row">
                  <label>我的初步学习备注（可选）</label>
                  <input type="text" id="vc-note" class="form-input" placeholder="为什么收藏这条视频？例如：里面讲的搜索词否词公式很清晰" />
                </div>
                <div id="vc-status-msg" style="font-size:12.5px;color:var(--primary);margin:8px 0"></div>
                <div style="display:flex;justify-content:flex-end;gap:10px;margin-top:12px">
                  <button type="button" class="btn-ghost" id="btn-cancel-vc">取消</button>
                  <button type="submit" class="btn" id="btn-submit-vc">🚀 一键抓取封面、数据与口播稿</button>
                </div>
              </form>
            `
            : `
              <form id="form-upload-local">
                <div class="lab-grid-2" style="gap:12px">
                  <div class="form-row">
                    <label>上传本地视频文件 (.mp4 / .mov，可选，≤45MB)</label>
                    <input type="file" id="vl-video-file" accept="video/mp4,video/quicktime,video/webm" class="form-input" />
                  </div>
                  <div class="form-row">
                    <label>上传视频封面截图 (可选)</label>
                    <input type="file" id="vl-cover-file" accept="image/*" class="form-input" />
                  </div>
                </div>
                <div class="lab-grid-2" style="gap:12px">
                  <div class="form-row">
                    <label>视频标题 *</label>
                    <input type="text" id="vl-title" class="form-input" required placeholder="输入这条视频的核心主题" />
                  </div>
                  <div class="form-row">
                    <label>源视频网页链接 (可选，方便一键回访)</label>
                    <input type="url" id="vl-url" class="form-input" placeholder="https://..." />
                  </div>
                </div>
                <div class="lab-grid-2" style="gap:12px">
                  <div class="form-row">
                    <label>归属亚马逊学习模块</label>
                    <select id="vl-cat" class="form-input">${catOptions.replace('value=""', 'value="general"')}</select>
                  </div>
                  <div class="form-row">
                    <label>分类标签（空格或逗号分隔）</label>
                    <input type="text" id="vl-tags" class="form-input" placeholder="例如：日本站 实操录屏" />
                  </div>
                </div>
                <div class="form-row">
                  <label>视频口播逐字稿 / 核心文案内容</label>
                  <textarea id="vl-transcript" class="notes-textarea" style="min-height:110px" placeholder="粘贴口播文稿或核心拆解要点..."></textarea>
                </div>
                <div style="display:flex;justify-content:flex-end;gap:10px;margin-top:12px">
                  <button type="button" class="btn-ghost" id="btn-cancel-vl">取消</button>
                  <button type="submit" class="btn" id="btn-submit-vl">💾 保存至视频学习库</button>
                </div>
              </form>
            `
        }
      `;

      body.querySelectorAll('[data-vatab]').forEach(b => {
        b.addEventListener('click', () => {
          activeTab = b.getAttribute('data-vatab');
          renderBody();
        });
      });

      if (activeTab === 'link') {
        document.getElementById('btn-cancel-vc').addEventListener('click', () => modal.classList.add('hidden'));
        document.getElementById('btn-toggle-tik-cfg').addEventListener('click', () => {
          document.getElementById('tik-cfg-drawer').classList.toggle('hidden');
        });
        document.getElementById('btn-save-tik-key').addEventListener('click', async () => {
          const val = document.getElementById('inp-tikhub-key').value.trim();
          if (!val) return showToast('请输入 TikHub Token');
          try {
            const res = await fetch('/api/videos/config', {
              method: 'POST',
              headers: { 'Content-Type': 'application/json' },
              body: JSON.stringify({ tikhubToken: val })
            });
            const d = await res.json();
            if (!res.ok || !d.ok) throw new Error(d.error || '保存失败');
            doctor = d.status;
            showToast('✅ TikHub 凭证已安全保存至本机');
            renderBody();
          } catch (e) {
            showToast('❌ ' + e.message);
          }
        });

        document.getElementById('form-collect-link').addEventListener('submit', async ev => {
          ev.preventDefault();
          const input = document.getElementById('vc-share-input').value.trim();
          const moduleCategory = document.getElementById('vc-cat').value;
          const customTags = document
            .getElementById('vc-tags')
            .value.split(/[\s,，#]+/)
            .map(s => s.trim())
            .filter(Boolean);
          const userNote = document.getElementById('vc-note').value.trim();
          const btn = document.getElementById('btn-submit-vc');
          const msg = document.getElementById('vc-status-msg');

          btn.disabled = true;
          btn.textContent = '⏳ 正在抓取数据与转写口播（约10~45秒）...';
          msg.textContent = '📡 正在调用 TikHub 拉取作品封面、点赞收藏数据，并通过 Get笔记 提取口播逐字稿，请稍候...';

          try {
            const res = await fetch('/api/videos/collect', {
              method: 'POST',
              headers: { 'Content-Type': 'application/json' },
              body: JSON.stringify({ input, moduleCategory, customTags, userNote })
            });
            const d = await res.json();
            if (!res.ok || !d.ok) throw new Error(d.error || '抓取失败');
            videos = d.videos || [d.video, ...videos.filter(x => x.id !== d.video.id)];
            saveLocalVideos();
            modal.classList.add('hidden');
            switchView('videos');
            openVideoDetailModal(d.video.id);
            showToast(d.reused ? '♻️ 已复用库内缓存作品' : '🎉 视频封面、数据与口播入库成功！');
          } catch (err) {
            msg.style.color = 'var(--danger)';
            msg.textContent = '❌ ' + err.message;
            btn.disabled = false;
            btn.textContent = '🚀 重新尝试抓取';
          }
        });
      } else {
        document.getElementById('btn-cancel-vl').addEventListener('click', () => modal.classList.add('hidden'));
        document.getElementById('form-upload-local').addEventListener('submit', async ev => {
          ev.preventDefault();
          const btn = document.getElementById('btn-submit-vl');
          btn.disabled = true;
          btn.textContent = '⏳ 正在上传保存...';

          const readFileAsDataUrl = file =>
            new Promise((resolve, reject) => {
              if (!file) return resolve('');
              const r = new FileReader();
              r.onload = () => resolve(r.result);
              r.onerror = reject;
              r.readAsDataURL(file);
            });

          try {
            const vFile = document.getElementById('vl-video-file').files[0];
            const cFile = document.getElementById('vl-cover-file').files[0];
            const [videoBase64, coverBase64] = await Promise.all([readFileAsDataUrl(vFile), readFileAsDataUrl(cFile)]);
            const hashtags = document
              .getElementById('vl-tags')
              .value.split(/[\s,，#]+/)
              .map(s => s.trim())
              .filter(Boolean);

            const res = await fetch('/api/videos/manual', {
              method: 'POST',
              headers: { 'Content-Type': 'application/json' },
              body: JSON.stringify({
                videoBase64,
                videoName: vFile ? vFile.name : '',
                coverBase64,
                title: document.getElementById('vl-title').value.trim(),
                webUrl: document.getElementById('vl-url').value.trim(),
                moduleCategory: document.getElementById('vl-cat').value || 'general',
                hashtags,
                transcript: document.getElementById('vl-transcript').value.trim()
              })
            });
            const d = await res.json();
            if (!res.ok || !d.ok) throw new Error(d.error || '保存失败');
            videos = d.videos;
            saveLocalVideos();
            modal.classList.add('hidden');
            switchView('videos');
            openVideoDetailModal(d.video.id);
            showToast('✅ 本地学习视频已归档入库！');
          } catch (err) {
            showToast('❌ ' + err.message);
            btn.disabled = false;
            btn.textContent = '💾 保存至视频学习库';
          }
        });
      }
    };

    renderBody();
    try {
      const res = await fetch('/api/videos/doctor');
      if (res.ok) {
        const d = await res.json();
        if (d.status) {
          doctor = d.status;
          renderBody();
        }
      }
    } catch (_) {}
  }

  function openVideoDetailModal(videoId) {
    const v = videos.find(x => x.id === videoId);
    if (!v) return;
    activeVideoDetailId = videoId;
    const modal = document.getElementById('video-detail-modal');
    const body = document.getElementById('video-detail-body');
    modal.classList.remove('hidden');

    const pMeta = PLATFORM_META[v.platform] || PLATFORM_META.other;

    body.innerHTML = `
      <div class="modal-header" style="border-bottom:1px solid var(--border);padding-bottom:12px">
        <div style="display:flex;align-items:center;gap:8px;flex-wrap:wrap">
          <span class="badge badge-primary">${pMeta.label}</span>
          <strong style="font-size:17px">${escHtml(v.title)}</strong>
        </div>
        <button class="icon-btn" id="btn-close-vdetail">✕</button>
      </div>

      <div class="vdetail-grid">
        <!-- 左侧：封面/视频播放器、四维数据、源视频直达、分类与标签管理 -->
        <div style="display:flex;flex-direction:column;gap:12px">
          ${
            v.localVideoUrl
              ? `<video src="${escHtml(v.localVideoUrl)}" poster="${escHtml(v.coverUrl || '')}" controls style="width:100%;border-radius:12px;background:#000;max-height:360px"></video>`
              : v.coverUrl
              ? `<img src="${escHtml(v.coverUrl)}" alt="视频封面" style="width:100%;max-height:320px;object-fit:cover;border-radius:12px;border:1px solid var(--border)" />`
              : `<div class="vcard-cover-placeholder" style="height:180px;border-radius:12px;background:#1e293b">🎬</div>`
          }

          ${
            v.webUrl
              ? `<a href="${escHtml(v.webUrl)}" target="_blank" rel="noopener noreferrer" class="btn" style="justify-content:center;text-decoration:none;padding:10px">
                  🔗 访问源视频链接网页 (${pMeta.label.slice(2)}) ↗
                </a>`
              : ''
          }

          <div class="vcard-metrics">
            <div class="vm-item"><b>${fmtMetric(v.metrics && v.metrics.likes)}</b><small>👍 点赞</small></div>
            <div class="vm-item"><b>${fmtMetric(v.metrics && v.metrics.saves)}</b><small>⭐ 收藏</small></div>
            <div class="vm-item"><b>${fmtMetric(v.metrics && v.metrics.comments)}</b><small>💬 评论</small></div>
            <div class="vm-item"><b>${fmtMetric(v.metrics && v.metrics.shares)}</b><small>↗ 转发</small></div>
          </div>

          <div class="placement-bar-card" style="margin:0;font-size:12.5px">
            <div style="margin-bottom:8px"><strong>作者：</strong>@${escHtml(v.author || '待补')}</div>
            <div class="form-row">
              <label>学习状态</label>
              <select id="vd-study-status" class="form-input">
                <option value="unread" ${v.studyStatus === 'unread' ? 'selected' : ''}>🕒 待拆解学习</option>
                <option value="studied" ${v.studyStatus === 'studied' ? 'selected' : ''}>✅ 已学完拆解</option>
                <option value="starred" ${v.studyStatus === 'starred' ? 'selected' : ''}>⭐ 重点收藏反复看</option>
              </select>
            </div>
            <div class="form-row">
              <label>归属亚马逊学习模块</label>
              <select id="vd-cat" class="form-input">
                ${Object.entries(VIDEO_CATEGORIES)
                  .map(([k, m]) => `<option value="${k}" ${v.moduleCategory === k ? 'selected' : ''}>${m.label}</option>`)
                  .join('')}
              </select>
            </div>
            <div class="form-row" style="margin-bottom:6px">
              <label>话题与自定义标签（逗号或空格分隔）</label>
              <input type="text" id="vd-tags" class="form-input" value="${escHtml((v.hashtags || []).join(' '))}" />
            </div>
            <div style="display:flex;justify-content:space-between;gap:6px;margin-top:10px">
              ${
                v.shareUrl
                  ? `<button class="btn-ghost btn-sm" id="btn-vd-recollect">🔄 重新抓取补齐</button>`
                  : '<span></span>'
              }
              <button class="btn-ghost btn-sm" style="color:var(--danger)" id="btn-vd-delete">🗑️ 删除此条</button>
            </div>
          </div>
        </div>

        <!-- 右侧：视频口播逐字稿 + 原帖正文 + AI提炼 + 我的亚马逊实操笔记 -->
        <div style="display:flex;flex-direction:column;gap:14px">
          <div class="placement-bar-card" style="margin:0">
            <div style="display:flex;justify-content:space-between;align-items:center;margin-bottom:8px;flex-wrap:wrap;gap:6px">
              <strong>🎙️ 视频口播逐字稿全文 <span class="badge ${v.transcript ? 'badge-success' : 'badge-accent'}">${escHtml(v.transcriptStatus || '')}</span></strong>
              <div style="display:flex;gap:6px">
                <button class="btn-ghost btn-sm" id="btn-copy-transcript">📋 一键复制口播稿</button>
                <button class="btn-ghost btn-sm" id="btn-toggle-edit-trans">✏️ 编辑/粘贴口播</button>
              </div>
            </div>
            <div id="vd-trans-view" class="transcript-box">${escHtml(v.transcript || '暂未提取到口播逐字稿。您可以点击右上角「✏️ 编辑/粘贴口播」手动补充，或确认 Get笔记 已登录授权后点左侧「🔄 重新抓取补齐」。')}</div>
            <div id="vd-trans-editor" class="hidden">
              <textarea id="vd-trans-input" class="notes-textarea" style="min-height:220px">${escHtml(v.transcript || '')}</textarea>
              <div style="display:flex;justify-content:flex-end;margin-top:6px">
                <button class="btn btn-sm" id="btn-save-trans">保存口播正文</button>
              </div>
            </div>
          </div>

          <div class="placement-bar-card" style="margin:0">
            <strong style="display:block;margin-bottom:6px">📄 原帖标题与正文描述（平台原始文案）</strong>
            <div class="transcript-box" style="max-height:150px;font-size:13px">${escHtml(v.description || v.title || '无附加描述')}</div>
          </div>

          ${
            v.aiSummary
              ? `<div class="placement-bar-card" style="margin:0;background:var(--primary-soft)">
                  <strong style="display:block;margin-bottom:6px">✨ Get笔记 结构化要点摘要（与口播原稿独立分开）</strong>
                  <div class="transcript-box" style="max-height:180px;font-size:13px">${escHtml(v.aiSummary)}</div>
                </div>`
              : ''
          }

          <div class="placement-bar-card" style="margin:0">
            <div style="display:flex;justify-content:space-between;align-items:center;margin-bottom:6px">
              <strong>📝 我的亚马逊实操借鉴笔记（多设备实时同步）</strong>
              <span id="vd-note-hint" style="font-size:11px;color:var(--text-muted)">输入自动保存</span>
            </div>
            <textarea id="vd-user-note" class="notes-textarea" style="min-height:120px" placeholder="提炼这条视频里能直接用到你日本站选品、Listing 或广告投放里的实操动作...">${escHtml(v.userNote || '')}</textarea>
          </div>
        </div>
      </div>
    `;

    const patchVideo = async patch => {
      const idx = videos.findIndex(x => x.id === v.id);
      if (idx !== -1) {
        videos[idx] = { ...videos[idx], ...patch };
        saveLocalVideos();
      }
      if (serverOnline) {
        const res = await fetch('/api/videos/update', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ id: v.id, patch })
        });
        if (res.ok) {
          const d = await res.json();
          if (d.videos) {
            videos = d.videos;
            saveLocalVideos();
          }
        }
      }
      if (appView === 'videos') renderVideosView();
    };

    document.getElementById('btn-close-vdetail').addEventListener('click', () => modal.classList.add('hidden'));
    document.getElementById('vd-study-status').addEventListener('change', e => {
      patchVideo({ studyStatus: e.target.value });
      showToast('学习状态已更新');
    });
    document.getElementById('vd-cat').addEventListener('change', e => {
      patchVideo({ moduleCategory: e.target.value });
      showToast('已更新所属亚马逊模块分类');
    });
    document.getElementById('vd-tags').addEventListener('change', e => {
      const tags = e.target.value
        .split(/[\s,，#]+/)
        .map(s => s.trim())
        .filter(Boolean);
      patchVideo({ hashtags: tags });
      showToast('标签已更新');
    });

    document.getElementById('btn-copy-transcript').addEventListener('click', async () => {
      try {
        await navigator.clipboard.writeText(v.transcript || v.description || '');
        showToast('📋 已复制口播文稿到剪贴板');
      } catch (_) {
        showToast('请手动选中复制');
      }
    });

    document.getElementById('btn-toggle-edit-trans').addEventListener('click', () => {
      document.getElementById('vd-trans-view').classList.toggle('hidden');
      document.getElementById('vd-trans-editor').classList.toggle('hidden');
    });

    document.getElementById('btn-save-trans').addEventListener('click', async () => {
      const val = document.getElementById('vd-trans-input').value.trim();
      await patchVideo({ transcript: val });
      showToast('✅ 口播逐字稿已保存');
      openVideoDetailModal(v.id);
    });

    const uNote = document.getElementById('vd-user-note');
    const uHint = document.getElementById('vd-note-hint');
    uNote.addEventListener('input', () => {
      uHint.textContent = '同步中...';
      clearTimeout(uNote._t);
      uNote._t = setTimeout(async () => {
        await patchVideo({ userNote: uNote.value });
        uHint.textContent = `✓ 已同步 (${new Date().toTimeString().slice(0, 8)})`;
      }, 450);
    });

    const recolBtn = document.getElementById('btn-vd-recollect');
    if (recolBtn) {
      recolBtn.addEventListener('click', async () => {
        recolBtn.disabled = true;
        recolBtn.textContent = '⏳ 重新抓取中...';
        try {
          const res = await fetch('/api/videos/collect', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ input: v.shareUrl, moduleCategory: v.moduleCategory, forceRefresh: true })
          });
          const d = await res.json();
          if (!res.ok || !d.ok) throw new Error(d.error || '重抓失败');
          videos = d.videos;
          saveLocalVideos();
          openVideoDetailModal(d.video.id);
          if (appView === 'videos') renderVideosView();
          showToast('✅ 已重新提取更新');
        } catch (err) {
          showToast('❌ ' + err.message);
          recolBtn.disabled = false;
          recolBtn.textContent = '🔄 重新抓取补齐';
        }
      });
    }

    document.getElementById('btn-vd-delete').addEventListener('click', async () => {
      if (!confirm('确定从视频学习库移除这条视频吗？')) return;
      videos = videos.filter(x => x.id !== v.id);
      saveLocalVideos();
      if (serverOnline) {
        await fetch('/api/videos/delete', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ id: v.id })
        });
      }
      modal.classList.add('hidden');
      if (appView === 'videos') renderVideosView();
      showToast('已删除该视频条目');
    });
  }

  // ==================== GLOBAL SEARCH MODAL ====================
  function openSearchModal() {
    const modal = document.getElementById('search-modal');
    const inp = document.getElementById('global-search-input');
    modal.classList.remove('hidden');
    inp.focus();
    runGlobalSearch(inp.value);
  }

  function runGlobalSearch(q) {
    const box = document.getElementById('search-results');
    const kw = (q || '').trim().toLowerCase();
    if (!kw) {
      box.innerHTML = `<div style="padding:14px;font-size:12.5px;color:var(--text-muted)">点击上方快捷热词或输入任意概念（共收录 ${DATA.stats.totalLessons} 节深度讲义与 ${DATA.stats.totalQuizzes} 道实战题）</div>`;
      return;
    }
    const hits = ALL_LESSONS.filter(l => l.searchText.toLowerCase().includes(kw));
    const videoHits = videos.filter(v =>
      `${v.title} ${v.author} ${v.description} ${v.transcript} ${v.userNote}`.toLowerCase().includes(kw)
    );
    if (!hits.length && !videoHits.length) {
      box.innerHTML = `<div style="padding:16px;font-size:13px;color:var(--text-muted)">未找到包含 “${escHtml(q)}” 的章节或视频口播，换个短词试试（如 VC、ASIN、SOV、JCT、积分）</div>`;
      return;
    }
    const videoHtml = videoHits
      .map(v => {
        const full = `${v.title} ${v.transcript} ${v.description}`;
        const pos = full.toLowerCase().indexOf(kw);
        const start = Math.max(0, pos - 30);
        return `<div class="s-hit" data-svid="${escHtml(v.id)}">
          <div style="display:flex;justify-content:space-between;margin-bottom:4px">
            <strong style="font-size:14px;color:var(--purple)">🎬 [视频口播库] ${escHtml(v.title)}</strong>
            <span class="badge">@${escHtml(v.author || '视频收藏')}</span>
          </div>
          <div style="font-size:12px;color:var(--text-sec)">...${escHtml(full.slice(start, start + 115))}...</div>
        </div>`;
      })
      .join('');
    box.innerHTML =
      videoHtml +
      hits
        .map(l => {
          const lower = l.searchText.toLowerCase();
          const pos = lower.indexOf(kw);
          const start = Math.max(0, pos - 38);
          const snippet = l.searchText.slice(start, start + 120);
          return `<div class="s-hit" data-shit="${l.id}">
            <div style="display:flex;justify-content:space-between;margin-bottom:4px">
              <strong style="font-size:14px;color:var(--primary)">${l.id} ${l.title}</strong>
              <span class="badge">模块 ${l.moduleNum} · ${l.moduleShortTitle}</span>
            </div>
            <div style="font-size:12px;color:var(--text-sec)">...${snippet}...</div>
          </div>`;
        })
        .join('');

    box.querySelectorAll('[data-svid]').forEach(el => {
      el.addEventListener('click', () => {
        document.getElementById('search-modal').classList.add('hidden');
        switchView('videos');
        openVideoDetailModal(el.getAttribute('data-svid'));
      });
    });
    box.querySelectorAll('[data-shit]').forEach(el => {
      el.addEventListener('click', () => {
        document.getElementById('search-modal').classList.add('hidden');
        openLesson(el.getAttribute('data-shit'));
      });
    });
  }

  // ==================== MULTI-DEVICE SYNC & GITHUB GIST MODAL ====================
  function loadGistConfig() {
    try {
      return JSON.parse(localStorage.getItem(GIST_CONFIG_KEY) || '{}');
    } catch (_) {
      return {};
    }
  }
  function saveGistConfig(cfg) {
    localStorage.setItem(GIST_CONFIG_KEY, JSON.stringify(cfg));
  }

  function openSyncModal() {
    const modal = document.getElementById('sync-modal');
    const body = document.getElementById('sync-modal-body');
    modal.classList.remove('hidden');

    const qrUrl = networkInfo.primaryUrl || window.location.origin;
    const qrSvg = window.renderQrSvg ? window.renderQrSvg(qrUrl, 176) : '';
    const gistCfg = loadGistConfig();

    body.innerHTML = `
      <div class="lab-grid-2" style="margin-bottom:18px">
        <div class="placement-bar-card" style="margin:0">
          <div style="display:flex;justify-content:space-between;align-items:center;margin-bottom:8px">
            <strong>模式一：局域网多设备扫码直连（推荐在家/办公）</strong>
            <span class="badge ${serverOnline ? 'badge-success' : 'badge-accent'}">${serverOnline ? '实时在线' : '当前为静态模式'}</span>
          </div>
          <p style="font-size:12px;color:var(--text-sec);margin-bottom:10px">
            电脑运行 <code>npm start</code> 后，手机或 iPad 连同一 Wi-Fi 用相机扫描下方二维码即可打开，所有进度、打卡与随堂笔记毫秒级自动同步且生财笔记不上公网：
          </p>
          <div style="display:flex;gap:14px;align-items:center;flex-wrap:wrap">
            <div class="qr-box">${qrSvg}</div>
            <div style="flex:1;min-width:160px;font-size:12.5px">
              <div style="font-weight:700;margin-bottom:4px">局域网访问地址：</div>
              <code class="inline-code" style="display:block;margin-bottom:8px;word-break:break-all">${qrUrl}</code>
              ${
                networkInfo.lanUrls && networkInfo.lanUrls.length > 1
                  ? `<div style="font-size:11px;color:var(--text-muted);margin-bottom:6px">备用地址：${networkInfo.lanUrls.slice(1).join(' , ')}</div>`
                  : ''
              }
              <div style="font-size:12px;color:var(--text-sec)">
                🟢 当前在线终端 (${networkInfo.connectedCount || 1})：<br/>
                <strong>${(networkInfo.connectedDevices || [DEVICE_NAME]).join('、')}</strong>
              </div>
            </div>
          </div>
        </div>

        <div class="placement-bar-card" style="margin:0">
          <div style="display:flex;justify-content:space-between;align-items:center;margin-bottom:8px">
            <strong>模式二：外出跨网 GitHub Secret Gist 云同步（免费）</strong>
            <span class="badge badge-purple">0 元云存储</span>
          </div>
          <p style="font-size:12px;color:var(--text-sec);margin-bottom:10px">
            不在同一 Wi-Fi 时，填入个人免费 GitHub Token（仅勾选 <code>gist</code> 权限），即可把学习进度与笔记加密推拉至你的私有 Secret Gist：
          </p>
          <div class="form-row">
            <label>GitHub Personal Access Token (仅存本机浏览器)</label>
            <input type="password" id="gist-token" class="form-input" placeholder="ghp_xxxxxxxxxxxx" value="${gistCfg.token || ''}" />
          </div>
          <div class="form-row">
            <label>Secret Gist ID (首次推送留空将自动创建)</label>
            <input type="text" id="gist-id" class="form-input" placeholder="自动生成或填入已有 Gist ID" value="${gistCfg.gistId || ''}" />
          </div>
          <div style="display:flex;gap:8px;flex-wrap:wrap">
            <button class="btn btn-sm" id="btn-gist-push">☁️ 上传进度至云端</button>
            <button class="btn-ghost btn-sm" id="btn-gist-pull">📥 从云端拉取进度</button>
          </div>
          <div id="gist-msg" style="font-size:11.5px;color:var(--text-muted);margin-top:8px"></div>
        </div>
      </div>

      <div class="placement-bar-card" style="margin:0;display:flex;justify-content:space-between;align-items:center;flex-wrap:wrap;gap:10px">
        <div>
          <strong style="font-size:13.5px">📦 本地 JSON 备份导出与恢复</strong>
          <div style="font-size:12px;color:var(--text-sec)">随时一键导出你的全部学习打卡与笔记备份文件，或导入到另一台设备。</div>
        </div>
        <div style="display:flex;gap:8px">
          <button class="btn-ghost btn-sm" id="btn-export-json">⬇ 导出备份 (.json)</button>
          <label class="btn-ghost btn-sm" style="cursor:pointer">
            ⬆ 导入恢复
            <input type="file" id="inp-import-json" accept="application/json" style="display:none" />
          </label>
        </div>
      </div>
    `;

    // Gist Push
    document.getElementById('btn-gist-push').addEventListener('click', async () => {
      const token = document.getElementById('gist-token').value.trim();
      let gistId = document.getElementById('gist-id').value.trim();
      const msgEl = document.getElementById('gist-msg');
      if (!token) {
        msgEl.textContent = '❌ 请先填入具有 gist 权限的 GitHub Token';
        return;
      }
      msgEl.textContent = '⏳ 正在同步至 GitHub Secret Gist...';
      try {
        const url = gistId ? `https://api.github.com/gists/${gistId}` : 'https://api.github.com/gists';
        const method = gistId ? 'PATCH' : 'POST';
        const res = await fetch(url, {
          method,
          headers: {
            Authorization: `Bearer ${token}`,
            Accept: 'application/vnd.github+json',
            'Content-Type': 'application/json'
          },
          body: JSON.stringify({
            description: '一人亚马逊学习工作台多设备同步状态（含课程进度与视频口播库）',
            public: false,
            files: {
              'amazon-learning-state.json': { content: JSON.stringify(state, null, 2) },
              'amazon-videos.json': { content: JSON.stringify(videos, null, 2) }
            }
          })
        });
        if (!res.ok) throw new Error(`HTTP ${res.status}（请确认 Token 勾选了 gist 权限）`);
        const data = await res.json();
        gistId = data.id;
        document.getElementById('gist-id').value = gistId;
        saveGistConfig({ token, gistId });
        setSyncUi(serverOnline);
        msgEl.textContent = `✅ 云端同步成功！已自动生成 Gist ID: ${gistId}`;
      } catch (e) {
        msgEl.textContent = `❌ 同步失败：${e.message}`;
      }
    });

    // Gist Pull
    document.getElementById('btn-gist-pull').addEventListener('click', async () => {
      const token = document.getElementById('gist-token').value.trim();
      const gistId = document.getElementById('gist-id').value.trim();
      const msgEl = document.getElementById('gist-msg');
      if (!token || !gistId) {
        msgEl.textContent = '❌ 拉取时需同时填写 Token 和 Gist ID';
        return;
      }
      msgEl.textContent = '⏳ 正在从云端拉取...';
      try {
        const res = await fetch(`https://api.github.com/gists/${gistId}`, {
          headers: { Authorization: `Bearer ${token}`, Accept: 'application/vnd.github+json' }
        });
        if (!res.ok) throw new Error(`HTTP ${res.status}`);
        const data = await res.json();
        const file = data.files && data.files['amazon-learning-state.json'];
        if (!file) throw new Error('未找到状态文件');
        const remote = JSON.parse(file.content);
        state = { ...state, ...remote };
        const vFile = data.files && data.files['amazon-videos.json'];
        if (vFile && vFile.content) {
          const remoteVideos = JSON.parse(vFile.content);
          if (Array.isArray(remoteVideos)) {
            videos = remoteVideos.map(v => ({
              ...v,
              coverUrl: !serverOnline && v.remoteCoverUrl ? v.remoteCoverUrl : v.coverUrl
            }));
            saveLocalVideos();
          }
        }
        saveGistConfig({ token, gistId });
        setSyncUi(serverOnline);
        pushStateToServer({ ...state, replaceAll: true }, true);
        renderAll();
        msgEl.textContent = '✅ 已成功从云端拉取最新学习进度、笔记与视频口播库！';
      } catch (e) {
        msgEl.textContent = `❌ 拉取失败：${e.message}`;
      }
    });

    // JSON Export / Import
    document.getElementById('btn-export-json').addEventListener('click', () => {
      const blob = new Blob([JSON.stringify(state, null, 2)], { type: 'application/json' });
      const a = document.createElement('a');
      a.href = URL.createObjectURL(blob);
      a.download = `amazon-learning-backup-${new Date().toISOString().slice(0, 10)}.json`;
      a.click();
    });

    document.getElementById('inp-import-json').addEventListener('change', ev => {
      const file = ev.target.files && ev.target.files[0];
      if (!file) return;
      const reader = new FileReader();
      reader.onload = () => {
        try {
          const imported = JSON.parse(reader.result);
          state = { ...state, ...imported };
          pushStateToServer({ ...state, replaceAll: true }, true);
          renderAll();
          modal.classList.add('hidden');
          showToast('✅ 学习备份导入成功并已同步！');
        } catch (e) {
          showToast('❌ JSON 文件格式有误');
        }
      };
      reader.readAsText(file);
    });
  }

  // ==================== MASTER RENDER & GLOBAL EVENTS ====================
  function renderMainStage() {
    if (appView === 'roadmap') renderRoadmapView();
    else if (appView === 'reader') renderReaderView();
    else if (appView === 'videos') renderVideosView();
    else if (appView === 'kanban') renderKanbanView();
    else if (appView === 'labs') renderLabsView();
    else if (appView === 'launch') renderLaunchView();
    else if (appView === 'resources') renderResourcesView();
  }

  function renderAll() {
    saveLocalVideos();
    updateSidebarProgress();
    renderSidebarTree();
    renderMainStage();
  }

  function closeMobileSidebar() {
    document.getElementById('sidebar').classList.remove('mobile-open');
    document.getElementById('sidebar-backdrop').classList.remove('show');
  }

  // Topbar & Navigation bindings
  document.querySelectorAll('.nav-tab, .m-tab').forEach(btn => {
    btn.addEventListener('click', () => switchView(btn.getAttribute('data-view')));
  });

  document.getElementById('brand-home').addEventListener('click', () => switchView('roadmap'));

  document.getElementById('btn-toggle-sidebar').addEventListener('click', () => {
    const sb = document.getElementById('sidebar');
    if (window.innerWidth <= 1080) {
      const open = sb.classList.toggle('mobile-open');
      document.getElementById('sidebar-backdrop').classList.toggle('show', open);
    } else {
      sb.classList.toggle('collapsed');
    }
  });
  document.getElementById('sidebar-backdrop').addEventListener('click', closeMobileSidebar);

  document.querySelectorAll('[data-sfilter]').forEach(chip => {
    chip.addEventListener('click', () => {
      sidebarFilter = chip.getAttribute('data-sfilter');
      document.querySelectorAll('[data-sfilter]').forEach(c =>
        c.classList.toggle('active', c.getAttribute('data-sfilter') === sidebarFilter)
      );
      renderSidebarTree();
    });
  });

  // Theme Toggle
  const savedTheme = localStorage.getItem('amz_solo_theme') || 'light';
  if (savedTheme === 'dark') document.documentElement.setAttribute('data-theme', 'dark');
  document.getElementById('btn-toggle-theme').addEventListener('click', () => {
    const isDark = document.documentElement.getAttribute('data-theme') === 'dark';
    if (isDark) {
      document.documentElement.removeAttribute('data-theme');
      localStorage.setItem('amz_solo_theme', 'light');
    } else {
      document.documentElement.setAttribute('data-theme', 'dark');
      localStorage.setItem('amz_solo_theme', 'dark');
    }
  });

  // Search Modal bindings
  document.getElementById('btn-open-search').addEventListener('click', openSearchModal);
  document.getElementById('btn-close-search').addEventListener('click', () =>
    document.getElementById('search-modal').classList.add('hidden')
  );
  document.getElementById('global-search-input').addEventListener('input', e => runGlobalSearch(e.target.value));
  document.querySelectorAll('#search-quick-tags .q-tag').forEach(tag => {
    tag.addEventListener('click', () => {
      const inp = document.getElementById('global-search-input');
      inp.value = tag.textContent;
      runGlobalSearch(inp.value);
    });
  });

  // Sync & Video Add/Detail Modal bindings
  document.getElementById('btn-quick-add-video').addEventListener('click', () => openVideoAddModal('link'));
  document.getElementById('btn-close-video-add').addEventListener('click', () =>
    document.getElementById('video-add-modal').classList.add('hidden')
  );
  document.getElementById('btn-open-sync').addEventListener('click', openSyncModal);
  document.getElementById('btn-close-sync').addEventListener('click', () =>
    document.getElementById('sync-modal').classList.add('hidden')
  );

  // Close modals on backdrop click or ESC
  ['search-modal', 'sync-modal', 'video-add-modal', 'video-detail-modal'].forEach(id => {
    const el = document.getElementById(id);
    el.addEventListener('click', e => {
      if (e.target === el) el.classList.add('hidden');
    });
  });
  document.addEventListener('keydown', e => {
    if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'k') {
      e.preventDefault();
      openSearchModal();
    } else if (e.key === 'Escape') {
      document.getElementById('search-modal').classList.add('hidden');
      document.getElementById('sync-modal').classList.add('hidden');
      document.getElementById('video-add-modal').classList.add('hidden');
      document.getElementById('video-detail-modal').classList.add('hidden');
    }
  });

  initServerConnection();
})();
