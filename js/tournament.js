/* ═══════════════════════════════════════════════════════════
   🏆 HOKM PRO v7.0.0 — tournament.js
   تورنمنت واقعی: ثبت‌نام دستی، ساخت با کلیک کاربر، حذفی واقعی
   
   🎯 فلسفه:
   - تورنمنت فقط با کلیک کاربر ساخته می‌شه
   - ۷ حریف AI وقتی کاربر ثبت‌نام کرد ساخته می‌شن
   - مسابقات واقعی با game.js انجام می‌شن
   - نتیجه بر اساس بازی واقعی، نه شبیه‌سازی صرف
   ═══════════════════════════════════════════════════════════ */

(function (global) {
  'use strict';

  /* ─────────────────────────────────────────────
     ثابت‌ها
     ───────────────────────────────────────────── */
  const STORAGE_KEY = 'hokm_tournament';

  const FORMATS = {
    '8':  { fa: '۸ نفره',  rounds: 3, icon: '🎯', size: 8 },
    '16': { fa: '۱۶ نفره', rounds: 4, icon: '🏅', size: 16 }
  };

  const PRIZES = {
    1: { fa: 'قهرمان',      icon: '🥇', elo: 500, coins: 1000, medal: 'gold' },
    2: { fa: 'نایب‌قهرمان', icon: '🥈', elo: 300, coins: 500,  medal: 'silver' },
    3: { fa: 'سوم',         icon: '🥉', elo: 150, coins: 250,  medal: 'bronze' }
  };

  const ENTRY_FEE = 100;
  const TOURNAMENT_DAY = 6;   // شنبه
  const TOURNAMENT_HOUR = 20;
  const TOURNAMENT_MINUTE = 0;
  const REGISTRATION_WINDOW = 24 * 60 * 60 * 1000;

  const ROUND_NAMES = {
    8:  ['یک‌چهارم', 'نیمه‌نهایی', 'فینال'],
    16: ['دور اول', 'یک‌چهارم', 'نیمه‌نهایی', 'فینال']
  };

  const ROUND_ICONS = {
    8:  ['🎯', '⚔️', '👑'],
    16: ['🥊', '🎯', '⚔️', '👑']
  };

  const AI_NAMES = [
    'AliReza', 'Sara', 'Mohammad', 'Zahra', 'Reza', 'Fateme',
    'Amir', 'Narges', 'Hossein', 'Maryam', 'Mehdi', 'Setareh',
    'Arash', 'Laleh', 'Kian', 'Parisa', 'Sina', 'Yasmin',
    'Omid', 'Roya', 'Behnam', 'Shirin'
  ];

  const AI_AVATARS = ['🦁', '🐯', '🦊', '🐺', '🐻', '🐼', '🦅', '🐉', '🦄', '🐆', '🦈', '🐧'];

  const AI_LEVELS = ['medium', 'hard', 'hard', 'master'];

  const STATUS = {
    UPCOMING: 'upcoming',
    REGISTRATION: 'registration',
    ONGOING: 'ongoing',
    FINISHED: 'finished',
    CANCELLED: 'cancelled'
  };

  /* ─────────────────────────────────────────────
     وضعیت
     ───────────────────────────────────────────── */
  const state = {
    current: null,
    history: [],
    myRegistration: null,
    listeners: [],
    countdownTimer: null
  };

  /* ─────────────────────────────────────────────
     کمکی‌ها
     ───────────────────────────────────────────── */
  function _storage() { return global.HokmStorage; }
  function _profile() { return global.HokmProfile; }
  function _audio() { return global.HokmAudio; }
  function _ui() { return global.HokmUI; }
  function _game() { return global.HokmGame; }

  function _emit(event, data) {
    state.listeners.forEach(({ event: e, handler }) => {
      if (e === event || e === '*') {
        try { handler(data); } catch (err) { console.error(err); }
      }
    });
  }

  function _toPersianNumber(n) {
    const fa = ['۰', '۱', '۲', '۳', '۴', '۵', '۶', '۷', '۸', '۹'];
    return String(n).replace(/\d/g, d => fa[+d]);
  }

  function _escapeHtml(str) {
    if (str == null) return '';
    return String(str)
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;')
      .replace(/'/g, '&#39;');
  }

  function _padZero(n) {
    return String(n).padStart(2, '0');
  }

  function _randomPick(arr) {
    return arr[Math.floor(Math.random() * arr.length)];
  }

  function _getNextTournamentTime() {
    const now = new Date();
    const result = new Date(now);
    const currentDay = now.getDay();
    let daysUntil = (TOURNAMENT_DAY - currentDay + 7) % 7;

    if (daysUntil === 0) {
      const todayTarget = new Date(now);
      todayTarget.setHours(TOURNAMENT_HOUR, TOURNAMENT_MINUTE, 0, 0);
      if (now >= todayTarget) daysUntil = 7;
    }

    result.setDate(now.getDate() + daysUntil);
    result.setHours(TOURNAMENT_HOUR, TOURNAMENT_MINUTE, 0, 0);
    return result;
  }

  function _getTimeRemaining(targetTime) {
    const diff = targetTime - Date.now();
    if (diff <= 0) {
      return { past: true, days: 0, hours: 0, minutes: 0, seconds: 0, total: 0 };
    }
    return {
      past: false,
      days:    Math.floor(diff / 86400000),
      hours:   Math.floor((diff % 86400000) / 3600000),
      minutes: Math.floor((diff % 3600000) / 60000),
      seconds: Math.floor((diff % 60000) / 1000),
      total: diff
    };
  }

  function _formatCountdown(remaining) {
    if (remaining.past) return 'شروع شد!';
    if (remaining.days > 0) {
      return `${_toPersianNumber(remaining.days)} روز و ${_toPersianNumber(remaining.hours)} ساعت`;
    }
    if (remaining.hours > 0) {
      return `${_toPersianNumber(remaining.hours)}:${_toPersianNumber(_padZero(remaining.minutes))}:${_toPersianNumber(_padZero(remaining.seconds))}`;
    }
    return `${_toPersianNumber(remaining.minutes)}:${_toPersianNumber(_padZero(remaining.seconds))}`;
  }

  function _getTournamentStatus(tournament) {
    if (!tournament) return STATUS.UPCOMING;
    if (tournament.cancelled) return STATUS.CANCELLED;
    if (tournament.finished) return STATUS.FINISHED;
    if (tournament.bracket) return STATUS.ONGOING;   // اگه bracket ساخته شده → در حال اجرا
    return STATUS.REGISTRATION;
  }

  /* ─────────────────────────────────────────────
     ذخیره/بارگذاری
     ───────────────────────────────────────────── */
  function _load() {
    try {
      const raw = localStorage.getItem(STORAGE_KEY);
      if (!raw) {
        // 🎯 هیچ تورنمنتی نمی‌سازیم — فقط وقتی کاربر خواست
        return;
      }

      const data = JSON.parse(raw);
      state.current = data.current || null;
      state.history = data.history || [];
      state.myRegistration = data.myRegistration || null;

      // اگه تورنمنت خیلی قدیمی بود → به تاریخچه
      if (state.current && state.current.finished &&
          Date.now() > state.current.finishedAt + 7 * 24 * 60 * 60 * 1000) {
        state.history.unshift(state.current);
        state.current = null;
        state.myRegistration = null;
        _save();
      }
    } catch (e) {
      console.warn('[Tournament] Load error:', e);
    }
  }

  function _save() {
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify({
        current: state.current,
        history: state.history.slice(0, 10),
        myRegistration: state.myRegistration,
        savedAt: Date.now()
      }));
    } catch (e) {
      console.warn('[Tournament] Save error:', e);
    }
  }

  /* ═══════════════════════════════════════════════════════════
     🎯 ساخت تورنمنت جدید — فقط وقتی کاربر کلیک می‌کنه
     ═══════════════════════════════════════════════════════════ */
  function _createNewTournament(format = '8') {
    const formatInfo = FORMATS[format] || FORMATS['8'];
    const startTime = _getNextTournamentTime().getTime();

    state.current = {
      id: 'tourn_' + Date.now().toString(36).toUpperCase(),
      format,
      size: formatInfo.size,
      startTime,
      entryFee: ENTRY_FEE,
      prizePool: formatInfo.size * ENTRY_FEE,
      players: [],           // 🎯 خالی — فقط کاربر
      bracket: null,         // 🎯 بعد از پر شدن ساخته می‌شه
      finished: false,
      cancelled: false,
      createdAt: Date.now(),
      currentRound: 0,
      myResult: null,        // 'champion' | 'runnerUp' | 'semiFinal' | 'quarterFinal'
      myWins: 0,
      myLosses: 0,
      currentMatchId: null
    };

    state.myRegistration = null;
    _save();

    console.log('%c🏆 تورنمنت جدید ساخته شد', 'color: #ffd60a; font-weight: bold;');
    console.log('فرمت:', formatInfo.fa);
    console.log('شناسه:', state.current.id);

    _emit('tournament:created', state.current);
    return state.current;
  }

  /* ═══════════════════════════════════════════════════════════
     🎯 ساخت Bracket وقتی کاربر ثبت‌نام کرد
     ═══════════════════════════════════════════════════════════ */
  function _buildBracketWithAI() {
    if (!state.current) return null;

    const me = state.myRegistration;
    if (!me) return null;

    const size = state.current.size;
    const myElo = me.elo || 1000;

    // ۱. کاربر + (size-1) حریف AI
    const players = [{
      id: 'me',
      name: me.name,
      avatar: me.avatar,
      elo: myElo,
      isMe: true,
      eliminated: false
    }];

    const usedNames = new Set([me.name]);
    const usedAvatars = new Set([me.avatar]);

    for (let i = 0; i < size - 1; i++) {
      let name, avatar;
      let attempts = 0;
      do {
        name = _randomPick(AI_NAMES);
        attempts++;
      } while (usedNames.has(name) && attempts < 50);
      attempts = 0;
      do {
        avatar = _randomPick(AI_AVATARS);
        attempts++;
      } while (usedAvatars.has(avatar) && attempts < 50);
      
      usedNames.add(name);
      usedAvatars.add(avatar);

      players.push({
        id: 'ai_' + i,
        name,
        avatar,
        elo: Math.max(800, myElo + Math.floor(Math.random() * 400) - 200),
        isMe: false,
        eliminated: false,
        aiLevel: _randomPick(AI_LEVELS)
      });
    }

    // ۲. شافل
    const shuffled = players.slice().sort(() => Math.random() - 0.5);

    // ۳. ساخت bracket با توجه به size
    const rounds = FORMATS[state.current.format].rounds;
    const bracket = { rounds: [], winner: null };

    // دور اول (size/2 مسابقه)
    const firstRoundMatches = [];
    for (let i = 0; i < size / 2; i++) {
      firstRoundMatches.push({
        id: 'r0_m' + i,
        roundIndex: 0,
        matchIndex: i,
        player1: shuffled[i * 2],
        player2: shuffled[i * 2 + 1],
        winner: null,
        score1: 0,
        score2: 0,
        played: false
      });
    }
    bracket.rounds.push(firstRoundMatches);

    // بقیه دورها (خالی)
    let matchesInRound = size / 4;
    for (let r = 1; r < rounds; r++) {
      const roundMatches = [];
      for (let i = 0; i < matchesInRound; i++) {
        roundMatches.push({
          id: `r${r}_m${i}`,
          roundIndex: r,
          matchIndex: i,
          player1: null,
          player2: null,
          winner: null,
          score1: 0,
          score2: 0,
          played: false
        });
      }
      bracket.rounds.push(roundMatches);
      matchesInRound = Math.floor(matchesInRound / 2);
    }

    state.current.players = players;
    state.current.bracket = bracket;
    state.current.currentRound = 0;
    state.current.currentMatchId = _findMyMatch()?.id || null;

    _save();

    console.log('%c🎯 Bracket ساخته شد', 'color: #06d6a0; font-weight: bold;');
    console.log('تعداد بازیکنان:', players.length);
    console.log('تعداد دورها:', rounds);

    _emit('tournament:bracketBuilt', bracket);
    return bracket;
  }

  /* ─────────────────────────────────────────────
     پیدا کردن مسابقه فعلی کاربر
     ───────────────────────────────────────────── */
  function _findMyMatch() {
    if (!state.current?.bracket) return null;
    const currentRound = state.current.bracket.rounds[state.current.currentRound];
    if (!currentRound) return null;
    return currentRound.find(m =>
      (m.player1?.isMe || m.player2?.isMe) && !m.played
    ) || null;
  }

  function _getOpponent(match) {
    if (!match) return null;
    if (match.player1?.isMe) return match.player2;
    if (match.player2?.isMe) return match.player1;
    return null;
  }

  /* ─────────────────────────────────────────────
     شبیه‌سازی مسابقات AI vs AI
     ───────────────────────────────────────────── */
  function _simulateOtherMatches() {
    if (!state.current?.bracket) return;

    const round = state.current.bracket.rounds[state.current.currentRound];
    if (!round) return;

    round.forEach(m => {
      if (m.played) return;
      if (!m.player1 || !m.player2) return;
      if (m.player1.isMe || m.player2.isMe) return;

      // شبیه‌سازی بر اساس ELO
      const p1Str = m.player1.elo + Math.random() * 200;
      const p2Str = m.player2.elo + Math.random() * 200;
      const winner = p1Str > p2Str ? m.player1 : m.player2;
      const loser = winner === m.player1 ? m.player2 : m.player1;

      const winScore = 7;
      const loseScore = Math.floor(Math.random() * 6);

      m.played = true;
      m.winner = winner;
      m.score1 = winner === m.player1 ? winScore : loseScore;
      m.score2 = winner === m.player2 ? winScore : loseScore;
      loser.eliminated = true;

      console.log(`%c🤖 ${winner.name} ${m.score1}-${m.score2} ${loser.name}`,
        'color: #8a8275; font-size: 11px;');
    });
  }

  /* ─────────────────────────────────────────────
     پیشرفت به دور بعد
     ───────────────────────────────────────────── */
  function _advanceRound() {
    if (!state.current?.bracket) return;

    const currentRound = state.current.bracket.rounds[state.current.currentRound];
    const allPlayed = currentRound.every(m => m.played);
    if (!allPlayed) return;

    const winners = currentRound.map(m => m.winner);
    const nextRoundIndex = state.current.currentRound + 1;

    if (nextRoundIndex >= state.current.bracket.rounds.length) {
      // فینال تموم شد → قهرمان
      state.current.bracket.winner = winners[0];
      return;
    }

    const nextRound = state.current.bracket.rounds[nextRoundIndex];
    for (let i = 0; i < nextRound.length; i++) {
      nextRound[i].player1 = winners[i * 2];
      nextRound[i].player2 = winners[i * 2 + 1];
    }

    state.current.currentRound = nextRoundIndex;
    state.current.currentMatchId = _findMyMatch()?.id || null;

    console.log(`%c🏆 دور ${nextRoundIndex + 1} آماده شد`, 'color: #ffd60a; font-weight: bold;');

    _save();
    _emit('tournament:roundAdvanced', {
      roundIndex: nextRoundIndex,
      roundName: ROUND_NAMES[state.current.format][nextRoundIndex]
    });
  }

  /* ─────────────────────────────────────────────
     پایان تورنمنت + جایزه
     ───────────────────────────────────────────── */
  function _finishTournament(myResult) {
    if (!state.current) return;

    state.current.finished = true;
    state.current.finishedAt = Date.now();
    state.current.myResult = myResult;

    const prize = PRIZES[myResult === 'champion' ? 1 :
                          myResult === 'runnerUp' ? 2 : 3];

    if (prize) {
      const profile = _profile();
      if (profile) {
        if (prize.coins && typeof profile.addCoins === 'function') {
          profile.addCoins(prize.coins);
        }
        if (prize.elo && typeof profile.applyEloChange === 'function') {
          profile.applyEloChange(prize.elo);
        }
      }
    }

    // ذخیره در تاریخچه
    state.history.unshift({
      ...state.current,
      historyDate: Date.now()
    });
    if (state.history.length > 10) state.history.length = 10;

    const resultText = {
      champion:     'قهرمان! 🏆',
      runnerUp:     'نایب‌قهرمان! 🥈',
      semiFinal:    'به نیمه‌نهایی رسیدی 🥉',
      quarterFinal: 'به یک‌چهارم رسیدی'
    }[myResult] || 'پایان';

    console.log(`%c🏁 تورنمنت تمام شد — ${resultText}`,
      'color: #ffd60a; font-weight: bold; font-size: 16px;');

    _save();
    _emit('tournament:finished', {
      tournament: state.current,
      result: myResult,
      prize
    });
  }

  /* ═══════════════════════════════════════════════════════════
     API عمومی
     ═══════════════════════════════════════════════════════════ */
  const Tournament = {

    FORMATS,
    PRIZES,
    STATUS,
    ENTRY_FEE,

    init() {
      _load();
      _startCountdown();
      Tournament.render();

      console.log(
        `%c🏆 Tournament loaded — ${state.current ? 'فعال: ' + state.current.id : 'هیچ تورنمنتی فعال نیست'}`,
        'color: #ffd60a; font-weight: bold;'
      );
      return state;
    },

    /* ─── Getterها ─── */

    getCurrent() {
      return state.current ? { ...state.current } : null;
    },

    getHistory() {
      return state.history.slice();
    },

    getStatus() {
      return _getTournamentStatus(state.current);
    },

    getTimeRemaining() {
      if (!state.current) return null;
      return _getTimeRemaining(state.current.startTime);
    },

    getPrizePool() {
      return state.current?.prizePool || 0;
    },

    isRegistered() {
      return !!state.myRegistration;
    },

    getMyRegistration() {
      return state.myRegistration;
    },

    getPlayerCount() {
      return state.current?.players?.length || 0;
    },

    getMaxPlayers() {
      return state.current?.size || 8;
    },

    getMyMatch() {
      return _findMyMatch();
    },

    getOpponent(match) {
      return _getOpponent(match || _findMyMatch());
    },

    /* ─── ساخت دستی (فقط با کلیک کاربر) ─── */

    create(format = '8') {
      if (state.current && !state.current.finished) {
        return { ok: false, error: 'تورنمنت فعال داری' };
      }
      _createNewTournament(format);
      Tournament.render();
      return { ok: true, tournament: state.current };
    },

    /* ─── ثبت‌نام ─── */

    register() {
      if (!state.current) {
        return { ok: false, error: 'اول تورنمنت بساز' };
      }

      const status = _getTournamentStatus(state.current);
      if (status === STATUS.FINISHED) {
        return { ok: false, error: 'تورنمنت تمام شده' };
      }
      if (status === STATUS.ONGOING) {
        return { ok: false, error: 'تورنمنت شروع شده' };
      }
      if (state.myRegistration) {
        return { ok: false, error: 'قبلاً ثبت‌نام کرده‌ای' };
      }

      // چک سکه
      const profile = _profile();
      if (!profile) {
        return { ok: false, error: 'پروفایل یافت نشد' };
      }

      const myCoins = profile.getCoins ? profile.getCoins() : 100;
      if (myCoins < state.current.entryFee) {
        return { ok: false, error: `سکه کافی نداری (نیاز: ${state.current.entryFee})` };
      }

      // پرداخت
      if (profile.spendCoins) {
        const paid = profile.spendCoins(state.current.entryFee);
        if (!paid) {
          return { ok: false, error: 'پرداخت ناموفق' };
        }
      }

      // ثبت‌نام
      const me = profile.get ? profile.get() : { name: 'تو', avatar: '😎' };
      const myEntry = {
        id: 'me_' + Date.now(),
        name: me.name || 'تو',
        avatar: me.avatar || '😎',
        elo: me.elo || 1000,
        isMe: true,
        registeredAt: Date.now()
      };

      state.myRegistration = myEntry;
      state.current.players.push(myEntry);

      _save();

      if (_audio()) _audio().play('coin');
      _emit('tournament:registered', { tournament: state.current, me: myEntry });

      console.log('%c✅ ثبت‌نام موفق', 'color: #06d6a0; font-weight: bold;');

      // 🎯 حالا bracket با AI ساخته می‌شه
      _buildBracketWithAI();
      Tournament.render();

      return { ok: true, entry: myEntry };
    },

    cancelRegistration() {
      if (!state.myRegistration) {
        return { ok: false, error: 'ثبت‌نامی نیست' };
      }

      const status = _getTournamentStatus(state.current);
      if (status === STATUS.ONGOING || status === STATUS.FINISHED) {
        return { ok: false, error: 'دیگر قابل لغو نیست' };
      }

      const idx = state.current.players.findIndex(p => p.isMe);
      if (idx !== -1) state.current.players.splice(idx, 1);

      const profile = _profile();
      if (profile && profile.addCoins) {
        profile.addCoins(state.current.entryFee);
      }

      state.myRegistration = null;
      state.current.bracket = null;
      state.current.players = [];
      _save();
      Tournament.render();
      _emit('tournament:cancelled-registration');

      return { ok: true };
    },

    /* ─── شروع مسابقه ─── */

    startMyMatch() {
      if (!state.current) {
        return { ok: false, error: 'تورنمنتی نیست' };
      }

      const myMatch = _findMyMatch();
      if (!myMatch) {
        return { ok: false, error: 'مسابقه‌ای پیدا نشد' };
      }

      const opponent = _getOpponent(myMatch);
      if (!opponent) {
        return { ok: false, error: 'حریفی پیدا نشد' };
      }

      console.log(`%c🎮 شروع مسابقه vs ${opponent.name} (ELO ${opponent.elo})`,
        'color: #06d6a0; font-weight: bold;');

      // شروع بازی با mode: tournament
      const game = _game();
      if (game && typeof game.start === 'function') {
        game.start({
          mode: 'tournament',
          aiLevel: opponent.aiLevel || 'hard',
          tournamentMatch: {
            matchId: myMatch.id,
            round: state.current.currentRound,
            opponentName: opponent.name,
            opponentAvatar: opponent.avatar,
            opponentElo: opponent.elo
          }
        });
      }

      return { ok: true, match: myMatch, opponent };
    },

    /* ─── پایان مسابقه (از game.js صدا زده می‌شه) ─── */

    onMatchEnd({ matchId, win, myScore, opponentScore }) {
      if (!state.current || !state.current.bracket) return;

      const myMatch = _findMyMatch();
      if (!myMatch || myMatch.id !== matchId) {
        console.warn('⚠️ مسابقه پیدا نشد:', matchId);
        return;
      }

      myMatch.played = true;

      if (myMatch.player1?.isMe) {
        myMatch.score1 = myScore;
        myMatch.score2 = opponentScore;
        myMatch.winner = win ? myMatch.player1 : myMatch.player2;
      } else {
        myMatch.score1 = opponentScore;
        myMatch.score2 = myScore;
        myMatch.winner = win ? myMatch.player2 : myMatch.player1;
      }

      const loser = win ? (myMatch.player1.isMe ? myMatch.player2 : myMatch.player1)
                        : (myMatch.player1.isMe ? myMatch.player1 : myMatch.player2);
      if (loser) loser.eliminated = true;

      if (win) {
        state.current.myWins++;
        console.log(`%c✅ بردی! (${myScore} - ${opponentScore})`,
          'color: #06d6a0; font-weight: bold;');
      } else {
        state.current.myLosses++;
        console.log(`%c❌ باختی! (${myScore} - ${opponentScore})`,
          'color: #ef476f; font-weight: bold;');
      }

      // شبیه‌سازی بقیه مسابقات
      _simulateOtherMatches();

      // پیشرفت
      if (win) {
        _advanceRound();
      } else {
        // حذف شدی
        const currentRound = state.current.currentRound;
        const totalRounds = FORMATS[state.current.format].rounds;
        let myResult;
        if (currentRound === totalRounds - 1) myResult = 'runnerUp';
        else if (currentRound === totalRounds - 2) myResult = 'semiFinal';
        else myResult = 'quarterFinal';
        _finishTournament(myResult);
      }

      _save();
      _emit('tournament:matchEnd', {
        matchId, win, myScore, opponentScore,
        tournament: state.current
      });

      Tournament.render();
    },

    /* ─── رندر ─── */

    render() {
      const container = document.querySelector('.tournament-container');
      if (!container) return;

      // اگه تورنمنتی نیست → دکمه ساخت
      if (!state.current) {
        _renderEmpty(container);
        return;
      }

      // اگه تورنمنت تموم شده → انتقال به تاریخچه
      if (state.current.finished && state.current.myResult) {
        _renderFinished(container);
        return;
      }

      // اگه ثبت‌نام نکرده → دکمه ثبت‌نام
      if (!state.myRegistration) {
        _renderRegistration(container);
        return;
      }

      // ثبت‌نام کرده → نمایش bracket
      _renderBracket(container);
    },

    on(event, handler) {
      const entry = { event, handler };
      state.listeners.push(entry);
      return () => Tournament.off(event, handler);
    },

    off(event, handler) {
      state.listeners = state.listeners.filter(
        l => !(l.event === event && l.handler === handler)
      );
    },

    reset() {
      localStorage.removeItem(STORAGE_KEY);
      state.current = null;
      state.history = [];
      state.myRegistration = null;
      Tournament.render();
    }
  };

  /* ═══════════════════════════════════════════════════════════
     رندرها
     ═══════════════════════════════════════════════════════════ */

  /* 🎯 حالت ۱: هیچ تورنمنتی نیست */
  function _renderEmpty(container) {
    container.innerHTML = `
      <h2 class="screen-title">🏆 تورنمنت</h2>
      <div class="empty-state" style="text-align: center; padding: 40px 20px;">
        <div style="font-size: 64px; margin-bottom: 16px;">🏆</div>
        <div class="empty-state-title" style="font-size: 18px; margin-bottom: 8px;">
          هنوز تورنمنتی نساختی
        </div>
        <div style="color: var(--text-muted); font-size: 13px; margin-bottom: 24px;">
          با ${_toPersianNumber(ENTRY_FEE)} سکه ثبت‌نام کن و با ۷ حریف رقابت کن
        </div>
        <div style="display: flex; gap: 12px; justify-content: center; flex-wrap: wrap;">
          <button class="btn btn-primary btn-large" id="btnCreate8">
            🎯 ساخت تورنمنت ۸ نفره
          </button>
          <button class="btn btn-outline btn-large" id="btnCreate16">
            🏅 ساخت تورنمنت ۱۶ نفره
          </button>
        </div>
      </div>
    `;

    document.getElementById('btnCreate8')?.addEventListener('click', () => {
      const res = Tournament.create('8');
      if (!res.ok && _ui()) _ui().showToast('خطا', res.error, 'error');
    });

    document.getElementById('btnCreate16')?.addEventListener('click', () => {
      const res = Tournament.create('16');
      if (!res.ok && _ui()) _ui().showToast('خطا', res.error, 'error');
    });
  }

  /* 🎯 حالت ۲: تورنمنت هست، ولی ثبت‌نام نکرده */
  function _renderRegistration(container) {
    const formatInfo = FORMATS[state.current.format] || FORMATS['8'];
    const prizePool = state.current.prizePool;
    const profile = _profile();
    const myCoins = profile?.getCoins ? profile.getCoins() : 0;
    const canAfford = myCoins >= state.current.entryFee;

    container.innerHTML = `
      <h2 class="screen-title">🏆 تورنمنت ${formatInfo.fa}</h2>

      <div class="tournament-card">
        <div class="tournament-header">
          <span class="tournament-badge">${formatInfo.icon} حذفی ${formatInfo.fa}</span>
          <span class="tournament-time" style="color: var(--color-success);">
            ✅ ثبت‌نام باز
          </span>
        </div>

        <div style="display: grid; grid-template-columns: repeat(2, 1fr); gap: 12px; margin: 16px 0;">
          <div class="stat-card">
            <div class="stat-value">${_toPersianNumber(formatInfo.size)}</div>
            <div class="stat-label">ظرفیت</div>
          </div>
          <div class="stat-card">
            <div class="stat-value" style="color: var(--accent);">
              ${_toPersianNumber(prizePool)}
            </div>
            <div class="stat-label">🪙 جایزه کل</div>
          </div>
        </div>

        <ul class="tournament-prizes">
          ${Object.entries(PRIZES).map(([rank, prize]) => `
            <li>
              <span style="font-size: 20px;">${prize.icon}</span>
              <span style="flex: 1;">${prize.fa}</span>
              <span style="color: var(--accent); font-weight: 700;">+${_toPersianNumber(prize.elo)} ELO</span>
              <span style="color: var(--text-muted); font-size: 11px;">🪙 ${_toPersianNumber(prize.coins)}</span>
            </li>
          `).join('')}
        </ul>

        <div style="margin-top: 20px;">
          <button class="btn btn-primary btn-large btn-block" id="btnJoin"
                  ${!canAfford ? 'disabled style="opacity: 0.5; cursor: not-allowed;"' : ''}>
            ${canAfford
              ? `💰 ثبت‌نام با ${_toPersianNumber(state.current.entryFee)} سکه`
              : `❌ سکه کافی نداری (${_toPersianNumber(myCoins)}/${_toPersianNumber(state.current.entryFee)})`}
          </button>
        </div>
      </div>
    `;

    document.getElementById('btnJoin')?.addEventListener('click', () => {
      if (!canAfford) return;
      const res = Tournament.register();
      if (res.ok && _ui()) {
        _ui().showToast('✅ ثبت‌نام موفق!', 'حریفان آماده شدن', 'success', 3000);
      } else if (_ui()) {
        _ui().showToast('خطا', res.error, 'error');
      }
    });
  }

  /* 🎯 حالت ۳: ثبت‌نام کرده → نمایش bracket */
  function _renderBracket(container) {
    const myMatch = _findMyMatch();
    const opponent = _getOpponent(myMatch);
    const roundNames = ROUND_NAMES[state.current.format];
    const roundIcons = ROUND_ICONS[state.current.format];
    const currentRoundName = roundNames[state.current.currentRound] || 'فینال';
    const currentRoundIcon = roundIcons[state.current.currentRound] || '👑';

    container.innerHTML = `
      <h2 class="screen-title">🏆 تورنمنت ${FORMATS[state.current.format].fa}</h2>

      <div class="tournament-card">
        <div class="tournament-header">
          <span class="tournament-badge">
            ${currentRoundIcon} ${currentRoundName}
          </span>
          <span class="tournament-time">
            ✅ ${_toPersianNumber(state.current.myWins)} برد · ❌ ${_toPersianNumber(state.current.myLosses)} باخت
          </span>
        </div>

        ${myMatch ? `
          <div style="
            background: linear-gradient(135deg, var(--bg-elevated), var(--bg-secondary));
            border: 2px solid var(--accent);
            border-radius: var(--radius-md);
            padding: 20px;
            margin: 16px 0;
          ">
            <div style="text-align: center; font-size: 12px; color: var(--text-muted); margin-bottom: 16px;">
              🎮 مسابقه بعدی تو
            </div>
            <div style="display: flex; align-items: center; justify-content: space-around; gap: 12px;">
              <div style="text-align: center;">
                <div style="font-size: 48px; margin-bottom: 6px;">😎</div>
                <div style="font-weight: 700; color: var(--accent);">تو</div>
              </div>
              <div style="font-size: 20px; font-weight: 900; color: var(--accent);">VS</div>
              <div style="text-align: center;">
                <div style="font-size: 48px; margin-bottom: 6px;">${_escapeHtml(opponent?.avatar || '🤖')}</div>
                <div style="font-weight: 700;">${_escapeHtml(opponent?.name || '?')}</div>
                <div style="font-size: 11px; color: var(--text-muted); margin-top: 2px;">
                  ELO ${_toPersianNumber(opponent?.elo || 0)}
                </div>
              </div>
            </div>
            <button class="btn btn-primary btn-large btn-block" id="btnPlayMatch" style="margin-top: 20px;">
              🎮 شروع مسابقه
            </button>
          </div>
        ` : `
          <div style="text-align: center; padding: 24px; color: var(--text-muted);">
            ⏳ در انتظار دور بعد...
          </div>
        `}

        <details style="margin-top: 16px;">
          <summary style="cursor: pointer; padding: 8px 0; color: var(--text-secondary); font-size: 13px;">
            📊 مشاهده جدول کامل
          </summary>
          <div style="margin-top: 12px;">
            ${_renderBracketTable()}
          </div>
        </details>
      </div>
    `;

    document.getElementById('btnPlayMatch')?.addEventListener('click', () => {
      const res = Tournament.startMyMatch();
      if (!res.ok && _ui()) _ui().showToast('خطا', res.error, 'error');
    });
  }

  function _renderBracketTable() {
    const bracket = state.current.bracket;
    if (!bracket) return '';

    const roundNames = ROUND_NAMES[state.current.format];
    const roundIcons = ROUND_ICONS[state.current.format];

    return bracket.rounds.map((round, rIdx) => `
      <div style="margin-bottom: 16px;">
        <h4 style="font-size: 13px; color: var(--accent); margin-bottom: 8px;">
          ${roundIcons[rIdx]} ${roundNames[rIdx]}
        </h4>
        <div style="display: grid; grid-template-columns: repeat(auto-fit, minmax(180px, 1fr)); gap: 8px;">
          ${round.map(m => `
            <div style="
              background: var(--bg-elevated);
              border: 1px solid ${m.played ? 'var(--accent)' : 'var(--border-color)'};
              border-radius: var(--radius-sm);
              padding: 8px;
              font-size: 11px;
            ">
              <div style="display: flex; justify-content: space-between; padding: 3px 0;
                          ${m.winner === m.player1 ? 'font-weight: 700; color: var(--accent);' : ''}">
                <span>${_escapeHtml(m.player1?.avatar || '?')} ${_escapeHtml(m.player1?.name || '—')}</span>
                <span>${m.played ? _toPersianNumber(m.score1) : '-'}</span>
              </div>
              <div style="display: flex; justify-content: space-between; padding: 3px 0;
                          ${m.winner === m.player2 ? 'font-weight: 700; color: var(--accent);' : ''}">
                <span>${_escapeHtml(m.player2?.avatar || '?')} ${_escapeHtml(m.player2?.name || '—')}</span>
                <span>${m.played ? _toPersianNumber(m.score2) : '-'}</span>
              </div>
            </div>
          `).join('')}
        </div>
      </div>
    `).join('');
  }

  /* 🎯 حالت ۴: تموم شده */
  function _renderFinished(container) {
    const resultText = {
      champion:     '🏆 قهرمان شدی!',
      runnerUp:     '🥈 نایب‌قهرمان!',
      semiFinal:    '🥉 به نیمه‌نهایی رسیدی',
      quarterFinal: 'به یک‌چهارم رسیدی'
    }[state.current.myResult] || 'پایان';

    const prize = PRIZES[state.current.myResult === 'champion' ? 1 :
                          state.current.myResult === 'runnerUp' ? 2 : 3];

    container.innerHTML = `
      <h2 class="screen-title">🏆 تورنمنت تمام شد</h2>

      <div class="tournament-card" style="text-align: center; padding: 32px;">
        <div style="font-size: 64px; margin-bottom: 16px;">
          ${state.current.myResult === 'champion' ? '🏆' :
            state.current.myResult === 'runnerUp' ? '🥈' : '🥉'}
        </div>
        <h3 style="color: var(--accent); margin-bottom: 16px;">${resultText}</h3>
        ${prize ? `
          <div style="display: flex; justify-content: center; gap: 24px; margin: 20px 0;">
            <div>
              <div style="font-size: 24px; color: var(--accent); font-weight: 900;">
                +${_toPersianNumber(prize.elo)}
              </div>
              <div style="font-size: 11px; color: var(--text-muted);">ELO</div>
            </div>
            <div>
              <div style="font-size: 24px; color: var(--accent); font-weight: 900;">
                ${_toPersianNumber(prize.coins)}
              </div>
              <div style="font-size: 11px; color: var(--text-muted);">🪙 سکه</div>
            </div>
          </div>
        ` : ''}
        <button class="btn btn-primary btn-large" id="btnNextTournament" style="margin-top: 16px;">
          ✨ تورنمنت بعدی
        </button>
      </div>
    `;

    document.getElementById('btnNextTournament')?.addEventListener('click', () => {
      state.current = null;
      state.myRegistration = null;
      _save();
      Tournament.render();
    });
  }

  /* ─────────────────────────────────────────────
     شمارش معکوس
     ───────────────────────────────────────────── */
  function _startCountdown() {
    if (state.countdownTimer) clearInterval(state.countdownTimer);
    state.countdownTimer = setInterval(() => {
      const el = document.getElementById('tournamentCountdown');
      if (!el || !state.current) return;
      const remaining = _getTimeRemaining(state.current.startTime);
      el.textContent = _formatCountdown(remaining);
    }, 1000);
  }

  /* ─────────────────────────────────────────────
     Bootstrap
     ───────────────────────────────────────────── */
  function bootstrap() {
    Tournament.init();
    if (global._tournamentBootstrapped) return;
    global._tournamentBootstrapped = true;
    window.addEventListener('beforeunload', () => {
      if (state.countdownTimer) clearInterval(state.countdownTimer);
    });
  }

  /* ─────────────────────────────────────────────
     Export
     ───────────────────────────────────────────── */
  global.HokmTournament = Tournament;

  if (typeof document !== 'undefined') {
    if (document.readyState === 'loading') {
      document.addEventListener('DOMContentLoaded', () => setTimeout(bootstrap, 200));
    } else {
      setTimeout(bootstrap, 200);
    }
  }

  console.log('%c🏆 Tournament v7.0.0 loaded — فقط با کلیک کاربر ساخته می‌شه',
    'color: #ffd60a; font-weight: bold; font-size: 13px;');

})(typeof window !== 'undefined' ? window : globalThis);