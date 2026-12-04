# Integración de resultados en el motor (para Claude, ChatGPT y Codex)

Punto único de entrada para que los decodificadores de los hilos BDAE, mapas/materiales, IA/eventos y análisis del ejecutable lleguen al motor sin reescribir el runtime v0.112.

```
IPA autorizado (local/originals) ──► tools/pipeline/run.mjs ──► etapas (decodificadores)
                                                               │
                                      local/converted/<etapa>/manifest.json + pack.bin   (NAP v1)
                                                               │
              engine/nap/contract.mjs (validatePack) ◄─────────┤
              engine/nap/store.mjs   (AssetStore)  ──► toSkin56 / toCharacterModel / toFiend82Tracks
                                                               │
                                       runtime real: skin56*, fiend82*, characterPose112
```

## Formato NAP v1 (`engine/nap/contract.mjs`)

Un manifiesto JSON acompañado de buffers binarios externos. Los buffers viven siempre en `local/` y nunca en Git.

- Cabecera: `format:"nova-asset-pack"`, `version:1`, `source.sha256` (el IPA o archivo original), `generator.tool`.
- `buffers[]`: `{id, uri (relativa), bytes, sha256}`. `AssetStore` verifica tamaño y hash.
- Accesores: `{buffer, type: f32|i32|u32|u16|i16|u8|i8, components, count, byteOffset, byteStride?, normalized?}` o `{inline:[...]}`.
- Cada asset lleva `id`, `kind`, `status: verified|hypothesis|pending` y, salvo si es `verified`, un campo `evidence`. Así se separan los hechos de las hipótesis (AGENTS.md).

| kind | Campos clave | Lo usa |
|---|---|---|
| `skeleton` | `nodes[{name,parent<i,transform[tx,ty,tz,qx,qy,qz,qw,sx,sy,sz]}]`, `convention.quaternion` | skin56Globals |
| `skin` | `skeleton`, `positions`, `counts`, `joints`, `weights`, `boneNodes`, `inverseBind[4x4]`, `bindShape` | skin56Pose |
| `animation` | `skeleton\|null`, `ticksPerSecond`, `tracks[{kind,node\|null,target,channel,keys,components,times,values}]`, `clips` | fiend82Key / characterPose112 |
| `mesh` | `positions`, `normals?`, `uv0?`, `indices u16/u32`, `groups[{material,start,count}]` | renderer |
| `material` | `blend: opaque\|cutout\|alpha\|additive`, `alphaCutoff`, `doubleSided`, `textures{slot:id}` | renderer (hilo de mapas) |
| `texture` | `width`, `height`, `format`, `uri\|buffer` | renderer |
| `map` | `meshes[]`, `collision` (f32×9 por triángulo), `unitScale`, `upAxis`, `spawns` | campaña, Horda, P2P |
| `audio` | `uri\|buffer`, `sampleRate`, `channels` | audio107 |
| `event` | `trigger{type,…}`, `actions[{op,…}]` | campaña (hilo IA/eventos) |
| `ai` | `archetype`, `states[{name}]` | enemigos (hilo IA/eventos) |

Las matrices son row-major con vector columna, igual que `skin56Mul`. `skeleton.convention.quaternion` admite `bdae-conjugate` (nativa, por defecto) o `standard`. `AssetStore` convierte `standard` a la convención nativa, tanto en el reposo como en las pistas de rotación, y rechaza cualquier otra. `AssetStore.open` valida además los valores: índices de joints, sumas de influencias, pesos en [0,1], finitud, índices de malla y nodos no negativos. Las pistas sin vincular usan `node:null` y `target:"Bip01_Head"` hasta que el decodificador de esqueletos aporte los índices.

## Añadir una etapa (otros hilos)

1. Crear `tools/pipeline/stages/<id>.mjs` con `export default {id, needs:[...], async run(ctx){...}}`. `ctx` incluye `ipa`, `ipaSha`, `ipaBytes`, `out`, `dir(id)`, `python`, `repo` y `results`.
2. Si la etapa es un script Python, lanzarlo con `spawnSync(ctx.python, ['-I', script, ...])`, igual que `stages/recover50.mjs`.
3. Escribir el pack con `PackWriter` (`tools/lib/napwriter.mjs`), que rechaza escribir dentro del repo salvo en `local/`. También rechaza un pack que no pase `validatePack`.
4. Registrar la etapa en `STAGES` (`tools/pipeline/run.mjs`) y añadir una prueba sintética en `tests/`.

## Comandos

```
npm test                 # 50 pruebas JS + 6 Python (sintéticas) + guardia de publicación (índice + copia de trabajo)
npm run test:local       # pipeline completo contra local/originals/nova-ipad-1.0.6.ipa (se omite si no está)
npm run pipeline         # genera local/converted/{ipa-inventory,recover50,animations-nap,runtime-smoke}
npm run guard            # bloquea IPA, binarios, base64 incrustado, rutas privadas, secretos
npm run inventory -- <zip transferencia> --md local/inv.md
npm run split-monolith -- split Nova-Arena-v0.112.html local/monolith/v0.112
npm run split-monolith -- coverage local/monolith/v0.112
node tools/analysis/bind-probe.mjs local/<modelo>.skin56.json   # solo si reposo == bind
```

## Resultados verificados (2026-11-29, IPA SHA-256 `8fa64d21…6772`)

| Etapa | Resultado |
|---|---|
| ipa-inventory | 19 paquetes, 3.540 archivos: 1.271 `.bdae`, 523 `.tga`, 447 `.wav`, 967 `.cff`, 21 `.lvl`, 21 `.col`, 46 `.bsprite`. Coincide con STATUS.md |
| recover50 | 283 de 283 archivos de animación verificados, 2.582 pistas, 975 clips, 1.097.698 claves. 6.829 de 6.898 partes triangulares (69 pendientes, no triangulares) |
| animations-nap | Pack válido con 283 animaciones (820 pistas escalares) y 0 advertencias |
| runtime-smoke | 57.246 muestras con `fiend82Key`: 0 no finitas, 0 cuaterniones no unitarios |

Estos resultados prueban buffers y muestreo, no la fidelidad visual. Las pruebas sintéticas tampoco sustituyen a una prueba física en Android.

## Separar el HTML monolítico

`split-monolith` extrae `<script>` y `<style>`. Sustituye los literales grandes (por ejemplo la constante `ASSETS` con los datos) y las URIs `data:` por marcadores. Después compila cada script con `vm.Script` para comprobar la sintaxis y reconstruye el HTML en memoria. Si el SHA-256 no coincide byte a byte, no escribe nada. `coverage` indica qué funciones del HTML ya están en `engine/` de forma idéntica. Con eso se migra por subsistemas sin reiniciar el proyecto.
