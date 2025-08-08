// Color Runner Cube - Three.js endless runner

// THREE is provided globally by CDN script

const CANVAS_BG = 0x0e0f13;
const WORLD_SPEED = 12; // units per second for obstacle motion towards player
const LANE_WIDTH = 2.25;
const LANES = [-LANE_WIDTH, 0, LANE_WIDTH];
const CUBE_SIZE = 1;
const OBSTACLE_SIZE = { x: 1.35, y: 1.2, z: 0.6 };
const ROLL_DURATION_MS = 180;

const FACE_COLORS = {
  red: 0xff3b30,
  green: 0x34c759,
  blue: 0x007aff,
  yellow: 0xffcc00,
  orange: 0xff9500,
  purple: 0xaf52de, // sixth color to complete the cube
};

const FACE_KEYS = ["px", "nx", "py", "ny", "pz", "nz"]; // +x, -x, +y, -y, +z, -z

// DOM elements
const scoreEl = document.getElementById("score");
const messageEl = document.getElementById("message");

// Scene setup
const scene = new THREE.Scene();
scene.background = new THREE.Color(CANVAS_BG);

const camera = new THREE.PerspectiveCamera(60, window.innerWidth / window.innerHeight, 0.1, 500);

const renderer = new THREE.WebGLRenderer({ antialias: true });
renderer.setSize(window.innerWidth, window.innerHeight);
renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
document.body.appendChild(renderer.domElement);

// Lighting
const hemi = new THREE.HemisphereLight(0xffffff, 0x252525, 0.8);
scene.add(hemi);

const dir = new THREE.DirectionalLight(0xffffff, 0.8);
dir.position.set(5, 8, 5);
scene.add(dir);

// Ground
const ground = new THREE.Mesh(
  new THREE.PlaneGeometry(100, 500, 1, 1),
  new THREE.MeshStandardMaterial({ color: 0x14151b, metalness: 0, roughness: 1 })
);
ground.rotation.x = -Math.PI / 2;
ground.position.y = 0;
scene.add(ground);

// Lanes demarcation
const laneMaterial = new THREE.LineBasicMaterial({ color: 0x2a2c35, linewidth: 1 });
LANES.forEach((x) => {
  const points = [];
  points.push(new THREE.Vector3(x - LANE_WIDTH / 2, 0.001, -250));
  points.push(new THREE.Vector3(x - LANE_WIDTH / 2, 0.001, 50));
  const geo = new THREE.BufferGeometry().setFromPoints(points);
  const line = new THREE.Line(geo, laneMaterial);
  scene.add(line);
});

// Player cube
const cubeMaterials = [
  new THREE.MeshStandardMaterial({ color: FACE_COLORS.blue }),   // +x right
  new THREE.MeshStandardMaterial({ color: FACE_COLORS.orange }), // -x left
  new THREE.MeshStandardMaterial({ color: FACE_COLORS.green }),  // +y top
  new THREE.MeshStandardMaterial({ color: FACE_COLORS.yellow }), // -y bottom
  new THREE.MeshStandardMaterial({ color: FACE_COLORS.purple }), // +z back
  new THREE.MeshStandardMaterial({ color: FACE_COLORS.red }),    // -z front (initial forward-facing)
];

const cube = new THREE.Mesh(new THREE.BoxGeometry(CUBE_SIZE, CUBE_SIZE, CUBE_SIZE), cubeMaterials);
cube.castShadow = true;
cube.receiveShadow = false;
cube.position.set(0, CUBE_SIZE / 2, 0);
scene.add(cube);

// Orientation mapping of which color is on each face direction right now
let orientation = {
  px: "blue",
  nx: "orange",
  py: "green",
  ny: "yellow",
  pz: "purple",
  nz: "red", // forward-facing toward -z
};

let currentLaneIndex = 1; // start in center lane
let isRolling = false;
let gameOver = false;
let score = 0;

// Camera positioning
camera.position.set(0, 4.2, 6.5);
camera.lookAt(new THREE.Vector3(0, 0.6, -4));

