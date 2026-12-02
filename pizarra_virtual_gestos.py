import cv2
import math
import time
import numpy as np
import mediapipe as mp

# =========================
# Configuración
# =========================
CAPTURE_WIDTH = 1280
CAPTURE_HEIGHT = 720
TOOLBAR_HEIGHT = 95
PINCH_THRESHOLD = 35
BRUSH_THICKNESS = 7
ERASER_THICKNESS = 45
SMOOTHING = 4
BUTTON_COOLDOWN = 0.35

# Color inicial (BGR)
DRAW_COLOR = (255, 0, 0)  # azul
use_eraser = False
last_button_time = 0
save_count = 1

# =========================
# MediaPipe Hands
# =========================
mp_hands = mp.solutions.hands
mp_draw = mp.solutions.drawing_utils

hands = mp_hands.Hands(
    static_image_mode=False,
    max_num_hands=2,
    min_detection_confidence=0.7,
    min_tracking_confidence=0.7,
)

# =========================
# Cámara
# =========================
cap = cv2.VideoCapture(0) 
cap.set(cv2.CAP_PROP_FRAME_WIDTH, CAPTURE_WIDTH)
cap.set(cv2.CAP_PROP_FRAME_HEIGHT, CAPTURE_HEIGHT)

ret, frame = cap.read()
if not ret:
    raise RuntimeError("No se pudo abrir la cámara.")

h, w, _ = frame.shape
canvas = np.zeros((h, w, 3), dtype=np.uint8)

# Historial por mano para dibujar suave
prev_points = {
    "Left": (0, 0),
    "Right": (0, 0),
}

smooth_points = {
    "Left": (0, 0),
    "Right": (0, 0),
}

# =========================
# Botones táctiles
# =========================
buttons = [
    {"name": "Azul", "x1": 20,  "y1": 20, "x2": 80,  "y2": 80, "color": (255, 0, 0),   "type": "color"},
    {"name": "Verde", "x1": 95,  "y1": 20, "x2": 155, "y2": 80, "color": (0, 255, 0),   "type": "color"},
    {"name": "Rojo", "x1": 170, "y1": 20, "x2": 230, "y2": 80, "color": (0, 0, 255),   "type": "color"},
    {"name": "Amarillo", "x1": 245, "y1": 20, "x2": 305, "y2": 80, "color": (0, 255, 255), "type": "color"},
    {"name": "Morado", "x1": 320, "y1": 20, "x2": 380, "y2": 80, "color": (255, 0, 255), "type": "color"},
    {"name": "Borrador", "x1": 470, "y1": 20, "x2": 600, "y2": 80, "color": (80, 80, 80), "type": "eraser"},
    {"name": "Limpiar", "x1": 620, "y1": 20, "x2": 740, "y2": 80, "color": (60, 60, 60), "type": "clear"},
    {"name": "Guardar", "x1": 760, "y1": 20, "x2": 880, "y2": 80, "color": (60, 90, 40), "type": "save"},
    {"name": "Salir", "x1": 900, "y1": 20, "x2": 1020, "y2": 80, "color": (30, 30, 120), "type": "exit"},
]


def distance(p1, p2, width, height):
    x1, y1 = int(p1.x * width), int(p1.y * height)
    x2, y2 = int(p2.x * width), int(p2.y * height)
    return math.hypot(x2 - x1, y2 - y1), (x1, y1), (x2, y2)


def fingers_up(landmarks):
    tips = {"index": 8, "middle": 12, "ring": 16, "pinky": 20}
    pip = {"index": 6, "middle": 10, "ring": 14, "pinky": 18}
    status = {}
    for name in tips:
        status[name] = landmarks[tips[name]].y < landmarks[pip[name]].y
    return status


def smooth_point(hand_label, x, y):
    sx, sy = smooth_points[hand_label]
    if sx == 0 and sy == 0:
        sx, sy = x, y
    else:
        sx = sx + (x - sx) // SMOOTHING
        sy = sy + (y - sy) // SMOOTHING
    smooth_points[hand_label] = (sx, sy)
    return sx, sy


def draw_toolbar(frame):
    global DRAW_COLOR, use_eraser

    cv2.rectangle(frame, (0, 0), (w, TOOLBAR_HEIGHT), (35, 35, 35), -1)
    cv2.putText(frame, "Pizarra Virtual", (20, 92), cv2.FONT_HERSHEY_SIMPLEX, 1.2, (255, 255, 255), 3)

    for btn in buttons:
        cv2.rectangle(frame, (btn["x1"], btn["y1"]), (btn["x2"], btn["y2"]), btn["color"], -1)
        cv2.rectangle(frame, (btn["x1"], btn["y1"]), (btn["x2"], btn["y2"]), (255, 255, 255), 2)

        if btn["type"] not in ["color"]:
            cv2.putText(frame, btn["name"], (btn["x1"] + 10, btn["y1"] + 40),
                        cv2.FONT_HERSHEY_SIMPLEX, 0.8, (255, 255, 255), 2)

    mode_text = "BORRADOR" if use_eraser else "DIBUJO"
    mode_color = (0, 0, 255) if use_eraser else DRAW_COLOR
    cv2.putText(frame, f"Modo: {mode_text}", (1040, 58), cv2.FONT_HERSHEY_SIMPLEX, 1, mode_color, 3)
    cv2.putText(frame, "Toca botones con tu dedo", (1040, 88), cv2.FONT_HERSHEY_SIMPLEX, 0.6, (220, 220, 220), 2)



