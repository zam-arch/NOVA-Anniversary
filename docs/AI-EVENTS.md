# IA, eventos, disparadores, oleadas y sonidos — hilo 3

Rama: `feature/ai-events-cff`. Fuente: IPA N.O.V.A. iPad 1.0.6 local, SHA-256
`8fa64d21…6772` (ver `docs/LOCAL-SOURCE.md`). Este documento y el código no
contienen datos originales: solo formatos, recuentos y hashes. Los resultados
con contenido original se generan en `local/extracted/ai/` (ignorado por Git).

## Uso

```
node reverse-engineering/ai/recover-ai.mjs local/originals/nova-ipad-1.0.6.ipa --out local/extracted/ai
npm test        # pruebas sintéticas + locales (las locales se saltan sin IPA) (se saltan si falta el IPA; NOVA_IPA=ruta para otra ubicación)
```

Sin dependencias (Node ≥ 22; lector ZIP propio). Salidas locales: `summary.json`
(solo recuentos/hashes, citable), `consts.xml`/`consts.json`, `ai-profiles.json`,
`cff-vocabulary.json`, `sounds.json`, `levels.json` (grafo por nivel).

## Archivos

| Archivo | Contenido |
|---|---|
| `engine/nova-ai-formats.js` | Script clásico (`globalThis.NovaAIFormats`): cifrado GL, XML mínimo, `parseConsts`, `parseCFF`, `readLVL`. Funciona en navegador/WebView y en Node. |
| `engine/nova-cff-runtime.js` | `globalThis.NovaCFFRuntime`: planificador de hilos CFF con manejadores del host y `buildLevelGraph`. |
| `reverse-engineering/ai/recover-ai.mjs` | CLI de recuperación desde el IPA. Exporta `recoverAll`/`summarize` para pruebas. |
| `reverse-engineering/ai/exe-tables.mjs` | Lectura de tablas del ejecutable (orden de misiones, pantallas de carga). |
| `reverse-engineering/ai/zip.mjs`, `load-engine.mjs` | Lector ZIP y carga de los scripts del motor en Node. |
| `reverse-engineering/ai/to-nap.mjs`, `tools/pipeline/stages/ai-events.mjs` | Adaptador al contrato NAP v1 del hilo 5 (`event`, `ai`) y etapa del pipeline; registrar en `STAGES` cuando se fusione el arnés. |
| `tests/ai-formats.test.mjs`, `tests/ai-runtime.test.mjs` | Fixtures sintéticos únicamente. |
| `tests/ai-local.test.mjs` | Contraste con los datos originales locales. |

## 1. Hecho verificado: cifrado de `consts.bin` y `.bin` de `entities.pack`

`entities.pack` contiene 33 pares `X.xml`/`X.bin` de igual longitud y un
`consts.bin` (59.188 bytes) sin XML. El ejecutable referencia `consts.bin` y
`../Documents/consts.xml` (anulación de depuración). Análisis de texto conocido:

- El byte cifrado depende solo de la palabra u32 alineada que lo contiene y de su
  índice (0 contradicciones en 23.138 colisiones).
- Para cada palabra: `C = rotl32(P XOR K[i mod 1024], R[i mod 1024])` (u32 LE).
  Periodo 1024 detectado por autocorrelación; las 1024 posiciones quedan
  determinadas de forma única con 109.407 muestras.
- Los 33 pares se descifran exactamente; validación fuera de muestra: cada uno de
  los 32 pares pequeños se descifra con la tabla derivada sin él.
- `consts.bin` (longitud múltiplo de 4) se descifra completo: XML UTF-16 con
  354 `<param name value list default/>` en 17 listas. SHA-256 del texto:
  `a1f234e4…5eb4`. Hash de la tabla (K‖R): `78d44c39…8395`.
- **Generador confirmado** (hilo 4, análisis estático): LCG `s·1664525 + 1013904223`
  reiniciado cada 4096 bytes, 6 estados por palabra (sentido, giro, 4 bytes de clave).
  `glTableFromSeed(seed)` lo implementa; la prueba local comprueba que la tabla empírica
  coincide en las 1024 posiciones y que con el generador se descifran los 33 pares
  completos, incluidas las 18 colas de 1–3 bytes (misma rotación dentro de 8n bits).
