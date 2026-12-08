const REEL_SIZE = 244;

const state = {
  isGuest: false,
  categories: [],
  totalPairs: 0,
  nextId: 1,
  selectedCategory: "Todas",
  activeTab: "roulette",
  soundEnabled: true,
  isSpinning: false,
  currentWinner: null,
  confirmTrash: false,
  uploadFiles: { a: null, b: null },
  previewUrls: { a: null, b: null },
};

const els = {
  subtitle: document.getElementById("catalog-subtitle"),
  nextIdPill: document.getElementById("next-id-pill"),
  tabsBar: document.querySelector(".tabs"),
  subtitle: document.getElementById("catalog-subtitle"),
  nextIdPill: document.getElementById("next-id-pill"),
  btnSound: document.getElementById("btn-sound"),
  iconSoundOn: document.getElementById("icon-sound-on"),
  iconSoundOff: document.getElementById("icon-sound-off"),
  btnRefresh: document.getElementById("btn-refresh"),
  tabs: document.querySelectorAll(".tab-btn"),
  views: {
    roulette: document.getElementById("view-roulette"),
    upload: document.getElementById("view-upload"),
  },
  categoryPills: document.getElementById("category-pills"),
  shapeBtns: document.querySelectorAll(".seg-btn"),
  uploadShapeBtns: document.querySelectorAll(".upload-seg-btn"),
  uploadGrid: document.getElementById("upload-grid"),
  viewportA: document.getElementById("viewport-a"),
  viewportB: document.getElementById("viewport-b"),
  frameA: document.getElementById("viewport-a").parentElement,
  frameB: document.getElementById("viewport-b").parentElement,
  stripA: document.getElementById("strip-a"),
  stripB: document.getElementById("strip-b"),
  labelIdA: document.getElementById("label-id-a"),
  labelIdB: document.getElementById("label-id-b"),
  connector: document.getElementById("match-connector"),
  connectorZone: document.querySelector(".connector-zone"),
  matchBanner: document.getElementById("match-banner"),
  matchBadge: document.getElementById("match-badge"),
  matchDetails: document.getElementById("match-details"),
  btnSpin: document.getElementById("btn-spin"),
  btnSpinLabel: document.querySelector("#btn-spin .btn-label"),
  winnerActions: document.getElementById("winner-actions"),
  btnDownload: document.getElementById("btn-download"),
  btnTrash: document.getElementById("btn-trash"),
  btnTrashText: document.getElementById("btn-trash-text"),

  // Upload
  uploadCategory: document.getElementById("upload-category"),
  uploadNextPreview: document.getElementById("upload-next-preview"),
  autoIdA: document.querySelector(".auto-id-a"),
  autoIdB: document.querySelector(".auto-id-b"),
  autoIdATag: document.querySelector(".auto-id-a-tag"),
  autoIdBTag: document.querySelector(".auto-id-b-tag"),
  fileA: document.getElementById("file-a"),
  fileB: document.getElementById("file-b"),
  dropzoneA: document.getElementById("dropzone-a"),
  dropzoneB: document.getElementById("dropzone-b"),
  emptyA: document.getElementById("empty-a"),
  emptyB: document.getElementById("empty-b"),
  previewWrapA: document.getElementById("preview-wrap-a"),
  previewWrapB: document.getElementById("preview-wrap-b"),
  previewImgA: document.getElementById("preview-img-a"),
  previewImgB: document.getElementById("preview-img-b"),
  previewNameA: document.getElementById("preview-name-a"),
  previewNameB: document.getElementById("preview-name-b"),
  btnClearUpload: document.getElementById("btn-clear-upload"),
  btnUpload: document.getElementById("btn-upload"),
  toast: document.getElementById("toast"),
};

/* ---------- Motor de audio desbloqueado por gesto (Web Audio API) ---------- */

let audioCtx = null;
let tickTimers = [];

function unlockAudio() {
  try {
    if (!audioCtx) {
      const AudioContextClass = window.AudioContext || window.webkitAudioContext;
      if (AudioContextClass) {
        audioCtx = new AudioContextClass();
      }
    }
    if (audioCtx && audioCtx.state === "suspended") {
      audioCtx.resume().catch(() => {});
    }
  } catch (_) {}
  return audioCtx;
}

