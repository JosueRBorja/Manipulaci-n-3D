// Classic worker: MediaPipe's WASM loader uses importScripts inside this worker.
let detector;
self.onmessage = async ({ data }) => {
  try {
    if (data.type === "init") {
      const { HandLandmarker, FilesetResolver } = await import(
        "./vendor/mediapipe/vision_bundle.mjs"
      );
      const vision = await FilesetResolver.forVisionTasks(
        new URL("./vendor/mediapipe/wasm", self.location.href).href,
      );
      detector = await HandLandmarker.createFromOptions(vision, {
        baseOptions: {
          modelAssetPath: new URL(
            "./vendor/mediapipe/hand_landmarker.task",
            self.location.href,
          ).href,
        },
        runningMode: "VIDEO",
        numHands: 2,
        minHandDetectionConfidence: 0.65,
        minTrackingConfidence: 0.65,
        minHandPresenceConfidence: 0.65,
      });
      self.postMessage({ type: "ready" });
    } else if (data.type === "frame") {
      if (!detector) throw new Error("Detector no inicializado");
      self.postMessage({
        type: "result",
        result: detector.detectForVideo(data.frame, data.timestamp),
        timestamp: data.timestamp,
      });
    }
  } catch (error) {
    self.postMessage({ type: "error", message: error.message });
  } finally {
    data.frame?.close();
  }
};
