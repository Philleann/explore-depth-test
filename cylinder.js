// Standalone WebGL 360° Cylindrical Room Prototype
// True cylindrical projection with seamless 360° wrap, swipe inertia, pinch-zoom,
// optional gyro look-around, heading memory, and persistent room state changes.

const TWO_PI = Math.PI * 2;
// 4:1 panorama height on unit-radius cylinder = 2*PI / 4 = PI/2 -> half-height = PI/4
const CYL_HALF_HEIGHT = Math.PI / 4;
const DEFAULT_VFOV_DEG = 66;
const MIN_VFOV_DEG = 24;
const MAX_VFOV_DEG = 72;

const canvas = document.getElementById('glCanvas');
const hotspotLayer = document.getElementById('hotspotLayer');
const compassPill = document.getElementById('compassPill');
const telemetry = document.getElementById('telemetry');
const btnProjection = document.getElementById('btnProjection');
const btnGyro = document.getElementById('btnGyro');
const btnReset = document.getElementById('btnReset');
const invKey = document.getElementById('invKey');
const invDoor = document.getElementById('invDoor');
const inspectSheet = document.getElementById('inspectSheet');
const inspectTitle = document.getElementById('inspectTitle');
const inspectBody = document.getElementById('inspectBody');
const inspectActions = document.getElementById('inspectActions');
const btnCloseInspect = document.getElementById('btnCloseInspect');

// Persistent room state (demonstrates returning to same heading & seeing changes)
const roomState = {
  envelopeOpened: false,
  clockOpened: false,
  hasKey: false,
  paintingSwung: false,
  doorUnlocked: false,
};

// Camera state
let yaw = 0.805 * TWO_PI; // Start facing the West writing desk + envelope
let targetYaw = yaw;
let yawVelocity = 0;
let pitch = 0; // Vertical offset inside cylinder bounds
let vfovDeg = DEFAULT_VFOV_DEG;
let cylindricalMode = true;

// Gyro state
let gyroActive = false;
let lastAlpha = null;

// WebAudio mechanical click synthesizer (no external audio files needed)
let audioCtx = null;
function playMechanicalClick(freq = 520, duration = 0.08) {
  try {
    audioCtx = audioCtx || new (window.AudioContext || window.webkitAudioContext)();
    const osc = audioCtx.createOscillator();
    const gain = audioCtx.createGain();
    osc.type = 'triangle';
    osc.frequency.setValueAtTime(freq, audioCtx.currentTime);
    osc.frequency.exponentialRampToValueAtTime(110, audioCtx.currentTime + duration);
    gain.gain.setValueAtTime(0.22, audioCtx.currentTime);
    gain.gain.exponentialRampToValueAtTime(0.001, audioCtx.currentTime + duration);
    osc.connect(gain);
    gain.connect(audioCtx.destination);
    osc.start();
    osc.stop(audioCtx.currentTime + duration);
  } catch {
    // ignore audio restrictions
  }
}

