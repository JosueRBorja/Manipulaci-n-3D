import * as THREE from "./vendor/three/three.module.js";
import { clamp, pinchState, pairPose, angleDelta } from "./gestos.mjs";
import { animateConnectedWorld } from "./mundo-red.js";
import { model, ball, material } from "./modelos.js";
import { HandTracker, TrackingWatchdog } from "./seguimiento.mjs";
import { InteractionState } from "./interaccion.mjs";
import { WorkerDetector } from "./detector-cliente.mjs";
import { SceneHistory } from "./historial.mjs";
import {
  snapshotObject,
  applyObjectSnapshot,
  snapshotScene,
  validateScene,
} from "./escena.mjs";
import { changeLayout, scanHologram, animateHologram } from "./holograma.js";
import { connectHandMenu } from "./controles-mano.mjs";

const $ = (id) => document.getElementById(id);
const palette = ["#8de5cd", "#b4a2ee", "#93c2f9", "#f0b999", "#f18bad"];
const labels = {
  neuron: "Neurona",
  atom: "Átomo",
  sphere: "Esfera",
  world: "Mundo conectado",
  holo: "Maqueta holográfica",
};
const descriptions = {
  neuron: "Modelo ilustrativo · soma, dendritas y axón",
  atom: "Modelo ilustrativo · núcleo y órbitas",
  sphere: "Volumen geométrico · superficie continua",
  world: "18 nodos · 23 conexiones · señales en movimiento",
};
const objects = [],
  links = [],
  pulses = [];
descriptions.holo = "Maqueta generada · 80 piezas editables";
let selectedPart = null;
let selected,
  mode = "move",
  serial = 0,
  stroke = null,
  pointerDown = false,
  toastTimer;
const interaction = new InteractionState(),
  tracker = new HandTracker(),
  watchdog = new TrackingWatchdog(),
  history = new SceneHistory();
let historyReady = false,
  restoring = false,
  editTransaction = false,
  saveTimer,
  wheelTimer,
  lastReadout = "";
const pulsedLastFrame = new Set(),
  storageKey = "neuro.scene.v1";
let saveFailureWarned = false;
let detector = null,
  stream = null,
  cameraBusy = false,
  lastVideoTime = -1,
  lastCapture = 0;
const hands = new Map();
const handMenu = connectHandMenu({
  document,
  viewport: () => ({ width: innerWidth, height: innerHeight }),
  onRelease: () => release(),
  onRangeStart: () => {
    release();
    editTransaction = true;
    interaction.menu(true, true);
  },
  onRangeEnd: () => release(),
  onHint: (text) => setText("hand-menu-hint", text),
});
const video = $("video"),
  overlay = $("hands-overlay"),
  ctx = overlay.getContext("2d");
const preview = $("preview-overlay"),
  previewCtx = preview.getContext("2d");
const scene = new THREE.Scene();
scene.background = new THREE.Color("#090f19");
scene.fog = new THREE.FogExp2("#090f19", 0.035);
const camera = new THREE.PerspectiveCamera(
  48,
  innerWidth / innerHeight,
  0.1,
  80,
);
camera.position.set(0, 0, 13);
let renderer;
try {
  renderer = new THREE.WebGLRenderer({ antialias: true });
} catch (error) {
  const message = document.createElement("p");
  message.className = "render-error";
  message.setAttribute("role", "alert");
  message.textContent =
    "Este navegador no pudo iniciar WebGL. Activa la aceleración por hardware o prueba Chrome o Edge.";
  $("viewport").append(message);
  $("camera-button").disabled = true;
  console.error(error);
  throw error;
}
renderer.setPixelRatio(Math.min(devicePixelRatio, 2));
renderer.setSize(innerWidth, innerHeight);
renderer.outputColorSpace = THREE.SRGBColorSpace;
$("viewport").append(renderer.domElement);
scene.add(new THREE.HemisphereLight(0xd5f8ff, 0x192539, 2));
const key = new THREE.DirectionalLight(0xffffff, 2.7);
key.position.set(3, 6, 8);
scene.add(key);
const rim = new THREE.PointLight(0x76e6ce, 35, 25);
rim.position.set(-4, 2, 4);
scene.add(rim);
const grid = new THREE.GridHelper(40, 50, 0x294940, 0x182737);
grid.position.y = -2.6;
scene.add(grid);
const stars = [];
for (let i = 0; i < 280; i++)
  stars.push(
    Math.sin(i * 127.1) * 16,
    Math.cos(i * 311.7) * 10,
    -4 - Math.abs(Math.sin(i * 74.7)) * 12,
  );
const starGeometry = new THREE.BufferGeometry();
starGeometry.setAttribute(
  "position",
  new THREE.Float32BufferAttribute(stars, 3),
);
scene.add(
  new THREE.Points(
    starGeometry,
    new THREE.PointsMaterial({
      color: 0x72948f,
      size: 0.025,
      transparent: true,
      opacity: 0.45,
    }),
  ),
);
const selectionRing = new THREE.Mesh(
  new THREE.TorusGeometry(1, 0.008, 6, 120),
  new THREE.MeshBasicMaterial({
    color: 0x8de5cd,
    transparent: true,
    opacity: 0.45,
    depthTest: false,
  }),
);
scene.add(selectionRing);
const raycaster = new THREE.Raycaster(),
  ndc = new THREE.Vector2();