window.addEventListener("pointerdown", unlockAudio, { passive: true });
window.addEventListener("keydown", unlockAudio, { passive: true });

function playTone(freqStart, freqEnd, duration = 0.045, volume = 0.14, type = "triangle") {
  if (!state.soundEnabled) return;
  const ctx = unlockAudio();
  if (!ctx) return;

  const now = ctx.currentTime;
  const osc = ctx.createOscillator();
  const gain = ctx.createGain();

  osc.type = type;
  osc.frequency.setValueAtTime(freqStart, now);
  if (freqEnd && freqEnd !== freqStart) {
    osc.frequency.exponentialRampToValueAtTime(freqEnd, now + duration);
  }

  gain.gain.setValueAtTime(0.0001, now);
  gain.gain.linearRampToValueAtTime(volume, now + 0.006);
  gain.gain.exponentialRampToValueAtTime(0.0001, now + duration);

  osc.connect(gain);
  gain.connect(ctx.destination);
  osc.start(now);
  osc.stop(now + duration + 0.01);
}

function scheduleSpinTicks(totalMs) {
  clearSpinTicks();
  if (!state.soundEnabled) return;

  const steps = Math.max(12, Math.round(totalMs / 135));
  for (let i = 0; i < steps; i++) {
    const progress = i / steps;
    const delay = Math.round(Math.pow(progress, 1.75) * (totalMs - 120));
    const pitch = 520 - progress * 170;
    const id = setTimeout(() => {
      playTone(pitch, pitch * 0.55, 0.034, 0.11, "triangle");
    }, delay);
    tickTimers.push(id);
  }
}

function clearSpinTicks() {
  tickTimers.forEach((id) => clearTimeout(id));
  tickTimers = [];
}

function playLockChime(isFinal = false) {
  if (!state.soundEnabled) return;
  if (!isFinal) {
    playTone(587.33, 587.33, 0.16, 0.13, "sine"); // D5
  } else {
    playTone(587.33, 587.33, 0.24, 0.13, "sine"); // D5
    setTimeout(() => playTone(739.99, 739.99, 0.26, 0.14, "sine"), 80); // F#5
    setTimeout(() => playTone(880.0, 880.0, 0.36, 0.15, "sine"), 165);  // A5
  }
}

function playMissTone() {
  if (!state.soundEnabled) return;
  playTone(310, 260, 0.12, 0.12, "triangle");
  setTimeout(() => playTone(245, 195, 0.16, 0.12, "triangle"), 105);
}

/* ---------- UI Helpers ---------- */

const wait = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

let toastTimer = null;

function showToast(message, type = "info") {
  clearTimeout(toastTimer);
  els.toast.textContent = message;
  els.toast.className = `toast ${type}`;
  toastTimer = setTimeout(() => {
    els.toast.classList.add("hidden");
  }, 3400);
}

function getCategoryThemeKey(name) {
  const lower = (name || "").toLowerCase();
  if (lower.includes("otoño") || lower.includes("otono")) return "autumn";
  if (lower.includes("halloween")) return "halloween";
  if (lower.includes("navidad")) return "christmas";
  return "default";
}

function getCategoryPillClass(name) {
  const key = getCategoryThemeKey(name);
  return key === "default" ? "" : `theme-${key}`;
}

function applyAmbientTheme(categoryName) {
  document.body.dataset.theme = getCategoryThemeKey(categoryName);
}

function applyGuestMode(isGuest) {
  state.isGuest = Boolean(isGuest);
  if (els.tabsBar) els.tabsBar.classList.toggle("hidden", state.isGuest);
  els.nextIdPill.classList.toggle("hidden", state.isGuest);
  els.btnTrash.classList.toggle("hidden", state.isGuest);

  if (state.isGuest) {
    state.activeTab = "roulette";
    els.views.roulette.classList.add("active");
    els.views.upload.classList.remove("active");
  }
}

