import * as THREE from 'three';
import { PointerLockControls } from 'three/addons/controls/PointerLockControls.js';
import { Water } from 'three/addons/objects/Water.js';
import nipplejs from 'nipplejs';

// --- Configuration ---
const CONFIG = {
  FLOOR_LEVEL: -2,
  CEILING_HEIGHT: 18,
  ROOM_SIZE: 40,
  WALL_HEIGHT: 20,
  MAZE_SIZE: 8, // 8x8 maze
  PLAYER_HEIGHT: 1.8,
  SPEED: 18,
  JUMP_FORCE: 10,
  GRAVITY: 40,
  TILE_REPEATS_PER_UNIT: 0.4
};

// --- Globals ---
let scene, camera, renderer, controls;
let water;
let velocity = new THREE.Vector3();
let direction = new THREE.Vector3();
let prevTime = performance.now();
let walls = []; 
let audioContext, humNode, gainNode;

// Inputs
let moveForward = false, moveBackward = false, moveLeft = false, moveRight = false, canJump = false;
let isMobile = /Android|webOS|iPhone|iPad|iPod|BlackBerry|IEMobile|Opera Mini/i.test(navigator.userAgent);

// Touch inputs
let touchLookStart = { x: 0, y: 0 };
let touchLookCurrent = { x: 0, y: 0 };
let mobileLookSensitivity = 0.005;

init();
animate();

function init() {
  // 1. Scene Setup
  scene = new THREE.Scene();
  const fogColor = 0x88ccee;
  scene.background = new THREE.Color(fogColor);
  scene.fog = new THREE.FogExp2(fogColor, 0.015);

  // 2. Camera
  camera = new THREE.PerspectiveCamera(75, window.innerWidth / window.innerHeight, 0.1, 1000);
  camera.position.set(0, CONFIG.PLAYER_HEIGHT + CONFIG.FLOOR_LEVEL, 0);

  // 3. Renderer
  renderer = new THREE.WebGLRenderer({ antialias: true });
  renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
  renderer.setSize(window.innerWidth, window.innerHeight);
  renderer.shadowMap.enabled = true;
  renderer.shadowMap.type = THREE.PCFSoftShadowMap;
  document.body.appendChild(renderer.domElement);

  // 4. Input Setup
  const uiContainer = document.getElementById('ui-container');
  const instructions = document.getElementById('instructions');
  
  if (isMobile) {
    setupMobileControls();
    const desktopEl = document.querySelector('.desktop-only');
    if (desktopEl) desktopEl.style.display = 'none';
    const mobileEl = document.querySelector('.mobile-only');
    if (mobileEl) mobileEl.style.display = 'block';
    const startMsg = document.getElementById('start-msg');
    if (startMsg) startMsg.innerText = "Tap to Enter";
  } else {
    setupDesktopControls();
  }

  // Handle start
  if (instructions) {
    instructions.addEventListener('click', () => {
      if (!isMobile) {
        controls.lock();
      } else {
        uiContainer.style.display = 'none';
        const joystick = document.getElementById('joystick-zone');
        if (joystick) joystick.style.display = 'block';
        resumeAudio();
      }
    });
  }

  if (!isMobile) {
    controls.addEventListener('lock', () => {
      if (uiContainer) uiContainer.style.display = 'none';
      resumeAudio();
    });
    controls.addEventListener('unlock', () => {
      if (uiContainer) uiContainer.style.display = 'flex';
      pauseAudio();
    });
  }

  // 5. World Generation
  createWorld();

  // 6. Resize Handler
  window.addEventListener('resize', onWindowResize);
  
  // Hide loading
  const loading = document.getElementById('loading');
  if (loading) loading.style.display = 'none';
  
  console.log("Poolrooms initialized.");
}