raycaster.params.Line.threshold = 0.035;
raycaster.params.Points.threshold = 0.06;
const unitZ = new THREE.Vector3(0, 0, 1);

function notify(message) {
  $("toast").textContent = message;
  $("toast").hidden = false;
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => ($("toast").hidden = true), 3200);
}
function addObject(
  type,
  position,
  color = palette[objects.length % palette.length],
) {
  if (objects.length >= 12) {
    notify("El laboratorio admite hasta 12 objetos.");
    return null;
  }
  release();
  const object = new THREE.Group();
  object.userData = {
    type,
    color,
    id: ++serial,
    name: `${labels[type]} ${String(serial).padStart(2, "0")}`,
  };
  object.add(model(type, color));
  const drawing = new THREE.Group();
  object.add(drawing);
  object.userData.drawing = drawing;
  object.position.copy(
    position ||
      new THREE.Vector3(
        ((objects.length % 3) - 1) * 1.3,
        (objects.length % 2) * 0.6,
        0,
      ),
  );
  object.userData.pulseMaterials = new Map();
  object.children[0].traverse((child) => {
    if (child.material?.emissiveIntensity !== undefined)
      object.userData.pulseMaterials.set(
        child.material,
        child.material.emissiveIntensity,
      );
  });
  scene.add(object);
  objects.push(object);
  select(object);
  return object;
}
function select(object) {
  release();
  selectedPart = null;
  selected = object;
  renderList();
  updateInspector();
}
function renderList() {
  $("object-list").replaceChildren();
  $("object-count").textContent = objects.length;
  for (const object of objects) {
    const button = document.createElement("button");
    button.textContent = object.userData.name;
    button.classList.toggle("active", object === selected);
    button.setAttribute("aria-pressed", object === selected);
    const tag = document.createElement("span");
    tag.textContent = object === selected ? "Seleccionado" : "3D";
    button.append(tag);
    button.onclick = () => select(object);
    $("object-list").append(button);
  }
}
function updateInspector() {
  $("holo-controls").hidden = selected?.userData.type !== "holo";
  $("part-name").textContent = selectedPart
    ? `Pieza ${selectedPart.userData.holoPart + 1} seleccionada`
    : "Manipulando la maqueta completa";
  $("hide-part").disabled = !selectedPart;
  $("selected-name").textContent = selected?.userData.name || "Sin selección";
  $("selected-description").textContent = selected
    ? descriptions[selected.userData.type]
    : "Añade un objeto para comenzar.";
  if (selected?.userData.type === "holo") {
    const data = selected.children[0].userData;
    $("selected-description").textContent =
      `Maqueta generada · ${data.parts.filter((p) => p.visible).length} / 80 piezas visibles`;
    document
      .querySelectorAll("[data-layout]")
      .forEach((button) =>
        button.classList.toggle(
          "active",
          button.dataset.layout === data.layout,
        ),
      );
  }
  for (const id of [
    "duplicate",
    "delete",
    "pulse",
    "depth",
    "clear-drawing",
    "center",
  ])
    $(id).disabled = !selected;
  for (const button of $("colors").children) {
    button.disabled = !selected;
    button.classList.toggle(
      "active",
      button.dataset.color === selected?.userData.color,
    );
  }
  updateReadout();
}
function setText(id, text) {
  const element = $(id);
  if (element.textContent !== text) element.textContent = text;
}
function updateReadout() {
  const target = selectedPart || selected;
  const key = [
    selected?.userData.id,
    selectedPart?.userData.holoPart,
    target?.scale.x,
    target?.position.z,
    selected?.position.z,
  ].join(":");
  if (key === lastReadout) return;
  lastReadout = key;
  setText("scale-value", target ? target.scale.x.toFixed(2) + "×" : "—");
  setText("depth-value", target ? target.position.z.toFixed(1) : "—");
  setText(
    "depth-label",
    selectedPart ? "Profundidad del conjunto" : "Acercar / alejar",
  );
  if (selected) $("depth").value = selected.position.z;
}
function dispose(object) {
  const geometries = new Set(),
    materials = new Set();
  object.traverse((child) => {
    if (child.geometry) geometries.add(child.geometry);
    if (child.material)
      (Array.isArray(child.material)
        ? child.material
        : [child.material]
      ).forEach((m) => materials.add(m));
  });
  const textures = new Set();
  materials.forEach((m) => {
    if (m.map) textures.add(m.map);
  });
  textures.forEach((t) => t.dispose());
  geometries.forEach((g) => g.dispose());
  materials.forEach((m) => m.dispose());
  object.removeFromParent();
}
function deleteObject(object) {
  release();
  for (let i = links.length - 1; i >= 0; i--)
    if (links[i].a === object || links[i].b === object) {
      dispose(links[i].line);
      dispose(links[i].dot);
      links.splice(i, 1);
    }
  dispose(object);
  objects.splice(objects.indexOf(object), 1);
  select(objects.at(-1) || null);
}
function connect(a, b) {
  const geometry = new THREE.BufferGeometry().setFromPoints([
    a.position,
    b.position,
  ]);
  const line = new THREE.Line(
    geometry,
    new THREE.LineBasicMaterial({
      color: 0x75bba9,
      transparent: true,
      opacity: 0.45,
    }),
  );
  scene.add(line);
  const dot = ball(scene, 0.065, a.position, material("#c6ffe8"));
  dot.visible = false;
  links.push({ a, b, line, dot });
}
function network() {
  if (objects.length > 9) {
    notify("Necesitas tres espacios libres para añadir una red.");
    return;
  }
  const a = addObject("neuron", new THREE.Vector3(-2.2, 0.5, 0), palette[0]);
  const b = addObject("neuron", new THREE.Vector3(0.7, 1, -0.8), palette[1]);
  const c = addObject("neuron", new THREE.Vector3(1.5, -1, 0), palette[2]);
  [a, b, c].forEach((o) => o.scale.setScalar(0.62));
  connect(a, b);
  connect(b, c);
  connect(c, a);
  select(a);
}
function reset() {
  while (objects.length) deleteObject(objects.at(-1));
  pulses.length = 0;
  addObject("holo", new THREE.Vector3(), palette[0]);
  setMode("move");
}
for (const color of palette) {
  const button = document.createElement("button");
  button.style.background = color;
  button.dataset.color = color;
  button.setAttribute("aria-label", `Color ${color}`);
  button.onclick = () => {
    if (!selected) return;
    selected.userData.color = color;
    selected.children[0].traverse((child) => {
      if (child.material && !child.userData.preserveColor) {
        child.material.color?.set(color);
        child.material.emissive?.set(color);
        if (child.material.uniforms?.tint)
          child.material.uniforms.tint.value.set(color);
      }
    });
    updateInspector();
  };
  $("colors").append(button);
}
document
  .querySelectorAll("[data-add]")
  .forEach(
    (button) =>
      (button.onclick = () =>
        addObject(
          button.dataset.add,
          button.dataset.add === "world" ? new THREE.Vector3() : undefined,
        )),
  );
