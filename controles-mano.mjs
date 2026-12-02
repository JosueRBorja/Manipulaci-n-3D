// A pinch edge activates a menu once. Holding it only drags a range control.
export class HandMenu {
  constructor({
    resolve,
    activate,
    range,
    beginRange = () => {},
    endRange = () => {},
    highlight = () => {},
    cooldown = 450,
  }) {
    Object.assign(this, {
      resolve,
      activate,
      range,
      beginRange,
      endRange,
      highlight,
      cooldown,
    });
    this.active = null;
    this.lastActivation = -Infinity;
    this.hovered = [];
  }
  reset() {
    const hadRange = !!this.active;
    this.active = null;
    this.hovered = [];
    this.highlight([]);
    if (hadRange) this.endRange();
  }
  update(hands, now, blocked = false) {
    if (blocked) {
      this.reset();
      return false;
    }
    if (this.active) {
      const hand = hands.find((h) => h.id === this.active.id);
      if (
        !hand?.pinch ||
        this.active.target.disabled ||
        this.active.target.isConnected === false
      ) {
        this.reset();
        return true;
      }
      this.range(this.active.target, hand.x);
      this.hovered = [this.active.target];
      this.highlight(this.hovered);
      return true;
    }
    const targets = hands.map((hand) => ({ hand, target: this.resolve(hand) }));
    this.hovered = [
      ...new Set(targets.map((t) => t.target).filter((t) => t && !t.disabled)),
    ];
    this.highlight(this.hovered);
    const hit = targets.find(({ hand, target }) => hand.started && target);
    if (!hit) return false;
    const { hand, target } = hit;
    if (target.disabled || now - this.lastActivation < this.cooldown)
      return true;
    this.lastActivation = now;
    if (target.type === "range") {
      this.active = { id: hand.id, target };
      this.beginRange();
      this.range(target, hand.x);
    } else this.activate(target);
    return true;
  }
}

export function rangeValue(x, rect, min, max, step = 1) {
  const fraction = Math.max(
    0,
    Math.min(1, (x - rect.left) / Math.max(1, rect.width)),
  );
  return Math.max(
    min,
    Math.min(max, min + Math.round((fraction * (max - min)) / step) * step),
  );
}

export function connectHandMenu({
  document,
  viewport,
  onRelease,
  onHint,
  onRangeStart = () => {},
  onRangeEnd = () => {},
}) {
  let highlighted = [];
  const label = (target) =>
    target.getAttribute("aria-label") ||
    target.labels?.[0]?.textContent.trim() ||
    target.textContent.trim().replace(/\s+/g, " ");
  const menu = new HandMenu({
    resolve(hand) {
      const { width, height } = viewport();
      const element = document.elementFromPoint(
        hand.x * width,
        hand.y * height,
      );
      const control = element?.closest(
        'button,input[type="checkbox"],input[type="range"],label',
      );
      return control?.tagName === "LABEL" ? control.control : control;
    },
    activate(target) {
      onRelease();
      target.click();
      target.classList.add("hand-activated");
      setTimeout(() => target.classList.remove("hand-activated"), 450);
    },
    beginRange: onRangeStart,
    endRange: onRangeEnd,
    range(target, x) {
      const value = rangeValue(
        x * viewport().width,
        target.getBoundingClientRect(),
        Number(target.min),
        Number(target.max),
        Number(target.step) || 1,
      );
      if (Number(target.value) !== value) {
        target.value = value;
        target.dispatchEvent(new Event("input", { bubbles: true }));
      }
    },
    highlight(targets) {
      highlighted
        .filter((target) => !targets.includes(target))
        .forEach((target) => target.classList.remove("hand-target"));
      targets
        .filter((target) => !highlighted.includes(target))
        .forEach((target) => target.classList.add("hand-target"));
      highlighted = targets;
      onHint(
        targets.length
          ? menu.active
            ? "Desliza la mano · abre para soltar"
            : `Pinza para seleccionar: ${label(targets[0])}`
          : "Apunta con el índice · haz pinza para seleccionar",
      );
    },
  });
  return menu;
}
