import './style.css';

// ─── Types ────────────────────────────────────────────────────────────────────
interface GameState {
  phase: 'waiting' | 'ready' | 'too-early' | 'result';
  round: number;
  totalRounds: number;
  times: number[];
  readyTime: number;
  timeoutId: number | null;
  canClick: boolean;
}

interface LeaderboardEntry {
  best: number;
  avg: number;
  games: number;
  total: number;
}

type QualityTier = 'low' | 'medium' | 'high';

// ─── DOM refs ────────────────────────────────────────────────────────────────
const $ = (id: string) => document.getElementById(id)!;

const landing = $('landing');
const game = $('game');
const results = $('results');

const roundNum = $('round-num');
const currentAvg = $('current-avg');
const reactionZone = $('reaction-zone');
const reactionText = $('reaction-text');
const feedbackCanvas = $('feedback-canvas') as HTMLCanvasElement;

const landingBest = $('landing-best');
const landingAvg = $('landing-avg');
const landingGames = $('landing-games');

const resultAvg = $('result-avg');
const resultBest = $('result-best');
const resultWorst = $('result-worst');
const resultPercentile = $('result-percentile');
const resultFeedback = $('result-feedback');

const fpsMonitor = $('fps-monitor');

// ─── Performance Detection ───────────────────────────────────────────────────
function detectQuality(): QualityTier {
  const mem = (navigator as any).deviceMemory;
  const cores = navigator.hardwareConcurrency || 4;
  const isMobile = /Mobi|Android|iPhone/i.test(navigator.userAgent);

  if (isMobile || (mem && mem <= 2) || cores <= 2) return 'low';
  if ((mem && mem <= 4) || cores <= 4) return 'medium';
  return 'high';
}

const quality = detectQuality();
let lowPerfMode = quality === 'low';
let particlesEnabled = quality !== 'low';

// ─── FPS Monitor ─────────────────────────────────────────────────────────────
let frameCount = 0;
let lastFpsCheck = performance.now();
let currentFps = 60;
let fpsLowCounter = 0;

function updateFps() {
  frameCount++;
  const now = performance.now();
  if (now - lastFpsCheck >= 1000) {
    currentFps = Math.round(frameCount * 1000 / (now - lastFpsCheck));
    fpsMonitor.textContent = `${currentFps} FPS${lowPerfMode ? ' ⚡' : ''}`;
    frameCount = 0;
    lastFpsCheck = now;

    if (currentFps < 20) {
      fpsLowCounter++;
      if (fpsLowCounter >= 3 && !lowPerfMode) {
        lowPerfMode = true;
        particlesEnabled = false;
        fpsMonitor.textContent = `${currentFps} FPS ⚡`;
      }
    } else if (currentFps > 30) {
      fpsLowCounter = 0;
    }
  }
  requestAnimationFrame(updateFps);
}
requestAnimationFrame(updateFps);

// ─── Canvas feedback particles ───────────────────────────────────────────────
interface Particle {
  x: number;
  y: number;
  vx: number;
  vy: number;
  life: number;
  maxLife: number;
  color: string;
  size: number;
}

let particles: Particle[] = [];
let particleAnimId: number | null = null;

function spawnParticles(x: number, y: number, color: string, count: number) {
  if (!particlesEnabled) return;
  const c = Math.min(count, lowPerfMode ? 8 : 20);
  for (let i = 0; i < c; i++) {
    const angle = Math.random() * Math.PI * 2;
    const speed = 1 + Math.random() * 3;
    particles.push({
      x, y,
      vx: Math.cos(angle) * speed,
      vy: Math.sin(angle) * speed - 1,
      life: 1,
      maxLife: 0.4 + Math.random() * 0.4,
      color,
      size: 2 + Math.random() * 4,
    });
  }
}

function drawParticles(ctx: CanvasRenderingContext2D, dt: number) {
  if (!particles.length) return;
  ctx.clearRect(0, 0, ctx.canvas.width, ctx.canvas.height);
  for (let i = particles.length - 1; i >= 0; i--) {
    const p = particles[i];
    p.x += p.vx;
    p.y += p.vy;
    p.vy += 0.05;
    p.life -= dt / p.maxLife;
    if (p.life <= 0) { particles.splice(i, 1); continue; }
    ctx.globalAlpha = p.life;
    ctx.fillStyle = p.color;
    ctx.beginPath();
    ctx.arc(p.x, p.y, p.size * p.life, 0, Math.PI * 2);
    ctx.fill();
  }
  ctx.globalAlpha = 1;
}