document.querySelectorAll("[data-scroll-panel]").forEach(
  (button) =>
    (button.onclick = () => {
      const panel = document.querySelector("." + button.dataset.scrollPanel);
      panel.scrollBy({
        top: Number(button.dataset.scrollDirection) * 140,
        behavior: "smooth",
      });
    }),
);
document.querySelectorAll("[data-layout]").forEach(
  (button) =>
    (button.onclick = () => {
      if (selected?.userData.type !== "holo") return;
      release();
      selectedPart = null;
      changeLayout(
        selected.children[0],
        button.dataset.layout,
        performance.now(),
      );
      updateInspector();
      document
        .querySelectorAll("[data-layout]")
        .forEach((b) => b.classList.toggle("active", b === button));
      notify(
        {
          city: "Reconstruyendo la maqueta",
          sphere: "Transformando las piezas en una esfera",
          explode: "Separando las piezas",
        }[button.dataset.layout],
      );
    }),
);
$("scan-holo").onclick = () => {
  if (selected?.userData.type === "holo") {
    scanHologram(selected.children[0], performance.now());
    notify("Barrido visual de la maqueta generada");
  }
};
$("hide-part").onclick = () => {
  if (selectedPart) {
    release();
    selectedPart.visible = false;
    selected.children[0].userData.dirty = true;
    selectedPart = null;
    updateInspector();
  }
};
$("restore-parts").onclick = () => {
  if (selected?.userData.type === "holo") {
    release();
    selected.children[0].userData.parts.forEach((p) => (p.visible = true));
    selected.children[0].userData.dirty = true;
    selectedPart = null;
    updateInspector();
  }
};
$("whole-model").onclick = () => {
  release();
  selectedPart = null;
  $("edit-parts").checked = false;
  updateInspector();
};
$("edit-parts").onchange = () => {
  release();
  selectedPart = null;
  updateInspector();
};
$("network").onclick = network;
$("reset").onclick = reset;
$("delete").onclick = () => {
  if (selected) deleteObject(selected);
};
$("duplicate").onclick = () => {
  if (!selected) return;
  release();
  const source = selected,
    saved = snapshotObject(source),
    connected = links
      .filter((link) => link.a === source || link.b === source)
      .map((link) => (link.a === source ? link.b : link.a));
  const copy = addObject(saved.type, source.position.clone(), saved.color);
  if (!copy) return;
  saved.id = copy.userData.id;
  saved.name = copy.userData.name;
  saved.transform.position[0] += 0.6;
  saved.transform.position[1] -= 0.35;
  applyObjectSnapshot(copy, saved);
  connected.forEach((other) => connect(copy, other));
  select(copy);
};
$("center").onclick = () => {
  release();
  if (selected) {
    selected.position.set(0, 0, 0);
    selected.rotation.set(0, 0, 0);
    selected.scale.setScalar(1);
    updateReadout();
  }
};
$("depth").onpointerdown = () => {
  release();
  editTransaction = true;
};
$("depth").oninput = (event) => {
  if (selected) selected.position.z = Number(event.target.value);
  updateReadout();
  if (!editTransaction) commitScene();
};
$("depth").onchange = () => release();
$("depth").addEventListener("pointerup", () => release());
$("clear-drawing").onclick = () => {
  release();
  if (selected)
    for (const child of [...selected.userData.drawing.children]) dispose(child);
};
$("pulse").onclick = () => {
  if (selected) {
    pulses.push({ object: selected, start: performance.now() });
    if (pulses.length > 12) pulses.shift();
  }
};
function setMode(next) {
  release();
  mode = next;
  document.querySelectorAll("[data-mode]").forEach((button) => {
    const active = button.dataset.mode === mode;
    button.classList.toggle("active", active);
    button.setAttribute("aria-pressed", active);
  });
  setText(
    "interaction-status",
    {
      move: "Pinza y arrastra para mover",
      rotate: "Pinza y mueve la mano para rotar",
      draw: "Pinza para dibujar junto al objeto seleccionado",
    }[mode],
  );
}
document
  .querySelectorAll("[data-mode]")
  .forEach((button) => (button.onclick = () => setMode(button.dataset.mode)));