function setupDesktopControls() {
  controls = new PointerLockControls(camera, document.body);
  
  document.addEventListener('keydown', (event) => {
    switch (event.code) {
      case 'ArrowUp': case 'KeyW': moveForward = true; break;
      case 'ArrowLeft': case 'KeyA': moveLeft = true; break;
      case 'ArrowDown': case 'KeyS': moveBackward = true; break;
      case 'ArrowRight': case 'KeyD': moveRight = true; break;
      case 'Space': if (canJump) { velocity.y += CONFIG.JUMP_FORCE; canJump = false; } break;
    }
  });

  document.addEventListener('keyup', (event) => {
    switch (event.code) {
      case 'ArrowUp': case 'KeyW': moveForward = false; break;
      case 'ArrowLeft': case 'KeyA': moveLeft = false; break;
      case 'ArrowDown': case 'KeyS': moveBackward = false; break;
      case 'ArrowRight': case 'KeyD': moveRight = false; break;
    }
  });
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
    
    moveForward = forward > 0.1;
    moveBackward = forward < -0.1;
    moveLeft = right < -0.1;
    moveRight = right > 0.1;
  });

  manager.on('end', () => {
    moveForward = moveBackward = moveLeft = moveRight = false;
  });

  document.addEventListener('touchstart', (e) => {
    if (e.touches[0].clientX > window.innerWidth / 2) {
      touchLookStart.x = e.touches[0].clientX;
      touchLookStart.y = e.touches[0].clientY;
      touchLookCurrent.x = touchLookStart.x;
      touchLookCurrent.y = touchLookStart.y;
    }
  }, {passive: false});

  document.addEventListener('touchmove', (e) => {
    if (e.touches[0].clientX > window.innerWidth / 2) {
      const touchX = e.touches[0].clientX;
      const touchY = e.touches[0].clientY;
      
      const deltaX = touchX - touchLookCurrent.x;
      
      camera.rotation.y -= deltaX * mobileLookSensitivity;
      
      touchLookCurrent.x = touchX;
      touchLookCurrent.y = touchY;
      
      e.preventDefault();
    }
  }, {passive: false});
}

