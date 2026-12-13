/* ═══════════════════════════════════════════════════════════
   🎵 HOKM PRO v8.0.0 — audio.js
   Web Audio API — ۲۶ افکت صوتی لوکس + موسیقی Ambient
   
   🎨 فلسفه صدا:
   - همه صداها از نت‌های موسیقایی ساخته می‌شن (نه نویز خام)
   - هارمونی و هماهنگی بین همه صداها
   - کیفیت AAA — شبیه Clash Royale و Royal Match
   - ۲۶ افکت + موسیقی Ambient با Reverb
   ═══════════════════════════════════════════════════════════ */

(function (global) {
  'use strict';

  /* ═══════════════════════════════════════════════════════════
     فرکانس نت‌ها (A4 = 440Hz استاندارد)
     ═══════════════════════════════════════════════════════════ */
  const NOTE = {
    C3: 130.81, D3: 146.83, E3: 164.81, F3: 174.61,
    G3: 196.00, A3: 220.00, B3: 246.94,

    C4: 261.63, D4: 293.66, E4: 329.63, F4: 349.23,
    G4: 392.00, A4: 440.00, B4: 493.88,

    C5: 523.25, D5: 587.33, E5: 659.25, F5: 698.46,
    G5: 783.99, A5: 880.00, B5: 987.77,

    C6: 1046.50, D6: 1174.66, E6: 1318.51, G6: 1567.98
  };

  /* ═══════════════════════════════════════════════════════════
     آکوردها و ملودی موسیقی Ambient
     ═══════════════════════════════════════════════════════════ */
  
  // آکوردهای لوکس: Dmaj9 → Bm9 → Gmaj7 → Aadd9
  const LUXURY_CHORDS = [
    [50, 57, 62, 66, 69],  // D
    [47, 54, 57, 62, 66],  // Bm
    [43, 50, 55, 59, 62],  // G
    [45, 52, 57, 59, 64]   // A
  ];

  // ملودی اصلی
  const LUXURY_MELODY = [
    [74, 76, 81, 78, 76, 74, 69, null],
    [71, 74, 78, 81, 78, 74, 71, null],
    [79, 78, 74, 71, 74, 76, 74, null],
    [76, 78, 81, 83, 81, 78, 76, null]
  ];

  const MUSIC_BPM = 76;
  const MUSIC_BEAT = 60 / MUSIC_BPM;
  const MUSIC_BAR = MUSIC_BEAT * 4;

  /* ═══════════════════════════════════════════════════════════
     وضعیت موتور صدا
     ═══════════════════════════════════════════════════════════ */
  const state = {
    ctx: null,
    masterGain: null,
    sfxGain: null,
    musicGain: null,
    reverbNode: null,

    initialized: false,
    unlocked: false,

    musicPlaying: false,
    musicTimers: [],
    musicNodes: [],

    currentChordIndex: 0,
    musicBarIndex: 0,

    enabled: {
      sfx: true,
      music: false
    },

    volumes: {
      sfx: 0.6,
      music: 0.22,
      master: 1
    }
  };

  let unlockEventsBound = false;
  let domEventsBound = false;

  /* ═══════════════════════════════════════════════════════════
     ابزارهای کمکی
     ═══════════════════════════════════════════════════════════ */
  function _storage() { return global.HokmStorage; }

  function _clamp(value, min = 0, max = 1) {
    const number = Number(value);
    if (!Number.isFinite(number)) return min;
    return Math.max(min, Math.min(max, number));
  }

  function _midiToFrequency(note) {
    return 440 * Math.pow(2, (note - 69) / 12);
  }

  function _loadFromStorage() {
    try {
      const storage = _storage();
      if (!storage || typeof storage.getSettings !== 'function') return;

      const settings = storage.getSettings() || {};
      state.enabled.sfx = settings.soundEnabled !== false;
      state.enabled.music = settings.musicEnabled === true;
      state.volumes.sfx = _clamp((settings.sfxVolume ?? 60) / 100);
      state.volumes.music = _clamp((settings.musicVolume ?? 22) / 100);
    } catch (error) {
      console.warn('[Audio] Storage read error:', error);
    }
  }

  function _saveToStorage() {
    try {
      const storage = _storage();
      if (!storage || typeof storage.updateSettings !== 'function') return;

      storage.updateSettings({
        soundEnabled: state.enabled.sfx,
        musicEnabled: state.enabled.music,
        sfxVolume: Math.round(state.volumes.sfx * 100),
        musicVolume: Math.round(state.volumes.music * 100)
      });
    } catch (error) {
      console.warn('[Audio] Storage save error:', error);
    }
  }

  /* ═══════════════════════════════════════════════════════════
     راه‌اندازی Audio Context
     ═══════════════════════════════════════════════════════════ */
  function _init() {
    if (state.initialized) return true;

    try {
      const AudioContextClass = global.AudioContext || global.webkitAudioContext;
      if (!AudioContextClass) {
        console.warn('[Audio] Web Audio API پشتیبانی نمی‌شود');
        return false;
      }

      state.ctx = new AudioContextClass();

      state.masterGain = state.ctx.createGain();
      state.masterGain.gain.value = state.volumes.master;
      state.masterGain.connect(state.ctx.destination);

      state.sfxGain = state.ctx.createGain();
      state.sfxGain.gain.value = state.volumes.sfx;
      state.sfxGain.connect(state.masterGain);

      state.musicGain = state.ctx.createGain();
      state.musicGain.gain.value = state.volumes.music;

      state.reverbNode = _createReverb(3.5, 2.5);
      state.reverbNode.connect(state.musicGain);
      state.musicGain.connect(state.masterGain);

      state.initialized = true;

      console.log('%c🔊 HOKM PRO Audio Engine Ready', 'color:#06d6a0;font-weight:bold;');
      return true;
    } catch (error) {
      console.warn('[Audio] Init error:', error);
      return false;
    }
  }

  function _createReverb(duration, decay) {
    const ctx = state.ctx;
    const sampleRate = ctx.sampleRate;
    const length = Math.floor(sampleRate * duration);

    const impulse = ctx.createBuffer(2, length, sampleRate);

    for (let channel = 0; channel < 2; channel++) {
      const data = impulse.getChannelData(channel);
      for (let i = 0; i < length; i++) {
        const fade = Math.pow(1 - i / length, decay);
        data[i] = (Math.random() * 2 - 1) * fade;
      }
    }

    const convolver = ctx.createConvolver();
    convolver.buffer = impulse;
    return convolver;
  }

  /* ═══════════════════════════════════════════════════════════
     باز کردن قفل Audio
     ═══════════════════════════════════════════════════════════ */
  function _unlock() {
    if (!state.ctx && !_init()) return;
    if (!state.ctx) return;

    if (state.ctx.state === 'suspended') {
      state.ctx.resume()
        .then(() => {
          state.unlocked = true;
          console.log('%c🔓 Audio Unlocked', 'color:#06d6a0;');
          if (state.enabled.music) _startMusic();
        })
        .catch(error => {
          console.warn('[Audio] Unlock error:', error);
        });
    } else {
      state.unlocked = true;
      if (state.enabled.music) _startMusic();
    }
  }

  function _bindUnlockEvents() {
    if (unlockEventsBound || typeof document === 'undefined') return;
    unlockEventsBound = true;

    const events = ['pointerdown', 'touchstart', 'keydown', 'click'];

    const handler = () => {
      _unlock();
      events.forEach(eventName => {
        document.removeEventListener(eventName, handler, true);
      });
      unlockEventsBound = false;
    };

    events.forEach(eventName => {
      document.addEventListener(eventName, handler, {
        capture: true,
        passive: true
      });
    });
  }

  /* ═══════════════════════════════════════════════════════════
     🎨 توابع صداساز — با کیفیت بالا و بدون نویز
     ═══════════════════════════════════════════════════════════ */

  /**
   * پخش یک نت موسیقایی با کیفیت بالا
   */
  function _playNote({
    freq = 440,
    duration = 0.15,
    type = 'sine',
    volume = 0.4,
    attack = 0.01,
    release = 0.1,
    delay = 0,
    detune = 0,
    frequencyRamp = null,
    destination = null,
    filterFreq = null
  } = {}) {
    if (!state.ctx || !state.enabled.sfx) return null;

    try {
      const ctx = state.ctx;
      const now = ctx.currentTime + Math.max(0, delay);

      const osc = ctx.createOscillator();
      const gain = ctx.createGain();

      osc.type = type;
      osc.frequency.value = freq;
      osc.detune.value = detune;

      const safeAttack = Math.max(0.001, attack);
      const safeDuration = Math.max(0.01, duration);
      const safeRelease = Math.max(0.01, release);

      // Envelope نرم
      gain.gain.setValueAtTime(0.0001, now);
      gain.gain.linearRampToValueAtTime(Math.max(0.0001, volume), now + safeAttack);
      gain.gain.setValueAtTime(volume, now + safeAttack + safeDuration);
      gain.gain.exponentialRampToValueAtTime(0.0001, now + safeAttack + safeDuration + safeRelease);

      // فیلتر اختیاری
      let lastNode = osc;
      
      if (filterFreq) {
        const filter = ctx.createBiquadFilter();
        filter.type = 'lowpass';
        filter.frequency.value = filterFreq;
        filter.Q.value = 0.7;
        osc.connect(filter);
        lastNode = filter;
      }

      if (frequencyRamp && frequencyRamp.to) {
        osc.frequency.setValueAtTime(freq, now);
        osc.frequency.exponentialRampToValueAtTime(
          frequencyRamp.to,
          now + Math.max(0.01, frequencyRamp.duration || safeDuration)
        );
      }

      lastNode.connect(gain);
      gain.connect(destination || state.sfxGain);

      osc.start(now);
      osc.stop(now + safeAttack + safeDuration + safeRelease + 0.03);

      return { osc, gain };
    } catch (error) {
      console.warn('[Audio] Note error:', error);
      return null;
    }
  }

  /**
   * پخش نویز فیلتر شده (برای صدای کارت، shuffle و...)
   * با فیلتر قوی که صدای نویز خام نده
   */
  function _playNoise({
    duration = 0.15,
    volume = 0.3,
    filterFreq = 2000,
    filterType = 'bandpass',
    delay = 0,
    destination = null,
    Q = 1
  } = {}) {
    if (!state.ctx || !state.enabled.sfx) return null;

    try {
      const ctx = state.ctx;
      const now = ctx.currentTime + Math.max(0, delay);
      const safeDuration = Math.max(0.01, duration);
      const bufferSize = Math.floor(ctx.sampleRate * safeDuration);

      const buffer = ctx.createBuffer(1, bufferSize, ctx.sampleRate);
      const data = buffer.getChannelData(0);

      // نویز نرم‌تر (با shaping)
      for (let i = 0; i < bufferSize; i++) {
        const envelope = 1 - (i / bufferSize);
        data[i] = (Math.random() * 2 - 1) * envelope * envelope;
      }

      const source = ctx.createBufferSource();
      source.buffer = buffer;

      const filter = ctx.createBiquadFilter();
      filter.type = filterType;
      filter.frequency.value = filterFreq;
      filter.Q.value = Q;

      const gain = ctx.createGain();
      gain.gain.setValueAtTime(volume, now);
      gain.gain.exponentialRampToValueAtTime(0.0001, now + safeDuration);

      source.connect(filter);
      filter.connect(gain);
      gain.connect(destination || state.sfxGain);

      source.start(now);
      source.stop(now + safeDuration + 0.03);

      return { source, gain };
    } catch (error) {
      console.warn('[Audio] Noise error:', error);
      return null;
    }
  }

  /**
   * پخش آکورد (چند نت همزمان)
   */
  function _playChord(freqs, options = {}) {
    freqs.forEach((frequency, index) => {
      _playNote({
        ...options,
        freq: frequency,
        delay: (options.delay || 0) + index * 0.015
      });
    });
  }

  /**
   * پخش آرپژ (نت‌ها پشت سر هم)
   */
  function _playArpeggio(notes, gap = 0.08, options = {}) {
    notes.forEach((note, index) => {
      _playNote({
        ...options,
        freq: typeof note === 'number' ? note : note.freq,
        duration: typeof note === 'object' && note.duration ? note.duration : options.duration,
        delay: index * gap + (options.delay || 0)
      });
    });
  }

  /* ═══════════════════════════════════════════════════════════
     🎵 ۲۶ افکت صوتی — با کیفیت AAA
     ═══════════════════════════════════════════════════════════ */

  const SOUNDS = {

    /* ─── ۱. کلیک اصلی (UI) ─── */
    click() {
      _playNote({
        freq: NOTE.E5,
        duration: 0.04,
        type: 'sine',
        volume: 0.28,
        attack: 0.002,
        release: 0.06,
        frequencyRamp: { to: NOTE.A5, duration: 0.03 }
      });
    },

    /* ─── ۲. کلیک نرم ─── */
    softClick() {
      _playNote({
        freq: NOTE.D5,
        duration: 0.03,
        type: 'sine',
        volume: 0.18,
        attack: 0.002,
        release: 0.05
      });
    },

    /* ─── ۳. باز شدن مودال ─── */
    modalOpen() {
      // صعود نرم: C5 → E5 → G5
      _playArpeggio([NOTE.C5, NOTE.E5, NOTE.G5], 0.05, {
        duration: 0.08,
        type: 'sine',
        volume: 0.25,
        release: 0.15
      });
    },

    /* ─── ۴. بسته شدن مودال ─── */
    modalClose() {
      // نزول نرم: G5 → E5 → C5
      _playArpeggio([NOTE.G5, NOTE.E5, NOTE.C5], 0.05, {
        duration: 0.08,
        type: 'sine',
        volume: 0.22,
        release: 0.15
      });
    },

    /* ─── ۵. اعلان (Notification) ─── */
    notification() {
      // Bell دو نت: E5 + B5
      _playNote({
        freq: NOTE.E5,
        duration: 0.12,
        type: 'sine',
        volume: 0.28,
        attack: 0.005,
        release: 0.2
      });
      _playNote({
        freq: NOTE.B5,
        duration: 0.18,
        type: 'sine',
        volume: 0.22,
        attack: 0.005,
        release: 0.25,
        delay: 0.06
      });
    },

    /* ─── ۶. بازی کارت (Play Card) ─── */
    playCard() {
      // صدای "whoosh" کارت — نویز فیلتر شده + نت پایین
      _playNoise({
        duration: 0.06,
        volume: 0.3,
        filterFreq: 4000,
        filterType: 'highpass',
        Q: 2
      });
      _playNote({
        freq: NOTE.A4,
        duration: 0.06,
        type: 'triangle',
        volume: 0.18,
        attack: 0.001,
        release: 0.08,
        frequencyRamp: { to: NOTE.D4, duration: 0.06 }
      });
    },

    /* ─── ۷. توزیع کارت (Deal) ─── */
    deal() {
      // صدای نرم کوتاه — شبیه ورق بازی
      _playNoise({
        duration: 0.035,
        volume: 0.2,
        filterFreq: 3500,
        filterType: 'highpass',
        Q: 3
      });
      _playNote({
        freq: NOTE.D5,
        duration: 0.04,
        type: 'sine',
        volume: 0.12,
        attack: 0.001,
        release: 0.05
      });
    },

    /* ─── ۸. برد دور (Win Trick) ─── */
    winTrick() {
      // آرپژ صعودی شاد: C5 → E5 → G5 → C6
      _playArpeggio([NOTE.C5, NOTE.E5, NOTE.G5, NOTE.C6], 0.08, {
        duration: 0.1,
        type: 'triangle',
        volume: 0.3,
        release: 0.18
      });
    },

    /* ─── ۹. باخت دور (Lose Trick) ─── */
    loseTrick() {
      // نزول ملایم: E4 → C4 (غمگین ولی نرم)
      _playNote({
        freq: NOTE.E4,
        duration: 0.15,
        type: 'sine',
        volume: 0.22,
        attack: 0.01,
        release: 0.2
      });
      _playNote({
        freq: NOTE.C4,
        duration: 0.22,
        type: 'sine',
        volume: 0.2,
        attack: 0.01,
        release: 0.25,
        delay: 0.12
      });
    },

    /* ─── ۱۰. اعلام حکم (Claim Hokm) ─── */
    claimHokm() {
      // آکورد باشکوه + نت بالای درخشان
      _playChord([NOTE.C5, NOTE.E5, NOTE.G5, NOTE.C6], {
        duration: 0.25,
        type: 'triangle',
        volume: 0.25,
        attack: 0.02,
        release: 0.4
      });
      _playNote({
        freq: NOTE.G5,
        duration: 0.4,
        type: 'sine',
        volume: 0.3,
        attack: 0.05,
        release: 0.6,
        delay: 0.1
      });
    },

    /* ─── ۱۱. پاس دادن (Pass) ─── */
    pass() {
      // نت کوتاه نرم
      _playNote({
        freq: NOTE.A4,
        duration: 0.08,
        type: 'sine',
        volume: 0.2,
        attack: 0.005,
        release: 0.1,
        frequencyRamp: { to: NOTE.E4, duration: 0.08 }
      });
    },

    /* ─── ۱۲. برد نهایی (Win) ─── */
    win() {
      // فانفار پیروزی: G4 → C5 → E5 → G5 → C6
      const melody = [
        { f: NOTE.G4, d: 0.12 },
        { f: NOTE.C5, d: 0.12 },
        { f: NOTE.E5, d: 0.12 },
        { f: NOTE.G5, d: 0.18 },
        { f: NOTE.C6, d: 0.5 }
      ];

      let time = 0;
      melody.forEach(note => {
        _playNote({
          freq: note.f,
          duration: note.d,
          type: 'triangle',
          volume: 0.32,
          attack: 0.01,
          release: 0.2,
          delay: time
        });
        time += note.d * 0.8;
      });

      // آکورد پایانی شکوهمند
      setTimeout(() => {
        _playChord([NOTE.C5, NOTE.E5, NOTE.G5, NOTE.C6], {
          duration: 0.8,
          type: 'sine',
          volume: 0.22,
          attack: 0.1,
          release: 0.8
        });
      }, 800);
    },

    /* ─── ۱۳. باخت نهایی (Lose) ─── */
    lose() {
      // نزول آرام و غمگین: A4 → F4 → D4 → A3
      const melody = [
        { f: NOTE.A4, d: 0.2 },
        { f: NOTE.F4, d: 0.2 },
        { f: NOTE.D4, d: 0.25 },
        { f: NOTE.A3, d: 0.4 }
      ];

      let time = 0;
      melody.forEach(note => {
        _playNote({
          freq: note.f,
          duration: note.d,
          type: 'sine',
          volume: 0.25,
          attack: 0.02,
          release: 0.3,
          delay: time
        });
        time += note.d * 0.9;
      });
    },

    /* ─── ۱۴. شروع بازی (Game Start) ─── */
    gameStart() {
      // صعود سه‌گانه شاد: C5 → E5 → G5
      _playArpeggio([NOTE.C5, NOTE.E5, NOTE.G5], 0.09, {
        duration: 0.14,
        type: 'triangle',
        volume: 0.3,
        release: 0.25
      });
    },

    /* ─── ۱۵. تایم‌اوت (Timeout) ─── */
    timeout() {
      // دو بوق نزولی: E5 → C5
      _playNote({
        freq: NOTE.E5,
        duration: 0.12,
        type: 'square',
        volume: 0.22,
        attack: 0.005,
        release: 0.1
      });
      _playNote({
        freq: NOTE.C5,
        duration: 0.18,
        type: 'square',
        volume: 0.2,
        attack: 0.005,
        release: 0.15,
        delay: 0.15
      });
    },

    /* ─── ۱۶. خطا (Error) ─── */
    error() {
      // دو نت پایین ملایم: A3 → F3 (بدون خش)
      _playNote({
        freq: NOTE.A3,
        duration: 0.1,
        type: 'triangle',
        volume: 0.22,
        attack: 0.01,
        release: 0.12
      });
      _playNote({
        freq: NOTE.F3,
        duration: 0.15,
        type: 'triangle',
        volume: 0.2,
        attack: 0.01,
        release: 0.15,
        delay: 0.1
      });
    },

    /* ─── ۱۷. موفقیت (Success) ─── */
    success() {
      // E5 → A5 (دو نت شاد)
      _playNote({
        freq: NOTE.E5,
        duration: 0.09,
        type: 'sine',
        volume: 0.28,
        attack: 0.005,
        release: 0.12
      });
      _playNote({
        freq: NOTE.A5,
        duration: 0.2,
        type: 'sine',
        volume: 0.3,
        attack: 0.005,
        release: 0.25,
        delay: 0.08
      });
    },

    /* ─── ۱۸. سکه (Coin) ─── */
    coin() {
      // صدای کلاسیک سکه: B5 → E6 (دو نت براق)
      _playNote({
        freq: NOTE.B5,
        duration: 0.06,
        type: 'sine',
        volume: 0.25,
        attack: 0.001,
        release: 0.08
      });
      _playNote({
        freq: NOTE.E6,
        duration: 0.15,
        type: 'sine',
        volume: 0.22,
        attack: 0.001,
        release: 0.2,
        delay: 0.05
      });
    },

    /* ─── ۱۹. چت (Chat) ─── */
    chat() {
      // صدای پیام: A5 → E6
      _playNote({
        freq: NOTE.A5,
        duration: 0.05,
        type: 'sine',
        volume: 0.2,
        attack: 0.002,
        release: 0.06
      });
      _playNote({
        freq: NOTE.E6,
        duration: 0.08,
        type: 'sine',
        volume: 0.18,
        attack: 0.002,
        release: 0.1,
        delay: 0.04
      });
    },

    /* ─── ۲۰. تیک تایمر (Tick) ─── */
    tick() {
      // تیک نرم و کوتاه
      _playNote({
        freq: NOTE.A5,
        duration: 0.02,
        type: 'sine',
        volume: 0.1,
        attack: 0.001,
        release: 0.02
      });
    },

    /* ─── ۲۱. شمارش معکوس (Countdown) ─── */
    countdown() {
      // بوق هشدار ملایم: G5 → E5
      _playNote({
        freq: NOTE.G5,
        duration: 0.08,
        type: 'triangle',
        volume: 0.22,
        attack: 0.005,
        release: 0.1
      });
      _playNote({
        freq: NOTE.E5,
        duration: 0.12,
        type: 'triangle',
        volume: 0.2,
        attack: 0.005,
        release: 0.12,
        delay: 0.08
      });
    },

    /* ─── ۲۲. دستاورد (Achievement) ─── */
    achievement() {
      // فانفار شاد: C5 → E5 → G5 → C6
      const melody = [
        { f: NOTE.C5, d: 0.1 },
        { f: NOTE.E5, d: 0.1 },
        { f: NOTE.G5, d: 0.1 },
        { f: NOTE.C6, d: 0.35 }
      ];

      let time = 0;
      melody.forEach(note => {
        _playNote({
          freq: note.f,
          duration: note.d,
          type: 'triangle',
          volume: 0.3,
          attack: 0.01,
          release: 0.15,
          delay: time
        });
        time += note.d * 0.9;
      });

      // آکورد پایانی
      setTimeout(() => {
        _playChord([NOTE.C5, NOTE.E5, NOTE.G5, NOTE.C6], {
          duration: 0.5,
          type: 'sine',
          volume: 0.2,
          attack: 0.05,
          release: 0.5
        });
      }, 600);
    },

    /* ─── ۲۳. شافل (Shuffle) ─── */
    shuffle() {
      // ۵ تیک سریع — شبیه شافل ورق
      for (let i = 0; i < 5; i++) {
        _playNoise({
          duration: 0.03,
          volume: 0.18,
          filterFreq: 3000 + i * 300,
          filterType: 'highpass',
          Q: 3,
          delay: i * 0.04
        });
      }
      // نت پایانی نرم
      _playNote({
        freq: NOTE.D5,
        duration: 0.06,
        type: 'sine',
        volume: 0.15,
        attack: 0.001,
        release: 0.08,
        delay: 0.22
      });
    },

    /* ─── ۲۴. نوبت (Turn) ─── */
    turn() {
      // صعود شاد: A4 → E5
      _playNote({
        freq: NOTE.A4,
        duration: 0.07,
        type: 'triangle',
        volume: 0.25,
        attack: 0.003,
        release: 0.1
      });
      _playNote({
        freq: NOTE.E5,
        duration: 0.15,
        type: 'triangle',
        volume: 0.28,
        attack: 0.003,
        release: 0.18,
        delay: 0.06
      });
    },

    /* ─── ۲۵. پاپ (Pop) ─── */
    pop() {
      // پاپ نرم و شاد
      _playNote({
        freq: NOTE.C5,
        duration: 0.04,
        type: 'sine',
        volume: 0.25,
        attack: 0.001,
        release: 0.05,
        frequencyRamp: { to: NOTE.G5, duration: 0.035 }
      });
    },

    /* ─── ۲۶. سوایپ (Swipe) ─── */
    swipe() {
      // سوایپ نرم (نویز فیلتر شده + نت)
      _playNoise({
        duration: 0.08,
        volume: 0.18,
        filterFreq: 2500,
        filterType: 'bandpass',
        Q: 2
      });
      _playNote({
        freq: NOTE.D5,
        duration: 0.08,
        type: 'sine',
        volume: 0.1,
        attack: 0.005,
        release: 0.08,
        frequencyRamp: { to: NOTE.A4, duration: 0.08 }
      });
    }
  };

  /* ═══════════════════════════════════════════════════════════
     🎵 موسیقی Ambient لوکس
     ═══════════════════════════════════════════════════════════ */

  function _trackMusicNode(osc, gain) {
    const node = { osc, gain };
    state.musicNodes.push(node);

    osc.onended = () => {
      const index = state.musicNodes.indexOf(node);
      if (index !== -1) state.musicNodes.splice(index, 1);
      try {
        osc.disconnect();
        gain.disconnect();
      } catch (error) {}
    };

    return node;
  }

  function _musicTone(note, start, duration, options = {}) {
    if (!state.ctx || !state.musicPlaying) return null;

    try {
      const ctx = state.ctx;
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      const filter = ctx.createBiquadFilter();

      osc.type = options.type || 'sine';
      osc.frequency.value = _midiToFrequency(note);

      filter.type = 'lowpass';
      filter.frequency.value = options.filter || 1800;
      filter.Q.value = 0.6;

      const peak = options.volume ?? 0.04;
      const attack = options.attack ?? 0.15;
      const release = options.release ?? 0.3;

      gain.gain.setValueAtTime(0.0001, start);
      gain.gain.linearRampToValueAtTime(peak, start + attack);
      gain.gain.setValueAtTime(peak, start + duration);
      gain.gain.exponentialRampToValueAtTime(0.0001, start + duration + release);

      osc.connect(filter);
      filter.connect(gain);
      gain.connect(state.musicGain);
      gain.connect(state.reverbNode);

      _trackMusicNode(osc, gain);

      osc.start(start);
      osc.stop(start + duration + release + 0.05);

      return { osc, gain };
    } catch (error) {
      console.warn('[Audio] Music tone error:', error);
      return null;
    }
  }

  function _playLuxuryPad(chord, start) {
    if (!state.ctx || !state.musicPlaying) return;

    chord.forEach((note, index) => {
      _musicTone(note, start, MUSIC_BAR * 0.96, {
        type: index === 0 ? 'sine' : 'triangle',
        volume: index === 0 ? 0.025 : 0.014,
        attack: 1.2,
        release: 1.0,
        filter: 1100
      });
    });
  }

  function _playLuxuryPluck(note, start, volume = 0.045) {
    _musicTone(note, start, 0.85, {
      type: 'sine',
      volume,
      attack: 0.025,
      release: 1.0,
      filter: 2600
    });

    _musicTone(note + 12, start, 0.35, {
      type: 'sine',
      volume: volume * 0.14,
      attack: 0.02,
      release: 0.6,
      filter: 3200
    });
  }

  function _playMusicBar(barIndex, start) {
    if (!state.musicPlaying) return;

    const chordIndex = barIndex % LUXURY_CHORDS.length;
    const chord = LUXURY_CHORDS[chordIndex];
    const melody = LUXURY_MELODY[chordIndex];

    state.currentChordIndex = chordIndex;

    _playLuxuryPad(chord, start);

    const arpeggioPattern = [0, 2, 3, 2];
    arpeggioPattern.forEach((noteIndex, index) => {
      const note = chord[noteIndex] + 12;
      _playLuxuryPluck(note, start + index * MUSIC_BEAT, 0.025);
    });

    melody.forEach((note, index) => {
      if (note === null) return;
      _playLuxuryPluck(note, start + index * MUSIC_BEAT * 0.5, 0.04);
    });
  }

  function _scheduleMusicBar() {
    if (!state.musicPlaying || !state.ctx) return;

    const start = state.ctx.currentTime + 0.08;
    _playMusicBar(state.musicBarIndex, start);
    state.musicBarIndex++;

    const timer = setTimeout(() => {
      if (state.musicPlaying) _scheduleMusicBar();
    }, MUSIC_BAR * 1000);

    state.musicTimers.push(timer);
  }

  function _startMusic() {
    if (!state.ctx || state.musicPlaying) return;
    if (!state.enabled.music) return;

    if (state.ctx.state === 'suspended') {
      state.ctx.resume().then(() => {
        if (state.enabled.music && !state.musicPlaying) _startMusic();
      }).catch(() => {});
      return;
    }

    state.musicPlaying = true;
    state.musicBarIndex = 0;
    state.currentChordIndex = 0;

    state.musicGain.gain.cancelScheduledValues(state.ctx.currentTime);
    state.musicGain.gain.setTargetAtTime(
      state.volumes.music,
      state.ctx.currentTime,
      0.4
    );

    _scheduleMusicBar();

    console.log('%c🎵 Luxury Ambient Music Started', 'color:#c9a96e;font-weight:bold;');
  }

  function _stopMusic() {
    if (!state.musicPlaying && state.musicNodes.length === 0) return;

    state.musicPlaying = false;

    state.musicTimers.forEach(timer => clearTimeout(timer));
    state.musicTimers = [];

    if (!state.ctx) return;

    const now = state.ctx.currentTime;

    state.musicNodes.forEach(node => {
      try {
        node.gain.gain.cancelScheduledValues(now);
        node.gain.gain.setTargetAtTime(0.0001, now, 0.25);
        node.osc.stop(now + 1.2);
      } catch (error) {}
    });

    console.log('%c🎵 Luxury Ambient Music Stopped', 'color:#6b7280;');
  }

  /* ═══════════════════════════════════════════════════════════
     API عمومی HokmAudio
     ═══════════════════════════════════════════════════════════ */
  const Audio = {

    init() {
      _loadFromStorage();
      _init();
      _bindUnlockEvents();
      return Audio;
    },

    play(name) {
      if (!state.initialized && !_init()) return;
      if (!state.enabled.sfx) return;
      if (!state.unlocked) _unlock();

      const sound = SOUNDS[name];
      if (typeof sound === 'function') {
        try {
          sound();
        } catch (error) {
          console.warn(`[Audio] Error playing "${name}":`, error);
        }
      } else {
        console.warn(`[Audio] Unknown sound: "${name}"`);
      }
    },

    playNote(options) {
      if (!state.initialized && !_init()) return null;
      return _playNote(options);
    },

    playNoise(options) {
      if (!state.initialized && !_init()) return null;
      return _playNoise(options);
    },

    playChord(freqs, options) {
      if (!state.initialized && !_init()) return;
      _playChord(freqs, options);
    },

    playArpeggio(notes, gap, options) {
      if (!state.initialized && !_init()) return;
      _playArpeggio(notes, gap, options);
    },

    startMusic() {
      state.enabled.music = true;
      _saveToStorage();
      if (!state.initialized && !_init()) return;
      if (!state.unlocked) {
        _unlock();
        return;
      }
      _startMusic();
    },

    stopMusic() {
      state.enabled.music = false;
      _saveToStorage();
      _stopMusic();
    },

    toggleMusic() {
      if (state.enabled.music) {
        Audio.stopMusic();
      } else {
        Audio.startMusic();
      }
      return state.enabled.music;
    },

    isMusicPlaying() {
      return state.musicPlaying;
    },

    setSfxEnabled(enabled) {
      state.enabled.sfx = !!enabled;
      _saveToStorage();
      const button = typeof document !== 'undefined'
        ? document.getElementById('btnSoundToggle')
        : null;
      if (button) {
        button.textContent = state.enabled.sfx ? '🔊' : '🔇';
      }
    },

    isSfxEnabled() {
      return state.enabled.sfx;
    },

    toggleSfx() {
      Audio.setSfxEnabled(!state.enabled.sfx);
      if (state.enabled.sfx) Audio.play('click');
      return state.enabled.sfx;
    },

    setMusicVolume(volume) {
      state.volumes.music = _clamp(volume);
      if (state.musicGain && state.ctx) {
        state.musicGain.gain.setTargetAtTime(
          state.volumes.music,
          state.ctx.currentTime,
          0.08
        );
      }
      _saveToStorage();
    },

    getMusicVolume() { return state.volumes.music; },

    setSfxVolume(volume) {
      state.volumes.sfx = _clamp(volume);
      if (state.sfxGain && state.ctx) {
        state.sfxGain.gain.setTargetAtTime(
          state.volumes.sfx,
          state.ctx.currentTime,
          0.05
        );
      }
      _saveToStorage();
    },

    getSfxVolume() { return state.volumes.sfx; },

    setMasterVolume(volume) {
      state.volumes.master = _clamp(volume);
      if (state.masterGain && state.ctx) {
        state.masterGain.gain.setTargetAtTime(
          state.volumes.master,
          state.ctx.currentTime,
          0.05
        );
      }
    },

    getMasterVolume() { return state.volumes.master; },

    getState() {
      return {
        initialized: state.initialized,
        unlocked: state.unlocked,
        musicPlaying: state.musicPlaying,
        sfx: state.enabled.sfx,
        music: state.enabled.music,
        sfxVolume: state.volumes.sfx,
        musicVolume: state.volumes.music,
        masterVolume: state.volumes.master
      };
    },

    listSounds() {
      return Object.keys(SOUNDS);
    },

    testAll() {
      const names = Audio.listSounds();
      let index = 0;
      const next = () => {
        if (index >= names.length) return;
        console.log(`🔊 ${index + 1}/${names.length}: ${names[index]}`);
        Audio.play(names[index]);
        index++;
        setTimeout(next, 700);
      };
      next();
    },

    destroy() {
      _stopMusic();
      if (state.ctx) {
        try { state.ctx.close(); } catch (error) {}
      }
      state.ctx = null;
      state.masterGain = null;
      state.sfxGain = null;
      state.musicGain = null;
      state.reverbNode = null;
      state.initialized = false;
      state.unlocked = false;
      state.musicPlaying = false;
      state.musicNodes = [];
      state.musicTimers = [];
    }
  };

  /* ═══════════════════════════════════════════════════════════
     اتصال به DOM
     ═══════════════════════════════════════════════════════════ */
  function _attachToDOM() {
    if (typeof document === 'undefined') return;

    const soundButton = document.getElementById('btnSoundToggle');
    if (soundButton && !soundButton.dataset.bound) {
      soundButton.dataset.bound = '1';
      if (!soundButton.querySelector('img')) {
        soundButton.textContent = state.enabled.sfx ? '🔊' : '🔇';
      }
      soundButton.addEventListener('click', () => Audio.toggleSfx());
    }

    const sfxToggle = document.getElementById('sfxToggle');
    if (sfxToggle && !sfxToggle.dataset.bound) {
      sfxToggle.dataset.bound = '1';
      sfxToggle.checked = state.enabled.sfx;
      sfxToggle.addEventListener('change', event => {
        Audio.setSfxEnabled(event.target.checked);
        if (event.target.checked) Audio.play('click');
      });
    }

    const musicToggle = document.getElementById('musicToggle');
    if (musicToggle && !musicToggle.dataset.bound) {
      musicToggle.dataset.bound = '1';
      musicToggle.checked = state.enabled.music;
      musicToggle.addEventListener('change', event => {
        if (event.target.checked) {
          Audio.startMusic();
        } else {
          Audio.stopMusic();
        }
      });
    }

    const musicVolume = document.getElementById('musicVolume');
    if (musicVolume && !musicVolume.dataset.bound) {
      musicVolume.dataset.bound = '1';
      musicVolume.value = Math.round(state.volumes.music * 100);
      musicVolume.addEventListener('input', event => {
        Audio.setMusicVolume(Number(event.target.value) / 100);
      });
    }

    const sfxVolume = document.getElementById('sfxVolume');
    if (sfxVolume && !sfxVolume.dataset.bound) {
      sfxVolume.dataset.bound = '1';
      sfxVolume.value = Math.round(state.volumes.sfx * 100);
      sfxVolume.addEventListener('input', event => {
        Audio.setSfxVolume(Number(event.target.value) / 100);
      });
      sfxVolume.addEventListener('change', () => Audio.play('click'));
    }

    if (!domEventsBound) {
      domEventsBound = true;
      document.addEventListener('click', event => {
        const target = event.target;
        if (!target || typeof target.closest !== 'function') return;
        const button = target.closest('.btn, .icon-btn, .tab, .menu-card, .chip');
        if (button && !button.dataset.noSound && !button.closest('#btnSoundToggle')) {
          Audio.play('softClick');
        }
      }, { passive: true });
    }
  }

  /* ═══════════════════════════════════════════════════════════
     Bootstrap
     ═══════════════════════════════════════════════════════════ */
  function bootstrap() {
    Audio.init();
    _attachToDOM();
    console.log(
      `%c🔊 HOKM PRO v8.0 Ready — ${Audio.listSounds().length} sounds + Luxury Music`,
      'color:#c9a96e;font-weight:bold;'
    );
  }

  global.HokmAudio = Audio;

  if (typeof document !== 'undefined') {
    if (document.readyState === 'loading') {
      document.addEventListener('DOMContentLoaded', bootstrap, { once: true });
    } else {
      bootstrap();
    }
  }

})(typeof window !== 'undefined' ? window : globalThis);