# Análisis estático del ejecutable original (hilo 4)

Rama: `feature/static-analysis-executable`. Herramientas en `reverse-engineering/static/`, pruebas en `tests/static/`.
Todo lo que se deriva del binario (índices, nombres, desensamblado) se escribe en `local/` (ignorado por Git). Este documento solo recoge especificaciones derivadas, direcciones y la forma de comprobarlas; no contiene código descompilado ni datos del juego.

## Fuente

- IPA local: N.O.V.A. iPad 1.0.6 (ver `docs/LOCAL-SOURCE.md`).
- Ejecutable `Payload/NovaHD.app/NovaHD`: Mach-O ARMv6 (A32, sin Thumb salvo 270 llamadas BLX a la biblioteca), 4.445.984 bytes, SHA-256 `a50e03be4b305e965cb4b52a2c7194bcffa0e232418431158dfaffefa0627b18`, `cryptid = 0` (no cifrado por FairPlay), no PIE.
- Motor 3D: Glitch, derivado de Irrlicht. El motor conserva RTTI (`irr::collada::*`, `irr::scene::*`); el código del juego no tiene RTTI pero sí 2.994 aserciones `printf("assert %s failed(%d) %s ", expr, línea, fichero)` que identifican fichero fuente y línea.

## Herramientas

| Archivo | Función |
|---|---|
| `macho32.py` | Lector Mach-O 32 bits (segmentos, secciones, símbolos, stubs de importación, LC_ENCRYPTION_INFO, slices fat). |
| `armindex.py` | Indexador A32: BL/BLX, LDR/VLDR literales, MOV inmediato, PUSH/POP, accesos `[rN,#imm]`; límites de función, referencias a strings, argumentos constantes de llamadas, aserciones, tablas `switch`, accesos a campos de `this` con seguimiento de alias, atribución de ficheros fuente y propagación por contigüidad. |
| `rtti.py` | Recuperación de typeinfo y vtables (Itanium ABI): 411 tipos, 849 vtables, 260 relaciones de herencia. |
| `nova_static.py` | CLI: `summary`, `index`, `vtables`, `files`, `xref`, `disasm` (anotado, requiere `capstone`), `fields`, `r2script`, `ghidra-names`, `entities`, `consts`. |
| `entity_factory.py` | Fábrica `switch` tipo → clase: tamaño de `new`, constructor (sigue el salto al constructor base), vtable instalada, slots propios y fichero fuente. |
| `consts_map.py` | Registro de parámetros de `consts.bin`: nombre → lista → global, con los tres valores compilados de cada llamada. |
| `cff_dispatch.py` | Tablas de despacho de órdenes CFF (`execute` y `step`) y clasificación de cada id. |
| `cff_ref.py` | Modelo de referencia del planificador CFF (bloques con marca de tiempo, condiciones, `While*`). Oráculo para `engine/nova-cff-runtime.js`. |
| `bres_reloc.py` | Cabecera BRES y tabla de reubicación (mapa puntero/escalar de cualquier BDAE). |
| `gl_crypt.py` | Cifrado de los `.bin` de datos (descifrado e inverso). |
| `glitch_ref.py` | Implementación de referencia, en Python puro, de la aritmética observada: matriz local, slerp, muestreo de pistas, pista de ángulo, paleta de huesos, skinning, tiempo. Sirve de oráculo para el motor JS. |

Uso (desde la raíz, con Python ≥ 3.10; `pip install capstone` solo para `disasm` y una prueba):

```
python3 -I reverse-engineering/static/nova_static.py local/originals/NovaHD summary
python3 -I reverse-engineering/static/nova_static.py local/originals/NovaHD index --out local/static/index.json
python3 -I reverse-engineering/static/nova_static.py local/originals/NovaHD disasm 0x28b750
python3 -I reverse-engineering/static/nova_static.py local/originals/NovaHD xref 'consts\.bin'
python3 -I reverse-engineering/static/nova_static.py local/originals/NovaHD entities --out local/static/entities.txt
python3 -I reverse-engineering/static/nova_static.py local/originals/NovaHD consts --out local/static/consts-map.json
python3 -I reverse-engineering/static/gl_crypt.py local/extracted/consts.bin --out local/extracted/consts.xml
python3 -m unittest discover -s tests/static
```

El argumento puede ser el IPA directamente. `npm run test:static` ejecuta las mismas pruebas.

### Ghidra y radare2

