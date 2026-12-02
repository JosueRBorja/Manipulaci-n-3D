export class SceneHistory {
  constructor({ limit = 40, maxBytes = 16 * 1024 * 1024 } = {}) {
    Object.assign(this, { limit, maxBytes });
    this.entries = [];
    this.index = -1;
  }
  commit(scene) {
    const entry = JSON.stringify(scene);
    if (entry === this.entries[this.index]) return false;
    this.entries.splice(this.index + 1);
    this.entries.push(entry);
    while (
      this.entries.length > 2 &&
      (this.entries.length > this.limit ||
        this.entries.reduce((sum, item) => sum + item.length * 2, 0) >
          this.maxBytes)
    )
      this.entries.shift();
    this.index = this.entries.length - 1;
    return true;
  }
  get canUndo() {
    return this.index > 0;
  }
  get canRedo() {
    return this.index + 1 < this.entries.length;
  }
  undo() {
    return this.canUndo ? JSON.parse(this.entries[--this.index]) : null;
  }
  redo() {
    return this.canRedo ? JSON.parse(this.entries[++this.index]) : null;
  }
}
