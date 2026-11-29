# BDAE: esqueletos, pieles y animaciones (hilo 1)

Estado: verificado contra la copia local del IPA de N.O.V.A. iPad 1.0.6 (SHA-256 `8fa64d21…6772`) y contrastado con el análisis estático del ejecutable (hilo 4, `/mnt/project-files/hilo4-ejecutable/HALLAZGOS.md`; motor Glitch, derivado de Irrlicht). Este documento separa **hechos verificados** de **hipótesis**. No contiene datos originales.

## Código

| Ruta | Qué es |
|---|---|
| `reverse-engineering/bdae/nova_bdae.py` | Decodificador de referencia (Python + NumPy): mallas, escena, instancias, pieles, pistas, clips, pose y skinning. |
| `reverse-engineering/bdae/audit_rigs.py` | Auditoría reproducible de 8 personajes y validación con poses horneadas. Escribe sólo métricas en `local/bdae-audit/`. |
| `reverse-engineering/bdae/ipa_source.py` | Lectura de solo lectura del IPA local (verifica SHA-256). |
| `reverse-engineering/bdae/pose_cli.py` | Pose en JSON para comparar implementaciones. |
| `engine/bdae/bdae.mjs` | Lector BRES y evaluación de poses para el motor (ES module, sin dependencias). Incluye adaptadores `toSkin56()` y `toFullWidthTracks()` para el runtime v0.112. |
| `tests/bdae.test.mjs`, `tests/helpers/bdae-writer.mjs` | 14 pruebas sintéticas (archivo BRES generado), incluida la equivalencia con `characterPose112` y con la implementación Python. |
| `tests/python/test_bdae_local.py` | 8 pruebas con datos originales; se omiten si no está el IPA. |

Ejecutar: `npm test` y `python -m unittest discover -s tests/python -v` (requiere `local/originals/nova-ipad-1.0.6.ipa` o `NOVA_IPA`). Auditoría: `python reverse-engineering/bdae/audit_rigs.py`.

## Disposición binaria (hechos)

Todos los campos son u32 little-endian salvo que se indique. Punteros = offsets de archivo. Según el hilo 4, la cabecera `+0x10/+0x14` es la tabla de reubicación con los offsets de todos los campos puntero.

- **Cabecera**: `"BRES" fe ff`, `+12` tamaño, `+28` raíz `r`.
- **Raíz**: `r+0x10/0x14` pistas (36 B), `r+0x1c/0x20` clips (12 B: nombre, inicio ms, fin ms), `r+0x4c/0x50` partes (16 B: nombre, ?, tipo 0=malla 1=spline, datos), `r+0x54/0x58` controladores (12 B: tipo 0=piel 1=morph, nombre, datos), `r+0x70` escena.
- **Malla** `d`: `+4` vértices, `+8` descriptor (stride, nº atributos, offsets, tipos, flags, datos), `+12/+16` grupos de 60 B (`+4` material, `+8` triángulos, `+24` índices, `+28` u16[]), `+20..+44` caja.
- **Nodo** (80 B): `[0]` nombre, `[2]` sid de hueso, floats `+12` = T(3) Q(4, x y z w) S(3), `[14]/[15]` hijos, `[16]/[17]` tabla de instancias de 8 B `{tipo, puntero}` (tipo 2 piel, 3 geometría, 4 luz); el bloque apuntado lleva la url `#nombre` en `+4` y los enlaces de material en `+12/+16` (como lee `engine/formats/bres-static.js`). Una versión anterior leía registros de 32 B con la url en `+12`: coincide solo cuando el nodo tiene una única instancia; los 2 nodos del IPA con varias (`Text01-node`, 66 splines) lo desmintieron.
- **Piel** `o`: `+0` malla fuente `#nombre`, `+4` bind shape (16 f, orden de columnas), `+0x44/0x48` huesos (sids), `+0x50` inverse bind (orden de columnas), `+0x54/0x58` pesos f32 compartidos, `+0x5c/0x60` influencias por vértice u8, `+0x64` nº de u16 en `+0x68` = pares (hueso, índice de peso).
- **Pista** (36 B): `[0]` nombre, `[2]` muestreador (`+4` claves, `+8` tiempos i32 en ms, `+16` nº valores, `+20` valores f32, `+24` interpolación), `[6]` destino (`+4` nombre de nodo, `+8` **código de canal**).

## Convenciones (verificadas)