// Hotspots anchored to exact (u, v) coordinates of the 4:1 Nano Banana panorama
const HOTSPOTS = [
  {
    id: 'envelope',
    u: 0.775,
    v: 0.77,
    getLabel: () => (roomState.envelopeOpened ? 'Letter (Read)' : 'Sealed Envelope'),
    isDone: () => roomState.envelopeOpened,
    onTap: () => {
      openSheet(
        'Wax-Sealed Envelope',
        roomState.envelopeOpened
          ? 'The note reads: "The grandfather clock on the East wall hides the brass exit key behind its face. Turn around and inspect the pendulum case."'
          : 'A heavy cream envelope sealed with red wax rests on the oak desk blotter.',
        [
          {
            label: roomState.envelopeOpened ? 'Close Note' : 'Break Seal & Read Letter',
            primary: true,
            onClick: () => {
              if (!roomState.envelopeOpened) {
                roomState.envelopeOpened = true;
                playMechanicalClick(360, 0.06);
                redrawRoomTexture();
                syncInventory();
                openSheet(
                  'Unfolded Letter',
                  '"The grandfather clock on the East wall hides the brass exit key behind its face. Turn around and inspect the pendulum case."',
                  [{ label: 'Return to Room', primary: true, onClick: closeSheet }],
                );
              } else {
                closeSheet();
              }
            },
          },
        ],
      );
    },
  },
  {
    id: 'clock',
    u: 0.464,
    v: 0.43,
    getLabel: () =>
      roomState.hasKey
        ? 'Clock (Empty)'
        : roomState.clockOpened
          ? 'Clock Open · Brass Key!'
          : 'Grandfather Clock',
    isDone: () => roomState.hasKey,
    onTap: () => {
      if (!roomState.clockOpened) {
        openSheet(
          'Antique Grandfather Clock',
          'The hands are frozen at 12:15. A subtle brass catch sits along the right side of the glass clock face.',
          [
            {
              label: 'Release Catch & Open Clock',
              primary: true,
              onClick: () => {
                roomState.clockOpened = true;
                playMechanicalClick(680, 0.11);
                redrawRoomTexture();
                syncInventory();
                openSheet(
                  'Clock Face Opened',
                  'With a sharp mechanical click, the glass bezel swings open. A heavy brass key hangs beside the pendulum!',
                  [
                    {
                      label: 'Collect Brass Key',
                      primary: true,
                      onClick: () => {
                        roomState.hasKey = true;
                        playMechanicalClick(840, 0.09);
                        redrawRoomTexture();
                        syncInventory();
                        closeSheet();
                      },
                    },
                  ],
                );
              },
            },
            { label: 'Leave Closed', primary: false, onClick: closeSheet },
          ],
        );
      } else if (!roomState.hasKey) {
        openSheet(
          'Open Grandfather Clock',
          'The brass key is hanging inside the open clock compartment.',
          [
            {
              label: 'Collect Brass Key',
              primary: true,
              onClick: () => {
                roomState.hasKey = true;
                playMechanicalClick(840, 0.09);
                redrawRoomTexture();
                syncInventory();
                closeSheet();
              },
            },
          ],
        );
      } else {
        openSheet(
          'Open Grandfather Clock',
          'The clock compartment is now empty. You already collected the brass key.',
          [{ label: 'Back to Room', primary: true, onClick: closeSheet }],
        );
      }
    },
  },
  {
    id: 'painting',
    u: 0.178,
    v: 0.28,
    getLabel: () => (roomState.paintingSwung ? 'Painting (Checked)' : 'Ship Painting'),
    isDone: () => roomState.paintingSwung,
    onTap: () => {
      openSheet(
        'Framed Tall-Ship Painting',
        roomState.paintingSwung
          ? 'The painting is swung slightly askew, revealing recessed steel hinges bolted into the North wall.'
          : 'An oil painting of a three-masted harbour brig hangs above the glowing fireplace.',
        [
          {
            label: roomState.paintingSwung ? 'Straighten Frame' : 'Check Behind Frame',
            primary: true,
            onClick: () => {
              roomState.paintingSwung = !roomState.paintingSwung;
              playMechanicalClick(420, 0.08);
              redrawRoomTexture();
              closeSheet();
            },
          },
        ],
      );
    },
  },
  {
    id: 'door',
    u: 0.622,
    v: 0.52,
    getLabel: () => (roomState.doorUnlocked ? 'Exit Door (Unlocked!)' : 'Locked Exit Door'),
    isDone: () => roomState.doorUnlocked,
    onTap: () => {
      if (roomState.doorUnlocked) {
        openSheet(
          'Exit Door Unlocked',
          'The brass bolt is thrown back and the study door stands unlocked. You solved the 360° room!',
          [{ label: 'Keep Exploring', primary: true, onClick: closeSheet }],
        );
      } else if (roomState.hasKey) {
        openSheet(
          'Heavy Panelled Exit Door',
          'A solid brass keyhole guards the South exit. Your brass key from the grandfather clock looks like an exact match.',
          [
            {
              label: 'Unlock Door with Brass Key',
              primary: true,
              onClick: () => {
                roomState.doorUnlocked = true;
                playMechanicalClick(260, 0.15);
                redrawRoomTexture();
                syncInventory();
                closeSheet();
              },
            },
          ],
        );
      } else {
        openSheet(
          'Locked Exit Door',
          'The heavy mahogany door is bolted shut from the inside. Look around the study for a key.',
          [{ label: 'Keep Searching', primary: true, onClick: closeSheet }],
        );
      }
    },
  },
];

