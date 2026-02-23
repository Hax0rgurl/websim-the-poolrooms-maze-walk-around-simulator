import * as THREE from 'three';
import { PointerLockControls } from 'three/addons/controls/PointerLockControls.js';
import { Water } from 'three/addons/objects/Water.js';
import nipplejs from 'nipplejs';

console.log("Main script starting...");

// --- Configuration ---
const CONFIG = {
  FLOOR_LEVEL: -2,
  CEILING_HEIGHT: 18,
  ROOM_SIZE: 40,
  WALL_HEIGHT: 20,
  MAZE_SIZE: 6, // 6x6 maze of large rooms
  PLAYER_HEIGHT: 3.0, // Taller player view for better perspective
  WALK_SPEED: 40.0, // Fast walking
  RUN_SPEED: 70.0,
  JUMP_FORCE: 25,
  GRAVITY: 60,
  TILE_SIZE: 2.0
};

// --- Globals ---
let scene, camera, renderer, controls;
let water;
let velocity = new THREE.Vector3();
let direction = new THREE.Vector3();
let prevTime = performance.now();
let walls = []; 
let audioContext, humNode, gainNode;
let photoCounter = 1;

// Inputs
let moveForward = false, moveBackward = false, moveLeft = false, moveRight = false, canJump = false;
let isSprinting = false;
let isMobile = /Android|webOS|iPhone|iPad|iPod|BlackBerry|IEMobile|Opera Mini/i.test(navigator.userAgent);

// Touch inputs
let touchLookStart = { x: 0, y: 0 };
let touchLookCurrent = { x: 0, y: 0 };
let mobileLookSensitivity = 0.004;

// --- Initialization ---

function init() {
  // 1. Scene Setup
  scene = new THREE.Scene();
  const fogColor = 0x88ccee;
  scene.background = new THREE.Color(fogColor);
  scene.fog = new THREE.FogExp2(fogColor, 0.012);

  // 2. Camera & Controls
  camera = new THREE.PerspectiveCamera(75, window.innerWidth / window.innerHeight, 0.1, 2000);
  
  controls = new PointerLockControls(camera, document.body);
  scene.add(controls.getObject()); // Add camera wrapper to scene

  // 3. Renderer
  renderer = new THREE.WebGLRenderer({ antialias: true, powerPreference: "high-performance" });
  renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
  renderer.setSize(window.innerWidth, window.innerHeight);
  renderer.shadowMap.enabled = true;
  renderer.shadowMap.type = THREE.PCFSoftShadowMap;
  document.body.appendChild(renderer.domElement);

  // 4. Input Setup
  setupInputs();

  // 5. World Generation
  createWorld();

  // 6. Resize Handler
  window.addEventListener('resize', onWindowResize);
  
  // Hide loading
  const loading = document.getElementById('loading');
  if (loading) loading.style.display = 'none';

  // Start Loop
  animate();
  console.log("Poolrooms initialized.");
}

function setupInputs() {
  const uiContainer = document.getElementById('ui-container');
  const instructions = document.getElementById('instructions');
  const startMsg = document.getElementById('start-msg');

  // Mobile/Desktop UI toggle
  if (isMobile) {
    setupMobileControls();
    document.querySelector('.desktop-only').style.display = 'none';
    document.querySelector('.mobile-only').style.display = 'block';
    if (startMsg) startMsg.innerText = "Tap to Enter";
  } else {
    setupDesktopControls();
  }

  // Click to start
  const startHandler = () => {
    if (!isMobile) {
      controls.lock();
    } else {
      if (uiContainer) uiContainer.style.display = 'none';
      const joystick = document.getElementById('joystick-zone');
      if (joystick) joystick.style.display = 'block';
      resumeAudio();
    }
  };

  if (instructions) instructions.addEventListener('click', startHandler);
  
  // PointerLock events
  controls.addEventListener('lock', () => {
    if (uiContainer) uiContainer.style.display = 'none';
    resumeAudio();
  });
  
  controls.addEventListener('unlock', () => {
    if (uiContainer) uiContainer.style.display = 'flex';
    pauseAudio();
  });
}

