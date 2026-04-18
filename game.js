const canvas = document.getElementById("game-canvas");
const ctx = canvas.getContext("2d");

const p1HealthEl = document.getElementById("p1-health");
const p2HealthEl = document.getElementById("p2-health");
const p1LabelEl = document.getElementById("p1-label");
const p2LabelEl = document.getElementById("p2-label");
const timerEl = document.getElementById("timer");
const scoreEl = document.getElementById("score");
const roundTextEl = document.getElementById("round-text");
const overlayEl = document.getElementById("overlay");
const overlayTitleEl = document.getElementById("overlay-title");
const overlaySubtitleEl = document.getElementById("overlay-subtitle");

const GROUND_Y = canvas.height - 82;
const MAX_ROUNDS_TO_WIN = 2;
const ROUND_TIME = 60;

const pressed = Object.create(null);
const justPressed = new Set();

const game = {
  mode: "mode-select",
  gameType: null,
  round: 1,
  timer: ROUND_TIME,
  p1Rounds: 0,
  p2Rounds: 0,
  lastTime: 0,
};

// ── SURVIVAL STATE ─────────────────────────────────────────────
const ENEMY_COLORS = [
  { color: "#a855f7", outline: "#4c1d95" },
  { color: "#22c55e", outline: "#14532d" },
  { color: "#f59e0b", outline: "#78350f" },
  { color: "#ec4899", outline: "#831843" },
  { color: "#14b8a6", outline: "#134e4a" },
];

const survival = {
  wave: 1,
  kills: 0,
  maxEnemies: 1,
  nextSpawnTime: 15,
  spawnInterval: 15,
};

let survivalEnemies = [];

function clamp(value, min, max) {
  return Math.max(min, Math.min(max, value));
}

class Fighter {
  constructor(config) {
    this.name = config.name;
    this.x = config.x;
    this.y = config.y;
    this.vx = 0;
    this.vy = 0;
    this.width = 64;
    this.height = 116;
    this.color = config.color;
    this.outline = config.outline;
    this.direction = config.direction;
    this.moveSpeed = 320;
    this.jumpSpeed = 760;
    this.health = 100;
    this.controls = config.controls;
    this.attack = null;
    this.attackCooldown = 0;
    this.blocking = false;
    this.hitFlash = 0;
    this.grounded = false;
  }

  reset(x, direction) {
    this.x = x;
    this.y = GROUND_Y - this.height;
    this.vx = 0;
    this.vy = 0;
    this.direction = direction;
    this.health = 100;
    this.attack = null;
    this.attackCooldown = 0;
    this.blocking = false;
    this.hitFlash = 0;
    this.grounded = true;
  }

  canAct() {
    return !this.attack;
  }

  startAttack(type) {
    if (this.attackCooldown > 0 || this.attack) {
      return;
    }

    const profile = type === "kick"
      ? { windup: 110, active: 120, recovery: 190, range: 70, damage: 16 }
      : { windup: 70, active: 85, recovery: 150, range: 54, damage: 10 };

    this.attack = {
      ...profile,
      elapsed: 0,
      hasHit: false,
      type,
    };
    this.attackCooldown = 0.32;
  }

  getHurtBox() {
    return {
      x: this.x + 8,
      y: this.y + 8,
      width: this.width - 16,
      height: this.height - 10,
    };
  }

  getHitBox() {
    if (!this.attack) {
      return null;
    }

    const isActive = this.attack.elapsed >= this.attack.windup
      && this.attack.elapsed <= this.attack.windup + this.attack.active;

    if (!isActive) {
      return null;
    }

    const hitWidth = this.attack.range;
    return {
      x: this.direction === 1 ? this.x + this.width - 4 : this.x - hitWidth + 4,
      y: this.y + 28,
      width: hitWidth,
      height: this.height - 46,
      damage: this.attack.damage,
    };
  }

  updateAI(dt, opponent) {
    const dist = Math.abs(this.x - opponent.x);
    const inRange = dist < 80;
    const closeRange = dist < 120;
    
    // AI decision making
    if (this.grounded && Math.random() < 0.015) {
      this.vy = -this.jumpSpeed;
      this.grounded = false;
    }
    
    // Movement
    if (!inRange) {
      if (opponent.x > this.x) {
        this.vx = this.moveSpeed * 0.7;
      } else {
        this.vx = -this.moveSpeed * 0.7;
      }
    } else {
      this.vx *= 0.9;
    }
    
    // Blocking when opponent is attacking
    if (opponent.attack && closeRange && Math.random() < 0.4) {
      this.blocking = true;
    } else {
      this.blocking = false;
    }
    
    // Attack logic
    if (inRange && this.grounded && this.attackCooldown <= 0 && !this.attack) {
      if (Math.random() < 0.08) {
        this.startAttack(Math.random() < 0.6 ? "punch" : "kick");
      }
    }
  }

