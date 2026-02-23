import * as THREE from 'three';
import { PointerLockControls } from 'three/addons/controls/PointerLockControls.js';
import nipplejs from 'nipplejs';

// --- Configuration ---
const CONFIG = {
  ROOM_SIZE: 40,
  WALL_HEIGHT: 18,
  MAZE_SIZE: 6,
  PLAYER_HEIGHT: 4,
  WALK_SPEED: 150.0, // Significantly faster
  RUN_SPEED: 300.0,  // Very fast run
  GRAVITY: 300.0,    // Higher gravity for snappy jumps
  JUMP_FORCE: 80.0,
  TILE_SCALE: 0.1,
  FOV: 85
};

// --- State ---
let scene, camera, renderer, controls;
// Movement flags
let moveForward = false, moveBackward = false, moveLeft = false, moveRight = false, canJump = false;
let isSprinting = false;

let prevTime = performance.now();
// We use a simplified velocity model for X/Z to be responsive
let velocityY = 0; 
let walls = [];
let audioCtx;

// Detect Mobile
const isMobile = ('ontouchstart' in window) || (navigator.maxTouchPoints > 0);

// --- Initialization ---
function init() {
  // Scene Setup
  scene = new THREE.Scene();
  scene.background = new THREE.Color(0x88ddee); // Brighter poolroom blue
  scene.fog = new THREE.FogExp2(0x88ddee, 0.015);

  camera = new THREE.PerspectiveCamera(CONFIG.FOV, window.innerWidth / window.innerHeight, 0.1, 1000);
  
  // Renderer
  renderer = new THREE.WebGLRenderer({ antialias: true });
  renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
  renderer.setSize(window.innerWidth, window.innerHeight);
  renderer.shadowMap.enabled = true;
  document.body.appendChild(renderer.domElement);

  // Controls
  controls = new PointerLockControls(camera, document.body);
  
  // Inputs
  setupInputs();
  
  // World Generation
  createWorld();

  // Resize Handler
  window.addEventListener('resize', onWindowResize);

  // Start Loop
  animate();
}

function setupInputs() {
  const ui = document.getElementById('ui');
  const dControls = document.getElementById('desktop-controls');
  const mControls = document.getElementById('mobile-controls');
  const joystickZone = document.getElementById('joystick-zone');

  if (isMobile) {
    dControls.style.display = 'none';
    mControls.style.display = 'block';
    joystickZone.style.display = 'block';
    
    // Joystick
    try {
        const manager = nipplejs.create({
            zone: joystickZone,
            mode: 'static',
            position: { left: '50%', top: '50%' },
            color: 'white',
            size: 100
        });
        
        manager.on('move', (evt, data) => {
            if (data.vector) {
                // Map vector directly to boolean flags for consistency
                moveForward = data.vector.y > 0.3;
                moveBackward = data.vector.y < -0.3;
                moveRight = data.vector.x > 0.3;
                moveLeft = data.vector.x < -0.3;
            }
        });
        manager.on('end', () => {
            moveForward = moveBackward = moveLeft = moveRight = false;
        });
    } catch(e) {
        console.error("Joystick error:", e);
    }

    // Touch Look
    let lastX = 0;
    document.addEventListener('touchstart', (e) => {
      // Use right half of screen for looking
      if (e.touches[0].clientX > window.innerWidth / 3) {
        lastX = e.touches[0].clientX;
      }
    }, {passive: false});
    
    document.addEventListener('touchmove', (e) => {
      if (e.touches[0].clientX > window.innerWidth / 3) {
        const delta = e.touches[0].clientX - lastX;
        controls.getObject().rotation.y -= delta * 0.006;
        lastX = e.touches[0].clientX;
      }
    }, {passive: false});
    
    ui.addEventListener('click', () => {
      ui.style.display = 'none';
      startAudio();
    });

  } else {
    // Desktop
    ui.addEventListener('click', () => {
      controls.lock();
      startAudio();
    });
    
    controls.addEventListener('lock', () => { ui.style.display = 'none'; });
    controls.addEventListener('unlock', () => { ui.style.display = 'flex'; });

    const onKey = (code, pressed) => {
      switch(code) {
        case 'KeyW': case 'ArrowUp': moveForward = pressed; break;
        case 'KeyS': case 'ArrowDown': moveBackward = pressed; break;
        case 'KeyA': case 'ArrowLeft': moveLeft = pressed; break;
        case 'KeyD': case 'ArrowRight': moveRight = pressed; break;
        case 'Space': if (pressed && canJump) { velocityY = CONFIG.JUMP_FORCE; canJump = false; } break;
        case 'ShiftLeft': case 'ShiftRight': isSprinting = pressed; break;
      }
    };
    
    document.addEventListener('keydown', (e) => onKey(e.code, true));
    document.addEventListener('keyup', (e) => onKey(e.code, false));
  }
}