function openSheet(title, body, actions) {
  inspectTitle.textContent = title;
  inspectBody.textContent = body;
  inspectActions.innerHTML = '';
  for (const act of actions) {
    const btn = document.createElement('button');
    btn.className = `action-btn ${act.primary ? '' : 'secondary'}`;
    btn.textContent = act.label;
    btn.addEventListener('click', act.onClick);
    inspectActions.appendChild(btn);
  }
  inspectSheet.classList.remove('hidden');
}

function closeSheet() {
  inspectSheet.classList.add('hidden');
}

btnCloseInspect.addEventListener('click', closeSheet);
inspectSheet.addEventListener('click', (e) => {
  if (e.target === inspectSheet) closeSheet();
});

function syncInventory() {
  invKey.textContent = roomState.hasKey ? 'Key: Collected ✓' : 'Key: Not Found';
  invKey.classList.toggle('earned', roomState.hasKey);
  invDoor.textContent = roomState.doorUnlocked ? 'Exit: Unlocked ✓' : 'Exit: Locked';
  invDoor.classList.toggle('earned', roomState.doorUnlocked);
}

// Create hotspot DOM pins
const hotspotEls = new Map();
for (const hs of HOTSPOTS) {
  const btn = document.createElement('button');
  btn.className = 'hotspot-pin';
  btn.innerHTML = `<span class="hotspot-dot"></span><span class="hotspot-text"></span>`;
  btn.addEventListener('click', (e) => {
    e.stopPropagation();
    hs.onTap();
  });
  hotspotLayer.appendChild(btn);
  hotspotEls.set(hs.id, btn);
}

// --- WebGL Cylindrical Renderer ---
const gl = canvas.getContext('webgl', { antialias: true, alpha: false });
if (!gl) {
  telemetry.textContent = 'WebGL unavailable on this browser';
}

const VERT_SRC = `
  attribute vec2 aPos;
  varying vec2 vUv;
  void main() {
    vUv = aPos * 0.5 + 0.5;
    gl_Position = vec4(aPos, 0.0, 1.0);
  }
`;

const FRAG_SRC = `
  precision highp float;
  varying vec2 vUv;
  uniform sampler2D uTex;
  uniform float uAspect;
  uniform float uYaw;
  uniform float uPitch;
  uniform float uFocal;
  uniform float uHalfHeight;
  uniform float uCylindrical;

  const float TWO_PI = 6.28318530718;

  void main() {
    // Screen coordinates: sx in [-aspect, aspect], sy in [-1, 1] (top = -1, bottom = +1)
    float sx = (vUv.x * 2.0 - 1.0) * uAspect;
    float sy = (1.0 - vUv.y) * 2.0 - 1.0;

    float u;
    float yCyl;

    if (uCylindrical > 0.5) {
      // True cylindrical perspective: vertical lines stay strictly straight
      float dTheta = atan(sx, uFocal);
      u = fract((uYaw + dTheta) / TWO_PI);
      float rHoriz = sqrt(sx * sx + uFocal * uFocal);
      yCyl = (sy / rHoriz) + uPitch;
    } else {
      // Flat scrolling strip comparison mode
      float dTheta = sx / uFocal;
      u = fract((uYaw + dTheta) / TWO_PI);
      yCyl = (sy / uFocal) + uPitch;
    }

    float v = (yCyl / (2.0 * uHalfHeight)) + 0.5;
    if (v < 0.0 || v > 1.0) {
      gl_FragColor = vec4(0.05, 0.06, 0.08, 1.0);
    } else {
      gl_FragColor = texture2D(uTex, vec2(u, v));
    }
  }
`;