Ghidra no pudo descargarse en el entorno en la nube (GitHub bloqueado por la política de red), así que el análisis se hizo con herramientas propias verificadas contra Capstone y radare2 5.5. Para continuar en Ghidra local:

1. Importar `NovaHD` (ARM:LE:32:v6, formato Mach-O), analizar.
2. `nova_static.py BIN ghidra-names --out local/static/ghidra-symbols.txt` y ejecutar el script incluido en Ghidra `ImportSymbolsScript.py` con ese archivo (formato `nombre dirección f`). Sin probar en Ghidra; el formato es el del script estándar.
3. radare2: `r2 -i local/static/names.r2 NovaHD` (probado: 5.488 funciones nombradas).

Los nombres son: símbolo exportado, método ObjC, `Clase::vfN` (posición en la vtable), `Fichero_dirección` (por aserción) o `Fichero~dirección` (inferido por contigüidad del objeto).

## Hechos verificados

Cada hecho tiene dirección y prueba. "Comprobado en datos" significa que se validó sobre todos los archivos del IPA local.

### BRES / BDAE (0x2c19ac, 0x2c1af4) — comprobado en los 1.271 `.bdae`
- `+0 "BRES"`, `+4 u16 0xfffe`, `+6 u16` flags (el cargador pone `0x8000` al reubicar), `+8` offset de la tabla (`0x20`), `+0xc` tamaño, `+0x10` N, `+0x14` offset de la tabla, `+0x18` pool de strings, `+0x1c` raíz.
- `+0x20 u32[N]`: offsets de todos los campos puntero; la entrada 0 es `0x14`. Cualquier palabra no listada es escalar. Strings: `u32` longitud, bytes, NUL; los punteros apuntan a los bytes.

### Transformaciones (0x28adb8, 0x28aba4, 0x28b750)
- Matrices column-major, vectores columna, traslación en `m[12..14]`; `Absoluta = Padre · Relativa`; el byte `+0x40` de la matriz marca identidad.
- Relativa = `T · R · S`. `R` es la matriz de Hamilton **transpuesta** de `(x,y,z,w)`, es decir la matriz estándar del conjugado `(-x,-y,-z,w)`. Confirma `skin56TRS`. El cuaternión no se normaliza; la escala se omite si `|s-1| < 1e-6`.

### Animación
- Tiempo: `CTimelineController` (0x2c1f04, 0x2c1dc8, 0x2c1df4) divide y multiplica por `1000.0`: las claves son milisegundos enteros y el tiempo de muestreo es `int(segundos·1000)` (truncado).
- Muestreo (0x28e250): búsqueda binaria de la última clave `t_i ≤ t`; valor de clave si `t == t_i`, si es la última o si la interpolación está desactivada; si no, `f = (t−t_i)/(t_{i+1}−t_i)` limitado a `[0,1]`.
- Rotación: `CQuaternion` interpola con slerp (0x2996c0 → 0x2994b0): niega `q1` si `dot<0`; lerp normalizado si `1−dot < 0.05`; si no, `sin(θ(1−t))/sin θ`, `sin(θt)/sin θ`. La v0.112 usa nlerp.
- Código de tipo de pista: `u32` en `+8` de la estructura apuntada por `+0x18` de cada registro de pista de 36 bytes (`switch` de 261 casos en 0x292ae4, índice = código − 1). Comprobado en datos:

| Código | Clase | Destino | Componentes | Pistas en el IPA |
|---|---|---|---|---|
| 1 | CPosition | translation | 3 | 383 |
| 2 / 3 / 4 | CPositionX/Y/Z | translation.x/y/z | 1 | 141 / 51 / 161 |
| 5 | CQuaternion | rotation | 4 | 995 |
| 8 | — (devuelve NULL) | rotation | 1 | 4 |
| 9 | CQuaternionAngle | rotation (ángulo) | 1 | 88 |
| 10 | CPosition | scale | 3 | 407 |
| 11 / 12 / 13 | CPositionX/Y/Z | scale.x/y/z | 1 | 4 / 7 / 11 |
| 14 | CWeight | pesos de morph | 1 | 30 |
| 257 / 258 / 261 | CTextureTransform | offsetU / offsetV / repeatV | 1 | 168 / 129 / 3 |

  Los códigos 6, 7 y 8 caen en el caso por defecto, que devuelve NULL: el juego no reproduce esas pistas (4 pistas del láser del jefe final).
- `CQuaternionAngle` (0x29bbf8): ángulo en radianes interpolado linealmente; eje = xyz normalizado de la rotación actual del nodo si su longitud supera `1e-6`, si no `+Y`; resultado `(eje·sin(a/2), cos(a/2))`.