def handle_button_touch(x, y):
    global DRAW_COLOR, use_eraser, canvas, last_button_time, save_count

    now = time.time()
    if now - last_button_time < BUTTON_COOLDOWN:
        return False, False

    for btn in buttons:
        if btn["x1"] <= x <= btn["x2"] and btn["y1"] <= y <= btn["y2"]:
            last_button_time = now

            if btn["type"] == "color":
                DRAW_COLOR = btn["color"]
                use_eraser = False
                return True, False

            if btn["type"] == "eraser":
                use_eraser = True
                return True, False

            if btn["type"] == "clear":
                canvas = np.zeros((h, w, 3), dtype=np.uint8)
                return True, False

            if btn["type"] == "save":
                filename = f"dibujo_{save_count}.png"
                cv2.imwrite(filename, canvas)
                save_count += 1
                return True, False

            if btn["type"] == "exit":
                return True, True

    return False, False


while True:
    ret, frame = cap.read()
    if not ret:
        break

    frame = cv2.flip(frame, 1)
    rgb = cv2.cvtColor(frame, cv2.COLOR_BGR2RGB)
    result = hands.process(rgb)

    draw_toolbar(frame)

    if result.multi_hand_landmarks and result.multi_handedness:
        for hand_landmarks, hand_info in zip(result.multi_hand_landmarks, result.multi_handedness):
            hand_label = hand_info.classification[0].label  # Left o Right
            lm = hand_landmarks.landmark

            mp_draw.draw_landmarks(frame, hand_landmarks, mp_hands.HAND_CONNECTIONS)

            idx_tip = lm[8]
            thumb_tip = lm[4]
            finger_state = fingers_up(lm)

            ix, iy = int(idx_tip.x * w), int(idx_tip.y * h)
            sx, sy = smooth_point(hand_label, ix, iy)

            pinch_dist, thumb_point, index_point = distance(thumb_tip, idx_tip, w, h)
            only_index = finger_state["index"] and not finger_state["middle"] and not finger_state["ring"] and not finger_state["pinky"]

            cv2.circle(frame, (sx, sy), 10, (0, 255, 255), -1)
            cv2.line(frame, thumb_point, index_point, (255, 255, 0), 2)

            # Si toca la barra, activa botones sin teclado
            touched_toolbar, should_exit = handle_button_touch(sx, sy)
            if should_exit:
                cap.release()
                cv2.destroyAllWindows()
                raise SystemExit

            # Dibujar solo fuera de la barra y cuando hace pinch con el índice activo
            if sy > TOOLBAR_HEIGHT + 10 and only_index and pinch_dist < PINCH_THRESHOLD and not touched_toolbar:
                px, py = prev_points[hand_label]
                if px == 0 and py == 0:
                    px, py = sx, sy

                if use_eraser:
                    cv2.line(canvas, (px, py), (sx, sy), (0, 0, 0), ERASER_THICKNESS)
                    cv2.circle(frame, (sx, sy), 20, (0, 0, 255), 2)
                else:
                    cv2.line(canvas, (px, py), (sx, sy), DRAW_COLOR, BRUSH_THICKNESS)
                    cv2.circle(frame, (sx, sy), 14, DRAW_COLOR, -1)

                prev_points[hand_label] = (sx, sy)
            else:
                prev_points[hand_label] = (0, 0)
    else:
        prev_points["Left"] = (0, 0)
        prev_points["Right"] = (0, 0)
        smooth_points["Left"] = (0, 0)
        smooth_points["Right"] = (0, 0)

    # Mezclar canvas con frame
    gray_canvas = cv2.cvtColor(canvas, cv2.COLOR_BGR2GRAY)
    _, inv = cv2.threshold(gray_canvas, 20, 255, cv2.THRESH_BINARY_INV)
    inv = cv2.cvtColor(inv, cv2.COLOR_GRAY2BGR)
    frame = cv2.bitwise_and(frame, inv)
    frame = cv2.bitwise_or(frame, canvas)

    # Indicador simple
    cv2.putText(frame, f"Color actual: {DRAW_COLOR}", (20, h - 20), cv2.FONT_HERSHEY_SIMPLEX, 0.7, (255, 255, 255), 2)

    cv2.imshow("Pizarra Virtual con Gestos", frame)

    key = cv2.waitKey(1) & 0xFF # Permite cerrar con 'q' además del botón de salir
    if key == ord('q'):
        break

cap.release() 
cv2.destroyAllWindows()
