/* =========================================================
   DJ TAMANO — interactions & scroll choreography
   GSAP + ScrollTrigger + Lenis. Everything degrades to a
   static, fully readable page without JS / reduced motion.
   ========================================================= */
(() => {
  'use strict';

  const $ = (s, c = document) => c.querySelector(s);
  const $$ = (s, c = document) => Array.from(c.querySelectorAll(s));
  const root = document.documentElement;
  const reduce = window.matchMedia('(prefers-reduced-motion: reduce)').matches;

  async function showFollowers() {
    const row = $('#ig-followers');
    if (!row) return;
    const response = await fetch('/api/instagram/followers');
    if (!response.ok) return;
    const { followers_count: count } = await response.json();
    if (!Number.isSafeInteger(count) || count < 0) return;

    const el = $('b span', row);
    const compact = count >= 1000;
    const target = compact ? Math.floor(count / 100) / 10 : count;
    const render = value => { el.textContent = value.toFixed(compact ? 1 : 0); };
    render(target);
    if (compact) el.after('K+');
    row.style.removeProperty('visibility');
    if (reduce || !window.gsap || !window.ScrollTrigger) return;
    const counter = { value: 0 };
    gsap.to(counter, {
      value: target, duration: 1.8, ease: 'power3.out',
      scrollTrigger: { trigger: el, start: 'top 92%' },
      onUpdate: () => render(counter.value),
    });
  }
  showFollowers().catch(() => {});
  const finePointer = window.matchMedia('(hover: hover) and (pointer: fine)').matches;


  /* ---------- static bits (always) ---------- */
  $$('[data-year]').forEach((el) => { el.textContent = new Date().getFullYear(); });

  const WA_TEXT = 'היי תמנו, הגעתי מהאתר ואשמח לבדוק תאריך לאירוע 🎶';
  $$('[data-wa]').forEach(a => {
    a.href = 'https://wa.me/972547619626?text=' + encodeURIComponent(WA_TEXT);
  });

  /* ---------- entry and Afro House background music ---------- */
  const enterOverlay = $('#enter-overlay');
  const heroVideo = $('#hero-video');
  const heroSound = $('#hero-sound');
  const galleryDialog = $('#gallery-video-dialog');
  let overlayActive = Boolean(enterOverlay);
  let onOverlayDismissed = null;

  if (heroVideo && heroSound) {
    // The intro stays silent; scrolling music can start once browser audio is permitted.
    const scrollSound = heroSound.cloneNode(true);
    scrollSound.id = 'scroll-sound';
    scrollSound.classList.add('scroll-sound');
    scrollSound.hidden = true;
    document.body.appendChild(scrollSound);
    const buttons = [heroSound, scrollSound];
    let visible = true;
    let userMuted = false;
    let context, gain, source, audioLoad;
    const fades = new WeakMap();
    const fadeSeconds = 0.9;
    heroVideo.defaultMuted = true;
    heroVideo.muted = true;

    const loadVideo = () => {
      if (!heroVideo.hasAttribute('src')) {
        heroVideo.src = matchMedia('(max-width: 768px)').matches
          ? heroVideo.dataset.mobile : heroVideo.dataset.src;
      }
    };
    const soundWanted = () => !overlayActive && !userMuted && !document.hidden && !galleryDialog?.open;
    const audioReady = () => Boolean(source && context?.state === 'running');

    const syncSoundUi = () => {
      buttons.forEach(button => {
        const on = !overlayActive && !userMuted && audioReady();
        button.classList.toggle('is-unmuted', on);
        button.setAttribute('aria-pressed', String(on));
        button.setAttribute('aria-label', on ? 'השתקת מוזיקת Afro House' : 'הפעלת מוזיקת Afro House');
        const label = $('.hero__sound-label', button);
        if (label) label.textContent = on ? 'השתק' : 'מוזיקה';
      });
      scrollSound.hidden = overlayActive || visible;
    };

    // Keep each gain ramp continuous even if the visitor changes scroll direction mid-fade.
    const fadeGain = (node, target, immediate = false) => {
      if (!context || !node) return;
      const param = node.gain;
      const now = context.currentTime;
      const previous = fades.get(node);
      if (!immediate && previous?.target === target) return;
      let level = param.value;
      if (previous) {
        const progress = previous.duration ? Math.max(0, Math.min(1, (now - previous.start) / previous.duration)) : 1;
        level = previous.from + (previous.target - previous.from) * progress;
      }
      param.cancelScheduledValues(now);
      param.setValueAtTime(immediate ? target : level, now);
      if (!immediate) param.linearRampToValueAtTime(target, now + fadeSeconds);
      fades.set(node, { from: immediate ? target : level, target, start: now, duration: immediate ? 0 : fadeSeconds });
    };

    const updateMix = () => {
      // Only the background music is routed to the audio output.
      // A manual mute or a hidden tab must become silent immediately.
      const active = soundWanted();
      // The logo intro is silent, but the Afro House track may play on the entire page afterwards.
      fadeGain(gain, active && source ? 0.16 : 0, !active);
    };

    const unlockBackground = () => {
      // Resume when a qualifying user gesture permits sound (also on iOS).
      const AudioContext = window.AudioContext || window.webkitAudioContext;
      if (!AudioContext) return;
      try {
        if (!context || context.state === 'closed') {
          source = null;
          audioLoad = null;
          context = new AudioContext();
          context.addEventListener('statechange', () => { updateMix(); syncSoundUi(); });
          gain = context.createGain();
          gain.gain.value = 0;
          gain.connect(context.destination);
        }
        if (context.state !== 'running') context.resume().then(syncSoundUi).catch(() => {});
        if (!audioLoad) {
          audioLoad = fetch('/assets/audio/scroll-afro-house.mp3')
            .then(response => {
              if (!response.ok) throw new Error('Background audio unavailable');
              return response.arrayBuffer();
            })
            .then(bytes => context.decodeAudioData(bytes))
            .then(buffer => {
              source = context.createBufferSource();
              source.buffer = buffer;
              source.loop = true;
              source.connect(gain);
              source.start();
              updateMix();
              syncSoundUi();
            }).catch(() => {
              // Only show the on state after the file has decoded and the source has started.
              source = null;
              audioLoad = null;
              updateMix();
              syncSoundUi();
            });
        }
      } catch (_) { /* Audio is optional; navigation must remain usable. */ }
      updateMix();
    };

    const syncPlayback = () => {
      if (overlayActive) return;
      // The video never contributes audio, even when the music button is enabled.
      heroVideo.muted = true;
      updateMix();
      if (document.hidden || galleryDialog?.open) {
        heroVideo.pause();
      } else if (!reduce && !navigator.connection?.saveData) {
        loadVideo();
        if (heroVideo.paused) heroVideo.play().catch(() => {});
      }
      syncSoundUi();
    };

    galleryDialog?.addEventListener('gallery-video-state', syncPlayback);

    const dismissEnterOverlay = () => {
      if (!overlayActive) return;
      overlayActive = false;
      onOverlayDismissed?.();
      if (soundWanted()) unlockBackground();
      syncPlayback();
    };
    document.addEventListener('tamano-intro-finished', dismissEnterOverlay, { once: true });

    buttons.forEach(button => {
      button.addEventListener('touchstart', e => e.stopPropagation(), { passive: true });
      button.addEventListener('click', e => {
        e.stopPropagation();
        // A failed or still-loading source must not turn a request to play into a mute.
        userMuted = audioReady() ? !userMuted : false;
        if (!userMuted) unlockBackground();
        syncPlayback();
      });
    });
    // Recover from browser autoplay restrictions on the next intentional interaction.
    const recoverAudio = e => {
      if (!soundWanted() || e.target?.closest?.('#hero-sound, #scroll-sound')) return;
      if (!context || context.state !== 'running' || !audioLoad) unlockBackground();
    };
    document.addEventListener('pointerdown', recoverAudio, { passive: true });
    document.addEventListener('pointerup', recoverAudio, { passive: true });
    document.addEventListener('click', recoverAudio);
    document.addEventListener('touchend', recoverAudio, { passive: true });
    document.addEventListener('keydown', recoverAudio);
    document.addEventListener('visibilitychange', () => {
      if (soundWanted() && context?.state !== 'running') context?.resume().catch(() => {});
      syncPlayback();
    });
    window.addEventListener('pageshow', () => {
      if (soundWanted() && context && context.state !== 'running') context.resume().catch(() => {});
      syncPlayback();
    });
    if ('IntersectionObserver' in window) {
      new IntersectionObserver(([entry]) => {
        visible = entry.isIntersecting && entry.intersectionRatio >= 0.3;
        syncPlayback();
      }, { threshold: 0.3 }).observe(heroVideo);
    } else {
      window.addEventListener('scroll', () => {
        const bounds = heroVideo.getBoundingClientRect();
        visible = bounds.bottom > bounds.height * 0.3;
        syncPlayback();
      }, { passive: true });
    }

    if (overlayActive) {
      if (!navigator.connection?.saveData && !reduce) {
        loadVideo();
        heroVideo.muted = true;
        heroVideo.play().catch(() => {});
      }
      syncSoundUi();
    } else {
      if (soundWanted()) unlockBackground();
      syncPlayback();
    }
  }

  const compact = window.matchMedia('(max-width: 768px)');
  const motion = !!(window.gsap && window.ScrollTrigger) && !reduce;
  let lenis = null;

  // The high-quality reel streams only when opened. Native HLS on Safari;
  // HLS.js on other supported browsers; a Full HD MP4 is the fallback.
  const reelTrigger = $('[data-gallery-video]');
  const reelVideo = $('.reel-dialog__video');
  if (reelTrigger && galleryDialog && reelVideo && typeof galleryDialog.showModal === 'function') {
    let hls, hlsLibrary, generation = 0, startupTimer, fallbackActive = false;
    const play = () => reelVideo.play().catch(() => {});
    const destroyHls = () => { if (hls) { hls.destroy(); hls = null; } };
    const clearStartup = () => { clearTimeout(startupTimer); };
    const useFallback = () => {
      if (!galleryDialog.open || fallbackActive) return;
      fallbackActive = true;
      clearStartup();
      destroyHls();
      reelVideo.src = reelVideo.dataset.src;
      play();
    };
    const loadHlsLibrary = () => {
      if (window.Hls) return Promise.resolve(window.Hls);
      if (!hlsLibrary) {
        hlsLibrary = new Promise((resolve, reject) => {
          const script = document.createElement('script');
          script.src = 'https://cdn.jsdelivr.net/npm/hls.js@1.5.18/dist/hls.min.js';
          script.async = true;
          script.onload = () => window.Hls ? resolve(window.Hls) : reject(new Error('HLS unavailable'));
          script.onerror = () => reject(new Error('HLS unavailable'));
          document.head.appendChild(script);
        }).catch(error => { hlsLibrary = null; throw error; });
      }
      return hlsLibrary;
    };
    reelVideo.addEventListener('loadeddata', clearStartup);
    reelVideo.addEventListener('error', useFallback);
    reelTrigger.addEventListener('click', async event => {
      if (event.ctrlKey || event.metaKey || event.shiftKey || event.altKey) return;
      event.preventDefault();
      if (galleryDialog.open) return;
      const ticket = ++generation;
      fallbackActive = false;
      reelVideo.muted = true;
      galleryDialog.showModal();
      lenis?.stop();
      galleryDialog.dispatchEvent(new Event('gallery-video-state'));
      startupTimer = setTimeout(useFallback, 15000);
      if (navigator.connection?.saveData) { useFallback(); return; }
      if (reelVideo.canPlayType('application/vnd.apple.mpegurl')) {
        reelVideo.src = reelVideo.dataset.hls;
        play();
        return;
      }
      try {
        const Hls = await loadHlsLibrary();
        if (!galleryDialog.open || ticket !== generation || fallbackActive) return;
        if (!Hls.isSupported()) { useFallback(); return; }
        hls = new Hls({ maxBufferLength: 12, maxMaxBufferLength: 24 });
        hls.on(Hls.Events.ERROR, (_, data) => { if (data.fatal) useFallback(); });
        hls.on(Hls.Events.MANIFEST_PARSED, play);
        hls.on(Hls.Events.MEDIA_ATTACHED, () => hls?.loadSource(reelVideo.dataset.hls));
        hls.attachMedia(reelVideo);
      } catch (_) {
        if (ticket === generation) useFallback();
      }
    });
    $('[data-gallery-close]', galleryDialog)?.addEventListener('click', () => galleryDialog.close());
    galleryDialog.addEventListener('click', event => {
      if (event.target !== galleryDialog) return;
      const rect = galleryDialog.getBoundingClientRect();
      if (event.clientX < rect.left || event.clientX > rect.right || event.clientY < rect.top || event.clientY > rect.bottom) galleryDialog.close();
    });
    galleryDialog.addEventListener('close', () => {
      generation++;
      clearStartup();
      reelVideo.pause();
      destroyHls();
      reelVideo.removeAttribute('src');
      reelVideo.load();
      if (!overlayActive) lenis?.start();
      galleryDialog.dispatchEvent(new Event('gallery-video-state'));
      reelTrigger.focus({ preventScroll: true });
    });
  }

  /* ---------- smooth scroll ---------- */
  if (motion) {
    gsap.registerPlugin(ScrollTrigger);
    ScrollTrigger.config({ ignoreMobileResize: true });

    if (window.Lenis && !compact.matches) {
      lenis = new Lenis({ lerp: 0.085, wheelMultiplier: 1, smoothWheel: true });
      lenis.on('scroll', ScrollTrigger.update);
      gsap.ticker.add((t) => lenis.raf(t * 1000));
      gsap.ticker.lagSmoothing(0);
      if (overlayActive) {
        lenis.stop();
        onOverlayDismissed = () => lenis.start();
      }
    }

    if ('scrollRestoration' in history) history.scrollRestoration = 'manual';
    if (!location.hash) window.scrollTo(0, 0);
  } else {
    root.classList.add('no-motion');
  }

  const scrollToTarget = (target) => {
    const el = typeof target === 'string' ? (target === '#top' ? 0 : $(target)) : target;
    if (el === null || el === undefined) return;
    const offset = compact.matches && el ? -nav.offsetHeight : 0;
    if (lenis) {
      lenis.scrollTo(el, { offset, duration: 1.6, easing: (t) => 1 - Math.pow(1 - t, 4) });
    } else {
      const top = el === 0 ? 0 : el.getBoundingClientRect().top + window.scrollY;
      window.scrollTo({ top: top + offset, behavior: reduce ? 'auto' : 'smooth' });
    }
  };

  /* ---------- mobile menu ---------- */
  const nav = $('#nav');
  const burger = $('.burger');
  if ('IntersectionObserver' in window) {
    const overlapping = new Set();
    const observer = new IntersectionObserver(entries => {
      for (const entry of entries) {
        if (entry.isIntersecting) overlapping.add(entry.target);
        else overlapping.delete(entry.target);
      }
      root.classList.toggle('contact-active', overlapping.size > 0);
    }, {rootMargin: '0px 0px 85px 0px'});
    $$('#contact, .svc__cta, .process__head, .testimonials__cta').forEach(el => observer.observe(el));
  }
  const menu = $('#menu');
  let menuOpen = false;

  const openMenu = () => {
    menuOpen = true;
    root.classList.add('menu-active');
    menu.hidden = false;
    nav.classList.remove('is-hidden');
    requestAnimationFrame(() => requestAnimationFrame(() => menu.classList.add('is-open')));
    burger.setAttribute('aria-expanded', 'true');
    burger.setAttribute('aria-label', 'סגירת תפריט');
    if (lenis) lenis.stop(); else document.body.style.overflow = 'hidden';
    setTimeout(() => { if (menuOpen) $('a', menu)?.focus({ preventScroll: true }); }, 350);
  };
  const closeMenu = (returnFocus = false) => {
    if (!menuOpen) return;
    menuOpen = false;
    root.classList.remove('menu-active');
    menu.classList.remove('is-open');
    burger.setAttribute('aria-expanded', 'false');
    burger.setAttribute('aria-label', 'פתיחת תפריט');
    if (lenis) lenis.start(); else document.body.style.overflow = '';
    if (returnFocus) burger.focus({ preventScroll: true });
    setTimeout(() => { if (!menuOpen) menu.hidden = true; }, 800);
  };
  burger.addEventListener('click', () => (menuOpen ? closeMenu(true) : openMenu()));
  document.addEventListener('keydown', (e) => { if (e.key === 'Escape') closeMenu(true); });

  document.addEventListener('keydown', (event) => {
    if (!menuOpen || event.key !== 'Tab') return;
    const last = $$('a', menu).at(-1);
    if (event.shiftKey && document.activeElement === burger) {
      event.preventDefault();
      last.focus();
    } else if (!event.shiftKey && document.activeElement === last) {
      event.preventDefault();
      burger.focus();
    }
  });

  /* ---------- in-page links ---------- */
  $$('a[href^="#"]').forEach((a) => {
    a.addEventListener('click', (e) => {
      const id = a.getAttribute('href');
      if (id.length < 2) return;
      if (id !== '#top' && !$(id)) return;
      e.preventDefault();
      closeMenu();
      scrollToTarget(id);
    });
  });

  // Keep the native horizontal gallery reachable by keyboard on compact screens.
  const galleryTrack = $('.hgallery__track');
  const syncGalleryAccess = () => {
    if (compact.matches) {
      galleryTrack.tabIndex = 0;
      galleryTrack.setAttribute('role', 'group');
      galleryTrack.setAttribute('aria-label', $('.hgallery__head h2').textContent.trim());
    } else if (galleryTrack.hasAttribute('tabindex')) {
      galleryTrack.removeAttribute('tabindex');
      galleryTrack.removeAttribute('role');
      galleryTrack.removeAttribute('aria-label');
      galleryTrack.scrollLeft = 0;
    }
  };
  syncGalleryAccess();
  compact.addEventListener('change', syncGalleryAccess);
  if (!motion) {
    const syncCompactControls = () => {
      const y = window.scrollY;
      nav.classList.toggle('is-solid', compact.matches && y > 40);
      $('.wa-float').classList.toggle('is-visible', compact.matches &&
        y > $('.hero').offsetHeight && y + innerHeight < document.body.scrollHeight - 140);
    };
    syncCompactControls();
    compact.addEventListener('change', syncCompactControls);
    window.addEventListener('scroll', syncCompactControls, { passive: true });
    return;
  }

  /* =========================================================
     MOTION
     ========================================================= */

  /* ---------- custom cursor ---------- */
  if (finePointer) {
    root.classList.add('has-cursor');
    const cur = $('.cursor');
    const dot = $('.cursor__dot');
    const ring = $('.cursor__ring');
    const label = $('.cursor__label');
    cur.classList.add('is-hidden');
    gsap.set([dot, ring], { xPercent: -50, yPercent: -50 });
    const dx = gsap.quickTo(dot, 'x', { duration: 0.12, ease: 'power3' });
    const dy = gsap.quickTo(dot, 'y', { duration: 0.12, ease: 'power3' });
    const rx = gsap.quickTo(ring, 'x', { duration: 0.5, ease: 'power3' });
    const ry = gsap.quickTo(ring, 'y', { duration: 0.5, ease: 'power3' });
    window.addEventListener('pointermove', (e) => {
      dx(e.clientX); dy(e.clientY); rx(e.clientX); ry(e.clientY);
      cur.classList.remove('is-hidden');
    }, { passive: true });
    document.documentElement.addEventListener('mouseleave', () => cur.classList.add('is-hidden'));
    document.addEventListener('pointerover', (e) => {
      const t = e.target.closest('[data-cursor], a, button');
      const text = t && t.dataset.cursor ? t.dataset.cursor : '';
      cur.classList.toggle('is-label', !!text);
      cur.classList.toggle('is-hover', !!t && !text);
      if (text) label.textContent = text;
    });

    /* magnetic buttons */
    $$('.magnetic').forEach((el) => {
      const xTo = gsap.quickTo(el, 'x', { duration: 0.6, ease: 'power3' });
      const yTo = gsap.quickTo(el, 'y', { duration: 0.6, ease: 'power3' });
      el.addEventListener('pointermove', (e) => {
        const r = el.getBoundingClientRect();
        xTo((e.clientX - (r.left + r.width / 2)) * 0.28);
        yTo((e.clientY - (r.top + r.height / 2)) * 0.38);
      });
      el.addEventListener('pointerleave', () => {
        gsap.to(el, { x: 0, y: 0, duration: 0.9, ease: 'elastic.out(1, .4)', overwrite: true });
      });
    });
  }

  /* ---------- HERO: lightweight desktop scroll reveal ---------- */
  const hero = $('.hero');
  const desktop = gsap.matchMedia();
  const desktopQuery = '(min-width: 769px)';
  let heroTl;
  desktop.add(desktopQuery, () => {
    // Reveal the hero content over the clean opening video as the visitor scrolls.
    heroTl = gsap.timeline({
      defaults: { ease: 'none' },
      scrollTrigger: {
        trigger: hero,
        start: 'top top',
        end: () => '+=' + Math.round(window.innerHeight * 0.72),
        pin: true,
        scrub: 0.25,
      },
    });
    heroTl
      .fromTo('.hero__intro', { autoAlpha: 1 }, { autoAlpha: 0, duration: 0.28 }, 0)
      .fromTo('.hero__content', { autoAlpha: 0, y: 12 },
        { autoAlpha: 1, y: 0, duration: 0.43, ease: 'power1.out' }, 0.54)
      .to({}, { duration: 0.12 });

    return () => { heroTl = null; };
  });

  /* rotating badge — speeds up with scroll velocity */
  const badgeRing = $('.badge__ring');
  const badgeSpin = gsap.to(badgeRing, { rotate: 360, duration: 14, ease: 'none', repeat: -1, transformOrigin: '50% 50%' });

  /* ---------- MARQUEES (Hebrew band flows left→right, the RTL reading direction) ---------- */
  const marqueeTweens = $$('.marquee').map((mq) => {
    const track = $('.marquee__track', mq);
    const toRight = mq.dataset.dir !== 'left';
    const duration = parseFloat(mq.dataset.speed) || 28;
    // In an RTL container the track hangs off to the left; shifting it by +50% swaps the two identical halves.
    return gsap.fromTo(track, { xPercent: toRight ? 0 : 50 }, { xPercent: toRight ? 50 : 0, duration, ease: 'none', repeat: -1 });
  });

  /* ---------- generic reveals ---------- */
  $$('[data-lines]').forEach((el) => {
    gsap.from($$('.line > span', el), {
      yPercent: 112, duration: 1.25, ease: 'expo.out', stagger: 0.1,
      scrollTrigger: { trigger: el, start: 'top 86%' },
    });
  });
  $$('[data-reveal]').forEach((el) => {
    gsap.from(el, {
      opacity: 0, y: 40, duration: 1.1, ease: 'power3.out',
      scrollTrigger: { trigger: el, start: 'top 92%' },
    });
  });

  /* ---------- ABOUT: words light up as you read ---------- */
  const splitWords = (el) => {
    const walker = document.createTreeWalker(el, NodeFilter.SHOW_TEXT);
    const nodes = [];
    while (walker.nextNode()) nodes.push(walker.currentNode);
    nodes.forEach((n) => {
      const frag = document.createDocumentFragment();
      n.textContent.split(/(\s+)/).forEach((part) => {
        if (!part) return;
        if (/^\s+$/.test(part)) { frag.append(document.createTextNode(' ')); return; }
        const s = document.createElement('span');
        s.className = 'w';
        s.textContent = part;
        frag.append(s);
      });
      n.replaceWith(frag);
    });
    return $$('.w', el);
  };
  $$('[data-words]').forEach((el) => {
    const words = splitWords(el);
    gsap.fromTo(words, { opacity: 0.13 }, {
      opacity: 1, ease: 'none', stagger: 0.08,
      scrollTrigger: { trigger: el, start: 'top 82%', end: 'bottom 48%', scrub: true },
    });
  });

  $$('[data-clip]').forEach((el) => {
    const img = $('img', el);
    const tl = gsap.timeline({ scrollTrigger: { trigger: el, start: 'top 85%' } });
    tl.fromTo(el, { clipPath: 'inset(100% 0% 0% 0% round 24px)' }, { clipPath: 'inset(0% 0% 0% 0% round 24px)', duration: 1.4, ease: 'expo.inOut' })
      .from(img, { scale: 1.35, duration: 1.8, ease: 'expo.out' }, 0.2);
  });

  /* ---------- SERVICES: stacking cards ---------- */
  const cards = $$('.svc');
  const cardTop = (i) => {
    const navH = parseFloat(getComputedStyle(root).getPropertyValue('--nav-h')) || 76;
    return Math.round(navH + window.innerHeight * 0.02 + i * 18);
  };
  const lastCard = cards[cards.length - 1];
  desktop.add(desktopQuery, () => {
    cards.forEach((card, i) => {
      const inner = $('.svc__inner', card);
      const img = $('.svc__media img', card);
      if (img) {
        gsap.fromTo(img, { yPercent: -5 }, {
          yPercent: 5, ease: 'none',
          scrollTrigger: { trigger: card, start: 'top bottom', end: () => 'top top+=' + cardTop(i), scrub: true, invalidateOnRefresh: true },
        });
      }
      if (i === cards.length - 1) return;
      ScrollTrigger.create({
        trigger: card,
        start: () => 'top top+=' + cardTop(i),
        endTrigger: lastCard,
        end: () => 'top top+=' + cardTop(cards.length - 1),
        pin: true,
        pinSpacing: false,
        invalidateOnRefresh: true,
      });
      const next = cards[i + 1];
      const tl = gsap.timeline({
        defaults: { ease: 'none' },
        scrollTrigger: { trigger: next, start: 'top bottom', end: () => 'top top+=' + cardTop(i + 1), scrub: true, invalidateOnRefresh: true },
      });
      tl.to(inner, { scale: 0.92 }, 0)
        .to($('.svc__dim', card), { opacity: 0.55 }, 0);
    });

  });

  /* ---------- GALLERY: horizontal scroll in reading direction ---------- */
  const gal = $('.hgallery');
  const gTrack = $('.hgallery__track');
  const gCards = $$('.hcard', gTrack).map((el) => ({ el, img: $('img', el) }));
  const gCount = $('.hgallery__count b');
  const gTotal = $('.hgallery__total');
  const gBar = $('.hgallery__bar i');
  const photoCount = gCards.filter((c) => c.img).length;
  if (gTotal) gTotal.textContent = String(photoCount).padStart(2, '0');

  const gDist = () => Math.max(0, gTrack.scrollWidth - window.innerWidth);
  const parallaxCards = () => {
    const vw = window.innerWidth;
    gCards.forEach(({ el, img }) => {
      if (!img) return;
      const r = el.getBoundingClientRect();
      if (r.right < -100 || r.left > vw + 100) return;
      const p = (r.left + r.width / 2) / vw - 0.5; // -0.5 … 0.5
      // Move the frame for full-length portraits so zoom never crops faces.
      if (el.classList.contains('hcard--full')) {
        img.parentElement.style.transform = `translateX(${Math.max(-5, Math.min(5, p * -14))}%)`;
      } else {
        img.style.transform = `translate3d(${(p * -14).toFixed(2)}%,0,0) scale(1.2)`;
      }
    });
  };
  let skewTrack;
  desktop.add(desktopQuery, () => {
    const galTl = gsap.timeline({
      defaults: { ease: 'none' },
      scrollTrigger: {
        trigger: gal,
        start: 'top top',
        end: () => '+=' + gDist(),
        pin: true,
        scrub: 0.7,
        invalidateOnRefresh: true,
        anticipatePin: 1,
        onUpdate: (self) => {
          const idx = Math.min(photoCount, Math.floor(self.progress * photoCount) + 1);
          if (gCount) gCount.textContent = String(idx).padStart(2, '0');
          if (gBar) gBar.style.transform = `scaleX(${self.progress})`;
        },
      },
    });
    // RTL: the track starts flush right and travels right (+x), revealing what sits to its left.
    galTl.to(gTrack, { x: () => gDist() }, 0)
         .to('.hgallery__bgword', { x: () => -gDist() * 0.35 }, 0);
    const updateCards = () => {
      const st = galTl.scrollTrigger;
      if (st && (st.isActive || Math.abs(st.progress - 0.5) < 0.6)) parallaxCards();
    };
    gsap.ticker.add(updateCards);
    gsap.from($$('.hcard', gTrack).slice(0, 4), {
      y: 80, opacity: 0, duration: 1.2, ease: 'expo.out', stagger: 0.08,
      scrollTrigger: { trigger: gal, start: 'top 70%' },
    });
    skewTrack = gsap.quickTo(gTrack, 'skewX', { duration: 0.5, ease: 'power3' });

    return () => {
      gsap.ticker.remove(updateCards);
      skewTrack = null;
      gTrack.style.removeProperty('transform');
      for (const {img} of gCards) {
        img?.style.removeProperty('transform');
        img?.parentElement.style.removeProperty('transform');
      }
    };
  });

  /* ---------- PROCESS ---------- */
  gsap.fromTo('.process__line i', { scaleY: 0 }, {
    scaleY: 1, ease: 'none',
    scrollTrigger: { trigger: '.steps', start: 'top 62%', end: 'bottom 62%', scrub: true },
  });
  $$('.step').forEach((step) => {
    ScrollTrigger.create({
      trigger: step, start: 'top 62%',
      onEnter: () => step.classList.add('is-active'),
      onLeaveBack: () => step.classList.remove('is-active'),
    });
    gsap.from(step.children, {
      opacity: 0, y: 36, duration: 1, ease: 'power3.out', stagger: 0.08,
      scrollTrigger: { trigger: step, start: 'top 85%' },
    });
  });

  /* ---------- FOOTER word ---------- */
  gsap.from('.footer__word span', {
    yPercent: 100, ease: 'none', stagger: 0.08,
    scrollTrigger: { trigger: '.footer', start: 'top bottom', end: 'bottom bottom', scrub: true },
  });

  /* ---------- NOW PLAYING + nav state (one global listener) ---------- */
  const np = $('.np');
  const npFill = $('.np__bar i');
  const npCur = $('.np__cur');
  const npNum = $('.np__num');
  const npName = $('.np__name');
  const npEq = $('.np__eq');
  const waFloat = $('.wa-float');
  const tracks = $$('[data-track]');
  const navLinks = $$('.nav__links a');
  const processSec = $('.process');
  const TOTAL_SEC = 4 * 60 + 20;
  let activeTrack = -1;

  const fmt = (s) => `${String(Math.floor(s / 60)).padStart(2, '0')}:${String(Math.floor(s % 60)).padStart(2, '0')}`;
  const setTrack = (i) => {
    if (i === activeTrack) return;
    activeTrack = i;
    const sec = tracks[i];
    npNum.textContent = sec.dataset.track;
    npName.textContent = sec.dataset.trackName;
    navLinks.forEach((a) => a.classList.toggle('is-active', a.getAttribute('href') === '#' + sec.id));
  };

  const speeds = [...marqueeTweens, badgeSpin].map(tween =>
    gsap.quickTo(tween, 'timeScale', { duration: .25, ease: 'power2.out' }));
  let lastY = 0;
  ScrollTrigger.create({
    start: 0,
    end: 'max',
    onUpdate: (self) => {
      const y = self.scroll();
      const v = self.getVelocity();
      const vh = window.innerHeight;

      // scroll position as track time
      npFill.style.transform = `scaleX(${self.progress})`;
      npCur.textContent = fmt(self.progress * TOTAL_SEC);

      // current section
      const mid = vh * 0.5;
      for (let i = tracks.length - 1; i >= 0; i--) {
        if (tracks[i].getBoundingClientRect().top <= mid) { setTrack(i); break; }
      }

      // nav: hide on the way down, show on the way up
      if (!menuOpen) {
        nav.classList.toggle('is-hidden', y > lastY && y > vh * 0.4);
        nav.classList.toggle('is-solid', y > 40);
      }
      lastY = y;
      const pr = processSec.getBoundingClientRect();
      const navMid = 38;
      nav.classList.toggle('on-light', pr.top <= navMid && pr.bottom >= navMid);

      // floating widgets: only between the end of the hero and the footer
      const heroEnd = heroTl?.scrollTrigger?.end ?? hero.offsetHeight * 0.55;
      const nearEnd = ScrollTrigger.maxScroll(window) - y < 140;
      const showFloat = y > heroEnd + vh * 0.45 && !nearEnd;
      np.classList.toggle('is-visible', showFloat);
      waFloat.classList.toggle('is-visible', showFloat);

      // velocity-driven extras
      const speed = Math.min(Math.abs(v) / 260, 6);
      speeds.forEach((setSpeed, i) => setSpeed(1 + speed * (i === marqueeTweens.length ? 1.5 : 1)));
      skewTrack?.(gsap.utils.clamp(-7, 7, v / -320));
      npEq.style.setProperty('--eq', (1 + speed * 0.5).toFixed(2));
    },
  });
  // settle skew when scrolling stops
  ScrollTrigger.addEventListener('scrollEnd', () => {
    speeds.forEach(setSpeed => setSpeed(1));
    skewTrack?.(0);
  });
  setTrack(0);

  $$('[data-np]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const dir = btn.dataset.np === 'next' ? 1 : -1;
      const i = Math.max(0, Math.min(tracks.length - 1, activeTrack + dir));
      scrollToTarget(i === 0 ? '#top' : tracks[i]);
    });
  });

  /* ---------- LOGO INTRO → HERO ---------- */
  // Keep the mobile media and navigation entrance.
  if (compact.matches) {
    const intro = gsap.timeline();
    intro
      .from('.hero__media', { scale: 1.08, duration: 1.5, ease: 'expo.out' }, 0)
      .from('.hero__corner', { opacity: 0, y: 16, duration: 1, ease: 'power3.out', stagger: 0.1 }, 0.45)
      .from('.hero__cue', { opacity: 0, y: 10, duration: 1, ease: 'power3.out' }, 0.7)
      .from('.nav > *', { y: -30, opacity: 0, duration: 1, ease: 'expo.out', stagger: 0.06, clearProps: 'transform' }, 0.5);
  }

  const initialHash = location.hash;
  const refreshLayout = () => {
    ScrollTrigger.refresh();
    const id = location.hash.slice(1);
    if (id && location.hash === initialHash && document.getElementById(id)) scrollToTarget('#' + CSS.escape(id));
  };
  document.fonts.ready.then(refreshLayout);
})();
