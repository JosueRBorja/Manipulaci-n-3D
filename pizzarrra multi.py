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
PINCH_THRESHOLD = 35  # Ajustar según la cámara y distancia
BRUSH_THICKNESS = 7
ERASER_THICKNESS = 45
SMOOTHING = 3        # Suavizado ligeramente menor para mayor responsividad
BUTTON_COOLDOWN = 0.35

# Colores UI (BGR)
CLR_ACCENT = (255, 191, 0)   
CLR_WHITE = (240, 240, 240) 
DRAW_COLOR = (255, 0, 0)     # Color inicial

# Estilo de dibujo para el esqueleto de la mano
mp_drawing = mp.solutions.drawing_utils
mp_drawing_styles = mp.solutions.drawing_styles

# Estados globales (Desvinculados de lateralidad)
use_eraser = False
last_button_time = 0
stroke_history = []  # Para Undo, opcional

# =========================
# MediaPipe & Cámara
# =========================
mp_hands = mp.solutions.hands
# --- CAMBIO CLAVE 1: Configurar para MÍNIMO 6 manos ---
hands = mp_hands.Hands(
    static_image_mode=False,
    max_num_hands=8,                 # Soportamos hasta 8 para asegurar 6 estables
    min_detection_confidence=0.6,     # Ligeramente menor para detectar más manos
    min_tracking_confidence=0.6
)

cap = cv2.VideoCapture(0)
cap.set(cv2.CAP_PROP_FRAME_WIDTH, CAPTURE_WIDTH)
cap.set(cv2.CAP_PROP_FRAME_HEIGHT, CAPTURE_HEIGHT)

h, w = CAPTURE_HEIGHT, CAPTURE_WIDTH
canvas = np.zeros((h, w, 3), dtype=np.uint8)

# Diccionarios para rastrear MÚLTIPLES manos por índice de detección
smooth_pts = {}      # Puntos suavizados actuales
prev_points = {}     # Puntos anteriores para dibujar líneas

# =========================
# Definición de Botones UI
# =========================
buttons = [
    {"name": "Azul", "x1": 250, "y1": 25, "x2": 300, "y2": 75, "color": (255, 0, 0), "type": "color"},
    {"name": "Verde", "x1": 315, "y1": 25, "x2": 365, "y2": 75, "color": (0, 255, 0), "type": "color"},
    {"name": "Rojo", "x1": 380, "y1": 25, "x2": 430, "y2": 75, "color": (0, 0, 255), "type": "color"},
    {"name": "Amarillo", "x1": 445, "y1": 25, "x2": 495, "y2": 75, "color": (0, 255, 255), "type": "color"},
    
    # Nuevo botón de Borrador integrado
    {"name": "Borrador", "x1": 510, "y1": 25, "x2": 560, "y2": 75, "color": (0, 0, 0), "type": "eraser"},
    
    {"name": "Undo", "x1": 20, "y1": 150, "x2": 110, "y2": 210, "color": (60, 60, 60), "type": "undo"},
    {"name": "Limpiar", "x1": 20, "y1": 230, "x2": 110, "y2": 290, "color": (40, 40, 40), "type": "clear"},

    # BOTÓN SALIR 
    {"name": "SALIR", "x1": 580, "y1": 640, "x2": 700, "y2": 700, "color": (20, 20, 150), "type": "exit"},
]

# =========================
# Funciones Auxiliares
# =========================
def distance(p1, p2):
    return math.hypot(p2.x - p1.x, p2.y - p1.y) * 1000

def smooth_point(hand_id, x, y):
    if hand_id not in smooth_pts:
        smooth_pts[hand_id] = (x, y)
        return x, y
    sx, sy = smooth_pts[hand_id]
    nx, ny = sx + (x - sx) // SMOOTHING, sy + (y - sy) // SMOOTHING
    smooth_pts[hand_id] = (nx, ny)
    return nx, ny

def draw_static_ui(frame):
    overlay = frame.copy()
    cv2.rectangle(overlay, (0, 0), (w, TOOLBAR_HEIGHT), (25, 25, 25), -1)
    cv2.putText(overlay, "PIZARRA MULTI-MANO (6+)", (20, 50), cv2.FONT_HERSHEY_DUPLEX, 0.7, CLR_ACCENT, 2)
    
    for btn in buttons:
        # Dibujar fondo del botón
        cv2.rectangle(overlay, (btn["x1"], btn["y1"]), (btn["x2"], btn["y2"]), btn["color"], -1)
        # Borde y texto
        cv2.rectangle(overlay, (btn["x1"], btn["y1"]), (btn["x2"], btn["y2"]), CLR_WHITE, 1)
        cv2.putText(overlay, btn["name"], (btn["x1"]+2, btn["y1"]-5), cv2.FONT_HERSHEY_SIMPLEX, 0.45, CLR_WHITE, 1)
        
    cv2.addWeighted(overlay, 0.7, frame, 0.3, 0, frame)