addEventListener("keydown", (event) => {
  if (["INPUT", "TEXTAREA"].includes(event.target.tagName)) return;
  if (
    (event.ctrlKey || event.metaKey) &&
    ["z", "y"].includes(event.key.toLowerCase())
  ) {
    event.preventDefault();
    navigateHistory(
      event.key.toLowerCase() === "y" || event.shiftKey ? "redo" : "undo",
    );
    return;
  }
  if (event.key === "Escape") release();
  if (["1", "2", "3"].includes(event.key))
    setMode(["move", "rotate", "draw"][Number(event.key) - 1]);
});

function cast(point) {
  ndc.set(point.x * 2 - 1, 1 - point.y * 2);
  raycaster.setFromCamera(ndc, camera);
}
function planePoint(point, z) {
  cast(point);
  return raycaster.ray.intersectPlane(
    new THREE.Plane(unitZ, -z),
    new THREE.Vector3(),
  );
}
function pick(point) {
  cast(point);
  scene.updateMatrixWorld(true);
  const hit = raycaster.intersectObjects(objects, true).find((hit) => {
    let node = hit.object;
    if (
      node.userData.holoInstances &&
      !node.parent.userData.parts[hit.instanceId]?.visible
    )
      return false;
    while (node) {
      if (!node.visible || node.userData.decoration) return false;
      node = node.parent;
    }
    return true;
  });
  if (!hit) return null;
  let part = hit.object.userData.holoInstances
    ? hit.object.parent.userData.parts[hit.instanceId]
    : hit.object;
  while (part && part.userData.holoPart === undefined) part = part.parent;
  let object = hit.object;
  while (object && !objects.includes(object)) object = object.parent;
  return { object, part };
}
function overUI(point) {
  const element = document.elementFromPoint(
    point.x * innerWidth,
    point.y * innerHeight,
  );
  return element && element !== renderer.domElement;
}
function release() {
  const changed = editTransaction;
  interaction.reset();
  stroke = null;
  pointerDown = false;
  editTransaction = false;
  setText("interaction-status", "Listo para explorar");
  if (changed) commitScene();
}
function startGrab(point, tool = mode, source = "hand") {
  if (overUI(point)) return false;
  if (tool !== "draw") {
    const hit = pick(point);
    if (!hit) return false;
    select(hit.object);
    if (hit.part && $("edit-parts").checked) {
      selectedPart = hit.part;
      selected.children[0].userData.transition = null;
      updateInspector();
    }
  }
  if (!selected) return false;
  const target = selectedPart || selected;
  target.updateWorldMatrix(true, false);
  const z = target.getWorldPosition(new THREE.Vector3()).z;
  const origin = planePoint(point, z);
  if (!origin) return false;
  if (selectedPart) target.parent.worldToLocal(origin);
  interaction.grab = {
    object: target,
    source,
    tool,
    start: { ...point },
    origin,
    planeZ: z,
    position: target.position.clone(),
    rotation: target.rotation.clone(),
    scale: target.scale.x,
    part: !!selectedPart,
    baseScale: target.scale.clone(),
  };
  editTransaction = true;
  if (tool === "draw") addStrokePoint(point);
  return true;
}
function addStrokePoint(point) {
  if (!selected) return;
  selected.updateWorldMatrix(true, true);
  const world = planePoint(
    point,
    selected.position.z + 0.65 * selected.scale.x,
  );
  if (!world) return;
  const local = selected.worldToLocal(world);
  if (!stroke) {
    const drawing = selected.userData.drawing;
    if (drawing.children.length >= 40) dispose(drawing.children[0]);
    const geometry = new THREE.BufferGeometry();
    geometry.setAttribute(
      "position",
      new THREE.BufferAttribute(new Float32Array(1800 * 3), 3),
    );
    geometry.setDrawRange(0, 0);
    const line = new THREE.Line(
      geometry,
      new THREE.LineBasicMaterial({ color: selected.userData.color }),
    );
    line.frustumCulled = false;
    drawing.add(line);
    stroke = { line, count: 0, last: null };
  }
  if (stroke.last && stroke.last.distanceTo(local) < 0.025) return;
  if (stroke.count >= 1800) {
    stroke = null;
    return;
  }
  const attribute = stroke.line.geometry.attributes.position;
  attribute.setXYZ(stroke.count++, local.x, local.y, local.z);
  attribute.needsUpdate = true;
  stroke.line.geometry.setDrawRange(0, stroke.count);
  stroke.last = local;
}
function updateGrab(point) {
  if (!interaction.grab) return;
  const object = interaction.grab.object;
  if (interaction.grab.tool === "move") {
    const next = planePoint(point, interaction.grab.planeZ);
    if (next) {
      if (interaction.grab.part) object.parent.worldToLocal(next);
      object.position
        .copy(interaction.grab.position)
        .add(next.sub(interaction.grab.origin));
      object.position.x = clamp(object.position.x, -7, 7);
      object.position.y = clamp(object.position.y, -4, 4);
    }
  } else if (interaction.grab.tool === "rotate") {
    object.rotation.x =
      interaction.grab.rotation.x +
      (point.y - interaction.grab.start.y) * Math.PI * 2;
    object.rotation.y =
      interaction.grab.rotation.y +
      (point.x - interaction.grab.start.x) * Math.PI * 2;
  } else if (interaction.grab.tool === "draw") addStrokePoint(point);
  if (interaction.grab.part) selected.children[0].userData.dirty = true;
  setText(
    "interaction-status",
    `${{ move: "Moviendo", rotate: "Rotando", draw: "Dibujando en" }[interaction.grab.tool]} ${interaction.grab.part ? "pieza " + (object.userData.holoPart + 1) : object.userData.name}`,
  );
}
function mousePoint(event) {
  return { x: event.clientX / innerWidth, y: event.clientY / innerHeight };
}
renderer.domElement.addEventListener("pointerdown", (event) => {
  if (event.button !== 0 || stream) return;
  const tool = event.shiftKey ? "rotate" : mode;
  if (startGrab(mousePoint(event), tool, "pointer")) {
    pointerDown = true;
    renderer.domElement.setPointerCapture(event.pointerId);
  }
});
renderer.domElement.addEventListener("pointermove", (event) => {
  if (pointerDown) updateGrab(mousePoint(event));
});
function releasePointer() {
  pointerDown = false;
  if (interaction.grab?.source === "pointer") release();
}
for (const type of ["pointerup", "pointercancel", "lostpointercapture"])
  renderer.domElement.addEventListener(type, releasePointer);
