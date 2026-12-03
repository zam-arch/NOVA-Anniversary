# Matriz de estado de la reconstrucción

Generada desde `docs/status/matrix.json` (2026-11-29) con `node tools/status/matrix.mjs`. Cada hilo actualiza sus filas; no editar este archivo a mano.

Niveles: **extraído** (bytes fuera del IPA) · **decodificado** (estructura leída sin pérdida) · **interpretado** (semántica comprobada con datos o con el ejecutable) · **integrado** (usado por el motor) · **verificado** (prueba automatizada o contraste con el original).

| Sistema | Recurso | Extr. | Decod. | Interp. | Integr. | Verif. | Responsable | Evidencia |
|---|---|:-:|:-:|:-:|:-:|:-:|---|---|
| Animación | convención cuaternión/matrices | — | — | ✅ | ✅ | ✅ | hilo 1 / hilo 4 | skin56TRS (conjugado) = getRelativeTransformation 0x28b750; M = T·R·S |
| Animación | pistas canales 1-5, 9-13 (2.582 pistas, 975 clips) | ✅ | ✅ | ✅ | ✅ | ✅ | hilo 1 | v0.113-dev: los 7 bancos de characterData112 se reconstruyen desde los .bdae con todos los canales aplicables (tools/integration/characters-fullwidth.mjs); runtime = decodificador en fotogramas clave (< 3e-5 u) |
| Animación | canales 6/7/8 (4 pistas) | ✅ | ✅ | ✅ | — | ✅ | hilo 4 | la factoría devuelve NULL (switch 0x292ae4): el juego no los reproduce |
| Animación | canal 14 morph (30) y 257/258/261 UV (300) | ✅ | ✅ | 🟡 | ❌ | ❌ | hilo 1 / hilo 2 | semántica por clase del ejecutable (CWeight, CTextureTransform); sin aplicar |
| Animación | interpolación y muestreo | — | — | ✅ | 🟡 | 🟡 | hilo 4 / hilo 1 | juego: SLERP Irrlicht, ms enteros truncados; motor v0.112: nlerp (pendiente PR aparte) |
| Animación | clips (intervalos ms) | ✅ | ✅ | ✅ | ❌ | 🟡 | hilo 1 | ticksPerSecond=1000 (CTimelineController); final_boss_anims sin clips |
| Animación | skinning CPU | — | — | ✅ | 🟡 | 🟡 | hilo 4 / hilo 5 | juego divide por la suma de pesos (0x2c06ec); skin56Pose lanza error (pendiente PR aparte) |
| Armas | configuración de 7 armas | ✅ | ✅ | 🟡 | 🟡 | ❌ | hilo 3 | nombres de parámetros; weapons.json (PR #4); sin verificar contra el juego |
| Audio | 447 .wav | ✅ | 🟡 | 🟡 | 🟡 | 🟡 | hilo 2 / hilo 3 | 430 completos, 17 con discrepancias; no vinculados al combate; hilo 3: sonidos/voces vinculados por nombre a perfiles (existencia verificada) |
| BDAE | 1.271 .bdae (BRES, reubicaciones) | ✅ | ✅ | ✅ | 🟡 | ✅ | hilo 1 / hilo 4 | recover50 + tabla de punteros autoritativa (loader 0x2c19ac); 6.829/6.898 partes triangulares |
| BDAE | grafo de escena (nodos, TRS, jerarquía, instancias) | ✅ | ✅ | ✅ | ❌ | ✅ | hilo 1 | poses horneadas + ejecutable; solo en engine/bdae (PR #2), no en el motor HTML |
| BDAE | mallas de personajes | ✅ | ✅ | 🟡 | ❌ | 🟡 | hilo 1 | posiciones e índices verificados; atributos no posicionales sin semántica |
| BDAE | pieles (bind shape, inverse bind, pesos) | ✅ | ✅ | ✅ | ❌ | ✅ | hilo 1 | LBS a 0,0015 u contra 4 poses horneadas del marine |
| Campaña | 12 misiones + tutorial | ✅ | ✅ | ✅ | 🟡 | ✅ | hilo 3 | tabla del ejecutable vmaddr 0x3fb5bc: jr_tutorial_old, level_01, level_02, jr_Level_01_part1, jr_Level_01_part2, bk_level_01, bk_level_02, jr_level_02, RF_level_01, mc_level_01, mc_level_02, mc_level_03, mc_level_boss (STR_FPS_LEVEL_01..12); campaign.json; 0/12 jugables en el motor |
| Campaña | dependencias de recursos por nivel | ✅ | ✅ | ✅ | 🟡 | 🟡 | hilo 3 | levels.json; solo faltan 4 recursos en el IPA (PR #4) |
| Campaña | orden de los 13 niveles y progresión nivel → siguiente | ✅ | ✅ | ✅ | 🟡 | ✅ | hilo 4 | tabla 0x3fb5bc del ejecutable; campaignData93 lista 13 entradas (pendiente contrastar el orden en el motor) |
| Contenedores | 19 .pack, 3.540 archivos | ✅ | ✅ | 🟡 | — | ✅ | hilo 5 | tools/pipeline/stages/ipa-inventory.mjs; npm run test:local (recuentos = STATUS.md) |
| Contenedores | cifrado de .bin (consts.bin, etc.) | ✅ | ✅ | ✅ | 🟡 | ✅ | hilo 4 / hilo 3 | LCG del ejecutable (0x1c884c); 50/50 pares con colas; tabla empírica = LCG; herramienta en PR #4 |
| Enemigos | IMP, Heavy Daemon, Red Daemon, Spider Boss | ✅ | ✅ | ✅ | ✅ | ✅ | hilo 1 | v0.113-dev: error en fotogramas clave frente a Rig.poseAt de hasta 547 u (40 % del tamaño) en v0.112 → < 3e-5 u; residual entre claves 0,03–0,29 % por nlerp frente a SLERP |
| Enemigos | jefe final (34 piezas rígidas) | ✅ | ✅ | ✅ | ❌ | 🟡 | hilo 1 | colocación en reposo verificada; animación sin clips |
| Eventos | 967 .cff | ✅ | ✅ | 🟡 | 🟡 | 🟡 | hilo 3 | 967/967; reloj y condiciones = hipótesis; runtime JS + NAP; recuentos = v0.105 |
| Eventos | planificador CFF (bloques temporizados, esperas, While, saltos) | ✅ | ✅ | ✅ | ❌ | ✅ | hilo 4 | reloj congelado mientras un bloque espera; modelo de referencia cff_ref.py; pendiente la latencia de 61 manejadores |
| Horda/Oleadas | oleadas (gestor → entrada → portal → enemigos) | ✅ | ✅ | ✅ | 🟡 | ✅ | hilo 3 | grafo; 364/365 entradas resueltas (PR #4) |
| IA | constantes de IA (354 parámetros) | ✅ | ✅ | 🟡 | ❌ | 🟡 | hilo 3 | asignación lista↔enemigo por prefijo; XML válido; 9 assets ai NAP |
| Interfaz | 46 .bsprite, 66 .off | ✅ | ❌ | ❌ | ❌ | ❌ | sin asignar | solo inventariados |
| Mapas | 21 .lvl (59 tipos de registro, 27 visuales estáticos) | ✅ | 🟡 | 🟡 | 🟡 | 🟡 | hilo 2 / hilo 4 | 19/21 decodificados (level_mp y untitled sin soporte); constructores parciales 0x7b5bc; PR #5 docs/MAPS-MATERIALS.md; hilo 3: grafo de enlaces medido por campo (PR #4) |
| Mapas | 13 escenarios de campaña | ✅ | ✅ | 🟡 | 🟡 | 🟡 | hilo 2 | STATUS.md: reconstrucción geométrica; huecos, transparencias e iluminación pendientes |
| Mapas | 21 .col | ✅ | ✅ | ✅ | 🟡 | ✅ | hilo 2 | 21/21: unión de <sector>_col.bdae colocados por el LVL; 98–100 % de vértices exactos con cuaternión conjugado (PR #5) |
| Mapas | BDAE estático: efectos, materiales, entradas de vértice, instancias | ✅ | ✅ | ✅ | ❌ | 🟡 | hilo 2 | 1271/1271 archivos; API engine/formats/level-assembly.js buildBatches() (PR #5), sin integrar en el render de campaña |
| Mapas | fábrica de entidades LVL (tipo → tamaño, constructor, fuente) | ✅ | ✅ | 🟡 | ❌ | ✅ | hilo 4 | 61/61 tipos usados en los niveles tienen caso; faltan nombres de clases sin asserts y del enemigo tipo 29; tipo 112 = waypoint de cámara (interpretado) |
| Materiales | 523 .tga + BTEX (PVRTC2/4, RGBA4444) | ✅ | ✅ | 🟡 | 🟡 | 🟡 | hilo 2 | PVRTC JS = referencia C en 448/448 (PR #5); materiales: blend hecho, additive hipótesis |
| Materiales | lightmaps (ranura ambient, CHANNEL2→uv1, 396 efectos) | ✅ | ✅ | 🟡 | 🟡 | ❌ | hilo 2 / hilo 4 | integrados solo como clasificación; escala ×1/×2 y combinadores pendientes del ejecutable |
| Mecánicas | 354 parámetros de consts.bin (nombre → lista → global) | ✅ | ✅ | 🟡 | ❌ | 🟡 | hilo 4 | registro decodificado; mínimo, máximo y paso interpretados; descifrado LCG en bin.encryption |
| Motor | HTML v0.112 → 123 módulos (engine/legacy) | ✅ | — | ✅ | ✅ | ✅ | hilo 5 | reconstrucción idéntica byte a byte (SHA eb357459…) + regresión Chromium igual a la referencia |
| Motor | menú Anniversary, wallpaper, HUD, zoom 8–16×, práctica, Horda, P2P, campañas | — | — | — | ✅ | 🟡 | hilo 5 | tools/qa/browser-regression.mjs (sin errores, igual a la referencia); Android y P2P físico pendientes |
| Motor | visor PERSONAJES Y JEFES EXP (v0.112) | — | — | ✅ | ✅ | ✅ | hilo 5 | v0.112 lanzaba ReferenceError (fiend82Prepare/skin56* declaradas dentro de setupUI38); v0.113-dev las declara globalmente (copias idénticas verificadas por SHA); regresión en navegador |

**Resumen (completo/aplicable):** extracted 31/31 · decoded 27/30 · interpreted 21/35 · integrated 6/34 · verified 17/36

Leyenda: ✅ completo · 🟡 parcial · ❌ no · — no aplica