### Skinning CPU (0x2c06ec, paleta 0x2c0190)
- `P_i = J_i · IB_i · BSM` (J = matriz absoluta del hueso, IB en `skin+0x50`, BSM en `skin+4`), salvo el flag `+0x26` de la malla.
- Influencias: pares `u16 (hueso, índice de peso)` en `skin+0x68`, recuentos `u8` en `skin+0x60`, pesos `f32` en `skin+0x58`. Coincide con el parser de v0.112 (`recover55`).
- Pesos cero se omiten; si la suma de pesos no es exactamente 1, posición y normal se dividen por la suma. Vértice sin influencias: NaN. Normales: 3×3, sin renormalizar.
- **Diferencia con v0.112**: `skin56Pose` lanza `invalid weight sum` si `|suma−1| > 0.001`; el juego normaliza.

### Cifrado de `.bin` (0x1c884c, llamado por 0x66a4) — comprobado en los 54 `.bin` cifrados
- LCG `s' = s·1664525 + 1013904223`, semilla `0x2f297182`, reiniciado en cada bloque de 4096 bytes.
- Palabra LE: estado 1 → bit 16 = sentido (ror/rol); estado 2 → giro `(s>>16)&31`; estados 3–6 → clave `b3<<24|b4<<16|b5<<8|b6` con `b=(s>>16)&0xff`; plano = rotada XOR clave.
- Cola de 1–3 bytes: giro dentro de `8n` bits (`(s>>16)%24`, `&15`, `&7`) y clave con los `n` estados siguientes, el primero como byte más significativo.
- `consts.bin`, `effects.bin`, minijuegos, `location_*.bin`, `weapon_*_config.bin` → XML (UTF-8 o UTF-16). `strings/*.bin` y `MAIN_*.bin` no están cifrados.

## Contraste de las pistas de un componente (2026-11-29)

- El IPA contiene 797 pistas de un componente en 2.582 pistas totales (recuento sobre los 1.271 `.bdae`): 353 translation por eje (2/3/4), 22 scale por eje (11/12/13), 88 ángulo (9), 4 código 8, 30 morph (14) y 300 UV (257/258/261). Si otra herramienta cuenta 820, la diferencia debe venir de duplicados o de otro criterio; este recuento usa el código de tipo del binario.
- Todas tienen clase en el `switch` de 0x292ae4 salvo las 4 de código 8. Las de un eje (2/3/4, 11/12/13) sustituyen solo esa componente de la posición o escala del nodo; el resto conserva el valor de reposo.
- Ángulo (9): los valores van de 0 a 3,24 rad, así que `sin(a/2) ≥ 0` y el eje derivado del cuaternión actual no cambia de signo entre fotogramas. En los datos el eje de reposo es −Z (48), +Z (19), identidad → +Y (11), −Y (1), −X (1); 8 pistas apuntan a nodos de otro archivo. El ángulo es absoluto (sustituye la rotación), no se suma al de reposo. Tras el ángulo se aplica la convención del conjugado, como en cualquier rotación.
- Las tres palabras del descriptor de muestreo (`d+0 = 4`, `d+12 = 6`, `d+24 = 15`) son idénticas en las 2.582 pistas: no hay pistas en modo paso diferenciadas por archivo.
- Slerp del binario niega `q1` cuando `dot < 0`; negar `q2` (PR 2) da la misma rotación (q y −q son equivalentes).

## Sistemas de juego (2026-11-29)

Estado de cada resultado: **verificado** = comprobado contra el binario y los datos con una prueba; **decodificado** = leído del binario sin contraste con datos; **interpretado** = hipótesis con la evidencia indicada.

### Fábrica de entidades de nivel (`Level_LOAD.cpp` 0x7b5bc) — verificado