addEventListener("blur", () => {
  pointerDown = false;
  release();
});
renderer.domElement.addEventListener(
  "wheel",
  (event) => {
    event.preventDefault();
    if (selected && !stream) {
      if (!editTransaction) {
        release();
        editTransaction = true;
      }
      selected.scale.setScalar(
        clamp(selected.scale.x * Math.exp(-event.deltaY * 0.001), 0.25, 2.5),
      );
      clearTimeout(wheelTimer);
      wheelTimer = setTimeout(() => release(), 200);
    }
  },
  { passive: false },
);

const connections = [
  [0, 1],
  [1, 2],
  [2, 3],
  [3, 4],
  [0, 5],
  [5, 6],
  [6, 7],
  [7, 8],
  [5, 9],
  [9, 10],
  [10, 11],
  [11, 12],
  [9, 13],
  [13, 14],
  [14, 15],
  [15, 16],
  [13, 17],
  [0, 17],
  [17, 18],
  [18, 19],
  [19, 20],
];
function drawSkeleton(landmarks, color) {
  const w = preview.width,
    h = preview.height;
  previewCtx.strokeStyle = color;
  previewCtx.lineWidth = 2;
  for (const [a, b] of connections) {
    previewCtx.beginPath();
    previewCtx.moveTo((1 - landmarks[a].x) * w, landmarks[a].y * h);
    previewCtx.lineTo((1 - landmarks[b].x) * w, landmarks[b].y * h);
    previewCtx.stroke();
  }
  previewCtx.fillStyle = color;
  for (const p of landmarks) {
    previewCtx.beginPath();
    previewCtx.arc((1 - p.x) * w, p.y * h, 2, 0, Math.PI * 2);
    previewCtx.fill();
  }
}
function clearHands() {
  hands.clear();
  tracker.reset();
  handMenu.reset();
  release();
  ctx.clearRect(0, 0, overlay.width, overlay.height);
  previewCtx.clearRect(0, 0, preview.width, preview.height);
  setText("hand-count", "0 / 2");
}
function processHands(now) {
  if (!stream || !detector) return;
  const ready = video.readyState >= 2 && !document.hidden;
  if (watchdog.expired(now, ready)) {
    if (hands.size || interaction.manipulating || handMenu.active) clearHands();
    setText("interaction-status", "Esperando imagen de la cámara");
  }
  if (
    !ready ||
    detector.busy ||
    video.currentTime === lastVideoTime ||
    now - lastCapture < 50
  )
    return;
  lastVideoTime = video.currentTime;
  lastCapture = now;
  detector.capture(video, now);
}
function receiveHands(result, timestamp) {
  if (!stream || document.hidden) return;
  const now = performance.now();
  if (now - timestamp > watchdog.timeout) {
    clearHands();
    return;
  }
  watchdog.touch(now);
  previewCtx.clearRect(0, 0, preview.width, preview.height);
  ctx.clearRect(0, 0, overlay.width, overlay.height);
  const detections = tracker.update(
      result,
      now,
      video.videoWidth / video.videoHeight,
    ),
    visible = new Set(),
    fresh = [];
  for (const { id, landmarks } of detections) {
    visible.add(id);
    let hand = hands.get(id);
    const isNew = !hand;
    if (!hand)
      hand = {
        x: 1 - landmarks[8].x,
        y: landmarks[8].y,
        pinch: false,
        id,
        updated: now,
      };
    const previous = hand.pinch;
    hand.pinch = pinchState(
      landmarks,
      previous,
      video.videoWidth / video.videoHeight,
    );
    const alpha = 1 - Math.exp(-Math.max(16, now - hand.updated) / 60);
    hand.updated = now;
    hand.x += (1 - landmarks[8].x - hand.x) * alpha;
    hand.y += (landmarks[8].y - hand.y) * alpha;
    hand.started = hand.pinch && !previous && !isNew;
    hands.set(id, hand);
    fresh.push(hand);
    drawSkeleton(landmarks, hand.pinch ? "#f0b999" : "#8de5cd");
    ctx.strokeStyle = hand.pinch ? "#f0b999" : "#8de5cd";
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.arc(
      hand.x * innerWidth,
      hand.y * innerHeight,
      hand.pinch ? 12 : 19,
      0,
      Math.PI * 2,
    );
    ctx.stroke();
    ctx.fillStyle = ctx.strokeStyle;
    ctx.beginPath();
    ctx.arc(hand.x * innerWidth, hand.y * innerHeight, 3, 0, Math.PI * 2);
    ctx.fill();
  }
  for (const id of hands.keys()) if (!visible.has(id)) hands.delete(id);
  setText("hand-count", `${fresh.length} / 2`);
  if (!fresh.length) {
    handMenu.reset();
    release();
    setText("interaction-status", "Muestra tus manos a la cámara");
    return;
  }
  const menuConsumed = handMenu.update(fresh, now, interaction.manipulating);
  interaction.menu(!!handMenu.active, handMenu.hovered.length > 0);
  if (menuConsumed) return;
  const pinching = fresh.filter((h) => h.pinch);
  if (interaction.grab?.source === "pair") {
    const pair = interaction.grab.ids.map((id) => hands.get(id));
    if (pair.some((h) => !h?.pinch)) {
      release();
      return;
    }
    const pose = pairPose(pair[0], pair[1], innerWidth / innerHeight);
    interaction.grab.object.scale.setScalar(
      clamp(
        (interaction.grab.scale * pose.distance) /
          interaction.grab.pose.distance,
        0.25,
        2.5,
      ),
    );
    interaction.grab.angle += angleDelta(
      pose.angle,
      interaction.grab.lastAngle,
    );
    interaction.grab.lastAngle = pose.angle;
    interaction.grab.object.rotation.z =
      interaction.grab.rotation.z - interaction.grab.angle;
    const next = planePoint(pose, interaction.grab.object.position.z);
    if (next)
      interaction.grab.object.position
        .copy(interaction.grab.position)
        .add(next.sub(interaction.grab.origin));
    $("interaction-status").textContent =
      "Dos manos · escala, posición y rotación";
    return;
  }
  if (
    pinching.length === 2 &&
    interaction.grab &&
    interaction.grab.source === "hand" &&
    interaction.grab.tool !== "draw" &&
    !interaction.grab.part
  ) {
    const ordered = [...pinching].sort((a, b) => a.id.localeCompare(b.id));
    const pose = pairPose(...ordered, innerWidth / innerHeight);
    interaction.grab = {
      source: "pair",
      ids: ordered.map((h) => h.id),
      object: selected,
      pose,
      origin: planePoint(pose, selected.position.z),
      position: selected.position.clone(),
      rotation: selected.rotation.clone(),
      scale: selected.scale.x,
      angle: 0,
      lastAngle: pose.angle,
    };
    stroke = null;
    return;
  }
  if (interaction.grab?.source === "hand") {
    const hand = hands.get(interaction.grab.id);
    if (!hand?.pinch) {
      release();
      return;
    }
    updateGrab(hand);
    return;
  }
  const starter = fresh.find((h) => h.started);
  if (starter && startGrab(starter)) {
    interaction.grab.id = starter.id;
  }
  if (!interaction.grab)
    $("interaction-status").textContent =
      "Apunta al objeto y haz pinza para agarrarlo";
}
async function toggleCamera() {
  if (cameraBusy) return;
  if (stream) {
    stopCamera();
    return;
  }
  if (!window.isSecureContext || !navigator.mediaDevices?.getUserMedia) {
    notify("Abre el laboratorio en localhost o HTTPS para usar la cámara.");
    return;
  }
  cameraBusy = true;
  $("camera-button").disabled = true;
  $("camera-button").textContent = "Preparando…";
  let candidate;
  try {
    $("camera-status").textContent =
      "Permite el acceso a la cámara para continuar.";
    candidate = await navigator.mediaDevices.getUserMedia({
      video: {
        width: { ideal: 1280 },
        height: { ideal: 720 },
        facingMode: "user",
      },
      audio: false,
    });
    video.srcObject = candidate;
    await video.play();
    $("camera-status").textContent = "Cargando el detector de manos…";
    detector = new WorkerDetector({
      onResult: receiveHands,
      onError: (error) => {
        stopCamera();
        notify("Se detuvo el detector: " + error.message);
      },
    });
    await detector.start();
    stream = candidate;
    release();
    lastVideoTime = -1;
    lastCapture = 0;
    watchdog.reset();
    watchdog.touch(performance.now());
    $("camera-button").setAttribute("aria-pressed", "true");
    preview.width = video.videoWidth;
    preview.height = video.videoHeight;
    $("camera-placeholder").hidden = true;
    $("camera-dot").classList.add("on");
    $("camera-button").textContent = "Desactivar cámara";
    $("camera-status").textContent =
      "Apunta a cualquier opción y haz pinza para seleccionarla.";
    stream.getVideoTracks()[0].addEventListener(
      "ended",
      () => {
        stopCamera();
        notify("La cámara se desconectó.");
      },
      { once: true },
    );
  } catch (error) {
    candidate?.getTracks().forEach((track) => track.stop());
    video.srcObject = null;
    detector?.close();
    detector = null;
    const messages = {
      NotAllowedError:
        "Permiso de cámara denegado. Habilítalo en tu navegador.",
      NotFoundError: "No se encontró una cámara conectada.",
      NotReadableError: "La cámara está ocupada por otra aplicación.",
    };
    $("camera-status").textContent =
      messages[error.name] ||
      "No se pudo iniciar el seguimiento. Comprueba que la carpeta vendor esté completa y vuelve a intentarlo.";
    $("camera-button").textContent = "Reintentar cámara";
    console.error(error);
  } finally {
    cameraBusy = false;
    $("camera-button").disabled = false;
  }
}
function stopCamera() {
  stream?.getTracks().forEach((track) => track.stop());
  stream = null;
  video.srcObject = null;
  detector?.close();
  detector = null;
  watchdog.reset();
  clearHands();
  $("camera-placeholder").hidden = false;
  $("camera-dot").classList.remove("on");
  $("camera-button").setAttribute("aria-pressed", "false");
  $("camera-button").textContent = "Activar cámara ↗";
  $("camera-status").textContent = "Cámara desactivada. Puedes usar el ratón.";
}
$("camera-button").onclick = toggleCamera;
document.addEventListener("visibilitychange", () => {
  if (document.hidden) {
    clearHands();
    saveNow();
  }
});
addEventListener("beforeunload", () => {
  release();
  saveNow();
});
addEventListener("pagehide", () => {
  stopCamera();
  saveNow();
});
function captureScene() {
  return snapshotScene(objects, links, selected);
}
function updateHistoryControls() {
  $("undo").disabled = !history.canUndo;
  $("redo").disabled = !history.canRedo;
}
function commitScene() {
  if (!historyReady || restoring) return;
  if (history.commit(captureScene())) {
    clearTimeout(saveTimer);
    setText("save-status", "Guardando…");
    saveTimer = setTimeout(saveNow, 350);
  }
  updateHistoryControls();
}
function saveNow() {
  clearTimeout(saveTimer);
  if (!historyReady || restoring) return;
  try {
    localStorage.setItem(storageKey, JSON.stringify(captureScene()));
    setText("save-status", "Guardado en este navegador");
    saveFailureWarned = false;
  } catch (error) {
    setText("save-status", "Sin guardado automático · exporta JSON");
    if (!saveFailureWarned) {
      notify(
        "No se pudo guardar en el navegador. Usa Guardar JSON para conservar la escena.",
      );
      saveFailureWarned = true;
    }
    console.error(error);
  }
}
function restoreScene(saved) {
  validateScene(saved);
  restoring = true;
  try {
    handMenu.reset();
    release();
    pulses.length = 0;
    pulsedLastFrame.clear();
    for (const link of links) {
      dispose(link.line);
      dispose(link.dot);
    }
    links.length = 0;
    for (const object of objects) dispose(object);
    objects.length = 0;
    selected = null;
    selectedPart = null;
    serial = 0;
    for (const data of saved.objects) {
      const object = addObject(data.type, new THREE.Vector3(), data.color);
      applyObjectSnapshot(object, data);
    }
    serial = Math.max(0, ...objects.map((object) => object.userData.id));
    for (const [a, b] of saved.links)
      connect(
        objects.find((object) => object.userData.id === a),
        objects.find((object) => object.userData.id === b),
      );
    select(
      objects.find((object) => object.userData.id === saved.selected) || null,
    );
    lastReadout = "";
    updateReadout();
  } finally {
    restoring = false;
  }
}
function navigateHistory(direction) {
  handMenu.reset();
  release();
  const saved = history[direction]();
  if (!saved) return;
  restoreScene(saved);
  updateHistoryControls();
  saveNow();
  notify(direction === "undo" ? "Acción deshecha" : "Acción rehecha");
}
function initializeScene() {
  let saved;
  try {
    const raw = localStorage.getItem(storageKey);
    if (raw) saved = validateScene(JSON.parse(raw));
  } catch (error) {
    notify(
      "No se pudo recuperar la escena anterior. Puedes abrir una copia JSON.",
    );
    console.error(error);
  }
  if (saved) restoreScene(saved);
  else reset();
  historyReady = true;
  history.commit(captureScene());
  updateHistoryControls();
  saveNow();
  const mutations =
    "[data-add],[data-layout],#network,#reset,#delete,#duplicate,#center,#clear-drawing,#hide-part,#restore-parts";
  document.querySelectorAll(mutations).forEach((button) => {
    const action = button.onclick;
    button.onclick = (event) => {
      release();
      const result = action(event);
      commitScene();
      return result;
    };
  });
  $("colors").addEventListener("click", () => commitScene());
  $("undo").onclick = () => navigateHistory("undo");
  $("redo").onclick = () => navigateHistory("redo");
  $("export-scene").onclick = () => {
    release();
    const url = URL.createObjectURL(
      new Blob([JSON.stringify(captureScene(), null, 2)], {
        type: "application/json",
      }),
    );
    const anchor = document.createElement("a");
    anchor.href = url;
    anchor.download = "neuro-escena.json";
    anchor.click();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
    notify("Escena exportada como JSON");
  };
  $("import-scene").onclick = (event) => {
    if (!event.isTrusted) {
      notify(
        "Para abrir un archivo, usa un clic del ratón: el navegador requiere una acción directa.",
      );
      return;
    }
    $("scene-file").click();
  };
  $("scene-file").onchange = async (event) => {
    const file = event.target.files[0];
    if (!file) return;
    try {
      if (file.size > 32 * 1024 * 1024)
        throw new Error("El archivo supera el límite de 32 MB.");
      const saved = validateScene(JSON.parse(await file.text()));
      release();
      restoreScene(saved);
      commitScene();
      notify("Escena importada");
    } catch (error) {
      notify(error.message || "No se pudo importar la escena.");
    } finally {
      event.target.value = "";
    }
  };
}
function setObjectPulse(object, amplitude) {
  for (const [mat, base] of object.userData.pulseMaterials)
    mat.emissiveIntensity = base + amplitude * 1.2;
  if (object.userData.type === "holo") {
    const data = object.children[0].userData;
    data.surface.material.opacity = 0.12 + amplitude * 0.25;
    data.outline.material.opacity = 0.85 + amplitude * 0.15;
  }
}
function updatePulses(now) {
  const active = new Map();
  for (let i = pulses.length - 1; i >= 0; i--) {
    const pulse = pulses[i],
      t = (now - pulse.start) / 1800;
    if (t >= 1 || !objects.includes(pulse.object)) {
      pulses.splice(i, 1);
      continue;
    }
    active.set(
      pulse.object,
      Math.max(active.get(pulse.object) || 0, Math.sin(t * Math.PI)),
    );
    for (const link of links)
      if (link.a === pulse.object || link.b === pulse.object) {
        link.dot.visible = true;
        link.dot.position.lerpVectors(
          pulse.object.position,
          (link.a === pulse.object ? link.b : link.a).position,
          t,
        );
      }
  }
  for (const object of pulsedLastFrame)
    if (!active.has(object)) setObjectPulse(object, 0);
  pulsedLastFrame.clear();
  for (const [object, amplitude] of active) {
    setObjectPulse(object, amplitude);
    pulsedLastFrame.add(object);
  }
}
function resize() {
  camera.aspect = innerWidth / innerHeight;
  camera.updateProjectionMatrix();
  renderer.setSize(innerWidth, innerHeight);
  overlay.width = innerWidth;
  overlay.height = innerHeight;
}
addEventListener("resize", resize);
resize();
initializeScene();
function animate(now) {
  requestAnimationFrame(animate);
  if (document.hidden) return;
  processHands(now);
  selectionRing.visible = !!selected;
  if (selected) {
    selectionRing.position.copy(
      selectedPart
        ? selectedPart.getWorldPosition(new THREE.Vector3())
        : selected.position,
    );
    selectionRing.position.z += 0.1;
    selectionRing.scale.setScalar(
      selectedPart
        ? 0.32
        : (selected.userData.type === "holo"
            ? 3
            : selected.userData.type === "world"
              ? 2.85
              : selected.userData.type === "neuron"
                ? 1.85
                : 1.3) * selected.scale.x,
    );
    updateReadout();
  }
  for (const object of objects)
    if (object.userData.type === "holo")
      animateHologram(object.children[0], now);
  for (const object of objects)
    if (object.userData.type === "world")
      animateConnectedWorld(
        object.children[0],
        now,
        pulses.some((p) => p.object === object),
      );
  for (const link of links) {
    if (
      !link.lastA?.equals(link.a.position) ||
      !link.lastB?.equals(link.b.position)
    ) {
      const attr = link.line.geometry.attributes.position;
      attr.setXYZ(0, ...link.a.position.toArray());
      attr.setXYZ(1, ...link.b.position.toArray());
      attr.needsUpdate = true;
      link.line.geometry.computeBoundingSphere();
      link.lastA = link.a.position.clone();
      link.lastB = link.b.position.clone();
    }
    link.dot.visible = false;
  }
  updatePulses(now);
  setText(
    "interaction-state",
    {
      idle: "Listo",
      hover: "Apuntando al menú",
      menu: "Ajustando control",
      drag: "Manipulando objeto",
      part: "Editando pieza",
      pair: "Transformando con dos manos",
    }[interaction.state],
  );
  renderer.render(scene, camera);
}
requestAnimationFrame(animate);
