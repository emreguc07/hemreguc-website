// ---------------------------------------------------------------------------
// Scroll-linked 130-frame explode/reassemble hero (index.html only) + shared
// site chrome (nav, scroll-reveal, scroll progress, gallery modal, copy CTA).
// Pure vanilla HTML5 Canvas + rAF, no dependencies.
// ---------------------------------------------------------------------------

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
  let loadedCount = 0;
  let currentFrame = -1;
  let targetFrame = 0;
  let displayFrame = 0;
  let ready = false;
  let rafId = null;

  const EASE = 0.12;
  const PRELOADER_TIMEOUT_MS = 10000;

  // Preload all 130 frames up front before revealing the hero so scrolling on
  // desktop & mobile never competes with background decoding or skips frames.
  // A safety timeout ensures the preloader never freezes on stalled networks.
  function preloadFrames() {
    const loadAll = new Promise((resolve) => {
      for (let i = 1; i <= TOTAL_FRAMES; i++) {
        const idx = i - 1;
        const img = new Image();
        img.onload = img.onerror = () => {
          loadedCount++;
          const pct = Math.round((loadedCount / TOTAL_FRAMES) * 100);
          if (preloaderCount) preloaderCount.textContent = `${pct}%`;
          if (preloaderFill) preloaderFill.style.width = `${pct}%`;
          if (idx === 0 && currentFrame === -1) {
            drawFrame(displayFrame, true);
          }
          if (loadedCount === TOTAL_FRAMES) resolve();
        };
        img.src = FRAME_PATH(i);
        images[idx] = img;
      }
    });

    const timeout = new Promise((resolve) => setTimeout(resolve, PRELOADER_TIMEOUT_MS));
    return Promise.race([loadAll, timeout]);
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

  // Portrait mobile/tablet adaptive camera keyframes: [frameIdx, visibleWidthFrac, cx, cy]
  // Keeps wide scenes (exploded parts & 4-phone showcase) 100% inside the screen,
  // then smoothly zooms in for single-phone scenes so the final HEG Apps phone stays bold.
  const PORTRAIT_KEYFRAMES = [
    [0,   0.74, 0.475, 0.44],
    [22,  0.64, 0.475, 0.44],
    [45,  0.46, 0.470, 0.44],
    [58,  0.46, 0.440, 0.44],
    [68,  0.76, 0.450, 0.44],
    [82,  0.78, 0.445, 0.44],
    [96,  0.64, 0.490, 0.44],
    [115, 0.46, 0.500, 0.43],
    [129, 0.46, 0.500, 0.43],
  ];

  function getPortraitCamera(frameFloat) {
    for (let i = 0; i < PORTRAIT_KEYFRAMES.length - 1; i++) {
      const [f0, v0, cx0, cy0] = PORTRAIT_KEYFRAMES[i];
      const [f1, v1, cx1, cy1] = PORTRAIT_KEYFRAMES[i + 1];
      if (frameFloat >= f0 && frameFloat <= f1) {
        const raw = f1 > f0 ? (frameFloat - f0) / (f1 - f0) : 0;
        const t = raw * raw * (3 - 2 * raw); // smoothstep
        return {
          visW: v0 + (v1 - v0) * t,
          cx: cx0 + (cx1 - cx0) * t,
          cy: cy0 + (cy1 - cy0) * t,
        };
      }
    }
    const last = PORTRAIT_KEYFRAMES[PORTRAIT_KEYFRAMES.length - 1];
    return { visW: last[1], cx: last[2], cy: last[3] };
  }

  function featherVerticalLayer(dy, dh) {
    const w = sharpLayer.width;
    const h = sharpLayer.height;
    const fadeTop = dy > 2;
    const fadeBottom = dy + dh < h - 2;
    if (!fadeTop && !fadeBottom) return;

    sharpLayerCtx.save();
    sharpLayerCtx.globalCompositeOperation = 'destination-in';
    const grad = sharpLayerCtx.createLinearGradient(0, dy, 0, dy + dh);
    if (fadeTop) {
      grad.addColorStop(0, 'rgba(0,0,0,0)');
      grad.addColorStop(0.14, 'rgba(0,0,0,1)');
    } else {
      grad.addColorStop(0, 'rgba(0,0,0,1)');
    }
    if (fadeBottom) {
      grad.addColorStop(0.82, 'rgba(0,0,0,1)');
      grad.addColorStop(1, 'rgba(0,0,0,0)');
    } else {
      grad.addColorStop(1, 'rgba(0,0,0,1)');
    }
    sharpLayerCtx.fillStyle = grad;
    sharpLayerCtx.fillRect(0, 0, w, h);
    sharpLayerCtx.restore();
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

    const cw = canvas.width;
    const ch = canvas.height;
    const iw = lowImg.naturalWidth;
    const ih = lowImg.naturalHeight;

    // Portrait mobile/tablet path: dynamic framing so exploded parts & 4-phone
    // scene stay 100% visible horizontally, with soft top/bottom feather into --bg.
    if (cw < ch) {
      const { visW, cx, cy } = getPortraitCamera(clamped);
      const scale = Math.min((ch * 0.64) / ih, cw / (iw * visW));
      const dw = iw * scale;
      const dh = ih * scale;
      const dx = Math.min(0, Math.max(cw - dw, cw * 0.5 - dw * cx));
      const dy = Math.min(ch - dh, Math.max(0, ch * cy - dh * 0.5));

      sharpLayerCtx.clearRect(0, 0, sharpLayer.width, sharpLayer.height);
      sharpLayerCtx.globalAlpha = 1;
      sharpLayerCtx.drawImage(lowImg, dx, dy, dw, dh);
      if (canBlend) {
        sharpLayerCtx.globalAlpha = t;
        sharpLayerCtx.drawImage(highImg, dx, dy, dw, dh);
        sharpLayerCtx.globalAlpha = 1;
      }
      featherVerticalLayer(dy, dh);

      ctx.clearRect(0, 0, cw, ch);
      ctx.globalAlpha = 1;
      ctx.drawImage(sharpLayer, 0, 0);

      currentFrame = clamped;
      return;
    }

    const { dx, dw, dh } = computeFitHeight(lowImg);

    // Fast path for landscape <= 16:9 viewports (most laptops & monitors):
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
    ctx.clearRect(0, 0, cw, ch);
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

  // On-demand render loop: eases displayFrame toward targetFrame smoothly
  // during scrolling and stops once settled so idle pages cost zero CPU/battery.
  function renderLoop() {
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

    await preloadFrames();
    ready = true;

    drawFrame(0, true);
    updateTextSections(0);

    document.body.classList.remove('is-loading');
    if (preloader) preloader.classList.add('is-hidden');

    window.addEventListener('scroll', onScroll, { passive: true });
    window.addEventListener('resize', resizeCanvas);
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
  if (!('IntersectionObserver' in window)) {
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
// Yakorra grouped interactive showcase & fullscreen gallery (projeler.html)
// ---------------------------------------------------------------------------
const YAKORRA_GROUPS = [
  {
    name: 'Açılış',
    screens: [
      {
        src: '/assets/screenshots/yakorra-01-acilis.webp',
        caption: 'Düşler Kapısı',
        summary: 'Göz yormayan kozmik bir atmosferle rüyalarının dünyasına sakin bir giriş.',
        noteLeft: 'Dün gece neredeydin?',
        noteRight: 'Gece dostu, dingin bir karşılama',
      },
    ],
  },
  {
    name: 'İlk Yolculuk',
    screens: [
      {
        src: '/assets/screenshots/yakorra-splash-01.webp',
        caption: 'Rüyanı Anlat',
        summary: 'İlk cümlenden başlayarak rüyanı sesli ya da yazılı olarak anında yakala.',
        noteLeft: 'Tanıtım · 1 / 5',
        noteRight: 'Ses dalgalarıyla anında kayıt',
      },
      {
        src: '/assets/screenshots/yakorra-splash-02.webp',
        caption: 'Rüyalarını Görselleştir',
        summary: 'Dün gece gözlerin kapalıydı — şimdi rüyan sana özel bir sahneye dönüşüyor.',
        noteLeft: 'Tanıtım · 2 / 5',
        noteRight: 'Her rüya için benzersiz görsel',
      },
      {
        src: '/assets/screenshots/yakorra-splash-03.webp',
        caption: 'Rüyan Ne Anlatıyor?',
        summary: 'Yüzeyin altındaki sembolleri, duyguları ve anlamları birlikte çözümle.',
        noteLeft: 'Tanıtım · 3 / 5',
        noteRight: 'Derin bilinçaltı çözümlemesi',
      },
      {
        src: '/assets/screenshots/yakorra-splash-04.webp',
        caption: 'Rüya Günlüğün',
        summary: 'Gözlerini açtığında aklında kalanlar, kişisel arşivinde kalıcı sayfalara dönüşür.',
        noteLeft: 'Tanıtım · 4 / 5',
        noteRight: 'Sadece sana özel rüya arşivi',
      },
      {
        src: '/assets/screenshots/yakorra-splash-05.webp',
        caption: 'Rüyaları Keşfet',
        summary: 'Kim bilir, aynı yeri başka kim düşledi? Başkalarının dünyasını keşfet.',
        noteLeft: 'Tanıtım · 5 / 5',
        noteRight: 'Topluluk akışı, beğeni ve yorumlar',
      },
    ],
  },
  {
    name: 'Anlat & Çözümle',
    screens: [
      {
        src: '/assets/screenshots/yakorra-ruya-01-anlat.webp',
        caption: 'Rüyanı Anlat',
        summary: 'Küreye dokunup sesli anlat ya da yazıyla kaydet; saniyeler içinde işlensin.',
        noteLeft: 'Sesli ya da yazılı giriş',
        noteRight: 'Tek dokunuşla anında transkripsiyon',
      },
      {
        src: '/assets/screenshots/yakorra-ruya-02-gorsel.webp',
        caption: 'AI Rüya Görseli',
        summary: 'Anlattığın rüya, yalnızca o geceye özel bir sahneyle gözlerinin önünde canlanır.',
        noteLeft: 'Rüya metnin hikâyeleşir',
        noteRight: 'Anlattığın detaylara sadık AI sahnesi',
      },
      {
        src: '/assets/screenshots/yakorra-ruya-03-analiz.webp',
        caption: 'Bilinçaltı Analizi',
        summary: 'Psikolojik (Freud & Jung), geleneksel tabir ve kozmik yol gösterici olmak üzere üç bakış.',
        noteLeft: 'Üç farklı yorum perspektifi',
        noteRight: 'Tek dokunuşla hikâye paylaşımı',
      },
      {
        src: '/assets/screenshots/yakorra-ruya-04-soru.webp',
        caption: 'Rüyana Soru Sor',
        summary: 'Rüyandaki sembolleri ve önceki rüyalarınla bağlantıları doğrudan sorarak keşfet.',
        noteLeft: 'Rüyanla etkileşimli sohbet',
        noteRight: 'Önceki rüyalarla sembol bağlantıları',
      },
    ],
  },
  {
    name: 'Keşfet & Paylaş',
    screens: [
      {
        src: '/assets/screenshots/yakorra-paylas-01-kesfet.webp',
        caption: 'Düş Küresi (Keşfet)',
        summary: 'Tam ekran akışta diğer rüyacıların dünyasını gez, beğen ve yorum bırak.',
        noteLeft: 'Tam ekran keşfet akışı',
        noteRight: 'Beğeni ve yorumlarla topluluk akışı',
      },
      {
        src: '/assets/screenshots/yakorra-paylas-02-story.webp',
        caption: 'Hikâye Olarak Paylaş',
        summary: 'Rüyanın görselini ve kozmik mesajını tek dokunuşla Instagram veya WhatsApp hikâyene aktar.',
        noteLeft: 'Özel tasarımlı hikâye kartı',
        noteRight: 'Instagram & WhatsApp uyumlu',
      },
    ],
  },
];

// Flatten groups into an indexed screen list while preserving group boundaries
const YAKORRA_GROUP_STARTS = [];
const YAKORRA_SCREENS = [];
YAKORRA_GROUPS.forEach((group, groupIdx) => {
  YAKORRA_GROUP_STARTS.push(YAKORRA_SCREENS.length);
  group.screens.forEach((screen, subIdx) => {
    YAKORRA_SCREENS.push({
      ...screen,
      groupIdx,
      groupName: group.name,
      groupSize: group.screens.length,
      subIdx,
    });
  });
});

const ssModal = document.getElementById('ssModal');
const ssModalClose = document.getElementById('ssModalClose');
const ssNotesLeft = document.getElementById('ssNotesLeft');
const ssNotesRight = document.getElementById('ssNotesRight');
const ssScreen = document.getElementById('ssScreen');
const ssCaption = document.getElementById('ssCaption');
const ssDots = document.getElementById('ssDots');
const ssPhone = document.getElementById('ssPhone');

const yakorraShowcase = document.getElementById('yakorraShowcase');
const showcaseStage = document.getElementById('showcaseStage');
const deviceDeck = document.getElementById('deviceDeck');

const inlineMeta = document.querySelector('.device-meta');
const inlineTitle = document.getElementById('inlineTitle');
const inlineDesc = document.getElementById('inlineDesc');
const inlineSubDots = document.getElementById('inlineSubDots');
const inlineCounter = document.getElementById('inlineCounter');
const chapterButtons = Array.from(document.querySelectorAll('#showcaseChapters .chapter'));
const mobilePillButtons = Array.from(document.querySelectorAll('#mobilePills .mobile-pill'));

let ssPreloaded = false;
function ssPreloadAll() {
  if (ssPreloaded) return;
  ssPreloaded = true;
  YAKORRA_SCREENS.forEach((screen) => {
    const img = new Image();
    img.src = screen.src;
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

function ssAnimatePush(container, oldFrame, newFrame, direction, onDone) {
  newFrame.style.transition = 'none';
  newFrame.style.transform = `translateX(${direction * 100}%)`;
  container.appendChild(newFrame);
  newFrame.offsetWidth; // force reflow
  newFrame.style.transition = '';

  requestAnimationFrame(() => {
    newFrame.style.transform = 'translateX(0)';
    oldFrame.style.transform = `translateX(${direction * -30}%)`;
    const oldScrim = oldFrame.querySelector('.ss-modal__frame-scrim');
    if (oldScrim) oldScrim.style.opacity = '0.35';
  });

  return setTimeout(() => {
    oldFrame.remove();
    onDone();
  }, 520);
}

// ---- 3D Spatial Phone Deck controller ----
let inlineIndex = 0;
let inlineRenderedGroup = -1;
let inlineMetaTimer = null;
let stageCards = [];
let activeTiltEl = null;

// Auto-advance timer (pauses cleanly on hover, touch, focus, or fullscreen modal)
const AUTO_INTERVAL_MS = 5200;
let autoTimer = null;
let autoResumeTimer = null;
let autoPausedByHover = false;
let autoPausedByModal = false;

function resetChapterProgress() {
  chapterButtons.forEach((btn) => btn.classList.remove('is-progressing'));
  if (autoPausedByHover || autoPausedByModal) return;
  const activeBtn = chapterButtons.find((btn) => btn.classList.contains('is-active'));
  if (!activeBtn) return;
  activeBtn.offsetWidth;
  activeBtn.classList.add('is-progressing');
}

function scheduleAutoAdvance() {
  clearTimeout(autoTimer);
  if (!deviceDeck || autoPausedByHover || autoPausedByModal) {
    yakorraShowcase?.classList.add('is-paused');
    return;
  }
  yakorraShowcase?.classList.remove('is-paused');
  resetChapterProgress();
  autoTimer = setTimeout(() => {
    inlineShow(inlineIndex + 1, 1, true);
  }, AUTO_INTERVAL_MS);
}

function pauseAutoTemporarily(ms) {
  clearTimeout(autoTimer);
  clearTimeout(autoResumeTimer);
  yakorraShowcase?.classList.add('is-paused');
  chapterButtons.forEach((btn) => btn.classList.remove('is-progressing'));
  autoResumeTimer = setTimeout(() => {
    scheduleAutoAdvance();
  }, ms);
}

function getRelativeSlot(cardIdx, activeIdx) {
  const n = YAKORRA_SCREENS.length;
  let d = (cardIdx - activeIdx + n) % n;
  if (d > n / 2) d -= n;
  if (d <= -2) return -2;
  if (d >= 2) return 2;
  return d;
}

function buildStageDeck() {
  if (!deviceDeck) return;
  deviceDeck.innerHTML = '';
  stageCards = YAKORRA_SCREENS.map((screen, i) => {
    const card = document.createElement('div');
    card.className = 'stage-card is-instant';
    card.dataset.index = String(i);
    card.dataset.pos = String(getRelativeSlot(i, 0));

    card.innerHTML = `
      <div class="device-tilt">
        <div class="device">
          <div class="device__screen">
            <img src="${screen.src}" alt="Yakorra — ${screen.caption}" class="device__img">
          </div>
          <div class="device__glare" aria-hidden="true"></div>
          <button type="button" class="device__expand" aria-label="Ekran görüntüsünü tam ekran büyüt">
            <svg width="15" height="15" viewBox="0 0 16 16" fill="none" aria-hidden="true">
              <path d="M10 2h4v4M6 14H2v-4M14 2L9.5 6.5M2 14l4.5-4.5" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round"/>
            </svg>
          </button>
        </div>
      </div>
    `;

    card.addEventListener('click', () => {
      const pos = Number(card.dataset.pos);
      if (pos === -1 || pos === 1) {
        inlineShow(i, pos);
      }
    });

    const expandBtn = card.querySelector('.device__expand');
    expandBtn?.addEventListener('click', (e) => {
      e.stopPropagation();
      ssOpen(i, expandBtn);
    });

    deviceDeck.appendChild(card);
    return card;
  });

  // Remove initial instant lock after first paint so subsequent moves glide in 3D
  requestAnimationFrame(() => {
    stageCards.forEach((c) => c.classList.remove('is-instant'));
  });
  activeTiltEl = stageCards[0]?.querySelector('.device-tilt') || null;
}

function inlineSyncDeck(activeIdx, instant) {
  const prevTilt = activeTiltEl;
  const wrappedCards = [];

  stageCards.forEach((card, i) => {
    const oldPos = Number(card.dataset.pos);
    const newPos = getRelativeSlot(i, activeIdx);
    const hiddenWrap = Math.abs(oldPos) === 2 && Math.abs(newPos) === 2 && oldPos !== newPos;

    if (instant || hiddenWrap) {
      card.classList.add('is-instant');
      wrappedCards.push(card);
    }
    card.dataset.pos = String(newPos);
    card.setAttribute('aria-hidden', newPos === 0 ? 'false' : 'true');
  });

  if (wrappedCards.length) {
    deviceDeck.offsetWidth; // commit silent off-stage repositioning
    requestAnimationFrame(() => {
      wrappedCards.forEach((c) => c.classList.remove('is-instant'));
    });
  }

  activeTiltEl = stageCards[activeIdx]?.querySelector('.device-tilt') || null;
  if (prevTilt && prevTilt !== activeTiltEl) {
    prevTilt.style.transform = '';
  }
}

function inlineSyncSubDots(screen) {
  if (!inlineSubDots) return;
  if (screen.groupSize <= 1) {
    inlineSubDots.innerHTML = '';
    inlineRenderedGroup = screen.groupIdx;
    return;
  }

  if (inlineRenderedGroup !== screen.groupIdx) {
    inlineSubDots.innerHTML = '';
    const startIdx = YAKORRA_GROUP_STARTS[screen.groupIdx];
    for (let i = 0; i < screen.groupSize; i++) {
      const targetIdx = startIdx + i;
      const dot = document.createElement('button');
      dot.type = 'button';
      dot.className = 'device-subdot';
      dot.setAttribute('aria-label', `${screen.groupName} — ${i + 1}. ekran`);
      dot.addEventListener('click', () => {
        inlineShow(targetIdx, targetIdx >= inlineIndex ? 1 : -1);
      });
      inlineSubDots.appendChild(dot);
    }
    inlineRenderedGroup = screen.groupIdx;
  }

  Array.from(inlineSubDots.children).forEach((dot, i) => {
    const active = i === screen.subIdx;
    dot.classList.toggle('is-active', active);
    dot.setAttribute('aria-current', active ? 'true' : 'false');
  });
}

function inlineSyncUI(index, animateMeta) {
  const screen = YAKORRA_SCREENS[index];
  if (animateMeta && inlineMeta) {
    clearTimeout(inlineMetaTimer);
    inlineMeta.classList.add('is-swapping');
    inlineMetaTimer = setTimeout(() => {
      if (inlineTitle) inlineTitle.textContent = screen.caption;
      if (inlineDesc) inlineDesc.textContent = screen.summary;
      inlineMeta.classList.remove('is-swapping');
    }, 110);
  } else {
    if (inlineTitle) inlineTitle.textContent = screen.caption;
    if (inlineDesc) inlineDesc.textContent = screen.summary;
  }

  if (inlineCounter) {
    inlineCounter.textContent = `${String(index + 1).padStart(2, '0')} / ${String(YAKORRA_SCREENS.length).padStart(2, '0')}`;
  }
  inlineSyncSubDots(screen);

  chapterButtons.forEach((btn) => {
    const active = Number(btn.dataset.group) === screen.groupIdx;
    btn.classList.toggle('is-active', active);
    btn.setAttribute('aria-selected', String(active));
  });
  mobilePillButtons.forEach((btn) => {
    const active = Number(btn.dataset.group) === screen.groupIdx;
    btn.classList.toggle('is-active', active);
    btn.setAttribute('aria-selected', String(active));
  });
}

function inlineShow(index, direction, fromAuto) {
  if (!deviceDeck) return;
  const newIndex = (index + YAKORRA_SCREENS.length) % YAKORRA_SCREENS.length;
  if (newIndex === inlineIndex && stageCards.length) return;

  inlineIndex = newIndex;
  inlineSyncDeck(inlineIndex, direction === 0);
  inlineSyncUI(inlineIndex, direction !== 0);

  if (fromAuto) {
    scheduleAutoAdvance();
  } else {
    pauseAutoTemporarily(7500);
  }
}

function inlineSelectGroup(groupIdx) {
  const start = YAKORRA_GROUP_STARTS[groupIdx];
  if (typeof start !== 'number') return;
  const curGroup = YAKORRA_SCREENS[inlineIndex].groupIdx;
  if (curGroup === groupIdx) {
    const groupSize = YAKORRA_GROUPS[groupIdx].screens.length;
    if (groupSize > 1) {
      const nextSub = (YAKORRA_SCREENS[inlineIndex].subIdx + 1) % groupSize;
      inlineShow(start + nextSub, 1);
    }
    return;
  }
  inlineShow(start, start >= inlineIndex ? 1 : -1);
}

if (deviceDeck) {
  ssPreloadAll();
  buildStageDeck();
  inlineSyncUI(0, false);
  scheduleAutoAdvance();

  chapterButtons.forEach((btn) => {
    btn.addEventListener('click', () => inlineSelectGroup(Number(btn.dataset.group)));
  });

  mobilePillButtons.forEach((btn) => {
    btn.addEventListener('click', () => inlineSelectGroup(Number(btn.dataset.group)));
  });

  document.getElementById('inlinePrev')?.addEventListener('click', () => inlineShow(inlineIndex - 1, -1));
  document.getElementById('inlineNext')?.addEventListener('click', () => inlineShow(inlineIndex + 1, 1));

  // Direct thumb swipe on the 3D phone deck
  let inlineTouchX = null;
  deviceDeck.addEventListener('touchstart', (e) => {
    inlineTouchX = e.touches[0].clientX;
    pauseAutoTemporarily(8000);
  }, { passive: true });
  deviceDeck.addEventListener('touchend', (e) => {
    if (inlineTouchX === null) return;
    const dx = e.changedTouches[0].clientX - inlineTouchX;
    if (Math.abs(dx) > 36) {
      inlineShow(dx > 0 ? inlineIndex - 1 : inlineIndex + 1, dx > 0 ? -1 : 1);
    }
    inlineTouchX = null;
  });

  // Desktop cursor moonlight spotlight + smooth 3D titanium phone tilt & glare
  const hasFinePointer = window.matchMedia('(pointer: fine)').matches;
  if (hasFinePointer && yakorraShowcase) {
    let targetRx = 0;
    let targetRy = 0;
    let curRx = 0;
    let curRy = 0;
    let tiltRaf = null;
    let pointerActive = false;

    const runTilt = () => {
      curRx += (targetRx - curRx) * 0.12;
      curRy += (targetRy - curRy) * 0.12;
      if (activeTiltEl) {
        activeTiltEl.style.transform = `rotateX(${curRx.toFixed(3)}deg) rotateY(${curRy.toFixed(3)}deg)`;
      }

      if (pointerActive || Math.abs(targetRx - curRx) > 0.02 || Math.abs(targetRy - curRy) > 0.02) {
        tiltRaf = requestAnimationFrame(runTilt);
      } else {
        if (activeTiltEl) activeTiltEl.style.transform = '';
        yakorraShowcase.classList.remove('is-tilting');
        tiltRaf = null;
      }
    };

    yakorraShowcase.addEventListener('mouseenter', () => {
      autoPausedByHover = true;
      clearTimeout(autoTimer);
      yakorraShowcase.classList.add('is-hovered', 'is-paused');
    });

    yakorraShowcase.addEventListener('mousemove', (e) => {
      const rect = yakorraShowcase.getBoundingClientRect();
      const px = ((e.clientX - rect.left) / rect.width) * 100;
      const py = ((e.clientY - rect.top) / rect.height) * 100;
      yakorraShowcase.style.setProperty('--mx', `${px.toFixed(1)}%`);
      yakorraShowcase.style.setProperty('--my', `${py.toFixed(1)}%`);

      if (showcaseStage) {
        const sRect = showcaseStage.getBoundingClientRect();
        const nx = Math.max(-1, Math.min(1, ((e.clientX - sRect.left) / sRect.width) * 2 - 1));
        const ny = Math.max(-1, Math.min(1, ((e.clientY - sRect.top) / sRect.height) * 2 - 1));
        targetRy = nx * 7.5;
        targetRx = -ny * 5.5;
        yakorraShowcase.style.setProperty('--gx', `${(50 + nx * 38).toFixed(1)}%`);
        yakorraShowcase.style.setProperty('--gy', `${(35 + ny * 35).toFixed(1)}%`);
        pointerActive = true;
        yakorraShowcase.classList.add('is-tilting');
        if (tiltRaf === null) tiltRaf = requestAnimationFrame(runTilt);
      }
    });

    yakorraShowcase.addEventListener('mouseleave', () => {
      pointerActive = false;
      targetRx = 0;
      targetRy = 0;
      yakorraShowcase.classList.remove('is-hovered');
      autoPausedByHover = false;
      scheduleAutoAdvance();
      if (tiltRaf === null) tiltRaf = requestAnimationFrame(runTilt);
    });
  }
}

// ---- Fullscreen modal gallery controller ----
let ssIndex = 0;
let ssCurrentFrame = null;
let ssAnimating = false;
let ssAnimTimer = null;
let ssLastTrigger = null;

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

  requestAnimationFrame(() => {
    requestAnimationFrame(() => note.classList.add('is-visible'));
  });
}

function ssShow(index, direction) {
  const newIndex = (index + YAKORRA_SCREENS.length) % YAKORRA_SCREENS.length;
  if (!ssScreen || (newIndex === ssIndex && ssCurrentFrame) || ssAnimating) return;

  const screen = YAKORRA_SCREENS[newIndex];
  ssIndex = newIndex;
  if (ssCaption) ssCaption.textContent = `${screen.groupName} · ${screen.caption} (${ssIndex + 1}/${YAKORRA_SCREENS.length})`;
  Array.from(ssDots?.children || []).forEach((dot, i) => {
    const active = i === ssIndex;
    dot.classList.toggle('is-active', active);
    dot.setAttribute('aria-current', active ? 'true' : 'false');
  });
  ssRenderNote(ssNotesLeft, 'left', screen.noteLeft);
  ssRenderNote(ssNotesRight, 'right', screen.noteRight);

  const newFrame = ssMakeFrame(screen);

  if (!direction || !ssCurrentFrame) {
    ssScreen.innerHTML = '';
    ssScreen.appendChild(newFrame);
    ssCurrentFrame = newFrame;
    return;
  }

  const oldFrame = ssCurrentFrame;
  ssAnimating = true;
  clearTimeout(ssAnimTimer);
  ssAnimTimer = ssAnimatePush(ssScreen, oldFrame, newFrame, direction, () => {
    ssCurrentFrame = newFrame;
    ssAnimating = false;
  });
}

function ssGetFocusable() {
  if (!ssModal) return [];
  return Array.from(
    ssModal.querySelectorAll('button:not([disabled]), [href], [tabindex]:not([tabindex="-1"])')
  );
}

function ssOpen(startIndex, triggerEl) {
  if (!ssModal) return;
  autoPausedByModal = true;
  clearTimeout(autoTimer);
  yakorraShowcase?.classList.add('is-paused');
  ssLastTrigger = triggerEl || document.activeElement;
  ssPreloadAll();
  ssBuildDots();
  clearTimeout(ssAnimTimer);
  ssAnimating = false;
  ssIndex = -1;
  ssCurrentFrame = null;
  ssShow(typeof startIndex === 'number' ? startIndex : inlineIndex);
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
  // Sync 3D phone deck to whichever screen the user finished viewing in fullscreen
  if (deviceDeck && ssIndex >= 0 && ssIndex !== inlineIndex) {
    inlineShow(ssIndex, 0);
  }
  autoPausedByModal = false;
  scheduleAutoAdvance();
  if (ssLastTrigger && typeof ssLastTrigger.focus === 'function') {
    ssLastTrigger.focus();
  }
}

const ssTriggerBtn = document.getElementById('ssTriggerBtn');
ssTriggerBtn?.addEventListener('click', () => ssOpen(inlineIndex, ssTriggerBtn));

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

// Touch swipe support inside fullscreen modal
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
