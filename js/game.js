(() => {
  const canvas = document.getElementById('gameCanvas');
  const ctx = canvas.getContext('2d');

  const scoreEl = document.getElementById('score');
  const timerEl = document.getElementById('timer');
  const highScoreEl = document.getElementById('high-score');
  const tiltIndicatorEl = document.getElementById('tilt-indicator');
  const finalScoreEl = document.getElementById('final-score');
  const startOverlay = document.getElementById('start-overlay');
  const gameoverOverlay = document.getElementById('gameover-overlay');
  const startBtn = document.getElementById('start-btn');
  const restartBtn = document.getElementById('restart-btn');

  const HIGH_SCORE_KEY = 'cloud_balancer_high_score';
  const MAX_TILT_RAD = 0.55; // ~31.5 degrees before tipping over

  let highScore = Number(localStorage.getItem(HIGH_SCORE_KEY) || 0);
  highScoreEl.textContent = highScore;

  const keys = { left: false, right: false };
  let pointerX = null;

  let gameState = 'idle'; // 'idle' | 'playing' | 'gameover'
  let score = 0;
  let lastTime = 0;
  let spawnTimer = 0;
  let elapsed = 0;

  const cloud = {
    x: canvas.width / 2,
    y: canvas.height - 95,
    width: 220,
    height: 36,
    angle: 0,
    angularVelocity: 0,
    playerOffset: 0, // -1 to 1, player's weight shift
  };

  let items = [];
  let particles = [];
  let servers = [];
  let workloads = [];
  let nextWorkloadId = 1;
  let selectedWorkloadId = null;
  let draggingWorkloadId = null;
  let hoveredServerId = null;
  let workloadSpawnTimer = 0;

  function createServers() {
    return [
      { id: 'SRV-01', x: 110, y: canvas.height - 162, width: 96, height: 150, load: 20, capacity: 100, overloaded: false, overloadTimer: 0, overloadReason: '' },
      { id: 'SRV-02', x: 290, y: canvas.height - 162, width: 96, height: 150, load: 45, capacity: 100, overloaded: false, overloadTimer: 0, overloadReason: '' },
      { id: 'SRV-03', x: 510, y: canvas.height - 162, width: 96, height: 150, load: 15, capacity: 100, overloaded: false, overloadTimer: 0, overloadReason: '' },
      { id: 'SRV-04', x: 690, y: canvas.height - 162, width: 96, height: 150, load: 60, capacity: 100, overloaded: false, overloadTimer: 0, overloadReason: '' },
    ];
  }

  const ITEM_TYPES = [
    { type: 'star', radius: 14, color: '#ffe066', points: 10, weight: 0.08, speed: 150 },
    { type: 'raindrop', radius: 11, color: '#a5f3fc', points: 5, weight: 0.05, speed: 185 },
    { type: 'anvil', radius: 16, color: '#334155', points: 0, weight: 0.35, speed: 210 },
  ];

  function resetGame() {
    score = 0;
    elapsed = 0;
    spawnTimer = 0;
    items = [];
    particles = [];
    workloads = [];
    nextWorkloadId = 1;
    selectedWorkloadId = null;
    draggingWorkloadId = null;
    hoveredServerId = null;
    workloadSpawnTimer = 0.6;
    servers = createServers();
    cloud.x = canvas.width / 2;
    cloud.angle = 0;
    cloud.angularVelocity = 0;
    cloud.playerOffset = 0;
    scoreEl.textContent = '0';
    timerEl.textContent = '00:00';
    updateTiltMeter();
  }

  function startGame() {
    resetGame();
    gameState = 'playing';
    startOverlay.classList.add('hidden');
    gameoverOverlay.classList.add('hidden');
    lastTime = performance.now();
    requestAnimationFrame(loop);
  }

  function endGame() {
    gameState = 'gameover';
    finalScoreEl.textContent = score;
    if (score > highScore) {
      highScore = score;
      localStorage.setItem(HIGH_SCORE_KEY, String(highScore));
      highScoreEl.textContent = highScore;
    }
    gameoverOverlay.classList.remove('hidden');
  }

  function spawnItem() {
    const roll = Math.random();
    let template = ITEM_TYPES[0];
    if (roll < 0.25) {
      template = ITEM_TYPES[2]; // anvil
    } else if (roll < 0.65) {
      template = ITEM_TYPES[1]; // raindrop
    }

    const difficultyBoost = Math.min(elapsed * 2.5, 120);
    const margin = 90;
    const x = margin + Math.random() * (canvas.width - margin * 2);

    items.push({
      ...template,
      x,
      y: -25,
      vy: template.speed + difficultyBoost,
    });
  }

  function spawnWorkload() {
    if (workloads.length >= 4) return;
    const values = [10, 15, 20, 25, 30];
    const value = values[Math.floor(Math.random() * values.length)];
    const margin = 90;
    const x = margin + Math.random() * (canvas.width - margin * 2);
    const y = 70 + Math.random() * 140;

    workloads.push({
      id: nextWorkloadId++,
      x,
      y,
      radius: 22,
      value,
      color: value >= 25 ? '#f472b6' : value >= 15 ? '#38bdf8' : '#34d399',
    });
  }

  function assignWorkloadToServer(workload, server) {
    if (server.load + workload.value > server.capacity) {
      const available = server.capacity - server.load;
      server.overloaded = true;
      server.overloadTimer = 2.0;
      server.overloadReason = `+${workload.value} > ${available} free`;
      spawnParticles(server.x, server.y + 20, '#f87171');
      return false;
    }

    server.overloaded = false;
    server.overloadTimer = 0;
    server.overloadReason = '';
    server.load += workload.value;
    score += workload.value;
    scoreEl.textContent = score;
    spawnParticles(server.x, server.y + 20, workload.color);

    const idx = workloads.findIndex((w) => w.id === workload.id);
    if (idx !== -1) workloads.splice(idx, 1);
    if (selectedWorkloadId === workload.id) selectedWorkloadId = null;
    return true;
  }
  function spawnParticles(x, y, color) {
    for (let i = 0; i < 8; i++) {
      const angle = (Math.PI * 2 * i) / 8 + Math.random() * 0.4;
      const speed = 40 + Math.random() * 80;
      particles.push({
        x,
        y,
        vx: Math.cos(angle) * speed,
        vy: Math.sin(angle) * speed,
        life: 0.45,
        color,
      });
    }
  }

  function updateTiltMeter() {
    const ratio = Math.max(-1, Math.min(1, cloud.angle / MAX_TILT_RAD));
    const percent = 50 + ratio * 45;
    tiltIndicatorEl.style.left = `${percent}%`;
    tiltIndicatorEl.style.backgroundColor =
      Math.abs(ratio) > 0.7 ? '#ff6b6b' : Math.abs(ratio) > 0.4 ? '#ffa94d' : '#ffe066';
  }

  function formatTime(seconds) {
    const total = Math.floor(seconds);
    const mins = String(Math.floor(total / 60)).padStart(2, '0');
    const secs = String(total % 60).padStart(2, '0');
    return `${mins}:${secs}`;
  }

  function update(dt) {
    elapsed += dt;
    timerEl.textContent = formatTime(elapsed);

    // Player weight shift
    const shiftSpeed = 2.6;
    if (keys.left) cloud.playerOffset = Math.max(-1, cloud.playerOffset - shiftSpeed * dt);
    else if (keys.right) cloud.playerOffset = Math.min(1, cloud.playerOffset + shiftSpeed * dt);
    else if (pointerX !== null) {
      const target = Math.max(-1, Math.min(1, (pointerX - cloud.x) / (cloud.width / 2)));
      cloud.playerOffset += (target - cloud.playerOffset) * Math.min(1, dt * 10);
    } else {
      cloud.playerOffset *= Math.pow(0.08, dt);
    }

    // Subtle wind disturbance
    const windTorque = Math.sin(elapsed * 0.9) * 0.14;
    const playerTorque = cloud.playerOffset * 1.65;
    const restoringTorque = -cloud.angle * 1.1;

    cloud.angularVelocity += (windTorque + playerTorque + restoringTorque) * dt;
    cloud.angularVelocity *= Math.pow(0.35, dt); // damping
    cloud.angle += cloud.angularVelocity * dt;

    updateTiltMeter();

    if (Math.abs(cloud.angle) >= MAX_TILT_RAD) {
      endGame();
      return;
    }

    // Spawn falling items
    spawnTimer -= dt;
    const spawnInterval = Math.max(0.42, 1.15 - elapsed * 0.015);
    if (spawnTimer <= 0) {
      spawnItem();
      spawnTimer = spawnInterval;
    }

    // Spawn assignable workloads
    workloadSpawnTimer -= dt;
    if (workloadSpawnTimer <= 0) {
      spawnWorkload();
      workloadSpawnTimer = 2.2;
    }

    // Update items & check collisions with tilted cloud
    const cos = Math.cos(cloud.angle);
    const sin = Math.sin(cloud.angle);

    for (let i = items.length - 1; i >= 0; i--) {
      const item = items[i];
      item.y += item.vy * dt;

      // Transform item into cloud's local coordinates
      const dx = item.x - cloud.x;
      const dy = item.y - cloud.y;
      const localX = dx * cos + dy * sin;
      const localY = -dx * sin + dy * cos;

      const halfW = cloud.width / 2;
      const halfH = cloud.height / 2;

      if (
        Math.abs(localX) <= halfW + item.radius * 0.6 &&
        localY + item.radius >= -halfH &&
        localY - item.radius <= halfH
      ) {
        // Hit the cloud
        const impactArm = localX / halfW; // -1 to 1
        cloud.angularVelocity += impactArm * item.weight * 4.5;

        if (item.type === 'anvil') {
          spawnParticles(item.x, item.y, '#94a3b8');
        } else {
          score += item.points;
          scoreEl.textContent = score;
          spawnParticles(item.x, item.y, item.color);
        }
        items.splice(i, 1);
        continue;
      }

      if (item.y - item.radius > canvas.height) {
        items.splice(i, 1);
      }
    }

    // Update particles
    for (let i = particles.length - 1; i >= 0; i--) {
      const p = particles[i];
      p.x += p.vx * dt;
      p.y += p.vy * dt;
      p.life -= dt;
      if (p.life <= 0) particles.splice(i, 1);
    }

    // Update server overload timers
    for (const srv of servers) {
      if (srv.overloadTimer > 0) {
        srv.overloadTimer -= dt;
        if (srv.overloadTimer <= 0) {
          srv.overloaded = false;
          srv.overloadTimer = 0;
          srv.overloadReason = '';
        }
      }
    }
  }

  function drawCloud() {
    ctx.save();
    ctx.translate(cloud.x, cloud.y);
    ctx.rotate(cloud.angle);

    // Main cloud body
    ctx.fillStyle = '#ffffff';
    ctx.shadowColor = 'rgba(15, 23, 42, 0.2)';
    ctx.shadowBlur = 12;
    ctx.shadowOffsetY = 6;

    const w = cloud.width;
    const h = cloud.height;
    ctx.beginPath();
    ctx.roundRect(-w / 2, -h / 2, w, h, h / 2);
    ctx.fill();

    // Fluffy puffs on top
    ctx.shadowColor = 'transparent';
    const puffs = [
      { x: -65, y: -12, r: 26 },
      { x: -20, y: -20, r: 32 },
      { x: 28, y: -18, r: 28 },
      { x: 70, y: -10, r: 22 },
    ];
    for (const puff of puffs) {
      ctx.beginPath();
      ctx.arc(puff.x, puff.y, puff.r, 0, Math.PI * 2);
      ctx.fill();
    }

    // Player weight marker
    const markerX = cloud.playerOffset * (w / 2 - 22);
    ctx.fillStyle = '#f59e0b';
    ctx.beginPath();
    ctx.arc(markerX, -2, 8, 0, Math.PI * 2);
    ctx.fill();

    ctx.restore();
  }

  function drawItems() {
    for (const item of items) {
      ctx.save();
      ctx.translate(item.x, item.y);
      ctx.fillStyle = item.color;

      if (item.type === 'star') {
        ctx.beginPath();
        for (let i = 0; i < 5; i++) {
          const outerAngle = (i * 2 * Math.PI) / 5 - Math.PI / 2;
          const innerAngle = outerAngle + Math.PI / 5;
          const ox = Math.cos(outerAngle) * item.radius;
          const oy = Math.sin(outerAngle) * item.radius;
          const ix = Math.cos(innerAngle) * (item.radius * 0.45);
          const iy = Math.sin(innerAngle) * (item.radius * 0.45);
          if (i === 0) ctx.moveTo(ox, oy);
          else ctx.lineTo(ox, oy);
          ctx.lineTo(ix, iy);
        }
        ctx.closePath();
        ctx.fill();
      } else if (item.type === 'raindrop') {
        ctx.beginPath();
        ctx.moveTo(0, -item.radius);
        ctx.quadraticCurveTo(item.radius, 2, 0, item.radius);
        ctx.quadraticCurveTo(-item.radius, 2, 0, -item.radius);
        ctx.fill();
      } else {
        // Anvil
        ctx.fillRect(-item.radius, -item.radius * 0.5, item.radius * 2, item.radius);
        ctx.fillRect(-item.radius * 0.6, item.radius * 0.3, item.radius * 1.2, item.radius * 0.5);
      }
      ctx.restore();
    }
  }

  function drawParticles() {
    for (const p of particles) {
      ctx.globalAlpha = Math.max(0, p.life / 0.45);
      ctx.fillStyle = p.color;
      ctx.beginPath();
      ctx.arc(p.x, p.y, 3.5, 0, Math.PI * 2);
      ctx.fill();
    }
    ctx.globalAlpha = 1;
  }

  function drawServerEnvironment() {
    // Subtle cyber grid
    ctx.strokeStyle = 'rgba(56, 189, 248, 0.08)';
    ctx.lineWidth = 1;
    const gridSize = 40;
    for (let x = 0; x <= canvas.width; x += gridSize) {
      ctx.beginPath();
      ctx.moveTo(x, 0);
      ctx.lineTo(x, canvas.height);
      ctx.stroke();
    }
    for (let y = 0; y <= canvas.height; y += gridSize) {
      ctx.beginPath();
      ctx.moveTo(0, y);
      ctx.lineTo(canvas.width, y);
      ctx.stroke();
    }

    // Clearly distinguishable server objects with workload capacity indicators
    for (const srv of servers) {
      const rackW = srv.width;
      const rackH = srv.height;
      const rackX = srv.x - rackW / 2;
      const rackY = srv.y;

      // Server rack body
      const isHovered = srv.id === hoveredServerId && selectedWorkloadId !== null;
      const selectedW = workloads.find((w) => w.id === selectedWorkloadId);
      const canFit = selectedW ? srv.load + selectedW.value <= srv.capacity : true;

      ctx.fillStyle = srv.overloaded
        ? 'rgba(239, 68, 68, 0.28)'
        : isHovered
        ? canFit
          ? 'rgba(16, 185, 129, 0.22)'
          : 'rgba(239, 68, 68, 0.22)'
        : 'rgba(15, 23, 42, 0.85)';
      ctx.strokeStyle = srv.overloaded
        ? '#ef4444'
        : isHovered
        ? canFit
          ? '#34d399'
          : '#f87171'
        : 'rgba(56, 189, 248, 0.35)';
      ctx.lineWidth = srv.overloaded || isHovered ? 2.5 : 1.5;
      ctx.beginPath();
      ctx.roundRect(rackX, rackY, rackW, rackH, 6);
      ctx.fill();
      ctx.stroke();

      // Server blades / status LEDs
      for (let row = 0; row < 3; row++) {
        const slotY = rackY + 26 + row * 22;
        ctx.fillStyle = 'rgba(30, 41, 59, 0.9)';
        ctx.fillRect(rackX + 10, slotY, rackW - 20, 14);

        ctx.fillStyle = row % 2 === 0 ? '#22d3ee' : '#38bdf8';
        ctx.beginPath();
        ctx.arc(rackX + 18, slotY + 7, 2.5, 0, Math.PI * 2);
        ctx.fill();
      }

      // Server location label
      ctx.fillStyle = '#7dd3fc';
      ctx.font = 'bold 12px monospace';
      ctx.textAlign = 'center';
      ctx.fillText(srv.id, srv.x, rackY + 18);

      // Workload capacity bar & text
      const ratio = Math.max(0, Math.min(1, srv.load / srv.capacity));
      const barW = rackW - 20;
      const barH = 10;
      const barX = rackX + 10;
      const barY = rackY + rackH - 32;

      ctx.fillStyle = 'rgba(15, 23, 42, 0.95)';
      ctx.fillRect(barX, barY, barW, barH);

      ctx.fillStyle = ratio >= 0.8 ? '#f87171' : ratio >= 0.5 ? '#fbbf24' : '#34d399';
      ctx.fillRect(barX, barY, barW * ratio, barH);

      ctx.strokeStyle = 'rgba(148, 163, 184, 0.5)';
      ctx.lineWidth = 1;
      ctx.strokeRect(barX, barY, barW, barH);

      const available = srv.capacity - srv.load;
      ctx.fillStyle = '#e2e8f0';
      ctx.font = '10px monospace';
      ctx.fillText(`${srv.load}/${srv.capacity} (${available} free)`, srv.x, rackY + rackH - 10);

      if (srv.overloaded) {
        ctx.fillStyle = '#ef4444';
        ctx.font = 'bold 12px monospace';
        ctx.fillText('OVERLOAD!', srv.x, rackY - 22);
        ctx.fillStyle = '#fca5a5';
        ctx.font = '11px monospace';
        ctx.fillText(srv.overloadReason, srv.x, rackY - 8);
      }
    }
  }

  function drawWorkloads() {
    for (const w of workloads) {
      const isSelected = w.id === selectedWorkloadId;
      ctx.save();
      ctx.translate(w.x, w.y);

      ctx.fillStyle = 'rgba(15, 23, 42, 0.9)';
      ctx.strokeStyle = isSelected ? '#fde047' : w.color;
      ctx.lineWidth = isSelected ? 3 : 2;
      ctx.beginPath();
      ctx.roundRect(-w.radius, -w.radius, w.radius * 2, w.radius * 2, 8);
      ctx.fill();
      ctx.stroke();

      ctx.fillStyle = w.color;
      ctx.font = 'bold 13px monospace';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText(`+${w.value}`, 0, 0);

      ctx.restore();
    }
  }

  function render() {
    ctx.clearRect(0, 0, canvas.width, canvas.height);
    drawServerEnvironment();
    drawWorkloads();
    drawItems();
    drawCloud();
    drawParticles();
  }

  function loop(now) {
    if (gameState !== 'playing') return;
    const dt = Math.min(0.05, (now - lastTime) / 1000);
    lastTime = now;
    update(dt);
    render();
    if (gameState === 'playing') {
      requestAnimationFrame(loop);
    }
  }

  // Input listeners
  window.addEventListener('keydown', (e) => {
    if (e.key === 'ArrowLeft' || e.key === 'a' || e.key === 'A') keys.left = true;
    if (e.key === 'ArrowRight' || e.key === 'd' || e.key === 'D') keys.right = true;
  });

  window.addEventListener('keyup', (e) => {
    if (e.key === 'ArrowLeft' || e.key === 'a' || e.key === 'A') keys.left = false;
    if (e.key === 'ArrowRight' || e.key === 'd' || e.key === 'D') keys.right = false;
  });

  function updatePointer(clientX) {
    const rect = canvas.getBoundingClientRect();
    pointerX = ((clientX - rect.left) / rect.width) * canvas.width;
  }

  canvas.addEventListener('pointerdown', (e) => {
    const rect = canvas.getBoundingClientRect();
    const cx = ((e.clientX - rect.left) / rect.width) * canvas.width;
    const cy = ((e.clientY - rect.top) / rect.height) * canvas.height;

    if (gameState === 'playing') {
      // Check if clicking a workload
      const clickedWorkload = workloads.find(
        (w) => Math.abs(cx - w.x) <= w.radius && Math.abs(cy - w.y) <= w.radius
      );
      if (clickedWorkload) {
        selectedWorkloadId = clickedWorkload.id;
        draggingWorkloadId = clickedWorkload.id;
        return;
      }

      // Check if clicking a server while a workload is selected
      if (selectedWorkloadId !== null) {
        const clickedServer = servers.find(
          (s) =>
            cx >= s.x - s.width / 2 &&
            cx <= s.x + s.width / 2 &&
            cy >= s.y &&
            cy <= s.y + s.height
        );
        const selected = workloads.find((w) => w.id === selectedWorkloadId);
        if (clickedServer && selected) {
          assignWorkloadToServer(selected, clickedServer);
          return;
        }
      }
    }

    updatePointer(e.clientX);
  });
  canvas.addEventListener('pointermove', (e) => {
    const rect = canvas.getBoundingClientRect();
    const cx = ((e.clientX - rect.left) / rect.width) * canvas.width;
    const cy = ((e.clientY - rect.top) / rect.height) * canvas.height;

    if (gameState === 'playing') {
      if (draggingWorkloadId !== null) {
        const dragged = workloads.find((w) => w.id === draggingWorkloadId);
        if (dragged) {
          dragged.x = cx;
          dragged.y = cy;
        }
      }

      const hovered = servers.find(
        (s) =>
          cx >= s.x - s.width / 2 &&
          cx <= s.x + s.width / 2 &&
          cy >= s.y &&
          cy <= s.y + s.height
      );
      hoveredServerId = hovered ? hovered.id : null;
    }

    if (e.buttons > 0 && draggingWorkloadId === null) {
      updatePointer(e.clientX);
    }
  });
  window.addEventListener('pointerup', (e) => {
    if (gameState === 'playing' && draggingWorkloadId !== null) {
      const rect = canvas.getBoundingClientRect();
      const cx = ((e.clientX - rect.left) / rect.width) * canvas.width;
      const cy = ((e.clientY - rect.top) / rect.height) * canvas.height;
      const targetServer = servers.find(
        (s) =>
          cx >= s.x - s.width / 2 &&
          cx <= s.x + s.width / 2 &&
          cy >= s.y &&
          cy <= s.y + s.height
      );
      const dragged = workloads.find((w) => w.id === draggingWorkloadId);
      if (targetServer && dragged) {
        assignWorkloadToServer(dragged, targetServer);
      }
      draggingWorkloadId = null;
    }
    pointerX = null;
  });

  startBtn.addEventListener('click', startGame);
  restartBtn.addEventListener('click', startGame);

  // Initial draw
  servers = createServers();
  render();
})();