function startParticleLoop() {
  const canvas = feedbackCanvas;
  const ctx = canvas.getContext('2d')!;
  const rect = reactionZone.getBoundingClientRect();
  canvas.width = rect.width * (lowPerfMode ? 1 : 2);
  canvas.height = rect.height * (lowPerfMode ? 1 : 2);

  let last = performance.now();
  function loop() {
    const now = performance.now();
    const dt = Math.min((now - last) / 1000, 0.05);
    last = now;
    drawParticles(ctx, dt);
    if (particles.length) {
      particleAnimId = requestAnimationFrame(loop);
    } else {
      ctx.clearRect(0, 0, canvas.width, canvas.height);
      particleAnimId = null;
    }
  }
  if (particleAnimId) cancelAnimationFrame(particleAnimId);
  loop();
}

// ─── Storage ─────────────────────────────────────────────────────────────────
const STORAGE_KEY = 'reaction-time-leaderboard';

function loadLeaderboard(): LeaderboardEntry {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (raw) return JSON.parse(raw);
  } catch { /* ignore */ }
  return { best: Infinity, avg: Infinity, games: 0, total: 0 };
}

function saveLeaderboard(entry: LeaderboardEntry) {
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(entry));
  } catch { /* ignore */ }
}

function getPercentile(ms: number): number {
  // Simulated percentile based on common reaction time distribution
  // ~250ms median, lower is better
  if (ms <= 150) return 99;
  if (ms <= 180) return 95;
  if (ms <= 200) return 90;
  if (ms <= 220) return 80;
  if (ms <= 250) return 50;
  if (ms <= 280) return 30;
  if (ms <= 320) return 15;
  if (ms <= 380) return 5;
  return 1;
}

function getFeedback(avg: number): { text: string; color: string } {
  if (avg <= 180) return { text: 'Lightning reflexes! 🏆', color: 'var(--green)' };
  if (avg <= 220) return { text: 'Excellent! ⚡', color: 'var(--green)' };
  if (avg <= 260) return { text: 'Great reflexes!', color: 'var(--green)' };
  if (avg <= 300) return { text: 'Good job!', color: 'var(--yellow)' };
  if (avg <= 350) return { text: 'Not bad', color: 'var(--yellow)' };
  if (avg <= 400) return { text: 'Room for improvement', color: 'var(--red)' };
  return { text: 'Keep practicing!', color: 'var(--red)' };
}

function getRoundColor(ms: number): string {
  if (ms <= 200) return '#00d2a0';
  if (ms <= 300) return '#fdcb6e';
  return '#e17055';
}

// ─── Sound (simple) ──────────────────────────────────────────────────────────
function playBeep(freq: number = 800, duration: number = 80) {
  try {
    const ctx = new AudioContext();
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.frequency.value = freq;
    osc.type = 'sine';
    gain.gain.setValueAtTime(0.15, ctx.currentTime);
    gain.gain.exponentialRampToValueAtTime(0.001, ctx.currentTime + duration / 1000);
    osc.connect(gain);
    gain.connect(ctx.destination);
    osc.start();
    osc.stop(ctx.currentTime + duration / 1000);
  } catch { /* audio not supported */ }
}

// ─── Game State ──────────────────────────────────────────────────────────────
const TOTAL_ROUNDS = 10;
let state: GameState = {
  phase: 'waiting',
  round: 0,
  totalRounds: TOTAL_ROUNDS,
  times: [],
  readyTime: 0,
  timeoutId: null,
  canClick: false,
};

let leaderboard = loadLeaderboard();

function updateLandingStats() {
  landingBest.textContent = leaderboard.best < Infinity ? leaderboard.best.toString() : '—';
  landingAvg.textContent = leaderboard.avg < Infinity ? leaderboard.avg.toString() : '—';
  landingGames.textContent = leaderboard.games.toString();
}

// ─── Screen Transitions ─────────────────────────────────────────────────────
function showScreen(screen: HTMLElement) {
  document.querySelectorAll('.screen').forEach(s => s.classList.remove('active'));
  screen.classList.add('active');
}

// ─── Game Logic ──────────────────────────────────────────────────────────────
function startGame() {
  state = {
    phase: 'waiting',
    round: 0,
    totalRounds: TOTAL_ROUNDS,
    times: [],
    readyTime: 0,
    timeoutId: null,
    canClick: false,
  };
  particles = [];
  showScreen(game);
  nextRound();
}

