# Inventario de migración v0.112

Generado con `node tools/migration/inventory.mjs <zip de transferencia> --md <salida>` el 2026-11-29 sobre `NOVA-Anniversary-v0.112-Transferencia-Codigo.zip` (SHA-256 `1e87d0763ad0a6d14045f279bffca7da5c4f2ed743dbc9ed6a826f06ea8ee297`). Los 662 archivos del `MANIFEST.json` existen y coinciden en tamaño y SHA-256. El IPA local coincide con `docs/LOCAL-SOURCE.md`.

## Conclusión

- En GitHub hay **6 de 662** archivos del paquete (3 idénticos, 1 derivado, 2 con el mismo nombre pero contenido propio). Faltan 656.
- **El núcleo del motor no está en ninguna parte del paquete.** `build.py` parte de `viewer.template.html` y genera `index.html`; después `upgrade06…59.py` e `integrate59…112.py` aplican reemplazos de texto sobre el HTML. Ni `viewer.template.html` ni `index.html` ni `menu17.html` ni `base109.html` están en el ZIP. El renderer WebGL 2, el bucle principal, la física base y el menú base solo existen dentro de `Nova-Arena-v0.112.html` (129.661.658 bytes, local, no disponible en este entorno).
- Los 93 scripts `runtime` son fragmentos en estilo script clásico (funciones globales con sufijo de versión) que se inyectan en ese HTML. Muchos están superpuestos: `sniper72–75`, `scope90/91/97`, `horde25–32`, `campaign93–108`, `navigation29–40`, `menu17/58/94/96`.
- El código de red (`online/`, 13 archivos) es propio y autónomo: 52 de 53 pruebas pasan fuera del HTML. La que falla necesita `maps68.json`, un dato generado que no está en el paquete.
- 14 archivos tienen alertas de publicación: rutas privadas absolutas y un wallpaper WebP incrustado en `menu94.js`. Hay que revisarlos antes de subirlos.

**Siguiente paso necesario:** ejecutar en la máquina local
`node tools/migration/split-monolith.mjs split Nova-Arena-v0.112.html local/monolith/v0.112` y después `… coverage local/monolith/v0.112`. El separador comprueba la reconstrucción byte a byte antes de escribir y deja los datos en `local/`.

## Tabla

| Categoría | Archivos | En repo (idéntico/derivado) | Con alertas de publicación |
|---|---:|---:|---:|
| build-patch | 111 | 0 | 1 |
| docs | 106 | 1 | 1 |
| meta | 7 | 1 | 0 |
| native | 1 | 0 | 0 |
| online | 13 | 0 | 0 |
| qa | 161 | 0 | 4 |
| qa-browser | 66 | 0 | 0 |
| recovery | 104 | 1 | 7 |
| runtime | 93 | 3 | 1 |

**Presentes en el repo:**

- `base-v0.105/README.md` → `README.md` (same-name-differs)
- `base-v0.105/fiend82.js` → `engine/fiend82.js` (identical)
- `base-v0.105/package.json` → `package.json` (same-name-differs)
- `base-v0.105/recover50.py` → `reverse-engineering/recover50.py` (identical)
- `base-v0.105/skin56-runtime.js` → `engine/skin56-runtime.js` (identical)
- `updates/v0.112/characters112.js` → `engine/character-pose112.js` (derived)

**Entradas de compilación referenciadas que no están en el paquete:** `base109.html`, `index.html`, `menu17.html`, `sample-doors.js`, `viewer.template.html`

**Archivos con alertas de publicación:**

- `base-v0.105/README-v0.96.md`: private-path
- `base-v0.105/build96.py`: private-path
- `base-v0.105/menu94.js`: embedded-base64, data-uri
- `base-v0.105/qa105-batch.py`: private-path
- `base-v0.105/qa60-props.py`: private-path
- `base-v0.105/recover100.py`: private-path
- `base-v0.105/recover101.py`: private-path
- `base-v0.105/recover104.py`: private-path
- `base-v0.105/recover105.py`: private-path
- `base-v0.105/recover93.py`: private-path
- `base-v0.105/recover98.py`: private-path
- `base-v0.105/recover99.py`: private-path
- `updates/v0.111/probe.cjs`: private-path
- `updates/v0.111/qa111.cjs`: private-path
