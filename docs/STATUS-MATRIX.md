# Matriz de estado de la reconstrucción

Generada desde `docs/status/matrix.json` (2026-11-29) con `node tools/status/matrix.mjs`. Cada hilo actualiza sus filas; no editar este archivo a mano.

Niveles: **extraído** (bytes fuera del IPA) · **decodificado** (estructura leída sin pérdida) · **interpretado** (semántica comprobada con datos o con el ejecutable) · **integrado** (usado por el motor) · **verificado** (prueba automatizada o contraste con el original).

| Sistema | Recurso | Extr. | Decod. | Interp. | Integr. | Verif. | Responsable | Evidencia |
|---|---|:-:|:-:|:-:|:-:|:-:|---|---|
| Animación | convención cuaternión/matrices | — | — | ✅ | ✅ | ✅ | hilo 1 / hilo 4 | skin56TRS (conjugado) = getRelativeTransformation 0x28b750; M = T·R·S |
| Animación | pistas canales 1-5, 9-13 (2.582 pistas, 975 clips) | ✅ | ✅ | ✅ | 🟡 | ✅ | hilo 1 | 57.246 muestras fiend82Key sanas (hilo 5); escalares por eje: adaptador toFullWidthTracks (PR #2), no integrado en el motor |
| Animación | canales 6/7/8 (4 pistas) | ✅ | ✅ | ✅ | — | ✅ | hilo 4 | la factoría devuelve NULL (switch 0x292ae4): el juego no los reproduce |
| Animación | canal 14 morph (30) y 257/258/261 UV (300) | ✅ | ✅ | 🟡 | ❌ | ❌ | hilo 1 / hilo 2 | semántica por clase del ejecutable (CWeight, CTextureTransform); sin aplicar |
| Animación | interpolación y muestreo | — | — | ✅ | 🟡 | 🟡 | hilo 4 / hilo 1 | juego: SLERP Irrlicht, ms enteros truncados; motor v0.112: nlerp (pendiente PR aparte) |
| Animación | clips (intervalos ms) | ✅ | ✅ | ✅ | ❌ | 🟡 | hilo 1 | ticksPerSecond=1000 (CTimelineController); final_boss_anims sin clips |
| Animación | skinning CPU | — | — | ✅ | 🟡 | 🟡 | hilo 4 / hilo 5 | juego divide por la suma de pesos (0x2c06ec); skin56Pose lanza error (pendiente PR aparte) |
| Audio | 447 .wav | ✅ | 🟡 | 🟡 | 🟡 | 🟡 | hilo 2 / hilo 3 | 430 completos, 17 con discrepancias; no vinculados al combate |
| BDAE | 1.271 .bdae (BRES, reubicaciones) | ✅ | ✅ | ✅ | 🟡 | ✅ | hilo 1 / hilo 4 | recover50 + tabla de punteros autoritativa (loader 0x2c19ac); 6.829/6.898 partes triangulares |
| BDAE | grafo de escena (nodos, TRS, jerarquía, instancias) | ✅ | ✅ | ✅ | ❌ | ✅ | hilo 1 | poses horneadas + ejecutable; solo en engine/bdae (PR #2), no en el motor HTML |
| BDAE | mallas de personajes | ✅ | ✅ | 🟡 | ❌ | 🟡 | hilo 1 | posiciones e índices verificados; atributos no posicionales sin semántica |
| BDAE | pieles (bind shape, inverse bind, pesos) | ✅ | ✅ | ✅ | ❌ | ✅ | hilo 1 | LBS a 0,0015 u contra 4 poses horneadas del marine |
| Campaña | 12 misiones + tutorial | ✅ | 🟡 | 🟡 | 🟡 | 🟡 | hilo 3 / hilo 2 | catálogo de 13 entradas en el menú (regresión de navegador); 0/12 misiones jugables |
| Contenedores | 19 .pack, 3.540 archivos | ✅ | ✅ | 🟡 | — | ✅ | hilo 5 | tools/pipeline/stages/ipa-inventory.mjs; npm run test:local (recuentos = STATUS.md) |
| Contenedores | cifrado de .bin (consts.bin, etc.) | ✅ | ✅ | ✅ | ❌ | 🟡 | hilo 4 / hilo 3 | LCG + rol/ror descrito en 0x1c884c; hilo 3 descifra consts.bin (354 parámetros de IA) |
| Enemigos | IMP, Heavy Daemon, Red Daemon, Spider Boss | ✅ | ✅ | ✅ | ❌ | 🟡 | hilo 1 | causa: pistas escalares no aplicadas; corregido en decodificador; IMP verificado (0,0 u) |
| Enemigos | jefe final (34 piezas rígidas) | ✅ | ✅ | ✅ | ❌ | 🟡 | hilo 1 | colocación en reposo verificada; animación sin clips |
| Eventos | 967 .cff | ✅ | ✅ | 🟡 | ❌ | 🟡 | hilo 3 | 519 assets event (NAP) con status hypothesis/pending; runtime nova-cff-runtime.js (rama del hilo 3) |
| IA | arquetipos y parámetros | ✅ | ✅ | 🟡 | ❌ | 🟡 | hilo 3 | 9 assets ai; 354 parámetros de consts.bin |
| Interfaz | 46 .bsprite, 66 .off | ✅ | ❌ | ❌ | ❌ | ❌ | sin asignar | solo inventariados |
| Mapas | 21 .lvl (59 tipos de registro, 27 visuales estáticos) | ✅ | 🟡 | 🟡 | 🟡 | 🟡 | hilo 2 / hilo 4 | 19/21 decodificados (level_mp y untitled sin soporte); constructores parciales 0x7b5bc; PR #5 docs/MAPS-MATERIALS.md |
| Mapas | 13 escenarios de campaña | ✅ | ✅ | 🟡 | 🟡 | 🟡 | hilo 2 | STATUS.md: reconstrucción geométrica; huecos, transparencias e iluminación pendientes |
| Mapas | 21 .col | ✅ | ✅ | ✅ | 🟡 | ✅ | hilo 2 | 21/21: unión de <sector>_col.bdae colocados por el LVL; 98–100 % de vértices exactos con cuaternión conjugado (PR #5) |
| Mapas | BDAE estático: efectos, materiales, entradas de vértice, instancias | ✅ | ✅ | ✅ | ❌ | 🟡 | hilo 2 | 1271/1271 archivos; API engine/formats/level-assembly.js buildBatches() (PR #5), sin integrar en el render de campaña |
| Materiales | 523 .tga + BTEX (PVRTC2/4, RGBA4444) | ✅ | ✅ | 🟡 | 🟡 | 🟡 | hilo 2 | PVRTC JS = referencia C en 448/448 (PR #5); materiales: blend hecho, additive hipótesis |
| Materiales | lightmaps (ranura ambient, CHANNEL2→uv1, 396 efectos) | ✅ | ✅ | 🟡 | 🟡 | ❌ | hilo 2 / hilo 4 | integrados solo como clasificación; escala ×1/×2 y combinadores pendientes del ejecutable |
| Motor | HTML v0.112 → 123 módulos (engine/legacy) | ✅ | — | ✅ | ✅ | ✅ | hilo 5 | reconstrucción idéntica byte a byte (SHA eb357459…) + regresión Chromium igual a la referencia |
| Motor | menú Anniversary, wallpaper, HUD, zoom 8–16×, práctica, Horda, P2P, campañas | — | — | — | ✅ | 🟡 | hilo 5 | tools/qa/browser-regression.mjs (sin errores, igual a la referencia); Android y P2P físico pendientes |

**Resumen (completo/aplicable):** extracted 24/24 · decoded 19/23 · interpreted 15/27 · integrated 3/26 · verified 9/28

Leyenda: ✅ completo · 🟡 parcial · ❌ no · — no aplica