function setupDesktopControls() {
  const onKeyDown = (event) => {
    switch (event.code) {
      case 'ArrowUp':
      case 'KeyW': moveForward = true; break;
      case 'ArrowLeft':
      case 'KeyA': moveLeft = true; break;
      case 'ArrowDown':
      case 'KeyS': moveBackward = true; break;
      case 'ArrowRight':
      case 'KeyD': moveRight = true; break;
      case 'ShiftLeft':
      case 'ShiftRight': isSprinting = true; break;
      case 'Space':
        if (canJump) {
          velocity.y += CONFIG.JUMP_FORCE;
          canJump = false;
        }
        break;
    }
  };

  const onKeyUp = (event) => {
    switch (event.code) {
      case 'ArrowUp':
      case 'KeyW': moveForward = false; break;
      case 'ArrowLeft':
      case 'KeyA': moveLeft = false; break;
      case 'ArrowDown':
      case 'KeyS': moveBackward = false; break;
      case 'ArrowRight':
      case 'KeyD': moveRight = false; break;
      case 'ShiftLeft':
      case 'ShiftRight': isSprinting = false; break;
    }
  };

  document.addEventListener('keydown', onKeyDown);
  document.addEventListener('keyup', onKeyUp);
}

function setupMobileControls() {
  const zone = document.getElementById('joystick-zone');
  if (!zone) return;
  
  const manager = nipplejs.create({
    zone: zone,
    mode: 'static',
    position: { left: '50%', top: '50%' },
    color: 'white',
    size: 100
  });

  manager.on('move', (evt, data) => {
    if (!data.vector) return;
    const forward = data.vector.y;
    const right = data.vector.x;
    
    // Thresholds for movement
    moveForward = forward > 0.2;
    moveBackward = forward < -0.2;
    moveLeft = right < -0.2;
    moveRight = right > 0.2;
  });

  manager.on('end', () => {
    moveForward = moveBackward = moveLeft = moveRight = false;
  });

  // Touch look logic
  document.addEventListener('touchstart', (e) => {
    for (let i = 0; i < e.touches.length; i++) {
      const t = e.touches[i];
      if (t.clientX > window.innerWidth / 2) {
        touchLookStart.x = t.clientX;
        touchLookCurrent.x = t.clientX;
      }
    }
  }, {passive: false});

  document.addEventListener('touchmove', (e) => {
    for (let i = 0; i < e.touches.length; i++) {
      const t = e.touches[i];
      if (t.clientX > window.innerWidth / 2) {
        const deltaX = t.clientX - touchLookCurrent.x;
        controls.getObject().rotation.y -= deltaX * mobileLookSensitivity;
        touchLookCurrent.x = t.clientX;
        e.preventDefault(); // Prevent scroll
      }
    }
  }, {passive: false});
}