  update(dt, opponent) {
    this.attackCooldown = Math.max(0, this.attackCooldown - dt);
    this.hitFlash = Math.max(0, this.hitFlash - dt);

    const left = pressed[this.controls.left] === true;
    const right = pressed[this.controls.right] === true;
    this.blocking = pressed[this.controls.block] === true && this.grounded;

    if (this.canAct()) {
      this.vx = 0;
      if (left && !right) {
        this.vx = -this.moveSpeed;
      }
      if (right && !left) {
        this.vx = this.moveSpeed;
      }
    } else {
      this.vx *= 0.9;
    }

    if (justPressed.has(this.controls.jump) && this.grounded) {
      this.vy = -this.jumpSpeed;
      this.grounded = false;
    }

    if (justPressed.has(this.controls.punch)) {
      this.startAttack("punch");
    }
    if (justPressed.has(this.controls.kick)) {
      this.startAttack("kick");
    }

    if (opponent.x > this.x) {
      this.direction = 1;
    } else {
      this.direction = -1;
    }

    this.vy += 1900 * dt;
    this.x += this.vx * dt;
    this.y += this.vy * dt;

    if (this.y + this.height >= GROUND_Y) {
      this.y = GROUND_Y - this.height;
      this.vy = 0;
      this.grounded = true;
    }

    this.x = clamp(this.x, 0, canvas.width - this.width);

    if (this.attack) {
      this.attack.elapsed += dt * 1000;
      const total = this.attack.windup + this.attack.active + this.attack.recovery;
      if (this.attack.elapsed >= total) {
        this.attack = null;
      }
    }
  }