- `switch (tipo − 1)` de 136 casos en 0x7b5e0; el tipo es el `u16` del registro LVL. Por defecto `assert(0)` en la línea 1744.
- Cada caso: `p = new(SIZE)` (0x6373c) y constructor; los constructores completos son un salto al constructor base, que instala la vtable.
- Los 61 tipos presentes en los 19 LVL leídos tienen caso propio; ninguno cae en el `assert`. Tipos con caso pero sin instancias: 52, 55, 68, 136.
- Los 14 tipos que el hilo 3 nombró por mallas y referencias CFF coinciden con el fichero fuente del constructor o de sus métodos virtuales propios (prueba `test_level_load_factory`).
- Tipos 1 y 2 comparten manejador (sector), 3 llama a `PhysicalWorld.cpp`, 4 y 5 no crean objeto (actualizan el nivel). 67 (waypoint) y 112 usan el mismo constructor: 112 es una variante de waypoint (interpretado: waypoint de cámara, por `^CameraWayPoint` en CFF).
- **Corrección para el hilo 3:** el tipo 29 (18 instancias, etiquetado `asteroid`) construye una clase con vtable de 114 entradas que comparte métodos de `IEnemy.cpp`: es un enemigo. Su fichero no tiene asserts (queda entre `CristalPortal.cpp` y `Grunt.cpp`). Nombre pendiente.
- "Entre A y B" indica un fichero sin asserts que el enlazador situó entre A y B. "IEnemy" marca vtables de ≥ 114 entradas.

| Tipo | Hilo 3 | Tamaño | Constructor | Slots (propios) | Fichero fuente (evidencia) |
|---:|---|---:|---|---:|---|
| 1 | sector | — | sin new | — | — |
| 2 | sectorAlt | — | sin new | — | — |
| 3 | effect | — | sin new | — | — |
| 4 | collisionMesh | — | sin new | — | — |
| 5 | — | — | sin new | — | — |
| 6 | skybox | 384 | 0x9fbdc | 67 (67) | entre Shotgun.cpp y Handgun.cpp |
| 7 | door | 1232 | 0x785a0 | 62 (13) | Door.cpp |
| 8 | prop | 360 | 0x857ac | 61 (5) | entre WayPoint.cpp y CinematicManager.cpp |
| 9 | animatedProp | 480 | 0x834e0 | — | entre Cinematic.cpp y WayPoint.cpp |
| 16 | group | 396 | 0xa20f4 | 61 (7) | entre Handgun.cpp y MenuButtons.cpp |
| 17 | fiend | 1388 | 0xa839c | 115 (35) | Fiend.cpp · IEnemy |
| 20 | heavyDaemon | 1388 | 0xe9444 | 115 (35) | HeavyDaemon.cpp · IEnemy |
| 22 | marine | 1532 | 0xe0da0 | 120 (41) | Corrupted.cpp · IEnemy |
| 23 | spiderBoss | 1432 | 0xeb548 | 115 (25) | entre HeavyDaemon.cpp y Marine.cpp · IEnemy |
| 24 | sentinel | 1368 | 0x10b784 | 114 (29) | Sentinel.cpp · IEnemy |
| 27 | redDaemon | 1500 | 0x147e88 | 115 (43) | RedDaemon.cpp · IEnemy |
| 28 | imp | 1560 | 0x14fe08 | 115 (43) | Imp.cpp · IEnemy |
| 29 | asteroid | 1336 | 0x16f37c | 114 (27) | entre CristalPortal.cpp y Grunt.cpp · IEnemy |
| 30 | grunt | 1524 | 0x174598 | 115 (42) | Grunt.cpp · IEnemy |
| 31 | finalBoss | 1920 | 0x1c303c | 115 (28) | SentinelBoss.cpp · IEnemy |
| 32 | portal | 512 | 0xc61f8 | 62 (11) | entre ConsoleObject.cpp y Elevator.cpp |
| 33 | particles | 452 | 0x852d0 | 61 (6) | entre WayPoint.cpp y CinematicManager.cpp |
| 34 | physicsProp | 612 | 0x9eb40 | 62 (14) | entre Shotgun.cpp y Handgun.cpp |
| 35 | pickup | 488 | 0xa456c | 62 (12) | entre PowerUp.cpp y Fiend.cpp |
| 36 | crate | 384 | 0xb0460 | 61 (13) | entre Crate.cpp y MachineGunStatic.cpp |
| 37 | console | 748 | 0xbba3c | 64 (15) | ConsoleObject.cpp |
| 38 | machineGunStatic | 764 | 0xb4174 | 63 (14) | MachineGunStatic.cpp |
| 39 | machineGunCeiling | 620 | 0xcd550 | 62 (14) | MachineGunEnemy.cpp |
| 40 | lift | 808 | 0xc6f38 | 65 (17) | Elevator.cpp |
| 41 | — | 480 | 0xc4ee8 | 63 (11) | entre ConsoleObject.cpp y Elevator.cpp |
| 42 | train | 608 | 0xcc148 | 62 (13) | Level_SAVE.cpp |
| 44 | — | 572 | 0xf6c74 | 63 (10) | entre BulletHeavyDaemon.cpp y Plasmagun.cpp |
| 45 | — | 564 | 0x108ae0 | 62 (13) | Destroyable.cpp |
| 46 | — | 540 | 0x10e134 | 62 (14) | PlasmaPipe.cpp |
| 47 | — | 504 | 0x11067c | 62 (6) | entre SentinelBullet.cpp y GS_MiniGame.cpp |
| 48 | respawnPortal | 496 | 0x111124 | 62 (13) | entre SentinelBullet.cpp y GS_MiniGame.cpp |
| 49 | — | 532 | 0x1234bc | 62 (10) | ElectricBeam.cpp |
| 51 | — | 572 | 0x13625c | 63 (13) | entre ParalyzeBullet.cpp y Floor.cpp |
| 52 | — | 556 | 0x13853c | 62 (11) | Floor.cpp |
| 53 | respawnPortalAlt | 492 | 0x13ba68 | 62 (10) | entre JumpPad.cpp y GS_Panel.cpp |
| 54 | jumpPad | 520 | 0x13b2d0 | 62 (9) | JumpPad.cpp |
| 55 | — | 572 | 0x13d67c | 62 (8) | entre GS_Panel.cpp y Level_RESPAWN.cpp |
| 57 | aiPoint | 40 | 0x14e2ac | 3 (3) | ActionWayPoint.cpp |
| 64 | trigger | 448 | 0x6a3a0 | 63 (12) | entre mtxlib.cpp y WeaponManager.cpp |
| 66 | event | 32 | 0x825cc | — | entre Level_LOAD.cpp y Cinematic.cpp |
| 67 | waypoint | 56 | 0x84cd8 | 2 (0) | entre WayPoint.cpp y CinematicManager.cpp |
| 68 | — | 52 | 0xc9dc8 | 3 (3) | entre Elevator.cpp y Level_SAVE.cpp |
| 69 | spawnPoint | 384 | 0xa0090 | 61 (10) | entre Shotgun.cpp y Handgun.cpp |
| 71 | puzzleContainer | 684 | 0x12738c | 63 (14) | entre HackGame.cpp y cMediaPlayer_iPhone.cpp |
| 72 | ambientSound | 40 | 0x132a74 | — | entre XPlayerManager.cpp y ParalyzeBullet.cpp |
| 73 | — | 36 | 0x160ddc | 2 (2) | entre Imp_Ranged.cpp y Debugger.cpp |
| 80 | vehicle | 640 | 0x186ed0 | 62 (13) | Car.cpp |
| 96 | — | — | sin new | — | — |
| 97 | — | 364 | 0x143724 | 61 (7) | entre Table.cpp y RedDaemon.cpp |
| 112 | roomNode | 56 | 0x84cd8 | 2 (0) | entre WayPoint.cpp y CinematicManager.cpp |
| 113 | roomLink | — | sin new | — | — |
| 128 | waveManager | 392 | 0x1627d8 | 61 (10) | WaveManager.cpp |
| 129 | waveEntry | 456 | 0x161e3c | 61 (10) | EnemySpawn.cpp |
| 130 | aux130 | — | 0x16214c | — | entre EnemySpawn.cpp y WaveManager.cpp |
| 131 | aux131 | — | sin new | — | — |
| 132 | dropPod | 520 | 0x16c2dc | 63 (11) | DropPod.cpp |
| 133 | — | 476 | 0x16bcc4 | 63 (10) | AirVent.cpp |
| 134 | crystalPortal | 640 | 0x16c7a0 | 62 (11) | CristalPortal.cpp |
| 135 | — | 588 | 0x1c6950 | 62 (11) | SentinelCrystal.cpp |
| 136 | — | — | sin new | — | — |


