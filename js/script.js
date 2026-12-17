// ---------------------------------------------------------------------------
// Scroll-linked 130-frame explode/reassemble hero (index.html only) + shared
// site chrome (nav, scroll-reveal, scroll progress, gallery modal, copy CTA).
// Pure vanilla HTML5 Canvas + rAF, no dependencies.
// ---------------------------------------------------------------------------

const motionQuery = window.matchMedia('(prefers-reduced-motion: reduce)');
let prefersReducedMotion = motionQuery.matches;
if (motionQuery.addEventListener) {
  motionQuery.addEventListener('change', (e) => {
    prefersReducedMotion = e.matches;
  });
}

const TOTAL_FRAMES = 130;
const FRAME_PATH = (i) => `/assets/hero-frame-${String(i).padStart(3, '0')}.webp`;

const canvas = document.getElementById('canvas');

if (canvas) {
  // Keep scroll-to-top reset scoped strictly to the canvas hero page so
  // content pages keep normal browser Back/Forward scroll restoration.
  if ('scrollRestoration' in history) history.scrollRestoration = 'manual';
  window.scrollTo(0, 0);

  const ctx = canvas.getContext('2d');
  const scrollyContainer = document.getElementById('scrollyContainer');
  const preloader = document.getElementById('preloader');
  const preloaderCount = document.getElementById('preloaderCount');
  const preloaderFill = document.getElementById('preloaderFill');
  const scrollCue = document.getElementById('scrollCue');
  const textSections = Array.from(document.querySelectorAll('.scrolly-text'));

  const images = new Array(TOTAL_FRAMES);
  let currentFrame = -1;
  let targetFrame = 0;
  let displayFrame = 0;
  let ready = false;
  let rafId = null;

  const EASE = 0.12;
  const PRELOADER_TIMEOUT_MS = 3500;
  const BG_CONCURRENCY = 6;

  // Build priority keyframe list (first 8 frames + evenly spaced keyframes
  // across the full sequence) so the page unlocks rapidly instead of blocking
  // on all 130 2560x1440 frames (~7 MB) upfront.
  const prioritySet = new Set();
  for (let i = 0; i < 8; i++) prioritySet.add(i);
  for (let i = 8; i < TOTAL_FRAMES; i += 8) prioritySet.add(i);
  prioritySet.add(TOTAL_FRAMES - 1);

  const priorityIndices = Array.from(prioritySet).sort((a, b) => a - b);
  const backgroundIndices = [];
  for (let i = 0; i < TOTAL_FRAMES; i++) {
    if (!prioritySet.has(i)) backgroundIndices.push(i);
  }

  function loadSingleFrame(idx) {
    return new Promise((resolve) => {
      if (images[idx]) {
        resolve(images[idx]);
        return;
      }
      const img = new Image();
      img.decoding = 'async';
      img.onload = () => {
        if (idx === 0 && currentFrame === -1) {
          drawFrame(displayFrame, true);
        }
        resolve(img);
      };
      img.onerror = () => resolve(null);
      img.src = FRAME_PATH(idx + 1);
      images[idx] = img;
    });
  }

  function preloadPriorityFrames() {
    let done = 0;
    const total = priorityIndices.length;

    const loadAll = new Promise((resolve) => {
      // Load frame 0 immediately with top priority
      priorityIndices.forEach((idx) => {
        loadSingleFrame(idx).then(() => {
          done++;
          const pct = Math.min(100, Math.round((done / total) * 100));
          if (preloaderCount) preloaderCount.textContent = `${pct}%`;
          if (preloaderFill) preloaderFill.style.width = `${pct}%`;
          if (done === total) resolve();
        });
      });
    });

    // Never trap the user on the preloader if a single frame stalls on slow networks
    const timeout = new Promise((resolve) => setTimeout(resolve, PRELOADER_TIMEOUT_MS));
    return Promise.race([loadAll, timeout]);
  }

  function preloadRemainingFrames() {
    let cursor = 0;
    const runWorker = async () => {
      while (cursor < backgroundIndices.length) {
        const idx = backgroundIndices[cursor++];
        await loadSingleFrame(idx);
      }
    };
    const workers = [];
    for (let i = 0; i < BG_CONCURRENCY; i++) workers.push(runWorker());
    return Promise.all(workers);
  }

  // Find the requested loaded frame, or fall back to the nearest loaded
  // keyframe so scrubbing never flickers blank while background loading runs.
  function getLoadedImage(idx) {
    const direct = images[idx];
    if (direct && direct.complete && direct.naturalWidth > 0) return direct;
    for (let offset = 1; offset < TOTAL_FRAMES; offset++) {
      const prev = idx - offset;
      if (prev >= 0) {
        const img = images[prev];
        if (img && img.complete && img.naturalWidth > 0) return img;
      }
      const next = idx + offset;
      if (next < TOTAL_FRAMES) {
        const img = images[next];
        if (img && img.complete && img.naturalWidth > 0) return img;
      }
    }
    return null;
  }

  // Offscreen layers — only used on ultrawide viewports (> 16:9) where
  // feathered edges + blurred side backdrop are actually visible.
  const sharpLayer = document.createElement('canvas');
  const sharpLayerCtx = sharpLayer.getContext('2d');

  const bgSample = document.createElement('canvas');
  const bgSampleCtx = bgSample.getContext('2d');
  const BG_SAMPLE_W = 200;
  const BG_SAMPLE_H = 113;
  bgSample.width = BG_SAMPLE_W;
  bgSample.height = BG_SAMPLE_H;

  function resizeCanvas() {
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    const w = window.innerWidth;
    const h = window.innerHeight;
    canvas.width = Math.round(w * dpr);
    canvas.height = Math.round(h * dpr);
    canvas.style.width = `${w}px`;
    canvas.style.height = `${h}px`;
    sharpLayer.width = canvas.width;
    sharpLayer.height = canvas.height;
    if (ready) drawFrame(displayFrame, true);
  }

  function computeFitHeight(img) {
    const cw = canvas.width;
    const ch = canvas.height;
    const iw = img.naturalWidth;
    const ih = img.naturalHeight;
    const scale = ch / ih;
    const dw = iw * scale;
    const dh = ch;
    const dx = (cw - dw) / 2;
    return { dx, dw, dh };
  }

  const FEATHER_PX = 140;
  function featherSharpLayer(dx, dw) {
    if (dx < 1) return;
    const w = sharpLayer.width;
    const h = sharpLayer.height;
    const feather = Math.min(FEATHER_PX, dw / 2);
    sharpLayerCtx.save();
    sharpLayerCtx.globalCompositeOperation = 'destination-in';
    const grad = sharpLayerCtx.createLinearGradient(dx, 0, dx + dw, 0);
    grad.addColorStop(0, 'rgba(0,0,0,0)');
    grad.addColorStop(feather / dw, 'rgba(0,0,0,1)');
    grad.addColorStop(1 - feather / dw, 'rgba(0,0,0,1)');
    grad.addColorStop(1, 'rgba(0,0,0,0)');
    sharpLayerCtx.fillStyle = grad;
    sharpLayerCtx.fillRect(0, 0, w, h);
    sharpLayerCtx.restore();
  }

  function drawAmbientBackdrop(img) {
    const iw = img.naturalWidth;
    const ih = img.naturalHeight;
    const sScale = Math.max(BG_SAMPLE_W / iw, BG_SAMPLE_H / ih);
    const sw = iw * sScale;
    const sh = ih * sScale;
    bgSampleCtx.clearRect(0, 0, BG_SAMPLE_W, BG_SAMPLE_H);
    if ('filter' in bgSampleCtx) bgSampleCtx.filter = 'blur(6px)';
    bgSampleCtx.drawImage(img, (BG_SAMPLE_W - sw) / 2, (BG_SAMPLE_H - sh) / 2, sw, sh);
    if ('filter' in bgSampleCtx) bgSampleCtx.filter = 'none';

    ctx.save();
    ctx.globalAlpha = 0.5;
    ctx.drawImage(bgSample, 0, 0, canvas.width, canvas.height);
    ctx.restore();
  }

  function drawFrame(frameFloat, force) {
    if (!force && Math.abs(frameFloat - currentFrame) < 0.001) return;

    const clamped = Math.max(0, Math.min(TOTAL_FRAMES - 1, frameFloat));
    const lowIdx = Math.floor(clamped);
    const highIdx = Math.min(TOTAL_FRAMES - 1, Math.ceil(clamped));
    const t = clamped - lowIdx;

    const lowImg = getLoadedImage(lowIdx);
    if (!lowImg) return;

    const highImg = highIdx !== lowIdx ? images[highIdx] : null;
    const canBlend = Boolean(
      highImg && highImg.complete && highImg.naturalWidth > 0 && t > 0.001
    );

    const { dx, dw, dh } = computeFitHeight(lowImg);

    // Fast path for <= 16:9 viewports (phones, tablets, most laptops):
    // frame already spans full width so blurred side-gap backdrop and
    // offscreen feathering are completely unnecessary.
    if (dx < 1) {
      ctx.globalAlpha = 1;
      ctx.drawImage(lowImg, dx, 0, dw, dh);
      if (canBlend) {
        ctx.globalAlpha = t;
        ctx.drawImage(highImg, dx, 0, dw, dh);
        ctx.globalAlpha = 1;
      }
      currentFrame = clamped;
      return;
    }

    // Ultrawide path (> 16:9): ambient blurred side backdrop + feathered edges
    ctx.clearRect(0, 0, canvas.width, canvas.height);
    ctx.globalAlpha = 1;
    drawAmbientBackdrop(lowImg);

    sharpLayerCtx.clearRect(0, 0, sharpLayer.width, sharpLayer.height);
    sharpLayerCtx.globalAlpha = 1;
    sharpLayerCtx.drawImage(lowImg, dx, 0, dw, dh);
    if (canBlend) {
      sharpLayerCtx.globalAlpha = t;
      sharpLayerCtx.drawImage(highImg, dx, 0, dw, dh);
      sharpLayerCtx.globalAlpha = 1;
    }

    featherSharpLayer(dx, dw);
    ctx.drawImage(sharpLayer, 0, 0);

    currentFrame = clamped;
  }

  function getScrollProgress() {
    const rect = scrollyContainer.getBoundingClientRect();
    const total = scrollyContainer.offsetHeight - window.innerHeight;
    if (total <= 0) return 0;
    const scrolled = -rect.top;
    return Math.min(1, Math.max(0, scrolled / total));
  }

  function updateTextSections(progress) {
    textSections.forEach((el) => {
      const [start, end] = el.dataset.range.split(',').map(Number);
      const visible = progress >= start && progress <= end;
      el.classList.toggle('is-visible', visible);
    });
    if (scrollCue) {
      scrollCue.classList.toggle('is-hidden', progress > 0.03);
    }
  }

  // On-demand render loop: runs only while catching up to scroll target,
  // stopping completely at rest so idle pages consume zero CPU/battery.
  function renderLoop() {
    if (prefersReducedMotion) {
      displayFrame = targetFrame;
      drawFrame(displayFrame, true);
      rafId = null;
      return;
    }

    const diff = targetFrame - displayFrame;
    if (Math.abs(diff) > 0.01) {
      displayFrame += diff * EASE;
      drawFrame(displayFrame);
      rafId = requestAnimationFrame(renderLoop);
    } else {
      if (displayFrame !== targetFrame) {
        displayFrame = targetFrame;
        drawFrame(displayFrame, true);
      }
      rafId = null;
    }
  }

  function requestRender() {
    if (rafId === null) {
      rafId = requestAnimationFrame(renderLoop);
    }
  }

  let ticking = false;
  function onScroll() {
    if (ticking) return;
    ticking = true;
    requestAnimationFrame(() => {
      const progress = getScrollProgress();
      targetFrame = progress * (TOTAL_FRAMES - 1);
      updateTextSections(progress);
      requestRender();
      ticking = false;
    });
  }

  (async function initScrolly() {
    document.body.classList.add('is-loading');
    resizeCanvas();

    await preloadPriorityFrames();
    ready = true;

    drawFrame(0, true);
    updateTextSections(0);

    document.body.classList.remove('is-loading');
    if (preloader) preloader.classList.add('is-hidden');

    window.addEventListener('scroll', onScroll, { passive: true });
    window.addEventListener('resize', resizeCanvas);

    // Load remaining intermediate frames smoothly in the background
    preloadRemainingFrames();
  })();
}

