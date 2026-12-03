# Neuro · Laboratorio local de gestos

Laboratorio 3D para explorar neuronas, mundos conectados y maquetas holográficas con gestos de las manos o con el ratón. Funciona localmente y sin internet una vez descargado.

## Imágenes del proyecto

### Neuronas conectadas

Escena con tres neuronas conectadas y controles para seleccionar, mover, rotar y escalar objetos.

![Laboratorio 3D con tres neuronas conectadas y paneles de edición](./neuro-vista.png)

### Mundo conectado

Globo con continentes de puntos, nodos y rutas luminosas que puedes manipular en el espacio 3D.

![Mundo conectado con nodos y rutas luminosas sobre un globo tridimensional](./mundo-conectado.png)

### Maqueta holográfica transformada en esfera

La maqueta se puede separar por piezas, editar y reorganizar en una esfera.

![Maqueta holográfica reorganizada en una esfera de piezas editables](./mesa-holografica.png)

## Descargar el proyecto de GitHub

Clona el repositorio completo, incluida la carpeta `vendor`:

```powershell
git clone https://github.com/JosueRBorja/Manipulaci-n-3D.git
cd Manipulaci-n-3D
node servidor.cjs
```

Después abre http://127.0.0.1:8001/3d.html. También puedes usar **Code → Download ZIP**, extraer toda la carpeta y abrirla en VS Code.

Descargar o clonar requiere internet; una vez descargado, el laboratorio funciona sin conexión. No necesitas `npm install` ni ejecutar `preparar-offline.cjs` si conservas `vendor`. GitHub almacena el código: para usar el laboratorio debes iniciar el servidor local, no abrir su archivo HTML dentro de GitHub.

## Ejecutar desde VS Code

Con Node.js 20 o posterior instalado, abre la terminal en esta carpeta:

```powershell
node servidor.cjs
```

Abre http://127.0.0.1:8001/3d.html en Chrome o Edge. Detén un servidor anterior con Ctrl+C antes de reiniciarlo. También puedes ejecutar `npm start`; no necesitas `npm install`.

La aplicación funciona sin internet. Conserva la carpeta `vendor`: incluye Three.js, MediaPipe, WebAssembly, fuentes y el modelo de manos. No abras el HTML con doble clic; la cámara y el detector necesitan el servidor local.

## Editar sin perder el trabajo

- **Deshacer / Rehacer**: botones superiores, Ctrl+Z y Ctrl+Y (también Ctrl+Mayús+Z). Los movimientos y ajustes continuos se registran como una sola edición al soltarlos. El historial conserva hasta 40 estados y limita su memoria; no continúa después de cerrar o recargar la página.
- **Recuperación automática**: la escena actual se guarda en el almacenamiento local del navegador y se recupera al volver a abrir la misma dirección. El guardado depende del navegador, perfil, dirección y puerto; no se comparte entre `localhost` y `127.0.0.1`, puertos diferentes o ventanas privadas. Si el almacenamiento no está disponible o se llena, aparece un aviso.
- **Guardar JSON**: descarga una copia de la escena completa, con objetos, piezas, posiciones, rotaciones, escalas, colores, trazos y conexiones. Esta es la copia que puedes trasladar a otro equipo.
- **Abrir JSON**: valida todo el archivo antes de sustituir la escena. La importación se puede deshacer. El selector de archivos requiere un clic de ratón o teclado, por la restricción del navegador sobre acciones nativas.
- **Duplicar**: copia la disposición, las ediciones y piezas ocultas, los trazos y la transformación del objeto. Las conexiones del duplicado apuntan a los mismos vecinos que las del original. Límite: 12 objetos por escena.
- **Eliminar**, **Borrar trazos** y **Restablecer laboratorio** se pueden deshacer durante la sesión. Restablecer vuelve a una maqueta nueva.

## Control con las manos

Activa la cámara con un clic y permite el acceso. Apunta a cualquier botón, color, objeto de la lista o casilla: se ilumina. Junta índice y pulgar para seleccionar; abre los dedos antes de elegir otra opción. Mantener la pinza no repite clics.

En **Mover**, apunta a una superficie visible del objeto, haz pinza y arrastra. **Rotar** permite girar con movimiento horizontal o vertical. Para escalar el conjunto, comienza agarrando con una mano y haz pinza con la segunda: separarlas escala, girar la línea entre ellas rota, y desplazar ambas mueve. Suelta ambas y vuelve a agarrar para cambiar de acción. Atajos 1, 2 y 3 cambian entre Mover, Rotar y Dibujar; Escape suelta.