### Parámetros de `consts.bin` (registro 0xcab0 → 0xc174) — decodificado

- 354 llamadas `reg(this, nombre, lista, &global, a, b, c)`, 342 nombres únicos (11 se repiten en varias listas, p. ej. `RESPAWN_MIN_TIME`). `lista` es el índice de lista de enemigo/sistema: `SENTINEL_BOSS_*` → 19, lo que confirma la asignación del hilo 3.
- 347 llamadas resuelven la global por `__nl_symbol_ptr`; en 7 el compilador reutiliza el registro y la global queda sin resolver.
- `a` = 0 en todas; `b` y `c` son floats compilados (`b` = 1500 para `SENTINEL_BOSS_RADIUS`, `c` = 1 o 0,1). Interpretado: mínimo, máximo y paso de un editor de parámetros; el valor por defecto viene del propio `consts.bin`.
- `nova_static.py consts` escribe el mapa completo en `local/` (no se publica).

### Planificador de eventos CFF — verificado en código, modelo en `cff_ref.py`

Rutinas: `update` 0x103b50, `step` 0x103518, `execute` 0x1028b0 (`switch (id − 1)`, 103 casos).

- **Bloques temporizados.** Un script es una lista de bloques ordenados por marca de tiempo (`+0`). `update(dt)` suma `dt` al reloj del ejecutor (`+0x68`) y ejecuta cada bloque cuya marca ≤ reloj. La marca es relativa al reloj del propio ejecutor, que empieza en 0.
- **Congelación del reloj.** Si un bloque no termina en el fotograma, el reloj se fija en la marca de ese bloque y la actualización se detiene; los bloques posteriores se retrasan lo que dure la espera. Responde a la pregunta del hilo 3: sí, `If*` y cualquier orden pendiente congelan el reloj.
- **Varias órdenes por fotograma.** Dentro de un bloque las órdenes se ejecutan seguidas hasta que una no termina.
- **Órdenes normales.** `execute` devuelve 0 si la orden no ha terminado; se vuelve a ejecutar en el fotograma siguiente.
- **Condiciones** (10, 11, 12, 52, 60, 69, 70, 80, 99, 100): esperan en la orden hasta que se cumplen; no saltan bloques. `execute` devuelve 0 sin efecto y `step` evalúa la condición.
- **`End` (9)** no tiene efecto en ejecución: solo avanza.
- **`WhileNotEnemyDead` (61)** guarda su índice en `+0x6c`. Si el enemigo ya está muerto, el bloque termina en el acto. Si no, continúa, y al llegar al final del bloque vuelve a la orden `While` en el fotograma siguiente (una iteración por fotograma).
- **Propietario muerto.** Si el objeto propietario (`+0x84`) existe y su método virtual `+0x1c` devuelve verdadero (por defecto, salud `+0x5c` ≤ 0), la orden se salta sin ejecutarse.
- **Órdenes de enemigo** `EnableAI` (5), `DisableAI` (6) y `UnSpawnEnemy` (48): solo se completan si el propietario es de tipo `0x10001` (enemigo); en otro caso el hilo queda detenido en ellas.
- **Ids sin caso** (13, 14, 40, 78) devuelven 1: se ignoran.
- La orden se identifica por su id numérico; los nombres de orden no existen como cadenas en el binario.

