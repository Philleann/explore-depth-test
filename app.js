// Standalone 5-Plane Multiplane Parallax & Selective Focus Visual Test
// Completely independent of Tombed and scene-packager production code.

const DEFAULT_PLANES = [
  {
    id: 'exterior',
    label: 'Distant exterior',
    depth: 0.0,
    blur: 1.5,
    darkness: 0,
    visible: true,
  },
  {
    id: 'architecture',
    label: 'Background architecture',
    depth: 0.2,
    blur: 0.5,
    darkness: 0,
    visible: true,
  },
  {
    id: 'investigation',
    label: 'Primary investigation area',
    depth: 0.45,
    blur: 0.0,
    darkness: 0,
    visible: true,
  },
  {
    id: 'nearFg',
    label: 'Near foreground',
    depth: 0.75,
    blur: 1.5,
    darkness: 15,
    visible: true,
  },
  {
    id: 'extremeFg',
    label: 'Extreme foreground',
    depth: 1.0,
    blur: 6.0,
    darkness: 55,
    visible: true,
  },
];

const DEFAULT_SETTINGS = {
  masterDepth: true,
  fgZoomClear: true,
  strengthPx: 44,
  damping: 0.1,
  pivotDepth: 0.45,
  overscanScale: 1.12,
};

let settings = { ...DEFAULT_SETTINGS };
let planes = DEFAULT_PLANES.map((p) => ({ ...p }));

// Interactive object states (anchored to their parent depth groups)
const objectStates = {
  painting: 'closed', // closed | open
  safe: 'closed', // closed | open
  passport: 'removed', // removed | inside
  envelope: 'closed', // closed | open
  postcard: 'front', // front | back
};

// Motion state (spring-damped)
let targetTiltX = 0;
let targetTiltY = 0;
let currentTiltX = 0;
let currentTiltY = 0;

// Device tilt calibration
let gyroActive = false;
let neutralGamma = null;
let neutralBeta = null;
let lastRawGamma = 0;
let lastRawBeta = 0;

// Corner stress test state
let stressSweepActive = false;
let stressStartTime = 0;
let lockedCorner = null; // { x, y } | null

// Independent Zoom & Pan state
let zoom = 1.0;
let panX = 0;
let panY = 0;

// DOM refs
const phoneFrame = document.getElementById('phoneFrame');
const sceneViewport = document.getElementById('sceneViewport');
const zoomPanLayer = document.getElementById('zoomPanLayer');
const controlPanel = document.getElementById('controlPanel');
const hudTelemetry = document.getElementById('hudTelemetry');
const planesContainer = document.getElementById('planesContainer');

const btnMasterDepth = document.getElementById('btnMasterDepth');
const chkMasterDepth = document.getElementById('chkMasterDepth');
const chkFgZoomClear = document.getElementById('chkFgZoomClear');
const btnEnableTilt = document.getElementById('btnEnableTilt');
const btnRecenterTilt = document.getElementById('btnRecenterTilt');
const btnOpenDrawer = document.getElementById('btnOpenDrawer');
const btnCloseDrawer = document.getElementById('btnCloseDrawer');
const btnResetDefaults = document.getElementById('btnResetDefaults');
const btnResetView = document.getElementById('btnResetView');
const btnFocusDesk = document.getElementById('btnFocusDesk');
const btnStressSweep = document.getElementById('btnStressSweep');

const rngStrength = document.getElementById('rngStrength');
const valStrength = document.getElementById('valStrength');
const rngDamping = document.getElementById('rngDamping');
const valDamping = document.getElementById('valDamping');
const rngPivot = document.getElementById('rngPivot');
const valPivot = document.getElementById('valPivot');
const rngZoom = document.getElementById('rngZoom');
const valZoom = document.getElementById('valZoom');

function clamp(v, min, max) {
  return Math.max(min, Math.min(max, v));
}

function clampPan() {
  const rect = sceneViewport.getBoundingClientRect();
  const maxPanX = Math.max(0, (rect.width * (zoom - 1)) / 2 + 40);
  const maxPanY = Math.max(0, (rect.height * (zoom - 1)) / 2 + 40);
  panX = clamp(panX, -maxPanX, maxPanX);
  panY = clamp(panY, -maxPanY, maxPanY);
}