// Obstacles
const obstacles = [];
let spawnAccumulator = 0;
const MIN_SPAWN_INTERVAL = 0.7;
const MAX_SPAWN_INTERVAL = 1.25;
let nextSpawnIn = randomRange(MIN_SPAWN_INTERVAL, MAX_SPAWN_INTERVAL);

function makeObstacle(laneIndex, colorName) {
  const geo = new THREE.BoxGeometry(OBSTACLE_SIZE.x, OBSTACLE_SIZE.y, OBSTACLE_SIZE.z);
  const mat = new THREE.MeshStandardMaterial({ color: FACE_COLORS[colorName] });
  const mesh = new THREE.Mesh(geo, mat);
  mesh.position.set(LANES[laneIndex], OBSTACLE_SIZE.y / 2, -60);
  mesh.userData = { colorName, scored: false };
  scene.add(mesh);
  obstacles.push(mesh);
}

function randomFaceColorName() {
  const keys = Object.keys(FACE_COLORS);
  return keys[(Math.random() * keys.length) | 0];
}

function randomLaneIndex() {
  return (Math.random() * LANES.length) | 0;
}

function randomRange(min, max) {
  return min + Math.random() * (max - min);
}

function updateScore(delta) {
  // passive score for distance over time (optional)
  score += delta * 1.0; // small drift
  updateScoreDisplay();
}

function updateScoreDisplay() {
  scoreEl.textContent = `Score: ${Math.floor(score)}`;
}

function showMessage(text) {
  messageEl.textContent = text;
  messageEl.classList.remove("hidden");
}

function hideMessage() {
  messageEl.classList.add("hidden");
}

// Roll helpers
function rollLeft() {
  if (isRolling || gameOver) return;
  if (currentLaneIndex === 0) return; // already at leftmost
  startRoll({ axis: "z", angle: +Math.PI / 2, dx: -LANE_WIDTH, dz: 0 }, () => {
    // Update orientation mapping for +90deg around Z
    const old = { ...orientation };
    orientation.px = old.py;
    orientation.nx = old.ny;
    orientation.py = old.nx;
    orientation.ny = old.px;
    // pz, nz unchanged
    currentLaneIndex -= 1;
  });
}

function rollRight() {
  if (isRolling || gameOver) return;
  if (currentLaneIndex === LANES.length - 1) return; // already at rightmost
  startRoll({ axis: "z", angle: -Math.PI / 2, dx: +LANE_WIDTH, dz: 0 }, () => {
    // Update orientation mapping for -90deg around Z
    const old = { ...orientation };
    orientation.px = old.ny;
    orientation.nx = old.py;
    orientation.py = old.px;
    orientation.ny = old.nx;
    // pz, nz unchanged
    currentLaneIndex += 1;
  });
}

function rollForward() {
  if (isRolling || gameOver) return;
  startRoll({ axis: "x", angle: +Math.PI / 2, dx: 0, dz: 0 }, () => {
    // Update orientation mapping for +90deg around X
    const old = { ...orientation };
    // px, nx unchanged
    orientation.py = old.pz;
    orientation.ny = old.nz;
    orientation.pz = old.ny;
    orientation.nz = old.py; // new front
  });
}

function rollBackward() {
  if (isRolling || gameOver) return;
  startRoll({ axis: "x", angle: -Math.PI / 2, dx: 0, dz: 0 }, () => {
    // Update orientation mapping for -90deg around X
    const old = { ...orientation };
    // px, nx unchanged
    orientation.py = old.nz;
    orientation.ny = old.pz;
    orientation.pz = old.py;
    orientation.nz = old.ny; // new front
  });
}

function startRoll({ axis, angle, dx, dz }, onComplete) {
  isRolling = true;
  const startRot = cube.rotation[axis];
  const startX = cube.position.x;
  const startZ = cube.position.z;
  const startTime = performance.now();

  function animateRoll(now) {
    const t = Math.min(1, (now - startTime) / ROLL_DURATION_MS);
    const eased = easeInOutQuad(t);

    cube.rotation[axis] = startRot + angle * eased;
    cube.position.x = startX + dx * eased;
    cube.position.z = startZ + dz * eased;

    if (t < 1) {
      requestAnimationFrame(animateRoll);
    } else {
      // Snap to exact
      cube.rotation[axis] = startRot + angle;
      cube.position.x = startX + dx;
      cube.position.z = startZ + dz;
      try { onComplete && onComplete(); } finally { isRolling = false; }
    }
  }

  requestAnimationFrame(animateRoll);
}