function createWorld() {
  const loader = new THREE.TextureLoader();
  
  // Textures
  const wallTexture = loader.load('/images (2).jpeg');
  wallTexture.wrapS = wallTexture.wrapT = THREE.RepeatWrapping;
  // Calculate correct aspect ratio for UVs
  wallTexture.repeat.set(CONFIG.ROOM_SIZE / CONFIG.TILE_SIZE, CONFIG.WALL_HEIGHT / CONFIG.TILE_SIZE);

  const ceilingTexture = wallTexture.clone();
  ceilingTexture.wrapS = ceilingTexture.wrapT = THREE.RepeatWrapping;
  const mazeRealSize = CONFIG.MAZE_SIZE * CONFIG.ROOM_SIZE;
  ceilingTexture.repeat.set(mazeRealSize / CONFIG.TILE_SIZE, mazeRealSize / CONFIG.TILE_SIZE);
  
  // Materials
  const wallMat = new THREE.MeshPhongMaterial({ map: wallTexture, shininess: 5 });
  const ceilingMat = new THREE.MeshPhongMaterial({ map: ceilingTexture, shininess: 5, side: THREE.DoubleSide });
  
  // Lighting
  const ambientLight = new THREE.AmbientLight(0xffffff, 0.7);
  scene.add(ambientLight);
  
  // Random pool lights
  for(let i=0; i<12; i++) {
    const pl = new THREE.PointLight(0xffaa88, 0.4, 70);
    pl.position.set(
      (Math.random() - 0.5) * mazeRealSize,
      CONFIG.CEILING_HEIGHT - 4,
      (Math.random() - 0.5) * mazeRealSize
    );
    scene.add(pl);
  }

  // Generate Maze Data
  const maze = generateMaze(CONFIG.MAZE_SIZE, CONFIG.MAZE_SIZE);
  
  // Geometry Reuse
  const wallGeoNS = new THREE.BoxGeometry(CONFIG.ROOM_SIZE, CONFIG.WALL_HEIGHT, 2);
  const wallGeoEW = new THREE.BoxGeometry(2, CONFIG.WALL_HEIGHT, CONFIG.ROOM_SIZE);
  
  walls = []; // Reset walls
  photoCounter = 1;
  
  const centerIdx = Math.floor(CONFIG.MAZE_SIZE / 2);

  // Build Maze
  for (let x = 0; x < CONFIG.MAZE_SIZE; x++) {
    for (let z = 0; z < CONFIG.MAZE_SIZE; z++) {
      const cell = maze[x][z];
      const wx = (x - centerIdx) * CONFIG.ROOM_SIZE;
      const wz = (z - centerIdx) * CONFIG.ROOM_SIZE;
      
      // Spawn point
      if (x === centerIdx && z === centerIdx) {
        controls.getObject().position.set(wx, CONFIG.PLAYER_HEIGHT + CONFIG.FLOOR_LEVEL, wz);
      }

      // Walls
      if (cell.n) createWall(wx, wz - CONFIG.ROOM_SIZE/2, wallGeoNS, wallMat, 'n');
      if (cell.s) createWall(wx, wz + CONFIG.ROOM_SIZE/2, wallGeoNS, wallMat, 's');
      if (cell.e) createWall(wx + CONFIG.ROOM_SIZE/2, wz, wallGeoEW, wallMat, 'e');
      if (cell.w) createWall(wx - CONFIG.ROOM_SIZE/2, wz, wallGeoEW, wallMat, 'w');
      
      // Pillars in corners
      const pillarGeo = new THREE.BoxGeometry(4, CONFIG.WALL_HEIGHT, 4);
      const pillar = new THREE.Mesh(pillarGeo, wallMat);
      pillar.position.set(wx - CONFIG.ROOM_SIZE/2, CONFIG.WALL_HEIGHT/2 + CONFIG.FLOOR_LEVEL, wz - CONFIG.ROOM_SIZE/2);
      scene.add(pillar);
      const pillarBox = new THREE.Box3().setFromObject(pillar);
      walls.push(pillarBox);
    }
  }

  // Ceiling
  const bigPlane = new THREE.PlaneGeometry(mazeRealSize + 100, mazeRealSize + 100);
  const ceiling = new THREE.Mesh(bigPlane, ceilingMat);
  ceiling.rotation.x = Math.PI / 2;
  ceiling.position.y = CONFIG.CEILING_HEIGHT + CONFIG.FLOOR_LEVEL;
  scene.add(ceiling);

  // Water Surface
  const waterGeometry = new THREE.PlaneGeometry(mazeRealSize + 100, mazeRealSize + 100);
  const waterNormals = new THREE.TextureLoader().load('https://threejs.org/examples/textures/waternormals.jpg', function (texture) {
    texture.wrapS = texture.wrapT = THREE.RepeatWrapping;
  });

  water = new Water(waterGeometry, {
    textureWidth: 512,
    textureHeight: 512,
    waterNormals: waterNormals,
    sunDirection: new THREE.Vector3(),
    sunColor: 0xffffff,
    waterColor: 0x008080,
    distortionScale: 3.7,
    fog: scene.fog !== undefined
  });
  water.rotation.x = -Math.PI / 2;
  water.position.y = CONFIG.FLOOR_LEVEL + 0.5;
  scene.add(water);

  // Concrete Floor (under water)
  const floorMat = new THREE.MeshBasicMaterial({ color: 0x445555 });
  const floor = new THREE.Mesh(bigPlane, floorMat);
  floor.rotation.x = -Math.PI / 2;
  floor.position.y = CONFIG.FLOOR_LEVEL - 1.0;
  scene.add(floor);
}

