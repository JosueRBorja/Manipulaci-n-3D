import cv2
import math
import time
import numpy as np
import mediapipe as mp

# =========================
# Configuración y Estética
# =========================
CAPTURE_WIDTH = 1280
CAPTURE_HEIGHT = 720
TOOLBAR_HEIGHT = 110
PINCH_THRESHOLD = 35
BRUSH_THICKNESS = 7
ERASER_THICKNESS = 45
SMOOTHING = 5
BUTTON_COOLDOWN = 0.35

# Colores UI (BGR)
CLR_ACCENT = (255, 191, 0)   
CLR_WHITE = (240, 240, 240) 
DRAW_COLOR = (255, 0, 0)     

# Estilo de dibujo para el esqueleto de la mano
HAND_CONN_STYL = mp.solutions.drawing_styles.get_default_hand_connections_style()
HAND_LAND_STYL = mp.solutions.drawing_styles.get_default_hand_landmarks_style()

# Estados globales
use_eraser = False
last_button_time = 0
stroke_history = []
current_strokes = {"Left": [], "Right": []}
shape_mode = None 

# =========================
# MediaPipe & Cámara
# =========================
mp_hands = mp.solutions.hands
mp_draw = mp.solutions.drawing_utils
hands = mp_hands.Hands(min_detection_confidence=0.7, min_tracking_confidence=0.7)

cap = cv2.VideoCapture(0)
cap.set(cv2.CAP_PROP_FRAME_WIDTH, CAPTURE_WIDTH)
cap.set(cv2.CAP_PROP_FRAME_HEIGHT, CAPTURE_HEIGHT)

h, w = CAPTURE_HEIGHT, CAPTURE_WIDTH
canvas = np.zeros((h, w, 3), dtype=np.uint8)
smooth_points = {"Left": (0, 0), "Right": (0, 0)}
prev_points = {"Left": (0, 0), "Right": (0, 0)}

# =========================
# Definición de Botones (Traducidos)
# =========================
buttons = [
    {"name": "Azul", "x1": 250, "y1": 25, "x2": 300, "y2": 75, "color": (255, 0, 0), "type": "color"},
    {"name": "Verde", "x1": 315, "y1": 25, "x2": 365, "y2": 75, "color": (0, 255, 0), "type": "color"},
    {"name": "Rojo", "x1": 380, "y1": 25, "x2": 430, "y2": 75, "color": (0, 0, 255), "type": "color"},
    {"name": "Amarillo", "x1": 445, "y1": 25, "x2": 495, "y2": 75, "color": (0, 255, 255), "type": "color"},
    
    {"name": "Borrar", "x1": 20, "y1": 150, "x2": 110, "y2": 210, "color": (60, 60, 60), "type": "undo"},
    {"name": "Limpiar", "x1": 20, "y1": 230, "x2": 110, "y2": 290, "color": (40, 40, 40), "type": "clear"},
    {"name": "Grosor+", "x1": 20, "y1": 310, "x2": 110, "y2": 370, "color": (70, 70, 70), "type": "thicker"},
    {"name": "Grosor-", "x1": 20, "y1": 390, "x2": 110, "y2": 450, "color": (70, 70, 70), "type": "thinner"},

    {"name": "Linea", "x1": 1170, "y1": 150, "x2": 1260, "y2": 210, "color": (80, 50, 50), "type": "shape_line"},
    {"name": "Rectan", "x1": 1170, "y1": 230, "x2": 1260, "y2": 290, "color": (50, 80, 50), "type": "shape_rect"},
    {"name": "Circulo", "x1": 1170, "y1": 310, "x2": 1260, "y2": 370, "color": (50, 50, 80), "type": "shape_circle"},
    {"name": "Libre", "x1": 1170, "y1": 390, "x2": 1260, "y2": 450, "color": (30, 30, 30), "type": "shape_free"},

    # BOTÓN SALIR AJUSTADO
    {"name": "SALIR", "x1": 580, "y1": 640, "x2": 700, "y2": 700, "color": (20, 20, 150), "type": "exit"},
]

def distance(p1, p2):
    return math.hypot(p2.x - p1.x, p2.y - p1.y) * 1000

