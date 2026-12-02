import test from "node:test";
import assert from "node:assert/strict";
import * as THREE from "./vendor/three/three.module.js";
import {
  createHologram,
  changeLayout,
  animateHologram,
  syncHologram,
} from "./holograma.js";
import {
  snapshotObject,
  applyObjectSnapshot,
  snapshotScene,
  validateScene,
} from "./escena.mjs";
import { SceneHistory } from "./historial.mjs";

function object(id = 1) {
  const root = new THREE.Group();
  root.userData = {
    type: "holo",
    id,
    name: "Maqueta " + id,
    color: "#8de5cd",
    drawing: new THREE.Group(),
  };
  root.add(createHologram("#8de5cd"));
  root.add(root.userData.drawing);
  return root;
}
test("esfera y reconstrucción restauran posición, escala y rotación de las piezas", () => {
  const root = object(),
    group = root.children[0],
    part = group.userData.parts[0];
  part.rotation.set(0.7, 0.5, 0.2);
  part.position.x += 3;
  changeLayout(group, "sphere", 0);
  animateHologram(group, 1400);
  assert.ok(part.quaternion.angleTo(new THREE.Quaternion()) < 1e-6);
  changeLayout(group, "city", 1500);
  animateHologram(group, 2900);
  assert.ok(
    part.position.distanceTo(part.userData.layouts.city.position) < 1e-6,
  );
  assert.ok(part.scale.distanceTo(part.userData.layouts.city.scale) < 1e-6);
  assert.ok(part.quaternion.angleTo(new THREE.Quaternion()) < 1e-6);
});
test("duplicar conserva las piezas editadas, ocultas, disposición y dibujos", () => {
  const source = object(),
    group = source.children[0];
  changeLayout(group, "sphere", 0);
  animateHologram(group, 1400);
  group.userData.parts[0].visible = false;
  group.userData.parts[1].position.set(2, 1, 0);
  group.userData.parts[1].rotation.set(0.5, 0.2, 0.1);
  const geometry = new THREE.BufferGeometry().setFromPoints([
    new THREE.Vector3(1, 0, 0),
    new THREE.Vector3(2, 1, 0),
  ]);
  geometry.setDrawRange(0, 2);
  source.userData.drawing.add(
    new THREE.Line(geometry, new THREE.LineBasicMaterial({ color: "#ff00ff" })),
  );
  const saved = snapshotObject(source),
    copy = object(2);
  applyObjectSnapshot(copy, { ...saved, id: 2, name: "Copia" });
  assert.equal(copy.children[0].userData.layout, "sphere");
  assert.equal(copy.children[0].userData.parts[0].visible, false);
  assert.ok(
    copy.children[0].userData.parts[1].quaternion.angleTo(
      group.userData.parts[1].quaternion,
    ) < 1e-6,
  );
  assert.deepEqual(
    copy.children[0].userData.parts[1].position.toArray(),
    [2, 1, 0],
  );
  assert.equal(
    copy.userData.drawing.children[0].material.color.getHexString(),
    "ff00ff",
  );
  copy.children[0].userData.parts[1].position.x = 9;
  assert.equal(group.userData.parts[1].position.x, 2);
  assert.notEqual(
    copy.userData.drawing.children[0].geometry,
    source.userData.drawing.children[0].geometry,
  );
});
test("guardar durante una transición registra su destino completo", () => {
  const source = object(),
    group = source.children[0];
  group.userData.parts[0].rotation.x = 0.7;
  changeLayout(group, "sphere", 0);
  animateHologram(group, 500);
  const saved = snapshotObject(source),
    copy = object(2);
  applyObjectSnapshot(copy, saved);
  assert.deepEqual(
    copy.children[0].userData.parts[0].position.toArray(),
    group.userData.parts[0].userData.layouts.sphere.position.toArray(),
  );
  assert.ok(
    copy.children[0].userData.parts[0].quaternion.angleTo(
      new THREE.Quaternion(),
    ) < 1e-6,
  );
});
test("una maqueta usa dos mallas de instancias y mantiene las 80 piezas seleccionables", () => {
  const group = createHologram("#8de5cd");
  let renderables = 0;
  group.traverse((node) => {
    if (node.isMesh || node.isLine || node.isPoints) renderables++;
  });
  assert.ok(renderables <= 5);
  assert.equal(group.userData.surface.count, 80);
  const part = group.userData.parts[5];
  part.visible = false;
  group.userData.dirty = true;
  syncHologram(group);
  const matrix = new THREE.Matrix4();
  group.userData.surface.getMatrixAt(5, matrix);
  assert.equal(matrix.determinant(), 0);
  part.visible = true;
  part.position.set(1, 2, 3);
  group.userData.dirty = true;
  syncHologram(group);
  group.userData.surface.getMatrixAt(5, matrix);
  assert.deepEqual(
    new THREE.Vector3().setFromMatrixPosition(matrix).toArray(),
    [1, 2, 3],
  );
});
test("editar, transformar, duplicar, eliminar, deshacer y guardar conserva una escena válida", () => {
  const history = new SceneHistory(),
    first = object(),
    objects = [first];
  history.commit(snapshotScene(objects, [], first));
  first.children[0].userData.parts[0].visible = false;
  history.commit(snapshotScene(objects, [], first));
  changeLayout(first.children[0], "sphere", 0);
  history.commit(snapshotScene(objects, [], first));
  const saved = snapshotObject(first),
    second = object(2);
  applyObjectSnapshot(second, { ...saved, id: 2, name: "Copia" });
  objects.push(second);
  history.commit(snapshotScene(objects, [{ a: first, b: second }], second));
  objects.pop();
  history.commit(snapshotScene(objects, [], first));
  const recovered = validateScene(JSON.parse(JSON.stringify(history.undo())));
  assert.equal(recovered.objects.length, 2);
  assert.deepEqual(recovered.links, [[1, 2]]);
  assert.equal(recovered.objects[1].parts[0].visible, false);
  assert.equal(recovered.objects[1].layout, "sphere");
  assert.equal(history.redo().objects.length, 1);
});
test("importar rechaza referencias rotas, valores inválidos y formatos ajenos sin modificar los datos actuales", () => {
  const original = snapshotScene([object()], [], null);
  for (const mutate of [
    (s) => (s.objects[0].transform.position[0] = Infinity),
    (s) => (s.links = [[1, 2]]),
    (s) => s.objects.push(s.objects[0]),
    (s) => s.objects[0].parts.pop(),
    (s) => (s.version = 2),
  ]) {
    const copy = structuredClone(original);
    mutate(copy);
    assert.throws(() => validateScene(copy));
  }
  assert.equal(validateScene(original).objects.length, 1);
});
test("el historial descarta futuras acciones al editar después de deshacer y limita la memoria", () => {
  const history = new SceneHistory({ limit: 3 });
  for (let n = 0; n < 5; n++) history.commit({ n });
  assert.equal(history.entries.length, 3);
  assert.equal(history.undo().n, 3);
  assert.equal(history.undo().n, 2);
  assert.equal(history.undo(), null);
  history.commit({ n: 9 });
  assert.equal(history.canRedo, false);
  assert.equal(history.undo().n, 2);
});