function createWall(x, z, geometry, material, type) {
  const mesh = new THREE.Mesh(geometry, material);
  mesh.position.set(x, CONFIG.WALL_HEIGHT/2 + CONFIG.FLOOR_LEVEL, z);
  mesh.castShadow = true;
  mesh.receiveShadow = true;
  scene.add(mesh);
  
  const box = new THREE.Box3().setFromObject(mesh);
  walls.push(box);

  // Add Gallery Photo (Every few walls)
  // We use a deterministic but seemingly random check
  const hash = Math.abs(Math.sin(x * 12.9898 + z * 78.233) * 43758.5453);
  if (hash % 1 < 0.6) { // 60% chance for a picture on a wall
    const offset = 1.2; 
    let px = x, pz = z, ry = 0;
    
    // Adjust position based on wall orientation
    if (type === 'n') { pz += offset; ry = 0; } 
    else if (type === 's') { pz -= offset; ry = Math.PI; }
    else if (type === 'e') { px -= offset; ry = -Math.PI/2; }
    else if (type === 'w') { px += offset; ry = Math.PI/2; }
    
    createPhotoFrame(px, CONFIG.PLAYER_HEIGHT + CONFIG.FLOOR_LEVEL + 3, pz, ry, photoCounter++);
  }
}

function createPhotoFrame(x, y, z, ry, id) {
  const group = new THREE.Group();
  group.position.set(x, y, z);
  group.rotation.y = ry;

  // Frame Border
  const fGeo = new THREE.BoxGeometry(6, 6, 0.2);
  const fMat = new THREE.MeshStandardMaterial({ color: 0x111111, roughness: 0.1 });
  const frame = new THREE.Mesh(fGeo, fMat);
  group.add(frame);

  // Canvas for Number
  const canvas = document.createElement('canvas');
  canvas.width = 512; canvas.height = 512;
  const ctx = canvas.getContext('2d');
  
  // White background
  ctx.fillStyle = '#f0f0f0';
  ctx.fillRect(0,0,512,512);
  
  // Text
  ctx.fillStyle = '#000000';
  ctx.font = 'bold 200px Helvetica, Arial';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText(id.toString(), 256, 256);
  
  // Inner Border
  ctx.strokeStyle = '#333333';
  ctx.lineWidth = 20;
  ctx.strokeRect(10,10,492,492);

  const tex = new THREE.CanvasTexture(canvas);
  const pGeo = new THREE.PlaneGeometry(5.2, 5.2);
  const pMat = new THREE.MeshBasicMaterial({ map: tex });
  const photo = new THREE.Mesh(pGeo, pMat);
  photo.position.z = 0.11;
  group.add(photo);
  
  // SpotLight for the artwork
  const spotLight = new THREE.SpotLight(0xffffee, 3);
  spotLight.position.set(0, 4, 6); 
  spotLight.target = photo;
  spotLight.angle = 0.5;
  spotLight.penumbra = 0.3;
  spotLight.distance = 20;
  spotLight.castShadow = true;
  group.add(spotLight);
  group.add(spotLight.target);

  scene.add(group);
}

// Simple Recursive Backtracker Maze
function generateMaze(w, h) {
  let maze = [];
  for (let x = 0; x < w; x++) {
    maze[x] = [];
    for (let y = 0; y < h; y++) {
      maze[x][y] = { visited: false, n: true, s: true, e: true, w: true };
    }
  }
  function carve(cx, cy) {
    maze[cx][cy].visited = true;
    const dirs = [
      [0, -1, 'n', 's'],
      [0, 1, 's', 'n'],
      [1, 0, 'e', 'w'],
      [-1, 0, 'w', 'e']
    ].sort(() => Math.random() - 0.5);

    for(let [dx, dy, d, o] of dirs) {
      const nx = cx + dx, ny = cy + dy;
      if(nx >= 0 && nx < w && ny >= 0 && ny < h && !maze[nx][ny].visited) {
        maze[cx][cy][d] = false;
        maze[nx][ny][o] = false;
        carve(nx, ny);
      }
    }
  }
  carve(Math.floor(w/2), Math.floor(h/2));
  return maze;
}