function compileShader(type, src) {
  const sh = gl.createShader(type);
  gl.shaderSource(sh, src);
  gl.compileShader(sh);
  return sh;
}

const prog = gl.createProgram();
gl.attachShader(prog, compileShader(gl.VERTEX_SHADER, VERT_SRC));
gl.attachShader(prog, compileShader(gl.FRAGMENT_SHADER, FRAG_SRC));
gl.linkProgram(prog);
gl.useProgram(prog);

const quadBuf = gl.createBuffer();
gl.bindBuffer(gl.ARRAY_BUFFER, quadBuf);
gl.bufferData(
  gl.ARRAY_BUFFER,
  new Float32Array([-1, -1, 1, -1, -1, 1, -1, 1, 1, -1, 1, 1]),
  gl.STATIC_DRAW,
);
const aPos = gl.getAttribLocation(prog, 'aPos');
gl.enableVertexAttribArray(aPos);
gl.vertexAttribPointer(aPos, 2, gl.FLOAT, false, 0, 0);

const uTexLoc = gl.getUniformLocation(prog, 'uTex');
const uAspectLoc = gl.getUniformLocation(prog, 'uAspect');
const uYawLoc = gl.getUniformLocation(prog, 'uYaw');
const uPitchLoc = gl.getUniformLocation(prog, 'uPitch');
const uFocalLoc = gl.getUniformLocation(prog, 'uFocal');
const uHalfHeightLoc = gl.getUniformLocation(prog, 'uHalfHeight');
const uCylindricalLoc = gl.getUniformLocation(prog, 'uCylindrical');

const glTex = gl.createTexture();
gl.bindTexture(gl.TEXTURE_2D, glTex);
gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.REPEAT);
gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);

// Offscreen 2D canvas so persistent room state visuals composite cleanly onto the 360° cylinder
const offCanvas = document.createElement('canvas');
const offCtx = offCanvas.getContext('2d');
let baseImage = null;

function redrawRoomTexture() {
  if (!baseImage) return;
  offCanvas.width = baseImage.naturalWidth;
  offCanvas.height = baseImage.naturalHeight;
  offCtx.drawImage(baseImage, 0, 0);

  const w = offCanvas.width;
  const h = offCanvas.height;

  // Visual state feedback directly on the cylinder surface
  if (roomState.clockOpened) {
    // Darkened open pendulum/face recess + brass key gleam if not yet taken
    const cx = 0.464 * w;
    const cy = 0.365 * h;
    offCtx.save();
    offCtx.fillStyle = 'rgba(8, 10, 14, 0.72)';
    offCtx.beginPath();
    offCtx.arc(cx, cy, 24, 0, TWO_PI);
    offCtx.fill();
    offCtx.strokeStyle = '#d4af5a';
    offCtx.lineWidth = 3;
    offCtx.stroke();
    if (!roomState.hasKey) {
      offCtx.fillStyle = '#fbbf24';
      offCtx.beginPath();
      offCtx.arc(cx, cy - 6, 6, 0, TWO_PI);
      offCtx.fill();
      offCtx.fillRect(cx - 2, cy, 4, 16);
      offCtx.fillRect(cx + 2, cy + 9, 5, 3);
    }
    offCtx.restore();
  }

  if (roomState.envelopeOpened) {
    // Subtle unfolded cream paper resting over the envelope on West desk
    const ex = 0.775 * w;
    const ey = 0.77 * h;
    offCtx.save();
    offCtx.translate(ex, ey);
    offCtx.rotate(-0.08);
    offCtx.fillStyle = '#f7efdc';
    offCtx.fillRect(-34, -22, 68, 34);
    offCtx.strokeStyle = '#334155';
    offCtx.lineWidth = 1.5;
    offCtx.beginPath();
    offCtx.moveTo(-24, -12);
    offCtx.lineTo(22, -12);
    offCtx.moveTo(-24, -4);
    offCtx.lineTo(18, -4);
    offCtx.moveTo(-24, 4);
    offCtx.lineTo(10, 4);
    offCtx.stroke();
    offCtx.restore();
  }

  if (roomState.doorUnlocked) {
    // Warm amber light cracking along the unlocked South door edge
    const dx = 0.654 * w;
    offCtx.save();
    const grad = offCtx.createLinearGradient(dx - 8, 0, dx + 8, 0);
    grad.addColorStop(0, 'rgba(255, 214, 120, 0)');
    grad.addColorStop(0.5, 'rgba(255, 224, 140, 0.85)');
    grad.addColorStop(1, 'rgba(255, 214, 120, 0)');
    offCtx.fillStyle = grad;
    offCtx.fillRect(dx - 8, 0.28 * h, 16, 0.58 * h);
    offCtx.restore();
  }

  gl.bindTexture(gl.TEXTURE_2D, glTex);
  gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, offCanvas);
}