function startAudio() {
  if (audioCtx) return;
  try {
      audioCtx = new (window.AudioContext || window.webkitAudioContext)();
      
      // Load Hum
      fetch('/hum.mp3')
        .then(r => r.arrayBuffer())
        .then(b => audioCtx.decodeAudioData(b))
        .then(buffer => {
          const src = audioCtx.createBufferSource();
          src.buffer = buffer;
          src.loop = true;
          const gain = audioCtx.createGain();
          gain.gain.value = 0.3;
          src.connect(gain);
          gain.connect(audioCtx.destination);
          src.start(0);
        })
        .catch(e => console.log('Audio load failed (non-fatal)', e));
  } catch(e) {
      console.warn("Audio Context failed", e);
  }
}

// --- World Generation ---
function createWorld() {
  const texLoader = new THREE.TextureLoader();
  const tileTex = texLoader.load('/images (2).jpeg');
  tileTex.wrapS = THREE.RepeatWrapping;
  tileTex.wrapT = THREE.RepeatWrapping;
  tileTex.colorSpace = THREE.SRGBColorSpace;
  tileTex.repeat.set(4, 4);

  // Materials
  const wallMat = new THREE.MeshStandardMaterial({ map: tileTex, roughness: 0.2, metalness: 0.1 });
  const floorMat = new THREE.MeshStandardMaterial({ map: tileTex, roughness: 0.2, metalness: 0.1 });
  const waterMat = new THREE.MeshPhysicalMaterial({ 
      color: 0x55eeee, 
      transmission: 0.9, 
      opacity: 1, 
      roughness: 0.05,
      ior: 1.33
  });

  // Lighting
  const ambient = new THREE.AmbientLight(0xffffff, 0.8);
  scene.add(ambient);
  
  const hemi = new THREE.HemisphereLight(0xffffff, 0x88ccff, 0.3);
  scene.add(hemi);

  // Maze Data
  const maze = generateMaze(CONFIG.MAZE_SIZE, CONFIG.MAZE_SIZE);
  const offset = (CONFIG.MAZE_SIZE * CONFIG.ROOM_SIZE) / 2;

  // Build Maze
  let photoIndex = 1;
  
  for (let x = 0; x < CONFIG.MAZE_SIZE; x++) {
    for (let z = 0; z < CONFIG.MAZE_SIZE; z++) {
      const cx = x * CONFIG.ROOM_SIZE - offset;
      const cz = z * CONFIG.ROOM_SIZE - offset;
      const cell = maze[x][z];

      // Floor
      const floor = new THREE.Mesh(new THREE.PlaneGeometry(CONFIG.ROOM_SIZE, CONFIG.ROOM_SIZE), floorMat);
      floor.rotation.x = -Math.PI / 2;
      floor.position.set(cx, -2, cz);
      floor.material = floorMat.clone();
      floor.material.map = tileTex.clone();
      floor.material.map.repeat.set(CONFIG.ROOM_SIZE * CONFIG.TILE_SCALE, CONFIG.ROOM_SIZE * CONFIG.TILE_SCALE);
      scene.add(floor);

      // Water
      const water = new THREE.Mesh(new THREE.PlaneGeometry(CONFIG.ROOM_SIZE, CONFIG.ROOM_SIZE), waterMat);
      water.rotation.x = -Math.PI / 2;
      water.position.set(cx, -1.5, cz); 
      scene.add(water);

      // Ceiling Light
      const light = new THREE.PointLight(0xffffee, 0.6, 50, 1.5);
      light.position.set(cx, CONFIG.WALL_HEIGHT - 4, cz);
      scene.add(light);

      // Walls
      const wallGeoV = new THREE.BoxGeometry(2, CONFIG.WALL_HEIGHT, CONFIG.ROOM_SIZE); 
      const wallGeoH = new THREE.BoxGeometry(CONFIG.ROOM_SIZE, CONFIG.WALL_HEIGHT, 2); 

      // Texture repetition for walls
      const wMat = wallMat.clone();
      wMat.map = tileTex.clone();
      wMat.map.repeat.set(CONFIG.ROOM_SIZE * CONFIG.TILE_SCALE, CONFIG.WALL_HEIGHT * CONFIG.TILE_SCALE);

      if (cell.n) createWall(cx, cz - CONFIG.ROOM_SIZE/2, wallGeoH, wMat, 'n', photoIndex++);
      if (cell.s) createWall(cx, cz + CONFIG.ROOM_SIZE/2, wallGeoH, wMat, 's', photoIndex++);
      if (cell.e) createWall(cx + CONFIG.ROOM_SIZE/2, cz, wallGeoV, wMat, 'e', photoIndex++);
      if (cell.w) createWall(cx - CONFIG.ROOM_SIZE/2, cz, wallGeoV, wMat, 'w', photoIndex++);
      
      // Pillars
      const pillar = new THREE.Mesh(new THREE.BoxGeometry(4, CONFIG.WALL_HEIGHT, 4), wMat);
      pillar.position.set(cx - CONFIG.ROOM_SIZE/2, CONFIG.WALL_HEIGHT/2 - 2, cz - CONFIG.ROOM_SIZE/2);
      scene.add(pillar);
      walls.push(new THREE.Box3().setFromObject(pillar));
    }
  }

  // Ceiling
  const ceil = new THREE.Mesh(new THREE.PlaneGeometry(1000, 1000), floorMat);
  ceil.rotation.x = Math.PI / 2;
  ceil.position.y = CONFIG.WALL_HEIGHT - 2;
  scene.add(ceil);
}