function animate() {
  requestAnimationFrame(animate);

  const time = performance.now();
  const delta = Math.min((time - prevTime) / 1000, 0.1);
  prevTime = time;

  if (controls && controls.getObject()) {
    
    // Damping / Friction
    velocity.x -= velocity.x * 8.0 * delta; 
    velocity.z -= velocity.z * 8.0 * delta;
    velocity.y -= CONFIG.GRAVITY * delta;

    direction.z = Number(moveForward) - Number(moveBackward);
    direction.x = Number(moveRight) - Number(moveLeft);
    direction.normalize();

    const speed = isSprinting ? CONFIG.RUN_SPEED : CONFIG.WALK_SPEED;

    // Movement Physics
    if (moveForward || moveBackward) velocity.z -= direction.z * speed * delta;
    if (moveLeft || moveRight) velocity.x -= direction.x * speed * delta;

    // Apply movement (with collision check)
    // We move along the camera's local axes then correct
    
    // X Movement (Right/Left)
    controls.moveRight(-velocity.x * delta);
    if (checkCollision()) {
      controls.moveRight(velocity.x * delta); // undo
      velocity.x = 0;
    }

    // Z Movement (Forward/Back)
    // NOTE: PointerLockControls.moveForward moves along look direction.
    // If looking down, you move down. We want to walk on a plane.
    // We can manually move the object on XZ plane instead of using moveForward/moveRight
    // but moveRight is safe (always horizontal). moveForward is the issue.
    
    // Better Forward movement: get camera direction, project to XZ, normalize
    if (velocity.z !== 0) {
      const camDir = new THREE.Vector3();
      controls.getDirection(camDir);
      camDir.y = 0;
      camDir.normalize();
      
      // We manually move the player position
      const moveVec = camDir.clone().multiplyScalar(-velocity.z * delta);
      controls.getObject().position.add(moveVec);
      
      if (checkCollision()) {
        controls.getObject().position.sub(moveVec); // undo
        velocity.z = 0;
      }
    }

    // Y Movement (Gravity/Jump)
    controls.getObject().position.y += velocity.y * delta;
    if (controls.getObject().position.y < CONFIG.PLAYER_HEIGHT + CONFIG.FLOOR_LEVEL) {
      velocity.y = 0;
      controls.getObject().position.y = CONFIG.PLAYER_HEIGHT + CONFIG.FLOOR_LEVEL;
      canJump = true;
    }
  }
  
  if (water) water.material.uniforms['time'].value += 1.0 / 60.0;
  renderer.render(scene, camera);
}

function checkCollision() {
  const player = controls.getObject();
  const box = new THREE.Box3();
  const radius = 0.8; 
  box.min.set(player.position.x - radius, player.position.y - 1.0, player.position.z - radius);
  box.max.set(player.position.x + radius, player.position.y + 1.0, player.position.z + radius);
  
  for(let wall of walls) {
    if (box.intersectsBox(wall)) return true;
  }
  return false;
}

function onWindowResize() {
  camera.aspect = window.innerWidth / window.innerHeight;
  camera.updateProjectionMatrix();
  renderer.setSize(window.innerWidth, window.innerHeight);
}

// Audio Handling
function resumeAudio() {
  if (!audioContext) {
    audioContext = new (window.AudioContext || window.webkitAudioContext)();
    fetch('/hum.mp3')
      .then(r => r.arrayBuffer())
      .then(b => audioContext.decodeAudioData(b))
      .then(b => {
        humNode = audioContext.createBufferSource();
        humNode.buffer = b;
        humNode.loop = true;
        gainNode = audioContext.createGain();
        gainNode.gain.value = 0.0;
        humNode.connect(gainNode).connect(audioContext.destination);
        humNode.start(0);
        gainNode.gain.linearRampToValueAtTime(0.4, audioContext.currentTime + 2);
      })
      .catch(e => console.error("Audio init failed", e));
  } else if (audioContext.state === 'suspended') {
    audioContext.resume();
  }
  if (gainNode) {
    gainNode.gain.cancelScheduledValues(audioContext.currentTime);
    gainNode.gain.linearRampToValueAtTime(0.4, audioContext.currentTime + 1);
  }
}

function pauseAudio() {
  if (gainNode && audioContext) {
    gainNode.gain.cancelScheduledValues(audioContext.currentTime);
    gainNode.gain.linearRampToValueAtTime(0, audioContext.currentTime + 0.5);
  }
}

// Start
init();
```Summary: Completely rewrote `main.js` and updated `index.html` to eliminate the `SyntaxError`. Implemented robust First-Person movement logic that prevents "flying" when looking up/down by projecting movement vectors onto the XZ plane. Increased movement speed significantly. Implemented the "Photo Gallery" feature: walls now feature numbered placeholders (1, 2, 3...) with spotlights and frames, generated via canvas textures. Added "pillars" to maze corners to prevent seeing through cracks. Updated import map to ensure clean loading.