// --- Interactive Objects Sync ---
function syncObjectsDom() {
  const show = (id, visible) => {
    document.getElementById(id).classList.toggle('hidden', !visible);
  };

  show('obj-painting-closed', objectStates.painting === 'closed');
  show('obj-painting-open', objectStates.painting === 'open');
  show('obj-safe-closed', objectStates.safe === 'closed');
  show('obj-safe-open', objectStates.safe === 'open');
  show('obj-passport', objectStates.safe === 'open' && objectStates.passport === 'inside');
  show('obj-envelope-closed', objectStates.envelope === 'closed');
  show('obj-envelope-open', objectStates.envelope === 'open');
  show('obj-postcard-front', objectStates.postcard === 'front');
  show('obj-postcard-back', objectStates.postcard === 'back');

  // Safe hotspot becomes tappable once painting is swung open
  show('hs-safe', objectStates.painting === 'open');

  const setChip = (id, text, isOpen) => {
    const el = document.getElementById(id);
    el.textContent = text;
    el.classList.toggle('open', isOpen);
  };

  setChip(
    'chipPainting',
    `Painting: ${objectStates.painting === 'open' ? 'Open' : 'Closed'}`,
    objectStates.painting === 'open',
  );
  setChip(
    'chipSafe',
    `Safe: ${objectStates.safe === 'open' ? 'Open' : 'Closed'}`,
    objectStates.safe === 'open',
  );
  setChip(
    'chipPassport',
    `Passport: ${objectStates.passport === 'inside' ? 'In Safe' : 'Off'}`,
    objectStates.passport === 'inside',
  );
  setChip(
    'chipEnvelope',
    `Envelope: ${objectStates.envelope === 'open' ? 'Open' : 'Closed'}`,
    objectStates.envelope === 'open',
  );
  setChip(
    'chipPostcard',
    `Postcard: ${objectStates.postcard === 'back' ? 'Back' : 'Front'}`,
    objectStates.postcard === 'back',
  );
}

function togglePainting() {
  objectStates.painting = objectStates.painting === 'closed' ? 'open' : 'closed';
  syncObjectsDom();
}
function toggleSafe() {
  objectStates.safe = objectStates.safe === 'closed' ? 'open' : 'closed';
  if (objectStates.safe === 'open' && objectStates.painting === 'closed') {
    objectStates.painting = 'open';
  }
  syncObjectsDom();
}
function togglePassport() {
  objectStates.passport = objectStates.passport === 'inside' ? 'removed' : 'inside';
  if (objectStates.passport === 'inside') {
    objectStates.painting = 'open';
    objectStates.safe = 'open';
  }
  syncObjectsDom();
}
function toggleEnvelope() {
  objectStates.envelope = objectStates.envelope === 'closed' ? 'open' : 'closed';
  syncObjectsDom();
}
function togglePostcard() {
  objectStates.postcard = objectStates.postcard === 'front' ? 'back' : 'front';
  syncObjectsDom();
}

document.getElementById('chipPainting').addEventListener('click', togglePainting);
document.getElementById('chipSafe').addEventListener('click', toggleSafe);
document.getElementById('chipPassport').addEventListener('click', togglePassport);
document.getElementById('chipEnvelope').addEventListener('click', toggleEnvelope);
document.getElementById('chipPostcard').addEventListener('click', togglePostcard);

document.getElementById('hs-painting').addEventListener('click', (e) => {
  e.stopPropagation();
  togglePainting();
});
document.getElementById('hs-safe').addEventListener('click', (e) => {
  e.stopPropagation();
  toggleSafe();
});
document.getElementById('hs-envelope').addEventListener('click', (e) => {
  e.stopPropagation();
  toggleEnvelope();
});
document.getElementById('hs-postcard').addEventListener('click', (e) => {
  e.stopPropagation();
  togglePostcard();
});