function applySummary(data) {
  applyGuestMode(data.is_guest);

  state.categories = data.categories || [];
  state.totalPairs = data.total_pairs || 0;
  state.nextId = data.next_id || 1;

  const labelConjuntos = state.totalPairs === 1 ? "conjunto disponible" : "conjuntos disponibles";
  els.subtitle.textContent = state.isGuest
    ? `${state.totalPairs} ${labelConjuntos}`
    : `${state.totalPairs} ${labelConjuntos} en Google Drive`;

  els.nextIdPill.textContent = `Próximo ID: ${state.nextId} y ${state.nextId}.1`;
  els.uploadNextPreview.textContent = `${state.nextId} y ${state.nextId}.1`;
  els.autoIdA.textContent = `${state.nextId}`;
  els.autoIdB.textContent = `${state.nextId}.1`;
  els.autoIdATag.textContent = `ID ${state.nextId}`;
  els.autoIdBTag.textContent = `ID ${state.nextId}.1`;

  renderCategoryFilters();
  if (!state.isGuest) {
    renderUploadCategories();
  }
}

function renderCategoryFilters() {
  els.categoryPills.innerHTML = "";
  const allItems = [
    { name: "Todas", count: state.totalPairs },
    ...state.categories,
  ];

  const exists = allItems.some((item) => item.name === state.selectedCategory);
  if (!exists) state.selectedCategory = "Todas";
  applyAmbientTheme(state.selectedCategory);

  allItems.forEach((cat) => {
    const btn = document.createElement("button");
    btn.type = "button";
    btn.className = `cat-pill ${getCategoryPillClass(cat.name)} ${
      state.selectedCategory === cat.name ? "active" : ""
    }`;
    btn.innerHTML = `<span>${cat.name}</span><span class="count">${cat.count}</span>`;
    btn.addEventListener("click", () => {
      if (state.isSpinning) return;
      state.selectedCategory = cat.name;
      applyAmbientTheme(cat.name);
      renderCategoryFilters();
      btn.blur();
    });
    els.categoryPills.appendChild(btn);
  });
}

function renderUploadCategories() {
  const prevValue = els.uploadCategory.value;
  els.uploadCategory.innerHTML = "";
  state.categories.forEach((cat) => {
    const opt = document.createElement("option");
    opt.value = cat.id;
    opt.textContent = cat.name;
    els.uploadCategory.appendChild(opt);
  });
  if (prevValue && state.categories.some((c) => c.id === prevValue)) {
    els.uploadCategory.value = prevValue;
  }
}

/* ---------- Ruleta con re-giro automático ---------- */

function setBannerState(mode, badgeText, detailsText) {
  els.matchBanner.classList.remove("is-matched", "is-missed");
  els.matchBadge.className = "pill";

  if (mode === "matched") {
    els.matchBanner.classList.add("is-matched");
    els.matchBadge.classList.add("pill-match");
  } else if (mode === "missed") {
    els.matchBanner.classList.add("is-missed");
    els.matchBadge.classList.add("pill-miss");
  } else if (mode === "spinning") {
    els.matchBadge.classList.add("pill-info");
  } else {
    els.matchBadge.classList.add("pill-neutral");
  }

  els.matchBadge.textContent = badgeText;
  els.matchDetails.textContent = detailsText;
}

function resetReelVisualState() {
  els.viewportA.classList.remove("matched", "missed", "spinning");
  els.viewportB.classList.remove("matched", "missed", "spinning");
  els.labelIdA.classList.remove("locked", "missed");
  els.labelIdB.classList.remove("locked", "missed");
  els.connector.classList.remove("matched", "missed", "spinning");
  els.connectorZone.classList.remove("matched", "missed");
}

function resetMatchUI() {
  state.confirmTrash = false;
  els.btnTrashText.textContent = "Marcar usado (Papelera)";
  resetReelVisualState();
  els.winnerActions.classList.add("hidden");
}

function buildReelSequence(pool, side, targetThumbUrl, totalSlots, startThumbUrl = null) {
  const sequence = [];
  const startIndex = startThumbUrl ? 1 : 0;
  if (startThumbUrl) {
    sequence.push(startThumbUrl);
  }

  for (let i = startIndex; i < totalSlots - 1; i++) {
    let pick = pool[Math.floor(Math.random() * pool.length)];
    // Evita repetir el resultado final justo antes de frenar si hay más de 1 par
    if (i === totalSlots - 2 && pool.length > 1 && pick[side].thumb_url === targetThumbUrl) {
      const others = pool.filter((p) => p[side].thumb_url !== targetThumbUrl);
      if (others.length) pick = others[Math.floor(Math.random() * others.length)];
    }
    sequence.push(pick[side].thumb_url);
  }
  sequence.push(targetThumbUrl);
  return sequence;
}

