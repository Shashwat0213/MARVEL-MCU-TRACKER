/* ═══════════════════════════════════════════════════════════
   MCU TRACKER — THEME + SOUND + DOOMSDAY COUNTDOWN
   ═══════════════════════════════════════════════════════════ */

import {
  collection,
  getDocs
} from "https://www.gstatic.com/firebasejs/10.14.1/firebase-firestore.js";

(function () {
  'use strict';

  /* ═══════════ THEME CONFIG ═══════════ */
  const THEMES = {
    cap:         { name: 'Cap Shield',   poster: 'https://image.tmdb.org/t/p/w500/vSNxAJTlD0r02V9sPYpOjqDZXUK.jpg', title: 'Captain America',     sub: 'Shield Tech • Phase 1' },
    asgard:      { name: 'Asgard',       poster: 'https://image.tmdb.org/t/p/w500/rzRwTcFvttcN1ZpX2xv4j3tSdJu.jpg', title: 'Thor',                sub: 'Asgard • Phase 1' },
    hulk:        { name: 'Hulk Smash',   poster: 'https://image.tmdb.org/t/p/w500/gKzYx79y0AQTL4UAk1cBQJ3nvrm.jpg', title: 'The Incredible Hulk', sub: 'Hulk Smash • Phase 1' },
    wakanda:     { name: 'Wakanda',      poster: 'https://image.tmdb.org/t/p/w500/uxzzxijgPIY7slzFvMotPv8wjKA.jpg', title: 'Black Panther',       sub: 'Wakanda Forever • Phase 3' },
    sanctum:     { name: 'Sanctum',      poster: 'https://image.tmdb.org/t/p/w500/uGBVj3bEbCoZbDjjl9wTxcygko1.jpg', title: 'Doctor Strange',      sub: 'Sanctum • Phase 3' },
    doomsday:    { name: 'Doomsday',     poster: 'https://images.flickdirect.com/movies/avengers-doomsday/avengers-doomsday-poster.jpg', title: 'Avengers: Doomsday', sub: 'Doomsday • Phase 6' },
    spiderverse: { name: 'Spider-Verse', poster: 'https://image.tmdb.org/t/p/w500/1g0dhYtq4irTY1GPXvft6k4YLjm.jpg', title: 'Spider-Man',          sub: 'Spider-Verse • Phase 4' },
    deadpool:    { name: 'Deadpool',     poster: 'https://image.tmdb.org/t/p/w500/8cdWjvZQUExUUTzyp4t6EDMubfO.jpg', title: 'Deadpool & Wolverine', sub: 'Merc Crimson • Multiverse' },
    loki:        { name: 'Loki TVA',     poster: 'https://image.tmdb.org/t/p/w500/voHUmluYmKyleFkTu3lOXQG702u.jpg', title: 'Loki',                sub: 'TVA Timeline • Phase 4-5' }
  };
  window.__MCU_THEMES = THEMES;

  const DEFAULT_THEME = 'cap';
  const THEME_KEY = 'mcuHeroTheme';
  const THEME_MANUAL_KEY = 'mcuHeroThemeManual';
  const LIGHT_KEY = 'mcuLightMode';
  const SOUND_KEY = 'mcuSound';

  /* ═══════════ APPLY THEME ═══════════ */
  function applyTheme(key, isManual = false) {
    if (!THEMES[key]) key = window.__mcuAdminDefaultTheme && THEMES[window.__mcuAdminDefaultTheme]
      ? window.__mcuAdminDefaultTheme
      : DEFAULT_THEME;

    // Remove old theme classes
    Array.from(document.body.classList).forEach(cls => {
      if (cls.startsWith('theme-')) document.body.classList.remove(cls);
    });

    // Add new theme class
    document.body.classList.add('theme-' + key);

    // Update active button
    document.querySelectorAll('[data-hero-theme]').forEach(btn => {
      btn.classList.toggle('active', btn.dataset.heroTheme === key);
    });

    // Update Poster Strip
    const poster = document.getElementById('themePoster');
    const title  = document.getElementById('themePosterTitle');
    const sub    = document.getElementById('themePosterSubtitle');
    if (poster && THEMES[key]) {
      poster.src = THEMES[key].poster;
      poster.onerror = () => { poster.src = THEMES.cap.poster; };
    }
    if (title) title.textContent = THEMES[key].title;
    if (sub)   sub.textContent   = THEMES[key].sub;

    // Save
    try {
      localStorage.setItem(THEME_KEY, key);
      if (isManual) localStorage.setItem(THEME_MANUAL_KEY, '1');
    } catch (e) {}
  }
  window.applyHeroTheme = applyTheme;

  /* ═══════════ LIGHT MODE ═══════════ */
  function toggleLightMode() {
    document.body.classList.toggle('light-mode');
    const isLight = document.body.classList.contains('light-mode');
    try { localStorage.setItem(LIGHT_KEY, isLight ? '1' : '0'); } catch (e) {}
    updateThemeBtnText();
    playSound('click');
  }

  function loadLightMode() {
    try {
      if (localStorage.getItem(LIGHT_KEY) === '1') {
        document.body.classList.add('light-mode');
      }
    } catch (e) {}
    updateThemeBtnText();
  }

  function updateThemeBtnText() {
    const btn = document.getElementById('themeBtn');
    const isLight = document.body.classList.contains('light-mode');
    if (btn) btn.textContent = isLight ? '☀️ Light' : '🌙 Dark';
    const meta = document.querySelector('meta[name="theme-color"]');
    if (meta) meta.setAttribute('content', isLight ? '#f8fafc' : '#05070d');
  }

  /* ═══════════ SOUND ═══════════ */
  let soundEnabled = true;
  let audioCtx = null;

  function initAudio() {
    if (audioCtx) {
      if (audioCtx.state === 'suspended') audioCtx.resume().catch(() => {});
      return;
    }
    try {
      audioCtx = new (window.AudioContext || window.webkitAudioContext)();
    } catch (e) { soundEnabled = false; }
  }

  function playSound(type) {
    if (!soundEnabled) return;
    initAudio();
    if (!audioCtx) return;

    try {
      const osc = audioCtx.createOscillator();
      const gain = audioCtx.createGain();
      osc.connect(gain);
      gain.connect(audioCtx.destination);

      let freq = 440, dur = 0.08, vol = 0.05;
      if (type === 'click') { freq = 660; dur = 0.05; vol = 0.03; }
      else if (type === 'success') { freq = 880; dur = 0.15; vol = 0.06; }
      else if (type === 'error') { freq = 220; dur = 0.2; vol = 0.06; }

      osc.frequency.value = freq;
      osc.type = 'sine';
      gain.gain.setValueAtTime(vol, audioCtx.currentTime);
      gain.gain.exponentialRampToValueAtTime(0.001, audioCtx.currentTime + dur);

      osc.start(audioCtx.currentTime);
      osc.stop(audioCtx.currentTime + dur);
    } catch (e) {}
  }

  function toggleSound() {
    soundEnabled = !soundEnabled;
    try { localStorage.setItem(SOUND_KEY, soundEnabled ? '1' : '0'); } catch (e) {}
    updateSoundBtnText();
    if (soundEnabled) playSound('success');
  }

  function loadSound() {
    try {
      const saved = localStorage.getItem(SOUND_KEY);
      if (saved !== null) soundEnabled = saved === '1';
    } catch (e) {}
    updateSoundBtnText();
  }

  function updateSoundBtnText() {
    const btn = document.getElementById('soundBtn');
    if (btn) btn.textContent = soundEnabled ? '🔊 Sound' : '🔇 Muted';
  }

  /* ═══════════ DOOMSDAY COUNTDOWN ═══════════ */
  // Fallback target (used when no timer has been created in the admin panel)
  const DEFAULT_TARGET = new Date('2026-12-18T00:00:00+05:30').getTime();
  let countdownTarget = DEFAULT_TARGET;
  let defaultCountdownMeta = null;
  let activeDateLabel = '';
  let countdownTimerId = null;

  function safeTimerUrl(url) {
    if (typeof window.safeUrl === 'function') return window.safeUrl(url);
    try {
      const parsed = new URL(String(url || '').trim());
      return (parsed.protocol === 'https:' || parsed.protocol === 'http:') ? parsed.href : '';
    } catch (e) { return ''; }
  }

  function applyDefaultCountdownMeta() {
    const section = document.getElementById('doomsdayCountdown');
    if (!section || !defaultCountdownMeta) return;
    const h2 = section.querySelector('h2');
    const p = section.querySelector('.doomsday-content p');
    const kicker = section.querySelector('.doomsday-kicker');
    const dateEl = section.querySelector('.doomsday-date');
    const poster = section.querySelector('.doomsday-poster');
    if (h2) h2.textContent = defaultCountdownMeta.title;
    if (p) p.textContent = defaultCountdownMeta.copy;
    if (kicker) kicker.textContent = defaultCountdownMeta.kicker;
    if (dateEl) dateEl.textContent = defaultCountdownMeta.date;
    if (poster) poster.src = defaultCountdownMeta.poster;
    activeDateLabel = defaultCountdownMeta.date;
  }

  // Admin → Timers: the soonest upcoming timer replaces the default countdown
  async function loadTimerOverride() {
    const db = window.__mcuDb;
    const section = document.getElementById('doomsdayCountdown');
    if (!db) return;
    try {
      const snap = await getDocs(collection(db, 'timers'));
      const now = Date.now();
      let best = null;
      let hideDefault = false;
      let adminDefaultTheme = '';
      let customCategories = [];
      snap.forEach(d => {
        const t = d.data();
        if (d.id === 'default-settings' || t.isConfig) {
          hideDefault = !!t.hideDefault;
          if (typeof t.defaultTheme === 'string' && THEMES[t.defaultTheme]) {
            adminDefaultTheme = t.defaultTheme;
          }
          if (Array.isArray(t.customCategories)) {
            customCategories = [...new Set(
              t.customCategories.map(c => String(c || '').trim()).filter(Boolean)
            )];
          }
          return;
        }
        const ms = t.targetDate ? new Date(t.targetDate).getTime() : NaN;
        if (!Number.isFinite(ms) || ms <= now) return;
        if (!best || ms < best.ms) best = { ms, t };
      });

      window.__mcuAdminDefaultTheme = adminDefaultTheme || DEFAULT_THEME;
      window.__mcuCustomCategories = customCategories;
      let isManual = false;
      try { isManual = localStorage.getItem(THEME_MANUAL_KEY) === '1'; } catch (e) {}
      if (!isManual && adminDefaultTheme && THEMES[adminDefaultTheme]) {
        applyTheme(adminDefaultTheme, false);
      }
      document.dispatchEvent(new CustomEvent('config-updated'));

      if (!best) {
        if (section) section.style.display = hideDefault ? 'none' : '';
        countdownTarget = DEFAULT_TARGET;
        applyDefaultCountdownMeta();
        return;
      }

      if (section) section.style.display = '';
      countdownTarget = best.ms;

      if (!section) return;
      const title = String(best.t.title || '').trim();
      const subtitle = String(best.t.subtitle || '').trim();

      const h2 = section.querySelector('h2');
      const p = section.querySelector('.doomsday-content p');
      const kicker = section.querySelector('.doomsday-kicker');
      const dateEl = section.querySelector('.doomsday-date');
      const poster = section.querySelector('.doomsday-poster');

      if (h2 && title) h2.textContent = title.toUpperCase();
      if (p && title) p.textContent = 'Live countdown to the ' + title + ' release. IST.';
      if (kicker) {
        if (subtitle) kicker.textContent = '⚠ ' + subtitle.toUpperCase();
        else if (!/doomsday/i.test(title)) kicker.textContent = '⚠ UPCOMING RELEASE';
        else if (defaultCountdownMeta) kicker.textContent = defaultCountdownMeta.kicker;
      }
      activeDateLabel = new Date(best.ms).toLocaleDateString('en-GB', {
        day: 'numeric', month: 'long', year: 'numeric', timeZone: 'Asia/Kolkata'
      }).toUpperCase() + ' • INDIA TIME';
      if (dateEl) dateEl.textContent = activeDateLabel;

      const safePoster = safeTimerUrl(best.t.poster);
      if (poster && safePoster) poster.src = safePoster;
      else if (poster && defaultCountdownMeta) poster.src = defaultCountdownMeta.poster;
    } catch (e) {
      // Timers unreadable (offline / rules) — keep the default countdown
      console.warn('Timers not loaded:', e);
    }
  }

  function startDoomsday() {
    const section = document.getElementById('doomsdayCountdown');
    const daysEl = document.getElementById('doomsdayDays');
    const hoursEl = document.getElementById('doomsdayHours');
    const minsEl = document.getElementById('doomsdayMinutes');
    const secsEl = document.getElementById('doomsdaySeconds');

    if (!daysEl || !hoursEl || !minsEl || !secsEl) return;

    if (section && !defaultCountdownMeta) {
      const h2 = section.querySelector('h2');
      const p = section.querySelector('.doomsday-content p');
      const kicker = section.querySelector('.doomsday-kicker');
      const dateEl = section.querySelector('.doomsday-date');
      const poster = section.querySelector('.doomsday-poster');
      defaultCountdownMeta = {
        title: h2 ? h2.textContent : 'AVENGERS: DOOMSDAY',
        copy: p ? p.textContent : 'Live countdown to the Doomsday release. IST.',
        kicker: kicker ? kicker.textContent : '⚠ PHASE 6 • FINAL STORY TARGET',
        date: dateEl ? dateEl.textContent : '18 DECEMBER 2026 • INDIA TIME',
        poster: poster ? poster.src : ''
      };
      activeDateLabel = defaultCountdownMeta.date;
    }

    function tick() {
      let diff = countdownTarget - Date.now();
      const dateEl = section ? section.querySelector('.doomsday-date') : null;
      if (diff <= 0) {
        diff = 0;
        if (dateEl) dateEl.textContent = '🎉 RELEASED • ' + activeDateLabel;
      } else if (dateEl && dateEl.textContent !== activeDateLabel) {
        dateEl.textContent = activeDateLabel;
      }

      daysEl.textContent  = String(Math.floor(diff / 86400000)).padStart(3, '0');
      hoursEl.textContent = String(Math.floor((diff % 86400000) / 3600000)).padStart(2, '0');
      minsEl.textContent  = String(Math.floor((diff % 3600000) / 60000)).padStart(2, '0');
      secsEl.textContent  = String(Math.floor((diff % 60000) / 1000)).padStart(2, '0');
    }

    tick();
    if (countdownTimerId) clearInterval(countdownTimerId);
    countdownTimerId = setInterval(tick, 1000);
    loadTimerOverride().then(tick);

    document.addEventListener('timers-changed', () => {
      loadTimerOverride().then(tick);
    });
  }

  /* ═══════════ INIT ═══════════ */
  function init() {
    window.__mcuCustomCategories = window.__mcuCustomCategories || [];
    // Load saved theme (migrate removed 'stark' theme to 'cap')
    let saved = DEFAULT_THEME;
    try {
      saved = localStorage.getItem(THEME_KEY) || DEFAULT_THEME;
      if (saved === 'stark' || !THEMES[saved]) saved = DEFAULT_THEME;
    } catch (e) {}
    applyTheme(saved, false);

    loadLightMode();
    loadSound();

    // Theme buttons (user manual selection overrides admin default locally)
    document.querySelectorAll('[data-hero-theme]').forEach(btn => {
      btn.addEventListener('click', () => {
        applyTheme(btn.dataset.heroTheme, true);
        playSound('click');
      });
    });

    // Dark/Light toggle
    const themeBtn = document.getElementById('themeBtn');
    if (themeBtn) themeBtn.addEventListener('click', toggleLightMode);

    // Sound toggle
    const soundBtn = document.getElementById('soundBtn');
    if (soundBtn) soundBtn.addEventListener('click', toggleSound);

    // Doomsday timer
    startDoomsday();

    // Expose for other scripts
    window.__mcuApplyTheme = applyTheme;
    window.__mcuPlaySound = playSound;
  }

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', init);
  } else {
    init();
  }

})();