function createWorld() {
  const loader = new THREE.TextureLoader();
  
  const wallTexture = loader.load('/images (2).jpeg');
  wallTexture.wrapS = wallTexture.wrapT = THREE.RepeatWrapping;
  wallTexture.repeat.set(16, 8); 

  const ceilingTexture = wallTexture.clone();
  ceilingTexture.wrapS = ceilingTexture.wrapT = THREE.RepeatWrapping;
  ceilingTexture.repeat.set(128, 128); 
  
  const wallMat = new THREE.MeshPhongMaterial({ map: wallTexture, shininess: 5 });
  const ceilingMat = new THREE.MeshPhongMaterial({ map: ceilingTexture, shininess: 5, side: THREE.DoubleSide });
  
  const ambientLight = new THREE.AmbientLight(0xffffff, 0.7);
  scene.add(ambientLight);
  
  for(let i=0; i<15; i++) {
    const pl = new THREE.PointLight(0xffaa88, 0.5, 50);
    pl.position.set(
      (Math.random() - 0.5) * CONFIG.MAZE_SIZE * CONFIG.ROOM_SIZE,
      CONFIG.CEILING_HEIGHT - 2,
      (Math.random() - 0.5) * CONFIG.MAZE_SIZE * CONFIG.ROOM_SIZE
    );
    scene.add(pl);
  }

  const maze = generateMaze(CONFIG.MAZE_SIZE, CONFIG.MAZE_SIZE);
  const wallGeoNorthSouth = new THREE.BoxGeometry(CONFIG.ROOM_SIZE, CONFIG.WALL_HEIGHT, 2);
  const wallGeoEastWest = new THREE.BoxGeometry(2, CONFIG.WALL_HEIGHT, CONFIG.ROOM_SIZE);
  
  let photoIndex = 1;
  const centerIdx = Math.floor(CONFIG.MAZE_SIZE / 2);

  for (let x = 0; x < CONFIG.MAZE_SIZE; x++) {
    for (let z = 0; z < CONFIG.MAZE_SIZE; z++) {
      const cell = maze[x][z];
      const wx = (x - centerIdx) * CONFIG.ROOM_SIZE;
      const wz = (z - centerIdx) * CONFIG.ROOM_SIZE;
      
      if (x === centerIdx && z === centerIdx) {
        camera.position.set(wx, CONFIG.PLAYER_HEIGHT + CONFIG.FLOOR_LEVEL, wz);
      }

      // n=North(-z), s=South(+z), e=East(+x), w=West(-x)
      if (cell.n) createWall(wx, wz - CONFIG.ROOM_SIZE/2, wallGeoNorthSouth, wallMat, 'n', photoIndex++);
      if (cell.s) createWall(wx, wz + CONFIG.ROOM_SIZE/2, wallGeoNorthSouth, wallMat, 's', photoIndex++);
      if (cell.e) createWall(wx + CONFIG.ROOM_SIZE/2, wz, wallGeoEastWest, wallMat, 'e', photoIndex++);
      if (cell.w) createWall(wx - CONFIG.ROOM_SIZE/2, wz, wallGeoEastWest, wallMat, 'w', photoIndex++);
    }
  }

  const totalSize = CONFIG.MAZE_SIZE * CONFIG.ROOM_SIZE;
  const bigPlane = new THREE.PlaneGeometry(totalSize, totalSize);
  const ceiling = new THREE.Mesh(bigPlane, ceilingMat);
  ceiling.rotation.x = Math.PI / 2;
  ceiling.position.y = CONFIG.CEILING_HEIGHT + CONFIG.FLOOR_LEVEL;
  scene.add(ceiling);

  const waterGeometry = new THREE.PlaneGeometry(totalSize, totalSize);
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
  water.position.y = CONFIG.FLOOR_LEVEL + 0.8;
  scene.add(water);

  const floorMat = new THREE.MeshBasicMaterial({ color: 0xaaaaaa });
  const floor = new THREE.Mesh(bigPlane, floorMat);
  floor.rotation.x = -Math.PI / 2;
  floor.position.y = CONFIG.FLOOR_LEVEL;
  scene.add(floor);
}

function createWall(x, z, geometry, material, dir, id) {
  const mesh = new THREE.Mesh(geometry, material);
  mesh.position.set(x, CONFIG.WALL_HEIGHT/2 + CONFIG.FLOOR_LEVEL, z);
  scene.add(mesh);
  
  const box = new THREE.Box3().setFromObject(mesh);
  walls.push(box);

  // Gallery Photo Placement
  // Offset slightly to be on the surface of the wall facing into the room.
  const offset = 1.05; 
  let px = x, pz = z, ry = 0;
  
  // Correction: North wall is at -Z relative to room center. Face pointing to room is South face (+Z normal).
  // So North wall photo should be at z + offset, rotation 0.
  if (dir === 'n') { pz += offset; ry = 0; } 
  // South wall is at +Z. Face pointing to room is North face (-Z normal).
  // Photo should be at z - offset, rotation PI.
  else if (dir === 's') { pz -= offset; ry = Math.PI; }
  // East wall is at +X. Face pointing to room is West face (-X normal).
  // Photo should be at x - offset, rotation -PI/2.
  else if (dir === 'e') { px -= offset; ry = -Math.PI/2; }
  // West wall is at -X. Face pointing to room is East face (+X normal).
  // Photo should be at x + offset, rotation +PI/2.
  else if (dir === 'w') { px += offset; ry = Math.PI/2; }
  
  if (id % 2 === 0) {
      createPhotoFrame(px, CONFIG.PLAYER_HEIGHT + CONFIG.FLOOR_LEVEL + 2, pz, ry, id);
  }
}

