export const clamp = (value, min, max) => Math.max(min, Math.min(max, value));
export const distance = (a, b, aspect = 1) =>
  Math.hypot((a.x - b.x) * aspect, a.y - b.y);
export function pinchState(landmarks, wasPinching, aspect = 1) {
  const palm = distance(landmarks[0], landmarks[9], aspect);
  if (palm < 0.025) return false;
  const ratio = distance(landmarks[4], landmarks[8], aspect) / palm;
  // Hysteresis avoids repeated grabs caused by a trembling hand.
  return ratio < (wasPinching ? 0.48 : 0.32);
}
export function pairPose(a, b, aspect = 1) {
  return {
    x: (a.x + b.x) / 2,
    y: (a.y + b.y) / 2,
    distance: Math.max(distance(a, b, aspect), 0.025),
    angle: Math.atan2(b.y - a.y, (b.x - a.x) * aspect),
  };
}
export const angleDelta = (current, previous) =>
  Math.atan2(Math.sin(current - previous), Math.cos(current - previous));