  draw() {
    const f = this.direction;
    const isAir = !this.grounded;
    const isKick = this.attack && this.attack.type === "kick";
    const isPunch = this.attack && this.attack.type === "punch";

    const base  = this.hitFlash > 0 ? "#fff"     : this.color;
    const light = this.hitFlash > 0 ? "#fff"     : "#fef4d4";
    const dark  = this.hitFlash > 0 ? "#ddd"     : this.outline;
    const pink  = this.hitFlash > 0 ? "#fff"     : "#ffaaa0";

    ctx.save();
    ctx.translate(this.x + this.width / 2, this.y + 4);
    ctx.lineJoin = "round";
    ctx.lineCap  = "round";

    // Lift the whole body slightly when airborne
    const jOff  = isAir   ? -6    : 0;
    // Lean forward when attacking
    const aLean = isKick  ? f * 10 : isPunch ? f * 6 : 0;

    // ── TAIL (curled nub at the back) ──────────────────────────
    ctx.strokeStyle = dark;
    ctx.lineWidth   = 7;
    ctx.beginPath();
    ctx.moveTo(-f * 26 + aLean, 66 + jOff);
    ctx.quadraticCurveTo(-f * 38 + aLean, 50 + jOff, -f * 28 + aLean, 38 + jOff);
    ctx.stroke();

    // ── BODY (long low oval) ───────────────────────────────────
    const bx = aLean;
    const by = 70 + jOff;

    ctx.fillStyle   = base;
    ctx.strokeStyle = dark;
    ctx.lineWidth   = 3;
    ctx.beginPath();
    ctx.ellipse(bx, by, 32, 20, 0, 0, Math.PI * 2);
    ctx.fill();
    ctx.stroke();

    // Cream belly patch
    ctx.fillStyle = light;
    ctx.beginPath();
    ctx.ellipse(bx + f * 6, by + 6, 18, 10, 0, 0, Math.PI * 2);
    ctx.fill();

    // ── LEGS (4 short stubby legs) ─────────────────────────────
    const legStartY = 85 + jOff;
    const groundLvl = 112;

    let frDX = 0;
    let frDY = 0;
    if (isKick) {
      frDX = f * 22;
      frDY = -14;
    } else if (isAir) {
      frDY = -10;
    }

    const bkLegX = -f * 18 + aLean;
    const frLegX =  f * 14 + aLean;

    ctx.strokeStyle = dark;
    ctx.lineWidth   = 7;

    // Back far leg
    ctx.beginPath();
    ctx.moveTo(bkLegX - f * 5, legStartY);
    ctx.lineTo(bkLegX - f * 5, groundLvl + (isAir ? -14 : 0));
    ctx.stroke();

    // Back near leg
    ctx.beginPath();
    ctx.moveTo(bkLegX + f * 5, legStartY);
    ctx.lineTo(bkLegX + f * 5, groundLvl + (isAir ? -10 : 0));
    ctx.stroke();

    // Front far leg
    ctx.beginPath();
    ctx.moveTo(frLegX - f * 5, legStartY);
    ctx.lineTo(frLegX - f * 5 + frDX, groundLvl + frDY);
    ctx.stroke();

    // Front near leg
    ctx.beginPath();
    ctx.moveTo(frLegX + f * 5, legStartY);
    ctx.lineTo(frLegX + f * 5 + frDX, groundLvl + frDY);
    ctx.stroke();

    // ── HEAD (big round) ───────────────────────────────────────
    const hx = f * 24 + aLean;
    const hy = 36 + jOff;
    const hr = 18;

    ctx.fillStyle   = base;
    ctx.strokeStyle = dark;
    ctx.lineWidth   = 3;
    ctx.beginPath();
    ctx.arc(hx, hy, hr, 0, Math.PI * 2);
    ctx.fill();
    ctx.stroke();

    // Cream muzzle patch
    ctx.fillStyle = light;
    ctx.beginPath();
    ctx.ellipse(hx + f * 7, hy + 5, 10, 8, 0, 0, Math.PI * 2);
    ctx.fill();

    // ── EARS (large pointy corgi ears) ────────────────────────
    const earBaseY = hy - hr + 5;

    const drawEar = (ex) => {
      ctx.fillStyle   = base;
      ctx.strokeStyle = dark;
      ctx.lineWidth   = 2;
      ctx.beginPath();
      ctx.moveTo(ex - 9, earBaseY + 4);
      ctx.lineTo(ex,     earBaseY - 22);
      ctx.lineTo(ex + 9, earBaseY + 4);
      ctx.closePath();
      ctx.fill();
      ctx.stroke();
      // Pink inner ear
      ctx.fillStyle = pink;
      ctx.beginPath();
      ctx.moveTo(ex - 5, earBaseY + 3);
      ctx.lineTo(ex,     earBaseY - 14);
      ctx.lineTo(ex + 5, earBaseY + 3);
      ctx.closePath();
      ctx.fill();
    };

    drawEar(hx - f * 7); // back ear
    drawEar(hx + f * 3); // front ear

    // ── EYE ───────────────────────────────────────────────────
    const eyeX = hx + f * 6;
    const eyeY = hy - 3;

    ctx.fillStyle = "#101010";
    ctx.beginPath();
    ctx.arc(eyeX, eyeY, 3.5, 0, Math.PI * 2);
    ctx.fill();

    ctx.fillStyle = "#fff";
    ctx.beginPath();
    ctx.arc(eyeX + f, eyeY - 1, 1.2, 0, Math.PI * 2);
    ctx.fill();

    // ── NOSE ──────────────────────────────────────────────────
    ctx.fillStyle = "#222";
    ctx.beginPath();
    ctx.ellipse(hx + f * 15, hy + 5, 4.5, 3.5, 0, 0, Math.PI * 2);
    ctx.fill();

    // ── TONGUE (dangles out when attacking) ───────────────────
    if (this.attack) {
      ctx.fillStyle = "#ff7070";
      ctx.beginPath();
      ctx.arc(hx + f * 15, hy + 12, 4.5, 0, Math.PI);
      ctx.fill();
    }

    // ── BLOCK SHIMMER ─────────────────────────────────────────
    if (this.blocking) {
      ctx.fillStyle = "rgba(255, 255, 255, 0.22)";
      ctx.beginPath();
      ctx.ellipse(f * 20, 65, 16, 30, 0, 0, Math.PI * 2);
      ctx.fill();
    }

    ctx.restore();
  }
}

const p1 = new Fighter({
  name: "P1",
  x: 180,
  y: GROUND_Y - 116,
  color: "#ff6e4a",
  outline: "#5e1200",
  direction: 1,
  controls: {
    left: "a",
    right: "d",
    jump: "w",
    punch: "f",
    kick: "g",
    block: "s",
  },
});

