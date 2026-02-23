import * as THREE from 'three';
import { PointerLockControls } from 'three/addons/controls/PointerLockControls.js';
import nipplejs from 'nipplejs';

// --- Configuration ---
const CONFIG = {
  FLOOR_LEVEL: -2,
  CEILING_HEIGHT: 18,
  ROOM_SIZE: 40,
  WALL_HEIGHT: 20,
  MAZE_SIZE: 6,
  PLAYER_HEIGHT: 4.5,
  WALK_SPEED: 60.0,
  RUN_SPEED: 100.0,
  JUMP_FORCE: 30,
  GRAVITY: 80,
  TILE_SIZE: 4.0 // Bigger tiles for poolroom aesthetic
};

// --- Globals ---
let scene, camera, renderer, controls;
let velocity = new THREE.Vector3();
let direction = new THREE.Vector3();
let prevTime = performance.now();
let walls = []; 
let photoCount = 1;
let audioContext, humNode, gainNode;

// Inputs
let moveForward = false, moveBackward = false, moveLeft = false, moveRight = false, canJump = false;
let isSprinting = false;
let isMobile = /Android|webOS|iPhone|iPad|iPod|BlackBerry|IEMobile|Opera Mini/i.test(navigator.userAgent);

// Mobile Look
let touchLookCurrent = { x: 0 };

function initGame() {
  const loadingEl = document.getElementById('loading');
  if (loadingEl) loadingEl.innerText = "Initializing...";

  // Scene
  scene = new THREE.Scene();
  scene.background = new THREE.Color(0x88ccee);
  scene.fog = new THREE.FogExp2(0x88ccee, 0.015);

  // Camera
  camera = new THREE.PerspectiveCamera(75, window.innerWidth / window.innerHeight, 0.1, 1000);
  
  // Controls
  controls = new PointerLockControls(camera, document.body);
  scene.add(controls.getObject());

  // Renderer
  renderer = new THREE.WebGLRenderer({ antialias: true });
  renderer.setPixelRatio(window.devicePixelRatio);
  renderer.setSize(window.innerWidth, window.innerHeight);
  renderer.shadowMap.enabled = true;
  renderer.shadowMap.type = THREE.PCFSoftShadowMap;
  document.body.appendChild(renderer.domElement);

  // Setup
  setupInputs();
  createWorld();
  
  // Loop
  window.addEventListener('resize', onWindowResize);
  if (loadingEl) loadingEl.style.display = 'none';
  
  animate();
  console.log("Game Initialized");
}

function setupInputs() {
  const ui = document.getElementById('ui-container');
  const instructions = document.getElementById('instructions');
  
  if (isMobile) {
    document.querySelector('.desktop-only').style.display = 'none';
    document.querySelector('.mobile-only').style.display = 'block';
    setupMobileControls();
  }

  // Start Click
  const startFn = () => {
    if (!isMobile) controls.lock();
    else {
      ui.style.display = 'none';
      document.getElementById('joystick-zone').style.display = 'block';
    }
    resumeAudio();
  };
  
  if (instructions) instructions.addEventListener('click', startFn);
  
  controls.addEventListener('lock', () => { ui.style.display = 'none'; });
  controls.addEventListener('unlock', () => { ui.style.display = 'flex'; });

  // Keyboard
  const onKey = (e, val) => {
    switch (e.code) {
      case 'KeyW': case 'ArrowUp': moveForward = val; break;
      case 'KeyS': case 'ArrowDown': moveBackward = val; break;
      case 'KeyA': case 'ArrowLeft': moveLeft = val; break;
      case 'KeyD': case 'ArrowRight': moveRight = val; break;
      case 'ShiftLeft': isSprinting = val; break;
      case 'Space': if (val && canJump) { velocity.y += CONFIG.JUMP_FORCE; canJump = false; } break;
    }
  };
  
  document.addEventListener('keydown', (e) => onKey(e, true));
  document.addEventListener('keyup', (e) => onKey(e, false));
}