function nextRound() {
  state.round++;
  roundNum.textContent = `${state.round}/${TOTAL_ROUNDS}`;
  currentAvg.textContent = state.times.length
    ? Math.round(state.times.reduce((a, b) => a + b, 0) / state.times.length).toString()
    : '—';

  reactionZone.className = 'reaction-zone waiting';
  reactionText.textContent = 'Wait for green...';
  state.phase = 'waiting';
  state.canClick = false;

  // Random delay 1-5 seconds
  const delay = 1000 + Math.random() * 4000;
  state.timeoutId = window.setTimeout(() => {
    if (state.phase === 'waiting') {
      state.phase = 'ready';
      state.readyTime = performance.now();
      state.canClick = true;
      reactionZone.className = 'reaction-zone ready';
      reactionText.textContent = 'CLICK NOW!';
      playBeep(1200, 60);
    }
  }, delay);
}

function handleReactionClick(e: MouseEvent | TouchEvent) {
  if (state.round > TOTAL_ROUNDS) return;

  // Get click position for particles
  const rect = reactionZone.getBoundingClientRect();
  let clientX: number, clientY: number;
  if ('touches' in e) {
    const touch = e.touches[0] || (e as TouchEvent).changedTouches[0];
    if (!touch) return;
    clientX = touch.clientX;
    clientY = touch.clientY;
  } else {
    clientX = (e as MouseEvent).clientX;
    clientY = (e as MouseEvent).clientY;
  }
  const px = clientX - rect.left;
  const py = clientY - rect.top;

  if (state.phase === 'waiting') {
    // Too early
    if (state.timeoutId) {
      clearTimeout(state.timeoutId);
      state.timeoutId = null;
    }
    state.phase = 'too-early';
    state.canClick = false;
    reactionZone.className = 'reaction-zone too-early';
    reactionText.textContent = 'Too early! Tap to retry';
    playBeep(300, 200);
    // Cancel particles for too-early
    return;
  }

  if (state.phase === 'too-early') {
    // Retry this round
    nextRound();
    return;
  }

  if (state.phase === 'ready' && state.canClick) {
    state.canClick = false;
    const reactionTime = performance.now() - state.readyTime;
    state.times.push(reactionTime);

    const color = getRoundColor(reactionTime);
    spawnParticles(
      px * (feedbackCanvas.width / rect.width),
      py * (feedbackCanvas.height / rect.height),
      color,
      20
    );
    startParticleLoop();

    reactionZone.className = 'reaction-zone result';
    reactionText.textContent = `${Math.round(reactionTime)} ms`;
    reactionText.style.color = color;
    playBeep(reactionTime <= 200 ? 1000 : 600, 100);

    if (state.round >= TOTAL_ROUNDS) {
      setTimeout(showResults, 600);
    } else {
      setTimeout(nextRound, 800);
    }
  }
}

function showResults() {
  const times = state.times;
  if (!times.length) return;

  const avg = Math.round(times.reduce((a, b) => a + b, 0) / times.length);
  const best = Math.round(Math.min(...times));
  const worst = Math.round(Math.max(...times));
  const percentile = getPercentile(avg);
  const feedback = getFeedback(avg);

  resultAvg.textContent = `${avg} ms`;
  resultBest.textContent = `${best} ms`;
  resultWorst.textContent = `${worst} ms`;
  resultPercentile.textContent = `Top ${percentile}%`;
  resultFeedback.textContent = feedback.text;
  resultFeedback.style.color = feedback.color;

  // Update leaderboard
  const total = leaderboard.total + avg;
  const games = leaderboard.games + 1;
  leaderboard = {
    best: Math.min(leaderboard.best, avg),
    avg: Math.round(total / games),
    games,
    total,
  };
  saveLeaderboard(leaderboard);
  updateLandingStats();

  showScreen(results);
}

// ─── Event Listeners ────────────────────────────────────────────────────────
$('start-btn').addEventListener('click', startGame);
$('start-btn').addEventListener('touchend', (e) => { e.preventDefault(); startGame(); });

$('retry-btn').addEventListener('click', startGame);
$('home-btn').addEventListener('click', () => {
  updateLandingStats();
  showScreen(landing);
});
$('back-btn').addEventListener('click', () => {
  if (state.timeoutId) clearTimeout(state.timeoutId);
  state.timeoutId = null;
  particles = [];
  updateLandingStats();
  showScreen(landing);
});

// Click/touch on reaction zone
reactionZone.addEventListener('click', handleReactionClick);
reactionZone.addEventListener('touchstart', (e) => {
  e.preventDefault();
  handleReactionClick(e);
}, { passive: false });

// ─── Init ────────────────────────────────────────────────────────────────────
updateLandingStats();

// Prevent pull-to-refresh
document.body.addEventListener('touchmove', (e) => {
  if (e.target === reactionZone) e.preventDefault();
}, { passive: false });