const p2 = new Fighter({
  name: "P2",
  x: 840,
  y: GROUND_Y - 116,
  color: "#33a9ff",
  outline: "#00345c",
  direction: -1,
  controls: {
    left: "arrowleft",
    right: "arrowright",
    jump: "arrowup",
    punch: "k",
    kick: "l",
    block: "arrowdown",
  },
});

function intersects(a, b) {
  return (
    a.x < b.x + b.width &&
    a.x + a.width > b.x &&
    a.y < b.y + b.height &&
    a.y + a.height > b.y
  );
}

function applyAttack(attacker, defender) {
  const hitBox = attacker.getHitBox();
  if (!hitBox || !attacker.attack || attacker.attack.hasHit) {
    return;
  }

  const hurtBox = defender.getHurtBox();
  if (!intersects(hitBox, hurtBox)) {
    return;
  }

  const blocked = defender.blocking && defender.direction !== attacker.direction;
  const damage = blocked ? hitBox.damage * 0.35 : hitBox.damage;
  defender.health = clamp(defender.health - damage, 0, 100);
  defender.hitFlash = 0.08;

  // Light knockback gives each successful hit some impact.
  defender.x += attacker.direction * (blocked ? 8 : 18);
  defender.x = clamp(defender.x, 0, canvas.width - defender.width);
  attacker.attack.hasHit = true;
}

function updateHud() {
  p1HealthEl.style.width = `${p1.health}%`;

  if (game.gameType === "survival") {
    const topEnemy = survivalEnemies[0];
    p2HealthEl.style.width = topEnemy ? `${topEnemy.health}%` : "0%";
    p2LabelEl.textContent = `WAVE ${survival.wave}`;
    timerEl.textContent = `${Math.floor(game.timer)}`;
    scoreEl.textContent = `KILLS: ${survival.kills}`;
    roundTextEl.textContent = "SURVIVAL";
  } else {
    p2HealthEl.style.width = `${p2.health}%`;
    timerEl.textContent = `${Math.ceil(game.timer)}`;
    const p2Label = game.gameType === "pve" ? "CPU" : "P2";
    scoreEl.textContent = `P1 ${game.p1Rounds} - ${game.p2Rounds} ${p2Label}`;
    roundTextEl.textContent = `Round ${game.round}`;
  }
}

function drawArena() {
  const horizon = 260;

  ctx.fillStyle = "rgba(255, 197, 102, 0.8)";
  ctx.fillRect(0, horizon, canvas.width, 10);

  ctx.fillStyle = "rgba(0, 0, 0, 0.17)";
  for (let x = -40; x < canvas.width + 80; x += 56) {
    ctx.fillRect(x, GROUND_Y - 4, 34, 4);
  }

  ctx.strokeStyle = "rgba(255, 255, 255, 0.14)";
  ctx.lineWidth = 2;
  for (let i = 0; i < 5; i += 1) {
    const y = horizon + i * 56;
    ctx.beginPath();
    ctx.moveTo(0, y);
    ctx.lineTo(canvas.width, y);
    ctx.stroke();
  }
}

function announce(title, subtitle) {
  const modeSelect = document.getElementById("mode-select");
  const roundAnnounce = document.getElementById("round-announce");
  
  modeSelect.classList.add("hidden");
  roundAnnounce.classList.remove("hidden");
  
  overlayTitleEl.textContent = title;
  overlaySubtitleEl.textContent = subtitle;
  overlayEl.classList.remove("hidden");
}

function hideOverlay() {
  overlayEl.classList.add("hidden");
}

function startRound() {
  p1.reset(180, 1);
  p2.reset(840, -1);
  game.timer = ROUND_TIME;
  game.mode = "playing";
  
  // Update labels based on game type
  p2LabelEl.textContent = game.gameType === "pve" ? "CPU" : "P2";
  
  hideOverlay();
  updateHud();
}

function resetMatch() {
  survivalEnemies = [];
  p2LabelEl.textContent = "P2";
  game.p1Rounds = 0;
  game.p2Rounds = 0;
  game.round = 1;
  game.timer = ROUND_TIME;
  game.mode = "mode-select";
  game.gameType = null;
  const modeSelect = document.getElementById("mode-select");
  const roundAnnounce = document.getElementById("round-announce");
  modeSelect.classList.remove("hidden");
  roundAnnounce.classList.add("hidden");
  overlayEl.classList.remove("hidden");
}

