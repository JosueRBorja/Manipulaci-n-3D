import test from "node:test";
import assert from "node:assert/strict";
import { pinchState, pairPose, angleDelta } from "./gestos.mjs";
function hand(gap, size = 0.2) {
  const points = Array.from({ length: 21 }, () => ({ x: 0.5, y: 0.5 }));
  points[9].y += size;
  points[8].x += gap;
  return points;
}
test("pinza proporcional al tamaño de la palma", () => {
  assert.equal(pinchState(hand(0.05), false), true);
  assert.equal(pinchState(hand(0.1, 0.4), false), true);
  assert.equal(pinchState(hand(0.11), false), false);
});
test("histéresis mantiene el agarre hasta abrir los dedos", () => {
  assert.equal(pinchState(hand(0.08), false), false);
  assert.equal(pinchState(hand(0.08), true), true);
  assert.equal(pinchState(hand(0.11), true), false);
  assert.equal(pinchState(hand(0, 0), true), false);
});
test("dos manos: centro, proporción de escala y distancia mínima", () => {
  const first = pairPose({ x: 0.2, y: 0.5 }, { x: 0.8, y: 0.5 }, 2);
  const next = pairPose({ x: 0.35, y: 0.5 }, { x: 0.65, y: 0.5 }, 2);
  assert.equal(first.x, 0.5);
  assert.ok(Math.abs(next.distance / first.distance - 0.5) < 1e-10);
  assert.ok(pairPose({ x: 0, y: 0 }, { x: 0, y: 0 }).distance > 0);
});
test("la rotación cruza ±π sin saltar una vuelta completa", () => {
  assert.ok(
    Math.abs(angleDelta(-Math.PI + 0.02, Math.PI - 0.02) - 0.04) < 1e-10,
  );
});
