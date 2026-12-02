import * as THREE from "./vendor/three/three.module.js";

export function createHologram(color) {
  const group = new THREE.Group(),
    parts = [];
  const geometry = new THREE.BoxGeometry(1, 1, 1);
  const surface = new THREE.InstancedMesh(
    geometry,
    new THREE.MeshBasicMaterial({
      color,
      transparent: true,
      opacity: 0.12,
      depthWrite: false,
    }),
    80,
  );
  const outline = new THREE.InstancedMesh(
    geometry,
    new THREE.MeshBasicMaterial({
      color,
      wireframe: true,
      transparent: true,
      opacity: 0.85,
    }),
    80,
  );
  for (const instances of [surface, outline]) {
    instances.userData.holoInstances = true;
    instances.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    group.add(instances);
  }
  for (let i = 0; i < 80; i++) {
    const x = i % 10,
      z = Math.floor(i / 10);
    const height =
      0.25 +
      Math.abs(Math.sin(i * 9.31)) * 0.9 +
      Math.exp(-((x - 4.5) ** 2 + (z - 3.5) ** 2) / 9) * 1.35;
    const part = new THREE.Group();
    part.userData.holoPart = i;
    const city = new THREE.Vector3(
      (x - 4.5) * 0.48,
      height / 2 - 1.2,
      (z - 3.5) * 0.48,
    );
    const y = 1 - (2 * (i + 0.5)) / 80,
      angle = i * Math.PI * (3 - Math.sqrt(5));
    const sphere = new THREE.Vector3(
      Math.cos(angle) * Math.sqrt(1 - y * y),
      y,
      Math.sin(angle) * Math.sqrt(1 - y * y),
    ).multiplyScalar(2.05);
    part.position.copy(city);
    part.scale.set(0.34, height, 0.34);
    part.userData.layouts = {
      city: {
        position: city,
        scale: part.scale.clone(),
        quaternion: new THREE.Quaternion(),
      },
      sphere: {
        position: sphere,
        scale: new THREE.Vector3(0.22, 0.22, 0.22),
        quaternion: new THREE.Quaternion(),
      },
      explode: {
        position: city
          .clone()
          .multiplyScalar(1.55)
          .add(new THREE.Vector3(0, (i % 4) * 0.15, 0)),
        scale: part.scale.clone(),
        quaternion: new THREE.Quaternion(),
      },
    };
    group.add(part);
    parts.push(part);
  }
  const base = new THREE.GridHelper(5.4, 20, color, color);
  base.position.y = -1.22;
  base.material.transparent = true;
  base.material.opacity = 0.16;
  base.userData.decoration = true;
  group.add(base);
  const scan = new THREE.Mesh(
    new THREE.PlaneGeometry(5.6, 5.2),
    new THREE.MeshBasicMaterial({
      color,
      transparent: true,
      opacity: 0.15,
      side: THREE.DoubleSide,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
    }),
  );
  scan.rotation.x = -Math.PI / 2;
  scan.visible = false;
  scan.userData.decoration = true;
  group.add(scan);
  const shell = new THREE.Mesh(
    new THREE.SphereGeometry(2.05, 24, 16),
    new THREE.MeshBasicMaterial({
      color,
      wireframe: true,
      transparent: true,
      opacity: 0.14,
      depthWrite: false,
    }),
  );
  shell.visible = false;
  shell.userData.decoration = true;
  group.add(shell);
  group.rotation.set(0.38, -0.4, 0);
  group.userData = {
    parts,
    surface,
    outline,
    layout: "city",
    transition: null,
    scan,
    base,
    shell,
    scanStart: null,
    dirty: true,
  };
  syncHologram(group);
  return group;
}

const hiddenMatrix = new THREE.Matrix4().makeScale(0, 0, 0);
export function syncHologram(group) {
  const data = group.userData;
  if (!data.dirty) return;
  for (const part of data.parts) {
    part.updateMatrix();
    for (const instances of [data.surface, data.outline])
      instances.setMatrixAt(
        part.userData.holoPart,
        part.visible ? part.matrix : hiddenMatrix,
      );
  }
  for (const instances of [data.surface, data.outline]) {
    instances.instanceMatrix.needsUpdate = true;
    instances.computeBoundingSphere();
  }
  data.dirty = false;
}

export function changeLayout(group, layout, now) {
  const data = group.userData;
  if (!["city", "sphere", "explode"].includes(layout))
    throw new Error("Disposición desconocida");
  data.layout = layout;
  data.transition = {
    start: now,
    parts: data.parts.map((part) => ({
      part,
      position: part.position.clone(),
      quaternion: part.quaternion.clone(),
      scale: part.scale.clone(),
    })),
  };
  data.base.visible = layout !== "sphere";
  data.shell.visible = layout === "sphere";
}
export function scanHologram(group, now) {
  group.userData.scanStart = now;
}
export function animateHologram(group, now) {
  const data = group.userData;
  if (data.transition) {
    const t = THREE.MathUtils.clamp((now - data.transition.start) / 1400, 0, 1),
      ease = t * t * (3 - 2 * t);
    for (const { part, position, quaternion, scale } of data.transition.parts) {
      const target = part.userData.layouts[data.layout];
      part.position.lerpVectors(position, target.position, ease);
      part.quaternion.slerpQuaternions(quaternion, target.quaternion, ease);
      part.scale.lerpVectors(scale, target.scale, ease);
    }
    data.dirty = true;
    if (t === 1) data.transition = null;
  }
  if (data.scanStart !== null) {
    const t = (now - data.scanStart) / 2400;
    data.scan.visible = t < 1;
    data.scan.position.y = -1.3 + t * 4;
    if (t >= 1) data.scanStart = null;
  }
  syncHologram(group);
}
