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
TOOLBAR_HEIGHT = 110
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
stroke_history = []
current_strokes = {"Left": [], "Right": []}
shape_mode = None  # None, 'line', 'rect', 'circle'
show_help = True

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
    {"name": "+", "x1": 395, "y1": 20, "x2": 445, "y2": 80, "color": (70, 70, 70), "type": "thicker"},
    {"name": "-", "x1": 455, "y1": 20, "x2": 505, "y2": 80, "color": (70, 70, 70), "type": "thinner"},
    {"name": "Linea", "x1": 520, "y1": 20, "x2": 620, "y2": 80, "color": (80, 50, 20), "type": "shape_line"},
    {"name": "Rect", "x1": 630, "y1": 20, "x2": 720, "y2": 80, "color": (20, 70, 70), "type": "shape_rect"},
    {"name": "Circulo", "x1": 730, "y1": 20, "x2": 835, "y2": 80, "color": (70, 20, 70), "type": "shape_circle"},
    {"name": "Libre", "x1": 845, "y1": 20, "x2": 935, "y2": 80, "color": (50, 50, 50), "type": "shape_free"},
    {"name": "Borrador", "x1": 945, "y1": 20, "x2": 1075, "y2": 80, "color": (80, 80, 80), "type": "eraser"},
    {"name": "Undo", "x1": 1085, "y1": 20, "x2": 1170, "y2": 80, "color": (60, 60, 60), "type": "undo"},
    {"name": "Limpiar", "x1": 20, "y1": 85, "x2": 140, "y2": 105, "color": (60, 60, 60), "type": "clear"},
    {"name": "Guardar", "x1": 155, "y1": 85, "x2": 275, "y2": 105, "color": (60, 90, 40), "type": "save"},
    {"name": "Ayuda", "x1": 290, "y1": 85, "x2": 390, "y2": 105, "color": (50, 70, 100), "type": "help"},
    {"name": "Salir", "x1": 405, "y1": 85, "x2": 505, "y2": 105, "color": (30, 30, 120), "type": "exit"},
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


def redraw_canvas():
    global canvas
    canvas = np.zeros((h, w, 3), dtype=np.uint8)
    for stroke in stroke_history:
        kind = stroke["kind"]
        color = stroke["color"]
        thickness = stroke["thickness"]

        if kind == "free":
            pts = stroke["points"]
            for i in range(1, len(pts)):
                cv2.line(canvas, pts[i - 1], pts[i], color, thickness)
        elif kind == "line":
            cv2.line(canvas, stroke["start"], stroke["end"], color, thickness)
        elif kind == "rect":
            cv2.rectangle(canvas, stroke["start"], stroke["end"], color, thickness)
        elif kind == "circle":
            radius = int(math.hypot(stroke["end"][0] - stroke["start"][0], stroke["end"][1] - stroke["start"][1]))
            cv2.circle(canvas, stroke["start"], radius, color, thickness)


def draw_toolbar(frame):
    global DRAW_COLOR, use_eraser, BRUSH_THICKNESS, shape_mode

    cv2.rectangle(frame, (0, 0), (w, TOOLBAR_HEIGHT), (35, 35, 35), -1)
    cv2.putText(frame, "Pizarra Virtual", (20, 72), cv2.FONT_HERSHEY_SIMPLEX, 1.1, (255, 255, 255), 3)

    for btn in buttons:
        cv2.rectangle(frame, (btn["x1"], btn["y1"]), (btn["x2"], btn["y2"]), btn["color"], -1)
        cv2.rectangle(frame, (btn["x1"], btn["y1"]), (btn["x2"], btn["y2"]), (255, 255, 255), 2)
        if btn["type"] != "color":
            font_scale = 0.45 if btn["y2"] <= 105 else 0.7
            y_text = btn["y1"] + (15 if btn["y2"] <= 105 else 40)
            cv2.putText(frame, btn["name"], (btn["x1"] + 8, y_text),
                        cv2.FONT_HERSHEY_SIMPLEX, font_scale, (255, 255, 255), 1 if btn["y2"] <= 105 else 2)

    mode_text = "BORRADOR" if use_eraser else "DIBUJO"
    shape_text = shape_mode if shape_mode else "free"
    mode_color = (0, 0, 255) if use_eraser else DRAW_COLOR
    cv2.putText(frame, f"Modo: {mode_text}", (980, 42), cv2.FONT_HERSHEY_SIMPLEX, 0.85, mode_color, 2)
    cv2.putText(frame, f"Grosor: {BRUSH_THICKNESS}", (980, 72), cv2.FONT_HERSHEY_SIMPLEX, 0.75, (230, 230, 230), 2)
    cv2.putText(frame, f"Figura: {shape_text}", (980, 100), cv2.FONT_HERSHEY_SIMPLEX, 0.7, (230, 230, 230), 2)