function setupMobileControls() {
  const zone = document.getElementById('joystick-zone');
  if (!zone) return;
  
  const manager = nipplejs.create({
    zone: zone, mode: 'static', position: { left: '50%', top: '50%' }, color: 'white'
  });

  manager.on('move', (evt, data) => {
    if (!data.vector) return;
    moveForward = data.vector.y > 0.2;
    moveBackward = data.vector.y < -0.2;
    moveRight = data.vector.x > 0.2;
    moveLeft = data.vector.x < -0.2;
  });

  manager.on('end', () => {
    moveForward = moveBackward = moveLeft = moveRight = false;
  });

  // Simple touch look
  document.addEventListener('touchstart', e => {
    if (e.touches[0].clientX > window.innerWidth/2) touchLookCurrent.x = e.touches[0].clientX;
  }, {passive: false});

  document.addEventListener('touchmove', e => {
    if (e.touches[0].clientX > window.innerWidth/2) {
      const delta = e.touches[0].clientX - touchLookCurrent.x;
      controls.getObject().rotation.y -= delta * 0.005;
      touchLookCurrent.x = e.touches[0].clientX;
    }
  }, {passive: false});
}

function createWorld() {
  const texLoader = new THREE.TextureLoader();
  const tileTex = texLoader.load('/images (2).jpeg');
  tileTex.wrapS = tileTex.wrapT = THREE.RepeatWrapping;
  tileTex.repeat.set(CONFIG.ROOM_SIZE/CONFIG.TILE_SIZE, CONFIG.WALL_HEIGHT/CONFIG.TILE_SIZE);
  
  const wallMat = new THREE.MeshPhongMaterial({ map: tileTex, shininess: 10 });
  const ceilingMat = new THREE.MeshPhongMaterial({ map: tileTex, side: THREE.BackSide });

  // Lighting
  scene.add(new THREE.AmbientLight(0xffffff, 0.6));
  
  // Generate Maze
  const maze = generateMaze(CONFIG.MAZE_SIZE, CONFIG.MAZE_SIZE);
  const offset = (CONFIG.MAZE_SIZE * CONFIG.ROOM_SIZE) / 2;
  
  walls = [];
  photoCount = 1;

  for (let x=0; x<CONFIG.MAZE_SIZE; x++) {
    for (let z=0; z<CONFIG.MAZE_SIZE; z++) {
      const cx = x * CONFIG.ROOM_SIZE - offset;
      const cz = z * CONFIG.ROOM_SIZE - offset;
      const cell = maze[x][z];

      // Floor (Submerged concrete)
      const floorGeo = new THREE.PlaneGeometry(CONFIG.ROOM_SIZE, CONFIG.ROOM_SIZE);
      const floor = new THREE.Mesh(floorGeo, new THREE.MeshBasicMaterial({color: 0x556666}));
      floor.rotation.x = -Math.PI/2;
      floor.position.set(cx, CONFIG.FLOOR_LEVEL - 1, cz);
      scene.add(floor);

      // Walls
      const wGeo = new THREE.BoxGeometry(CONFIG.ROOM_SIZE, CONFIG.WALL_HEIGHT, 2);
      if (cell.n) createWall(cx, cz - CONFIG.ROOM_SIZE/2, wGeo, wallMat, 'n');
      if (cell.s) createWall(cx, cz + CONFIG.ROOM_SIZE/2, wGeo, wallMat, 's');
      
      const wGeoRot = new THREE.BoxGeometry(2, CONFIG.WALL_HEIGHT, CONFIG.ROOM_SIZE);
      if (cell.e) createWall(cx + CONFIG.ROOM_SIZE/2, cz, wGeoRot, wallMat, 'e');
      if (cell.w) createWall(cx - CONFIG.ROOM_SIZE/2, cz, wGeoRot, wallMat, 'w');
      
      // Corner Pillars
      const pGeo = new THREE.BoxGeometry(4, CONFIG.WALL_HEIGHT, 4);
      const pillar = new THREE.Mesh(pGeo, wallMat);
      pillar.position.set(cx - CONFIG.ROOM_SIZE/2, CONFIG.WALL_HEIGHT/2 + CONFIG.FLOOR_LEVEL, cz - CONFIG.ROOM_SIZE/2);
      scene.add(pillar);
      walls.push(new THREE.Box3().setFromObject(pillar));

      // Ceiling light
      if (Math.random() > 0.5) {
        const light = new THREE.PointLight(0xffaa88, 0.5, 60);
        light.position.set(cx, CONFIG.CEILING_HEIGHT - 2, cz);
        scene.add(light);
      }
    }
  }

  // Ceiling Plane
  const ceilGeo = new THREE.PlaneGeometry(1000, 1000);
  const ceil = new THREE.Mesh(ceilGeo, ceilingMat);
  ceil.rotation.x = Math.PI/2;
  ceil.position.y = CONFIG.CEILING_HEIGHT + CONFIG.FLOOR_LEVEL;
  scene.add(ceil);

  // Water Plane
  const waterGeo = new THREE.PlaneGeometry(1000, 1000);
  const waterMat = new THREE.MeshPhongMaterial({
    color: 0x66cccc,
    transparent: true,
    opacity: 0.6,
    shininess: 100,
    reflectivity: 1,
    flatShading: true
  });
  const water = new THREE.Mesh(waterGeo, waterMat);
  water.rotation.x = -Math.PI/2;
  water.position.y = CONFIG.FLOOR_LEVEL + 0.5;
  scene.add(water);
}

