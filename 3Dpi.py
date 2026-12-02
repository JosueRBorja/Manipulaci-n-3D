import cv2
import mediapipe as mp
import numpy as np
import math

# =========================
# Configuración de AR
# =========================
PINCH_THRESHOLD = 0.05
obj_pos = [0, 0, 500]  # Posición 3D (Z es profundidad)
obj_rot = [0, 0, 0]
is_grabbing = False

# Definir los puntos de un Cubo 3D (vértices)
size = 100
points_3d = np.array([
    [-size, -size, -size], [size, -size, -size], [size, size, -size], [-size, size, -size],
    [-size, -size, size], [size, -size, size], [size, size, size], [-size, size, size]
], dtype=np.float32)

# Definir las conexiones del cubo (aristas)
edges = [(0,1), (1,2), (2,3), (3,0), (4,5), (5,6), (6,7), (7,4), (0,4), (1,5), (2,6), (3,7)]

# =========================
# Setup MediaPipe
# =========================
mp_hands = mp.solutions.hands
hands = mp_hands.Hands(min_detection_confidence=0.8, min_tracking_confidence=0.8)

def project_points(points, rotation, translation, w, h):
    """ Proyecta puntos 3D a coordenadas 2D de la imagen """
    # Matrices de rotación
    rx, ry, rz = np.radians(rotation)
    
    # Matriz de rotación total
    Rx = np.array([[1, 0, 0], [0, math.cos(rx), -math.sin(rx)], [0, math.sin(rx), math.cos(rx)]])
    Ry = np.array([[math.cos(ry), 0, math.sin(ry)], [0, 1, 0], [-math.sin(ry), 0, math.cos(ry)]])
    Rz = np.array([[math.cos(rz), -math.sin(rz), 0], [math.sin(rz), math.cos(rz), 0], [0, 0, 1]])
    R = Rz @ Ry @ Rx

    projected_points = []
    for p in points:
        # Rotar punto
        p_rot = R @ p
        # Trasladar (mover a la posición del objeto)
        p_final = p_rot + translation
        
        # Proyección simple (Perspectiva)
        # f es la distancia focal simulada
        f = 600 
        if p_final[2] != 0:
            x_2d = int((p_final[0] * f / p_final[2]) + w // 2)
            y_2d = int((p_final[1] * f / p_final[2]) + h // 2)
            projected_points.append((x_2d, y_2d))
            
    return projected_points

# =========================
# Main Loop
# =========================
cap = cv2.VideoCapture(0)

while True:
    ret, frame = cap.read()
    if not ret: break
    frame = cv2.flip(frame, 1)
    h, w, _ = frame.shape
    
    rgb = cv2.cvtColor(frame, cv2.COLOR_BGR2RGB)
    results = hands.process(rgb)

    if results.multi_hand_landmarks:
        for hand_landmarks in results.multi_hand_landmarks:
            # Detectar Pinch
            thumb = hand_landmarks.landmark[4]
            index = hand_landmarks.landmark[8]
            dist = math.hypot(thumb.x - index.x, thumb.y - index.y)

            if dist < PINCH_THRESHOLD:
                is_grabbing = True
                # El objeto sigue a la mano
                obj_pos[0] = (index.x - 0.5) * w * 1.5
                obj_pos[1] = (index.y - 0.5) * h * 1.5
            else:
                is_grabbing = False

            # Rotación automática
            obj_rot[0] += 2
            obj_rot[1] += 3
            
            # Dibujar esqueleto de la mano
            mp.solutions.drawing_utils.draw_landmarks(frame, hand_landmarks, mp_hands.HAND_CONNECTIONS)

    # --- RENDERIZADO AR ---
    pts_2d = project_points(points_3d, obj_rot, obj_pos, w, h)

    if len(pts_2d) == 8:
        color = (255, 191, 0) if is_grabbing else (0, 255, 0)
        # Dibujar las líneas del cubo
        for edge in edges:
            cv2.line(frame, pts_2d[edge[0]], pts_2d[edge[1]], color, 3)

    # Interface
    cv2.putText(frame, "REALIDAD AUMENTADA UIDE", (20, 40), 1, 1.5, (255, 255, 255), 2)
    cv2.putText(frame, f"Estado: {'AGARRADO' if is_grabbing else 'LIBRE'}", (20, 80), 1, 1.2, (0, 255, 255), 2)

    cv2.imshow("Pizarra AR 3D", frame)
    if cv2.waitKey(1) & 0xFF == ord('q'): break

cap.release()
cv2.destroyAllWindows()