function finishRound() {
  game.mode = "round-over";
  let title = "DRAW ROUND";

  if (p1.health > p2.health) {
    game.p1Rounds += 1;
    title = "PLAYER 1 WINS ROUND";
  } else if (p2.health > p1.health) {
    game.p2Rounds += 1;
    title = game.gameType === "pve" ? "COMPUTER WINS ROUND" : "PLAYER 2 WINS ROUND";
  }

  const matchWinner = game.p1Rounds >= MAX_ROUNDS_TO_WIN
    ? "PLAYER 1"
    : game.p2Rounds >= MAX_ROUNDS_TO_WIN
      ? (game.gameType === "pve" ? "COMPUTER" : "PLAYER 2")
      : null;

  if (matchWinner) {
    game.mode = "match-over";
    announce(`${matchWinner} WINS MATCH`, "Press R to return to menu");
  } else {
    game.round += 1;
    announce(title, "Press R for next round");
  }

  updateHud();
}

// ── SURVIVAL MODE LOGIC ────────────────────────────────────────

function spawnSurvivalEnemies(count) {
  for (let i = 0; i < count; i++) {
    const palette = ENEMY_COLORS[(survival.kills + survivalEnemies.length) % ENEMY_COLORS.length];
    const spawnX = clamp(
      canvas.width - 100 - (survivalEnemies.length % 3) * 120,
      Math.floor(canvas.width / 2),
      canvas.width - 80,
    );
    const enemy = new Fighter({
      name: "CPU",
      x: spawnX,
      y: GROUND_Y - 116,
      color: palette.color,
      outline: palette.outline,
      direction: -1,
      controls: { left: "", right: "", jump: "", punch: "", kick: "", block: "" },
    });
    enemy.reset(spawnX, -1);
    survivalEnemies.push(enemy);
  }
}

function startSurvival() {
  survivalEnemies = [];
  survival.wave = 1;
  survival.kills = 0;
  survival.maxEnemies = 1;
  survival.nextSpawnTime = survival.spawnInterval;
  p1.reset(180, 1);
  game.timer = 0;
  game.mode = "playing";
  game.gameType = "survival";
  spawnSurvivalEnemies(1);
  hideOverlay();
  updateHud();
}

function survivalGameOver() {
  game.mode = "match-over";
  announce("GAME OVER", `Wave ${survival.wave} · ${survival.kills} kills — Press R for menu`);
  updateHud();
}

function updateSurvival(dt) {
  game.timer += dt;

  // Every spawnInterval seconds, escalate: one more enemy on screen
  survival.nextSpawnTime -= dt;
  if (survival.nextSpawnTime <= 0) {
    survival.wave++;
    survival.maxEnemies = Math.min(survival.maxEnemies + 1, 6);
    survival.nextSpawnTime = survival.spawnInterval;
  }

  // P1 faces the nearest enemy
  const nearestEnemy = survivalEnemies.length > 0
    ? survivalEnemies.reduce((a, b) =>
        Math.abs(a.x - p1.x) < Math.abs(b.x - p1.x) ? a : b)
    : p1;
  p1.update(dt, nearestEnemy);

  // Physics + AI for every enemy
  for (const enemy of survivalEnemies) {
    enemy.updateAI(dt, p1);
    enemy.attackCooldown = Math.max(0, enemy.attackCooldown - dt);
    enemy.hitFlash = Math.max(0, enemy.hitFlash - dt);
    enemy.vy += 1900 * dt;
    enemy.x += enemy.vx * dt;
    enemy.y += enemy.vy * dt;
    if (enemy.y + enemy.height >= GROUND_Y) {
      enemy.y = GROUND_Y - enemy.height;
      enemy.vy = 0;
      enemy.grounded = true;
    }
    enemy.x = clamp(enemy.x, 0, canvas.width - enemy.width);
    enemy.direction = p1.x > enemy.x ? 1 : -1;
    if (enemy.attack) {
      enemy.attack.elapsed += dt * 1000;
      const total = enemy.attack.windup + enemy.attack.active + enemy.attack.recovery;
      if (enemy.attack.elapsed >= total) {
        enemy.attack = null;
      }
    }
  }

  // Resolve hits between p1 and every enemy
  // p1.attack.hasHit prevents double-hitting; each enemy attack is independent
  for (const enemy of survivalEnemies) {
    applyAttack(p1, enemy);
    applyAttack(enemy, p1);
  }

  // Remove defeated enemies and count kills
  for (let i = survivalEnemies.length - 1; i >= 0; i--) {
    if (survivalEnemies[i].health <= 0) {
      survivalEnemies.splice(i, 1);
      survival.kills++;
    }
  }

  // Refill to current wave's enemy cap
  const needed = survival.maxEnemies - survivalEnemies.length;
  if (needed > 0) {
    spawnSurvivalEnemies(needed);
  }

  if (p1.health <= 0) {
    survivalGameOver();
    return;
  }

  updateHud();
}

