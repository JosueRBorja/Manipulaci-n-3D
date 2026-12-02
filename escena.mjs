import * as THREE from "./vendor/three/three.module.js";
import { syncHologram } from "./holograma.js";

export function transformSnapshot(object) {
  return {
    position: object.position.toArray(),
    quaternion: object.quaternion.toArray(),
    scale: object.scale.toArray(),
  };
}
export function applyTransform(object, saved) {
  object.position.fromArray(saved.position);
  object.quaternion.fromArray(saved.quaternion).normalize();
  object.scale.fromArray(saved.scale);
}
export function snapshotObject(object) {
  const model = object.children[0];
  const saved = {
    id: object.userData.id,
    name: object.userData.name,
    type: object.userData.type,
    color: object.userData.color,
    transform: transformSnapshot(object),
    modelTransform: transformSnapshot(model),
    strokes: object.userData.drawing.children.map((line) => ({
      color: "#" + line.material.color.getHexString(),
      points: Array.from(
        line.geometry.attributes.position.array.slice(
          0,
          line.geometry.drawRange.count * 3,
        ),
      ),
    })),
  };
  if (saved.type === "holo") {
    const data = model.userData;
    saved.layout = data.layout;
    saved.parts = data.parts.map((part) => {
      const target = data.transition && part.userData.layouts[data.layout];
      return {
        ...(target
          ? {
              position: target.position.toArray(),
              quaternion: target.quaternion.toArray(),
              scale: target.scale.toArray(),
            }
          : transformSnapshot(part)),
        visible: part.visible,
      };
    });
  }
  return saved;
}
export function applyObjectSnapshot(object, saved) {
  object.userData.id = saved.id;
  object.userData.name = saved.name;
  applyTransform(object, saved.transform);
  applyTransform(object.children[0], saved.modelTransform);
  if (saved.type === "holo") {
    const data = object.children[0].userData;
    data.layout = saved.layout;
    data.transition = null;
    data.base.visible = saved.layout !== "sphere";
    data.shell.visible = saved.layout === "sphere";
    data.parts.forEach((part, index) => {
      applyTransform(part, saved.parts[index]);
      part.visible = saved.parts[index].visible;
    });
    data.dirty = true;
    syncHologram(object.children[0]);
  }
  for (const stroke of saved.strokes) {
    const geometry = new THREE.BufferGeometry();
    geometry.setAttribute(
      "position",
      new THREE.Float32BufferAttribute(stroke.points, 3),
    );
    geometry.setDrawRange(0, stroke.points.length / 3);
    object.userData.drawing.add(
      new THREE.Line(
        geometry,
        new THREE.LineBasicMaterial({ color: stroke.color }),
      ),
    );
  }
}
export function snapshotScene(objects, links, selected) {
  return {
    version: 1,
    objects: objects.map(snapshotObject),
    links: links.map((link) => [link.a.userData.id, link.b.userData.id]),
    selected: selected?.userData.id ?? null,
  };
}

// Imported scenes are data only. Validate the complete file before touching the live scene.
export function validateScene(value) {
  const fail = () => {
    throw new Error("El archivo no contiene una escena Neuro válida.");
  };
  const vector = (a, size, limit = 1000) =>
    Array.isArray(a) &&
    a.length === size &&
    a.every(
      (n) =>
        typeof n === "number" && Number.isFinite(n) && Math.abs(n) <= limit,
    );
  const transform = (t) =>
    t &&
    vector(t.position, 3) &&
    vector(t.quaternion, 4, 1.001) &&
    Math.hypot(...t.quaternion) > 0.9 &&
    vector(t.scale, 3, 20) &&
    t.scale.every((n) => n >= 0.001);
  const color = (text) =>
    typeof text === "string" && /^#[0-9a-f]{6}$/i.test(text);
  if (
    !value ||
    value.version !== 1 ||
    !Array.isArray(value.objects) ||
    value.objects.length > 12 ||
    !Array.isArray(value.links) ||
    value.links.length > 66
  )
    fail();
  const ids = new Set();
  for (const object of value.objects) {
    if (
      !object ||
      !Number.isSafeInteger(object.id) ||
      object.id < 1 ||
      ids.has(object.id) ||
      !["holo", "world", "neuron", "atom", "sphere"].includes(object.type) ||
      !color(object.color) ||
      typeof object.name !== "string" ||
      object.name.length > 100 ||
      !transform(object.transform) ||
      !transform(object.modelTransform)
    )
      fail();
    ids.add(object.id);
    if (!Array.isArray(object.strokes) || object.strokes.length > 40) fail();
    for (const stroke of object.strokes)
      if (
        !stroke ||
        !color(stroke.color) ||
        !Array.isArray(stroke.points) ||
        stroke.points.length > 5400 ||
        stroke.points.length % 3 ||
        !stroke.points.every(
          (n) =>
            typeof n === "number" && Number.isFinite(n) && Math.abs(n) < 10000,
        )
      )
        fail();
    if (
      object.type === "holo" &&
      (!["city", "sphere", "explode"].includes(object.layout) ||
        !Array.isArray(object.parts) ||
        object.parts.length !== 80 ||
        !object.parts.every(
          (p) => transform(p) && typeof p.visible === "boolean",
        ))
    )
      fail();
  }
  const edges = new Set();
  for (const edge of value.links) {
    if (
      !Array.isArray(edge) ||
      edge.length !== 2 ||
      edge[0] === edge[1] ||
      !edge.every((id) => ids.has(id))
    )
      fail();
    const key = [...edge].sort((a, b) => a - b).join(":");
    if (edges.has(key)) fail();
    edges.add(key);
  }
  if (value.selected !== null && !ids.has(value.selected)) fail();
  return value;
}