def handle_button_touch(x, y):
    global DRAW_COLOR, use_eraser, canvas, last_button_time, save_count, BRUSH_THICKNESS, shape_mode, show_help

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
            if btn["type"] == "thicker":
                BRUSH_THICKNESS = min(30, BRUSH_THICKNESS + 2)
                return True, False
            if btn["type"] == "thinner":
                BRUSH_THICKNESS = max(1, BRUSH_THICKNESS - 2)
                return True, False
            if btn["type"] == "shape_line":
                shape_mode = "line"
                use_eraser = False
                return True, False
            if btn["type"] == "shape_rect":
                shape_mode = "rect"
                use_eraser = False
                return True, False
            if btn["type"] == "shape_circle":
                shape_mode = "circle"
                use_eraser = False
                return True, False
            if btn["type"] == "shape_free":
                shape_mode = None
                use_eraser = False
                return True, False
            if btn["type"] == "eraser":
                use_eraser = True
                return True, False
            if btn["type"] == "undo":
                if stroke_history:
                    stroke_history.pop()
                    redraw_canvas()
                return True, False
            if btn["type"] == "clear":
                stroke_history.clear()
                canvas = np.zeros((h, w, 3), dtype=np.uint8)
                return True, False
            if btn["type"] == "save":
                filename = f"dibujo_{save_count}.png"
                cv2.imwrite(filename, canvas)
                save_count += 1
                return True, False
            if btn["type"] == "help":
                show_help = not show_help
                return True, False
            if btn["type"] == "exit":
                return True, True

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
    preview_frame = frame.copy()

    if result.multi_hand_landmarks and result.multi_handedness:
        for hand_landmarks, hand_info in zip(result.multi_hand_landmarks, result.multi_handedness):
            hand_label = hand_info.classification[0].label
            lm = hand_landmarks.landmark

            mp_draw.draw_landmarks(preview_frame, hand_landmarks, mp_hands.HAND_CONNECTIONS)

            idx_tip = lm[8]
            thumb_tip = lm[4]
            finger_state = fingers_up(lm)

            ix, iy = int(idx_tip.x * w), int(idx_tip.y * h)
            sx, sy = smooth_point(hand_label, ix, iy)

            pinch_dist, thumb_point, index_point = distance(thumb_tip, idx_tip, w, h)
            only_index = finger_state["index"] and not finger_state["middle"] and not finger_state["ring"] and not finger_state["pinky"]
            draw_active = sy > TOOLBAR_HEIGHT + 10 and only_index and pinch_dist < PINCH_THRESHOLD

            cv2.circle(preview_frame, (sx, sy), 10, (0, 255, 255), -1)
            cv2.line(preview_frame, thumb_point, index_point, (255, 255, 0), 2)

            touched_toolbar, should_exit = handle_button_touch(sx, sy)
            if should_exit:
                cap.release()
                cv2.destroyAllWindows()
                raise SystemExit

            if draw_active and not touched_toolbar:
                if shape_mode is None or use_eraser:
                    px, py = prev_points[hand_label]
                    if px == 0 and py == 0:
                        px, py = sx, sy
                        current_strokes[hand_label] = [(sx, sy)]
                    else:
                        current_strokes[hand_label].append((sx, sy))

                    if use_eraser:
                        cv2.line(canvas, (px, py), (sx, sy), (0, 0, 0), ERASER_THICKNESS)
                        cv2.circle(preview_frame, (sx, sy), 20, (0, 0, 255), 2)
                    else:
                        cv2.line(canvas, (px, py), (sx, sy), DRAW_COLOR, BRUSH_THICKNESS)
                        cv2.circle(preview_frame, (sx, sy), 14, DRAW_COLOR, -1)

                    prev_points[hand_label] = (sx, sy)
                else:
                    px, py = prev_points[hand_label]
                    if px == 0 and py == 0:
                        prev_points[hand_label] = (sx, sy)
                    else:
                        if shape_mode == "line":
                            cv2.line(preview_frame, (px, py), (sx, sy), DRAW_COLOR, BRUSH_THICKNESS)
                        elif shape_mode == "rect":
                            cv2.rectangle(preview_frame, (px, py), (sx, sy), DRAW_COLOR, BRUSH_THICKNESS)
                        elif shape_mode == "circle":
                            radius = int(math.hypot(sx - px, sy - py))
                            cv2.circle(preview_frame, (px, py), radius, DRAW_COLOR, BRUSH_THICKNESS)
            else:
                px, py = prev_points[hand_label]
                if px != 0 or py != 0:
                    if use_eraser and current_strokes[hand_label]:
                        stroke_history.append({
                            "kind": "free",
                            "points": current_strokes[hand_label][:],
                            "color": (0, 0, 0),
                            "thickness": ERASER_THICKNESS,
                        })
                    elif shape_mode is None and current_strokes[hand_label]:
                        stroke_history.append({
                            "kind": "free",
                            "points": current_strokes[hand_label][:],
                            "color": DRAW_COLOR,
                            "thickness": BRUSH_THICKNESS,
                        })
                    elif shape_mode == "line":
                        stroke_history.append({
                            "kind": "line",
                            "start": (px, py),
                            "end": (sx, sy),
                            "color": DRAW_COLOR,
                            "thickness": BRUSH_THICKNESS,
                        })
                        redraw_canvas()
                    elif shape_mode == "rect":
                        stroke_history.append({
                            "kind": "rect",
                            "start": (px, py),
                            "end": (sx, sy),
                            "color": DRAW_COLOR,
                            "thickness": BRUSH_THICKNESS,
                        })
                        redraw_canvas()
                    elif shape_mode == "circle":
                        stroke_history.append({
                            "kind": "circle",
                            "start": (px, py),
                            "end": (sx, sy),
                            "color": DRAW_COLOR,
                            "thickness": BRUSH_THICKNESS,
                        })
                        redraw_canvas()

                prev_points[hand_label] = (0, 0)
                current_strokes[hand_label] = []
    else:
        prev_points["Left"] = (0, 0)
        prev_points["Right"] = (0, 0)
        smooth_points["Left"] = (0, 0)
        smooth_points["Right"] = (0, 0)
        current_strokes["Left"] = []
        current_strokes["Right"] = []

    gray_canvas = cv2.cvtColor(canvas, cv2.COLOR_BGR2GRAY)
    _, inv = cv2.threshold(gray_canvas, 20, 255, cv2.THRESH_BINARY_INV)
    inv = cv2.cvtColor(inv, cv2.COLOR_GRAY2BGR)
    preview_frame = cv2.bitwise_and(preview_frame, inv)
    preview_frame = cv2.bitwise_or(preview_frame, canvas)

    if show_help:
        cv2.rectangle(preview_frame, (20, h - 135), (520, h - 15), (20, 20, 20), -1)
        cv2.rectangle(preview_frame, (20, h - 135), (520, h - 15), (255, 255, 255), 2)
        cv2.putText(preview_frame, "Funciones:", (35, h - 105), cv2.FONT_HERSHEY_SIMPLEX, 0.8, (255, 255, 255), 2)
        cv2.putText(preview_frame, "- Toca botones con la punta del indice", (35, h - 80), cv2.FONT_HERSHEY_SIMPLEX, 0.6, (230, 230, 230), 2)
        cv2.putText(preview_frame, "- Pinch = dibujar", (35, h - 55), cv2.FONT_HERSHEY_SIMPLEX, 0.6, (230, 230, 230), 2)
        cv2.putText(preview_frame, "- Linea / Rect / Circulo para figuras", (35, h - 30), cv2.FONT_HERSHEY_SIMPLEX, 0.6, (230, 230, 230), 2)

    cv2.putText(preview_frame, f"Color actual: {DRAW_COLOR}", (540, h - 25), cv2.FONT_HERSHEY_SIMPLEX, 0.7, (255, 255, 255), 2)
    frame = preview_frame

    cv2.imshow("Pizarra Virtual con Gestos", frame)

    key = cv2.waitKey(1) & 0xFF
    if key == ord('q'):
        break

cap.release()
cv2.destroyAllWindows()