def fingers_up(landmarks):
    tips = [8, 12, 16, 20]
    pips = [6, 10, 14, 18]
    return [landmarks[tips[i]].y < landmarks[pips[i]].y for i in range(4)]

def smooth_point(label, x, y):
    sx, sy = smooth_points[label]
    if sx == 0: return x, y
    return sx + (x - sx) // SMOOTHING, sy + (y - sy) // SMOOTHING

def redraw_canvas():
    global canvas
    canvas = np.zeros((h, w, 3), dtype=np.uint8)
    for s in stroke_history:
        if s["kind"] == "free":
            for i in range(1, len(s["points"])):
                cv2.line(canvas, s["points"][i-1], s["points"][i], s["color"], s["thickness"])
        elif s["kind"] == "line": cv2.line(canvas, s["start"], s["end"], s["color"], s["thickness"])
        elif s["kind"] == "rect": cv2.rectangle(canvas, s["start"], s["end"], s["color"], s["thickness"])
        elif s["kind"] == "circle":
            r = int(math.hypot(s["end"][0]-s["start"][0], s["end"][1]-s["start"][1]))
            cv2.circle(canvas, s["start"], r, s["color"], s["thickness"])

def draw_ui(frame, sx, sy):
    overlay = frame.copy()
    cv2.rectangle(overlay, (0, 0), (w, TOOLBAR_HEIGHT), (20, 20, 20), -1)
    cv2.addWeighted(overlay, 0.7, frame, 0.3, 0, frame)
    
    cv2.putText(frame, "PIZARRA DIGITAL UIDE", (20, 50), cv2.FONT_HERSHEY_DUPLEX, 0.7, CLR_ACCENT, 2)
    cv2.line(frame, (20, 65), (280, 65), CLR_ACCENT, 1)

    for btn in buttons:
        is_hover = (btn["x1"] <= sx <= btn["x2"] and btn["y1"] <= sy <= btn["y2"])
        clr = btn["color"]
        border_clr = (255, 255, 255) if is_hover else (120, 120, 120)
        thick = 2 if is_hover else 1

        if btn["type"] == "color":
            cv2.rectangle(frame, (btn["x1"], btn["y1"]), (btn["x2"], btn["y2"]), clr, -1)
        else:
            sub_rect = frame[btn["y1"]:btn["y2"], btn["x1"]:btn["x2"]]
            rect_bg = np.full(sub_rect.shape, 40, dtype=np.uint8)
            frame[btn["y1"]:btn["y2"], btn["x1"]:btn["x2"]] = cv2.addWeighted(sub_rect, 0.5, rect_bg, 0.5, 0)
        
        cv2.rectangle(frame, (btn["x1"], btn["y1"]), (btn["x2"], btn["y2"]), border_clr, thick)
        cv2.putText(frame, btn["name"], (btn["x1"]+5, btn["y1"]+35), cv2.FONT_HERSHEY_SIMPLEX, 0.45, CLR_WHITE, 1)

    # Info de estado traducida
    info_y = 35
    cv2.putText(frame, f"MODO: {'BORRADOR' if use_eraser else 'DIBUJO'}", (1000, info_y), 1, 1.2, CLR_ACCENT if not use_eraser else (0,0,255), 2)
    cv2.putText(frame, f"FORMA: {str(shape_mode).upper() if shape_mode else 'LIBRE'}", (1000, info_y+35), 1, 1, CLR_WHITE, 1)

def handle_buttons(x, y):
    global DRAW_COLOR, use_eraser, BRUSH_THICKNESS, shape_mode, last_button_time, stroke_history, canvas
    now = time.time()
    if now - last_button_time < BUTTON_COOLDOWN: return False, False
    
    for btn in buttons:
        if btn["x1"] <= x <= btn["x2"] and btn["y1"] <= y <= btn["y2"]:
            last_button_time = now
            t = btn["type"]
            if t == "color": DRAW_COLOR = btn["color"]; use_eraser = False
            elif t == "undo" and stroke_history: stroke_history.pop(); redraw_canvas()
            elif t == "clear": stroke_history.clear(); canvas[:] = 0
            elif t == "thicker": BRUSH_THICKNESS = min(50, BRUSH_THICKNESS+2)
            elif t == "thinner": BRUSH_THICKNESS = max(2, BRUSH_THICKNESS-2)
            elif "shape" in t: shape_mode = t.replace("shape_",""); use_eraser = False
            if t == "shape_free": shape_mode = None
            elif t == "exit": return True, True
            return True, False
    return False, False