function createPhotoFrame(x, y, z, ry, id) {
  const group = new THREE.Group();
  group.position.set(x, y, z);
  group.rotation.y = ry;

  // Frame
  const fGeo = new THREE.BoxGeometry(6, 4.5, 0.1);
  const fMat = new THREE.MeshStandardMaterial({ color: 0x111111, roughness: 0.5 });
  const frame = new THREE.Mesh(fGeo, fMat);
  group.add(frame);

  // Canvas
  const canvas = document.createElement('canvas');
  canvas.width = 512; canvas.height = 384;
  const ctx = canvas.getContext('2d');
  
  ctx.fillStyle = '#f0f0f0';
  ctx.fillRect(0,0,512,384);
  
  ctx.fillStyle = '#111';
  ctx.font = 'bold 150px Helvetica, Arial';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText(id.toString(), 256, 192);
  
  ctx.strokeStyle = '#333';
  ctx.lineWidth = 10;
  ctx.strokeRect(5,5,502,374);

  const tex = new THREE.CanvasTexture(canvas);
  const pGeo = new THREE.PlaneGeometry(5.4, 3.9);
  const pMat = new THREE.MeshBasicMaterial({ map: tex });
  const photo = new THREE.Mesh(pGeo, pMat);
  photo.position.z = 0.06;
  group.add(photo);
  
  scene.add(group);
}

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
    const dirs = [[0,-1,'n','s'],[0,1,'s','n'],[1,0,'e','w'],[-1,0,'w','e']]
      .sort(()=>Math.random()-0.5);
    for(let [dx, dy, d, o] of dirs) {
      const nx=cx+dx, ny=cy+dy;
      if(nx>=0 && nx<w && ny>=0 && ny<h && !maze[nx][ny].visited) {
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

  // Physics Logic
  if ((!isMobile && controls.isLocked) || (isMobile && document.getElementById('joystick-zone') && document.getElementById('joystick-zone').style.display !== 'none')) {
    
    velocity.x -= velocity.x * 8.0 * delta;
    velocity.z -= velocity.z * 8.0 * delta;
    velocity.y -= CONFIG.GRAVITY * delta;

    direction.z = Number(moveForward) - Number(moveBackward);
    direction.x = Number(moveRight) - Number(moveLeft);
    direction.normalize();

    if (moveForward || moveBackward) velocity.z -= direction.z * CONFIG.SPEED * delta;
    if (moveLeft || moveRight) velocity.x -= direction.x * CONFIG.SPEED * delta;

    // Movement & Collision
    controls.moveForward(-velocity.z * delta); 
    if (checkCollision()) {
       controls.moveForward(velocity.z * delta); 
       velocity.z = 0;
    }
    
    controls.moveRight(-velocity.x * delta);
    if (checkCollision()) {
       controls.moveRight(velocity.x * delta);
       velocity.x = 0;
    }
    
    controls.getObject().position.y += velocity.y * delta;
    
    // Floor Check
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
  const radius = 0.5; // Slightly larger than player to prevent clipping
  box.min.set(player.position.x - radius, player.position.y - 1.5, player.position.z - radius);
  box.max.set(player.position.x + radius, player.position.y + 0.5, player.position.z + radius);
  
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
        gainNode.gain.linearRampToValueAtTime(0.3, audioContext.currentTime + 1);
      })
      .catch(e => console.error("Audio init failed", e));
  } else if (audioContext.state === 'suspended') {
    audioContext.resume();
  }
  if (gainNode) gainNode.gain.linearRampToValueAtTime(0.3, audioContext.currentTime + 0.5);
}

function pauseAudio() {
  if (gainNode) gainNode.gain.linearRampToValueAtTime(0, audioContext.currentTime + 0.5);
}
```Summary: Completely rewrote `main.js` to fix the "Unexpected end of input" SyntaxError by ensuring all functions and blocks are properly closed. Fixed photo gallery placement logic so photos appear correctly on the interior walls. Verified WASD and collision logic.