- El código no incrusta la tabla: `deriveGLTable` la reconstruye desde los pares del
  IPA del usuario; la semilla solo aparece en la prueba local como constante de contraste.

## 2. Parámetros originales de IA (`consts`)

Cada lista agrupa un tipo de entidad (el mismo nombre se repite en listas
distintas, p. ej. `RESPAWN_MIN_TIME`). Asignación por prefijo dominante (≥ 30 %):

| Tipo LVL | Enemigo | Instancias en niveles | Listas | Parámetros | WAV por nombre |
|---:|---|---:|---|---:|---:|
| 30 | grunt | 253 | 16 | 35 | 8 |
| 28 | imp (collector) | 343 | 14 | 31 | 12 |
| 17 | fiend | 126 | 1 | 14 | 7 |
| 27 | red daemon | 95 | 13 | 19 | 11 |
| 22 | marine / marine corrupto | 108 | 4, 15 | 32 | 9 (`sfx_infected_*`) |
| 20 | heavy daemon | 5 | 5 | 16 | 12 |
| 24 | sentinel (mc_sentinel) | 22 | 9 | 9 | 3 |
| 31 | jefe final | 1 | 19 (`SENTINEL_BOSS_*`, hipótesis por cristales) | 22 | 6 |
| 23 | spider boss | 1 | 10 | 10 | 1 |

**Estados y acciones.** Los estados de cada enemigo son los nombres de clip de su
banco BDAE original (grunt 32, fiend 28, imp 50 en 3 bancos, red daemon 31, marine 75,
heavy daemon 11, spider boss 30, jefe final 6). Cada parámetro `*_CHANCE`/`*_PROBABILITY`
se asocia a los clips con la misma palabra clave (p. ej. `GRUNT_ROLL_CHANCE` ↔
`idle_to_roll_left/right_to_idle`, `IMP_ACTION_SUMMON_PROBABILITY` ↔ `*_summon_*`).
Esta asociación se hace por nombre: la máquina de estados real está en el ejecutable
(pendiente hilo 4).

Otras listas: jugador (7), proyectiles/armas/granadas (6), LOD y globales de
enemigo (8), ametralladoras (17), dificultad, bloom, spider (12, sin entidad LVL
identificada). Los parámetros cubren radios, distancias de melé/salto, daños,
probabilidades de acción (strafe, rodar, granada, cambiar posición, invocar),
tiempos de reevaluación, cobertura y reaparición: son la base para sustituir los
valores inventados de la IA actual. Integración propuesta: el motor lee
`local/extracted/ai/consts.json` y usa `lists[n][NOMBRE]`; sin el archivo,
valores provisionales marcados como tales.

## 3. Entidades de nivel (LVL v0x5A) relevantes para IA y eventos

Cabecera: u16 versión (0x5A), u16 nº de registros (se valida), u32@28 tamaño de
la tabla de cadenas. Registro: u16 tipo, u16 longitud, u32 id; transformación
(pos, cuaternión, escala) en +8 con marcador `01 cc cc cc` en +48. 19/21 LVL se
leen completos; `level_mp.lvl` y `untitled.lvl` usan otra disposición.

Enlaces medidos sobre los 19 niveles (resueltos / ausentes, tipo de destino):

| Campo | Resolución | Destino |
|---|---|---|
| trigger(64) +64/+68/+72/+76 | 447 / 0 | evento (66), 4 ranuras |
| waveEntry(129) +56 | 366 / 1 | waveManager (128) |
| waveEntry(129) +64 | 334 / 0 | portal (32), drop pod (132), puerta (7) |
| waypoint(67) +52 | 835 / 0 | waypoint siguiente |
| spawnPoint(69) +52 | 116 / 1 | waypoint |
| enemigo +68 | 812 / 142 | entrada de oleada, grupo (16) o sector |
| grunt +108 / +128 | 3/0, 29/0 | waypoint, aiPoint (57) |
| imp, marine +108 / +120 | 17/0, 29/0 | waypoint, trigger |
| fiend, red daemon +112 | 11 / 0 | waypoint |
| sentinel +112 | 16 / 0 | trigger |
| evento +56, trigger +80, waypoint +56 | ~50 % | sector/oleada (hipótesis «propietario») |