// ---------------------------------------------------------------------------
// Site chrome — nav, scroll-reveal, scroll progress. Runs on every page.
// ---------------------------------------------------------------------------

// Footer year
const yearEl = document.getElementById('year');
if (yearEl) yearEl.textContent = new Date().getFullYear();

// Mobile nav toggle
const navToggle = document.getElementById('navToggle');
const navLinksEl = document.getElementById('navLinks');
const siteHeader = document.querySelector('.site-header');

function closeMobileNav(returnFocus) {
  if (!navToggle || !navLinksEl) return;
  if (!navLinksEl.classList.contains('open')) return;
  navLinksEl.classList.remove('open');
  navToggle.setAttribute('aria-expanded', 'false');
  if (returnFocus) navToggle.focus();
}

if (navToggle && navLinksEl) {
  navToggle.addEventListener('click', () => {
    const isOpen = navLinksEl.classList.toggle('open');
    navToggle.setAttribute('aria-expanded', String(isOpen));
  });
  navLinksEl.querySelectorAll('a').forEach((link) => {
    link.addEventListener('click', () => closeMobileNav(false));
  });
  document.addEventListener('keydown', (e) => {
    if (e.key === 'Escape') closeMobileNav(true);
  });
  document.addEventListener('click', (e) => {
    if (siteHeader && !siteHeader.contains(e.target)) {
      closeMobileNav(false);
    }
  });
}

