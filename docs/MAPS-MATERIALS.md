# Mapas, materiales, texturas y colisiones (hilo 2)

Rama `feature/maps-materials-collision`. Fuente: IPA local 1.0.6 (SHA-256 `8fa64d21…6772`, ver `LOCAL-SOURCE.md`). Ningún recurso original ni derivado (geometría, píxeles, audio) está en el repositorio; los informes se escriben en `local/reports/`.

## Estado por sistema

| Sistema | Extraído | Decodificado | Interpretado | Integrado | Verificado |
|---|---|---|---|---|---|
| BDAE estático (imágenes, efectos, materiales, mallas rígidas, nodos, instancias) | sí (1271/1271) | sí | sí, salvo campos marcados `raw` | decodificador JS en `engine/formats/` (aún no conectado al render de campaña) | estructura: los 1271 archivos pasan validación de límites; semántica: ver abajo |
| LVL (registros de nivel) | 21 | 21/21 (los prototipos `level_mp` y `untitled` usan subcabecera de 24 bytes) | tipos con malla catalogados (`RECORD_TYPES`); 59 tipos vistos | ensamblaje estático `level-assembly.js` | transformaciones verificadas contra COL |
| COL (colisión) | 21 | 21/21 (tamaño exacto `4 + 36·n`) | sopa de triángulos sin materiales; **es la unión de las mallas `<sector>_col.bdae` colocadas por el LVL** | `TriangleGrid` (distancia y raycast) | 98–100 % de vértices coinciden a < 0,05 unidades |
| Texturas BTEX (PVRTC2/4, RGBA4444) y TGA | sí | sí, nivel superior y mips | flags de cabecera PVR v2 | decodificador JS | PVRTC JS idéntico byte a byte a la referencia C de v0.105 en 448/448 texturas |
| Lightmaps | sí | sí | textura en la ranura *ambient* con `CHANNEL2` → `uv1` | `classifyMaterial` + GLSL de referencia | correlación nombres `*_LightingMap.tga` 100 %; factor de modulación **no verificado** |
| Transparencias | sí | sí | ranura *transparent* con textura | clasificación `opaque/blend/additive` | `blend` = hecho; `additive` = hipótesis (sin alfa o nombre `add`) |
| Iluminación por vértice | sí | sí (RGBA8) | color de vértice horneado (medias 70–190, alfa variable en jungla) | atributo `color` en lotes | hipótesis de uso multiplicativo |

## Hallazgos verificados

1. **Convención de transformaciones.** Tanto los registros LVL como los nodos BDAE usan el cuaternión conjugado (misma convención que `skin56TRS`). Prueba: las mallas `_col.bdae` de cada sector, colocadas así, reproducen el `.col` original con 98,3–100 % de vértices exactos; con nodos sin conjugar `ship_mp1` baja a 58,6 %, `bk_level_02` a 62,1 %, `bk_level_01` a 81,2 %, `RF_level_01` a 93,7 %; con LVL sin conjugar `level_01` baja a 20,5 %. `recover98.py` aplicaba nodos sin conjugar: causa de piezas desplazadas y huecos.
2. **Instancias por URL.** Los nodos contienen `instance_geometry` (tipo 3) con URL `#<mesh>` y tabla de enlaces de material (20 B: símbolo, destino, índice). El emparejamiento anterior por nombre de nodo sin `_PIVOT` no seguía esta tabla.
3. **Semántica de vértices.** Cada grupo tiene un mapa de entradas de 8 bytes (`+12`): ranura 0 posición, 1 normal, 4 uv0, 7 uv1, `0xff` sin uso; el atributo `u8×4` es el color. Hay 13 formatos (stride 12–44). v0.99 asumía stride 24 con UV en +12 y color en +20, válido sólo para parte del barco.
4. **Efecto (92 B).** Pares tipo/puntero por ranura: ambient (+8), diffuse (+16), specular (+24), ranura 3 (+32, sin identificar), reflective (+44), transparent (+56); floats shininess +40, reflectivity +52, transparency +64; listas de samplers (+76) e imágenes (+84). Tipo 0 = color RGBA8, tipo 1 = lista de texturas `{índice local, canal, 0,0,0, 1.0, 1.0}`.
5. **La primera imagen del efecto no siempre es el albedo.** En materiales con lightmap la lista empieza por el lightmap. Usar `images[0]` como textura (v0.99) aplica el lightmap como color en 1.525 triángulos de la jungla.
6. **396 efectos con lightmap** (`*_LightingMap.tga`) en todo el juego.
7. **491 usos de ranura transparent** apuntan a texturas PVR sin alfa en la cabecera; se clasifican como aditivas (hipótesis).

