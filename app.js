/* ==========================================================================
   Roshan Barik — Class 10 History & Political Science Multi-Chapter MCQ Engine
   Supports 24 History & Political Science lessons (684 verified MCQs) + separate chapter sites
   Sends every chapter result to Google Sheets (separate tab per chapter).
   ========================================================================== */

(function () {
  "use strict";

  const CFG = window.PORTAL_CONFIG;
  const CHAPTERS = Array.isArray(window.HIST_POL_CHAPTERS) ? window.HIST_POL_CHAPTERS : [];
  const LETTERS = CFG.OPTION_LABELS || ["କ", "ଖ", "ଗ", "ଘ"];
  const RING_CIRCUMFERENCE = 2 * Math.PI * 52; // 326.73

  const state = {
    hubCategory: "all",
    hubSearch: "",
    activeChapter: null,
    student: { name: "", school: "", district: "" },
    questions: [],
    answers: {},
    flagged: {},
    currentIndex: 0,
    startedAt: null,
    remainingSeconds: 0,
    timerId: null,
    subscribeClicked: false,
    subscribeCountdownId: null,
    lastResultPayload: null,
    currentFilter: "all",
    toastTimerId: null
  };

  const $ = (id) => document.getElementById(id);

  function escapeHtml(str) {
    return String(str ?? "")
      .replace(/&/g, "&amp;")
      .replace(/</g, "&lt;")
      .replace(/>/g, "&gt;")
      .replace(/"/g, "&quot;")
      .replace(/'/g, "&#39;");
  }

  function safeStorageGet(key) {
    try {
      const raw = localStorage.getItem(key);
      return raw ? JSON.parse(raw) : null;
    } catch {
      return null;
    }
  }

  function safeStorageSet(key, val) {
    try {
      localStorage.setItem(key, JSON.stringify(val));
    } catch {
      // Ignore quota/private mode errors
    }
  }

  function safeStorageRemove(key) {
    try {
      localStorage.removeItem(key);
    } catch {
      // Ignore
    }
  }

  function draftKey(chapterId) {
    return `${CFG.STORAGE_KEY_DRAFT_PREFIX}${chapterId}`;
  }

  function historyKey(chapterId) {
    return `${CFG.STORAGE_KEY_HISTORY_PREFIX}${chapterId}`;
  }

  function showToast(msg) {
    const el = $("toast");
    if (!el) return;
    el.textContent = msg;
    el.classList.add("show");
    clearTimeout(state.toastTimerId);
    state.toastTimerId = setTimeout(() => el.classList.remove("show"), 2600);
  }

  function formatTimeMMSS(totalSeconds) {
    const secs = Math.max(0, Math.floor(totalSeconds));
    const m = Math.floor(secs / 60);
    const s = secs % 60;
    return `${String(m).padStart(2, "0")}:${String(s).padStart(2, "0")}`;
  }

  function formatDurationHuman(totalSeconds) {
    const secs = Math.max(1, Math.floor(totalSeconds));
    const m = Math.floor(secs / 60);
    const s = secs % 60;
    if (m === 0) return `${s}s`;
    return `${m}m ${String(s).padStart(2, "0")}s`;
  }

  function shuffleArray(arr) {
    const copy = arr.slice();
    for (let i = copy.length - 1; i > 0; i--) {
      const j = Math.floor(Math.random() * (i + 1));
      [copy[i], copy[j]] = [copy[j], copy[i]];
    }
    return copy;
  }

  function prepareQuestions(chapter) {
    let list = chapter.questions.map((q) => {
      if (!CFG.SHUFFLE_OPTIONS) {
        return {
          id: q.id,
          question: q.question,
          options: q.options.slice(),
          answerIndex: q.answerIndex,
          verified: q.verified,
          fixedFromSource: q.fixedFromSource,
          sourceAnswer: q.sourceAnswer,
          answerChangedFromSource: q.answerChangedFromSource,
          verificationNote: q.verificationNote || ""
        };
      }
      const indexed = q.options.map((text, idx) => ({
        text,
        isCorrect: idx === q.answerIndex
      }));
      const shuffled = shuffleArray(indexed);
      return {
        id: q.id,
        question: q.question,
        options: shuffled.map((item) => item.text),
        answerIndex: shuffled.findIndex((item) => item.isCorrect),
        verified: q.verified,
        fixedFromSource: q.fixedFromSource,
        sourceAnswer: q.sourceAnswer,
        answerChangedFromSource: q.answerChangedFromSource,
        verificationNote: q.verificationNote || ""
      };
    });

    if (CFG.SHUFFLE_QUESTIONS) {
      list = shuffleArray(list);
    }
    return list;
  }

  function generateAttemptId() {
    const d = new Date();
    const datePart =
      String(d.getFullYear()).slice(-2) +
      String(d.getMonth() + 1).padStart(2, "0") +
      String(d.getDate()).padStart(2, "0");
    const rand = Math.random().toString(36).slice(2, 7).toUpperCase();
    return `RB-HP-${datePart}-${rand}`;
  }

  function computeGrade(pct) {
    if (pct >= 90) return { code: "A1", label: "Outstanding" };
    if (pct >= 80) return { code: "A2", label: "Excellent" };
    if (pct >= 70) return { code: "B1", label: "Very Good" };
    if (pct >= 60) return { code: "B2", label: "Good" };
    if (pct >= 50) return { code: "C", label: "Above Average" };
    if (pct >= 33) return { code: "D", label: "Passed" };
    return { code: "F", label: "Needs Practice" };
  }

  function chapterShareUrl(chapterId) {
    const ch = CHAPTERS.find((c) => c.id === chapterId);
    if (ch && CFG.SITE_BASE_URL) {
      return `${CFG.SITE_BASE_URL}/chapters/${encodeURIComponent(chapterId)}/`;
    }
    const base = window.location.origin + window.location.pathname;
    return `${base}?chapter=${encodeURIComponent(chapterId)}`;
  }

  function updateUrlParam(chapterId) {
    if (window.SINGLE_CHAPTER_ID) return;
    try {
      const url = new URL(window.location.href);
      if (chapterId) {
        url.searchParams.set("chapter", chapterId);
      } else {
        url.searchParams.delete("chapter");
      }
      window.history.replaceState({}, "", url.toString());
    } catch {
      // Ignore file:// URL restrictions
    }
  }

  // ==========================================================================
  // View Navigation
  // ==========================================================================

  function showView(name) {
    const map = {
      hub: { el: $("view-hub"), step: 0 },
      register: { el: $("view-register"), step: 1 },
      subscribe: { el: $("view-subscribe"), step: 2 },
      exam: { el: $("view-exam"), step: 3 },
      result: { el: $("view-result"), step: 4 }
    };

    Object.entries(map).forEach(([key, cfg]) => {
      cfg.el.classList.toggle("hidden", key !== name);
    });

    const step = map[name].step;
    $("step-track").classList.toggle("hidden", step === 0);
    $("header-chapters-btn").classList.toggle("hidden", name === "hub" || name === "exam");

    if (step > 0) {
      for (let i = 1; i <= 4; i++) {
        const pill = $(`step-${i}`);
        pill.classList.toggle("active", i === step);
        pill.classList.toggle("done", i < step);
      }
    }

    window.scrollTo({ top: 0, behavior: "smooth" });
  }

  // ==========================================================================
  // Initialization
  // ==========================================================================

  function hydrateGlobalBranding() {
    const totalMcqs = CHAPTERS.reduce((sum, ch) => sum + ch.questionCount, 0);
    $("header-brand-name").textContent = CFG.BRAND_NAME;
    $("header-yt-link").href = CFG.CHANNEL_SUBSCRIBE_URL;
    $("hub-ch-count").textContent = `${CHAPTERS.length} Chapters`;
    $("hub-mcq-count").textContent = `${totalMcqs} MCQs`;
    $("sub-channel-handle").textContent = CFG.CHANNEL_HANDLE;
    $("sub-channel-name").textContent = CFG.BRAND_NAME;
    $("sub-channel-handle-2").textContent = `${CFG.CHANNEL_HANDLE} · Class 10 History & Political Science`;
    $("btn-youtube-subscribe").href = CFG.CHANNEL_SUBSCRIBE_URL;
    $("print-channel-url").textContent = CFG.CHANNEL_URL;
    $("footer-channel-link").href = CFG.CHANNEL_SUBSCRIBE_URL;
    $("footer-copy").textContent = `© ${new Date().getFullYear()} ${CFG.BRAND_NAME} · Free Class 10 History & Political Science Practice Tests`;

    // Populate all 30 Odisha districts
    const select = $("district-name");
    CFG.ODISHA_DISTRICTS.forEach((dist) => {
      const opt = document.createElement("option");
      opt.value = dist;
      opt.textContent = dist;
      select.appendChild(opt);
    });

    // Prefill saved student profile
    const savedProfile = safeStorageGet(CFG.STORAGE_KEY_STUDENT);
    if (savedProfile) {
      if (savedProfile.name) $("student-name").value = savedProfile.name;
      if (savedProfile.school) $("school-name").value = savedProfile.school;
      if (savedProfile.district) $("district-name").value = savedProfile.district;
    }

    // Update category filter counts dynamically
    const counts = { all: CHAPTERS.length, history: 0, "political-science": 0 };
    CHAPTERS.forEach((ch) => {
      if (counts[ch.categoryKey] !== undefined) counts[ch.categoryKey] += 1;
    });
    const labels = {
      all: `ସମସ୍ତ (${counts.all})`,
      history: `ଇତିହାସ (${counts.history})`,
      "political-science": `ରାଜନୀତି ବିଜ୍ଞାନ (${counts["political-science"]})`
    };
    document.querySelectorAll("#hub-filters .filter-pill").forEach((btn) => {
      const cat = btn.dataset.cat;
      if (labels[cat]) btn.textContent = labels[cat];
    });
  }

  // ==========================================================================
  // View 0: Hub Rendering
  // ==========================================================================

  function renderHub() {
    const grid = $("chapter-grid");
    const empty = $("hub-empty");
    const query = state.hubSearch.trim().toLowerCase();

    const filtered = CHAPTERS.filter((ch) => {
      if (state.hubCategory !== "all" && ch.categoryKey !== state.hubCategory) return false;
      if (!query) return true;
      return (
        ch.titleOdia.toLowerCase().includes(query) ||
        ch.titleEn.toLowerCase().includes(query) ||
        ch.authorOdia.toLowerCase().includes(query) ||
        ch.categoryOdia.toLowerCase().includes(query)
      );
    });

    grid.innerHTML = "";
    empty.classList.toggle("hidden", filtered.length > 0);

    filtered.forEach((ch) => {
      const history = safeStorageGet(historyKey(ch.id)) || [];
      const best = history.reduce((m, r) => (r.percentage > m ? r.percentage : m), -1);
      const card = document.createElement("article");
      card.className = "card chapter-card";
      card.innerHTML = `
        <div class="chapter-card-top">
          <span class="cat-badge cat-${escapeHtml(ch.categoryKey)}">${escapeHtml(ch.categoryOdia)}</span>
          <span class="ch-count-badge">${ch.questionCount} MCQs</span>
        </div>
        <h2 class="chapter-card-title">${escapeHtml(ch.titleOdia)}</h2>
        <div class="chapter-card-en">${escapeHtml(ch.titleEn)}</div>
        <div class="chapter-card-author">${escapeHtml(ch.authorOdia)}</div>
        ${
          best >= 0
            ? `<div class="ch-best-score">Best score: <strong>${best}%</strong></div>`
            : ""
        }
        <div class="ch-meta-stats">✓ Verified${ch.stats && ch.stats.answerChangedFromSource ? ` · ${ch.stats.answerChangedFromSource} answers fixed` : ""}${ch.stats && ch.stats.answerFilledFromTextbook ? ` · ${ch.stats.answerFilledFromTextbook} keys solved` : ""}${ch.stats && ch.stats.authoredFromTextbook ? ` · ${ch.stats.authoredFromTextbook} textbook MCQs` : ""}</div>
        <div class="chapter-card-actions">
          <a class="btn btn-primary btn-sm" href="${escapeHtml(ch.chapterPath)}">
            Open Test →
          </a>
          <a
            class="btn btn-secondary btn-sm"
            href="${escapeHtml(ch.chapterPath)}questions.json"
            target="_blank"
            rel="noopener noreferrer"
            aria-label="Open JSON for ${escapeHtml(ch.titleEn)}"
          >
            JSON
          </a>
          <button
            type="button"
            class="btn btn-ghost btn-sm ch-copy-btn"
            data-copy-id="${escapeHtml(ch.id)}"
            title="Copy separate chapter site link"
            aria-label="Copy link for ${escapeHtml(ch.titleEn)}"
          >
            Link
          </button>
        </div>
      `;
      grid.appendChild(card);
    });

    grid.querySelectorAll(".ch-start-btn").forEach((btn) => {
      btn.addEventListener("click", () => openChapter(btn.dataset.chapterId));
    });

    grid.querySelectorAll(".ch-copy-btn").forEach((btn) => {
      btn.addEventListener("click", () => copyDirectLink(btn.dataset.copyId));
    });
  }

  async function copyDirectLink(chapterId) {
    const url = chapterShareUrl(chapterId);
    try {
      await navigator.clipboard.writeText(url);
      showToast("Direct chapter link copied!");
    } catch {
      window.prompt("Copy this direct chapter link:", url);
    }
  }

  function openHub() {
    stopTimer();
    clearInterval(state.subscribeCountdownId);
    state.activeChapter = null;
    updateUrlParam(null);
    document.title = `Class 10 History & Political Science — All ${CHAPTERS.length} Lessons MCQ Tests | ${CFG.BRAND_NAME}`;
    $("header-chapter-sub").textContent = `Class 10 History & Political Science · ${CHAPTERS.length} Lessons`;
    renderHub();
    showView("hub");
  }

  function openChapter(chapterId) {
    const ch = CHAPTERS.find((c) => c.id === chapterId);
    if (!ch) {
      openHub();
      return;
    }

    stopTimer();
    clearInterval(state.subscribeCountdownId);
    state.activeChapter = ch;
    state.subscribeClicked = false;
    $("chk-subscribed").checked = false;
    $("btn-start-exam").disabled = true;
    $("sub-status-msg").textContent = "";

    updateUrlParam(ch.id);

    document.title = `${ch.titleOdia} (${ch.titleEn}) — MCQ Test | ${CFG.BRAND_NAME}`;
    $("header-chapter-sub").textContent = `${ch.categoryOdia} · ${ch.titleOdia}`;

    $("hero-eyebrow").textContent = `${CFG.BOARD_LABEL} · ${ch.categoryOdia} · ${ch.chapterLabelOdia}`;
    $("hero-title").textContent = ch.titleOdia;
    $("hero-subtitle").textContent = `${ch.titleEn} · ${ch.questionCount} Verified MCQs`;
    $("meta-q-count").textContent = `${ch.questionCount} MCQs`;
    $("meta-timer").textContent = `${ch.timerMinutes} Minutes`;

    $("exam-chapter-title").textContent = `${ch.titleOdia} · ${ch.titleEn}`;

    $("print-brand-line").textContent = `${CFG.BRAND_NAME} · Class 10 History & Political Science Scorecard`;
    $("res-chapter-eyebrow").textContent = `${ch.categoryOdia} · ${ch.chapterLabelOdia} · ${ch.titleEn}`;
    $("res-chapter-title").textContent = ch.titleOdia;

    const shareUrl = chapterShareUrl(ch.id);
    const hasVideo = Boolean(ch.youtubeVideoId);
    $("res-video-title").textContent = ch.youtubeTitle;
    $("video-thumb-link").href = hasVideo ? ch.youtubeUrl : CFG.CHANNEL_URL;
    $("btn-watch-video").href = hasVideo ? ch.youtubeUrl : CFG.CHANNEL_URL;
    $("btn-watch-video").textContent = hasVideo ? "Watch Video on YouTube →" : "Visit YouTube Channel →";
    $("btn-result-subscribe").href = CFG.CHANNEL_SUBSCRIBE_URL;
    $("btn-result-subscribe").textContent = `Subscribe ${CFG.CHANNEL_HANDLE}`;
    if (hasVideo) {
      $("video-card").classList.remove("no-thumb");
      $("video-thumb-link").classList.remove("no-thumb");
      $("video-thumb-img").src = `https://i.ytimg.com/vi/${encodeURIComponent(ch.youtubeVideoId)}/hqdefault.jpg`;
    } else {
      $("video-card").classList.add("no-thumb");
      $("video-thumb-link").classList.add("no-thumb");
    }

    const qrTarget = hasVideo ? ch.youtubeUrl : shareUrl;
    $("print-video-url").textContent = qrTarget;
    $("print-qr-img").style.display = "";
    $("print-qr-img").src = `https://api.qrserver.com/v1/create-qr-code/?size=140x140&data=${encodeURIComponent(qrTarget)}`;

    const draft = safeStorageGet(draftKey(ch.id));
    const hasValidDraft =
      draft && draft.student && Array.isArray(draft.questions) && draft.questions.length === ch.questionCount;
    $("resume-banner").classList.toggle("hidden", !hasValidDraft);

    showView("register");
  }

  // ==========================================================================
  // View 1: Registration Validation
  // ==========================================================================

  function validateRegistration() {
    const nameEl = $("student-name");
    const schoolEl = $("school-name");
    const distEl = $("district-name");

    const name = nameEl.value.trim();
    const school = schoolEl.value.trim();
    const district = distEl.value.trim();
    let valid = true;

    if (name.length < 2) {
      $("err-name").textContent = "Please enter your full name.";
      nameEl.classList.add("is-invalid");
      valid = false;
    } else {
      $("err-name").textContent = "";
      nameEl.classList.remove("is-invalid");
    }

    if (school.length < 2) {
      $("err-school").textContent = "Please enter your school name.";
      schoolEl.classList.add("is-invalid");
      valid = false;
    } else {
      $("err-school").textContent = "";
      schoolEl.classList.remove("is-invalid");
    }

    if (!district) {
      $("err-district").textContent = "Please select your district.";
      distEl.classList.add("is-invalid");
      valid = false;
    } else {
      $("err-district").textContent = "";
      distEl.classList.remove("is-invalid");
    }

    return valid ? { name, school, district } : null;
  }

  // ==========================================================================
  // View 2: YouTube Subscribe Soft Gate
  // ==========================================================================

  function openSubscribeStep() {
    const s = state.student;
    $("sub-student-summary").innerHTML =
      `<strong>${escapeHtml(s.name)}</strong> · ${escapeHtml(s.school)} · <strong>${escapeHtml(s.district)}</strong>`;
    showView("subscribe");
  }

  function handleSubscribeClick() {
    if (state.subscribeClicked) return;
    state.subscribeClicked = true;
    let left = Number(CFG.SUBSCRIBE_UNLOCK_SECONDS) || 4;
    const msgEl = $("sub-status-msg");
    msgEl.textContent = `Thank you! You can start in ${left}s…`;

    clearInterval(state.subscribeCountdownId);
    state.subscribeCountdownId = setInterval(() => {
      left -= 1;
      if (left <= 0) {
        clearInterval(state.subscribeCountdownId);
        $("chk-subscribed").checked = true;
        $("btn-start-exam").disabled = false;
        msgEl.textContent = "Ready! Click Start MCQ Exam below.";
      } else {
        msgEl.textContent = `Thank you! You can start in ${left}s…`;
      }
    }, 1000);
  }

  // ==========================================================================
  // View 3: Exam Engine
  // ==========================================================================

  function saveDraft() {
    if (!state.activeChapter) return;
    safeStorageSet(draftKey(state.activeChapter.id), {
      student: state.student,
      questions: state.questions,
      answers: state.answers,
      flagged: state.flagged,
      currentIndex: state.currentIndex,
      startedAt: state.startedAt,
      remainingSeconds: state.remainingSeconds
    });
  }

  function startNewExam() {
    const ch = state.activeChapter;
    if (!ch) return;
    state.questions = prepareQuestions(ch);
    state.answers = {};
    state.flagged = {};
    state.currentIndex = 0;
    state.startedAt = new Date().toISOString();
    state.remainingSeconds = ch.timerMinutes * 60;
    saveDraft();
    renderPalette();
    renderCurrentQuestion();
    startTimer();
    showView("exam");
  }

  function resumeDraftExam() {
    const ch = state.activeChapter;
    if (!ch) return;
    const draft = safeStorageGet(draftKey(ch.id));
    if (!draft) return;
    state.student = draft.student;
    state.questions = draft.questions;
    state.answers = draft.answers || {};
    state.flagged = draft.flagged || {};
    state.currentIndex = Math.min(Math.max(0, draft.currentIndex || 0), state.questions.length - 1);
    state.startedAt = draft.startedAt || new Date().toISOString();
    state.remainingSeconds = Math.max(10, Number(draft.remainingSeconds) || ch.timerMinutes * 60);
    renderPalette();
    renderCurrentQuestion();
    startTimer();
    showView("exam");
    showToast("Resumed your saved attempt.");
  }

  function stopTimer() {
    clearInterval(state.timerId);
    state.timerId = null;
  }

  function updateTimerUI() {
    $("timer-display").textContent = formatTimeMMSS(state.remainingSeconds);
    const badge = $("timer-badge");
    badge.classList.remove("warning", "danger");
    if (state.remainingSeconds <= 60) badge.classList.add("danger");
    else if (state.remainingSeconds <= 300) badge.classList.add("warning");
  }

  function startTimer() {
    stopTimer();
    updateTimerUI();
    state.timerId = setInterval(() => {
      state.remainingSeconds -= 1;
      updateTimerUI();
      if (state.remainingSeconds % 5 === 0) saveDraft();
      if (state.remainingSeconds <= 0) {
        stopTimer();
        showToast("Time is up! Submitting your test…");
        finalizeExam();
      }
    }, 1000);
  }

  function countAnswered() {
    return Object.keys(state.answers).length;
  }

  function countFlagged() {
    return Object.values(state.flagged).filter(Boolean).length;
  }

  function renderPalette() {
    const grid = $("palette-grid");
    grid.innerHTML = "";
    state.questions.forEach((q, idx) => {
      const btn = document.createElement("button");
      btn.type = "button";
      btn.className = "pal-btn";
      btn.textContent = String(idx + 1);
      btn.setAttribute("aria-label", `Go to question ${idx + 1}`);
      if (state.answers[q.id] !== undefined) btn.classList.add("answered");
      if (state.flagged[q.id]) btn.classList.add("flagged");
      if (idx === state.currentIndex) btn.classList.add("current");
      btn.addEventListener("click", () => {
        state.currentIndex = idx;
        renderCurrentQuestion();
        saveDraft();
      });
      grid.appendChild(btn);
    });
  }

  function updateHudProgress() {
    const total = state.questions.length;
    const answered = countAnswered();
    const pct = total ? Math.round((answered / total) * 100) : 0;
    $("exam-progress-text").textContent =
      `Question ${state.currentIndex + 1} of ${total} · ${answered} answered`;
    $("progress-fill").style.width = `${pct}%`;
    $("progress-bar-wrap").setAttribute("aria-valuenow", String(pct));
  }

  function renderCurrentQuestion() {
    const q = state.questions[state.currentIndex];
    const total = state.questions.length;
    const selected = state.answers[q.id];
    const isFlagged = Boolean(state.flagged[q.id]);

    $("q-number-badge").textContent = `Q${state.currentIndex + 1} / ${total}`;
    $("question-text").textContent = q.question;

    const flagBtn = $("btn-flag-question");
    flagBtn.classList.toggle("flagged", isFlagged);
    flagBtn.setAttribute("aria-pressed", String(isFlagged));
    $("flag-btn-label").textContent = isFlagged ? "Flagged" : "Mark for review";

    const list = $("options-list");
    list.innerHTML = "";
    q.options.forEach((optText, idx) => {
      const btn = document.createElement("button");
      btn.type = "button";
      btn.className = "option-btn" + (selected === idx ? " selected" : "");
      btn.setAttribute("role", "radio");
      btn.setAttribute("aria-checked", String(selected === idx));
      btn.innerHTML = `
        <span class="option-letter">${LETTERS[idx]}</span>
        <span class="option-label">${escapeHtml(optText)}</span>
      `;
      btn.addEventListener("click", () => selectOption(idx));
      list.appendChild(btn);
    });

    $("btn-prev-q").disabled = state.currentIndex === 0;
    $("btn-clear-q").disabled = selected === undefined;

    const isLast = state.currentIndex === total - 1;
    $("btn-next-q").classList.toggle("hidden", isLast);
    $("btn-submit-exam").classList.toggle("hidden", !isLast);

    const palButtons = $("palette-grid").children;
    for (let i = 0; i < palButtons.length; i++) {
      const pq = state.questions[i];
      palButtons[i].classList.toggle("answered", state.answers[pq.id] !== undefined);
      palButtons[i].classList.toggle("flagged", Boolean(state.flagged[pq.id]));
      palButtons[i].classList.toggle("current", i === state.currentIndex);
    }

    updateHudProgress();
  }

  function selectOption(optIndex) {
    const q = state.questions[state.currentIndex];
    state.answers[q.id] = optIndex;
    saveDraft();
    renderCurrentQuestion();
  }

  function clearCurrentOption() {
    const q = state.questions[state.currentIndex];
    if (state.answers[q.id] === undefined) return;
    delete state.answers[q.id];
    saveDraft();
    renderCurrentQuestion();
  }

  function toggleCurrentFlag() {
    const q = state.questions[state.currentIndex];
    if (state.flagged[q.id]) delete state.flagged[q.id];
    else state.flagged[q.id] = true;
    saveDraft();
    renderCurrentQuestion();
  }

  function openSubmitModal() {
    const total = state.questions.length;
    const answered = countAnswered();
    $("mod-answered").textContent = String(answered);
    $("mod-unanswered").textContent = String(total - answered);
    $("mod-flagged").textContent = String(countFlagged());
    $("submit-modal").classList.remove("hidden");
  }

  function closeSubmitModal() {
    $("submit-modal").classList.add("hidden");
  }

  // ==========================================================================
  // View 4: Scoring, Google Sheets Delivery, Print & Review
  // ==========================================================================

  function finalizeExam() {
    const ch = state.activeChapter;
    if (!ch) return;

    closeSubmitModal();
    stopTimer();
    safeStorageRemove(draftKey(ch.id));
    $("resume-banner").classList.add("hidden");

    const total = state.questions.length;
    let correct = 0;
    let wrong = 0;
    let skipped = 0;
    const answerSummary = {};

    state.questions.forEach((q) => {
      const sel = state.answers[q.id];
      if (sel === undefined) {
        skipped += 1;
        answerSummary[q.id] = null;
      } else if (sel === q.answerIndex) {
        correct += 1;
        answerSummary[q.id] = LETTERS[sel];
      } else {
        wrong += 1;
        answerSummary[q.id] = LETTERS[sel];
      }
    });

    const percentage = total ? Math.round((correct / total) * 100) : 0;
    const grade = computeGrade(percentage);
    const passed = percentage >= CFG.PASS_PERCENTAGE;
    const durationSeconds = Math.max(1, ch.timerMinutes * 60 - Math.max(0, state.remainingSeconds));
    const now = new Date();
    const attemptId = generateAttemptId();

    const payload = {
      attemptId,
      submittedAt: now.toISOString(),
      submittedLocal: now.toLocaleString("en-IN", {
        day: "2-digit",
        month: "short",
        year: "numeric",
        hour: "2-digit",
        minute: "2-digit"
      }),
      sheetTab: ch.sheetTab,
      subject: CFG.SUBJECT,
      chapter: `${ch.titleOdia} (${ch.titleEn})`,
      name: state.student.name,
      school: state.student.school,
      district: state.student.district,
      score: correct,
      total,
      percentage,
      grade: grade.code,
      gradeLabel: grade.label,
      passed,
      correct,
      wrong,
      unanswered: skipped,
      durationSeconds,
      timeTaken: formatDurationHuman(durationSeconds),
      answers: answerSummary
    };

    state.lastResultPayload = payload;
    state.currentFilter = "all";

    const hist = safeStorageGet(historyKey(ch.id)) || [];
    hist.unshift(payload);
    safeStorageSet(historyKey(ch.id), hist.slice(0, 20));

    renderResults(payload, ch);
    showView("result");
    sendResultToGoogleSheets(payload);
  }

  function renderResults(p, ch) {
    $("res-student-name").textContent = p.name;
    $("res-school-name").textContent = p.school;
    $("res-district-name").textContent = p.district;
    $("res-date").textContent = p.submittedLocal;
    $("res-time-taken").textContent = p.timeTaken;
    $("res-attempt-id").textContent = p.attemptId;

    $("res-score-ratio").textContent = `${p.score}/${p.total}`;
    $("res-score-pct").textContent = `${p.percentage}%`;
    $("res-grade-pill").textContent = `Grade ${p.grade} · ${p.gradeLabel}`;

    const headline =
      p.percentage >= 85
        ? `Brilliant work, ${p.name}! Keep shining for the board exam.`
        : p.percentage >= 60
          ? `Good effort, ${p.name}! Watch the video below to master the rest.`
          : `Keep practicing, ${p.name}! Watch the explanation video and try again.`;
    $("res-headline-msg").textContent = headline;

    $("stat-correct").textContent = String(p.correct);
    $("stat-wrong").textContent = String(p.wrong);
    $("stat-skipped").textContent = String(p.unanswered);
    const statusEl = $("stat-status");
    statusEl.textContent = p.passed ? "PASS" : "RETRY";
    statusEl.style.color = p.passed ? "var(--success)" : "var(--danger)";

    const ring = $("score-ring-fill");
    ring.style.strokeDashoffset = String(RING_CIRCUMFERENCE);
    requestAnimationFrame(() => {
      requestAnimationFrame(() => {
        ring.style.strokeDashoffset = String(RING_CIRCUMFERENCE * (1 - p.percentage / 100));
      });
    });

    const directLink = chapterShareUrl(ch.id);
    const waText = [
      `*${ch.titleOdia} (${ch.titleEn})* — Class 10 ${ch.categoryOdia} MCQ Result`,
      `Student: ${p.name}`,
      `School: ${p.school}`,
      `District: ${p.district}`,
      `Score: *${p.score}/${p.total} (${p.percentage}%)* · Grade ${p.grade}`,
      `Time Taken: ${p.timeTaken}`,
      ``,
      `Practice Test: ${directLink}`,
      `Take This Test: ${directLink}`
    ].join("\n");
    $("btn-share-whatsapp").href = `https://wa.me/?text=${encodeURIComponent(waText)}`;

    $("flt-all").textContent = `All (${p.total})`;
    $("flt-correct").textContent = `Correct (${p.correct})`;
    $("flt-wrong").textContent = `Wrong (${p.wrong})`;
    $("flt-skipped").textContent = `Skipped (${p.unanswered})`;

    document.querySelectorAll("#view-result .filter-pill").forEach((pill) => {
      pill.classList.toggle("active", pill.dataset.filter === "all");
    });

    renderReviewList("all");
  }

  function renderReviewList(filter) {
    state.currentFilter = filter;
    const container = $("review-list");
    container.innerHTML = "";

    const items = state.questions
      .map((q, idx) => {
        const sel = state.answers[q.id];
        const status = sel === undefined ? "skipped" : sel === q.answerIndex ? "correct" : "wrong";
        return { q, idx, sel, status };
      })
      .filter((item) => filter === "all" || item.status === filter);

    if (items.length === 0) {
      const empty = document.createElement("div");
      empty.className = "empty-review";
      empty.textContent = `No ${filter} questions in this attempt.`;
      container.appendChild(empty);
      return;
    }

    items.forEach(({ q, idx, sel, status }) => {
      const card = document.createElement("div");
      card.className = "review-item";
      const chipLabel = status === "correct" ? "Correct" : status === "wrong" ? "Wrong" : "Skipped";
      const yourAnsText = sel === undefined ? "Not answered" : `${LETTERS[sel]}. ${q.options[sel]}`;
      const rightAnsText = `${LETTERS[q.answerIndex]}. ${q.options[q.answerIndex]}`;

      let vBadge = '<span class="ver-badge ok">✓ Verified</span>';
      if (q.answerChangedFromSource) vBadge = `<span class="ver-badge fix">Answer Fixed (${escapeHtml(q.sourceAnswer)} → ${LETTERS[q.answerIndex]})</span>`;
      else if (q.sourceAnswer === "none") vBadge = '<span class="ver-badge fill">Solved from Textbook</span>';
      else if (q.sourceAnswer === "authored") vBadge = '<span class="ver-badge auth">Authored from Textbook</span>';
      const vNote = q.verificationNote
        ? `<div class="ver-note ${q.answerChangedFromSource ? "fix" : ""}"><strong>Verification Note:</strong> ${escapeHtml(q.verificationNote)}</div>`
        : "";

      card.innerHTML = `
        <div class="review-item-head">
          <h4 class="review-q">Q${idx + 1}. ${escapeHtml(q.question)} ${vBadge}</h4>
          <span class="status-chip ${status}">${chipLabel}</span>
        </div>
        <div class="review-answers">
          <div class="rev-line">
            <span class="rev-lbl">Your Answer:</span>
            <span class="rev-val ${status === "correct" ? "correct" : status === "wrong" ? "wrong" : ""}">${escapeHtml(yourAnsText)}</span>
          </div>
          ${
            status !== "correct"
              ? `<div class="rev-line">
                   <span class="rev-lbl">Right Answer:</span>
                   <span class="rev-val correct">${escapeHtml(rightAnsText)}</span>
                 </div>`
              : ""
          }
        </div>
        ${vNote}
      `;
      container.appendChild(card);
    });
  }

  async function sendResultToGoogleSheets(payload) {
    const banner = $("sync-banner");
    const icon = $("sync-icon");
    const msg = $("sync-message");
    const retryBtn = $("btn-retry-sync");

    banner.className = "sync-banner";
    retryBtn.classList.add("hidden");

    const url = (CFG.SHEETS_WEB_APP_URL || "").trim();
    if (!url) {
      icon.textContent = "ℹ";
      msg.textContent = "Add your Google Apps Script Web App URL in config.js to auto-save results.";
      return;
    }

    banner.classList.add("saving");
    icon.textContent = "⏳";
    msg.textContent = `Sending result to ${CFG.BRAND_NAME}…`;

    try {
      await fetch(url, {
        method: "POST",
        mode: "no-cors",
        headers: { "Content-Type": "text/plain;charset=utf-8" },
        body: JSON.stringify(payload)
      });
      banner.className = "sync-banner saved";
      icon.textContent = "✓";
      msg.textContent = `Result submitted to ${CFG.BRAND_NAME}'s Google Sheet successfully.`;
    } catch (err) {
      console.error("Google Sheets sync failed:", err);
      banner.className = "sync-banner error";
      icon.textContent = "!";
      msg.textContent = "Could not send result right now. Check internet or download your CSV copy.";
      retryBtn.classList.remove("hidden");
    }
  }

  function downloadResultCSV() {
    const p = state.lastResultPayload;
    const ch = state.activeChapter;
    if (!p || !ch) return;

    const headers = [
      "Attempt ID", "Submitted At", "Subject", "Chapter", "Student Name",
      "School Name", "District", "Score", "Total", "Percentage",
      "Grade", "Correct", "Wrong", "Unanswered", "Time Taken"
    ];
    const values = [
      p.attemptId, p.submittedLocal, p.subject, p.chapter, p.name,
      p.school, p.district, p.score, p.total, `${p.percentage}%`,
      p.grade, p.correct, p.wrong, p.unanswered, p.timeTaken
    ].map((v) => `"${String(v ?? "").replace(/"/g, '""')}"`);

    const csv = "\uFEFF" + headers.join(",") + "\n" + values.join(",") + "\n";
    const blob = new Blob([csv], { type: "text/csv;charset=utf-8;" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = `${p.attemptId}-${ch.id}.csv`;
    document.body.appendChild(a);
    a.click();
    a.remove();
    URL.revokeObjectURL(url);
    showToast("Scorecard CSV downloaded.");
  }

  // ==========================================================================
  // Events
  // ==========================================================================

  function bindEvents() {
    // Hub controls
    document.querySelectorAll("#hub-filters .filter-pill").forEach((pill) => {
      pill.addEventListener("click", () => {
        document.querySelectorAll("#hub-filters .filter-pill").forEach((p) => p.classList.remove("active"));
        pill.classList.add("active");
        state.hubCategory = pill.dataset.cat;
        renderHub();
      });
    });

    $("hub-search").addEventListener("input", (e) => {
      state.hubSearch = e.target.value;
      renderHub();
    });

    // Home / Back to Hub
    const goHome = (e) => {
      if (e) e.preventDefault();
      if (!$("view-exam").classList.contains("hidden")) {
        showToast("Finish & submit your test first.");
        return;
      }
      if (window.SINGLE_CHAPTER_ID) {
        window.location.href = window.HUB_URL || "../../";
        return;
      }
      openHub();
    };
    $("brand-home-link").addEventListener("click", goHome);
    $("header-chapters-btn").addEventListener("click", goHome);
    $("btn-back-to-hub").addEventListener("click", goHome);
    $("btn-result-all-chapters").addEventListener("click", goHome);
    $("footer-all-chapters").addEventListener("click", goHome);

    // Registration
    $("student-form").addEventListener("submit", (e) => {
      e.preventDefault();
      const student = validateRegistration();
      if (!student) return;
      state.student = student;
      safeStorageSet(CFG.STORAGE_KEY_STUDENT, student);
      openSubscribeStep();
    });

    ["student-name", "school-name", "district-name"].forEach((id) => {
      $(id).addEventListener("input", () => $(id).classList.remove("is-invalid"));
      $(id).addEventListener("change", () => $(id).classList.remove("is-invalid"));
    });

    $("btn-resume-exam").addEventListener("click", resumeDraftExam);
    $("btn-discard-draft").addEventListener("click", () => {
      if (!state.activeChapter) return;
      safeStorageRemove(draftKey(state.activeChapter.id));
      $("resume-banner").classList.add("hidden");
      showToast("Saved draft cleared.");
    });

    // Subscribe gate
    $("btn-youtube-subscribe").addEventListener("click", handleSubscribeClick);
    $("chk-subscribed").addEventListener("change", (e) => {
      $("btn-start-exam").disabled = !e.target.checked;
    });
    $("btn-back-to-register").addEventListener("click", () => showView("register"));
    $("btn-start-exam").addEventListener("click", () => {
      if (!$("chk-subscribed").checked) return;
      clearInterval(state.subscribeCountdownId);
      startNewExam();
    });

    // Exam nav
    $("btn-prev-q").addEventListener("click", () => {
      if (state.currentIndex > 0) {
        state.currentIndex -= 1;
        renderCurrentQuestion();
        saveDraft();
      }
    });
    $("btn-next-q").addEventListener("click", () => {
      if (state.currentIndex < state.questions.length - 1) {
        state.currentIndex += 1;
        renderCurrentQuestion();
        saveDraft();
      }
    });
    $("btn-clear-q").addEventListener("click", clearCurrentOption);
    $("btn-flag-question").addEventListener("click", toggleCurrentFlag);
    $("btn-submit-exam").addEventListener("click", openSubmitModal);
    $("btn-submit-palette").addEventListener("click", openSubmitModal);

    // Modal
    $("btn-cancel-submit").addEventListener("click", closeSubmitModal);
    $("btn-confirm-submit").addEventListener("click", finalizeExam);
    $("submit-modal").addEventListener("click", (e) => {
      if (e.target === $("submit-modal")) closeSubmitModal();
    });

    // Keyboard shortcuts
    document.addEventListener("keydown", (e) => {
      if ($("view-exam").classList.contains("hidden")) return;
      if (!$("submit-modal").classList.contains("hidden")) {
        if (e.key === "Escape") closeSubmitModal();
        return;
      }
      if (["INPUT", "SELECT", "TEXTAREA"].includes(document.activeElement?.tagName)) return;

      const key = e.key.toLowerCase();
      if (["1", "2", "3", "4"].includes(key)) {
        selectOption(Number(key) - 1);
      } else if (["a", "b", "c", "d"].includes(key)) {
        selectOption(["a", "b", "c", "d"].indexOf(key));
      } else if (e.key === "ArrowRight" && state.currentIndex < state.questions.length - 1) {
        state.currentIndex += 1;
        renderCurrentQuestion();
        saveDraft();
      } else if (e.key === "ArrowLeft" && state.currentIndex > 0) {
        state.currentIndex -= 1;
        renderCurrentQuestion();
        saveDraft();
      }
    });

    // Result actions
    $("btn-print-scorecard").addEventListener("click", () => {
      const prev = state.currentFilter;
      if (prev !== "all") renderReviewList("all");
      window.print();
      if (prev !== "all") renderReviewList(prev);
    });
    $("btn-download-csv").addEventListener("click", downloadResultCSV);
    $("btn-retry-sync").addEventListener("click", () => {
      if (state.lastResultPayload) sendResultToGoogleSheets(state.lastResultPayload);
    });
    $("btn-retake").addEventListener("click", startNewExam);

    document.querySelectorAll("#view-result .filter-pill").forEach((pill) => {
      pill.addEventListener("click", () => {
        document.querySelectorAll("#view-result .filter-pill").forEach((p) => p.classList.remove("active"));
        pill.classList.add("active");
        renderReviewList(pill.dataset.filter);
      });
    });

    window.addEventListener("beforeunload", (e) => {
      if (!$("view-exam").classList.contains("hidden")) {
        saveDraft();
        e.preventDefault();
        e.returnValue = "";
      }
    });
  }

  // Boot & check direct deep link (?chapter=<slug> or #<slug>)
  hydrateGlobalBranding();
  bindEvents();

  const params = new URLSearchParams(window.location.search);
  const requestedChapter = window.SINGLE_CHAPTER_ID || params.get("chapter") || window.location.hash.replace(/^#/, "");
  if (requestedChapter && CHAPTERS.some((c) => c.id === requestedChapter)) {
    openChapter(requestedChapter);
  } else {
    openHub();
  }
})();