1. Vector columna; las matrices del archivo están en orden de columnas.
2. Local = T · R(conj(q)) · S: el archivo guarda el cuaternión **conjugado** (confirma `skin56TRS`). Ejecutable: `getRelativeTransformation` 0x28b750.
3. Skinning lineal: `v' = Σ wᵢ · G[huesoᵢ] · IBᵢ · BSM · v`; el juego divide por la suma de pesos (en N.O.V.A. 1 todas suman 1 con error 0).
4. Rotaciones interpoladas con SLERP estilo Irrlicht (lerp normalizado si 1−dot < 0,05). v0.112 usa nlerp.
5. Los clips son intervalos de una única línea de tiempo en ms.

### Prueba decisiva: poses horneadas del propio IPA

`marine_postura_death`, `_death2`, `_death3` y `marine_wounded_static` son mallas estáticas con **la misma topología** (689 vértices, 993 triángulos, índices idénticos) que `Marin-mesh`. Son poses exportadas del mismo personaje:

| Comprobación | Resultado |
|---|---|
| Transformación por hueso estimada con vértices rígidos (18 de 28 huesos) | RMS máx. 0,007 u |
| Predicción LBS de los 93 vértices mezclados con esas transformaciones | error máx. 0,0015 u |
| Mejor instante de `postura_death` con cuaternión conjugado / directo | RMS 2,83 u / 33,7 u |
| Error de rotación por hueso frente a la pose horneada (`postura_death`, `postura_death3`) | ≤ 0,052° |

Conclusión: pesos, pares, bind shape, inverse bind y convención de cuaterniones son exactos. El residuo de 3–5 u es traslación pura en muslos y clavículas (rotaciones idénticas). **Hipótesis**: el exportador sólo emite rotación para esos huesos y la pose horneada conserva el desplazamiento de pelvis/cuello de 3ds Max Biped; el juego reproduciría el mismo resultado que este decodificador.

La métrica de "aristas rojas" de v0.112 (razón de longitud fuera de [0,5; 2]) marca **22–56 alertas en estas poses originales**: es un falso positivo de piel rígida en articulaciones, no una deformación.

## Canales de animación

| Código | Significado | Pistas en el IPA | Estado |
|---|---|---|---|
| 1 | traslación xyz | 383 | verificado |
| 2 / 3 / 4 | traslación sólo X / Y / Z (resto del reposo) | 141 / 51 / 161 | verificado: primera clave = componente de reposo del eje (todos los casos de personajes) |
| 5 | cuaternión (convención de archivo) | 995 | verificado |
| 9 | ángulo en rad alrededor del eje xyz normalizado del cuaternión de reposo; +Y si es identidad | 88 | verificado: 81/81 primeras claves = reposo (ejes −Z, −X, −Y incluidos); IMP canal 9 = banco `_25` canal 5 con error < 1e-7 rad; ejecutable 0x29bbf8 |
| 6 / 7 / 8 | sin implementación en el juego | 0 / 0 / 4 | el juego las ignora (factory NULL); 4 pistas del jefe final con valores < 0,001 |
| 10 | escala xyz | 407 | verificado |
| 11 / 12 / 13 | escala por eje | 4 / 7 / 11 | ejecutable; sin personajes afectados |
| 14 | pesos de morph | 30 | fuera de nodos (hilo 2 / morph) |
| 257 / 258 / 261 | offsetU / offsetV / repeatV de material | 168 / 129 / 3 | fuera de nodos (materiales, hilo 2) |

Total: 2.582 pistas en 282 archivos; todos los códigos son conocidos. Las pistas "no aplicadas" en v0.112 son las de un componente: 353 de traslación + 92 de rotación + 22 de escala sobre nodos (aplicables ahora salvo las 4 de canal 8, que el juego también ignora) y 330 de morph/material, que no pertenecen al esqueleto.

## Causa de las deformaciones de enemigos

`recover112.py` sólo aplicaba canales 1, 5 y 10. Con el decodificador corregido, al comparar contra ese modo:

| Personaje | Banco | Pistas | Vinculadas | Modo v0.112 | Clips que cambian | Δ vértice máx. |
|---|---|---|---|---|---|---|
| Marine | marine_2_anims | 37 | 37 | 34 | 0 | 0,0 |
| Grunt | grunt_anims | 30 | 30 | 27 | 0 | 0,0 |
| Fiend | fiend_anims | 25 | 25 | 25 | 0 | 0,0 |
| IMP Collector | IMP_collector_anim | 34 | 34 | 33 | 23/23 | 186 |
| Heavy Daemon | heavy_daemon_anims | 45 | 45 | 40 | 11/11 | 183 |
| Red Daemon | red_daemon_anim | 36 | 36 | 32 | 31/31 | 167 |
| Spider Boss | spider_boss_anims | 142 | 142 | 116 | 30/30 | 584 |
| Final Boss | final_boss_anims | 64 | 60 | 33 | 6 clips: idle, idle_to_recharge, recharge_idle, recharge_to_idle, idle_to_dead, dead; 34 piezas rígidas finitas, extensión ≤ 1,04× reposo | — |

- **Causa principal**: las pantorrillas (`Bip01_*_Calf`) del IMP, Heavy Daemon y Red Daemon y seis huesos de pata del Spider Boss se animan con canal 9 (ángulo escalar); v0.112 los dejaba en reposo, de ahí piernas rígidas o dobladas al revés. Verificado en el IMP: el banco `_25` codifica la misma pantorrilla como cuaternión y ambos bancos coinciden a 0,0 u con el decodificador corregido, frente a 137 u con el modo v0.112.
- En Marine, Grunt y Fiend las pistas escalares sólo afectan a dummies: la deformación visible en v0.112 era la métrica de aristas, no la pose.
- **Jefe final**: no es una piel. Son 34 mallas rígidas instanciadas en nodos (registro de instancia tipo 3); `Rig.rigid_instances()` las coloca. `final_boss_anims` declara 6 clips (idle 0–4000 ms, idle_to_recharge 10000–10666, recharge_idle 13333–16000, recharge_to_idle 18333–19000, idle_to_dead 21666–22466, dead 26666–33333). Una versión anterior de este documento decía que no tenía clips: era un fallo de la auditoría, que solo recorría clips en modelos con piel.
- **Grunt**: su bind shape tiene determinante −0,53 (espejo en X, escala 0,812). Está en los datos y encaja mejor con el esqueleto que sin aplicarlo (distancia máx. vértice–articulación 38 u frente a 105 u). El render debe invertir el sentido de cara cuando `det(BSM·G·IB) < 0`.
- Los bancos `_25` y los normales no son idénticos fuera de las claves comunes: el banco normal está reducido (claves cada 16–84 ms frente a 6–33 ms). Diferencias entre ellos durante movimientos rápidos son del original.

## Integración con el runtime v0.112

```js
import { BdaeFile, Rig, toFiend82Base64 } from './engine/bdae/bdae.mjs';
const rig = new Rig(new BdaeFile(meshBytes));
const { bound, skipped } = rig.bind(new BdaeFile(animBytes).tracks());
const skin = rig.toSkin56('imp-mesh-skin');               // formato skin56Pose
const tracks = rig.toFullWidthTracks(bound).map(toFiend82Base64); // formato fiend82Prepare
```

`toFullWidthTracks` expande las pistas escalares a pistas completas para que `fiend82Key`/`characterPose112` las apliquen sin cambios (prueba "adaptador" en `tests/bdae.test.mjs`). Límite: `fiend82Key` usa nlerp; entre claves de canal 9 la diferencia frente al juego es pequeña pero no nula. Para fidelidad completa usar `Rig.poseAt` (SLERP y ángulo lineal, como el ejecutable).

## Inventario de la migración (repo frente al paquete de transferencia)

- Repo (`main`, a61915e): 13 archivos (3 módulos JS, `recover50.py`, 1 prueba, documentación).
- Paquete v0.112: 664 archivos; `base-v0.105/` (511 scripts y README) y `updates/v0.106–v0.112`. Las dependencias de `recover112.py` (`recover54/55/56.py`, `skin56-fixtures.py`) sólo están en el paquete. Faltan fuera del paquete `Nova-Arena-v0.105.zip` (424 MB) y los datos `campaign105/*`; el HTML v0.112 (SHA-256 `eb357459…f4e`) está ahora en la carpeta del proyecto.

## Pendiente

- Reproducción del juego en el tiempo: truncado a ms enteros y paso exacto cuando `t` coincide con una clave.
- Uso de pistas de morph (14) y UV (257/258/261).
- Integrar `engine/bdae/` en el visor del HTML v0.112 y validar en WebGL 2 / Android.
