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
TOPBAR_HEIGHT = 100
BOTTOMBAR_HEIGHT = 78
PINCH_THRESHOLD = 35
BRUSH_THICKNESS = 7
ERASER_THICKNESS = 45
SMOOTHING = 4
BUTTON_COOLDOWN = 0.45 # Un poco más de tiempo para evitar activaciones dobles

# Colores UI
CLR_ACCENT = (255, 191, 0) 
CLR_WHITE = (245, 245, 245)
DRAW_COLOR = (255, 0, 0)

# Estados globales
use_eraser = False
last_button_time = 0
save_count = 1
recognized_text = ""
last_prediction = "-"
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
# Diccionario de Letras (OCR Simple)
# =========================
def generate_templates(size=64):
    templates = {}
    for ch in "ABCDEFGHIJKLMNOPQRSTUVWXYZ":
        img = np.zeros((size, size), dtype=np.uint8)
        cv2.putText(img, ch, (10, 50), cv2.FONT_HERSHEY_SIMPLEX, 1.8, 255, 3, cv2.LINE_AA)
        templates[ch] = img
    return templates

LETTER_TEMPLATES = generate_templates()

# =========================
# Lógica de Reconocimiento
# =========================
def reconocer_letra():
    global recognized_text, last_prediction
    gray = cv2.cvtColor(canvas, cv2.COLOR_BGR2GRAY)
    _, binary = cv2.threshold(gray, 20, 255, cv2.THRESH_BINARY)
    puntos = cv2.findNonZero(binary)
    
    if puntos is None:
        last_prediction = "Vacio"
        return

    x, y, bw, bh = cv2.boundingRect(puntos)
    roi = binary[y:y+bh, x:x+bw]
    roi_res = cv2.resize(roi, (64, 64))
    
    mejor_letra = "?"
    mejor_puntaje = -1
    
    for letra, temp in LETTER_TEMPLATES.items():
        res = cv2.matchTemplate(roi_res, temp, cv2.TM_CCOEFF_NORMED)
        _, max_val, _, _ = cv2.minMaxLoc(res)
        if max_val > mejor_puntaje:
            mejor_puntaje = max_val
            mejor_letra = letra
            
    if mejor_puntaje > 0.15:
        last_prediction = f"{mejor_letra} ({int(mejor_puntaje*100)}%)"
        recognized_text += mejor_letra
    else:
        last_prediction = "No clara"

# =========================
# Botones
# =========================
buttons = [
    {"name": "Azul", "x1": 250, "y1": 20, "x2": 310, "y2": 80, "color": (255, 0, 0), "type": "color"},
    {"name": "Verde", "x1": 325, "y1": 20, "x2": 385, "y2": 80, "color": (0, 255, 0), "type": "color"},
    {"name": "Rojo", "x1": 400, "y1": 20, "x2": 460, "y2": 80, "color": (0, 0, 255), "type": "color"},
    
    {"name": "Atras", "x1": 20, "y1": 175, "x2": 95, "y2": 235, "color": (60, 60, 60), "type": "undo"},
    {"name": "Borrar", "x1": 20, "y1": 250, "x2": 95, "y2": 310, "color": (40, 40, 40), "type": "clear"},
    {"name": "Salir", "x1": 20, "y1": 550, "x2": 95, "y2": 610, "color": (20, 20, 100), "type": "exit"},

    {"name": "Libre", "x1": 1180, "y1": 175, "x2": 1260, "y2": 235, "color": (50, 50, 50), "type": "shape_free"},
    {"name": "Leer", "x1": 1180, "y1": 475, "x2": 1260, "y2": 535, "color": (120, 80, 20), "type": "recognize"},
]

def draw_ui(frame, sx, sy):
    cv2.rectangle(frame, (0, 0), (w, TOPBAR_HEIGHT), (30, 30, 30), -1)
    cv2.putText(frame, "PIZARRA DIGITAL UIDE", (20, 55), cv2.FONT_HERSHEY_DUPLEX, 0.8, CLR_ACCENT, 2)
    
    for btn in buttons:
        # Efecto de iluminar al pasar el dedo
        hover = (btn["x1"] <= sx <= btn["x2"] and btn["y1"] <= sy <= btn["y2"])
        color = tuple(min(c + 50, 255) for c in btn["color"]) if hover else btn["color"]
        
        cv2.rectangle(frame, (btn["x1"], btn["y1"]), (btn["x2"], btn["y2"]), color, -1)
        cv2.rectangle(frame, (btn["x1"], btn["y1"]), (btn["x2"], btn["y2"]), (255,255,255), 1)
        cv2.putText(frame, btn["name"], (btn["x1"]+5, btn["y2"]-20), 1, 0.8, (255,255,255), 1)

# =========================
# Main Loop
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
            label = hand_info.classification[0].label
            lm = hand_landmarks.landmark
            mp_draw.draw_landmarks(frame, hand_landmarks, mp_hands.HAND_CONNECTIONS)
            
            ix, iy = int(lm[8].x * w), int(lm[8].y * h)
            sx, sy = ix, iy # Para simplificar, puedes usar smoothing aquí
            
            dist = math.hypot(lm[8].x - lm[4].x, lm[8].y - lm[4].y) * 100
            
            # --- ACCIÓN DEL MENÚ (Mano Izquierda) ---
            if label == "Left":
                now = time.time()
                if now - last_button_time > BUTTON_COOLDOWN:
                    for btn in buttons:
                        if btn["x1"] <= sx <= btn["x2"] and btn["y1"] <= sy <= btn["y2"]:
                            last_button_time = now
                            t = btn["type"]
                            if t == "color": DRAW_COLOR = btn["color"]
                            elif t == "clear": canvas[:] = 0; recognized_text = ""
                            elif t == "undo" and stroke_history: stroke_history.pop(); # (Redraw opcional)
                            elif t == "recognize": reconocer_letra() # <--- AQUÍ SE ACTIVA EL BOTÓN LEER
                            elif t == "exit": cap.release(); cv2.destroyAllWindows(); exit()

            # --- DIBUJO (Mano Derecha) ---
            if label == "Right" and sy > TOPBAR_HEIGHT:
                if dist < 6: # Gesto de pinza
                    px, py = prev_points[label]
                    if px != 0:
                        cv2.line(canvas, (px, py), (sx, sy), DRAW_COLOR, BRUSH_THICKNESS)
                    prev_points[label] = (sx, sy)
                else:
                    prev_points[label] = (0, 0)

    draw_ui(frame, sx, sy)
    
    # Combinar cámara y dibujo
    inv = cv2.cvtColor(cv2.cvtColor(canvas, cv2.COLOR_BGR2GRAY), cv2.COLOR_GRAY2BGR)
    _, mask = cv2.threshold(cv2.cvtColor(inv, cv2.COLOR_BGR2GRAY), 10, 255, cv2.THRESH_BINARY_INV)
    frame_bg = cv2.bitwise_and(frame, frame, mask=mask)
    final = cv2.add(frame_bg, canvas)

    cv2.putText(final, f"Texto: {recognized_text}", (20, h-30), 1, 1.5, (0, 255, 255), 2)
    cv2.putText(final, f"Prediccion: {last_prediction}", (w-400, h-30), 1, 1.2, (200, 255, 200), 2)

    cv2.imshow("Pizarra Pro UIDE", final)
    if cv2.waitKey(1) & 0xFF == ord('q'): break

cap.release()
cv2.destroyAllWindows()