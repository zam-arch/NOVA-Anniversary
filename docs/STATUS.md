# Estado de partida — v0.112

## Objetivo
Reconstrucción educativa e independiente de Anniversary. Primero N.O.V.A. 1; colección futura de otras generaciones. Motor propio WebGL 2, objetivos 60/90/120 FPS, HUD personalizable, mando, Horda y P2P hasta cuatro jugadores.

## Base local verificada
- Nova-Arena-v0.105.zip (424799013 bytes), SHA-256 d938bdc088be69a5e0f2df20eb2ecc9aa86f921e7a8a296cf40edd719e103a8f. Contiene herramientas y recursos de referencia; conservar localmente.
- Nova-Arena-v0.112.html (129661658 bytes), SHA-256 eb357459ac8a1b8bc91eaddd6eb556fa5c3d5137f550199dd01abbe8d5981f4e.
- Cadena incremental: v0.105 → v0.106 → v0.107 → v0.108 → v0.110 (acepta v0.108 o v0.109) → v0.111 → v0.112. La v0.109 anterior no contiene un parche autónomo completo.
- Los archivos privados no están publicados aquí.

## Últimos avances locales
- 19 paquetes; 3540 archivos inventariados; 13 escenarios de campaña reconstruidos geométricamente, no misiones completas.
- 523 referencias de texturas decodificadas (508 contenidos únicos). 447 audios decodificados, 430 completos y 17 con discrepancias. Muestras experimentales, no integradas con combate.
- 967 archivos de eventos interpretados; asignación runtime todavía incompleta.
- Primera misión: 34 sectores texturizados, 35 puertas con animación y colisiones experimentales; cinco ascensores, cuatro completan recorrido, quinto se detiene al 99,7 % del descenso.
- Wallpaper acelerado 25 %, preservado desde v0.110. Franco con zoom 8–16x.
- v0.112: cinco enemigos/jefes, siete bancos, 155 clips contando variantes, 271 nodos, 54 piezas, 7696 vértices, 8738 triángulos. 320 pistas vinculadas por hipótesis; 70 no interpretadas. Las 149 animaciones con skinning tienen alertas en al menos una muestra; jefe final requiere unión de piezas rígidas. No integrados en combate.
- QA histórico local v0.112: 4380 comprobaciones reportadas. No equivale a una prueba del juego completo; Chromium usó interfaz aislada y Canvas 2D. Android y P2P físico pendientes.

## Integración y auditoría (2026-11-29, rama feature/integration-harness)
- Inventario: GitHub contiene 6 de los 662 archivos del paquete de transferencia. El núcleo WebGL 2 (`viewer.template.html`/`index.html`) solo existe dentro del HTML monolítico local. Ver `docs/MIGRATION-INVENTORY.md`.
- Nuevo contrato de assets NAP v1, `AssetStore` con adaptadores al runtime, pipeline local con procedencia, separador sin pérdidas del HTML, guardia de publicación y sonda de convención de bind. Ver `docs/INTEGRATION.md` y `docs/AUDIT-v0.112.md`.
- Pipeline sobre el IPA autorizado: 3.540 archivos; 283 de 283 animaciones; 57.246 muestras de `fiend82Key` sin valores no finitos ni cuaterniones no unitarios. 820 pistas escalares siguen sin aplicarse.
## Hilo 1 — BDAE (rama feature/bdae-skeleton-decoder)
- Convención de cuaterniones (conjugado), matrices de bind y pesos certificadas con 4 poses horneadas del IPA; detalle en docs/BDAE-SKELETON.md.
- Tabla completa de códigos de canal; las pistas de un componente se aplican por eje y el canal 9 como ángulo sobre el eje de reposo.
- Causa de deformaciones del IMP, Heavy Daemon, Red Daemon y Spider Boss: pistas escalares no aplicadas en v0.112. La métrica de aristas rojas da falsos positivos.
- Nuevo lector/pose en engine/bdae/bdae.mjs y decodificador de referencia en reverse-engineering/bdae/. Aún no integrado en el HTML.

## Prioridades
1. Resolver convención TRS, matrices de bind, orden de huesos, pistas escalares y deformaciones en BDAE mediante fixtures independientes.
2. Ampliar materiales y mecanismos a las 13 misiones; integrar eventos, IA, combate y audio.
3. Corregir quinto ascensor y validar salida en todos los pisos.
4. Integrar enemigos en campaña y Horda; probar cuatro jugadores y rendimiento Android real.
5. Separar el HTML monolítico en módulos y carga local de recursos; evitar versiones redundantes.

La importación de módulos públicos es parcial. No declarar v0.112 completa o jugable desde este repo mientras falte el motor y sus recursos locales.
