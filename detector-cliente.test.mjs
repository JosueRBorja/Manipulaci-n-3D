import test from "node:test";
import assert from "node:assert/strict";
import { WorkerDetector } from "./detector-cliente.mjs";

function environment(t) {
  const previousWorker = globalThis.Worker,
    previousBitmap = globalThis.createImageBitmap;
  const workers = [];
  globalThis.Worker = class {
    constructor() {
      workers.push(this);
      this.messages = [];
    }
    postMessage(message) {
      this.messages.push(message);
      if (message.type === "init")
        queueMicrotask(() => this.onmessage({ data: { type: "ready" } }));
    }
    terminate() {
      this.terminated = true;
    }
    result() {
      this.onmessage({
        data: { type: "result", result: { landmarks: [] }, timestamp: 10 },
      });
    }
  };
  globalThis.createImageBitmap = async () => ({
    close() {
      this.closed = true;
    },
  });
  t.after(() => {
    globalThis.Worker = previousWorker;
    globalThis.createImageBitmap = previousBitmap;
  });
  return workers;
}
test("solo se envía una inferencia a la vez, sin acumular fotogramas", async (t) => {
  const workers = environment(t),
    results = [];
  const detector = new WorkerDetector({
    onResult: (r) => results.push(r),
    onError: (e) => {
      throw e;
    },
  });
  t.after(() => detector.close());
  await detector.start();
  await detector.capture({ width: 640, height: 360 }, 10);
  await detector.capture({ width: 640, height: 360 }, 20);
  assert.equal(workers[0].messages.filter((m) => m.type === "frame").length, 1);
  workers[0].result();
  assert.equal(results.length, 1);
  assert.equal(detector.busy, false);
  await detector.capture({ width: 640, height: 360 }, 30);
  assert.equal(workers[0].messages.filter((m) => m.type === "frame").length, 2);
});
test("cerrar el detector mientras se captura una imagen libera el bitmap y no lo envía", async (t) => {
  const workers = environment(t);
  let deliver;
  const bitmap = {
    closed: false,
    close() {
      this.closed = true;
    },
  };
  globalThis.createImageBitmap = () =>
    new Promise((resolve) => (deliver = resolve));
  const detector = new WorkerDetector({
    onResult() {},
    onError: (e) => {
      throw e;
    },
  });
  await detector.start();
  const pending = detector.capture({ width: 640, height: 360 }, 10);
  detector.close();
  deliver(bitmap);
  await pending;
  assert.equal(bitmap.closed, true);
  assert.equal(workers[0].terminated, true);
  assert.equal(workers[0].messages.length, 1);
});