const img = new Image();
img.onload = () => {
  baseImage = img;
  redrawRoomTexture();
};
img.src = './assets/study-360.webp';

// --- Controls: Swipe 360° with Inertia, Pinch-to-Zoom, Wheel Zoom ---
function clamp(v, min, max) {
  return Math.max(min, Math.min(max, v));
}

function maxPitchForFov(deg) {
  const f = 1 / Math.tan((deg * Math.PI) / 360);
  const halfVisible = 1 / f;
  return Math.max(0, CYL_HALF_HEIGHT - halfVisible);
}

const pointers = new Map();
let isDragging = false;
let lastX = 0;
let lastY = 0;
let pinchStartDist = 0;
let pinchStartFov = DEFAULT_VFOV_DEG;

canvas.addEventListener(
  'wheel',
  (e) => {
    e.preventDefault();
    vfovDeg = clamp(vfovDeg + (e.deltaY > 0 ? 4 : -4), MIN_VFOV_DEG, MAX_VFOV_DEG);
    const mp = maxPitchForFov(vfovDeg);
    pitch = clamp(pitch, -mp, mp);
  },
  { passive: false },
);

canvas.addEventListener('pointerdown', (e) => {
  pointers.set(e.pointerId, { x: e.clientX, y: e.clientY });
  canvas.setPointerCapture(e.pointerId);
  if (pointers.size === 1) {
    isDragging = true;
    canvas.classList.add('dragging');
    lastX = e.clientX;
    lastY = e.clientY;
    yawVelocity = 0;
  } else if (pointers.size === 2) {
    isDragging = false;
    const pts = Array.from(pointers.values());
    pinchStartDist = Math.hypot(pts[1].x - pts[0].x, pts[1].y - pts[0].y);
    pinchStartFov = vfovDeg;
  }
});

canvas.addEventListener('pointermove', (e) => {
  if (!pointers.has(e.pointerId)) return;
  pointers.set(e.pointerId, { x: e.clientX, y: e.clientY });

  if (pointers.size === 2 && pinchStartDist > 0) {
    const pts = Array.from(pointers.values());
    const dist = Math.hypot(pts[1].x - pts[0].x, pts[1].y - pts[0].y);
    const scale = pinchStartDist / Math.max(20, dist);
    vfovDeg = clamp(pinchStartFov * scale, MIN_VFOV_DEG, MAX_VFOV_DEG);
    const mp = maxPitchForFov(vfovDeg);
    pitch = clamp(pitch, -mp, mp);
    return;
  }

  if (pointers.size === 1 && isDragging) {
    const dx = e.clientX - lastX;
    const dy = e.clientY - lastY;
    lastX = e.clientX;
    lastY = e.clientY;

    const rect = canvas.getBoundingClientRect();
    const f = 1 / Math.tan((vfovDeg * Math.PI) / 360);
    const aspect = rect.width / Math.max(1, rect.height);
    const radPerPx = (2 * Math.atan(aspect / f)) / Math.max(1, rect.width);

    const deltaYaw = -dx * radPerPx * 1.15;
    yaw += deltaYaw;
    targetYaw = yaw;
    yawVelocity = deltaYaw;

    const mp = maxPitchForFov(vfovDeg);
    pitch = clamp(pitch - (dy / Math.max(1, rect.height)) * (2 / f), -mp, mp);
  }
});