function createWall(x, z, geo, mat, dir, id) {
  const wall = new THREE.Mesh(geo, mat);
  wall.position.set(x, CONFIG.WALL_HEIGHT/2 - 2, z);
  scene.add(wall);
  
  // Create physics box slightly larger than visual wall to prevent clipping
  const box = new THREE.Box3().setFromObject(wall);
  box.expandByScalar(0.5); 
  walls.push(box);

  // Gallery Photo
  if (id % 3 === 0) {
    createGalleryItem(x, z, dir, id);
  }
}

function createGalleryItem(x, z, dir, id) {
  const group = new THREE.Group();
  
  let ox = 0, oz = 0, ry = 0;
  const dist = 1.2;
  if (dir === 'n') { oz = dist; ry = 0; }
  else if (dir === 's') { oz = -dist; ry = Math.PI; }
  else if (dir === 'e') { ox = -dist; ry = -Math.PI/2; }
  else if (dir === 'w') { ox = dist; ry = Math.PI/2; }

  group.position.set(x + ox, 7, z + oz); 
  group.rotation.y = ry;

  // Frame
  const frame = new THREE.Mesh(
    new THREE.BoxGeometry(7, 7, 0.2),
    new THREE.MeshStandardMaterial({ color: 0x050505, roughness: 0.4 })
  );
  group.add(frame);

  // Photo
  const canvas = document.createElement('canvas');
  canvas.width = 512; canvas.height = 512;
  const ctx = canvas.getContext('2d');
  
  ctx.fillStyle = '#eee';
  ctx.fillRect(0,0,512,512);
  ctx.strokeStyle = '#000';
  ctx.lineWidth = 15;
  ctx.strokeRect(0,0,512,512);
  ctx.fillStyle = '#000';
  ctx.font = 'bold 200px Courier New';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText('#' + id, 256, 256);
  ctx.font = '30px Arial';
  ctx.fillText("POOLROOMS ARCHIVE", 256, 400);

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  const photo = new THREE.Mesh(
    new THREE.PlaneGeometry(6.4, 6.4),
    new THREE.MeshBasicMaterial({ map: tex })
  );
  photo.position.z = 0.12;
  group.add(photo);

  const spot = new THREE.SpotLight(0xffffff, 20, 20, 0.5, 0.8, 1);
  spot.position.set(0, 5, 5);
  spot.target = photo;
  group.add(spot);
  group.add(spot.target);

  scene.add(group);
}