# =========================
# Bucle Principal
# =========================
while True:
    ret, frame = cap.read()
    if not ret: break
    frame = cv2.flip(frame, 1)
    rgb = cv2.cvtColor(frame, cv2.COLOR_BGR2RGB)
    result = hands.process(rgb)
    sx, sy = 0, 0 
    
    if result.multi_hand_landmarks:
        for hand_landmarks, hand_info in zip(result.multi_hand_landmarks, result.multi_handedness):
            # Dibujar esqueleto de la mano
            mp_draw.draw_landmarks(frame, hand_landmarks, mp_hands.HAND_CONNECTIONS, HAND_LAND_STYL, HAND_CONN_STYL)

            label = hand_info.classification[0].label
            lm = hand_landmarks.landmark
            ix, iy = int(lm[8].x * w), int(lm[8].y * h)
            sx, sy = smooth_point(label, ix, iy)
            smooth_points[label] = (sx, sy)
            dist = distance(lm[8], lm[4])
            f_up = fingers_up(lm)
            
            cursor_clr = DRAW_COLOR if label == "Right" else CLR_ACCENT
            cv2.circle(frame, (sx, sy), 10 if dist > PINCH_THRESHOLD else 5, cursor_clr, 2)

            # Mano Izquierda controla la Interfaz
            if label == "Left":
                btn_hit, s_exit = handle_buttons(sx, sy)
                if s_exit: 
                    cap.release()
                    cv2.destroyAllWindows()
                    exit()

            # Mano Derecha para dibujar
            if label == "Right" and sy > TOOLBAR_HEIGHT:
                is_drawing = f_up[0] and not f_up[1] and dist < PINCH_THRESHOLD
                if is_drawing:
                    px, py = prev_points[label]
                    if px == 0: px, py = sx, sy
                    if shape_mode is None or use_eraser:
                        current_strokes[label].append((sx, sy))
                        if use_eraser: cv2.line(canvas, (px, py), (sx, sy), (0,0,0), ERASER_THICKNESS)
                        else: cv2.line(canvas, (px, py), (sx, sy), DRAW_COLOR, BRUSH_THICKNESS)
                    else:
                        if shape_mode == "line": cv2.line(frame, (px, py), (sx, sy), DRAW_COLOR, 2)
                        elif shape_mode == "rect": cv2.rectangle(frame, (px, py), (sx, sy), DRAW_COLOR, 2)
                    prev_points[label] = (sx, sy)
                else:
                    px, py = prev_points[label]
                    if px != 0:
                        if shape_mode and not use_eraser:
                            stroke_history.append({"kind": shape_mode, "start": (px, py), "end": (sx, sy), "color": DRAW_COLOR, "thickness": BRUSH_THICKNESS})
                            redraw_canvas()
                        elif current_strokes[label]:
                            stroke_history.append({"kind": "free", "points": current_strokes[label][:], "color": (0,0,0) if use_eraser else DRAW_COLOR, "thickness": ERASER_THICKNESS if use_eraser else BRUSH_THICKNESS})
                        prev_points[label] = (0, 0)
                        current_strokes[label] = []

    draw_ui(frame, sx, sy)
    
    # Procesamiento final para mezclar cámara y dibujo
    gray_canvas = cv2.cvtColor(canvas, cv2.COLOR_BGR2GRAY)
    _, inv = cv2.threshold(gray_canvas, 10, 255, cv2.THRESH_BINARY_INV)
    frame_bg = cv2.bitwise_and(frame, cv2.cvtColor(inv, cv2.COLOR_GRAY2BGR))
    final_frame = cv2.bitwise_or(frame_bg, canvas)

    cv2.imshow("Cyber Pizarra UIDE - PRO", final_frame)
    if cv2.waitKey(1) & 0xFF == ord('q'): break

cap.release()
cv2.destroyAllWindows()