# Auditoría del código v0.112 (hilo 5)

Fecha: 2026-11-29. Rama: `feature/integration-harness`. En este documento se separan los **hechos**, comprobados con una prueba o con datos, de las **hipótesis**, que aún están pendientes de validar.

## 1. Arquitectura actual

| Pieza | Dónde está | Estado |
|---|---|---|
| Renderer WebGL 2, bucle, física base, menú base | `viewer.template.html` → `index.html` → `Nova-Arena-v0.112.html` | **Hecho:** solo está en el HTML monolítico local. No está en el ZIP ni en GitHub |
| Parches de construcción | `build.py`, `upgrade06–59.py`, `integrate59–112.py` | **Hecho:** son reemplazos `str.replace` con `assert count==1` y verificación SHA del HTML de entrada. No se pueden ejecutar sin el HTML base |
| Subsistemas (93 `.js`) | `base-v0.105/*.js`, `updates/v0.1xx/*.js` | Scripts clásicos con funciones globales y sufijo de versión. Ver mapa abajo |
| Red P2P/señalización | `base-v0.105/online/` | **Hecho:** 52 de 53 pruebas pasan de forma aislada. Falta `maps68.json` (generado) |
| Decodificadores | `recover*.py`, `extract*.py` (104) | Dependen de NumPy y de artefactos de versiones previas |
| En GitHub | `engine/skin56-runtime.js`, `engine/fiend82.js`, `engine/character-pose112.js`, `reverse-engineering/recover50.py` | Idénticos al paquete (el tercero, derivado) |

Mapa de subsistemas (la última versión numerada suele sustituir a las anteriores; hay que confirmarlo con `coverage` sobre el HTML):
`menu17/58/94/96` · `hud10/23/57–59` · `input07/30`, `gamepad24/36` · `sniper72–75`, `scope90/91/97` (zoom 8–16×) · `horde25–32` · `campaign93–108`, `mechanism110`, `lifts111` · `navigation29–40` · `fiend26–83`, `grunt92`, `drone80/81`, `marine46–49`, `characters112` · `online43`, `p2p44/47/68` · `rocket76/77`, `plasma78/79`, `pistol15`, `arsenal11/27`, `combat63–65` · `skin56`, `morph55` · `graphics35`, `effects13`, `visual06/12/14`.

## 2. Hallazgos en el runtime de animación (código de GitHub)

1. **Convención de cuaterniones (hipótesis heredada).** `skin56TRS` niega x, y y z, es decir, usa el conjugado, que equivale a usar Rᵀ. Esto nunca se ha contrastado con las `inverseBind` originales. `tools/analysis/bind-probe.mjs` mide `G_rest·IB ≈ I` con cinco convenciones y ordena el resultado. La prueba sintética demuestra que distingue la convención correcta (desviación < 1e-9 frente a > 0,5). **Acción para el hilo BDAE:** ejecutar `probeBind` sobre cada modelo con piel. La convención correcta es la que da una desviación cercana a cero.
2. **Datos de animación sanos (hecho).** Con el IPA autorizado, el pipeline muestrea 2.582 pistas en 283 archivos, 975 clips y 57.246 muestras usando el `fiend82Key` real. Resultado: 0 valores no finitos y 0 cuaterniones no unitarios. Dos pistas tienen tiempos duplicados, sin efecto en la interpolación porque la búsqueda binaria nunca divide entre cero. Un clip sale del rango de su pista. **Conclusión:** la causa de las deformaciones no son los valores de las claves. Hay que buscarla en la vinculación, la convención, el orden de huesos o las pistas no aplicadas.
3. **Pistas por eje ignoradas (hecho e hipótesis).** De las 2.582 pistas, 820 quedan como `scalar` y el runtime no las aplica. De ellas, 797 tienen un solo componente; entre estas hay 353 `*-node-translation`, 92 `*-node-rotation` y 22 `*-node-scale` ; el resto son UV (`offsetU/V*`) y pesos de morph. `characterPose112` y `fiend82Sample` no las aplican. *Hipótesis:* son canales por eje (X, Y o Z, o ángulos Euler). Si es así, los nodos que solo se animan por eje se quedan en reposo. Puede ser una de las causas de las poses rotas. El contrato NAP las conserva como `kind:"scalar"` con `target` y `channel`.
4. **Unidad de tiempo (hipótesis).** Las claves y los clips comparten unidad, por ejemplo `hurt` va de 1.700 a 2.366. El pipeline declara `ticksPerSecond:1000` (ms) con `status:"hypothesis"`.
5. **Robustez.** `skin56Pose` lanza una excepción con que un solo vértice no sume 1 ± 0,001 en pesos, y descarta la malla entera. Con pesos enteros normalizados (u8/u16) esto ocurrirá a menudo. Se propone un modo informe que acote y marque el vértice, sin cambiar la ruta actual.
6. **`characterPose112`** sustituye `t.components` valores en el offset del tipo de pista. Es correcto para pistas de 3 y 4 componentes, pero una pista escalar mal etiquetada corrompería el TRS. El adaptador `AssetStore.toFiend82Tracks` excluye y reporta esas pistas.

## 3. Riesgos de publicación

- `menu94.js` incrusta un WebP de unos 17 KB (`--scene94`) como `data:`. Debe cargarse desde `local/` mediante el cargador hasta confirmar que es arte propio.
- 13 scripts contienen rutas absolutas de la máquina de desarrollo. `p2p68.js` incrusta coordenadas de spawn derivadas de los mapas originales.
- `.gitignore` ignora cualquier directorio llamado `assets/` o `local/`. Código como `engine/assets/` desaparecía sin aviso. Ahora hay una prueba que falla si algún archivo fuente queda oculto por `.gitignore`.

## 4. Qué se añadió (código, no solo documentación)

Ver `docs/INTEGRATION.md`. Resumen: lector ZIP/IPA, contrato NAP v1 con validadores, `AssetStore` con adaptadores al runtime real, escritor de packs que solo escribe en `local/`, pipeline local con procedencia, separador sin pérdidas del HTML monolítico con cobertura por función, inventario de migración, guardia de publicación y sonda de convención de bind. Pruebas: 37 JS + 6 Python con datos sintéticos, más 1 prueba local opcional contra el IPA.