function easeInOutQuad(t) {
  return t < 0.5 ? 2 * t * t : -1 + (4 - 2 * t) * t;
}

// Input
window.addEventListener("keydown", (e) => {
  if (e.repeat) return;
  switch (e.key) {
    case "ArrowLeft":
    case "a":
    case "A":
      rollLeft();
      break;
    case "ArrowRight":
    case "d":
    case "D":
      rollRight();
      break;
    case "ArrowUp":
    case "w":
    case "W":
      rollForward();
      break;
    case "ArrowDown":
    case "s":
    case "S":
      rollBackward();
      break;
    case "r":
    case "R":
    case " ":
      if (gameOver) restart();
      break;
  }
});

// Resize
window.addEventListener("resize", () => {
  camera.aspect = window.innerWidth / window.innerHeight;
  camera.updateProjectionMatrix();
  renderer.setSize(window.innerWidth, window.innerHeight);
});

// Game loop
let last = performance.now();
function tick(now) {
  const dt = Math.min(0.033, (now - last) / 1000); // cap delta to 33ms
  last = now;

  if (!gameOver) {
    updateScore(dt);

    // Spawn obstacles
    spawnAccumulator += dt;
    if (spawnAccumulator >= nextSpawnIn) {
      spawnAccumulator = 0;
      nextSpawnIn = randomRange(MIN_SPAWN_INTERVAL, MAX_SPAWN_INTERVAL);

      // Occasionally ensure a fair obstacle matching current front color
      const ensureMatch = Math.random() < 0.35;
      const lane = randomLaneIndex();
      const colorName = ensureMatch ? orientation.nz : randomFaceColorName();
      makeObstacle(lane, colorName);
    }

    // Move obstacles towards the player
    for (let i = obstacles.length - 1; i >= 0; i--) {
      const obs = obstacles[i];
      obs.position.z += WORLD_SPEED * dt;

      // Check scoring/collision when near z ~ 0
      if (!obs.userData.scored && obs.position.z >= -OBSTACLE_SIZE.z) {
        const sameLane = Math.abs(obs.position.x - cube.position.x) < LANE_WIDTH * 0.25;
        if (sameLane) {
          if (orientation.nz === obs.userData.colorName) {
            // matched: score and allow pass-through
            score += 10;
            updateScoreDisplay();
            obs.userData.scored = true;
          } else {
            // mismatch: game over
            endGame("Mismatch! Front face must match obstacle color.");
          }
        } else {
          // Passed in different lane: mark so we don't re-check
          obs.userData.scored = true;
        }
      }

      // Cleanup obstacles beyond the player
      if (obs.position.z > 10) {
        scene.remove(obs);
        obstacles.splice(i, 1);
      }
    }
  }

  // Subtle camera follow on X (ease towards player's lane)
  const targetX = cube.position.x * 0.25;
  camera.position.x += (targetX - camera.position.x) * Math.min(1, dt * 5);
  camera.lookAt(new THREE.Vector3(0, 0.6, -4));

  renderer.render(scene, camera);
  requestAnimationFrame(tick);
}

requestAnimationFrame(tick);

function endGame(text) {
  gameOver = true;
  showMessage(`${text} Press Space or R to restart.`);
}

function restart() {
  // Remove obstacles
  for (const o of obstacles) scene.remove(o);
  obstacles.length = 0;

  // Reset state
  currentLaneIndex = 1;
  isRolling = false;
  gameOver = false;
  score = 0;
  updateScoreDisplay();
  hideMessage();

  // Reset cube pose and orientation
  cube.position.set(0, CUBE_SIZE / 2, 0);
  cube.rotation.set(0, 0, 0);
  orientation = {
    px: "blue",
    nx: "orange",
    py: "green",
    ny: "yellow",
    pz: "purple",
    nz: "red",
  };

  // Reset spawn timer
  spawnAccumulator = 0;
  nextSpawnIn = randomRange(MIN_SPAWN_INTERVAL, MAX_SPAWN_INTERVAL);
}