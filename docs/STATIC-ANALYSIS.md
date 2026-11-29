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
| `nova_static.py` | CLI: `summary`, `index`, `vtables`, `files`, `xref`, `disasm` (anotado, requiere `capstone`), `fields`, `r2script`, `ghidra-names`. |
| `bres_reloc.py` | Cabecera BRES y tabla de reubicación (mapa puntero/escalar de cualquier BDAE). |
| `gl_crypt.py` | Cifrado de los `.bin` de datos (descifrado e inverso). |
| `glitch_ref.py` | Implementación de referencia, en Python puro, de la aritmética observada: matriz local, slerp, muestreo de pistas, pista de ángulo, paleta de huesos, skinning, tiempo. Sirve de oráculo para el motor JS. |

Uso (desde la raíz, con Python ≥ 3.10; `pip install capstone` solo para `disasm` y una prueba):

```
python3 -I reverse-engineering/static/nova_static.py local/originals/NovaHD summary
python3 -I reverse-engineering/static/nova_static.py local/originals/NovaHD index --out local/static/index.json
python3 -I reverse-engineering/static/nova_static.py local/originals/NovaHD disasm 0x28b750
python3 -I reverse-engineering/static/nova_static.py local/originals/NovaHD xref 'consts\.bin'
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

## Parcial / hipótesis

- `Level_LOAD.cpp` 0x7b5bc: `switch` de 136 tipos de entidad. Identificados por contigüidad, sin confirmar en datos: 26 RedDaemon, 27 Imp, 29 Grunt, 37 MachineGunStatic, 56 ActionWayPoint, 65 Cinematic, 79 Car, 127/130 WaveManager, 128 EnemySpawn. El resto requiere seguir los constructores.
- El campo de archivo que desactiva la interpolación (paso) no está localizado; en tiempo de ejecución es la primera palabra del descriptor del muestreador.
- Las variantes `*Ex` (`CQuaternionEx`, …) se crean en otra fábrica no analizada.

## Pruebas

- `tests/static/test_macho_index.py`, `test_decoders.py`, `test_formats.py`, `test_glitch_ref.py`: 41 pruebas con fixtures sintéticos (Mach-O construido en la prueba, BRES sintético, cifrado de ida y vuelta e implementación independiente de la ruta de palabras).
- `tests/static/test_local_binary.py`: 11 comprobaciones contra la copia local (se omiten si no existe): hash, codificación BL frente a Capstone en todo `__text`, clases RTTI, rutinas y constantes citadas, `switch` de pistas, tabla de reubicación en los 1.271 BDAE, códigos de pista presentes en los datos y descifrado de los 54 `.bin`.