## Huecos en suelos (13 misiones de campaña)

Métrica: triángulos de colisión transitables (normal |z| > 0,7) sin superficie visible a ≤ 64 unidades. Es una aproximación, no una prueba de jugabilidad.

| Ensamblaje | Huecos | de 15.099 suelos |
|---|---|---|
| v0.98: sólo sectores, nodos sin conjugar | 2.756 | 18,3 % |
| sectores, convención verificada | 1.290 | 8,5 % |
| + 27 tipos de escenario estático (puertas, ascensores, props, skybox…) | 768 | 5,1 % |

Por nivel (`node tools/map-audit.mjs`): `mc_level_03` (160), `jr_level_02` (137), `RF_level_01` (109) y `level_02` (90) concentran el resto. Siguiente paso: localizar qué registros aún no incluidos (tipo 3, mallas animadas `_anim`, variantes `_dark`) cubren esas zonas.

Texturas no encontradas en el IPA: `consola_container.tga`, `consola_door.tga`, `mc_walls_01.tga`, `bk_A_alpha.tga1` (nombre con sufijo erróneo en el original).

## Código

- `engine/formats/reader.js` lector con límites; `transform.js` TRS/matrices.
- `engine/formats/bres-static.js` BDAE estático, escena, `flattenStaticScene`, `resolveGroupMaterial`.
- `engine/formats/lvl.js` LVL, `RECORD_TYPES`, `normaliseRef`.
- `engine/formats/col.js` COL, estadísticas, `TriangleGrid`, distancia punto-triángulo, raycast.
- `engine/formats/texture.js` BTEX/PVRTC/RGBA4444/TGA.
- `engine/formats/material.js` clasificación de materiales y fragment shader GLSL ES 3.00 de referencia.
- `engine/formats/level-assembly.js` registros → instancias → lotes por material en espacio mundo.
- `tools/lib/zip.mjs` lector ZIP (IPA y .pack) sin dependencias; `tools/map-audit.mjs` auditoría completa (~45 s).

## Pruebas

- `tests/map-formats.test.mjs`: 14 pruebas con fixtures sintéticos (`tests/fixtures/synthetic-formats.mjs`).
- `tests/map-originals.test.mjs`: 5 contrastes con el IPA local (se omiten si falta): hash, 1271 BDAE, 19 LVL + 21 COL, todas las texturas, convención frente a la colisión.
- `npm test` ejecuta todo.

## Pendiente / hipótesis abiertas

- Modulación del lightmap (×1 o ×2) y uso exacto del color de vértice: requiere el ejecutable (hilo 4, buscar `GL_TEXTURE_ENV`/`RGB_SCALE` o equivalentes).
- Distinguir alpha-test y blend; significado de `flag7` y de la ranura 3 del efecto.
- Orientación vertical de PVR frente a TGA (TGA declara origen abajo-izquierda; PVR sin flag de volteo).
- Tipos LVL 2, 3, 32 (`portal.bdae`, 322 instancias, probablemente portales de visibilidad) y LVL `level_mp`/`untitled`.
- Ver sección «Render y capturas» para la conexión al núcleo de render compartido.

## Archivo recuperado: niveles y geometría que el ejecutable no usa