El deslizador de profundidad se agarra con pinza y se desplaza horizontalmente. Las flechas de Biblioteca y Propiedades permiten recorrer sus opciones. Los menús no se activan mientras manipulas un objeto. Si una mano se pierde, la imagen no está lista o se interrumpe el seguimiento, se suelta la interacción. Tras volver a mostrar una mano, abre los dedos antes de agarrar.

La detección se ejecuta en un Web Worker separado del renderizado, con un solo fotograma en proceso y sin acumular una cola de imágenes. Se usan identificadores persistentes asociados por posición y confianza; Left/Right es una pista y no el identificador. El seguimiento puede perder precisión con poca luz, oclusiones o movimientos rápidos: no se ha medido una tasa de acierto con usuarios reales.

**Desactivar cámara** detiene las pistas y el worker. Al ocultar la página se suelta la interacción y se guarda la escena; al salir se detiene la cámara. El procesamiento se realiza en el equipo, sin API remota ni envío de imágenes.

## Maqueta holográfica

La maqueta tiene 80 piezas editables, representadas por dos mallas de instancias para reducir llamadas de dibujo. Las piezas siguen teniendo transformaciones y selección independientes.

- **Editar piezas**: selecciona y arrastra o gira una pieza visible. También funciona con ratón.
- **Quitar pieza** la oculta; **Restaurar** recupera las ocultas sin modificar sus posiciones.
- **Separar**, **Hacer esfera** y **Maqueta** reorganizan posición, escala y rotación con una transición de 1,4 segundos. Las piezas ocultas siguen ocultas. Maqueta devuelve las transformaciones iniciales.
- **Todo el modelo** desactiva la edición individual para manipular el conjunto. La escala con dos manos se aplica al conjunto.
- Si guardas o duplicas durante una transición, se conserva su disposición final para que la escena recuperada sea estable.
- **Barrido visual** muestra un plano de luz sobre una maqueta generada. No escanea objetos reales ni reconstruye una habitación desde la cámara.

## Otros objetos y ratón

La biblioteca conserva neuronas, átomos, esferas y el Mundo conectado. El mundo muestra un mapa estilizado, 18 nodos, 23 rutas y señales luminosas. Red neuronal añade tres neuronas conectadas; los enlaces siguen sus posiciones. Son modelos e impulsos ilustrativos, no una simulación biológica.

Sin cámara, arrastra sobre un objeto para moverlo, usa Mayús + arrastrar para rotar y la rueda para escalar. **Centrar** restablece la transformación del conjunto seleccionado. El inspector muestra la escala y posición Z local de la pieza si estás editando una; el deslizador siempre controla la profundidad del conjunto.

**Dibujar** añade trazos en un plano frente al seleccionado, unidos a él; no pinta sobre la superficie del modelo. Se admiten 40 trazos por objeto y 1800 puntos por trazo. **Enviar impulso visual** ilumina el modelo y sus conexiones.

## Comprobaciones

```powershell
npm test
```

Las pruebas cubren identidades de manos, pérdida de imagen, menús, transacciones del deslizador, cola del worker, transformaciones, duplicado, historial, validación de escenas, dependencias y servidor local. Puedes comprobar una inferencia real del worker sin activar la cámara en http://127.0.0.1:8001/verificar-offline.html.

## Organización

- `laboratorio.js`: conecta controles, interacción y ciclo de escena.
- `seguimiento.mjs`, `interaccion.mjs`: identidades, pérdida de seguimiento y estados exclusivos de interacción.
- `detector-cliente.mjs`, `detector-manos.worker.js`: captura y procesamiento de manos en segundo plano.
- `escena.mjs`, `historial.mjs`: datos de escena, validación, reconstrucción e historial.
- `modelos.js`, `holograma.js`, `mundo-red.js`: construcción y animación de modelos.
- `controles-mano.mjs`, `gestos.mjs`: controles por pinza y matemática de gestos.

Los archivos HTML y Python anteriores se conservan como prototipos independientes; el modo local descrito aquí corresponde a `3d.html`.

`preparar-offline.cjs` sirve para restaurar `vendor` si se borra y sí necesita internet; no se ejecuta para usar el laboratorio. `vendor/manifest.json` registra versiones, archivos y hashes SHA-256. Las licencias se conservan junto a las dependencias.
