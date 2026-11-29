# Separación del motor v0.112 en módulos

Estado: el HTML monolítico v0.112 (129.661.658 bytes, SHA-256 `eb357459…1f4e`) está dividido en **123 módulos de código propio** en `engine/legacy/`. Los datos (126,5 MB) se quedan en `local/`. Al reconstruir el HTML a partir de los módulos se obtiene el **original byte a byte**, y la regresión en Chromium coincide con la referencia.

## Flujo

```
local/Nova-Arena-v0.112.html                      (referencia, intacta, local)
  │ npm run split-monolith -- split local/Nova-Arena-v0.112.html local/monolith/v0.112
  ▼
local/monolith/v0.112/{skeleton.html, scripts/, data/}   26 bloques de datos (ASSETS, campañas, personajes, WebP…)
  │ npm run modularize      (acorn: corte en sentencias de nivel superior + extracción de literales de datos puros ≥ 1 KB)
  ▼
engine/legacy/NNN-vVVV-subsistema.js + style-0.css + boot-1.js + index.template.html + manifest.json   (público)
local/monolith/v0.112/modules-data/<sha12>.txt                                                      (privado)
  │ npm run build           (verifica el SHA de cada módulo y el SHA final frente a la referencia)
  ▼
local/build/Nova-Arena-v0.112.html  ==  referencia (byte a byte)
  │ npm run qa:browser      (Chromium + SwiftShader, compara candidato y referencia)
```

## Por qué los módulos se concatenan en un solo script

Los fragmentos v0.06–v0.112 son scripts clásicos que comparten el ámbito global y dependen del *hoisting* de funciones dentro de un único `<script>`. Si se cargaran como varios `<script>` o como módulos ES, cambiaría la semántica: una función declarada en un fragmento posterior no estaría disponible durante la ejecución del anterior. Por eso `assemble.mjs` concatena los módulos en el orden del manifiesto. La conversión a módulos ES se hará subsistema por subsistema, cada paso con su regresión.

## Nombres

`NNN` es el orden de ejecución. `vVVV` es el parche que introdujo los identificadores del bloque: el sufijo de versión de los nombres (`graphics35` → v035). Las etiquetas de subsistema salen de los nombres de los fragmentos del paquete de transferencia. `000-core.js` corresponde al visor base (`viewer.template.html`: WebGL 2, cámara, carga de mapas). Las sentencias sin identificador versionado heredan el bloque anterior, así que la agrupación es orientativa y no prueba la autoría del código.

## Regresión en navegador (`tools/qa/browser-regression.mjs`)

Escenarios: arranque sin errores, contexto WebGL 2, menú Anniversary con sus 6 botones, wallpaper animado (dos capturas distintas), práctica (8 mapas listados, el bucle avanza, el fotograma no está vacío, HUD de munición), zoom del francotirador (`sniperZoom75`, `scopeState88`), Horda (inicio y parada), multijugador (`net43` y 7 mapas con 4 spawns) y campañas (N.O.V.A. 1 con 13 entradas). Con `--compare`, la referencia y el candidato deben dar el mismo resultado semántico.

Resultado del 2026-11-29: **0 fallos, coincide con la referencia**.

Límites: SwiftShader no equivale a una GPU Android. No se ha probado una partida P2P real, y las pruebas de red siguen en `base-v0.105/online` (52 de 53 pasan; falta `maps68.json`).

## Reglas para modificar un módulo

1. Editar `engine/legacy/*.js`.
2. Ejecutar `npm run build -- --no-verify`: el SHA dejará de coincidir, que es lo esperado.
3. Ejecutar `npm run qa:browser`: no debe haber fallos ni diferencias semánticas, salvo las que pretende el cambio.
4. Regenerar el manifiesto con la herramienta de manifiesto. Esto está pendiente: de momento, la regla es no editar sin regresión.

La referencia `local/Nova-Arena-v0.112.html` no se modifica nunca.
