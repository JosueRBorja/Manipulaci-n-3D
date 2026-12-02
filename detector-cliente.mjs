export class WorkerDetector {
  constructor({ onResult, onError }) {
    Object.assign(this, { onResult, onError });
    this.worker = null;
    this.busy = false;
    this.closed = false;
    this.generation = 0;
  }
  async start() {
    this.closed = false;
    this.worker = new Worker(
      new URL("./detector-manos.worker.js", import.meta.url),
    );
    return new Promise((resolve, reject) => {
      this.startTimeout = setTimeout(() => {
        this.rejectStart = null;
        reject(new Error("El detector tardó demasiado en iniciar."));
        this.close();
      }, 45000);
      this.rejectStart = reject;
      this.worker.onerror = (event) => {
        clearTimeout(this.startTimeout);
        const error = new Error(
          event.message || "No se pudo ejecutar el detector en segundo plano.",
        );
        if (this.rejectStart) {
          this.rejectStart(error);
          this.rejectStart = null;
        } else this.onError(error);
      };
      this.worker.onmessage = ({ data }) => {
        if (this.closed) return;
        if (data.type === "ready") {
          clearTimeout(this.startTimeout);
          this.rejectStart = null;
          resolve();
        } else if (data.type === "result") {
          clearTimeout(this.frameTimeout);
          this.busy = false;
          this.onResult(data.result, data.timestamp);
        } else if (data.type === "error") {
          clearTimeout(this.startTimeout);
          clearTimeout(this.frameTimeout);
          this.busy = false;
          const error = new Error(data.message);
          if (this.rejectStart) {
            this.rejectStart(error);
            this.rejectStart = null;
          } else this.onError(error);
        }
      };
      this.worker.postMessage({ type: "init" });
    });
  }
  async capture(source, timestamp) {
    if (this.busy || this.closed || !this.worker) return;
    this.busy = true;
    const generation = this.generation;
    let frame;
    try {
      const width = source.videoWidth || source.width;
      const height = source.videoHeight || source.height;
      frame = await createImageBitmap(source, {
        resizeWidth: Math.min(width, 640),
        resizeHeight: Math.max(
          1,
          Math.round(height * Math.min(1, 640 / width)),
        ),
      });
      if (this.closed || generation !== this.generation) {
        frame.close();
        return;
      }
      this.worker.postMessage({ type: "frame", frame, timestamp }, [frame]);
      frame = null;
      this.frameTimeout = setTimeout(() => {
        if (!this.closed)
          this.onError(
            new Error(
              "El detector dejó de responder. Vuelve a activar la cámara.",
            ),
          );
      }, 3000);
    } catch (error) {
      frame?.close();
      this.busy = false;
      if (!this.closed) this.onError(error);
    }
  }
  close() {
    this.generation++;
    clearTimeout(this.startTimeout);
    clearTimeout(this.frameTimeout);
    this.closed = true;
    this.busy = false;
    this.worker?.terminate();
    this.worker = null;
    this.rejectStart?.(new Error("Inicialización cancelada."));
    this.rejectStart = null;
  }
}