// Sliding nav indicator under the active link
const navIndicator = document.getElementById('navIndicator');
const moveIndicatorTo = (link) => {
  if (!link || !navIndicator || !navLinksEl) return;
  const listRect = navLinksEl.getBoundingClientRect();
  const linkRect = link.getBoundingClientRect();
  navIndicator.style.width = `${linkRect.width}px`;
  navIndicator.style.transform = `translateX(${linkRect.left - listRect.left}px)`;
  navIndicator.style.opacity = '1';
};
const positionIndicator = () => {
  moveIndicatorTo(document.querySelector('.nav-links a.active'));
};
positionIndicator();
window.addEventListener('resize', positionIndicator);
window.addEventListener('load', positionIndicator);
if (document.fonts && document.fonts.ready) {
  document.fonts.ready.then(positionIndicator);
}

// Scroll reveal for content sections
const revealTargets = document.querySelectorAll('.reveal');
if (revealTargets.length) {
  if (prefersReducedMotion || !('IntersectionObserver' in window)) {
    revealTargets.forEach((el) => el.classList.add('in-view'));
  } else {
    const revealObserver = new IntersectionObserver(
      (entries) => {
        entries.forEach((entry) => {
          if (entry.isIntersecting) {
            entry.target.classList.add('in-view');
            revealObserver.unobserve(entry.target);
          }
        });
      },
      { threshold: 0.08 }
    );
    revealTargets.forEach((el) => revealObserver.observe(el));
  }
}