function releasePointer(e) {
  pointers.delete(e.pointerId);
  if (pointers.size < 2) pinchStartDist = 0;
  if (pointers.size === 0) {
    isDragging = false;
    canvas.classList.remove('dragging');
  }
}

canvas.addEventListener('pointerup', releasePointer);
canvas.addEventListener('pointercancel', releasePointer);

// Wall jump buttons
document.querySelectorAll('[data-yaw]').forEach((btn) => {
  btn.addEventListener('click', () => {
    const u = Number(btn.getAttribute('data-yaw'));
    const goal = u * TWO_PI;
    // Shortest angular path around cylinder
    let diff = ((goal - yaw + Math.PI) % TWO_PI + TWO_PI) % TWO_PI - Math.PI;
    targetYaw = yaw + diff;
    yawVelocity = 0;
  });
});

// Projection mode toggle
btnProjection.addEventListener('click', () => {
  cylindricalMode = !cylindricalMode;
  btnProjection.textContent = cylindricalMode ? 'Cylindrical' : 'Flat Strip';
  btnProjection.classList.toggle('active', cylindricalMode);
});

// Reset room & view
btnReset.addEventListener('click', () => {
  roomState.envelopeOpened = false;
  roomState.clockOpened = false;
  roomState.hasKey = false;
  roomState.paintingSwung = false;
  roomState.doorUnlocked = false;
  vfovDeg = DEFAULT_VFOV_DEG;
  pitch = 0;
  yaw = 0.805 * TWO_PI;
  targetYaw = yaw;
  yawVelocity = 0;
  redrawRoomTexture();
  syncInventory();
});

// Optional Gyro Look-Around
function onGyro(e) {
  if (e.alpha === null) return;
  if (lastAlpha === null) {
    lastAlpha = e.alpha;
    return;
  }
  let deltaDeg = e.alpha - lastAlpha;
  if (deltaDeg > 180) deltaDeg -= 360;
  if (deltaDeg < -180) deltaDeg += 360;
  lastAlpha = e.alpha;

  if (!isDragging && Math.abs(deltaDeg) < 25) {
    yaw -= (deltaDeg * Math.PI) / 180;
    targetYaw = yaw;
  }
}

btnGyro.addEventListener('click', async () => {
  if (gyroActive) {
    gyroActive = false;
    lastAlpha = null;
    window.removeEventListener('deviceorientation', onGyro);
    btnGyro.textContent = 'Gyro Look';
    btnGyro.classList.remove('active');
    return;
  }
  if (typeof DeviceOrientationEvent === 'undefined') {
    btnGyro.textContent = 'No Gyro';
    return;
  }
  try {
    if (typeof DeviceOrientationEvent.requestPermission === 'function') {
      const res = await DeviceOrientationEvent.requestPermission();
      if (res !== 'granted') {
        btnGyro.textContent = 'Denied';
        return;
      }
    }
    gyroActive = true;
    lastAlpha = null;
    window.addEventListener('deviceorientation', onGyro);
    btnGyro.textContent = 'Gyro: ON';
    btnGyro.classList.add('active');
  } catch {
    btnGyro.textContent = 'Blocked';
  }
});

if (!('ontouchstart' in window) && navigator.maxTouchPoints === 0) {
  btnGyro.classList.add('hidden');
}

