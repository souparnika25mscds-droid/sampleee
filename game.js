(() => {
  const canvas = document.getElementById('game-canvas');
  const ctx = canvas.getContext('2d');

  // HUD elements
  const hudAltitude = document.getElementById('hud-altitude');
  const hudSector = document.getElementById('hud-sector');
  const hudTilt = document.getElementById('hud-tilt');
  const hudScore = document.getElementById('hud-score');
  const tiltNeedle = document.getElementById('tilt-needle');
  const integrityBar = document.getElementById('integrity-bar');

  // Overlays
  const startOverlay = document.getElementById('start-overlay');
  const gameoverOverlay = document.getElementById('gameover-overlay');
  const gameoverReason = document.getElementById('gameover-reason');
  const finalScoreEl = document.getElementById('final-score');
  const finalAltEl = document.getElementById('final-alt');
  const bestScoreEl = document.getElementById('best-score');
  const startBtn = document.getElementById('start-btn');
  const restartBtn = document.getElementById('restart-btn');

  // Resize handling
  function resize() {
    canvas.width = window.innerWidth;
    canvas.height = window.innerHeight;
  }
  window.addEventListener('resize', resize);
  resize();

  // Audio synthesis (Web Audio API)
  let audioCtx = null;
  function initAudio() {
    if (!audioCtx) {
      audioCtx = new (window.AudioContext || window.webkitAudioContext)();
    }
    if (audioCtx.state === 'suspended') {
      audioCtx.resume();
    }
  }

  function playTone(freq, duration, type = 'sine', vol = 0.08) {
    if (!audioCtx) return;
    const osc = audioCtx.createOscillator();
    const gain = audioCtx.createGain();
    osc.type = type;
    osc.frequency.setValueAtTime(freq, audioCtx.currentTime);
    gain.gain.setValueAtTime(vol, audioCtx.currentTime);
    gain.gain.exponentialRampToValueAtTime(0.001, audioCtx.currentTime + duration);
    osc.connect(gain);
    gain.connect(audioCtx.destination);
    osc.start();
    osc.stop(audioCtx.currentTime + duration);
  }

  function playShatter() {
    if (!audioCtx) return;
    [520, 390, 260, 180].forEach((f, i) => {
      setTimeout(() => playTone(f, 0.25, 'sawtooth', 0.09), i * 45);
    });
  }

  // Input state
  const keys = {};
  window.addEventListener('keydown', (e) => {
    keys[e.code] = true;
    if (e.code === 'Space' && state.running) {
      e.preventDefault();
      triggerStabilize();
    }
  });
  window.addEventListener('keyup', (e) => {
    keys[e.code] = false;
  });

  // Game state
  const SECTORS = [
    { minAlt: 0, name: 'I · Celestial Vault' },
    { minAlt: 250, name: 'II · Astrolabe Gallery' },
    { minAlt: 600, name: 'III · Frescoed Oculus' },
    { minAlt: 1100, name: 'IV · Astral Zenith' },
  ];

  const CRITICAL_ANGLE = (38 * Math.PI) / 180; // 38 degrees
  const BEAM_HALF_LEN = 120;

  let bestScore = Number(localStorage.getItem('fresco_best_score') || 0);

  const state = {
    running: false,
    score: 0,
    altitude: 0,
    climbSpeed: 0,
    beamAngle: 0,
    beamVel: 0,
    crystalPos: 0, // -1 to 1 normalized along beam
    crystalVel: 0,
    crystalAngle: 0,
    integrity: 100,
    stabilizeCooldown: 0,
    gustTimer: 3,
    gustForce: 0,
    gustDuration: 0,
    particles: [],
    stars: [],
    debris: [],
    time: 0,
  };

  // Generate background stars
  function initStars() {
    state.stars = [];
    for (let i = 0; i < 140; i++) {
      state.stars.push({
        x: Math.random(),
        y: Math.random(),
        size: Math.random() * 2 + 0.5,
        twinkle: Math.random() * Math.PI * 2,
        speed: Math.random() * 0.4 + 0.2,
      });
    }
  }
  initStars();

  function spawnParticles(x, y, color, count = 12, speed = 2.5) {
    for (let i = 0; i < count; i++) {
      const angle = Math.random() * Math.PI * 2;
      const spd = Math.random() * speed + 0.5;
      state.particles.push({
        x,
        y,
        vx: Math.cos(angle) * spd,
        vy: Math.sin(angle) * spd,
        life: 1,
        decay: Math.random() * 0.025 + 0.015,
        color,
        size: Math.random() * 3 + 1.5,
      });
    }
  }

  function triggerStabilize() {
    if (state.stabilizeCooldown > 0) return;
    state.stabilizeCooldown = 3.5;
    state.crystalVel *= 0.2;
    state.beamVel *= 0.25;
    state.beamAngle *= 0.5;
    state.crystalPos *= 0.6;
    playTone(660, 0.25, 'triangle', 0.1);
    playTone(880, 0.3, 'sine', 0.08);
    const cx = canvas.width / 2;
    const cy = canvas.height * 0.64;
    spawnParticles(cx, cy - 30, '#6ef3ff', 20, 3.5);
  }

  function resetGame() {
    state.running = true;
    state.score = 0;
    state.altitude = 0;
    state.climbSpeed = 12;
    state.beamAngle = 0;
    state.beamVel = 0;
    state.crystalPos = 0;
    state.crystalVel = 0;
    state.crystalAngle = 0;
    state.integrity = 100;
    state.stabilizeCooldown = 0;
    state.gustTimer = 3.5;
    state.gustForce = 0;
    state.gustDuration = 0;
    state.particles = [];
    state.debris = [];
    state.time = 0;
  }

  function startGame() {
    initAudio();
    resetGame();
    startOverlay.classList.remove('active');
    gameoverOverlay.classList.remove('active');
    playTone(440, 0.2, 'sine', 0.08);
  }

  function endGame(reason) {
    state.running = false;
    playShatter();
    const finalScore = Math.floor(state.score);
    if (finalScore > bestScore) {
      bestScore = finalScore;
      localStorage.setItem('fresco_best_score', String(bestScore));
    }
    gameoverReason.textContent = reason;
    finalScoreEl.textContent = finalScore;
    finalAltEl.textContent = `${Math.floor(state.altitude)} m`;
    bestScoreEl.textContent = bestScore;
    gameoverOverlay.classList.add('active');
  }

  startBtn.addEventListener('click', startGame);
  restartBtn.addEventListener('click', startGame);

  // Physics & Update
  let lastTime = performance.now();
  function update(dt) {
    if (!state.running) return;
    state.time += dt;

    if (state.stabilizeCooldown > 0) {
      state.stabilizeCooldown = Math.max(0, state.stabilizeCooldown - dt);
    }

    // Player controls
    const tiltLeft = keys['ArrowLeft'] || keys['KeyA'];
    const tiltRight = keys['ArrowRight'] || keys['KeyD'];
    const thrust = keys['ArrowUp'] || keys['KeyW'];

    const torque = 2.6;
    if (tiltLeft) state.beamVel -= torque * dt;
    if (tiltRight) state.beamVel += torque * dt;

    // Damping on beam
    state.beamVel *= Math.pow(0.25, dt);
    state.beamAngle += state.beamVel * dt;

    // Clamp beam angle slightly beyond critical so it can tip
    state.beamAngle = Math.max(-0.9, Math.min(0.9, state.beamAngle));

    // Solar wind gusts
    state.gustTimer -= dt;
    if (state.gustTimer <= 0) {
      const difficulty = 1 + Math.min(state.altitude / 800, 1.5);
      state.gustForce = (Math.random() > 0.5 ? 1 : -1) * (0.35 + Math.random() * 0.35) * difficulty;
      state.gustDuration = 1.6 + Math.random() * 1.2;
      state.gustTimer = Math.max(2.2, 5.5 - state.altitude / 400);
    }

    let activeGust = 0;
    if (state.gustDuration > 0) {
      state.gustDuration -= dt;
      activeGust = state.gustForce;
    }

    // Crystal physics along the beam
    const gravityAccel = Math.sin(state.beamAngle) * 3.4;
    state.crystalVel += (gravityAccel + activeGust) * dt;
    state.crystalVel *= Math.pow(0.55, dt);
    state.crystalPos += state.crystalVel * dt;

    // Crystal visual tilt follows beam + velocity
    state.crystalAngle = state.beamAngle * 1.15 + state.crystalVel * 0.18;

    // Ascent & Scoring
    const targetClimb = thrust ? 42 : 12;
    state.climbSpeed += (targetClimb - state.climbSpeed) * 4 * dt;
    state.altitude += state.climbSpeed * dt;

    // Balance bonus: closer to center = higher score multiplier
    const balanceQuality = Math.max(0, 1 - Math.abs(state.crystalPos));
    state.score += (state.climbSpeed * 0.6 + balanceQuality * 12) * dt;

    if (thrust && Math.random() < 0.45) {
      const cx = canvas.width / 2;
      const cy = canvas.height * 0.64;
      spawnParticles(cx, cy + 16, '#f3d98b', 2, 1.8);
    }

    // Integrity drain if near edges or tilted sharply
    const totalTilt = Math.abs(state.crystalAngle);
    if (totalTilt > CRITICAL_ANGLE * 0.75 || Math.abs(state.crystalPos) > 0.78) {
      state.integrity -= 18 * dt;
    } else {
      state.integrity = Math.min(100, state.integrity + 5 * dt);
    }

    // Check failure conditions
    if (Math.abs(state.crystalPos) >= 1.02) {
      endGame('The crystal slid off the gilded scaffold beam.');
      return;
    }
    if (totalTilt >= CRITICAL_ANGLE) {
      endGame('The crystal tipped beyond the critical 38° inclinometer limit.');
      return;
    }
    if (state.integrity <= 0) {
      endGame('Structural resonance shattered the fragile crystal.');
      return;
    }

    // Update particles
    for (let i = state.particles.length - 1; i >= 0; i--) {
      const p = state.particles[i];
      p.x += p.vx;
      p.y += p.vy;
      p.life -= p.decay;
      if (p.life <= 0) state.particles.splice(i, 1);
    }

    // Update HUD
    hudAltitude.textContent = `${Math.floor(state.altitude)} m`;
    hudScore.textContent = Math.floor(state.score);
    const deg = ((state.crystalAngle * 180) / Math.PI).toFixed(1);
    hudTilt.textContent = `${deg}°`;

    const needlePct = 50 + (state.crystalAngle / CRITICAL_ANGLE) * 45;
    tiltNeedle.style.left = `${Math.max(5, Math.min(95, needlePct))}%`;
    integrityBar.style.width = `${Math.max(0, state.integrity)}%`;

    let currentSector = SECTORS[0].name;
    for (const s of SECTORS) {
      if (state.altitude >= s.minAlt) currentSector = s.name;
    }
    hudSector.textContent = currentSector;
  }

  // Rendering
  function drawDomeBackground(w, h) {
    // Deep space gradient
    const grad = ctx.createRadialGradient(w / 2, h * 0.25, 40, w / 2, h * 0.5, Math.max(w, h));
    grad.addColorStop(0, '#141c3a');
    grad.addColorStop(0.55, '#090d1f');
    grad.addColorStop(1, '#04060e');
    ctx.fillStyle = grad;
    ctx.fillRect(0, 0, w, h);

    // Twinkling stars
    for (const s of state.stars) {
      const sy = ((s.y * h + state.altitude * s.speed * 1.5) % h);
      const alpha = 0.35 + 0.5 * Math.sin(state.time * 2 + s.twinkle);
      ctx.fillStyle = `rgba(245, 235, 214, ${alpha})`;
      ctx.beginPath();
      ctx.arc(s.x * w, sy, s.size, 0, Math.PI * 2);
      ctx.fill();
    }

    // Renaissance Dome Arches (parallax)
    const cx = w / 2;
    const archOffset = (state.altitude * 1.2) % 240;
    ctx.strokeStyle = 'rgba(212, 175, 55, 0.16)';
    ctx.lineWidth = 2;

    for (let i = -1; i < 5; i++) {
      const y = i * 240 + archOffset;
      ctx.beginPath();
      ctx.arc(cx, y + 180, Math.min(w * 0.42, 420), Math.PI, 0);
      ctx.stroke();

      // Vertical scaffold ribs
      ctx.beginPath();
      ctx.moveTo(cx - Math.min(w * 0.38, 380), y);
      ctx.lineTo(cx - Math.min(w * 0.38, 380), y + 240);
      ctx.moveTo(cx + Math.min(w * 0.38, 380), y);
      ctx.lineTo(cx + Math.min(w * 0.38, 380), y + 240);
      ctx.stroke();
    }

    // Oculus ring at top
    ctx.strokeStyle = 'rgba(110, 243, 255, 0.18)';
    ctx.lineWidth = 1.5;
    ctx.beginPath();
    ctx.arc(cx, h * 0.12, 70, 0, Math.PI * 2);
    ctx.stroke();
  }

  function drawScaffoldAndCrystal(w, h) {
    const cx = w / 2;
    const cy = h * 0.64;

    // Gust indicator
    if (state.gustDuration > 0) {
      ctx.save();
      ctx.fillStyle = 'rgba(110, 243, 255, 0.75)';
      ctx.font = '12px Georgia, serif';
      ctx.textAlign = 'center';
      const dir = state.gustForce > 0 ? 'SOLAR GUST →' : '← SOLAR GUST';
      ctx.fillText(dir, cx, cy - 115);
      ctx.restore();
    }

    // Stabilize cooldown indicator
    if (state.stabilizeCooldown > 0) {
      ctx.save();
      ctx.fillStyle = 'rgba(243, 217, 139, 0.6)';
      ctx.font = '11px monospace';
      ctx.textAlign = 'center';
      ctx.fillText(`PULSE RECHARGING: ${state.stabilizeCooldown.toFixed(1)}s`, cx, cy + 75);
      ctx.restore();
    }

    ctx.save();
    ctx.translate(cx, cy);
    ctx.rotate(state.beamAngle);

    // Gilded Scaffold Beam
    const beamGrad = ctx.createLinearGradient(-BEAM_HALF_LEN, 0, BEAM_HALF_LEN, 0);
    beamGrad.addColorStop(0, '#8a6818');
    beamGrad.addColorStop(0.5, '#f3d98b');
    beamGrad.addColorStop(1, '#8a6818');
    ctx.fillStyle = beamGrad;
    ctx.strokeStyle = '#fff3c4';
    ctx.lineWidth = 1.5;

    ctx.beginPath();
    ctx.roundRect(-BEAM_HALF_LEN, -8, BEAM_HALF_LEN * 2, 16, 6);
    ctx.fill();
    ctx.stroke();

    // Center fulcrum astrolabe ring
    ctx.beginPath();
    ctx.arc(0, 14, 14, 0, Math.PI * 2);
    ctx.fillStyle = '#121834';
    ctx.fill();
    ctx.strokeStyle = '#d4af37';
    ctx.lineWidth = 2;
    ctx.stroke();

    // Crystal Payload
    const crystalX = state.crystalPos * (BEAM_HALF_LEN - 22);
    ctx.save();
    ctx.translate(crystalX, -10);
    ctx.rotate(state.crystalAngle - state.beamAngle);

    // Crystal glow
    const glow = ctx.createRadialGradient(0, -28, 4, 0, -28, 45);
    glow.addColorStop(0, 'rgba(110, 243, 255, 0.55)');
    glow.addColorStop(1, 'rgba(110, 243, 255, 0)');
    ctx.fillStyle = glow;
    ctx.beginPath();
    ctx.arc(0, -28, 45, 0, Math.PI * 2);
    ctx.fill();

    // Crystal facets
    ctx.beginPath();
    ctx.moveTo(0, -58);
    ctx.lineTo(16, -30);
    ctx.lineTo(10, 0);
    ctx.lineTo(-10, 0);
    ctx.lineTo(-16, -30);
    ctx.closePath();

    const crysGrad = ctx.createLinearGradient(-14, -55, 14, 0);
    crysGrad.addColorStop(0, '#c8fbff');
    crysGrad.addColorStop(0.5, '#6ef3ff');
    crysGrad.addColorStop(1, '#2a8da8');
    ctx.fillStyle = crysGrad;
    ctx.fill();
    ctx.strokeStyle = '#ffffff';
    ctx.lineWidth = 1.5;
    ctx.stroke();

    ctx.restore();
    ctx.restore();
  }

  function drawParticles() {
    for (const p of state.particles) {
      ctx.globalAlpha = Math.max(0, p.life);
      ctx.fillStyle = p.color;
      ctx.beginPath();
      ctx.arc(p.x, p.y, p.size, 0, Math.PI * 2);
      ctx.fill();
    }
    ctx.globalAlpha = 1;
  }

  function loop(now) {
    const dt = Math.min(0.05, (now - lastTime) / 1000);
    lastTime = now;

    update(dt);

    const w = canvas.width;
    const h = canvas.height;
    drawDomeBackground(w, h);
    drawScaffoldAndCrystal(w, h);
    drawParticles();

    requestAnimationFrame(loop);
  }

  requestAnimationFrame(loop);
})();