// Whole-page scroll progress bar
const scrollProgressEl = document.getElementById('scrollProgress');
const updatePageScrollProgress = () => {
  if (!scrollProgressEl) return;
  const scrollTop = window.scrollY || document.documentElement.scrollTop;
  const docHeight = document.documentElement.scrollHeight - window.innerHeight;
  const ratio = docHeight > 0 ? Math.min(1, scrollTop / docHeight) : 0;
  scrollProgressEl.style.transform = `scaleX(${ratio})`;
};
if (scrollProgressEl) {
  let progressTicking = false;
  window.addEventListener('scroll', () => {
    if (!progressTicking) {
      requestAnimationFrame(() => {
        updatePageScrollProgress();
        progressTicking = false;
      });
      progressTicking = true;
    }
  }, { passive: true });
  updatePageScrollProgress();
}

// ---------------------------------------------------------------------------
// Copy email button (iletisim.html)
// ---------------------------------------------------------------------------
const copyEmailBtn = document.getElementById('copyEmail');
if (copyEmailBtn) {
  const defaultLabel = copyEmailBtn.textContent;
  const emailAddr = copyEmailBtn.dataset.email || 'emreguchasan@gmail.com';
  let copyTimer = null;

  copyEmailBtn.addEventListener('click', async () => {
    let copied = false;
    try {
      if (navigator.clipboard && navigator.clipboard.writeText) {
        await navigator.clipboard.writeText(emailAddr);
        copied = true;
      }
    } catch (_) {
      copied = false;
    }

    if (!copied) {
      const tmp = document.createElement('textarea');
      tmp.value = emailAddr;
      tmp.setAttribute('readonly', '');
      tmp.style.position = 'fixed';
      tmp.style.opacity = '0';
      document.body.appendChild(tmp);
      tmp.select();
      try {
        copied = document.execCommand('copy');
      } catch (_) {
        copied = false;
      }
      tmp.remove();
    }

    if (copied) {
      clearTimeout(copyTimer);
      copyEmailBtn.classList.add('is-copied');
      copyEmailBtn.textContent = 'Kopyalandı ✓';
      copyTimer = setTimeout(() => {
        copyEmailBtn.classList.remove('is-copied');
        copyEmailBtn.textContent = defaultLabel;
      }, 2200);
    }
  });
}