### Campaña — verificado

- `0x3fb5bc`: 13 niveles en orden (`jr_tutorial_old` … `mc_level_boss`).
- `0x3fb5f0`: 13 enteros (7 … 19) indexados por el nivel actual; los usa la pantalla de carga (0xa2264, 0x1728c0) para elegir su imagen.
- `0x3fb624`: pares `(nivel, siguiente)` en el mismo orden; el último apunta a una cadena vacía. Lo recorren 0x899fc y 0x18cfac comparando con el nivel actual (singleton `+0x13c`): es la tabla de progresión al terminar un nivel, no de guardado.

## Parcial / hipótesis

- Nombre de las clases cuyos ficheros no tienen asserts (tabla de entidades, filas "entre A y B"); tipo 29..
- Semántica exacta de cada manejador de `execute` (61 delegan en una rutina propia cuyo valor de retorno decide si la orden es latente).
- El campo de archivo que desactiva la interpolación (paso) no está localizado; en tiempo de ejecución es la primera palabra del descriptor del muestreador.
- Las variantes `*Ex` (`CQuaternionEx`, …) se crean en otra fábrica no analizada.

## Pruebas

- `tests/static/test_macho_index.py`, `test_decoders.py`, `test_formats.py`, `test_glitch_ref.py`: 41 pruebas con fixtures sintéticos (Mach-O construido en la prueba, BRES sintético, cifrado de ida y vuelta e implementación independiente de la ruta de palabras).
- `tests/static/test_recovery.py`: 10 pruebas sintéticas de la fábrica, del registro de consts y del planificador CFF.
- `tests/static/test_local_binary.py`: 15 comprobaciones contra la copia local (se omiten si no existe): hash, codificación BL frente a Capstone en todo `__text`, clases RTTI, rutinas y constantes citadas, `switch` de pistas, tabla de reubicación en los 1.271 BDAE, códigos de pista presentes en los datos y descifrado de los 54 `.bin`, fábrica de entidades frente a los tipos de los LVL, registro de consts, despacho CFF frente a `cff_ref.py` y tablas de campaña.