Cadena de oleadas: `ActivateWaveManager` → waveManager → waveEntry (portal + ruta)
→ enemigos con propietario en esa entrada. Total en los 19 niveles: 114 gestores,
364 entradas y 655 enemigos vinculados a oleada. Los 9 campos `params` de enemigo
(+72…+104) se exponen sin semántica certificada (valores típicos 300/2400/160/
2500/180 compatibles con distancias y ángulos de visión, por confirmar).

## 4. CFF (eventos/cinemáticas)

967 archivos, 1.932 hilos, 4.206 órdenes, 0 errores; coincide con el recuento
independiente de `recover105.py` (v0.105). Hilos: object 1.002, basic 863,
camera 42, player 25. 518/519 eventos (tipo 66) con CFF enlazado. Solo 518 de los 967 CFF están referenciados desde algún
LVL; los 449 restantes (sobre todo level_01/02 y jr_level_01) no aparecen en ninguna
cadena LVL: restos de edición o carga por id desde el ejecutable (pendiente hilo 4).
Los eventos enlazados suman 2.051 órdenes. Referencias
de atributos `^ID^…`/`ObjectID`/`IDEnemy`: todas resuelven salvo 22; en
level_01 faltan exactamente 10243, 10415 y 50484 (mismo resultado que v0.101).

Modelo del runtime (hipótesis, configurable): reloj por hilo; un bloque se
ejecuta al alcanzar su marca; `If*`/`While*` bloquean el hilo; en modo `pause`
el reloj se congela en la marca del bloque; `End` termina el hilo. Con todos los
predicados verdaderos, los 967 CFF terminan (prueba local).
Por confirmar con el ejecutable: si `While*` repite el bloque, si la marca es
relativa al hilo o al evento y el orden entre hilos.

Vocabulario completo (nombre, id, firma de atributos):