// ---------------------------------------------------------------------------
// Yakorra screenshot gallery modal (projeler.html)
// ---------------------------------------------------------------------------
const YAKORRA_SCREENS = [
  {
    src: '/assets/screenshots/yakorra-01-splash.webp',
    caption: 'Düşler kapısı açılıyor',
    noteLeft: "Yakorra'ya hoş geldin",
    noteRight: 'Kozmik, sakin bir karşılama',
  },
  {
    src: '/assets/screenshots/yakorra-02-anlat.webp',
    caption: 'Rüyanı anlat',
    noteLeft: 'Sesli anlat, otomatik yazıya dökülsün',
    noteRight: 'İstersen sadece yazarak da anlatabilirsin',
  },
  {
    src: '/assets/screenshots/yakorra-03-gunlugum.webp',
    caption: 'Rüya günlüğün',
    noteLeft: 'Her rüya kendi kartında saklanır',
    noteRight: 'Yapay zekâ görseli + üç ayrı yorum',
  },
  {
    src: '/assets/screenshots/yakorra-04-dus-kuresi.webp',
    caption: 'Düş Küresi',
    noteLeft: 'Diğer rüyacıların paylaşımlarını keşfet',
    noteRight: 'İstersen anonim bir rumuzla sen de paylaş',
  },
  {
    src: '/assets/screenshots/yakorra-05-uyku-sesler.webp',
    caption: 'Uyku & sesler',
    noteLeft: 'Uyku skorunu takip et',
    noteRight: 'Rahatlatıcı ses manzaralarıyla uykuya dal',
  },
];

const ssModal = document.getElementById('ssModal');
const ssModalClose = document.getElementById('ssModalClose');
const ssNotesLeft = document.getElementById('ssNotesLeft');
const ssNotesRight = document.getElementById('ssNotesRight');
const ssScreen = document.getElementById('ssScreen');
const ssCaption = document.getElementById('ssCaption');
const ssDots = document.getElementById('ssDots');
const ssPhone = document.getElementById('ssPhone');