// --- Build Per-Plane Controls UI ---
function renderPlanesPanel() {
  planesContainer.innerHTML = '';
  // Display top-to-bottom (Extreme foreground at top, Distant exterior at bottom, Photoshop order)
  for (const plane of [...planes].reverse()) {
    const card = document.createElement('div');
    card.className = `plane-card ${plane.visible ? '' : 'hidden-plane'}`;

    card.innerHTML = `
      <div class="plane-card-head">
        <label>
          <input type="checkbox" data-vis="${plane.id}" ${plane.visible ? 'checked' : ''} />
          <span>${plane.label}</span>
        </label>
        <span class="plane-pill" data-pill="${plane.id}">d ${plane.depth.toFixed(2)}</span>
      </div>
      <div class="slider-row">
        <div class="slider-label">
          <span>Depth</span>
          <span class="mono" data-dval="${plane.id}">${plane.depth.toFixed(2)}</span>
        </div>
        <input type="range" data-depth="${plane.id}" min="0" max="1" step="0.05" value="${plane.depth}" />
      </div>
      <div class="slider-row">
        <div class="slider-label">
          <span>Blur</span>
          <span class="mono" data-bval="${plane.id}">${plane.blur.toFixed(1)} px</span>
        </div>
        <input type="range" data-blur="${plane.id}" min="0" max="18" step="0.5" value="${plane.blur}" />
      </div>
      <div class="slider-row">
        <div class="slider-label">
          <span>Darkness</span>
          <span class="mono" data-kval="${plane.id}">${plane.darkness}%</span>
        </div>
        <input type="range" data-dark="${plane.id}" min="0" max="85" step="5" value="${plane.darkness}" />
      </div>
    `;

    card.querySelector(`[data-vis="${plane.id}"]`).addEventListener('change', (e) => {
      plane.visible = e.target.checked;
      card.classList.toggle('hidden-plane', !plane.visible);
    });
    card.querySelector(`[data-depth="${plane.id}"]`).addEventListener('input', (e) => {
      plane.depth = Number(e.target.value);
      card.querySelector(`[data-dval="${plane.id}"]`).textContent = plane.depth.toFixed(2);
      card.querySelector(`[data-pill="${plane.id}"]`).textContent = `d ${plane.depth.toFixed(2)}`;
    });
    card.querySelector(`[data-blur="${plane.id}"]`).addEventListener('input', (e) => {
      plane.blur = Number(e.target.value);
      card.querySelector(`[data-bval="${plane.id}"]`).textContent = `${plane.blur.toFixed(1)} px`;
    });
    card.querySelector(`[data-dark="${plane.id}"]`).addEventListener('input', (e) => {
      plane.darkness = Number(e.target.value);
      card.querySelector(`[data-kval="${plane.id}"]`).textContent = `${plane.darkness}%`;
    });

    planesContainer.appendChild(card);
  }
}

// --- Master Switch & Global Controls ---
function syncMasterUi() {
  chkMasterDepth.checked = settings.masterDepth;
  btnMasterDepth.textContent = settings.masterDepth ? 'Depth: ON' : 'Depth: FLAT';
  btnMasterDepth.classList.toggle('active', settings.masterDepth);
}

btnMasterDepth.addEventListener('click', () => {
  settings.masterDepth = !settings.masterDepth;
  syncMasterUi();
});
chkMasterDepth.addEventListener('change', (e) => {
  settings.masterDepth = e.target.checked;
  syncMasterUi();
});
chkFgZoomClear.addEventListener('change', (e) => {
  settings.fgZoomClear = e.target.checked;
});

rngStrength.addEventListener('input', (e) => {
  settings.strengthPx = Number(e.target.value);
  valStrength.textContent = `${settings.strengthPx} px`;
});
rngDamping.addEventListener('input', (e) => {
  settings.damping = Number(e.target.value);
  valDamping.textContent = settings.damping.toFixed(2);
});
rngPivot.addEventListener('input', (e) => {
  settings.pivotDepth = Number(e.target.value);
  valPivot.textContent = settings.pivotDepth.toFixed(2);
});
rngZoom.addEventListener('input', (e) => {
  zoom = Number(e.target.value);
  clampPan();
  valZoom.textContent = `${zoom.toFixed(2)}×`;
});

btnResetView.addEventListener('click', () => {
  zoom = 1.0;
  panX = 0;
  panY = 0;
  rngZoom.value = '1';
  valZoom.textContent = '1.00×';
});