function generateMaze(width, height) {
  const maze = [];
  for(let x=0; x<width; x++) {
    maze[x] = [];
    for(let y=0; y<height; y++) {
      maze[x][y] = { visited: false, n: true, s: true, e: true, w: true };
    }
  }

  const stack = [[0,0]];
  maze[0][0].visited = true;

  while(stack.length > 0) {
    const [cx, cy] = stack[stack.length-1];
    const neighbors = [];
    const dirs = [
      { dx: 0, dy: -1, wall: 'n', opp: 's' },
      { dx: 0, dy: 1, wall: 's', opp: 'n' },
      { dx: 1, dy: 0, wall: 'e', opp: 'w' },
      { dx: -1, dy: 0, wall: 'w', opp: 'e' }
    ];

    for (let d of dirs) {
      const nx = cx + d.dx;
      const ny = cy + d.dy;
      if (nx >= 0 && nx < width && ny >= 0 && ny < height && !maze[nx][ny].visited) {
        neighbors.push({ x: nx, y: ny, dir: d });
      }
    }

    if (neighbors.length > 0) {
      const next = neighbors[Math.floor(Math.random() * neighbors.length)];
      maze[cx][cy][next.dir.wall] = false;
      maze[next.x][next.y][next.dir.opp] = false;
      maze[next.x][next.y].visited = true;
      stack.push([next.x, next.y]);
    } else {
      stack.pop();
    }
  }
  return maze;
}

// --- Animation Loop ---
function animate() {
  requestAnimationFrame(animate);

  const time = performance.now();
  const delta = Math.min((time - prevTime) / 1000, 0.05); // Cap delta to avoid physics explosions
  prevTime = time;

  if (controls.isLocked || isMobile) {
    const speed = isSprinting ? CONFIG.RUN_SPEED : CONFIG.WALK_SPEED;

    // Direct movement calculation (snappy response)
    let dx = 0;
    let dz = 0;

    if (moveForward) dz = 1;
    if (moveBackward) dz = -1;
    if (moveLeft) dx = -1;
    if (moveRight) dx = 1;

    // Normalize diagonal
    if (dx !== 0 && dz !== 0) {
        const invLen = 1.0 / Math.sqrt(2);
        dx *= invLen;
        dz *= invLen;
    }

    // Apply movement
    const moveX = dx * speed * delta;
    const moveZ = dz * speed * delta;

    if (moveX !== 0) {
        controls.moveRight(moveX);
        if (checkCollision()) controls.moveRight(-moveX);
    }
    
    if (moveZ !== 0) {
        controls.moveForward(moveZ);
        if (checkCollision()) controls.moveForward(-moveZ);
    }

    // Gravity
    velocityY -= CONFIG.GRAVITY * delta;
  }
  
  // Vertical Movement
  controls.getObject().position.y += velocityY * delta;

  // Floor Collision
  if (controls.getObject().position.y < CONFIG.PLAYER_HEIGHT) {
    velocityY = 0;
    controls.getObject().position.y = CONFIG.PLAYER_HEIGHT;
    canJump = true;
  }

  renderer.render(scene, camera);
}

function checkCollision() {
  const pos = controls.getObject().position;
  // Box represents player collider
  const playerRadius = 1.2;
  const playerBox = new THREE.Box3(
    new THREE.Vector3(pos.x - playerRadius, pos.y - 3, pos.z - playerRadius),
    new THREE.Vector3(pos.x + playerRadius, pos.y + 1, pos.z + playerRadius)
  );

  for (let i = 0; i < walls.length; i++) {
    if (playerBox.intersectsBox(walls[i])) return true;
  }
  return false;
}

function onWindowResize() {
  camera.aspect = window.innerWidth / window.innerHeight;
  camera.updateProjectionMatrix();
  renderer.setSize(window.innerWidth, window.innerHeight);
}

// Boot
init();
```Summary: Completely rewrote `main.js` and `index.html` to eliminate syntax errors related to identifiers. Implemented a robust maze generation with consistent gallery photo placement (numbered canvas textures in frames with spotlights) on every 3rd wall. Significantly increased movement speed for better traversal. Improved collision detection logic to prevent sticking. Added error logging to the UI for easier debugging. Ensured mobile joystick and touch look controls are fully functional. The "Poolrooms" aesthetic is enhanced with tiled textures and water planes.