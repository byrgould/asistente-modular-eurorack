# Guía de Usuario — Asistente Modular Eurorack

El **Asistente Modular Eurorack** es una aplicación local para consultar tus módulos, registrar o diseñar patches (sin importar el orden de los cables), generar diagramas visuales de señal y guardar tus hallazgos en un cuaderno de investigación artística. **No genera ni simula audio**: su objetivo es ayudarte a pensar, documentar, verificar y aprender síntesis modular en lenguaje claro, sin exigir conocimientos previos de electrónica ni programación.

---

## Ruta rápida: empieza en 4 pasos

1. **Inicia la aplicación:** abre una terminal en la carpeta del proyecto (`asistente-modular-eurorack`) y ejecuta:
   ```bash
   npm run dev
   ```
   *(Solo la primera vez en una computadora nueva, ejecuta antes `npm ci` para instalar las dependencias.)*
2. **Abre el navegador:** entra a `http://localhost:5173/` (o a la dirección `[UI] Local:` que aparezca en tu terminal).
3. **Crea o carga un patch:** para retomar un patch existente, ábrelo desde **Cuaderno** (*Editar / Adaptar*); para partir de una receta nueva, ve a **Taller de Patches → 4. Diseñar / Adaptar Patch** con tus módulos activos.
4. **Verifica y guarda:** haz clic en **Guardar y Verificar** en la cabecera del patch (o **Guardar como copia** si partiste de uno ya guardado y no quieres sobrescribirlo). Se generará la explicación didáctica, el diagrama visual y los archivos `.json` y `.md` en `data/patches/`.

> **Accesibilidad visual:** en la esquina superior derecha tienes el botón **Tema claro / Tema oscuro** para alternar en cualquier momento a una paleta clara de alto contraste (tu preferencia queda guardada en el navegador).

> Para cerrar la aplicación cuando termines, vuelve a la terminal y presiona `Ctrl + C`.

---

## Mapa rápido de la aplicación

La barra superior divide el programa en cuatro secciones:

| Sección | Para qué sirve | Cuándo usarla |
| :--- | :--- | :--- |
| **Taller de Patches** | Registrar cables y perillas, ver diagramas, verificar rutas, diseñar y adaptar patches | Cada vez que armes o pruebes un patch nuevo |
| **Biblioteca (21)** | Consultar entradas, salidas, controles y normalizaciones de cada módulo (incluyendo **Make Noise 0-Coast** y **Korg ARP Odyssey**); corregir fichas o agregar módulos | Al tener dudas sobre un jack/perilla o incorporar un módulo nuevo |
| **Mi Rack** | Activar/desactivar las 24 instancias físicas de tu sistema, cambiar alias, reordenar o añadir unidades | Cuando quieras trabajar solo con un subconjunto de módulos |
| **Cuaderno** | Buscar patches guardados, filtrar por etiquetas, reabrirlos en el taller y exportar `.md` | Para retomar investigaciones o preparar documentación |

---

## 1. Taller de Patches (flujo principal)

En la cabecera del taller puedes editar el **Nombre del patch**, **Objetivo sonoro**, **Etiquetas** (separadas por comas) y **Notas personales de laboratorio**. Sus botones superiores permiten:

- **Limpiar / Nuevo:** abre un lienzo en blanco con tus módulos activos del rack.
- **Descargar Markdown:** descarga un reporte legible en `.md` con la lista ordenada de cables, perillas, explicación y diagrama Mermaid *(útil para leer, imprimir o publicar; la carga editable en el Cuaderno siempre parte del archivo `.json` en `data/patches/`)*.
- **Guardar y Verificar / Actualizar y Verificar:** analiza todas las conexiones, actualiza las subpestañas **2** y **3**, y guarda o actualiza el archivo actual en tu Cuaderno (`data/patches/<id>.json` + `.md`).
- **Guardar como copia:** disponible en la cabecera cuando editas un patch cargado o con cables; crea un **nuevo archivo** (`<titulo>.json` y `<titulo>.md`) en el Cuaderno para conservar variantes sin sobrescribir el patch original.

### Subpestaña 1: Cables y Controles
Diseñada para trabajar de forma intuitiva y **sin orden obligatorio**:

- **Registrar un cable:** elige módulo origen, jack origen, módulo destino, jack destino, añade una nota opcional y pulsa **Conectar cable**.
  - *Tolerancia entrada/salida:* si registras un cable empezando por la entrada en lugar de la salida, el sistema **no lo rechaza ni modifica tu registro original**; al analizarlo lo orienta automáticamente para el diagrama y la explicación.
- **Registrar perillas, switches y botones:** en el panel derecho **Estado de perillas y switches**, selecciona módulo, control y escribe la posición (ej. `12:00`, `Full CW`, `EG`, `Cycle Unique`), luego pulsa **Fijar**.

