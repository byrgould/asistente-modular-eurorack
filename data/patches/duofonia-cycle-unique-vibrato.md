# Duofonía Cycle Unique + Vibrato Unipolar Positivo con Delay

- **Fecha de creación:** 2026-12-14T16:42:00.000Z
- **Última actualización:** 2026-12-14T23:26:52.121Z
- **Etiquetas:** duofonia, cycle-unique, vibrato, microtonal, mother-32
- **Objetivo:** Polifonía de 1 a 2 voces por MIDI DIN en µTune (Cycle Unique) con vibrato unipolar positivo simultáneo, intensidad controlable y retardo opcional.

## Resumen del funcionamiento

Este patch conecta 20 cables entre 11 módulos (Tubbutec µTune, Mother-32 #1, Mother-32 #2, Doepfer A-141-4 (Quad VCADSR), Doepfer A-166 (Dual Logic), Doepfer A-147-2 (VCDLFO), Doepfer A-183-2 (Offset/Att/Pol), Make Noise Maths, Mother-32 #3, Doepfer A-180-3 (Buffered Mult), Make Noise XOH). Objetivo: Polifonía de 1 a 2 voces por MIDI DIN en µTune (Cycle Unique) con vibrato unipolar positivo simultáneo, intensidad controlable y retardo opcional.

## Diagrama de conexiones

```mermaid
flowchart LR
  utune_1["Tubbutec µTune"]
  mother_32_1["Mother-32 #1"]
  mother_32_2["Mother-32 #2"]
  a_141_4_1["Doepfer A-141-4 (Quad VCADSR)"]
  a_166_1["Doepfer A-166 (Dual Logic)"]
  a_147_2_1["Doepfer A-147-2 (VCDLFO)"]
  a_183_2_1["Doepfer A-183-2 (Offset/Att/Pol)"]
  maths_1["Make Noise Maths"]
  mother_32_3["Mother-32 #3"]
  a_180_3_1["Doepfer A-180-3 (Buffered Mult)"]
  xoh_1["Make Noise XOH"]
  utune_1 -->|"1V/Oct: cv-out-1 → vco-1v-oct"| mother_32_1
  utune_1 -->|"1V/Oct: cv-out-2 → vco-1v-oct"| mother_32_2
  utune_1 -->|"Gate: gate-out-1 → mult-in"| mother_32_1
  mother_32_1 -->|"Gate: mult-1 → gate-1"| a_141_4_1
  mother_32_1 -->|"Gate: mult-2 → u1-in1"| a_166_1
  utune_1 -->|"Gate: gate-out-2 → mult-in"| mother_32_2
  mother_32_2 -->|"Gate: mult-1 → gate-2"| a_141_4_1
  mother_32_2 -->|"Gate: mult-2 → u1-in2"| a_166_1
  a_166_1 -->|"Gate: u1-or → delay-reset"| a_147_2_1
  a_141_4_1 -.->|"CV Mod: out-1 → vca-cv"| mother_32_1
  a_141_4_1 -.->|"CV Mod: out-2 → vca-cv"| mother_32_2
  a_147_2_1 -.->|"CV Mod: sine-out → in"| a_183_2_1
  a_183_2_1 -.->|"CV Mod: out-1 → vca-in"| a_147_2_1
  a_183_2_1 -.->|"CV Mod: out-2 → ch2-in"| maths_1
  a_147_2_1 -.->|"CV Mod: vca-out → mix-2"| mother_32_3
  mother_32_3 -.->|"CV Mod: vc-mix-out → in-1"| a_180_3_1
  a_180_3_1 -.->|"CV Mod: out-1a → vco-mod"| mother_32_1
  a_180_3_1 -.->|"CV Mod: out-1b → vco-mod"| mother_32_2
  mother_32_1 ==>|"Audio: vca-out → cha-l"| xoh_1
  mother_32_2 ==>|"Audio: vca-out → chb-l"| xoh_1
```

## Conexiones ordenadas por flujo lógico

| # | Etapa | Tipo | Origen | Destino | Explicación |
| :---: | :--- | :--- | :--- | :--- | :--- |
| 1 | pitch-gate | 1V/Oct | Tubbutec µTune (cv-out-1) | Mother-32 #1 (vco-1v-oct) | Tubbutec µTune (CV-out 1) envía CV de afinación (1V/Oct) hacia Mother-32 #1 (VCO 1V/OCT). Nota: Pitch 1V/Oct directo para Voz 1. |
| 2 | pitch-gate | 1V/Oct | Tubbutec µTune (cv-out-2) | Mother-32 #2 (vco-1v-oct) | Tubbutec µTune (CV-out 2) envía CV de afinación (1V/Oct) hacia Mother-32 #2 (VCO 1V/OCT). Nota: Pitch 1V/Oct directo para Voz 2. |
| 3 | pitch-gate | Gate | Tubbutec µTune (gate-out-1) | Mother-32 #1 (mult-in) | Tubbutec µTune (GATE-out 1) envía señal Gate hacia Mother-32 #1 (MULT (Entrada)). |
| 4 | pitch-gate | Gate | Mother-32 #1 (mult-1) | Doepfer A-141-4 (Quad VCADSR) (gate-1) | Mother-32 #1 (MULT 1) envía señal Gate hacia Doepfer A-141-4 (Quad VCADSR) (Gate 1). |
| 5 | pitch-gate | Gate | Mother-32 #1 (mult-2) | Doepfer A-166 (Dual Logic) (u1-in1) | Mother-32 #1 (MULT 2) envía señal Gate hacia Doepfer A-166 (Dual Logic) (Unidad 1 — Input 1). |
| 6 | pitch-gate | Gate | Tubbutec µTune (gate-out-2) | Mother-32 #2 (mult-in) | Tubbutec µTune (GATE-out 2) envía señal Gate hacia Mother-32 #2 (MULT (Entrada)). |
| 7 | pitch-gate | Gate | Mother-32 #2 (mult-1) | Doepfer A-141-4 (Quad VCADSR) (gate-2) | Mother-32 #2 (MULT 1) envía señal Gate hacia Doepfer A-141-4 (Quad VCADSR) (Gate 2). |
| 8 | pitch-gate | Gate | Mother-32 #2 (mult-2) | Doepfer A-166 (Dual Logic) (u1-in2) | Mother-32 #2 (MULT 2) envía señal Gate hacia Doepfer A-166 (Dual Logic) (Unidad 1 — Input 2). |
| 9 | pitch-gate | Gate | Doepfer A-166 (Dual Logic) (u1-or) | Doepfer A-147-2 (VCDLFO) (delay-reset) | Doepfer A-166 (Dual Logic) (Unidad 1 — OR Out) envía señal Gate hacia Doepfer A-147-2 (VCDLFO) (Delay Reset). Nota: Asegura pulso 0V/+12V sin importar si el µTune está en 5V o 12V. |
| 10 | modulation | CV Mod | Doepfer A-141-4 (Quad VCADSR) (out-1) | Mother-32 #1 (vca-cv) | Doepfer A-141-4 (Quad VCADSR) (Out 1) envía CV de modulación hacia Mother-32 #1 (VCA CV). |
| 11 | modulation | CV Mod | Doepfer A-141-4 (Quad VCADSR) (out-2) | Mother-32 #2 (vca-cv) | Doepfer A-141-4 (Quad VCADSR) (Out 2) envía CV de modulación hacia Mother-32 #2 (VCA CV). |
| 12 | modulation | CV Mod | Doepfer A-147-2 (VCDLFO) (sine-out) | Doepfer A-183-2 (Offset/Att/Pol) (in) | Doepfer A-147-2 (VCDLFO) (Sine Out) envía CV de modulación hacia Doepfer A-183-2 (Offset/Att/Pol) (In). |
| 13 | modulation | CV Mod | Doepfer A-183-2 (Offset/Att/Pol) (out-1) | Doepfer A-147-2 (VCDLFO) (vca-in) | Doepfer A-183-2 (Offset/Att/Pol) (Out 1) envía CV de modulación hacia Doepfer A-147-2 (VCDLFO) (VCA In). Nota: Unipolar positivo (0 a +4V) ANTES del VCA del retardo. |
| 14 | modulation | CV Mod | Doepfer A-183-2 (Offset/Att/Pol) (out-2) | Make Noise Maths (ch2-in) | Doepfer A-183-2 (Offset/Att/Pol) (Out 2) envía CV de modulación hacia Make Noise Maths (CH. 2 Signal In). Nota: Monitor visual de 0V usando los LEDs del bus SUM de Maths. |
| 15 | modulation | CV Mod | Doepfer A-147-2 (VCDLFO) (vca-out) | Mother-32 #3 (mix-2) | Doepfer A-147-2 (VCDLFO) (VCA Out) envía CV de modulación hacia Mother-32 #3 (MIX 2). |
| 16 | modulation | CV Mod | Mother-32 #3 (vc-mix-out) | Doepfer A-180-3 (Buffered Mult) (in-1) | Mother-32 #3 (VC MIX) envía CV de modulación hacia Doepfer A-180-3 (Buffered Mult) (In 1). |
| 17 | modulation | CV Mod | Doepfer A-180-3 (Buffered Mult) (out-1a) | Mother-32 #1 (vco-mod) | Doepfer A-180-3 (Buffered Mult) (Out 1A) envía CV de modulación hacia Mother-32 #1 (VCO MOD). |
| 18 | modulation | CV Mod | Doepfer A-180-3 (Buffered Mult) (out-1b) | Mother-32 #2 (vco-mod) | Doepfer A-180-3 (Buffered Mult) (Out 1B) envía CV de modulación hacia Mother-32 #2 (VCO MOD). |
| 19 | audio | Audio | Mother-32 #1 (vca-out) | Make Noise XOH (cha-l) | Mother-32 #1 (VCA) envía audio hacia Make Noise XOH (ChA Left In (Mono)). |
| 20 | audio | Audio | Mother-32 #2 (vca-out) | Make Noise XOH (chb-l) | Mother-32 #2 (VCA) envía audio hacia Make Noise XOH (ChB Left In (Mono)). |

## Posición de perillas, interruptores y menús

- Tubbutec µTune → MIDI Assign Mode: Cycle Unique
- Tubbutec µTune → MIDI Note Routing: DIN -> CV
- Mother-32 #1 → VCA MODE: EG
- Mother-32 #1 → VCO MOD SOURCE: EG/VCO MOD
- Mother-32 #1 → VCO MOD DESTINATION: FREQ
- Mother-32 #1 → VCO MOD AMOUNT: Full CW
- Mother-32 #2 → VCA MODE: EG
- Mother-32 #2 → VCO MOD SOURCE: EG/VCO MOD
- Mother-32 #2 → VCO MOD DESTINATION: FREQ
- Mother-32 #2 → VCO MOD AMOUNT: Full CW
- Mother-32 #3 → VC MIX: 10:00 (Intensidad Maestra)
- Doepfer A-183-2 (Offset/Att/Pol) → Att. / Pol. Switch: Att.
- Doepfer A-183-2 (Offset/Att/Pol) → Att. / Pol.: 12:00 (50% -> ±2V)
- Doepfer A-183-2 (Offset/Att/Pol) → Offset: +2V (sin LED rojo en Maths)
- Doepfer A-147-2 (VCDLFO) → VCA Mode: VCA
- Doepfer A-147-2 (VCDLFO) → Delay: Full CW (a tiempo) o CCW (retrasado)

## Normalizaciones internas afectadas

- **Mother-32 #1 (vco-mod):** Conectar un cable en VCO MOD reemplaza el EG interno en la posición superior de VCO MOD SOURCE.
- **Mother-32 #2 (vco-mod):** Conectar un cable en VCO MOD reemplaza el EG interno en la posición superior de VCO MOD SOURCE.
- **Doepfer A-166 (Dual Logic) (u1-in2):** Si Input 2 está vacío copia Input 1.
- **Doepfer A-147-2 (VCDLFO) (vca-in):** Conectar en VCA In sustituye el triángulo bipolar interno (p. ej. por un LFO ya convertido a unipolar positivo).

## Avisos orientativos

- **[TIP] Doepfer A-147-2 (VCDLFO): verifica si la salida LFO es bipolar o unipolar positiva:** En el Doepfer A-147-2, Triangle, Sine y Rectangle son bipolares (~-4V a +4V), excepto Sawtooth que es unipolar positiva (~0V a +8V). Si sales por VCA Out, confirma si lo que entra a VCA In fue desplazado a unipolar o sigue bipolar.

## Notas personales de laboratorio

Filtros sin modular por ahora. Para vibrato 0 ms sin mover la perilla Delay, conecta Maths CH. 3 Variable Out (+5V en CW) hacia A-147-2 VCA CV.