function update(dt) {
  if (game.mode !== "playing") {
    return;
  }

  if (game.gameType === "survival") {
    updateSurvival(dt);
    return;
  }

  game.timer = Math.max(0, game.timer - dt);
  p1.update(dt, p2);
  
  if (game.gameType === "pve") {
    p2.updateAI(dt, p1);
    p2.attackCooldown = Math.max(0, p2.attackCooldown - dt);
    p2.hitFlash = Math.max(0, p2.hitFlash - dt);
    
    p2.vy += 1900 * dt;
    p2.x += p2.vx * dt; 
    p2.y += p2.vy * dt;
    
    if (p2.y + p2.height >= GROUND_Y) {
      p2.y = GROUND_Y - p2.height;
      p2.vy = 0;
      p2.grounded = true;
    }
    
    p2.x = clamp(p2.x, 0, canvas.width - p2.width);
    
    if (p1.x > p2.x) {
      p2.direction = 1;
    } else {
      p2.direction = -1;
    }
    
    if (p2.attack) {
      p2.attack.elapsed += dt * 1000;
      const total = p2.attack.windup + p2.attack.active + p2.attack.recovery;
      if (p2.attack.elapsed >= total) {
        p2.attack = null;
      }
    }
  } else {
    p2.update(dt, p1);
  }

  applyAttack(p1, p2);
  applyAttack(p2, p1);

  if (p1.health <= 0 || p2.health <= 0 || game.timer <= 0) {
    finishRound();
  }

  updateHud();
}

function draw() {
  ctx.clearRect(0, 0, canvas.width, canvas.height);
  drawArena();

  if (game.gameType === "survival") {
    // Draw all fighters sorted by x so overlap feels physical
    const fighters = [p1, ...survivalEnemies].sort((a, b) => a.x - b.x);
    for (const fighter of fighters) {
      fighter.draw();
    }
  } else {
    // Fighters are drawn in x-order so overlap feels more physical.
    const first = p1.x < p2.x ? p1 : p2;
    const second = first === p1 ? p2 : p1;
    first.draw();
    second.draw();
  }
}

function frame(ts) {
  if (!game.lastTime) {
    game.lastTime = ts;
  }
  const dt = clamp((ts - game.lastTime) / 1000, 0, 0.033);
  game.lastTime = ts;

  update(dt);
  draw();
  justPressed.clear();

  requestAnimationFrame(frame);
}

function normalizeKey(event) {
  return event.key.length === 1 ? event.key.toLowerCase() : event.key.toLowerCase();
}

window.addEventListener("keydown", (event) => {
  const key = normalizeKey(event);
  if (!pressed[key]) {
    justPressed.add(key);
  }
  pressed[key] = true;

  if (["arrowup", "arrowdown", "arrowleft", "arrowright", " "].includes(key)) {
    event.preventDefault();
  }

  if (key === "enter" && (game.mode === "waiting" || game.mode === "waiting-survival")) {
    if (game.mode === "waiting-survival") {
      startSurvival();
    } else {
      startRound();
    }
  }
  
  if (key === "1" && game.mode === "mode-select") {
    game.gameType = "pve";
    game.mode = "waiting";
    const modeSelect = document.getElementById("mode-select");
    const roundAnnounce = document.getElementById("round-announce");
    modeSelect.classList.add("hidden");
    roundAnnounce.classList.remove("hidden");
    overlayTitleEl.textContent = "VS COMPUTER";
    overlaySubtitleEl.textContent = "Press ENTER to start";
  }
  
  if (key === "2" && game.mode === "mode-select") {
    game.gameType = "pvp";
    game.mode = "waiting";
    const modeSelect = document.getElementById("mode-select");
    const roundAnnounce = document.getElementById("round-announce");
    modeSelect.classList.add("hidden");
    roundAnnounce.classList.remove("hidden");
    overlayTitleEl.textContent = "2 PLAYER MODE";
    overlaySubtitleEl.textContent = "Press ENTER to start";
  }

  if (key === "3" && game.mode === "mode-select") {
    game.mode = "waiting-survival";
    document.getElementById("mode-select").classList.add("hidden");
    document.getElementById("round-announce").classList.remove("hidden");
    overlayTitleEl.textContent = "SURVIVAL MODE";
    overlaySubtitleEl.textContent = "Press ENTER to start";
  }

  if (key === "r" && game.mode !== "playing") {
    if (game.mode === "match-over" || game.mode === "waiting-survival") {
      resetMatch();
    } else {
      startRound();
    }
  }
});