function populateStrip(stripEl, urls) {
  stripEl.innerHTML = "";
  const fragment = document.createDocumentFragment();
  urls.forEach((url) => {
    const item = document.createElement("div");
    item.className = "reel-item";
    const img = document.createElement("img");
    img.src = url;
    img.decoding = "async";
    item.appendChild(img);
    fragment.appendChild(item);
  });
  stripEl.appendChild(fragment);
}

function preloadImages(urls) {
  return Promise.all(
    urls.map(
      (src) =>
        new Promise((resolve) => {
          const img = new Image();
          img.onload = resolve;
          img.onerror = resolve;
          img.src = src;
        })
    )
  );
}

function getIdlePlaceholderHTML() {
  return `
    <div class="reel-placeholder">
      <svg width="28" height="28" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round">
        <rect x="3" y="3" width="18" height="18" rx="4"></rect>
        <circle cx="9" cy="9" r="2"></circle>
        <path d="m21 15-3.086-3.086a2 2 0 0 0-2.828 0L6 21"></path>
      </svg>
      <span>Listo para girar</span>
    </div>
  `;
}

async function runSingleRound(pool, round, prevThumbA, prevThumbB) {
  resetReelVisualState();

  const isFinalMatch = round.matched;
  const slotsA = isFinalMatch ? 22 : 16;
  const slotsB = isFinalMatch ? 28 : 21;
  const durA = isFinalMatch ? 1850 : 1350;
  const durB = isFinalMatch ? 2550 : 1850;

  els.btnSpinLabel.textContent =
    round.attempt > 1 ? `Re-girando (Intento ${round.attempt})...` : "Girando...";
  els.labelIdA.textContent = "Buscando...";
  els.labelIdB.textContent = "Buscando...";
  setBannerState(
    "spinning",
    `Intento ${round.attempt}`,
    `Buscando coincidencia en ${state.selectedCategory}...`
  );

  els.viewportA.classList.add("spinning");
  els.viewportB.classList.add("spinning");
  els.connector.classList.add("spinning");

  const seqA = buildReelSequence(pool, "a", round.a_thumb, slotsA, prevThumbA);
  const seqB = buildReelSequence(pool, "b", round.b_thumb, slotsB, prevThumbB);

  els.stripA.style.transition = "none";
  els.stripB.style.transition = "none";
  els.stripA.style.transform = "translateY(0px)";
  els.stripB.style.transform = "translateY(0px)";

  populateStrip(els.stripA, seqA);
  populateStrip(els.stripB, seqB);

  void els.stripA.offsetHeight;
  void els.stripB.offsetHeight;

  const targetY_A = -((slotsA - 1) * REEL_SIZE);
  const targetY_B = -((slotsB - 1) * REEL_SIZE);

  scheduleSpinTicks(durB - 50);

  requestAnimationFrame(() => {
    els.stripA.style.transition = `transform ${durA}ms cubic-bezier(0.12, 0.88, 0.16, 1)`;
    els.stripB.style.transition = `transform ${durB}ms cubic-bezier(0.10, 0.90, 0.14, 1)`;
    els.stripA.style.transform = `translateY(${targetY_A}px)`;
    els.stripB.style.transform = `translateY(${targetY_B}px)`;
  });

  // Frena rodillo A
  await wait(durA);
  els.viewportA.classList.remove("spinning");
  els.labelIdA.textContent = `ID ${round.a_id}`;
  els.labelIdA.classList.add("locked");
  playLockChime(false);

  // Frena rodillo B
  await wait(durB - durA + 40);
  clearSpinTicks();
  els.viewportB.classList.remove("spinning");
  els.connector.classList.remove("spinning");
  els.labelIdB.textContent = `ID ${round.b_id}.1`;

  if (isFinalMatch) {
    els.labelIdB.classList.add("locked");
    els.viewportA.classList.add("matched");
    els.viewportB.classList.add("matched");
    els.connector.classList.add("matched");
    els.connectorZone.classList.add("matched");

    const intentosTxt = round.attempt === 1 ? "al primer intento" : `en el intento ${round.attempt}`;
    setBannerState(
      "matched",
      "Coincidencia",
      `Conjunto #${round.a_id} (${round.a_id} y ${round.b_id}.1) · ${round.category} (${intentosTxt})`
    );
    playLockChime(true);
  } else {
    els.labelIdA.classList.remove("locked");
    els.labelIdA.classList.add("missed");
    els.labelIdB.classList.add("missed");
    els.viewportA.classList.add("missed");
    els.viewportB.classList.add("missed");
    els.connector.classList.add("missed");
    els.connectorZone.classList.add("missed");

    setBannerState(
      "missed",
      "Sin coincidencia",
      `ID ${round.a_id} no coincide con ${round.b_id}.1 · Re-girando automáticamente...`
    );
    els.btnSpinLabel.textContent = "Re-girando...";
    playMissTone();

    // Pausa breve para que se vea el fallo antes de re-girar solo
    await wait(1050);
  }
}