let ssIndex = 0;
let ssCurrentFrame = null;
let ssAnimating = false;
let ssAnimTimer = null;
let ssPreloaded = false;
let ssLastTrigger = null;

function ssPreloadAll() {
  if (ssPreloaded) return;
  ssPreloaded = true;
  YAKORRA_SCREENS.forEach((screen) => {
    const img = new Image();
    img.src = screen.src;
  });
}

function ssBuildDots() {
  if (!ssDots) return;
  ssDots.innerHTML = '';
  YAKORRA_SCREENS.forEach((screen, i) => {
    const dot = document.createElement('button');
    dot.type = 'button';
    dot.className = 'ss-modal__dot';
    dot.setAttribute('aria-label', `${i + 1}. ekran: ${screen.caption}`);
    dot.addEventListener('click', () => ssShow(i, i > ssIndex ? 1 : -1));
    ssDots.appendChild(dot);
  });
}

function ssMakeFrame(screen) {
  const frame = document.createElement('div');
  frame.className = 'ss-modal__frame';
  const img = document.createElement('img');
  img.src = screen.src;
  img.alt = `Yakorra — ${screen.caption}`;
  const scrim = document.createElement('div');
  scrim.className = 'ss-modal__frame-scrim';
  frame.appendChild(img);
  frame.appendChild(scrim);
  return frame;
}

function ssRenderNote(container, side, text) {
  if (!container) return;
  container.innerHTML = '';
  if (!text) return;

  const note = document.createElement('div');
  note.className = 'ss-modal__note';
  const line = document.createElement('span');
  line.className = 'ss-modal__note-line';
  const label = document.createElement('span');
  label.className = 'ss-modal__note-text';
  label.textContent = text;

  if (side === 'left') {
    note.appendChild(label);
    note.appendChild(line);
  } else {
    note.appendChild(line);
    note.appendChild(label);
  }
  container.appendChild(note);

  if (prefersReducedMotion) {
    note.classList.add('is-visible');
  } else {
    requestAnimationFrame(() => {
      requestAnimationFrame(() => note.classList.add('is-visible'));
    });
  }
}

function ssShow(index, direction) {
  const newIndex = (index + YAKORRA_SCREENS.length) % YAKORRA_SCREENS.length;
  if (!ssScreen || (newIndex === ssIndex && ssCurrentFrame) || ssAnimating) return;

  const screen = YAKORRA_SCREENS[newIndex];
  ssIndex = newIndex;
  if (ssCaption) ssCaption.textContent = `${screen.caption} (${ssIndex + 1}/${YAKORRA_SCREENS.length})`;
  Array.from(ssDots?.children || []).forEach((dot, i) => {
    const active = i === ssIndex;
    dot.classList.toggle('is-active', active);
    dot.setAttribute('aria-current', active ? 'true' : 'false');
  });
  ssRenderNote(ssNotesLeft, 'left', screen.noteLeft);
  ssRenderNote(ssNotesRight, 'right', screen.noteRight);

  const newFrame = ssMakeFrame(screen);

  if (!direction || !ssCurrentFrame || prefersReducedMotion) {
    ssScreen.innerHTML = '';
    ssScreen.appendChild(newFrame);
    ssCurrentFrame = newFrame;
    return;
  }

  const oldFrame = ssCurrentFrame;
  ssAnimating = true;

  newFrame.style.transition = 'none';
  newFrame.style.transform = `translateX(${direction * 100}%)`;
  ssScreen.appendChild(newFrame);
  newFrame.offsetWidth; // force reflow
  newFrame.style.transition = '';

  requestAnimationFrame(() => {
    newFrame.style.transform = 'translateX(0)';
    oldFrame.style.transform = `translateX(${direction * -30}%)`;
    const oldScrim = oldFrame.querySelector('.ss-modal__frame-scrim');
    if (oldScrim) oldScrim.style.opacity = '0.35';
  });

  clearTimeout(ssAnimTimer);
  ssAnimTimer = setTimeout(() => {
    oldFrame.remove();
    ssCurrentFrame = newFrame;
    ssAnimating = false;
  }, 520);
}