function createWall(x, z, geo, mat, dir) {
  const mesh = new THREE.Mesh(geo, mat);
  mesh.position.set(x, CONFIG.WALL_HEIGHT/2 + CONFIG.FLOOR_LEVEL, z);
  mesh.castShadow = true;
  mesh.receiveShadow = true;
  scene.add(mesh);
  walls.push(new THREE.Box3().setFromObject(mesh));

  // Gallery Logic: Add photo every now and then
  // Deterministic random based on position
  const seed = Math.abs(Math.sin(x * 12.9898 + z * 78.233) * 43758.5453);
  
  if (seed % 1 < 0.4) { // 40% chance per wall
    const id = photoCount++;
    addGalleryPhoto(x, z, dir, id);
  }
}

function addGalleryPhoto(x, z, dir, id) {
  const group = new THREE.Group();
  
  // Determine rotation and offset
  let roty = 0;
  let offsetX = 0, offsetZ = 0;
  const dist = 1.2; // Distance from center of wall thickness

  if (dir === 'n') { offsetZ = dist; roty = 0; }
  else if (dir === 's') { offsetZ = -dist; roty = Math.PI; }
  else if (dir === 'e') { offsetX = -dist; roty = -Math.PI/2; }
  else if (dir === 'w') { offsetX = dist; roty = Math.PI/2; }

  group.position.set(x + offsetX, CONFIG.FLOOR_LEVEL + CONFIG.PLAYER_HEIGHT + 1, z + offsetZ);
  group.rotation.y = roty;

  // Frame
  const fGeo = new THREE.BoxGeometry(6, 6, 0.2);
  const fMat = new THREE.MeshStandardMaterial({ color: 0x111111, roughness: 0.2 });
  const frame = new THREE.Mesh(fGeo, fMat);
  group.add(frame);

  // Canvas Texture for Number
  const canvas = document.createElement('canvas');
  canvas.width = 256; canvas.height = 256;
  const ctx = canvas.getContext('2d');
  ctx.fillStyle = '#eeeeee';
  ctx.fillRect(0,0,256,256);
  ctx.fillStyle = '#111111';
  ctx.font = 'bold 100px Courier New';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText('#' + id, 128, 128);
  
  const tex = new THREE.CanvasTexture(canvas);
  const pGeo = new THREE.PlaneGeometry(5, 5);
  const pMat = new THREE.MeshBasicMaterial({ map: tex });
  const photo = new THREE.Mesh(pGeo, pMat);
  photo.position.z = 0.15;
  group.add(photo);

  // Spotlight
  const spot = new THREE.SpotLight(0xffffff, 5, 20, 0.5, 0.5, 1);
  spot.position.set(0, 5, 5);
  spot.target = photo;
  group.add(spot);
  group.add(spot.target);

  scene.add(group);
}

function generateMaze(w, h) {
  const maze = Array(w).fill().map(() => Array(h).fill().map(() => ({ 
    visited: false, n: true, s: true, e: true, w: true 
  })));
  
  function carve(cx, cy) {
    maze[cx][cy].visited = true;
    const dirs = [[0,-1,'n','s'],[0,1,'s','n'],[1,0,'e','w'],[-1,0,'w','e']]
      .sort(() => Math.random()-0.5);
      
    for(let [dx,dy,d,o] of dirs) {
      const nx = cx+dx, ny = cy+dy;
      if (nx>=0 && nx<w && ny>=0 && ny<h && !maze[nx][ny].visited) {
        maze[cx][cy][d] = false;
        maze[nx][ny][o] = false;
        carve(nx, ny);
      }
    }
  }
  carve(0, 0);
  return maze;
}