El ejecutable (`NovaHD`, cadenas en 0x3a178c) lista como multijugador `ship_mp2`, `jr_mp_01`, `mp_bunker_01`, `mp_winter_01`, `mp_mono_01`, y carga por nombre los 13 `.lvl` de campaña.

| Recurso | Qué es | Evidencia |
|---|---|---|
| `location_01_ship/ship_mp1.lvl` | Mapa MP completo del barco: 13 sectores, 16 puertas, 7 apariciones, 13 recogibles | No aparece en el ejecutable ni en XML/CFF; colisión = sus `_col` al 100 % |
| `location_01_ship/level_mp.lvl` | Prototipo de arena en `l1_room03_sg_`: 4 apariciones, 4 contenedores, 6 cajas, 6 recogibles | Formato LVL antiguo (subcabecera 24 B); no referenciado |
| `location_01_ship/untitled.lvl` | Escena de prueba: solo `ship_crashed.bdae` | 1 registro; no referenciado |
| `l1_*_sg_` (25 BDAE) + `r13`–`r16` | Versión previa del nivel 1 modelada en coordenadas de mundo | Sin colocar en ningún LVL; cajas envolventes encadenadas (24 contactos entre 25 piezas) |
| `l2_*` (59 BDAE, con `_ai`/`_col`) | Versión previa del nivel 2 | Igual; 144 contactos |
| `room_command`, `room_control`, `room_nograv*`, `room_toxic_waste*`, `_remake_*` | Salas prototipo con colisión y navegación propias | Sin referencias |
| `jr_test.bdae`, `jr_room_26.bdae` | Escena de prueba y sala sin usar de la jungla | Sin referencias |

## Render y capturas (QA)

- `engine/formats/render-sectors.js` `toRenderSectors(draws, {classify, lightmapScale})`: un sector por registro LVL con AABB, malla combinada (`positions`, `normals`, `colors`, `uvs`, `uvs2`, `indices`) y submallas con material `{texture, color, lightmap, lightmapScale, blend: opaque|alphaTest|blend|additive, twoSided, depthWrite, vertexColor, status, evidence}`. Es el contrato del núcleo de render (`engine/render/`, rama `feature/render-core`).
- `tools/maps/preview-renderer.js`: renderer WebGL 2 mínimo sólo para QA (opacos → blend ordenado atrás-delante → aditivos; albedo × color de vértice × lightmap).
- `tools/maps/capture.mjs`: Chromium headless (SwiftShader) que ensambla cada nivel desde el IPA local y guarda en `local/captures/<nivel>/` una vista cenital y 12 vistas en primera persona desde 4 puntos de aparición/ruta (3 orientaciones cada uno), más `report.json` (lotes, triángulos, texturas ausentes, errores GL). Los 13 niveles: ~60 s.

### Correcciones encontradas con las capturas

| Problema visible | Causa | Corrección | Estado |
|---|---|---|---|
| Bloques blancos sólidos en la jungla, suelo gris plano en el búnker | Mallas de colisión incrustadas en props (`colision_mesh`, materiales `col`/`colision` de color rojo sin textura) se dibujaban | `hidden` en `classifyMaterial` y `COLLISION_MESH` en `buildBatches` | hecho (nombre + color plano); que el original no las dibuje es hipótesis fuerte |
| Cajas magenta en puertas | Las puertas `*_door_v*.bdae` y `jr_door.bdae` sólo contienen cajas con material `ColorMaterial_<hex>` (color de objeto de 3ds Max); la puerta visible es `*_mesh.bdae` con banco `*_anim.bdae` | materiales `ColorMaterial_` no negros sin textura → ayudante oculto | hipótesis |
| Grupos sin material (warthog, jr_door, container_puzzle) | El grupo nombra `ColorMaterial` y el enlace `ColorMaterial_<hex>` (truncado del exportador) | `resolveGroupMaterial` acepta prefijo único | hecho |
| Cristales opacos (`jr_glass`, `cristal`) | Alfa sólo en la textura difusa, ranura transparent con color | alfa del albedo > 5 % de texels → `blend` | hipótesis |