btnFocusDesk.addEventListener('click', () => {
  zoom = 1.85;
  panX = 0;
  panY = -125;
  clampPan();
  rngZoom.value = String(zoom);
  valZoom.textContent = `${zoom.toFixed(2)}×`;
});

btnResetDefaults.addEventListener('click', () => {
  settings = { ...DEFAULT_SETTINGS };
  planes = DEFAULT_PLANES.map((p) => ({ ...p }));
  objectStates.painting = 'closed';
  objectStates.safe = 'closed';
  objectStates.passport = 'removed';
  objectStates.envelope = 'closed';
  objectStates.postcard = 'front';
  zoom = 1.0;
  panX = 0;
  panY = 0;
  stressSweepActive = false;
  lockedCorner = null;
  targetTiltX = 0;
  targetTiltY = 0;
  btnStressSweep.classList.remove('running');
  btnStressSweep.textContent = 'Run Full Perimeter Sweep';

  rngStrength.value = String(settings.strengthPx);
  valStrength.textContent = `${settings.strengthPx} px`;
  rngDamping.value = String(settings.damping);
  valDamping.textContent = settings.damping.toFixed(2);
  rngPivot.value = String(settings.pivotDepth);
  valPivot.textContent = settings.pivotDepth.toFixed(2);
  rngZoom.value = '1';
  valZoom.textContent = '1.00×';
  chkFgZoomClear.checked = settings.fgZoomClear;

  syncMasterUi();
  syncObjectsDom();
  renderPlanesPanel();
});

// Mobile Drawer Toggle
btnOpenDrawer.addEventListener('click', () => controlPanel.classList.add('open'));
btnCloseDrawer.addEventListener('click', () => controlPanel.classList.remove('open'));

// --- Corner Stress Test ---
btnStressSweep.addEventListener('click', () => {
  stressSweepActive = !stressSweepActive;
  lockedCorner = null;
  if (stressSweepActive) {
    stressStartTime = performance.now();
    btnStressSweep.classList.add('running');
    btnStressSweep.textContent = 'Stop Perimeter Sweep';
  } else {
    targetTiltX = 0;
    targetTiltY = 0;
    btnStressSweep.classList.remove('running');
    btnStressSweep.textContent = 'Run Full Perimeter Sweep';
  }
});

document.querySelectorAll('[data-corner]').forEach((btn) => {
  btn.addEventListener('click', () => {
    const [cx, cy] = btn.getAttribute('data-corner').split(',').map(Number);
    stressSweepActive = false;
    btnStressSweep.classList.remove('running');
    btnStressSweep.textContent = 'Run Full Perimeter Sweep';
    if (cx === 0 && cy === 0) {
      lockedCorner = null;
      targetTiltX = 0;
      targetTiltY = 0;
    } else {
      lockedCorner = { x: cx, y: cy };
      targetTiltX = cx;
      targetTiltY = cy;
    }
  });
});

// --- Desktop Mouse Parallax ---
phoneFrame.addEventListener('pointermove', (e) => {
  if (e.pointerType !== 'mouse' || gyroActive || stressSweepActive || lockedCorner) return;
  const rect = phoneFrame.getBoundingClientRect();
  const nx = ((e.clientX - rect.left) / rect.width) * 2 - 1;
  const ny = ((e.clientY - rect.top) / rect.height) * 2 - 1;
  targetTiltX = clamp(nx, -1, 1);
  targetTiltY = clamp(ny, -1, 1);
});

phoneFrame.addEventListener('pointerleave', () => {
  if (gyroActive || stressSweepActive || lockedCorner) return;
  targetTiltX = 0;
  targetTiltY = 0;
});

