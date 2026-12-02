import { distance } from "./gestos.mjs";

// Handedness is a hint, never an identifier: both detections may say "Right".
export class HandTracker {
  constructor({ maxAge = 350, maxDistance = 0.3, minConfidence = 0.6 } = {}) {
    Object.assign(this, { maxAge, maxDistance, minConfidence });
    this.tracks = new Map();
    this.serial = 0;
  }

  reset() {
    this.tracks.clear();
  }

  update(result, now, aspect = 1) {
    const detections = (result.landmarks || [])
      .map((landmarks, index) => {
        const category = result.handedness?.[index]?.[0];
        return {
          landmarks,
          label: category?.categoryName || "",
          confidence: category?.score ?? 1,
          point: landmarks[0],
        };
      })
      .filter(
        (d) =>
          d.point &&
          Number.isFinite(d.point.x) &&
          Number.isFinite(d.point.y) &&
          d.confidence >= this.minConfidence,
      )
      .slice(0, 2);
    const previous = [...this.tracks.values()].filter(
      (track) => now - track.time <= this.maxAge,
    );
    let best = { cost: Infinity, ids: [] };
    const search = (index, used, ids, cost) => {
      if (index === detections.length) {
        if (cost < best.cost) best = { cost, ids };
        return;
      }
      const detection = detections[index];
      for (const track of previous) {
        if (used.has(track.id)) continue;
        const movement = distance(track.point, detection.point, aspect);
        if (movement > this.maxDistance) continue;
        const elapsed = Math.min(now - track.time, 150);
        const predicted = {
          x: track.point.x + (track.velocity?.x || 0) * elapsed,
          y: track.point.y + (track.velocity?.y || 0) * elapsed,
        };
        const mismatch =
          track.label && detection.label && track.label !== detection.label
            ? 0.025
            : 0;
        search(
          index + 1,
          new Set([...used, track.id]),
          [...ids, track.id],
          cost + distance(predicted, detection.point, aspect) + mismatch,
        );
      }
      search(index + 1, used, [...ids, null], cost + this.maxDistance + 0.05);
    };
    search(0, new Set(), [], 0);
    const active = detections.map((detection, index) => {
      const previous = this.tracks.get(best.ids[index]);
      const elapsed = previous ? Math.max(16, now - previous.time) : 1;
      return {
        ...detection,
        id: best.ids[index] || `hand-${++this.serial}`,
        time: now,
        velocity: previous
          ? {
              x: (detection.point.x - previous.point.x) / elapsed,
              y: (detection.point.y - previous.point.y) / elapsed,
            }
          : { x: 0, y: 0 },
      };
    });
    this.tracks = new Map(active.map((track) => [track.id, track]));
    return active;
  }
}

export class TrackingWatchdog {
  constructor(timeout = 350) {
    this.timeout = timeout;
    this.lastFrame = null;
  }
  reset() {
    this.lastFrame = null;
  }
  touch(now) {
    this.lastFrame = now;
  }
  expired(now, ready = true) {
    return (
      !ready || (this.lastFrame !== null && now - this.lastFrame > this.timeout)
    );
  }
}
