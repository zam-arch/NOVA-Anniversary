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

1. **Convención de cuaterniones: resuelta por el hilo BDAE (hecho).** El conjugado de `skin56TRS` es correcto. Lo certificó el hilo 1 con las 4 poses horneadas del IPA (LBS con error máximo de 0,0015 u y rotaciones a 0,05°; la variante sin conjugar da un RMS de 30 a 40 u). **Corrección:** `G_rest·IB ≈ I` no sirve como prueba con datos reales, porque el reposo de los nodos no es la pose de bind (difieren hasta 116 u). `tools/analysis/bind-probe.mjs` solo es válido cuando ambas coinciden (fixtures sintéticos). Para datos reales hay que comparar con las poses horneadas.
2. **Datos de animación sanos (hecho).** Con el IPA autorizado, el pipeline muestrea 2.582 pistas en 283 archivos, 975 clips y 57.246 muestras usando el `fiend82Key` real. Resultado: 0 valores no finitos y 0 cuaterniones no unitarios. Dos pistas tienen tiempos duplicados, sin efecto en la interpolación porque la búsqueda binaria nunca divide entre cero. Un clip sale del rango de su pista. **Conclusión:** la causa de las deformaciones no son los valores de las claves. Hay que buscarla en la vinculación, la convención, el orden de huesos o las pistas no aplicadas.
3. **Pistas no aplicadas: formato frente a runtime del juego (hecho, con referencias).**
   - **Recuento.** De las 2.582 pistas, 820 quedan como `kind:"scalar"` en `animations-nap`: son las 797 de un componente más 23 cuyo nombre no encaja en translation, rotation o scale con su ancho. Fuente: ejecutar `npm run pipeline` y consultar el recuento `scalar` de la etapa.
   - **Desglose de las 797 de un componente.** Lo da el ejecutable (`/mnt/project-files/hilo4-ejecutable/HALLAZGOS.md`, línea 44): 353 de traslación por eje, 22 de escala por eje, 88 de ángulo (código 9), 4 con código 8, 30 de peso de morph y 300 de UV.
   - **Formato.** El código de tipo es el u32 en +8 de la estructura apuntada por +0x18 del registro de pista de 36 bytes. En el binario, el switch está en 0x292ae4.
   - **Runtime del juego.** La factoría devuelve NULL para los códigos 6, 7 y 8, así que el juego **no reproduce** esas pistas; en el IPA solo existen 4, todas con código 8. El código 9 (`CQuaternionAngle`, 0x29bbf8) es un ángulo en radianes interpolado linealmente sobre el eje xyz normalizado de la rotación actual del nodo, o +Y si ese eje es nulo.
   - **Contraste con el hilo BDAE.** Ese hilo interpretó 7, 8 y 9 como ángulos por patrón. El ejecutable lo matiza: el formato puede contener 7 y 8, pero el juego los ignora, por lo que el motor también debe ignorarlos y no aplicarlos como ángulos.
   - **Pendiente.** Esta PR **no aplica** ninguna de estas pistas. Su expansión a ancho completo es del hilo BDAE (PR #2). La etapa `runtime-smoke` omite las pistas escalares y no evalúa poses completas, así que **no demuestra que el skinning sea correcto**. La validación de poses es la comparación con las poses horneadas.
4. **Unidad de tiempo: confirmada por el hilo del ejecutable (hecho).** `CTimelineController` convierte con 1000,0, así que `ticksPerSecond` = 1000. El binario también confirma el conjugado (`getRelativeTransformation`, M = T·R·S, sin normalizar el cuaternión) y que los canales 6, 7 y 8 no tienen clase, por lo que el juego no los reproduce (4 pistas del jefe final). Detalle en `/mnt/project-files/hilo4-ejecutable/HALLAZGOS.md`.
5. **Diferencias del runtime con el original (hecho, pendiente de corregir).**
   - El juego interpola rotaciones con SLERP y solo usa lerp normalizado si 1−dot < 0,05. `fiend82Key` usa siempre nlerp, que difiere en arcos grandes entre claves.
   - El juego divide por la suma de pesos. `skin56Pose` lanza una excepción si la suma se aparta de 1 ± 0,001 y descarta la malla entera.
   - Ambos cambios afectan al runtime publicado. Irán en una PR separada, con pruebas contra las poses horneadas. Hasta entonces se conserva el conjugado actual, certificado, y no se cambia `skin56Pose`.
6. **`characterPose112`** sustituye `t.components` valores en el offset del tipo de pista. Es correcto para pistas de 3 y 4 componentes, pero una pista escalar mal etiquetada corrompería el TRS. El adaptador `AssetStore.toFiend82Tracks` excluye y reporta esas pistas.

## 2b. Separación del HTML real (resultado reproducible)

Comando: `node tools/migration/split-monolith.mjs split local/Nova-Arena-v0.112.html <dir>` sobre el archivo con SHA-256 `eb357459…1f4e` (129.661.658 bytes).

| Métrica | Valor |
|---|---|
| Bloques | 1 `<style>` y 2 `<script>` inline |
| Errores de sintaxis (vm.Script) | 0 |
| Funciones declaradas | 465 |
| Bloques de datos extraídos | 26 (126,5 MB), incluidas las URIs `data:` del cuerpo HTML. `skeleton.html` queda sin base64 |
| Reconstrucción | Idéntica byte a byte |

Que la reconstrucción sea exacta demuestra que no se pierde nada, **no** que el motor arranque desde módulos. El arranque se prueba en un navegador, en la PR de separación modular. Todo el resultado del split se queda en `local/` y no se publica sin revisión.

## 3. Riesgos de publicación

- `menu94.js` incrusta un WebP de unos 17 KB (`--scene94`) como `data:`. Debe cargarse desde `local/` mediante el cargador hasta confirmar que es arte propio.
- 13 scripts contienen rutas absolutas de la máquina de desarrollo. `p2p68.js` incrusta coordenadas de spawn derivadas de los mapas originales.
- `.gitignore` ignoraba cualquier directorio llamado `assets/` o `local/`, y código como `engine/assets/` desaparecía sin aviso. Ahora las rutas privadas están ancladas a la raíz (`/local/`, `/assets/`…) y una prueba determinista con `git check-ignore --no-index` comprueba rutas hipotéticas en los dos sentidos.
- La guardia de publicación escanea el blob del índice de Git además de la copia de trabajo, y fija por SHA-256 la única imagen permitida.

## 4. Qué se añadió (código, no solo documentación)

Ver `docs/INTEGRATION.md`. Resumen: lector ZIP/IPA, contrato NAP v1 con validadores, `AssetStore` con adaptadores al runtime real, escritor de packs que solo escribe en `local/`, pipeline local con procedencia, separador sin pérdidas del HTML monolítico con cobertura por función, inventario de migración, guardia de publicación y sonda de convención de bind. Pruebas: 50 JS + 6 Python con datos sintéticos, más 1 prueba local opcional contra el IPA.
