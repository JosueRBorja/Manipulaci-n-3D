import * as THREE from "./vendor/three/three.module.js";
import { createHologram } from "./holograma.js";
import { createConnectedWorld } from "./mundo-red.js";

export function material(color) {
  return new THREE.MeshStandardMaterial({
    color,
    roughness: 0.35,
    metalness: 0.22,
    emissive: color,
    emissiveIntensity: 0.13,
  });
}
export function ball(parent, radius, position, mat) {
  const mesh = new THREE.Mesh(new THREE.SphereGeometry(radius, 20, 16), mat);
  mesh.position.copy(position);
  parent.add(mesh);
  return mesh;
}
function tube(parent, points, radius, mat) {
  const curve = new THREE.CatmullRomCurve3(points);
  parent.add(
    new THREE.Mesh(new THREE.TubeGeometry(curve, 24, radius, 7, false), mat),
  );
  return curve;
}
export function model(type, color) {
  if (type === "holo") return createHologram(color);
  if (type === "world") return createConnectedWorld(color);
  const group = new THREE.Group(),
    mat = material(color);
  if (type === "neuron") {
    const soma = new THREE.Mesh(new THREE.IcosahedronGeometry(0.48, 3), mat);
    soma.scale.set(1.1, 0.9, 1);
    group.add(soma);
    ball(group, 0.2, new THREE.Vector3(0, 0, 0.38), material("#e0f9ed"));
    for (let i = 0; i < 9; i++) {
      const angle = (i / 9) * Math.PI * 2;
      const direction = new THREE.Vector3(
        Math.cos(angle),
        Math.sin(angle),
        Math.sin(i * 2.7) * 0.4,
      );
      const bend = new THREE.Vector3(-direction.y, direction.x, 0.12);
      const p0 = direction.clone().multiplyScalar(0.32),
        p1 = direction.clone().multiplyScalar(0.77),
        p2 = direction
          .clone()
          .multiplyScalar(1.18)
          .addScaledVector(bend, Math.sin(i * 3) * 0.2);
      tube(group, [p0, p1, p2], 0.037, mat);
      for (const side of [-1, 1]) {
        const end = p2
          .clone()
          .addScaledVector(direction, 0.3 + (i % 3) * 0.12)
          .addScaledVector(bend, side * 0.28);
        tube(group, [p1, p2, end], 0.018, mat);
        ball(group, 0.043, end, mat);
      }
    }
    const axon = [
      new THREE.Vector3(0.2, -0.25, 0),
      new THREE.Vector3(0.65, -0.8, 0.08),
      new THREE.Vector3(1.35, -1.05, 0.05),
      new THREE.Vector3(1.9, -0.85, 0.15),
    ];
    tube(group, axon, 0.045, mat);
    for (let i = 0; i < 4; i++) {
      const end = new THREE.Vector3(
        2.1 + (i % 2) * 0.15,
        -1.2 + i * 0.22,
        0.15 + (i % 2) * 0.2,
      );
      tube(group, [axon[2], axon[3], end], 0.018, mat);
      ball(group, 0.06, end, mat);
    }
  } else if (type === "atom") {
    ball(group, 0.35, new THREE.Vector3(), mat);
    for (let i = 0; i < 3; i++) {
      const orbit = new THREE.Group();
      orbit.rotation.set(i * 0.9, i * 0.65, i * 0.5);
      group.add(orbit);
      orbit.add(
        new THREE.Mesh(new THREE.TorusGeometry(1.1, 0.016, 8, 96), mat),
      );
      ball(
        orbit,
        0.09,
        new THREE.Vector3(Math.cos(i * 2) * 1.1, Math.sin(i * 2) * 1.1, 0),
        material("#f1e8ff"),
      );
    }
  } else ball(group, 0.9, new THREE.Vector3(), mat);
  return group;
}
