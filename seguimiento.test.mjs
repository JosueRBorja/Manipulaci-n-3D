import test from "node:test";
import assert from "node:assert/strict";
import { HandTracker, TrackingWatchdog } from "./seguimiento.mjs";
import { InteractionState } from "./interaccion.mjs";

function frame(points, labels = points.map(() => "Right"), score = 0.95) {
  return {
    landmarks: points.map((x) =>
      Array.from({ length: 21 }, () => ({ x, y: 0.5, z: 0 })),
    ),
    handedness: labels.map((categoryName) => [{ categoryName, score }]),
  };
}
test("dos detecciones con la misma clasificación conservan identidades independientes", () => {
  const tracker = new HandTracker();
  const first = tracker.update(frame([0.2, 0.8]), 0);
  assert.notEqual(first[0].id, first[1].id);
  const next = tracker.update(frame([0.79, 0.21]), 50);
  assert.equal(next[0].id, first[1].id);
  assert.equal(next[1].id, first[0].id);
});
test("un cambio de Left/Right no intercambia las manos", () => {
  const tracker = new HandTracker();
  const first = tracker.update(frame([0.3, 0.7], ["Left", "Right"]), 0);
  const next = tracker.update(frame([0.31, 0.69], ["Right", "Left"]), 50);
  assert.deepEqual(
    next.map((hand) => hand.id),
    first.map((hand) => hand.id),
  );
});
test("la predicción de movimiento conserva identidades al cruzar dos manos sin oclusión", () => {
  const tracker = new HandTracker();
  const first = tracker.update(frame([0.3, 0.7]), 0);
  tracker.update(frame([0.42, 0.58]), 50);
  const crossed = tracker.update(frame([0.46, 0.54]), 100);
  assert.equal(crossed[0].id, first[1].id);
  assert.equal(crossed[1].id, first[0].id);
});
test("las detecciones débiles y coordenadas inválidas no se usan para agarrar", () => {
  const tracker = new HandTracker();
  assert.equal(tracker.update(frame([0.2], ["Left"], 0.2), 0).length, 0);
  assert.equal(tracker.update(frame([NaN]), 10).length, 0);
});
test("una mano que reaparece tras perderse recibe un estado nuevo", () => {
  const tracker = new HandTracker();
  const first = tracker.update(frame([0.3]), 0)[0];
  assert.notEqual(tracker.update(frame([0.3]), 500)[0].id, first.id);
});
test("el control de pérdida de imagen expira aunque el vídeo deje de estar listo", () => {
  const clock = new TrackingWatchdog();
  clock.touch(1000);
  assert.equal(clock.expired(1100, true), false);
  assert.equal(clock.expired(1100, false), true);
  assert.equal(clock.expired(1400, true), true);
  clock.reset();
  assert.equal(clock.expired(2000, true), false);
});
test("la selección de menús no puede desplazar el estado de un agarre", () => {
  const state = new InteractionState();
  state.menu(false, true);
  assert.equal(state.state, "hover");
  state.menu(true, true);
  assert.equal(state.state, "menu");
  state.grab = { source: "hand", part: true };
  state.menu(true, true);
  assert.equal(state.state, "part");
  state.grab = { source: "pair" };
  assert.equal(state.state, "pair");
  state.reset();
  assert.equal(state.manipulating, false);
  assert.equal(state.state, "idle");
});