async function spinRoulette() {
  if (state.isSpinning) return;

  unlockAudio();

  state.isSpinning = true;
  state.currentWinner = null;
  resetMatchUI();

  els.btnSpin.disabled = true;
  els.btnSpinLabel.textContent = "Preparando ruleta...";
  els.labelIdA.textContent = "Cargando...";
  els.labelIdB.textContent = "Cargando...";
  setBannerState("spinning", "Sincronizando", `Obteniendo miniaturas de ${state.selectedCategory}...`);

  const res = await window.pywebview.api.prepare_roulette(state.selectedCategory);
  if (!res.ok) {
    showToast(res.error || "No se pudo iniciar la ruleta.", "error");
    els.btnSpin.disabled = false;
    els.btnSpinLabel.textContent = "Girar ruleta";
    els.labelIdA.textContent = "ID —";
    els.labelIdB.textContent = "ID —";
    setBannerState("idle", "En espera", "Sube al menos un conjunto en esta categoría para girar");
    state.isSpinning = false;
    return;
  }

  const { pool, rounds, winner } = res;

  // Precarga todas las miniaturas del pool una sola vez
  const allThumbUrls = [...new Set(pool.flatMap((p) => [p.a.thumb_url, p.b.thumb_url]))];
  await preloadImages(allThumbUrls);

  let prevThumbA = null;
  let prevThumbB = null;

  for (const round of rounds) {
    await runSingleRound(pool, round, prevThumbA, prevThumbB);
    prevThumbA = round.a_thumb;
    prevThumbB = round.b_thumb;
  }

  // Libera los nodos DOM del giro dejando solo el par ganador
  els.stripA.style.transition = "none";
  els.stripB.style.transition = "none";
  populateStrip(els.stripA, [winner.a.thumb_url]);
  populateStrip(els.stripB, [winner.b.thumb_url]);
  els.stripA.style.transform = "translateY(0px)";
  els.stripB.style.transform = "translateY(0px)";

  els.winnerActions.classList.remove("hidden");
  state.currentWinner = winner;
  state.isSpinning = false;
  els.btnSpin.disabled = false;
  els.btnSpinLabel.textContent = "Girar otra vez";
}

/* ---------- Subida con preview ---------- */

function handleFileSelection(side, file) {
  if (!file || !file.type.startsWith("image/")) {
    showToast("Selecciona un archivo de imagen válido (PNG, JPG o WEBP).", "error");
    return;
  }

  if (state.previewUrls[side]) {
    URL.revokeObjectURL(state.previewUrls[side]);
  }

  const objectUrl = URL.createObjectURL(file);
  state.previewUrls[side] = objectUrl;
  state.uploadFiles[side] = file;

  const emptyEl = side === "a" ? els.emptyA : els.emptyB;
  const wrapEl = side === "a" ? els.previewWrapA : els.previewWrapB;
  const imgEl = side === "a" ? els.previewImgA : els.previewImgB;
  const nameEl = side === "a" ? els.previewNameA : els.previewNameB;

  imgEl.src = objectUrl;
  nameEl.textContent = file.name;
  emptyEl.classList.add("hidden");
  wrapEl.classList.remove("hidden");

  els.btnUpload.disabled = !(state.uploadFiles.a && state.uploadFiles.b);
}