// --- Mobile Device Orientation + Automatic Neutral Calibration ---
function handleDeviceOrientation(e) {
  if (e.gamma === null || e.beta === null) return;
  lastRawGamma = e.gamma;
  lastRawBeta = e.beta;

  // Auto-calibrate neutral to whatever angle the player is holding the phone
  if (neutralGamma === null || neutralBeta === null) {
    neutralGamma = e.gamma;
    neutralBeta = e.beta;
  }

  if (stressSweepActive || lockedCorner) return;

  const maxAngle = 22; // Restrained +/-22 deg physical tilt -> full range
  const dGamma = e.gamma - neutralGamma;
  const dBeta = e.beta - neutralBeta;

  // Subtle deadzone (1.5 deg) so resting hands don't cause jitter
  const deadzone = (val, dz) => {
    if (Math.abs(val) < dz) return 0;
    return val - Math.sign(val) * dz;
  };

  targetTiltX = clamp(deadzone(dGamma, 1.5) / maxAngle, -1, 1);
  targetTiltY = clamp(deadzone(dBeta, 1.5) / maxAngle, -1, 1);
}

async function enableDeviceTilt() {
  if (typeof DeviceOrientationEvent === 'undefined') {
    btnEnableTilt.textContent = 'No Gyro Found';
    return;
  }

  try {
    if (typeof DeviceOrientationEvent.requestPermission === 'function') {
      const state = await DeviceOrientationEvent.requestPermission();
      if (state !== 'granted') {
        btnEnableTilt.textContent = 'Tilt Denied';
        return;
      }
    }
    neutralGamma = null;
    neutralBeta = null;
    gyroActive = true;
    window.addEventListener('deviceorientation', handleDeviceOrientation);
    btnEnableTilt.classList.add('hidden');
    btnRecenterTilt.classList.remove('hidden');
  } catch {
    btnEnableTilt.textContent = 'Tilt Blocked';
  }
}

btnEnableTilt.addEventListener('click', () => void enableDeviceTilt());
btnRecenterTilt.addEventListener('click', () => {
  neutralGamma = lastRawGamma;
  neutralBeta = lastRawBeta;
  targetTiltX = 0;
  targetTiltY = 0;
});

// Hide "Enable Tilt" on non-touch desktop browsers (mouse parallax is already active)
if (!('ontouchstart' in window) && navigator.maxTouchPoints === 0) {
  btnEnableTilt.classList.add('hidden');
}

// --- Independent Pinch Zoom & Drag Pan ---
const activePointers = new Map();
let isDraggingPan = false;
let panStart = { x: 0, y: 0, origPanX: 0, origPanY: 0 };
let pinchStartDist = 0;
let pinchStartZoom = 1;

sceneViewport.addEventListener(
  'wheel',
  (e) => {
    e.preventDefault();
    const factor = e.deltaY < 0 ? 1.09 : 1 / 1.09;
    zoom = clamp(zoom * factor, 1.0, 2.6);
    clampPan();
    rngZoom.value = String(Number(zoom.toFixed(2)));
    valZoom.textContent = `${zoom.toFixed(2)}×`;
  },
  { passive: false },
);

sceneViewport.addEventListener('pointerdown', (e) => {
  if (e.target.closest('button')) return;
  activePointers.set(e.pointerId, { x: e.clientX, y: e.clientY });
  sceneViewport.setPointerCapture(e.pointerId);

  if (activePointers.size === 1) {
    isDraggingPan = true;
    sceneViewport.classList.add('panning');
    panStart = { x: e.clientX, y: e.clientY, origPanX: panX, origPanY: panY };
  } else if (activePointers.size === 2) {
    isDraggingPan = false;
    const pts = Array.from(activePointers.values());
    pinchStartDist = Math.hypot(pts[1].x - pts[0].x, pts[1].y - pts[0].y);
    pinchStartZoom = zoom;
  }
});

sceneViewport.addEventListener('pointermove', (e) => {
  if (!activePointers.has(e.pointerId)) return;
  activePointers.set(e.pointerId, { x: e.clientX, y: e.clientY });

  if (activePointers.size === 2 && pinchStartDist > 0) {
    const pts = Array.from(activePointers.values());
    const dist = Math.hypot(pts[1].x - pts[0].x, pts[1].y - pts[0].y);
    zoom = clamp(pinchStartZoom * (dist / pinchStartDist), 1.0, 2.6);
    clampPan();
    rngZoom.value = String(Number(zoom.toFixed(2)));
    valZoom.textContent = `${zoom.toFixed(2)}×`;
  } else if (activePointers.size === 1 && isDraggingPan) {
    panX = panStart.origPanX + (e.clientX - panStart.x);
    panY = panStart.origPanY + (e.clientY - panStart.y);
    clampPan();
  }
});