function ssGetFocusable() {
  if (!ssModal) return [];
  return Array.from(
    ssModal.querySelectorAll('button:not([disabled]), [href], [tabindex]:not([tabindex="-1"])')
  );
}

function ssOpen(startIndex, triggerEl) {
  if (!ssModal) return;
  ssLastTrigger = triggerEl || document.activeElement;
  ssPreloadAll();
  ssBuildDots();
  clearTimeout(ssAnimTimer);
  ssAnimating = false;
  ssIndex = -1;
  ssCurrentFrame = null;
  ssShow(startIndex || 0);
  ssModal.classList.add('is-open');
  ssModal.setAttribute('aria-hidden', 'false');
  document.body.style.overflow = 'hidden';
  if (ssModalClose) ssModalClose.focus();
}

function ssClose() {
  if (!ssModal || !ssModal.classList.contains('is-open')) return;
  clearTimeout(ssAnimTimer);
  ssAnimating = false;
  ssModal.classList.remove('is-open');
  ssModal.setAttribute('aria-hidden', 'true');
  document.body.style.overflow = '';
  if (ssLastTrigger && typeof ssLastTrigger.focus === 'function') {
    ssLastTrigger.focus();
  }
}

const ssTrigger = document.getElementById('ssTrigger');
const ssTriggerBtn = document.getElementById('ssTriggerBtn');

ssTrigger?.addEventListener('click', () => ssOpen(0, ssTrigger));
ssTrigger?.addEventListener('keydown', (e) => {
  if (e.key === 'Enter' || e.key === ' ') {
    e.preventDefault();
    ssOpen(0, ssTrigger);
  }
});
ssTriggerBtn?.addEventListener('click', () => ssOpen(0, ssTriggerBtn));

ssModalClose?.addEventListener('click', ssClose);
document.getElementById('ssPrev')?.addEventListener('click', () => ssShow(ssIndex - 1, -1));
document.getElementById('ssNext')?.addEventListener('click', () => ssShow(ssIndex + 1, 1));
ssModal?.addEventListener('click', (e) => {
  if (e.target === ssModal) ssClose();
});

document.addEventListener('keydown', (e) => {
  if (!ssModal?.classList.contains('is-open')) return;
  if (e.key === 'Escape') {
    e.preventDefault();
    ssClose();
    return;
  }
  if (e.key === 'ArrowLeft') {
    ssShow(ssIndex - 1, -1);
    return;
  }
  if (e.key === 'ArrowRight') {
    ssShow(ssIndex + 1, 1);
    return;
  }
  // Focus trap inside modal
  if (e.key === 'Tab') {
    const focusables = ssGetFocusable();
    if (!focusables.length) return;
    const first = focusables[0];
    const last = focusables[focusables.length - 1];
    if (e.shiftKey && document.activeElement === first) {
      e.preventDefault();
      last.focus();
    } else if (!e.shiftKey && document.activeElement === last) {
      e.preventDefault();
      first.focus();
    }
  }
});

// Touch swipe support
let ssTouchStartX = null;
ssPhone?.addEventListener('touchstart', (e) => {
  ssTouchStartX = e.touches[0].clientX;
}, { passive: true });
ssPhone?.addEventListener('touchend', (e) => {
  if (ssTouchStartX === null) return;
  const dx = e.changedTouches[0].clientX - ssTouchStartX;
  if (Math.abs(dx) > 40) {
    ssShow(dx > 0 ? ssIndex - 1 : ssIndex + 1, dx > 0 ? -1 : 1);
  }
  ssTouchStartX = null;
});