window.addEventListener("keyup", (event) => {
  const key = normalizeKey(event);
  pressed[key] = false;
});

function bindTouchControls() {
  const buttons = document.querySelectorAll(".pad-grid button");
  for (const btn of buttons) {
    const key = btn.dataset.key;
    const tap = btn.dataset.tap === "true";

    const down = (event) => {
      event.preventDefault();
      if (!pressed[key]) {
        justPressed.add(key);
      }
      pressed[key] = true;

      if (tap) {
        window.setTimeout(() => {
          pressed[key] = false;
        }, 85);
      }
    };

    const up = (event) => {
      event.preventDefault();
      if (!tap) {
        pressed[key] = false;
      }
    };

    btn.addEventListener("pointerdown", down);
    btn.addEventListener("pointerup", up);
    btn.addEventListener("pointercancel", up);
    btn.addEventListener("pointerleave", up);
  }
}

bindTouchControls();

// Mode selection button handlers
document.getElementById("btn-vs-ai").addEventListener("click", () => {
  game.gameType = "pve";
  game.mode = "waiting";
  const modeSelect = document.getElementById("mode-select");
  const roundAnnounce = document.getElementById("round-announce");
  modeSelect.classList.add("hidden");
  roundAnnounce.classList.remove("hidden");
  overlayTitleEl.textContent = "VS COMPUTER";
  overlaySubtitleEl.textContent = "Press ENTER to start";
});

document.getElementById("btn-vs-player").addEventListener("click", () => {
  game.gameType = "pvp";
  game.mode = "waiting";
  const modeSelect = document.getElementById("mode-select");
  const roundAnnounce = document.getElementById("round-announce");
  modeSelect.classList.add("hidden");
  roundAnnounce.classList.remove("hidden");
  overlayTitleEl.textContent = "2 PLAYER MODE";
  overlaySubtitleEl.textContent = "Press ENTER to start";
});

updateHud();
requestAnimationFrame(frame);

// ── SURVIVAL MODE BUTTON (injected to avoid HTML changes) ─────
(function injectSurvivalButton() {
  const modeSelectEl = document.getElementById("mode-select");
  const btn = document.createElement("button");
  btn.className = "mode-btn";
  btn.innerHTML = 'SURVIVAL <span style="font-size:0.6em">(Press 3)</span>';
  modeSelectEl.appendChild(btn);
  btn.addEventListener("click", () => {
    game.mode = "waiting-survival";
    modeSelectEl.classList.add("hidden");
    document.getElementById("round-announce").classList.remove("hidden");
    overlayTitleEl.textContent = "SURVIVAL MODE";
    overlaySubtitleEl.textContent = "Press ENTER to start";
  });
}());

// ── BACKGROUND MUSIC ──────────────────────────────────────────
const bgMusic = new Audio("background.mp3");
bgMusic.loop = true;
bgMusic.volume = 0.5;

(function showMusicPrompt() {
  const notif = document.createElement("div");
  notif.className = "music-notif";
  notif.innerHTML =
    '<span>\uD83C\uDFB5 Play background music?</span>' +
    '<div class="music-notif-btns">' +
      '<button id="music-yes" class="music-btn music-btn-yes">YES</button>' +
      '<button id="music-no"  class="music-btn music-btn-no" >NO</button>' +
    '</div>';
  document.body.appendChild(notif);

  document.getElementById("music-yes").addEventListener("click", () => {
    bgMusic.play();
    notif.remove();
  });

  document.getElementById("music-no").addEventListener("click", () => {
    notif.remove();
  });
}());