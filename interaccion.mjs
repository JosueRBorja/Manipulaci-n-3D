export class InteractionState {
  constructor() {
    this.state = "idle";
    this.currentGrab = null;
  }
  get grab() {
    return this.currentGrab;
  }
  set grab(value) {
    this.currentGrab = value;
    this.state = !value
      ? "idle"
      : value.source === "pair"
        ? "pair"
        : value.part
          ? "part"
          : "drag";
  }
  menu(active, hovering) {
    if (!this.currentGrab)
      this.state = active ? "menu" : hovering ? "hover" : "idle";
  }
  reset() {
    this.grab = null;
  }
  get manipulating() {
    return this.currentGrab !== null;
  }
}