| id | orden | usos | atributos (firma más frecuente) |
|---:|---|---:|---|
| 1 | SetPosition | 52 | int:^Position^WayPoint |
| 2 | SetRotation | 3 | quaternion:Rotation |
| 3 | SetScale | 10 | vector3d:Scale |
| 4 | KillObject | 10 | — |
| 5 | EnableAI | 70 | — |
| 6 | DisableAI | 37 | — |
| 7 | EnemyOpenPortal | 5 | int:^ID^Portal |
| 8 | FollowWayPoint | 311 | int:^ID^WayPoint float:Speed int:$RunType |
| 9 | End | 11 | — |
| 10 | IfObjectInWayPoint (condición) | 312 | int:ObjectID int:^ID^WayPoint bool:FullStop |
| 11 | IfAllEnemyDead (condición) | 78 | — |
| 12 | IfEnemyDead (condición) | 76 | int:IDEnemy |
| 15 | SetupFog | 67 | color:FogColor bool:LinearFog float:Start float:End float:Density bool:PixelFog bool:RangeFog |
| 16 | ResetFog | 23 | — |
| 17 | EnableTrigger | 126 | int:^ID^Trigger |
| 18 | DisableTrigger | 330 | int:^ID^Trigger |
| 19 | UnlockDoor | 38 | bool:KeepOpen |
| 20 | LockDoor | 17 | bool:KeepClosed |
| 21 | EndLevel | 50 | string:$LevelList |
| 22 | SetAnim | 282 | string:$Anim bool:loop bool:reverse float:speed |
| 23 | StartTutorial | 4 | — |
| 24 | StartFalling | 21 | — |
| 25 | OpenPortal | 48 | int:MaxEnemies |
| 26 | EnterPortal | 74 | int:^ID^WayPoint float:Speed |
| 31 | LinkObject | 22 | int:LinkToObjectID |
| 32 | UnLinkObject | 3 | int:UnLinkFromObjectID |
| 33 | SetTrainWayPoint | 11 | int:^ID^WayPoint |
| 34 | SpawnToWayPoint | 225 | int:^ID^WayPoint |
| 35 | SetVisible | 175 | bool:Visible |
| 36 | SetTrainSpeed | 5 | float:Speed |
| 37 | KillMC | 69 | — |
| 38 | StartCinematic | 114 | int:^ID^WayPoint |
| 39 | EndCinematic | 111 | int:Timer |
| 41 | EnemyShootObject | 31 | int:^ObjectID |
| 42 | DaemonGrabMarine | 6 | int:^ID^Corrupted |
| 44 | ShowMessage | 205 | string:$MAIN_STRINGID string:$MAIN_STRINGID2 string:$MAIN_STRINGID3 string:$MAIN_STRINGID_OBJECTIVE int:PageTime int:$MessageFace bool:UseTimer |
| 45 | ActivatePath | 52 | int:^ID^WayPoint |
| 46 | ShowRoom | 5 | int:^ID^Geometry |
| 47 | HideRoom | 6 | int:^ID^Geometry |
| 48 | UnSpawnEnemy | 15 | — |
| 49 | StartMusic | 57 | string:$SfxID bool:Loop |
| 50 | StopMusic | 29 | — |
| 51 | SendEvent | 113 | string:EventName int:ObjectID |
| 52 | IfLessEnemiesAlive (condición) | 8 | int:NoEnemies |
| 53 | CameraFollowWaypoint | 92 | int:^ID^WayPoint^CameraWayPoint int:Speed int:Time bool:Reverse bool:Bezier bool:UseWaypointRotation |
| 54 | Explode | 12 | int:^Position^WayPoint |
| 55 | ShakeCamera | 46 | bool:Loop |
| 56 | CameraRotateToWaypoint | 51 | int:^ID^WayPoint int:Time |
| 58 | OpenDoor | 11 | bool:KeepOpen |
| 59 | CloseDoor | 16 | bool:KeepClosed |
| 61 | WhileNotEnemyDead (condición) | 20 | int:IDEnemy |
| 62 | DamageMC | 27 | int:DamagePerSecond int:$DamageType |
| 63 | CameraSetZFar | 37 | float:ZFar |
| 64 | CameraResetZFar | 1 | — |
| 66 | Save | 23 | — |
| 67 | StopShakeCamera | 10 | — |
| 68 | MarineUseMachineGun | 4 | int:^ID^MachineGunStatic int:IDEnemy |
| 69 | IfEnemyWillNotRespawn (condición) | 5 | int:IDEnemy |
| 70 | IfAllEnemiesWillNotRespawn (condición) | 9 | — |
| 71 | StartSoundInObjectPosition | 6 | string:$SfxID bool:Loop |
| 72 | Fade | 86 | int:$FadeType int:FadeTime |
| 73 | ShowMessageEx | 19 | string:$MAIN_STRINGID int:MessageTime int:PosX int:PosY int:SplitWidth string:$Fonts bool:LetterByLetter string:$VAlign string:$HAlign |
| 74 | RotateObject | 21 | int:^Direction^WayPoint int:Time |
| 75 | CameraSetTarget | 73 | int:ObjectID int:Time |
| 76 | ResetCamera | 42 | — |
| 77 | CameraSetFov | 13 | int:FOV |
| 79 | CameraSetPosition | 19 | int:^Position^WayPoint^CameraWayPoint |
| 80 | IfCameraInWayPoint (condición) | 42 | int:^ID^WayPoint^CameraWayPoint |
| 81 | StopWaveManager | 3 | int:^ID^WaveManager |
| 82 | EnableAttractionPoint | 2 | int:^Point^WayPoint float:Speed |
| 83 | DisableAttractionPoint | 1 | — |
| 84 | ActivateWaveManager | 12 | int:^ID^WaveManager |
| 85 | SetPrimaryTarget | 2 | int:^ID^Corrupted |
| 86 | ChangeRoomGeometry | 3 | int:^From^Geometry int:^To^Geometry2 |
| 88 | SetSecondLockedDoor | 2 | bool:value |
| 89 | StartTimer | 2 | int:Time |
| 90 | StopSound | 3 | string:$SfxID |
| 91 | SetCarSpeed | 63 | float:Speed |
| 92 | EnableMGExitButton | 5 | bool:Enable |
| 93 | StartJumpTutorial | 1 | — |
| 94 | EndTutorial | 1 | — |
| 95 | EnableSnow | 2 | bool:Enable |
| 96 | EnableCar | 3 | bool:Enable |
| 97 | PlayerExitCar | 2 | — |
| 98 | ShowMessage2 | 89 | string:$MAIN_STRINGID string:$MAIN_STRINGID2 string:$MAIN_STRINGID3 string:$MAIN_STRINGID_OBJECTIVE string:$Fonts int:PageTime int:Page2Time int:Page3Time int:SplitWidth |
| 99 | IfTutorialEnded (condición) | 1 | — |
| 100 | IfPlayerUseCar (condición) | 2 | — |
| 101 | MarkSideQuest | 3 | int:$SideQuestList |
| 102 | TestSideQuest | 1 | int:SideQuestTest int:^Succes^Cinematic int:^Failed^Cinematic |
| 103 | StartGrenadeTutorial | 1 | — |