function clearUploadSelection() {
  ["a", "b"].forEach((side) => {
    if (state.previewUrls[side]) {
      URL.revokeObjectURL(state.previewUrls[side]);
      state.previewUrls[side] = null;
    }
    state.uploadFiles[side] = null;
  });

  els.fileA.value = "";
  els.fileB.value = "";
  els.previewImgA.src = "";
  els.previewImgB.src = "";
  els.previewWrapA.classList.add("hidden");
  els.previewWrapB.classList.add("hidden");
  els.emptyA.classList.remove("hidden");
  els.emptyB.classList.remove("hidden");
  els.btnUpload.disabled = true;
}

function fileToDataURL(file) {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(reader.result);
    reader.onerror = reject;
    reader.readAsDataURL(file);
  });
}

function bindDropzone(zoneEl, inputEl, side) {
  inputEl.addEventListener("change", (e) => {
    if (e.target.files && e.target.files[0]) {
      handleFileSelection(side, e.target.files[0]);
    }
  });

  zoneEl.addEventListener("dragover", (e) => {
    e.preventDefault();
    zoneEl.classList.add("dragover");
  });

  zoneEl.addEventListener("dragleave", () => {
    zoneEl.classList.remove("dragover");
  });

  zoneEl.addEventListener("drop", (e) => {
    e.preventDefault();
    zoneEl.classList.remove("dragover");
    if (e.dataTransfer.files && e.dataTransfer.files[0]) {
      handleFileSelection(side, e.dataTransfer.files[0]);
    }
  });
}

/* ---------- Eventos generales ---------- */

els.tabs.forEach((btn) => {
  btn.addEventListener("click", () => {
    if (state.isSpinning) return;
    const target = btn.dataset.tab;
    state.activeTab = target;
    els.tabs.forEach((b) => b.classList.toggle("active", b === btn));
    Object.entries(els.views).forEach(([key, view]) => {
      view.classList.toggle("active", key === target);
    });
    if (target === "upload") {
      const selectedOpt = els.uploadCategory.options[els.uploadCategory.selectedIndex];
      if (selectedOpt) applyAmbientTheme(selectedOpt.textContent);
    } else {
      applyAmbientTheme(state.selectedCategory);
    }
    btn.blur();
  });
});

els.uploadCategory.addEventListener("change", () => {
  const selectedOpt = els.uploadCategory.options[els.uploadCategory.selectedIndex];
  if (selectedOpt) applyAmbientTheme(selectedOpt.textContent);
});

els.shapeBtns.forEach((btn) => {
  btn.addEventListener("click", () => {
    const isCircle = btn.dataset.shape === "circle";
    els.shapeBtns.forEach((b) => b.classList.toggle("active", b === btn));
    [els.viewportA, els.viewportB].forEach((vp) => {
      vp.classList.toggle("shape-circle", isCircle);
      vp.classList.toggle("shape-rounded", !isCircle);
    });
    els.frameA.classList.toggle("is-circle", isCircle);
    els.frameB.classList.toggle("is-circle", isCircle);
    btn.blur();
  });
});

els.uploadShapeBtns.forEach((btn) => {
  btn.addEventListener("click", () => {
    const shape = btn.dataset.uploadShape === "circle" ? "circle" : "rounded";
    els.uploadShapeBtns.forEach((b) => b.classList.toggle("active", b === btn));
    els.uploadGrid.dataset.shape = shape;
    btn.blur();
  });
});

els.btnSound.addEventListener("click", () => {
  state.soundEnabled = !state.soundEnabled;
  els.btnSound.classList.toggle("active-sound", state.soundEnabled);
  els.iconSoundOn.classList.toggle("hidden", !state.soundEnabled);
  els.iconSoundOff.classList.toggle("hidden", state.soundEnabled);
  if (state.soundEnabled) {
    unlockAudio();
    playTone(660, 780, 0.09, 0.13, "sine");
  }
  els.btnSound.blur();
});

window.addEventListener("keydown", (e) => {
  if (e.code !== "Space" && e.key !== " ") return;
  if (state.activeTab !== "roulette") return;

  const tag = document.activeElement ? document.activeElement.tagName : "";
  if (tag === "INPUT" || tag === "TEXTAREA" || tag === "SELECT") return;

  e.preventDefault();
  if (document.activeElement && typeof document.activeElement.blur === "function") {
    document.activeElement.blur();
  }
  if (!state.isSpinning) {
    spinRoulette();
  }
});

els.btnSpin.addEventListener("click", () => {
  els.btnSpin.blur();
  spinRoulette();
});

