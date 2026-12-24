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
  const menuBtn = document.getElementById('menu-btn');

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

  // Input state (Keyboard + Mouse)
  const keys = {};
  const mouse = {
    active: false,
    x: canvas.width / 2,
    down: false,
  };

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

  canvas.addEventListener('mousemove', (e) => {
    mouse.active = true;
    mouse.x = e.clientX;
  });
  canvas.addEventListener('mousedown', (e) => {
    if (e.button === 0) mouse.down = true;
    if (e.button === 2 && state.running) {
      triggerStabilize();
    }
  });
  window.addEventListener('mouseup', (e) => {
    if (e.button === 0) mouse.down = false;
  });
  canvas.addEventListener('contextmenu', (e) => e.preventDefault());

  // Game state
  const SECTORS = [
    { minAlt: 0, name: '0 · Tutorial Atrium' },
    { minAlt: 120, name: 'I · Celestial Vault' },
    { minAlt: 350, name: 'II · Astrolabe Gallery' },
    { minAlt: 700, name: 'III · Frescoed Oculus' },
    { minAlt: 1200, name: 'IV · Astral Zenith' },
    { minAlt: 1600, name: 'V · Grand Oculus Finale' },
  ];

  const CRITICAL_ANGLE = (38 * Math.PI) / 180; // 38 degrees
  const BASE_BEAM_HALF_LEN = 120;
  let BEAM_HALF_LEN = BASE_BEAM_HALF_LEN;

  let bestScore = Number(localStorage.getItem('fresco_best_score') || 0);

  const state = {
    running: false,
    score: 0,
    altitude: 0,
    climbSpeed: 0,
    beamAngle: 0,
    beamVel: 0,
    leftWingAngle: 0,
    rightWingAngle: 0,
    leftPlaster: 1, // 1 = wet/responsive, 0 = dried/stiff
    rightPlaster: 1,
    crystalPos: 0, // -1 to 1 normalized along beam
    crystalVel: 0,
    crystalAngle: 0,
    integrity: 100,
    stabilizeCooldown: 0,
    gustTimer: 3,
    gustForce: 0,
    gustDuration: 0,
    pathX: 0, // -1 to 1 normalized horizontal position on switchback
    pathDir: 1,
    loads: [],
    loadTimer: 6,
    particles: [],
    stars: [],
    dustMotes: [],
    floatingPlatforms: [],
    debris: [],
    time: 0,
  };

  // Generate background stars, cosmic dust, and floating platforms
  function initStars() {
    state.stars = [];
    for (let i = 0; i < 160; i++) {
      state.stars.push({
        x: Math.random(),
        y: Math.random(),
        size: Math.random() * 2 + 0.5,
        twinkle: Math.random() * Math.PI * 2,
        speed: Math.random() * 0.4 + 0.2,
      });
    }

    state.dustMotes = [];
    for (let i = 0; i < 45; i++) {
      state.dustMotes.push({
        x: Math.random(),
        y: Math.random(),
        radius: Math.random() * 2.5 + 1,
        speedX: (Math.random() - 0.5) * 0.015,
        speedY: Math.random() * 0.2 + 0.1,
        hue: Math.random() > 0.5 ? '110, 243, 255' : '243, 217, 139',
        alpha: Math.random() * 0.35 + 0.15,
      });
    }

    state.floatingPlatforms = [];
    for (let i = 0; i < 7; i++) {
      state.floatingPlatforms.push({
        xNorm: i % 2 === 0 ? 0.12 + Math.random() * 0.16 : 0.72 + Math.random() * 0.16,
        yNorm: i / 7,
        width: 75 + Math.random() * 55,
        phase: Math.random() * Math.PI * 2,
        parallax: 0.45 + Math.random() * 0.35,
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
    state.leftPlaster = Math.min(1, state.leftPlaster + 0.4);
    state.rightPlaster = Math.min(1, state.rightPlaster + 0.4);
    playTone(660, 0.25, 'triangle', 0.1);
    playTone(880, 0.3, 'sine', 0.08);
    const cx = canvas.width / 2;
    const cy = canvas.height * 0.64;
    spawnParticles(cx, cy - 30, '#6ef3ff', 20, 3.5);
  }

  function resetGame() {
    document.getElementById('gameover-title').textContent = 'CRYSTAL SHATTERED';
    state.running = true;
    state.score = 0;
    state.altitude = 0;
    state.climbSpeed = 12;
    state.beamAngle = 0;
    state.beamVel = 0;
    state.leftWingAngle = 0;
    state.rightWingAngle = 0;
    state.leftPlaster = 1;
    state.rightPlaster = 1;
    state.crystalPos = 0;
    state.crystalVel = 0;
    state.crystalAngle = 0;
    state.integrity = 100;
    state.stabilizeCooldown = 0;
    state.gustTimer = 3.5;
    state.gustForce = 0;
    state.gustDuration = 0;
    state.pathX = 0;
    state.pathDir = 1;
    state.loads = [];
    state.loadTimer = 5;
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
  menuBtn.addEventListener('click', () => {
    gameoverOverlay.classList.remove('active');
    startOverlay.classList.add('active');
  });

  // Physics & Update
  let lastTime = performance.now();
  function update(dt) {
    if (!state.running) return;
    state.time += dt;

    if (state.stabilizeCooldown > 0) {
      state.stabilizeCooldown = Math.max(0, state.stabilizeCooldown - dt);
    }

    // Player controls (Keyboard + Mouse)
    const tiltLeft = keys['ArrowLeft'] || keys['KeyA'];
    const tiltRight = keys['ArrowRight'] || keys['KeyD'];
    const thrust = keys['ArrowUp'] || keys['KeyW'] || mouse.down;

    const torque = 2.6;
    if (tiltLeft) {
      state.beamVel -= torque * dt;
      mouse.active = false;
    }
    if (tiltRight) {
      state.beamVel += torque * dt;
      mouse.active = false;
    }

    if (mouse.active && !tiltLeft && !tiltRight) {
      const normX = (mouse.x - canvas.width / 2) / (canvas.width * 0.35);
      const targetAngle = Math.max(-0.75, Math.min(0.75, normX * 0.65));
      state.beamVel += (targetAngle - state.beamAngle) * 6.5 * dt;
    }

    const isTutorial = state.altitude < 120;
    BEAM_HALF_LEN = state.altitude > 350
      ? Math.max(85, BASE_BEAM_HALF_LEN - (state.altitude - 350) * 0.025)
      : BASE_BEAM_HALF_LEN;

    // Drying Lime Plaster (fast drying; locks wing sections when set)
    const dryRate = isTutorial ? 0 : 0.08 + Math.min(state.altitude / 900, 0.14);
    state.leftPlaster = Math.max(0.12, state.leftPlaster - dryRate * dt);
    state.rightPlaster = Math.max(0.12, state.rightPlaster - dryRate * 1.15 * dt);
    state.currentDryRate = dryRate;

    // Connected Wing Adjustment Points (Left: Q/E, Right: Z/C; locked if plaster is set)
    const baseWingSpeed = 1.6;
    const leftSpeed = state.leftPlaster <= 0.125 ? 0 : baseWingSpeed * state.leftPlaster;
    const rightSpeed = state.rightPlaster <= 0.125 ? 0 : baseWingSpeed * state.rightPlaster;
    if (keys['KeyQ']) state.leftWingAngle -= leftSpeed * dt;
    if (keys['KeyE']) state.leftWingAngle += leftSpeed * dt;
    if (keys['KeyZ']) state.rightWingAngle -= rightSpeed * dt;
    if (keys['KeyC']) state.rightWingAngle += rightSpeed * dt;

    state.leftWingAngle = Math.max(-0.6, Math.min(0.6, state.leftWingAngle));
    state.rightWingAngle = Math.max(-0.6, Math.min(0.6, state.rightWingAngle));

    // Connected wings transmit balance torque to the center cradle
    state.beamVel += (state.leftWingAngle - state.rightWingAngle) * 0.65 * dt;

    // Spawn varying relic loads on the beam
    state.loadTimer -= dt;
    if (state.loadTimer <= 0) {
      state.loadTimer = 7.5;
      const side = Math.random() > 0.5 ? 1 : -1;
      const pos = side * (0.35 + Math.random() * 0.45);
      const tiers = [
        { name: 'Light', weight: 0.45, color: '#a8e6cf', radius: 7 },
        { name: 'Medium', weight: 0.85, color: '#f3d98b', radius: 10 },
        { name: 'Heavy', weight: 1.35, color: '#e05263', radius: 13 },
      ];
      const tier = tiers[Math.floor(Math.random() * tiers.length)];
      state.loads.push({
        pos,
        weight: tier.weight,
        color: tier.color,
        radius: tier.radius,
        life: 9.0,
      });
      if (state.loads.length > 3) state.loads.shift();
    }

    // Apply torque from beam loads (heavier loads further from center pull harder)
    let loadTorque = 0;
    for (let i = state.loads.length - 1; i >= 0; i--) {
      const l = state.loads[i];
      l.life -= dt;
      if (l.life <= 0) {
        state.loads.splice(i, 1);
      } else {
        loadTorque += l.pos * l.weight * 0.95;
      }
    }
    state.beamVel += loadTorque * dt;

    // Damping on beam
    state.beamVel *= Math.pow(0.25, dt);
    state.beamAngle += state.beamVel * dt;

    // Clamp beam angle slightly beyond critical so it can tip
    state.beamAngle = Math.max(-0.9, Math.min(0.9, state.beamAngle));

    // Solar wind gusts (paused during calm Tutorial stage)
    if (!isTutorial) {
      state.gustTimer -= dt;
      if (state.gustTimer <= 0) {
        const difficulty = 1 + Math.min(state.altitude / 800, 1.5);
        state.gustForce = (Math.random() > 0.5 ? 1 : -1) * (0.35 + Math.random() * 0.35) * difficulty;
        state.gustDuration = 1.6 + Math.random() * 1.2;
        state.gustTimer = Math.max(2.2, 5.5 - state.altitude / 400);
      }
    }

    let activeGust = 0;
    if (state.gustDuration > 0) {
      state.gustDuration -= dt;
      activeGust = state.gustForce;
    }

    // Switchback path traversal across the scaffold
    const prevDir = state.pathDir;
    state.pathX += state.pathDir * (state.climbSpeed * 0.012) * dt;
    if (state.pathX > 0.72) {
      state.pathX = 0.72;
      state.pathDir = -1;
    } else if (state.pathX < -0.72) {
      state.pathX = -0.72;
      state.pathDir = 1;
    }
    const switchbackKick = prevDir !== state.pathDir ? state.pathDir * 0.55 : 0;

    // Crystal physics along the beam
    const gravityAccel = Math.sin(state.beamAngle) * 3.4;
    state.crystalVel += (gravityAccel + activeGust + switchbackKick) * dt;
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

    // Check victory condition (Final Mission Complete at 2200m)
    if (state.altitude >= 2200) {
      document.getElementById('gameover-title').textContent = 'OCULUS REACHED!';
      endGame('You balanced the fragile crystal through the Grand Oculus Finale!');
      return;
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

    // Spawn falling scaffold obstacles (paused during calm Tutorial stage)
    if (!isTutorial && Math.random() < (0.35 + Math.min(state.altitude / 1500, 0.5)) * dt) {
      state.debris.push({
        x: canvas.width * (0.2 + Math.random() * 0.6),
        y: -25,
        vy: 90 + state.climbSpeed * 1.8 + Math.random() * 50,
        vx: (Math.random() - 0.5) * 30,
        radius: 10 + Math.random() * 8,
        rot: Math.random() * Math.PI * 2,
        rotSpeed: (Math.random() - 0.5) * 3,
      });
    }

    // Update obstacles & check collisions with crystal and beam
    const railSpan = Math.min(canvas.width * 0.28, 260);
    const beamCx = canvas.width / 2 + state.pathX * railSpan;
    const beamCy = canvas.height * 0.64;
    const crysWorldX = beamCx + Math.cos(state.beamAngle) * (state.crystalPos * (BEAM_HALF_LEN - 22));
    const crysWorldY = beamCy + Math.sin(state.beamAngle) * (state.crystalPos * (BEAM_HALF_LEN - 22)) - 28;

    for (let i = state.debris.length - 1; i >= 0; i--) {
      const d = state.debris[i];
      d.x += d.vx * dt;
      d.y += d.vy * dt;
      d.rot += d.rotSpeed * dt;

      // Crystal collision
      const dxC = d.x - crysWorldX;
      const dyC = d.y - crysWorldY;
      if (Math.hypot(dxC, dyC) < d.radius + 16) {
        state.crystalVel += (dxC >= 0 ? -1 : 1) * 1.2;
        state.integrity -= 22;
        spawnParticles(d.x, d.y, '#e05263', 14, 3);
        playTone(220, 0.15, 'sawtooth', 0.08);
        state.debris.splice(i, 1);
        continue;
      }

      // Beam collision
      const relX = d.x - beamCx;
      const relY = d.y - beamCy;
      if (Math.abs(relX) < BEAM_HALF_LEN && Math.abs(relY) < d.radius + 10) {
        state.beamVel += (relX / BEAM_HALF_LEN) * 0.9;
        spawnParticles(d.x, d.y, '#f3d98b', 10, 2.5);
        playTone(300, 0.1, 'triangle', 0.06);
        state.debris.splice(i, 1);
        continue;
      }

      if (d.y > canvas.height + 40) {
        state.debris.splice(i, 1);
      }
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
    const centerPanel = hudTilt.parentElement;

    if (totalTilt > CRITICAL_ANGLE * 0.7 || Math.abs(state.crystalPos) > 0.75) {
      hudTilt.textContent = `${deg}° · UNSTABLE!`;
      hudTilt.style.color = '#e05263';
      centerPanel.classList.add('danger-pulse');
    } else if (totalTilt > CRITICAL_ANGLE * 0.45 || Math.abs(state.crystalPos) > 0.45) {
      hudTilt.textContent = `${deg}° · CAUTION`;
      hudTilt.style.color = '#f3d98b';
      centerPanel.classList.remove('danger-pulse');
    } else {
      hudTilt.textContent = `${deg}° · STABLE`;
      hudTilt.style.color = '#6ef3ff';
      centerPanel.classList.remove('danger-pulse');
    }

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
  function drawMosaicMedallion(x, y, radius, rotation) {
    ctx.save();
    ctx.translate(x, y);
    ctx.rotate(rotation);

    // Outer plaster ring
    ctx.beginPath();
    ctx.arc(0, 0, radius, 0, Math.PI * 2);
    ctx.fillStyle = 'rgba(28, 34, 64, 0.45)';
    ctx.fill();
    ctx.strokeStyle = 'rgba(212, 175, 55, 0.32)';
    ctx.lineWidth = 1.5;
    ctx.stroke();

    // Inner geometric mosaic tiles (8-point star)
    const points = 8;
    ctx.beginPath();
    for (let i = 0; i < points * 2; i++) {
      const r = i % 2 === 0 ? radius * 0.78 : radius * 0.36;
      const a = (i * Math.PI) / points;
      const px = Math.cos(a) * r;
      const py = Math.sin(a) * r;
      if (i === 0) ctx.moveTo(px, py);
      else ctx.lineTo(px, py);
    }
    ctx.closePath();
    ctx.fillStyle = 'rgba(212, 175, 55, 0.14)';
    ctx.fill();
    ctx.strokeStyle = 'rgba(110, 243, 255, 0.22)';
    ctx.lineWidth = 1;
    ctx.stroke();

    ctx.restore();
  }

  function drawFlutedColumn(x, y, width, height) {
    const colGrad = ctx.createLinearGradient(x, y, x + width, y);
    colGrad.addColorStop(0, 'rgba(35, 42, 72, 0.55)');
    colGrad.addColorStop(0.5, 'rgba(95, 102, 138, 0.35)');
    colGrad.addColorStop(1, 'rgba(22, 26, 48, 0.6)');

    ctx.fillStyle = colGrad;
    ctx.fillRect(x, y, width, height);

    // Fluting lines
    ctx.strokeStyle = 'rgba(212, 175, 55, 0.12)';
    ctx.lineWidth = 1;
    for (let fx = x + 6; fx < x + width - 4; fx += 7) {
      ctx.beginPath();
      ctx.moveTo(fx, y);
      ctx.lineTo(fx, y + height);
      ctx.stroke();
    }

    // Capital & Base trim
    ctx.fillStyle = 'rgba(212, 175, 55, 0.25)';
    ctx.fillRect(x - 4, y, width + 8, 8);
    ctx.fillRect(x - 4, y + height - 8, width + 8, 8);
  }

  function drawFloatingPlatform(x, y, width) {
    ctx.save();
    // Anti-gravity glow underneath
    const glow = ctx.createRadialGradient(x, y + 10, 2, x, y + 10, width * 0.6);
    glow.addColorStop(0, 'rgba(110, 243, 255, 0.28)');
    glow.addColorStop(1, 'rgba(110, 243, 255, 0)');
    ctx.fillStyle = glow;
    ctx.beginPath();
    ctx.arc(x, y + 10, width * 0.6, 0, Math.PI * 2);
    ctx.fill();

    // Marble & gold platform body
    ctx.fillStyle = 'rgba(42, 48, 78, 0.85)';
    ctx.strokeStyle = 'rgba(212, 175, 55, 0.55)';
    ctx.lineWidth = 1.5;
    ctx.beginPath();
    ctx.roundRect(x - width / 2, y - 6, width, 12, 4);
    ctx.fill();
    ctx.stroke();

    // Mosaic accent strip
    ctx.fillStyle = 'rgba(243, 217, 139, 0.35)';
    ctx.fillRect(x - width / 2 + 8, y - 2, width - 16, 3);
    ctx.restore();
  }

  function drawDomeBackground(w, h) {
    // Deep space gradient
    const grad = ctx.createRadialGradient(w / 2, h * 0.2, 40, w / 2, h * 0.55, Math.max(w, h));
    grad.addColorStop(0, '#1a234a');
    grad.addColorStop(0.45, '#0c122b');
    grad.addColorStop(1, '#04060e');
    ctx.fillStyle = grad;
    ctx.fillRect(0, 0, w, h);

    // Space-inspired Nebula Washes
    const neb1 = ctx.createRadialGradient(w * 0.25, h * 0.3, 20, w * 0.25, h * 0.3, w * 0.45);
    neb1.addColorStop(0, 'rgba(110, 243, 255, 0.08)');
    neb1.addColorStop(1, 'rgba(110, 243, 255, 0)');
    ctx.fillStyle = neb1;
    ctx.fillRect(0, 0, w, h);

    const neb2 = ctx.createRadialGradient(w * 0.78, h * 0.65, 20, w * 0.78, h * 0.65, w * 0.4);
    neb2.addColorStop(0, 'rgba(224, 82, 99, 0.07)');
    neb2.addColorStop(1, 'rgba(224, 82, 99, 0)');
    ctx.fillStyle = neb2;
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

    // Oculus & Starlight Rays
    const cx = w / 2;
    const oculusY = h * 0.1;
    const rayGrad = ctx.createLinearGradient(cx, oculusY, cx, h * 0.75);
    rayGrad.addColorStop(0, 'rgba(110, 243, 255, 0.12)');
    rayGrad.addColorStop(1, 'rgba(110, 243, 255, 0)');
    ctx.fillStyle = rayGrad;
    ctx.beginPath();
    ctx.moveTo(cx - 65, oculusY);
    ctx.lineTo(cx + 65, oculusY);
    ctx.lineTo(cx + 240, h * 0.85);
    ctx.lineTo(cx - 240, h * 0.85);
    ctx.closePath();
    ctx.fill();

    // Ancient Architectural Colonnades (left & right fluted columns)
    const colSpan = Math.min(w * 0.4, 400);
    const colOffset = (state.altitude * 0.8) % 320;
    for (let i = -1; i < 4; i++) {
      const cy = i * 320 + colOffset;
      drawFlutedColumn(cx - colSpan - 26, cy, 26, 280);
      drawFlutedColumn(cx + colSpan, cy, 26, 280);
    }

    // Renaissance Dome Arches & Plaster Mosaics (parallax)
    const archOffset = (state.altitude * 1.2) % 240;
    ctx.strokeStyle = 'rgba(212, 175, 55, 0.2)';
    ctx.lineWidth = 2;

    for (let i = -1; i < 5; i++) {
      const y = i * 240 + archOffset;
      ctx.beginPath();
      ctx.arc(cx, y + 180, Math.min(w * 0.4, 400), Math.PI, 0);
      ctx.stroke();

      // Plaster mosaic medallions at arch apexes
      drawMosaicMedallion(cx, y - 40, 28, state.time * 0.15 + i);
    }

    // Steep Switchback Scaffold Rails
    const railSpan = Math.min(w * 0.28, 260);
    const railOffset = (state.altitude * 1.2) % 260;
    ctx.strokeStyle = 'rgba(243, 217, 139, 0.28)';
    ctx.lineWidth = 3;
    ctx.beginPath();
    for (let i = -2; i < 6; i++) {
      const y1 = i * 260 + railOffset;
      const y2 = (i + 1) * 260 + railOffset;
      const x1 = cx + (i % 2 === 0 ? -railSpan : railSpan);
      const x2 = cx + ((i + 1) % 2 === 0 ? -railSpan : railSpan);
      if (i === -2) ctx.moveTo(x1, y1);
      ctx.lineTo(x2, y2);
    }
    ctx.stroke();

    // Floating Zero-G Platforms
    for (const p of state.floatingPlatforms) {
      const py = ((p.yNorm * h + state.altitude * p.parallax * 1.4) % (h + 80)) - 40;
      const bob = Math.sin(state.time * 1.6 + p.phase) * 6;
      drawFloatingPlatform(p.xNorm * w, py + bob, p.width);
    }

    // Cosmic Dust Motes
    for (const m of state.dustMotes) {
      const mx = ((m.x * w + state.time * m.speedX * w) % w + w) % w;
      const my = ((m.y * h + state.altitude * m.speedY * 2) % h);
      ctx.fillStyle = `rgba(${m.hue}, ${m.alpha})`;
      ctx.beginPath();
      ctx.arc(mx, my, m.radius, 0, Math.PI * 2);
      ctx.fill();
    }

    // Oculus astrolabe ring at top
    ctx.strokeStyle = 'rgba(212, 175, 55, 0.35)';
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.arc(cx, oculusY, 70, 0, Math.PI * 2);
    ctx.stroke();
    ctx.strokeStyle = 'rgba(110, 243, 255, 0.25)';
    ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.arc(cx, oculusY, 82, 0, Math.PI * 2);
    ctx.stroke();
  }

  function drawScaffoldAndCrystal(w, h) {
    const railSpan = Math.min(w * 0.28, 260);
    const cx = w / 2 + state.pathX * railSpan;
    const cy = h * 0.64;

    // Tutorial Guidance Prompts (0m - 120m)
    if (state.altitude < 120) {
      ctx.save();
      ctx.fillStyle = 'rgba(110, 243, 255, 0.9)';
      ctx.font = '14px Georgia, serif';
      ctx.textAlign = 'center';
      let tip = 'TUTORIAL: Tilt the beam with A / D, ← / →, or Mouse';
      if (state.altitude >= 40 && state.altitude < 80) {
        tip = 'TUTORIAL: Hold W / ↑ / Left-Click to climb · Keep the crystal centered';
      } else if (state.altitude >= 80) {
        tip = 'TUTORIAL: Press SPACE or Right-Click for a Stabilize Pulse';
      }
      ctx.fillText(tip, w / 2, cy - 140);
      ctx.restore();
    }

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

    // Plaster Drying Countdown Timers
    const rate = state.currentDryRate || 0.045;
    const leftSec = Math.max(0, (state.leftPlaster - 0.12) / rate);
    const rightSec = Math.max(0, (state.rightPlaster - 0.12) / (rate * 1.1));
    ctx.save();
    ctx.font = '11px monospace';
    ctx.textAlign = 'center';
    ctx.fillStyle = leftSec < 5 ? '#e05263' : '#f3d98b';
    ctx.fillText(leftSec > 0 ? `L-PLASTER: ${leftSec.toFixed(1)}s` : 'L-PLASTER: SET', cx - 95, cy + 48);
    ctx.fillStyle = rightSec < 5 ? '#e05263' : '#f3d98b';
    ctx.fillText(rightSec > 0 ? `R-PLASTER: ${rightSec.toFixed(1)}s` : 'R-PLASTER: SET', cx + 95, cy + 48);
    ctx.restore();

    ctx.save();
    ctx.translate(cx, cy);
    ctx.rotate(state.beamAngle);

    // Gilded Center Cradle Beam (-68 to +68)
    const centerHalf = 68;
    const beamGrad = ctx.createLinearGradient(-centerHalf, 0, centerHalf, 0);
    beamGrad.addColorStop(0, '#8a6818');
    beamGrad.addColorStop(0.5, '#f3d98b');
    beamGrad.addColorStop(1, '#8a6818');
    ctx.fillStyle = beamGrad;
    ctx.strokeStyle = '#fff3c4';
    ctx.lineWidth = 1.5;

    ctx.beginPath();
    ctx.roundRect(-centerHalf, -8, centerHalf * 2, 16, 5);
    ctx.fill();
    ctx.stroke();

    // Left Connected Wing Section (tints chalky as lime plaster dries)
    ctx.save();
    ctx.translate(-centerHalf, 0);
    ctx.rotate(state.leftWingAngle);
    ctx.fillStyle = state.leftPlaster > 0.35 ? '#a88220' : '#8c857b';
    ctx.beginPath();
    ctx.roundRect(-56, -6, 56, 12, 4);
    ctx.fill();
    ctx.stroke();
    ctx.beginPath();
    ctx.arc(0, 0, 6, 0, Math.PI * 2);
    ctx.fillStyle = state.leftPlaster > 0.35 ? '#6ef3ff' : '#e05263';
    ctx.fill();
    ctx.restore();

    // Right Connected Wing Section (tints chalky as lime plaster dries)
    ctx.save();
    ctx.translate(centerHalf, 0);
    ctx.rotate(state.rightWingAngle);
    ctx.fillStyle = state.rightPlaster > 0.35 ? '#a88220' : '#8c857b';
    ctx.beginPath();
    ctx.roundRect(0, -6, 56, 12, 4);
    ctx.fill();
    ctx.stroke();
    ctx.beginPath();
    ctx.arc(0, 0, 6, 0, Math.PI * 2);
    ctx.fillStyle = state.rightPlaster > 0.35 ? '#6ef3ff' : '#e05263';
    ctx.fill();
    ctx.restore();

    // Center fulcrum astrolabe ring
    ctx.beginPath();
    ctx.arc(0, 14, 14, 0, Math.PI * 2);
    ctx.fillStyle = '#121834';
    ctx.fill();
    ctx.strokeStyle = '#d4af37';
    ctx.lineWidth = 2;
    ctx.stroke();

    // Beam Relic Loads (Light / Medium / Heavy)
    for (const l of state.loads) {
      const lx = l.pos * (BEAM_HALF_LEN - 16);
      ctx.save();
      ctx.beginPath();
      ctx.arc(lx, 12 + l.radius * 0.6, l.radius, 0, Math.PI * 2);
      ctx.fillStyle = l.color;
      ctx.fill();
      ctx.strokeStyle = '#ffffff';
      ctx.lineWidth = 1.2;
      ctx.stroke();
      ctx.restore();
    }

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
    // Draw drifting scaffold obstacles
    for (const d of state.debris) {
      ctx.save();
      ctx.translate(d.x, d.y);
      ctx.rotate(d.rot);
      ctx.fillStyle = '#5c6482';
      ctx.strokeStyle = '#d4af37';
      ctx.lineWidth = 1.5;
      ctx.beginPath();
      ctx.moveTo(-d.radius, -d.radius * 0.5);
      ctx.lineTo(0, -d.radius);
      ctx.lineTo(d.radius, -d.radius * 0.3);
      ctx.lineTo(d.radius * 0.7, d.radius * 0.8);
      ctx.lineTo(-d.radius * 0.6, d.radius * 0.7);
      ctx.closePath();
      ctx.fill();
      ctx.stroke();
      ctx.restore();
    }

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