function endPointer(e) {
  activePointers.delete(e.pointerId);
  if (activePointers.size < 2) pinchStartDist = 0;
  if (activePointers.size === 0) {
    isDraggingPan = false;
    sceneViewport.classList.remove('panning');
  }
}

sceneViewport.addEventListener('pointerup', endPointer);
sceneViewport.addEventListener('pointercancel', endPointer);

// --- 60fps Animation Loop ---
function tick(now) {
  if (stressSweepActive) {
    // Smooth 8-second perimeter sweep through all 4 corners at maximum movement
    const t = ((now - stressStartTime) % 8000) / 8000;
    const waypoints = [
      [-1, -1],
      [1, -1],
      [1, 1],
      [-1, 1],
      [-1, -1],
    ];
    const seg = t * 4;
    const idx = Math.floor(seg);
    const frac = seg - idx;
    const a = waypoints[idx];
    const b = waypoints[idx + 1];
    targetTiltX = a[0] + (b[0] - a[0]) * frac;
    targetTiltY = a[1] + (b[1] - a[1]) * frac;
  }

  // Smooth spring-damper settling
  const alpha = settings.masterDepth ? settings.damping : 0.25;
  const goalX = settings.masterDepth ? targetTiltX : 0;
  const goalY = settings.masterDepth ? targetTiltY : 0;

  currentTiltX += (goalX - currentTiltX) * alpha;
  currentTiltY += (goalY - currentTiltY) * alpha;

  // Apply independent Zoom & Pan to outer layer
  zoomPanLayer.style.transform = `translate3d(${panX.toFixed(1)}px, ${panY.toFixed(1)}px, 0) scale(${zoom.toFixed(4)})`;

  // Apply per-plane opposing parallax, blur, darkness, and foreground zoom-clearing
  const zoomDelta = Math.max(0, zoom - 1);

  for (const plane of planes) {
    const el = document.getElementById(`plane-${plane.id}`);
    if (!el) continue;

    if (!plane.visible) {
      el.style.display = 'none';
      continue;
    }
    el.style.display = 'block';

    if (!settings.masterDepth) {
      el.style.transform = 'translate3d(0, 0, 0) scale(1.02)';
      el.style.filter = 'none';
      el.style.opacity = '1';
      continue;
    }

    const relDepth = plane.depth - settings.pivotDepth;
    const tx = relDepth * settings.strengthPx * currentTiltX;
    const ty = relDepth * settings.strengthPx * currentTiltY;

    // Foreground moves physically outward past frame edges as player zooms into investigation plane
    let extraScale = 1;
    let extraBlur = 0;
    let opacity = 1;

    if (settings.fgZoomClear && relDepth > 0 && zoomDelta > 0) {
      const clearFactor = clamp(zoomDelta / 1.2, 0, 1);
      extraScale = 1 + clearFactor * relDepth * 0.95;
      extraBlur = clearFactor * relDepth * 6;
      opacity = clamp(1 - clearFactor * relDepth * 1.15, 0.08, 1);
    }

    const totalScale = settings.overscanScale * extraScale;
    el.style.transform = `translate3d(${tx.toFixed(2)}px, ${ty.toFixed(2)}px, 0) scale(${totalScale.toFixed(4)})`;

    const blurPx = Math.max(0, plane.blur + extraBlur);
    const brightness = clamp(1 - plane.darkness / 100, 0.1, 1);
    const filters = [];
    if (blurPx > 0.05) filters.push(`blur(${blurPx.toFixed(1)}px)`);
    if (brightness < 0.99) filters.push(`brightness(${brightness.toFixed(2)})`);
    el.style.filter = filters.length > 0 ? filters.join(' ') : 'none';
    el.style.opacity = opacity.toFixed(3);
  }

  hudTelemetry.textContent = `${gyroActive ? 'Gyro' : 'Mouse'} ${currentTiltX.toFixed(2)}, ${currentTiltY.toFixed(2)} · Zoom ${zoom.toFixed(2)}×`;

  requestAnimationFrame(tick);
}

// Init
syncMasterUi();
syncObjectsDom();
renderPlanesPanel();
requestAnimationFrame(tick);
