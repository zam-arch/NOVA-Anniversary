# Capa de parches v0.113-dev

`engine/legacy/` reproduce v0.112 byte a byte y no se edita. Los cambios se declaran en `engine/patches/v0.113/manifest.json`, cada uno con su motivo y su evidencia, y `npm run build:dev` los aplica al ensamblar. Así cada corrección se audita por separado y la referencia sigue siendo reproducible.

## Parches

### 1. `runtime-globals`: error de v0.112 en el visor de personajes
- **Hecho:** al abrir *Campañas → misión → PERSONAJES Y JEFES EXP*, la v0.112 lanza `ReferenceError: fiend82Prepare is not defined`. Las funciones `skin56*` y `fiend82*` están declaradas **dentro** de `setupUI38` (`090-v038-ui.js`), y `characterOpen112` (`117-v112-characters.js`) las llama desde el ámbito global. El QA histórico usó una interfaz aislada y no lo detectó.
- **Corrección:** se insertan `engine/skin56-runtime.js` y `engine/fiend82.js` a nivel global. Son copias idénticas de las definiciones internas, y `tests/patch-layer.test.mjs` lo comprueba por SHA de cada función.

### 2. `characters-fullwidth`: causa de las deformaciones
- **Causa:** los bancos de `characterData112` omitían las pistas de un componente: traslación y escala por eje (canales 2–4 y 11–13) y ángulo sobre el eje de reposo (canal 9).
- **Corrección en los datos, no en el runtime:** `tools/integration/characters-fullwidth.mjs` reconstruye los 7 bancos desde los `.bdae` del IPA con `Rig.bind` y `toFullWidthTracks` del hilo BDAE (PR #2). Las pistas de canal 8 se omiten igual que hace el juego.
- **Verificación**, comparando las articulaciones del runtime real (`characterPose112`) con `Rig.poseAt` (SLERP, como el ejecutable):

| Banco | Error en fotogramas clave en v0.112 | En v0.113-dev | Residual entre claves (nlerp) |
|---|---:|---:|---:|
| IMP_collector_anim | 177,5 u (55 %) | 8e-6 u | 0,29 % |
| IMP_collector_anim_25 | 0 | 2e-13 u | 0,13 % |
| heavy_daemon_anims | 175,1 u (29 %) | 1e-5 u | 0,20 % |
| red_daemon_anim | 174,4 u (47 %) | 1e-5 u | 0,25 % |
| red_daemon_anim_25 | 177,4 u (48 %) | 1e-5 u | 0,03 % |
| spider_boss_anims | 547,1 u (41 %) | 3e-5 u | 0,06 % |
| final_boss_anims | 0 | 0 | 0 |

El residual entre claves se debe a que `fiend82Key` interpola con nlerp y el juego con SLERP. Se corregirá en un parche aparte.

## Regresión
`npm run build:dev && npm run qa:dev` da 0 fallos. La única diferencia con la referencia es la esperada: `characters`, porque el visor ahora abre (5 modelos, 7 bancos) y en v0.112 fallaba.

## Pendiente (siguientes parches)
- SLERP como en el juego (Irrlicht: nlerp si 1−dot < 0,05) y normalización de pesos en `skin56Pose`.
- El texto del visor y la métrica de aristas rojas, que según el hilo BDAE da falsos positivos.
- Personajes integrados en combate y Horda. Mapas del hilo 2 (PR #5) y eventos e IA del hilo 3 (PR #4).