els.btnRefresh.addEventListener("click", async () => {
  if (state.isSpinning) return;
  els.btnRefresh.classList.add("spinning");
  const res = await window.pywebview.api.refresh_catalog();
  els.btnRefresh.classList.remove("spinning");
  if (res.ok) {
    applySummary(res);
    showToast("Catálogo actualizado.", "success");
  } else {
    showToast(res.error || "Error al sincronizar.", "error");
  }
  els.btnRefresh.blur();
});

els.btnUpload.addEventListener("click", async () => {
  const folderId = els.uploadCategory.value;
  if (!folderId || !state.uploadFiles.a || !state.uploadFiles.b) return;

  els.btnUpload.disabled = true;
  els.btnUpload.textContent = "Subiendo a Drive...";

  try {
    const [dataA, dataB] = await Promise.all([
      fileToDataURL(state.uploadFiles.a),
      fileToDataURL(state.uploadFiles.b),
    ]);

    const res = await window.pywebview.api.upload_pair(
      folderId,
      state.uploadFiles.a.name,
      dataA,
      state.uploadFiles.b.name,
      dataB
    );

    if (res.ok) {
      applySummary(res);
      clearUploadSelection();
      playLockChime(true);
      showToast(
        `Subido como ${res.uploaded.name_a} y ${res.uploaded.name_b}.`,
        "success"
      );
    } else {
      showToast(res.error || "Error al subir el conjunto.", "error");
      els.btnUpload.disabled = false;
    }
  } catch (err) {
    showToast("Error leyendo los archivos seleccionados.", "error");
    els.btnUpload.disabled = false;
  } finally {
    els.btnUpload.textContent = "Subir conjunto a Drive";
  }
});

els.btnClearUpload.addEventListener("click", clearUploadSelection);

els.btnDownload.addEventListener("click", async () => {
  if (!state.currentWinner) return;
  const w = state.currentWinner;
  els.btnDownload.disabled = true;
  els.btnDownload.querySelector("span").textContent = "Descargando...";

  const res = await window.pywebview.api.download_winner(
    w.id,
    w.a.file_id,
    w.a.name,
    w.b.file_id,
    w.b.name
  );

  els.btnDownload.disabled = false;
  els.btnDownload.querySelector("span").textContent = "Descargar originales";

  if (res.ok) {
    showToast(`Guardados en: ${res.folder}`, "success");
  } else if (!res.cancelled) {
    showToast(res.error || "No se pudieron descargar.", "error");
  }
});

els.btnTrash.addEventListener("click", async () => {
  if (!state.currentWinner) return;

  if (!state.confirmTrash) {
    state.confirmTrash = true;
    els.btnTrashText.textContent = "Confirmar envío a papelera";
    return;
  }

  const w = state.currentWinner;
  els.btnTrash.disabled = true;
  els.btnTrashText.textContent = "Eliminando...";

  const res = await window.pywebview.api.trash_pair(w.a.file_id, w.b.file_id);
  els.btnTrash.disabled = false;

  if (res.ok) {
    applySummary(res);
    state.currentWinner = null;
    resetMatchUI();
    els.labelIdA.textContent = "ID —";
    els.labelIdB.textContent = "ID —";
    els.stripA.innerHTML = getIdlePlaceholderHTML();
    els.stripB.innerHTML = getIdlePlaceholderHTML();
    setBannerState("idle", "ID liberado", `El conjunto #${w.id} se movió a la papelera de Drive`);
    showToast(`Conjunto #${w.id} enviado a la papelera. ID liberado.`, "success");
  } else {
    state.confirmTrash = false;
    els.btnTrashText.textContent = "Marcar usado (Papelera)";
    showToast(res.error || "Error al eliminar el par.", "error");
  }
});

bindDropzone(els.dropzoneA, els.fileA, "a");
bindDropzone(els.dropzoneB, els.fileB, "b");

/* ---------- Arranque ---------- */

async function initApp() {
  const res = await window.pywebview.api.get_initial_data();
  if (res.ok) {
    applySummary(res);
  } else {
    els.subtitle.textContent = "Error al conectar con Google Drive";
    showToast(res.error || "Error inicializando catálogo.", "error");
  }
}

if (window.pywebview && window.pywebview.api) {
  initApp();
} else {
  window.addEventListener("pywebviewready", initApp);
}