## 5. Sonido

447 WAV (sounds 170, streams 42, voices 235). Los 22 `$SfxID` de CFF y los 4
sonidos ambientales (tipo 72) existen. Voces: `STR_X` → `voices/X.wav`, 183 de
313 identificadores de mensaje tienen voz (el resto, solo texto). Familias por
enemigo (`sfx_grunt_*`, `sfx_imp_*`…: attack/detect/die/grunt/hit) asignadas
por nombre, sin certificar el instante exacto de disparo.

## 6. Organización del juego: misiones y dependencias

**Orden de misiones (verificado en el ejecutable).** `exe-tables.mjs` lee el Mach-O
y localiza en `__DATA` (vmaddr `0x3fb5bc`) la tabla de 13 punteros a nombres de
nivel, precedida por la de 13 pantallas de carga (`.bsprite`) y seguida por una
tabla duplicada (cada nivel dos veces salvo el tutorial, semántica pendiente).
El índice 0 es el tutorial; los índices 1–12 se corresponden con las claves
`STR_FPS_LEVEL_01…12` de `strings.pack/MAIN` (contraste: las tres «Part 2» caen en
`jr_Level_01_part2`, `bk_level_02` y `mc_level_boss`; la 01 es la misión ya
identificada en v0.98).

| Índice | Nivel | Paquete | Eventos | Enemigos de oleada | CFF | Mallas | Voces |
|---:|---|---|---:|---:|---:|---:|---:|
| 0 (tutorial) | jr_tutorial_old | jungle | 13 | 6 | 13 | 19 | 18 |
| 1 | level_01 | ship | 50 | 23 | 50 | 94 | 16 |
| 2 | level_02 | ship | 67 | 66 | 67 | 103 | 25 |
| 3 | jr_Level_01_part1 | jungle | 37 | 89 | 37 | 58 | 6 |
| 4 | jr_Level_01_part2 | jungle | 33 | 88 | 33 | 62 | 17 |
| 5 | bk_level_01 | bunker | 37 | 59 | 36 | 78 | 11 |
| 6 | bk_level_02 | bunker | 15 | 0 | 15 | 28 | 4 |
| 7 | jr_level_02 | jungle | 80 | 149 | 80 | 66 | 4 |
| 8 | RF_level_01 | robotic | 33 | 52 | 33 | 51 | 31 |
| 9 | mc_level_01 | monolitic | 40 | 23 | 40 | 61 | 16 |
| 10 | mc_level_02 | monolitic | 47 | 87 | 47 | 66 | 13 |
| 11 | mc_level_03 | monolitic | 53 | 13 | 53 | 65 | 1 |
| 12 | mc_level_boss | monolitic | 12 | 0 | 12 | 17 | 15 |

Los `location_*.xml` del IPA solo listan parte de los niveles (p. ej. `RF_level_02`,
inexistente): no son la fuente del orden. **Dependencias**: por nivel se resuelven
todas las cadenas de recurso de los registros LVL, los CFF y sus sonidos/voces
(`levels.json`, campo `dependencies`). Solo faltan en el IPA 4 recursos:
`sh_l1_corridor_runway_AI.bdae`, `sh_l1_elevator_AI.bdae` (level_01),
`mp_ship_01_AI.bdae` (ship_mp2) y `bk_level_01_40542_cinematic.cff`.

