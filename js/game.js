/* ═══════════════════════════════════════════════════════════
   🎮 HOKM PRO v7.0.0 — game.js
   قلب بازی: منطق کامل + پشتیبانی تورنمنت
   
   🐛 تغییرات v7.0.0:
   ✅ رفع کارت‌های تکراری (v6.3.1)
   ✅ رفع توزیع ناقص (v6.3.1)
   ✅ رفع Toast (v6.3.1)
   ✅ رفع تایمر ۸ و ۵ ثانیه (v6.3.1)
   🆕 پشتیبانی حالت تورنمنت (mode: 'tournament')
   🆕 اطلاع‌رسانی نتیجه به HokmTournament
   ═══════════════════════════════════════════════════════════ */

(function (global) {
  'use strict';

  /* ─────────────────────────────────────────────
     ثابت‌ها
     ───────────────────────────────────────────── */
  const SUITS = {
    spades:   { id: 'spades',   symbol: '♠', fa: 'پیک',  color: 'black', order: 0 },
    hearts:   { id: 'hearts',   symbol: '♥', fa: 'دل',   color: 'red',   order: 1 },
    diamonds: { id: 'diamonds', symbol: '♦', fa: 'خشت',  color: 'red',   order: 2 },
    clubs:    { id: 'clubs',    symbol: '♣', fa: 'گشنیز', color: 'black', order: 3 }
  };

  const SUIT_LIST = ['spades', 'hearts', 'diamonds', 'clubs'];
  const SUIT_SYMBOLS = { spades: '♠', hearts: '♥', diamonds: '♦', clubs: '♣' };
  const SUIT_NAMES_FA = { spades: 'پیک', hearts: 'دل', diamonds: 'خشت', clubs: 'گشنیز' };

  const RANKS = {
    2:  { id: 2,  symbol: '2' },
    3:  { id: 3,  symbol: '3' },
    4:  { id: 4,  symbol: '4' },
    5:  { id: 5,  symbol: '5' },
    6:  { id: 6,  symbol: '6' },
    7:  { id: 7,  symbol: '7' },
    8:  { id: 8,  symbol: '8' },
    9:  { id: 9,  symbol: '9' },
    10: { id: 10, symbol: '10' },
    11: { id: 11, symbol: 'J' },
    12: { id: 12, symbol: 'Q' },
    13: { id: 13, symbol: 'K' },
    14: { id: 14, symbol: 'A' }
  };

  const PHASES = {
    IDLE: 'idle',
    DEALING: 'dealing',
    HOKM_SELECT: 'hokmSelect',
    PLAYING: 'playing',
    ROUND_END: 'roundEnd',
    GAME_END: 'gameEnd'
  };

  const ROUNDS_TO_WIN = 7;
  const TOTAL_ROUNDS = 13;

  const TIMER_DURATIONS = {
    fast: 15,
    normal: 30,
    slow: 45
  };

  /* ─────────────────────────────────────────────
     وضعیت بازی
     ───────────────────────────────────────────── */
  const state = {
    phase: PHASES.IDLE,
    playerCount: 4,
    players: [],
    deck: [],
    hokm: null,
    hokmCaller: null,
    currentPlayer: 0,
    leader: 0,
    trick: [],
    trickWinner: null,
    trickCount: 0,
    scores: { A: 0, B: 0 },
    rounds: [],
    timer: null,
    timerRemaining: 0,
    timerSpeed: 'normal',
    gameStartTime: 0,
    listeners: [],
    aiThinking: false,
    isPaused: false,
    turnCount: 0,
    _pendingDeck: null,
    _pendingDeckIndex: 0,
    _hokmSetInProgress: false,

    // 🆕 فیلدهای تورنمنت
    mode: 'normal',           // 'normal' | 'tournament'
    tournamentMatch: null     // { matchId, round, opponentName, opponentAvatar, opponentElo }
  };

  /* ─────────────────────────────────────────────
     کمکی‌ها
     ───────────────────────────────────────────── */
  function _storage() { return global.HokmStorage; }
  function _profile() { return global.HokmProfile; }
  function _audio() { return global.HokmAudio; }
  function _ai() { return global.HokmAI; }
  function _ui() { return global.HokmUI; }

  function _emit(event, data) {
    state.listeners.forEach(({ event: e, handler }) => {
      if (e === event || e === '*') {
        try { handler(data); } catch (err) { console.error(err); }
      }
    });
  }

  function _shuffle(arr) {
    const a = arr.slice();
    for (let i = a.length - 1; i > 0; i--) {
      const j = Math.floor(Math.random() * (i + 1));
      [a[i], a[j]] = [a[j], a[i]];
    }
    return a;
  }

  function _delay(ms) {
    return new Promise(resolve => setTimeout(resolve, ms));
  }

  // 🛡️ Toast امن (بدون throw)
  function _safeToast(title, message, type, duration) {
    try {
      if (_ui() && typeof _ui().showToast === 'function') {
        _ui().showToast(title, message, type, duration);
      }
    } catch (e) {
      console.warn('⚠️ Toast error (نادیده گرفته شد):', e);
    }
  }

  /* ─────────────────────────────────────────────
     ساخت دسته کارت
     ───────────────────────────────────────────── */
  function _createDeck() {
    const deck = [];
    SUIT_LIST.forEach(suit => {
      Object.values(RANKS).forEach(rank => {
        deck.push({
          suit,
          rank: rank.id,
          symbol: rank.symbol,
          id: `${suit}_${rank.id}`
        });
      });
    });
    return deck;
  }

  /* ─────────────────────────────────────────────
     تیم‌بندی
     ───────────────────────────────────────────── */
  function _assignTeams(count) {
    const teams = [];
    for (let i = 0; i < count; i++) {
      if (count === 4) teams.push(i % 2 === 0 ? 'A' : 'B');
      else teams.push(i === 0 ? 'A' : 'B');
    }
    return teams;
  }

  /* ─────────────────────────────────────────────
     ساخت بازیکنان
     ───────────────────────────────────────────── */
  function _createPlayers(count, aiLevel) {
    const players = [];
    const profile = _profile()?.get() || { name: 'تو', avatar: '😎' };
    const teams = _assignTeams(count);

    // 🆕 اگه تورنمنت بود، اسم حریف از tournamentMatch
    const tMatch = state.tournamentMatch;
    const aiConfigs = [
      {
        name: tMatch?.opponentName || 'P1',
        avatar: tMatch?.opponentAvatar || '🤖'
      },
      { name: 'هم‌تیمی', avatar: '🤝' },
      { name: 'P2', avatar: '🤖' }
    ];

    for (let i = 0; i < count; i++) {
      if (i === 0) {
        players.push({
          id: 'me',
          name: profile.name || 'تو',
          avatar: profile.avatar || '😎',
          hand: [],
          isAI: false,
          aiLevel: null,
          team: teams[i],
          seat: i
        });
      } else {
        const cfg = aiConfigs[i - 1] || { name: `AI ${i}`, avatar: '🤖' };
        players.push({
          id: 'ai_' + i,
          name: cfg.name,
          avatar: cfg.avatar,
          hand: [],
          isAI: true,
          aiLevel: aiLevel || 'medium',
          team: teams[i],
          seat: i
        });
      }
    }
    return players;
  }

  function _sortHand(player) {
    if (!player || !player.hand) return;
    player.hand.sort((a, b) => {
      const suitDiff = SUITS[a.suit].order - SUITS[b.suit].order;
      if (suitDiff !== 0) return suitDiff;
      return b.rank - a.rank;
    });
  }

  /* ─────────────────────────────────────────────
     حکم‌خوانی
     ───────────────────────────────────────────── */
  function _pickRandomHokmCaller() {
    return Math.floor(Math.random() * state.playerCount);
  }

  function _calculateSuitStrength(hand, suit) {
    let strength = 0;
    hand.forEach(card => {
      if (card.suit === suit) {
        strength += card.rank;
        if (card.rank === 14) strength += 5;
        if (card.rank === 13) strength += 2;
      }
    });
    return strength;
  }

  async function _autoSelectHokm(callerIdx) {
    const player = state.players[callerIdx];

    if (!player.isAI) {
      console.log('%c👑 منتظر انتخاب حکم از طرف کاربر...', 'color: #06d6a0; font-weight: bold;');
      return;
    }

    await _delay(800);

    const strengths = SUIT_LIST.map(suit => ({
      suit,
      strength: _calculateSuitStrength(player.hand, suit)
    }));
    strengths.sort((a, b) => b.strength - a.strength);
    const bestSuit = strengths[0].suit;

    console.log(`%c👑 ${player.name} حکم ${SUIT_NAMES_FA[bestSuit]} رو انتخاب کرد`, 'color: #ffd60a; font-weight: bold;');

    await _setHokm(bestSuit, callerIdx);
  }

  async function _setHokm(suit, callerIdx) {
    if (!SUIT_LIST.includes(suit)) return;

    if (state._hokmSetInProgress) {
      console.warn('⚠️ حکم قبلاً در حال تنظیم است');
      return;
    }
    state._hokmSetInProgress = true;

    try {
      state.hokm = suit;
      state.hokmCaller = callerIdx;

      _emit('hokm:set', { suit, callerIdx, player: state.players[callerIdx] });

      if (_audio()) _audio().play('claimHokm');
      if (_ui() && _ui().updateHokmDisplay) {
        _ui().updateHokmDisplay(suit);
      }

      await _dealRemainingCards();

      await _delay(1200);
      _startPlaying();
    } finally {
      state._hokmSetInProgress = false;
    }
  }

  /* ═══════════════════════════════════════════════════════════
     🎯 توزیع ۴+۴ کارت (بعد از حکم) — v6.3.1
     ═══════════════════════════════════════════════════════════ */
  async function _dealRemainingCards() {
    if (!state._pendingDeck) {
      console.error('❌ خطا: _pendingDeck خالی است!');
      return;
    }

    const deck = state._pendingDeck;
    let idx = state._pendingDeckIndex;

    const cardsLeft = deck.length - idx;
    const expectedCards = state.playerCount * 8;

    console.log(
      `%c🎴 کارت‌های باقی‌مانده: ${cardsLeft} (انتظار: ${expectedCards})`,
      'color: #06d6a0; font-weight: bold;'
    );

    if (cardsLeft < expectedCards) {
      console.error(`❌ کارت کافی نیست! ${cardsLeft} < ${expectedCards}`);
      return;
    }

    // مرحله ۴: ۴ کارت اول
    console.log('%c🎴 مرحله ۴: توزیع ۴ کارت اول...', 'color: #ffd60a; font-weight: bold;');
    for (let round = 0; round < 4; round++) {
      for (let p = 0; p < state.playerCount; p++) {
        if (idx < deck.length) {
          state.players[p].hand.push(deck[idx++]);
        }
      }
    }

    _sortHand(state.players[0]);
    _emit('cards:dealt', {
      hands: state.players.map(p => p.hand.slice()),
      players: state.players,
      stage: 'second_4'
    });

    if (_audio()) _audio().play('deal');
    await _delay(800);

    // مرحله ۵: ۴ کارت آخر
    console.log('%c🎴 مرحله ۵: توزیع ۴ کارت آخر...', 'color: #ffd60a; font-weight: bold;');
    for (let round = 0; round < 4; round++) {
      for (let p = 0; p < state.playerCount; p++) {
        if (idx < deck.length) {
          state.players[p].hand.push(deck[idx++]);
        }
      }
    }

    _sortHand(state.players[0]);
    _emit('cards:dealt', {
      hands: state.players.map(p => p.hand.slice()),
      players: state.players,
      stage: 'final_4'
    });

    if (_audio()) _audio().play('deal');
    await _delay(800);

    // پاک‌سازی + چک نهایی
    state._pendingDeck = null;
    state._pendingDeckIndex = idx;

    const handSizes = state.players.map(p => p.hand.length);
    const allCorrect = handSizes.every(size => size === 13);
    const totalCards = handSizes.reduce((a, b) => a + b, 0);

    console.log(`%c📊 اندازه دست‌ها: [${handSizes.join(', ')}] — مجموع: ${totalCards}`,
      'color: #06d6a0; font-weight: bold;');

    if (!allCorrect || totalCards !== 52) {
      console.error('❌ خطا در توزیع!', { handSizes, totalCards });
    } else {
      console.log('%c✅ توزیع کامل — هر بازیکن ۱۳ کارت', 'color: #06d6a0; font-weight: bold;');
    }

    // ۵ ثانیه توقف
    _safeToast('👀 ۵ ثانیه...', 'کارت‌هات رو ببین', 'info', 5000);
    await _delay(5000);
  }

  /* ─────────────────────────────────────────────
     شروع فاز بازی
     ───────────────────────────────────────────── */
  function _startPlaying() {
    state.phase = PHASES.PLAYING;
    state.trickCount = 0;
    state.scores = { A: 0, B: 0 };
    state.rounds = [];

    state.leader = (state.hokmCaller + 1) % state.playerCount;
    state.currentPlayer = state.leader;
    state.trick = [];

    _emit('phase:changed', { phase: PHASES.PLAYING });
    _emit('game:started', { hokm: state.hokm, leader: state.leader });

    _startTurn();
  }

  /* ═══════════════════════════════════════════════════════════
     قانون پیروی از خال
     ═══════════════════════════════════════════════════════════ */
  function _getValidCards(playerIdx) {
    const player = state.players[playerIdx];
    if (!player || !player.hand || player.hand.length === 0) return [];

    if (state.trick.length === 0) {
      return player.hand.slice();
    }

    const leadSuit = state.trick[0].card.suit;
    const sameSuit = player.hand.filter(c => c.suit === leadSuit);

    if (sameSuit.length > 0) {
      return sameSuit;
    }

    return player.hand.slice();
  }

  function _isValidCard(playerIdx, card) {
    if (!card) return false;
    const valid = _getValidCards(playerIdx);
    return valid.some(c => c.id === card.id);
  }

  /* ─────────────────────────────────────────────
     برنده دور
     ───────────────────────────────────────────── */
  function _determineTrickWinner() {
    if (state.trick.length === 0) return null;

    const leadSuit = state.trick[0].card.suit;
    const hokm = state.hokm;

    let winner = state.trick[0];

    for (let i = 1; i < state.trick.length; i++) {
      const current = state.trick[i];
      const wCard = winner.card;
      const cCard = current.card;

      const wIsHokm = wCard.suit === hokm;
      const cIsHokm = cCard.suit === hokm;

      if (cIsHokm && !wIsHokm) {
        winner = current;
        continue;
      }

      if (cIsHokm === wIsHokm) {
        if (cCard.suit === wCard.suit) {
          if (cCard.rank > wCard.rank) {
            winner = current;
          }
        } else if (cCard.suit === leadSuit && wCard.suit !== leadSuit) {
          winner = current;
        }
      }
    }

    return winner;
  }

  /* ─────────────────────────────────────────────
     نوبت
     ───────────────────────────────────────────── */
  function _startTurn() {
    if (state.phase !== PHASES.PLAYING) return;

    if (state.scores.A >= ROUNDS_TO_WIN || state.scores.B >= ROUNDS_TO_WIN) {
      _endGame();
      return;
    }
    if (state.trickCount >= TOTAL_ROUNDS) {
      _endGame();
      return;
    }

    _emit('turn:start', {
      playerIdx: state.currentPlayer,
      player: state.players[state.currentPlayer],
      trickCount: state.trickCount
    });

    _startTimer();

    const player = state.players[state.currentPlayer];
    if (player.isAI) {
      _aiPlay();
    }
  }

  function _startTimer() {
    _stopTimer();

    const duration = TIMER_DURATIONS[state.timerSpeed] || 30;
    state.timerRemaining = duration;

    _emit('timer:start', { duration });

    state.timer = setInterval(() => {
      if (state.isPaused) return;

      state.timerRemaining--;

      _emit('timer:tick', {
        remaining: state.timerRemaining,
        duration
      });

      if (state.timerRemaining === 10 && _audio()) {
        _audio().play('countdown');
      }

      if (state.timerRemaining <= 0) {
        _stopTimer();
        _onTimeout();
      }
    }, 1000);
  }

  function _stopTimer() {
    if (state.timer) {
      clearInterval(state.timer);
      state.timer = null;
    }
    _emit('timer:stop');
  }

  function _onTimeout() {
    _emit('turn:timeout', { playerIdx: state.currentPlayer });

    if (_audio()) _audio().play('timeout');

    const player = state.players[state.currentPlayer];

    if (!player.isAI) {
      const valid = _getValidCards(state.currentPlayer);
      if (valid.length > 0) {
        const card = valid[Math.floor(Math.random() * valid.length)];
        Game.playCard(state.currentPlayer, card);
      }
    } else {
      _aiPlay();
    }
  }

  /* ─────────────────────────────────────────────
     AI نوبت
     ───────────────────────────────────────────── */
  async function _aiPlay() {
    if (state.aiThinking) return;
    state.aiThinking = true;

    try {
      const playerIdx = state.currentPlayer;
      const player = state.players[playerIdx];

      await _delay(600 + Math.random() * 800);

      if (state.phase !== PHASES.PLAYING) {
        state.aiThinking = false;
        return;
      }
      if (state.currentPlayer !== playerIdx) {
        state.aiThinking = false;
        return;
      }

      const valid = _getValidCards(playerIdx);
      if (valid.length === 0) {
        state.aiThinking = false;
        return;
      }

      let card;

      if (_ai() && typeof _ai().selectCard === 'function') {
        card = _ai().selectCard(player, state, valid);
      } else {
        card = valid[Math.floor(Math.random() * valid.length)];
      }

      if (!card || !valid.some(c => c.id === card.id)) {
        card = valid[0];
      }

      Game.playCard(playerIdx, card);

    } finally {
      state.aiThinking = false;
    }
  }

  /* ─────────────────────────────────────────────
     پایان دور
     ───────────────────────────────────────────── */
  async function _endTrick() {
    state.phase = PHASES.ROUND_END;

    _emit('trick:end', {
      trick: state.trick.slice(),
      winner: state.trickWinner
    });

    if (_audio()) {
      const isMyTeam = state.players[state.trickWinner].team === state.players[0].team;
      _audio().play(isMyTeam ? 'winTrick' : 'loseTrick');
    }

    const winnerTeam = state.players[state.trickWinner].team;
    state.scores[winnerTeam]++;
    state.trickCount++;
    state.rounds.push({
      trick: state.trick.slice(),
      winner: state.trickWinner,
      team: winnerTeam
    });

    _emit('score:changed', {
      scores: state.scores,
      trickCount: state.trickCount
    });

    if (_ui() && _ui().animateTrickWinner) {
      _ui().animateTrickWinner(state.trickWinner, state.trick);
    }

    await _delay(1500);

    if (state.scores.A >= ROUNDS_TO_WIN || state.scores.B >= ROUNDS_TO_WIN) {
      _endGame();
      return;
    }
    if (state.trickCount >= TOTAL_ROUNDS) {
      _endGame();
      return;
    }

    state.leader = state.trickWinner;
    state.currentPlayer = state.trickWinner;
    state.trickWinner = null;
    state.trick = [];
    state.phase = PHASES.PLAYING;

    _emit('trick:new', { leader: state.leader });
    _startTurn();
  }

  /* ═══════════════════════════════════════════════════════════
     پایان بازی — v7.0.0 با پشتیبانی تورنمنت
     ═══════════════════════════════════════════════════════════ */
  function _endGame() {
    state.phase = PHASES.GAME_END;
    _stopTimer();

    const myTeam = state.players[0].team;
    const myScore = state.scores[myTeam];
    const opponentTeam = myTeam === 'A' ? 'B' : 'A';
    const opponentScore = state.scores[opponentTeam];
    const win = myScore > opponentScore;

    const duration = Date.now() - state.gameStartTime;

    let eloChange = 0;
    if (_profile() && typeof _profile().calculateElo === 'function') {
      const aiLevelElos = { easy: 900, medium: 1100, hard: 1400, master: 1700 };
      const aiElo = aiLevelElos[state.players[1]?.aiLevel] || 1100;
      eloChange = _profile().calculateElo(aiElo, win);

      if (_profile() && typeof _profile().applyEloChange === 'function') {
        _profile().applyEloChange(eloChange);
        console.log(`%c⚡ ELO: ${eloChange > 0 ? '+' : ''}${eloChange}`, 'color: #ffd60a; font-weight: bold;');
      }
    }

    let coinsReward = 0;
    if (_profile() && typeof _profile().addCoins === 'function') {
      coinsReward = win ? 50 : 10;
      _profile().addCoins(coinsReward);
      console.log(`%c💰 +${coinsReward} سکه (${win ? 'برد' : 'باخت'})`, 'color: #ffd60a; font-weight: bold;');
    }

    const result = {
      win,
      scoreA: state.scores.A,
      scoreB: state.scores.B,
      myScore,
      opponentScore,
      rounds: state.rounds.slice(),
      eloChange,
      coinsReward,
      durationMs: duration,
      mode: state.mode,                          // 🆕
      aiLevel: state.players[1]?.aiLevel,
      tournamentMatch: state.tournamentMatch     // 🆕
    };

    _emit('game:ended', result);

    if (_audio()) {
      _audio().play(win ? 'win' : 'lose');
    }

    if (_storage() && typeof _storage().recordGame === 'function') {
      _storage().recordGame({
        win,
        scoreA: state.scores.A,
        scoreB: state.scores.B,
        rounds: state.rounds.slice(),
        roundsWon: myScore,
        hokmClaimed: state.hokmCaller === 0 ? 1 : 0,
        hokmWon: state.hokmCaller === 0 && win ? 1 : 0,
        eloChange,
        durationMs: duration,
        mode: state.mode,                        // 🆕
        aiLevel: state.players[1]?.aiLevel
      });
    }

    if (_storage() && typeof _storage().clearSave === 'function') {
      _storage().clearSave();
    }

    // ═══════════════════════════════════════════════════════
    // 🆕 اطلاع به تورنمنت
    // ═══════════════════════════════════════════════════════
    if (state.mode === 'tournament' && global.HokmTournament) {
      const matchInfo = state.tournamentMatch;
      if (matchInfo) {
        console.log('%c🏆 نتیجه به تورنمنت ارسال شد', 'color: #ffd60a; font-weight: bold;');
        console.log(`   Match ID: ${matchInfo.matchId}`);
        console.log(`   نتیجه: ${win ? 'برد' : 'باخت'} (${myScore}-${opponentScore})`);

        try {
          global.HokmTournament.onMatchEnd({
            matchId: matchInfo.matchId,
            win,
            myScore,
            opponentScore
          });
        } catch (err) {
          console.error('❌ خطا در onMatchEnd:', err);
        }
      } else {
        console.warn('⚠️ حالت تورنمنت هست ولی tournamentMatch خالیه!');
      }
    }

    if (_ui() && _ui().showGameEnd) {
      _ui().showGameEnd(result);
    }
  }

  /* ─────────────────────────────────────────────
     ذخیره/بارگذاری
     ───────────────────────────────────────────── */
  function _saveCurrentGame() {
    if (state.phase === PHASES.IDLE || state.phase === PHASES.GAME_END) return;

    const saveData = {
      phase: state.phase,
      playerCount: state.playerCount,
      players: state.players.map(p => ({
        id: p.id,
        name: p.name,
        avatar: p.avatar,
        hand: p.hand,
        isAI: p.isAI,
        aiLevel: p.aiLevel,
        team: p.team,
        seat: p.seat
      })),
      deck: state.deck,
      hokm: state.hokm,
      hokmCaller: state.hokmCaller,
      currentPlayer: state.currentPlayer,
      leader: state.leader,
      trick: state.trick,
      scores: state.scores,
      rounds: state.rounds,
      trickCount: state.trickCount,
      timerSpeed: state.timerSpeed,
      gameStartTime: state.gameStartTime,
      mode: state.mode,                          // 🆕
      tournamentMatch: state.tournamentMatch     // 🆕
    };

    if (_storage() && typeof _storage().setSave === 'function') {
      _storage().setSave(saveData);
    }
  }

  function _loadSavedGame() {
    if (!_storage()) return false;
    const save = _storage().getSave();
    if (!save) return false;

    state.phase = save.phase;
    state.playerCount = save.playerCount;
    state.players = save.players;
    state.deck = save.deck || [];
    state.hokm = save.hokm;
    state.hokmCaller = save.hokmCaller;
    state.currentPlayer = save.currentPlayer;
    state.leader = save.leader;
    state.trick = save.trick || [];
    state.scores = save.scores || { A: 0, B: 0 };
    state.rounds = save.rounds || [];
    state.trickCount = save.trickCount || 0;
    state.timerSpeed = save.timerSpeed || 'normal';
    state.gameStartTime = save.gameStartTime || Date.now();
    state.mode = save.mode || 'normal';           // 🆕
    state.tournamentMatch = save.tournamentMatch || null;   // 🆕

    return true;
  }

  /* ═══════════════════════════════════════════
     API عمومی
     ═══════════════════════════════════════════ */
  const Game = {

    PHASES,
    SUITS,
    SUIT_LIST,
    SUIT_SYMBOLS,
    SUIT_NAMES_FA,
    RANKS,
    ROUNDS_TO_WIN,
    TOTAL_ROUNDS,

    async start(options = {}) {
      const settings = _storage()?.getSettings() || {};

      let pc = options.playerCount || settings.playerCount || 4;
      if (pc !== 2 && pc !== 4) pc = 4;

      state.playerCount = pc;
      state.timerSpeed = options.timerSpeed || settings.timerSpeed || 'normal';
      const aiLevel = options.aiLevel || settings.aiLevel || 'medium';

      // 🆕 حالت تورنمنت (قبل از ریست، چون توی state باید بمونه)
      state.mode = options.mode || 'normal';
      state.tournamentMatch = options.tournamentMatch || null;

      if (state.mode === 'tournament') {
        console.log('%c🏆 حالت تورنمنت فعال شد', 'color: #ffd60a; font-weight: bold; font-size: 14px;');
        console.log('   Match:', state.tournamentMatch);
      }

      // ریست کامل
      state.phase = PHASES.IDLE;
      state.deck = [];
      state.hokm = null;
      state.hokmCaller = null;
      state.currentPlayer = 0;
      state.leader = 0;
      state.trick = [];
      state.trickWinner = null;
      state.trickCount = 0;
      state.scores = { A: 0, B: 0 };
      state.rounds = [];
      state.gameStartTime = Date.now();
      state.isPaused = false;
      state.turnCount = 0;
      state.aiThinking = false;
      state._pendingDeck = null;
      state._pendingDeckIndex = 0;
      state._hokmSetInProgress = false;

      state.players = _createPlayers(state.playerCount, aiLevel);

      if (_audio()) _audio().play('gameStart');

      state.phase = PHASES.DEALING;
      _emit('phase:changed', { phase: PHASES.DEALING });
      _emit('game:start', {
        players: state.players,
        playerCount: state.playerCount,
        mode: state.mode                            // 🆕
      });

      await _delay(300);

      if (_audio()) _audio().play('shuffle');
      await _delay(600);

      // مرحله ۱: توزیع ۵ کارت اول
      const deck = _shuffle(_createDeck());
      let deckIndex = 0;

      for (let i = 0; i < state.playerCount; i++) {
        state.players[i].hand = [];
      }

      for (let round = 0; round < 5; round++) {
        for (let p = 0; p < state.playerCount; p++) {
          state.players[p].hand.push(deck[deckIndex++]);
        }
      }

      _sortHand(state.players[0]);

      _emit('cards:dealt', {
        hands: state.players.map(p => p.hand.slice()),
        players: state.players,
        stage: 'initial_5'
      });

      if (_audio()) _audio().play('deal');

      console.log(`%c🎴 مرحله ۱: ۵ کارت به هر بازیکن (deckIndex: ${deckIndex})`,
        'color: #06d6a0; font-weight: bold;');

      // مرحله ۲: ۸ ثانیه توقف
      _safeToast('👀 ۸ ثانیه...', 'کارت‌هات رو ببین', 'info', 8000);
      await _delay(8000);

      // مرحله ۳: حکم‌خوانی
      state.phase = PHASES.HOKM_SELECT;
      const callerIdx = _pickRandomHokmCaller();
      state.hokmCaller = callerIdx;

      _emit('phase:changed', { phase: PHASES.HOKM_SELECT });
      _emit('hokm:selecting', {
        callerIdx,
        player: state.players[callerIdx]
      });

      state._pendingDeck = deck;
      state._pendingDeckIndex = deckIndex;

      console.log(`%c🎴 Deck ذخیره شد — Index شروع: ${deckIndex}`,
        'color: #ffd60a; font-weight: bold;');

      if (callerIdx === 0) {
        _emit('hokm:waitingForUser', { player: state.players[0] });
      } else {
        await _autoSelectHokm(callerIdx);
      }

      return state;
    },

    pause() {
      state.isPaused = true;
      _emit('game:paused');
    },

    resume() {
      state.isPaused = false;
      _emit('game:resumed');
    },

    quit() {
      _stopTimer();
      state.phase = PHASES.IDLE;
      _saveCurrentGame();
      _emit('game:quit');
    },

    selectHokm(suit) {
      if (state.phase !== PHASES.HOKM_SELECT) {
        console.warn('⚠️ فاز فعلی HOKM_SELECT نیست:', state.phase);
        return false;
      }
      if (state.hokmCaller !== 0) {
        console.warn('⚠️ حکم‌خوان کاربر نیست');
        return false;
      }
      if (!SUIT_LIST.includes(suit)) {
        console.warn('⚠️ خال نامعتبر:', suit);
        return false;
      }

      _setHokm(suit, 0);
      return true;
    },

    playCard(playerIdx, card) {
      if (state.phase !== PHASES.PLAYING) return false;
      if (state.currentPlayer !== playerIdx) return false;
      if (!card) return false;

      const player = state.players[playerIdx];
      if (!player) return false;

      const validCards = _getValidCards(playerIdx);
      const validIds = validCards.map(c => c.id);

      if (!validIds.includes(card.id)) {
        const leadSuit = state.trick[0]?.card.suit;
        const leadName = SUIT_NAMES_FA[leadSuit] || '?';

        _emit('card:invalid', { playerIdx, card, leadSuit, validCards: validIds });
        if (_audio()) _audio().play('error');

        if (_ui() && playerIdx === 0) {
          _ui().showToast('❌ کارت غیرمجاز', `باید از خال ${leadName} بازی کنی!`, 'error', 2500);
        }
        return false;
      }

      const idx = player.hand.findIndex(c => c.id === card.id);
      if (idx === -1) return false;
      player.hand.splice(idx, 1);

      state.trick.push({ playerIdx, card });

      _stopTimer();

      _emit('card:played', {
        playerIdx,
        player,
        card,
        trick: state.trick.slice()
      });

      if (_audio()) _audio().play('playCard');

      if (state.trick.length === state.playerCount) {
        const winner = _determineTrickWinner();
        state.trickWinner = winner.playerIdx;

        _emit('trick:completed', {
          trick: state.trick.slice(),
          winner: winner.playerIdx
        });

        setTimeout(() => _endTrick(), 800);
      } else {
        state.currentPlayer = (state.currentPlayer + 1) % state.playerCount;
        setTimeout(() => _startTurn(), 350);
      }

      _saveCurrentGame();
      return true;
    },

    getValidCards(playerIdx) {
      return _getValidCards(playerIdx);
    },

    getState() {
      return {
        phase: state.phase,
        playerCount: state.playerCount,
        players: state.players,
        hokm: state.hokm,
        hokmCaller: state.hokmCaller,
        currentPlayer: state.currentPlayer,
        leader: state.leader,
        trick: state.trick.slice(),
        scores: Object.assign({}, state.scores),
        trickCount: state.trickCount,
        timerRemaining: state.timerRemaining,
        isPaused: state.isPaused,
        mode: state.mode,                          // 🆕
        tournamentMatch: state.tournamentMatch     // 🆕
      };
    },

    getMyHand() {
      return state.players[0]?.hand?.slice() || [];
    },

    getMyTeam() {
      return state.players[0]?.team || 'A';
    },

    getHokm() { return state.hokm; },
    getCurrentPlayer() { return state.currentPlayer; },
    getScores() { return Object.assign({}, state.scores); },
    getPhase() { return state.phase; },
    getMode() { return state.mode; },                                 // 🆕
    getTournamentMatch() { return state.tournamentMatch; },           // 🆕
    isMyTurn() { return state.currentPlayer === 0 && state.phase === PHASES.PLAYING; },
    isWaitingForMyHokm() {
      return state.phase === PHASES.HOKM_SELECT && state.hokmCaller === 0;
    },
    isTournamentMode() { return state.mode === 'tournament'; },       // 🆕

    hasSavedGame() {
      return _storage()?.hasSave() || false;
    },

    loadSaved() {
      const ok = _loadSavedGame();
      if (ok) {
        _emit('game:loaded', Game.getState());
      }
      return ok;
    },

    clearSaved() {
      _storage()?.clearSave();
    },

    on(event, handler) {
      const entry = { event, handler };
      state.listeners.push(entry);
      return () => Game.off(event, handler);
    },

    off(event, handler) {
      state.listeners = state.listeners.filter(
        l => !(l.event === event && l.handler === handler)
      );
    },

    debug() {
      const leadSuit = state.trick[0]?.card?.suit;
      const myValid = _getValidCards(0).map(c => c.id);
      const handSizes = state.players.map(p => p.hand.length);
      const allCards = state.players.flatMap(p => p.hand.map(c => c.id));
      const uniqueCards = new Set(allCards);

      console.log('%c═══ GAME DEBUG v7.0.0 ═══', 'color: #ffd60a; font-weight: bold; font-size: 14px;');
      console.log('Mode:', state.mode);
      console.log('Tournament Match:', state.tournamentMatch);
      console.log('Phase:', state.phase);
      console.log('Hokm:', state.hokm, '(' + (SUIT_NAMES_FA[state.hokm] || '?') + ')');
      console.log('Current Player:', state.currentPlayer);
      console.log('Trick Cards:', state.trick.map(t => ({ player: t.playerIdx, card: t.card.id })));
      console.log('Lead Suit:', leadSuit, '(' + (SUIT_NAMES_FA[leadSuit] || '?') + ')');
      console.log('Valid Cards for me:', myValid);
      console.log('Hand Sizes:', handSizes);
      console.log('Total Cards:', allCards.length, '| Unique:', uniqueCards.size, '| Dupes:', allCards.length - uniqueCards.size);
      console.log('Scores:', state.scores);
      console.log('%c═══════════════════', 'color: #ffd60a; font-weight: bold; font-size: 14px;');
    }
  };

  global.HokmGame = Game;

  console.log('%c🎮 Game logic loaded (v7.0.0 — تورنمنت)', 'color: #ef476f; font-weight: bold; font-size: 13px;');

})(typeof window !== 'undefined' ? window : globalThis);