def handle_buttons(x, y):
    global DRAW_COLOR, use_eraser, last_button_time, canvas, stroke_history
    now = time.time()
    if now - last_button_time < BUTTON_COOLDOWN: return False
    
    for btn in buttons:
        if btn["x1"] <= x <= btn["x2"] and btn["y1"] <= y <= btn["y2"]:
            last_button_time = now
            t = btn["type"]
            if t == "color": DRAW_COLOR = btn["color"]; use_eraser = False
            elif t == "eraser": use_eraser = True
            elif t == "clear": canvas[:] = 0; stroke_history.clear()
            elif t == "undo": pass # Opcional: implementar redraw si usas historial
            elif t == "exit": return "exit"
            return True
    return False

# =========================
# Bucle Principal
# =========================
while True:
    ret, frame = cap.read()
    if not ret: break
    frame = cv2.flip(frame, 1)
    rgb = cv2.cvtColor(frame, cv2.COLOR_BGR2RGB)
    
    # Procesar fotograma con MediaPipe
    result = hands.process(rgb)
    
    # 1. Dibujar la Interfaz Estática (Fondo de barra de herramientas)
    draw_static_ui(frame)

    # 2. Procesar Múltiples Manos y Dibujar Esqueletos
    if result.multi_hand_landmarks:
        # --- CAMBIO CLAVE 2: Iterar sobre CUALQUIER mano detectada (hasta el límite definido) ---
        for hand_idx, hand_landmarks in enumerate(result.multi_hand_landmarks):
            
            # --- CAMBIO CLAVE 3: Dibujar el ESQUELETO en la imagen de cámara ---
            mp_drawing.draw_landmarks(
                frame,
                hand_landmarks,
                mp_hands.HAND_CONNECTIONS,
                mp_drawing_styles.get_default_hand_landmarks_style(),
                mp_drawing_styles.get_default_hand_connections_style()
            )

            # Obtener coordenadas del índice (Landmark 8)
            lm = hand_landmarks.landmark
            ix, iy = int(lm[8].x * w), int(lm[8].y * h)
            
            # Suavizar la posición por ID de mano para evitar temblores
            sx, sy = smooth_point(hand_idx, ix, iy)
            
            # Calcular 'pinch' (distancia índice-pulgar) para dibujar
            dist = distance(lm[8], lm[4])
            is_pinching = dist < PINCH_THRESHOLD
            
            # Dibujar puntero visual sobre el dedo índice en la cámara
            puntero_clr = DRAW_COLOR if not use_eraser else (255,255,255)
            cv2.circle(frame, (sx, sy), 8 if not is_pinching else 4, puntero_clr, 2 if not is_pinching else -1)

            # 3. Lógica de Interacción (Botones o Dibujo)
            
            # Lógica de Botones (Cualquier mano en zona UI)
            if sy < TOOLBAR_HEIGHT or sy > 600: # Zonas de UI
                if is_pinching: # Activación por 'pinch'
                    action = handle_buttons(sx, sy)
                    if action == "exit":
                        cap.release()
                        cv2.destroyAllWindows()
                        exit()

            # Lógica de Dibujo (Cualquier mano fuera de zona UI)
            elif sy > TOOLBAR_HEIGHT and sy < 600:
                if is_pinching:
                    # Inicializar punto anterior si es el primer frame de dibujo de esta mano
                    if hand_idx not in prev_points or prev_points[hand_idx] == (0,0):
                        prev_points[hand_idx] = (sx, sy)
                    
                    px, py = prev_points[hand_idx]
                    
                    # Definir color y grosor (Borrador vs Lápiz)
                    draw_clr = (0, 0, 0) if use_eraser else DRAW_COLOR
                    thick = ERASER_THICKNESS if use_eraser else BRUSH_THICKNESS
                    
                    # Dibujar línea en el canvas negro
                    cv2.line(canvas, (px, py), (sx, sy), draw_clr, thick)
                    
                    # Actualizar punto anterior para el siguiente frame
                    prev_points[hand_idx] = (sx, sy)
                else:
                    # Resetear punto anterior si se suelta el 'pinch'
                    prev_points[hand_idx] = (0, 0)

    # 4. Mezcla Final: Cámara (con esqueletos) + Dibujo
    gray_canvas = cv2.cvtColor(canvas, cv2.COLOR_BGR2GRAY)
    _, inv = cv2.threshold(gray_canvas, 10, 255, cv2.THRESH_BINARY_INV)
    
    # Enmascarar la cámara donde hay dibujo
    frame_bg = cv2.bitwise_and(frame, cv2.cvtColor(inv, cv2.COLOR_GRAY2BGR))
    # Sumar el dibujo coloreado
    final_frame = cv2.bitwise_or(frame_bg, canvas)

    cv2.imshow("Cyber Pizarra PRO - MultiMano", final_frame)
    if cv2.waitKey(1) & 0xFF == ord('q'): break

cap.release()
cv2.destroyAllWindows()