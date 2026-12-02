import test from "node:test";
import assert from "node:assert/strict";
import { HandMenu, rangeValue } from "./controles-mano.mjs";
const hand = (pinch, started = false, id = "Right", x = 0.5) => ({
  id,
  pinch,
  started,
  x,
  y: 0.5,
});
function setup(target) {
  const clicks = [],
    ranges = [];
  const menu = new HandMenu({
    resolve: () => target,
    activate: (t) => clicks.push(t),
    range: (t, x) => ranges.push(x),
  });
  return { menu, clicks, ranges };
}
test("mantener pinza no repite acciones; abrir y pinzar vuelve a seleccionar", () => {
  const { menu, clicks } = setup({ type: "button" });
  menu.update([hand(false)], 0);
  menu.update([hand(true, true)], 100);
  menu.update([hand(true)], 700);
  menu.update([hand(true)], 1200);
  assert.equal(clicks.length, 1);
  menu.update([hand(false)], 1400);
  menu.update([hand(true, true)], 1500);
  assert.equal(clicks.length, 2);
});
test("dos manos y cambios rápidos no duplican un clic", () => {
  const { menu, clicks } = setup({ type: "button" });
  menu.update([hand(true, true), hand(true, true, "Left")], 0);
  menu.update([hand(true, true, "Left")], 100);
  assert.equal(clicks.length, 1);
});
test("opciones deshabilitadas y manipulación de objetos bloquean clics", () => {
  const { menu, clicks } = setup({ type: "button", disabled: true });
  assert.equal(menu.update([hand(true, true)], 0), true);
  assert.equal(clicks.length, 0);
  const enabled = setup({ type: "button" });
  enabled.menu.update([hand(true, true)], 1000, true);
  assert.equal(enabled.clicks.length, 0);
});
test("el deslizador sigue la mano que lo agarró y suelta al perderla", () => {
  const { menu, ranges, clicks } = setup({ type: "range" });
  menu.update([hand(true, true)], 0);
  menu.update([hand(true, false, "Right", 0.8)], 100);
  assert.deepEqual(ranges, [0.5, 0.8]);
  assert.equal(clicks.length, 0);
  menu.update([hand(true, false, "Left", 0.2)], 200);
  assert.equal(menu.active, null);
  assert.deepEqual(ranges, [0.5, 0.8]);
});
test("un control retirado del DOM cancela el arrastre", () => {
  const target = { type: "range", isConnected: true };
  const { menu, ranges } = setup(target);
  menu.update([hand(true, true)], 0);
  target.isConnected = false;
  menu.update([hand(true)], 100);
  assert.equal(menu.active, null);
  assert.equal(ranges.length, 1);
});
test("profundidad respeta extremos y pasos del control", () => {
  const rect = { left: 100, width: 200 };
  assert.equal(rangeValue(0, rect, -3, 3, 0.05), -3);
  assert.equal(rangeValue(400, rect, -3, 3, 0.05), 3);
  assert.equal(rangeValue(200, rect, -3, 3, 0.05), 0);
  assert.ok(Math.abs(rangeValue(202, rect, -3, 3, 0.05) - 0.05) < 1e-10);
});
test("un ajuste continuo comienza y termina una sola transacción de edición", () => {
  let begins = 0,
    ends = 0;
  const target = { type: "range" };
  const menu = new HandMenu({
    resolve: () => target,
    activate() {},
    range() {},
    beginRange: () => begins++,
    endRange: () => ends++,
  });
  menu.update([hand(true, true)], 0);
  menu.update([hand(true)], 100);
  menu.update([hand(true)], 200);
  menu.update([hand(false)], 300);
  menu.reset();
  assert.equal(begins, 1);
  assert.equal(ends, 1);
});