### Subpestaña 2: Diagrama Visual
Genera un mapa interactivo de izquierda a derecha organizado por etapa de señal:

1. **MIDI / Clock** → **2. Pitch / Gate** → **3. Modulación / Utilidad** → **4. Audio**

Cada cable se dibuja con un color distinto según el tipo de señal detectada:

| Señal | Color | Estilo de línea |
| :--- | :--- | :--- |
| **Audio** | Cian | Continua |
| **CV Pitch (1V/Oct)** | Esmeralda | Continua |
| **CV Modulación** | Ámbar | Discontinua |
| **Gate** | Rosa | Continua |
| **Trigger** | Púrpura | Continua |
| **Clock** | Violeta | Discontinua |
| **MIDI** | Azul | Continua |
| **Utilidad** | Gris pizarra | Continua |

### Subpestaña 3: Verificación y Explicación
Al agregar o modificar cables, el motor organiza al instante los pasos lógicos y redacta:

- **Explicación general** del comportamiento del patch.
- **Tres columnas de flujo:** *Notas, Pitch y Gates*, *Modulación* y *Audio*.
- **Comportamiento interno y normalizaciones afectadas:** te avisa qué conexiones internas (pre-parcheadas) cambian al insertar un cable en ciertos jacks.
- **Avisos orientativos:** el sistema **nunca prohíbe parches experimentales** (*"si suena bien, sirve"*), sino que advierte detalles técnicos útiles:

| Aviso | Qué significa |
| :--- | :--- |
| **Dos salidas conectadas entre sí** | Dos salidas apuntan una a otra sin mezclador ni atenuador; conviene revisar si fue intencional. |
| **Dos entradas conectadas sin fuente** | Dos entradas unidas entre sí no reciben señal activa. |
| **Mismo jack conectado a sí mismo** | Posible error de captura o retroalimentación directa sobre un único jack. |
| **Múltiples salidas en un mismo múltiple pasivo / entrada buferizada** | Dos o más salidas entrando a un mismo grupo del múltiple pasivo (`A-180-2`) o a una misma entrada de múltiple buferizado (`A-180-3`, `MULT` de Mother-32) no mezclan señales de forma segura; para mezclar usa un sumador o mezclador (`A-185-2`, `A-135-2` o `Maths`). |
| **Señal de VCO o Pitch 1V/Oct en un múltiple pasivo** | El múltiple pasivo (`A-180-2`) sirve para Gates, Triggers o Clocks, pero causa caída de tensión en pitch `1V/Oct` o salidas de VCO. Para esas señales usa un **múltiple buferizado** del rack: `Doepfer A-180-3` o el bloque `[MULT, MULT 1, MULT 2]` de los `Moog Mother-32`. |
| **Verificar polaridad/offset de LFOs (`MultiMod`, `A-147-2`, `Maths`)** | Recuerda comprobar si el LFO es bipolar o unipolar: en `MultiMod` (Appendix C, firmware ≥ 0.7.1) cambia entre `0–10V` (verde), `±5V` (púrpura) y `0–5V` (azul) manteniendo `RESET` + pulsando `SHAPE`; en `A-147-2`, todas las ondas son bipolares (`±4V`) excepto `Sawtooth` (`0 a +8V`); en `Maths`, distingue si sales por `Unity` (`0–8V` en `Cycle`, fuera del atenuvertidor y del bus `SUM/OR`) o `Variable Outputs` (`±10V`, sujetas a atenuvertidor/offset). |
| **Señal bipolar entrando a destino unipolar positivo** | Un LFO/modulación ±5V entra a una entrada que espera `0..+5V` o `+8V`; la parte negativa podría quedar recortada salvo que agregues offset positivo. |
| **Verifica el nivel de Gate hacia Delay Reset del A-147-2** | Asegura que el Gate tenga voltaje suficiente para disparar el retardo del LFO. |
| **Mother-32: VCA MODE está en ON mientras usas VCA CV** | Si `VCA MODE` queda en `ON`, el sonido permanece abierto de forma continua aunque envíes una envolvente al jack `VCA CV`; cámbialo a `EG` si buscas notas con inicio y final. |
| **Doepfer A-185-2: revisa los interruptores de entradas vacías** | En el Precision Adder, un canal sin cable pero con su switch activo puede sumar o restar voltajes según su configuración. |

### Subpestaña 4: Diseñar / Adaptar Patch
Aquí puedes partir de un diseño completo o transformar el patch actual:

- **Diseñar patch a solicitud (Offline):** elige entre cuatro recetas adaptadas automáticamente a los módulos activos de tu rack (puedes añadir un objetivo personal opcional) y pulsa **Generar patch con mi rack activo**:
  1. *Duofonía Cycle Unique (1–2 voces) + Vibrato Positivo con Delay*
  2. *Polifonía N.U.S.S. de 8 canales (MultiWAVE + PoliMATHS + QXG + QPAS)*
  3. *Textura Ambiental Evolutiva con QPAS + MultiMod*
  4. *Interpretación Táctil Expresiva con PrssPnt*
- **Adaptar patch actual:** aplica transformaciones en un clic sobre el patch cargado:
  - *Pasar voces por filtro estéreo Make Noise QPAS* (inserta QPAS antes de XOH y añade modulación de MultiMod si está activo).
  - *Sustituir Doepfer A-141-4 por envolventes internas de Mother-32* (libera el Quad VCADSR y envía los Gates directos a Mother-32 #1 y #2).
  - *Mover vibrato de VCO MOD a suma directa 1V/Oct (A-185-2 + Maths)*.
  - *Limpiar módulos desactivados en el rack* (elimina conexiones huérfanas tras apagar módulos en **Mi Rack**).

---

## 2. Mi Rack

El sistema parte con tus **24 instancias físicas** configuradas en `data/rack.json` (incluyendo `Mother-32 #1`, `#2`, `#3`, cada QXG, **Make Noise 0-Coast** y **Korg ARP Odyssey**). Desde esta vista puedes:

- **Activar o desactivar módulos:** usa el botón **Activo / Inactivo** de cada tarjeta. Tanto el diseñador offline como el selector de cables respetarán qué módulos están encendidos en ese proyecto.
- **Reordenar módulos:** usa las flechas **Subir / Bajar** para organizar las tarjetas como en tu rack real.
- **Personalizar nombres y notas:** edita el alias visible (por ejemplo, `Mother-32 #1`) y su nota de rol, y luego pulsa **Guardar cambios**.
- **Añadir unidades adicionales:** en el bloque superior elige un módulo de la biblioteca, escribe un alias opcional y pulsa **Añadir al rack**.

---

## 3. Biblioteca de Módulos

Contiene **21 fichas técnicas independientes** (una por modelo en `data/modules/`).

- **Consultar y aprender:** busca por nombre o filtra por fabricante para ver la descripción general, rol en el sistema, jacks (etiquetados como **Entrada**, **Salida**, **Pasivo I/O** o **Bidireccional** con su rango de voltaje y polaridad), controles, normalizaciones internas y notas prácticas.
- **Corregir una ficha:** si descubres un error de voltaje, polaridad o comportamiento en algún módulo, abre su ficha y edítala para guardar una nueva revisión (el contador `revision` sube automáticamente).
- **Agregar un módulo nuevo:** pulsa **+ Nuevo** junto al buscador, define un ID único sin espacios, sus jacks y controles, y guárdalo; quedará disponible de inmediato en `data/modules/` y en **Mi Rack**.

---

## 4. Cuaderno de Investigación

Centraliza todos los patches que guardaste desde el taller:

- Busca por título, objetivo, notas o etiquetas y filtra haciendo clic en cualquier etiqueta.
- Selecciona un patch para inspeccionar su objetivo artístico, notas de laboratorio y diagrama interactivo.
- Usa **Editar / Adaptar** para cargarlo de nuevo en el **Taller de Patches**, **Exportar .md** para descargar su ficha en Markdown, o el ícono de papelera para borrarlo.

---

## Dónde se guardan tus datos

Toda tu información vive en archivos locales legibles dentro de `data/` (fáciles de respaldar o versionar con Git):

| Carpeta / Archivo | Contenido |
| :--- | :--- |
| `data/modules/*.json` | Fichas independientes de cada modelo de módulo |
| `data/rack.json` | Estado activo/inactivo, orden y alias de tus instancias físicas |
| `data/patches/*.json` | Fuente estructurada de cada patch guardado (la app la lee para reabrirlo y editarlo) |
| `data/patches/*.md` | Documentación automática en Markdown con diagrama Mermaid (`flowchart LR`) para lectura y publicación *(no se importa de vuelta como patch editable)* |

---

## Checklist rápido y solución de problemas

- [ ] **El navegador no carga o muestra error de puerto `3001`:** asegúrate de haber iniciado la app con `npm run dev` (que levanta a la vez la API en `3001` y la interfaz en `5173`), no solo el servidor frontend.
- [ ] **La terminal muestra un puerto distinto a `5173`:** abre exactamente la URL que aparece junto a `[UI] Local:` en la consola.
- [ ] **Hiciste cambios en el rack o en un patch y no aparecen al recargar:** verifica haber pulsado **Guardar cambios** (en **Mi Rack**) o **Guardar y Verificar** (en **Taller de Patches**).
- [ ] **Falta instalar dependencias tras clonar o mover el proyecto:** ejecuta `npm ci` en la raíz donde está `package.json`.