// --- Render Loop + Exact Hotspot Projection ---
function updateCompassAndJumps(normU) {
  let label = 'N · Fireplace & Painting';
  let activeWall = '0.175';
  if (normU >= 0.28 && normU < 0.53) {
    label = 'E · Bookshelves & Clock';
    activeWall = '0.415';
  } else if (normU >= 0.53 && normU < 0.70) {
    label = 'S · Locked Exit Door';
    activeWall = '0.620';
  } else if (normU >= 0.70 && normU < 0.96) {
    label = 'W · Writing Desk & Window';
    activeWall = '0.805';
  }
  compassPill.textContent = label;
  document.querySelectorAll('[data-yaw]').forEach((b) => {
    b.classList.toggle('active', b.getAttribute('data-yaw') === activeWall);
  });
}

function render() {
  const dpr = Math.min(window.devicePixelRatio || 1, 2);
  const rect = canvas.getBoundingClientRect();
  const pw = Math.max(1, Math.round(rect.width * dpr));
  const ph = Math.max(1, Math.round(rect.height * dpr));
  if (canvas.width !== pw || canvas.height !== ph) {
    canvas.width = pw;
    canvas.height = ph;
    gl.viewport(0, 0, pw, ph);
  }

  // Smooth inertia / jump easing
  if (!isDragging) {
    if (Math.abs(targetYaw - yaw) > 0.0005) {
      yaw += (targetYaw - yaw) * 0.14;
    } else if (Math.abs(yawVelocity) > 0.0002) {
      yaw += yawVelocity;
      targetYaw = yaw;
      yawVelocity *= 0.92;
    }
  }

  const aspect = rect.width / Math.max(1, rect.height);
  const f = 1 / Math.tan((vfovDeg * Math.PI) / 360);

  gl.uniform1i(uTexLoc, 0);
  gl.uniform1f(uAspectLoc, aspect);
  gl.uniform1f(uYawLoc, yaw);
  gl.uniform1f(uPitchLoc, pitch);
  gl.uniform1f(uFocalLoc, f);
  gl.uniform1f(uHalfHeightLoc, CYL_HALF_HEIGHT);
  gl.uniform1f(uCylindricalLoc, cylindricalMode ? 1.0 : 0.0);
  gl.drawArrays(gl.TRIANGLES, 0, 6);

  // Project interactive hotspots onto exact screen coordinates
  for (const hs of HOTSPOTS) {
    const el = hotspotEls.get(hs.id);
    if (!el) continue;

    const objTheta = hs.u * TWO_PI;
    let dTheta = ((objTheta - yaw + Math.PI) % TWO_PI + TWO_PI) % TWO_PI - Math.PI;
    const maxVisAngle = Math.PI * 0.44;

    if (Math.abs(dTheta) > maxVisAngle) {
      el.style.display = 'none';
      continue;
    }

    let sx;
    let sy;
    const yCyl = (hs.v - 0.5) * (2 * CYL_HALF_HEIGHT);
    if (cylindricalMode) {
      sx = f * Math.tan(dTheta);
      const rHoriz = f / Math.cos(dTheta);
      sy = (yCyl - pitch) * rHoriz;
    } else {
      sx = dTheta * f;
      sy = (yCyl - pitch) * f;
    }

    const screenX = (sx / aspect) * 0.5 + 0.5;
    const screenY = sy * 0.5 + 0.5;

    if (screenX < -0.15 || screenX > 1.15 || screenY < 0.08 || screenY > 0.9) {
      el.style.display = 'none';
      continue;
    }

    el.style.display = 'inline-flex';
    el.style.left = `${(screenX * 100).toFixed(2)}%`;
    el.style.top = `${(screenY * 100).toFixed(2)}%`;
    el.classList.toggle('done', hs.isDone());
    el.querySelector('.hotspot-text').textContent = hs.getLabel();
  }

  const normU = ((yaw / TWO_PI) % 1 + 1) % 1;
  updateCompassAndJumps(normU);

  const deg = Math.round(normU * 360);
  const zoomMult = (DEFAULT_VFOV_DEG / vfovDeg).toFixed(2);
  telemetry.textContent = `Heading ${deg}° · Zoom ${zoomMult}× · ${
    cylindricalMode ? 'Cylindrical 360°' : 'Flat Strip'
  }`;

  requestAnimationFrame(render);
}

syncInventory();
requestAnimationFrame(render);