**Cifrado en todos los paquetes.** 50 pares xml/bin (entities, `location_*`,
`weapon_*_config`, efectos de arma) se descifran con la misma tabla; `strings/`
no está cifrado. Las 7 configuraciones de arma se leen con `parseAttributeBlocks`
(modo tolerante: tres archivos originales tienen etiquetas sin cerrar).

### Progresión, objetivos y guardado (`missions.mjs`, `mission-flow.json` local)

Solo con los CFF enlazados desde el LVL de cada nivel:
- **Transiciones**: en 10 de los 12 pasos la orden `EndLevel` apunta al nivel siguiente
  de la tabla del ejecutable (contraste independiente de esa tabla; `jr_Level_01`
  nombra el par part1/part2). En `jr_Level_01_part1`, `mc_level_03` y `mc_level_boss`
  solo hay `EndLevel` con lista vacía. Hipótesis: lista vacía = siguiente de la tabla
  (o fin de campaña). `bk_level_01` tiene además un `EndLevel → mc_level_01`, cuyo
  uso está por confirmar.
- **Objetivos**: 80 `$MAIN_STRINGID_OBJECTIVE` en `ShowMessage*`, todos resueltos en
  las tablas de cadenas (MAIN + LOCATION_*); 241 mensajes en total.
- **Guardado**: 18 órdenes `Save` (puntos de control) en la campaña; 3 misiones
  secundarias marcadas (`MarkSideQuest`) y una comprobación (`TestSideQuest`).
- Por nivel también se listan la música (`StartMusic`), las activaciones de oleada y
  los enemigos por tipo (el jefe final solo aparece en `mc_level_boss`).

## 7. Estado por sistema

| Sistema | Extraído | Decodificado | Interpretado | Integrado | Verificado |
|---|---|---|---|---|---|
| Cifrado GL (.bin) | sí | sí (50/50 + colas) | sí (generador del ejecutable) | herramienta | sí: tabla empírica = LCG del binario |
| consts (IA) | sí | sí (354) | parcial: lista↔enemigo por prefijo | no (motor pendiente) | descifrado y XML válido |
| CFF eventos | sí | sí (967/967) | parcial: reloj/condiciones hipótesis | runtime JS + NAP | recuentos = v0.105; 967 terminan |
| LVL entidades | sí | 19/21 | enlaces medidos; 9 campos de enemigo sin semántica | grafo + NAP | resolución por campo |
| Oleadas | sí | sí | gestor→entrada→portal→enemigos | grafo | 364/365 entradas |
| Orden de misiones | sí | sí | sí | campaign.json | tabla del ejecutable + nombres + 10/12 EndLevel |
| Objetivos y guardado | sí | sí | objetivos 80/80; Save = punto de control (hipótesis) | mission-flow.json | cadenas resueltas |
| Dependencias | sí | sí | sí | levels.json | 4 ausentes en el IPA |
| Sonido/voces | sí | (hilo previo) | por nombre | perfiles | existencia de archivos |
| Armas (config) | sí | sí | nombres de parámetros | weapons.json | — |

## 8. Migración (zip v0.112 frente al repo)

El repo tiene 13 archivos; el paquete de transferencia 664. Del área de este hilo
faltan en el repo: `recover99/100/101/105.py` (CFF y LVL en Python, ahora
sustituidos por este módulo), `campaign99…105.js` (visores/simulador v0.100),
`horde25.js`, `fiend28/82/83.js`, `marine49.js`, `audio107.js`,
`campaign106/108.js`, `mechanism110.js`, `lifts111.js`. No se han copiado: el
hilo 5 (auditoría) debe decidir qué se migra.

## 9. Siguiente integración

1. Cargar `nova-ai-formats.js` y `nova-cff-runtime.js` en el HTML de la v0.112.
2. Implementar manejadores con las entidades reales: `FollowWayPoint`,
   `SetAnim`, `OpenDoor/UnlockDoor`, `EnableTrigger/DisableTrigger`,
   `ActivateWaveManager`, `ShowMessage` (+ voz), `StartMusic`, `Fade`, cámara.
3. Disparadores: volumen del trigger (64) → `runtime.start(evento)` para sus 4 ranuras
   (semántica de cada ranura —entrar/salir/usar— por confirmar).
4. Sustituir parámetros de IA provisionales por `consts.json`.