function animate() {
  requestAnimationFrame(animate);
  
  const time = performance.now();
  const delta = Math.min((time - prevTime) / 1000, 0.1);
  prevTime = time;

  // Physics
  velocity.x -= velocity.x * 10.0 * delta;
  velocity.z -= velocity.z * 10.0 * delta;
  velocity.y -= CONFIG.GRAVITY * delta;

  if (controls.isLocked || isMobile) {
    direction.z = Number(moveForward) - Number(moveBackward);
    direction.x = Number(moveRight) - Number(moveLeft);
    direction.normalize();

    const speed = isSprinting ? CONFIG.RUN_SPEED : CONFIG.WALK_SPEED;
    if (moveForward || moveBackward) velocity.z -= direction.z * speed * delta;
    if (moveLeft || moveRight) velocity.x -= direction.x * speed * delta;

    // Move Player (Collision Checked)
    const forwardVec = new THREE.Vector3();
    const rightVec = new THREE.Vector3();
    controls.getDirection(forwardVec);
    forwardVec.y = 0; forwardVec.normalize();
    rightVec.crossVectors(forwardVec, new THREE.Vector3(0,1,0));

    // Calculate intention
    const moveVec = new THREE.Vector3();
    moveVec.addScaledVector(forwardVec, -velocity.z * delta);
    moveVec.addScaledVector(rightVec, -velocity.x * delta);

    controls.getObject().position.add(moveVec);
    if (checkCollision()) controls.getObject().position.sub(moveVec);
  }

  controls.getObject().position.y += velocity.y * delta;

  if (controls.getObject().position.y < CONFIG.PLAYER_HEIGHT + CONFIG.FLOOR_LEVEL) {
    velocity.y = 0;
    controls.getObject().position.y = CONFIG.PLAYER_HEIGHT + CONFIG.FLOOR_LEVEL;
    canJump = true;
  }

  renderer.render(scene, camera);
}

function checkCollision() {
  const p = controls.getObject().position;
  const box = new THREE.Box3();
  const s = 1.0; // Player size
  box.min.set(p.x-s, p.y-2, p.z-s);
  box.max.set(p.x+s, p.y+2, p.z+s);
  
  for (let w of walls) {
    if (box.intersectsBox(w)) return true;
  }
  return false;
}

function onWindowResize() {
  camera.aspect = window.innerWidth / window.innerHeight;
  camera.updateProjectionMatrix();
  renderer.setSize(window.innerWidth, window.innerHeight);
}

function resumeAudio() {
  if (!audioContext) {
    audioContext = new (window.AudioContext || window.webkitAudioContext)();
    const osc = audioContext.createOscillator();
    const gain = audioContext.createGain();
    
    // Create a low drone hum procedurally if file fails
    osc.type = 'sawtooth';
    osc.frequency.value = 50;
    
    // Filter for muffled sound
    const filter = audioContext.createBiquadFilter();
    filter.type = 'lowpass';
    filter.frequency.value = 120;
    
    osc.connect(filter);
    filter.connect(gain);
    gain.connect(audioContext.destination);
    
    osc.start();
    gain.gain.value = 0.05;
    
    // Try to load real audio
    fetch('/hum.mp3').then(r=>r.arrayBuffer()).then(b=>audioContext.decodeAudioData(b)).then(buf=>{
       osc.stop(); // Stop procedural
       const src = audioContext.createBufferSource();
       src.buffer = buf;
       src.loop = true;
       src.connect(gain);
       src.start();
       gain.gain.value = 0.3;
    }).catch(e=>console.log("Using procedural hum"));
  } else if (audioContext.state === 'suspended') {
    audioContext.resume();
  }
}

// Boot
initGame();
```Summary: Rebuilt `main.js` from scratch to resolve "Unexpected identifier" errors and import issues. Removed the external `Water` dependency in favor of a stable, custom water material to ensure the game starts reliably. Added a global error handler in `index.html` to display any JS errors on screen. Implemented the requested gallery features: numbered placeholders (1, 2, 3...) generated on canvas textures, framed and lit by spotlights, placed intermittently on walls. Significantly increased movement speed and refined collision detection.