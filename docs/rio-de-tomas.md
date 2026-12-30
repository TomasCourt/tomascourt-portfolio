# El río de Tomás

[Recorrido interactivo de 64 vistas](recorrido/index.html) · [Pruebas y rendimiento](river-qa.md) · [Fuentes del contenido](content-sources.md)

## Qué queremos que recuerde un visitante

Tomás construye productos desde la conversación inicial hasta su operación. El río cuenta cómo llegó a hacerlo. Nace en los Andes, atraviesa ocho capítulos y desemboca en el Pacífico. Cada parada debe explicar una decisión, mostrar una pieza de trabajo o revelar algo personal. La navegación rápida debe permitir encontrar un caso, entender el aporte de Tomás y escribirle en menos de un minuto.

El río es la identidad del sitio. Conservar su recorrido, los textos en ambos idiomas y la progresión de la luz. La geografía chilena da contexto a una historia personal. Buscar naturaleza estilizada, siluetas legibles y materiales coherentes. Usar la profundidad atmosférica de Firewatch, la escala de Jusant y el detalle artesanal de A Short Hike como referencias de dirección artística, con recursos propios.

## Qué contiene esta rama

- El relato, las fotos, los enlaces y el CV viven en HTML. La cámara acompaña el desplazamiento. El índice ofrece los ocho capítulos, lectura sin 3D, sonido opcional y vista de paisaje. El audio se sintetiza al activarlo y se suspende durante los pitches y al ocultar la página.
- Hay dos portadas WebP, una por orientación, y cuatro vistas fijas del río (`still-*.webp`) para quien pide menos movimiento, ahorra datos o no tiene GPU. En ese caso no se descarga nada de 3D hasta pulsar «Ver el río en 3D», y la elección se recuerda (`river-3d`). La escena prepara primero la zona de entrada. Un worker genera tramos de terreno y vegetación. Si falla o el visitante salta de capítulo, el hilo principal puede completar el trabajo, un tramo por cuadro. Antes de levantar la portada se compilan todos los shaders y se suben todos los búferes (`warmUp` en `main.ts`).
- El agua combina normales en movimiento, espuma, estela, rompientes y oleaje. Los perfiles superiores añaden reflejos selectivos de objetos y sombras locales. El resplandor nocturno se activa según la luz y las capacidades del equipo. El mar abierto se funde con el color del cielo en el horizonte (`SKYLINE` en `sky.ts`), y el sol y la luna iluminan el agua por separado.
- Todo lo sembrado son catorce modelos hechos por reglas en Blender (`blender/assets/`): araucaria, pino, álamo, peumo, quillay, matorral, chagual, coirón, junco, tres rocas, tronco, muro de muelle, risco y el roquerío del faro. El follaje es geometría sólida y el color va en los vértices, sin hojas transparentes ni atlas de vegetación. Cada árbol tiene dos variantes y cuatro niveles de detalle; al sembrar, `deal` (`vegetation.ts`) reparte las variantes, pone la mitad en espejo y varía la proporción. Las construcciones salen del motor C++ y cada pieza lleva el material de que está hecha (`Craft`: madera, estuco, piedra, teja).
- Hay cuatro niveles de calidad. El nivel fija la resolución interna, las sombras y el detalle. Baja tras dos ventanas lentas de casi un segundo, sube solo en reposo y con holgura comprobada, y deja de intentar un nivel que falló dos veces (`quality.ts`). El último nivel estable se recuerda por equipo en `localStorage` (`river-quality-v5`). En la primera visita, `probe` dibuja hasta 30 cuadros bajo la portada y elige el nivel midiendo la GPU. En reposo se dibuja uno de cada N refrescos de la pantalla, entre 25 y 37 fps. Con movimiento reducido se dibuja bajo demanda. Los tramos lejanos se ocultan y conservan sus búferes (19 MB en total); los videos sí se liberan al alejarse.

## Cómo ejecutarlo y revisarlo

Desde la raíz del repositorio, usar Node 24 LTS y npm. El Astro fijado en el lockfile exige Node 22.23.4 o superior. Node 22.14.0 falla. No hacen falta credenciales de servicios externos para estas pruebas.

```sh
node --version
npm ci
npm run test:river
npm run dev
```

Abrir la dirección que imprima Astro, normalmente http://localhost:4321/. Detener el servidor con Ctrl+C antes de probar la compilación de producción.

```sh
npm run build
npm run preview
```

| Ruta o acción | Comportamiento esperado |
| --- | --- |
| `/` y `/en/` | Español e inglés. Cambiar de idioma en mitad del trayecto debe conservar la sección más próxima. |
| `/#job-yom`, `/#project-hope`, `/#contacto` | Acceso directo a una tarjeta. Probar recarga y vuelta al inicio. |
| `/?view=read` | Lectura sin iniciar Three.js. Verificar CV, enlaces, fotos y reproducción de video. |
| Menú → Solo paisaje | Oculta el relato. Escape o Volver al relato lo restauran. |
| Menú → Sonido del río | Arranca solo por acción del visitante. Probar silencio durante el video y reanudación al cerrarlo. |
| `/?riverStats` | Panel local y JSON en `document.querySelector('#scene').dataset.stats`. Las duraciones se expresan en ms. |
| `/?riverTier=0` a `3` | Fija un nivel de calidad y salta las vistas fijas. |
| `/?riverStats&riverTour` | Ida y vuelta en 60 segundos. Esperar el resumen final. La interacción cancela el recorrido y el movimiento reducido lo desactiva. |

Para revisar la auditoría original, abrir **docs/recorrido/index.html** directamente en el navegador después de clonar la rama. GitHub muestra el código del HTML. El archivo lleva las imágenes incrustadas y funciona sin servidor. Usar el selector de parada, las flechas o el deslizador. El aro marca la proyección del punto de interés. El rojo indica que el centro queda fuera. Esta referencia es estática y queda fuera de la publicación de Astro.

## Dónde cambiar cada cosa

| Archivo | Responsabilidad |
| --- | --- |
| `src/content/site.ts` | Perfil, contenido ES/EN, experiencia, proyectos visibles, pitches y medios. Mantener identificadores estables y revisar las dos traducciones. |
| `src/components/Portfolio.astro`, `src/styles/global.css` | Marcado, orden, enlaces profundos, tarjetas, índice y adaptación al ancho disponible. |
| `src/scripts/app.ts`, `riverAudio.ts` | Interpolación entre desplazamiento y posición, Lenis, diálogos, navegación, sonido y recorrido de diagnóstico. |
| `src/scene/layout.ts`, `river.ts` | Metros a lo largo del cauce, orillas, anchos, alturas y zonas reservadas. La coordenada s avanza de 0 a 2930. |
| `src/scene/camera.ts`, `landmarks.ts` | Encuadres, puntos de interés, objetos interactivos y videos. |
| `src/scene/main.ts`, `frameClock.ts`, `quality.ts` | Renderizado, ritmo de cuadros, nivel de calidad, ciclo de vida y liberación de recursos. |
| `src/scene/assets.ts`, `scripts/asset-hashes.mjs` | Descarga de atlas y Wasm. La compilación agrega a cada dirección el hash del archivo (`?v=`), y `vercel.json` guarda esas respuestas por un año. |
| `src/scripts/fold.js` | Pliega los detalles en pantallas angostas. Va incrustado en el HTML para correr antes del primer pintado. |
| `flora.ts` en `src/scene/` | Dibuja todo lo sembrado: poses en una textura, celdas de 24 m, nivel de detalle por altura en píxeles y pasada de sombra propia. |
| `noise.ts`, `post.ts` en `src/scene/` | Ruido horneado una vez en la GPU, y una sola pasada final con resplandor, color y grano. |
| `nature.ts`, `vegetation.ts` en `src/scene/` | Lee `river-nature.bin` y `river-headland.bin`, define los materiales de plantas y piedras, y dice qué especie va en cada nivel de detalle. |
| `blender/assets/` | `kit.py` (herramientas), `plants.py`, `stones.py`, `nature.py` (reparto, presupuestos y exportación) y `water.py` (ondas del agua). |
| `device.ts`, `src/scripts/stills.ts` en `src/` | Qué equipo es, cuándo se prefieren las vistas fijas y cuál toca en cada capítulo. |
| `look.ts`, `ibl.ts` en `src/scene/` | Curva de color final y luz ambiental por capítulo. |
| `terrain.ts`, `terrain.worker.ts`, `vegetation.ts`, `wasmAssets.ts` en `src/scene/` | Mallas de terreno, dispersión ribereña, transferencia de atributos y puente con `public/wasm/river_assets.wasm`. |
| `cpp/include/*.hpp`, `cpp/src/*.cpp`, `scripts/build-cpp.mjs` | Motor geométrico C++20 compilado a WebAssembly (`wasm32-wasi`): matemática exacta del río, botánica, arquitectura vernácula paramétrica, normales por ángulo de pliegue y oclusión ambiental (AO). |
| `water.ts`, `sky.ts`, `atmosphere.ts`, `glow.ts`, `particles.ts` en `src/scene/` | Materiales, luz, clima, partículas y evolución de la hora del día. |

Al añadir una parada, revisar el orden en el contenido y el anclaje `data-s` en HTML. Comprobar su posición y orilla en layout, el punto de interés y la zona de exclusión en landmarks, y el encuadre en los dos idiomas. La lista de proyectos distribuye los faroles según el total visible. Repetir las pruebas al cambiar el número de entradas. Si cambia un atributo del terreno, actualizar productor, transferencia, reconstrucción en main y comparación en el test.

### Reproducir los modelos

El sitio consume archivos ya empaquetados. Para editar un modelo, cambiar su regla en `blender/assets/` y ejecutar desde la raíz. Las semillas son fijas: dos corridas dan el mismo archivo. `nature.py` falla si un modelo pasa su presupuesto de triángulos (`CAST`). Con una ruta al final, además hace una lámina.

```sh
blender --background --python blender/assets/nature.py -- /tmp/modelos.png   # river-nature.bin y river-headland.bin
blender --background --python blender/assets/water.py                        # river-water.webp
node scripts/small-atlases.mjs                                               # copias a media resolución de los atlas
npm run build:cpp                                                            # construcciones, terreno y siembra
npm run test:river
```

El roquerío del faro se modela sobre el terreno exacto del sitio. Si cambia el relieve entre `s` 2650 y 2850, correr antes `node scripts/headland.mjs`, que escribe `blender/assets/headland.json`.

![Araucaria, pino, álamo, peumo y quillay en sus dos primeros niveles de detalle; abajo, rocas, riscos, tronco, matorral, chagual, coirón y junco](recorrido/Modelos.jpg)

Los atlas en `public/media/` se leen por cuadrantes, fila superior primero. En `river-ground.jpg` van pradera, granito, grava y suelo de bosque. En `river-craft.webp`, tablones de muelle, revestimiento de cabaña, mampostería y lino. Las portadas, las vistas fijas y `og.jpg` son capturas del propio río: hay que rehacerlas si cambia el encuadre o la luz.

## Auditoría del 14 de diciembre de 2026

Se revisaron 31 anclas de contenido y el final en dos formatos. Se proyectó la cámara del proyecto en reposo, con perspectiva 16∶9 y 390 × 844. Los renders auxiliares usan geometría del proyecto e iluminación aproximada. Omiten tarjetas, rótulos, reproducción de video y parte del posprocesamiento. Un cartel sin texto en estas láminas no demuestra un fallo del sitio. El navegador integrado no conectó al servidor local. Queda por confirmar el comportamiento con la interfaz y en movimiento.

![Nacimiento, quebradas y muelles en escritorio](recorrido/tour0.jpg)
![Corriente, proyectos, cine y costa en escritorio](recorrido/tour1.jpg)
![Las 32 posiciones en formato vertical](recorrido/tour2.jpg)

### Proyección tras los ajustes de cámara (14 de diciembre de 2026)

Tras ajustar la atracción hacia los puntos de interés en orientación vertical (`src/scene/camera.ts`) y acotar el radio de los faroles (`src/scene/landmarks.ts`), las 17 paradas principales quedan centradas dentro del cuadro en `390 × 844` (entre 41 % y 66 % horizontal, y entre 18 % y 45 % vertical), sin afectar el encuadre lateral de escritorio (`16∶9`):

| Parada | s aprox. | Escritorio | Móvil |
| --- | ---: | ---: | ---: |
| TRES60 | 705 | 64 % | 57 % |
| Tecton | 880 | 34 % | 42 % |
| CSIRO | 1055 | 66 % | 58 % |
| Didáctate, trabajo | 1235 | 32 % | 41 % |
| Consultoría | 1400 | 56 % | 53 % |
| YOM | 1565 | 29 % | 41 % |
| Loop | 1940 | 58 % | 54 % |
| Loomwool | 1996 | 41 % | 45 % |
| Un Pituto | 2051 | 60 % | 55 % |
| Didáctate, producto | 2107 | 39 % | 45 % |
| NowInvest | 2163 | 61 % | 55 % |
| Hope | 2219 | 40 % | 45 % |
| The Right Life | 2274 | 61 % | 55 % |
| Lontra | 2330 | 39 % | 45 % |
| Cine Loomwool | 2475 | 33 % | 44 % |
| Cine Un Pituto | 2570 | 67 % | 56 % |
| Faro | 2790 | 83 % | 66 % |

`npm run test:river` verifica estas proyecciones para **todas** las paradas (hitos, experiencias, proyectos, pitches y faro) en `360×800`, `390×844`, `430×932`, `16∶9` y `2.3`.

### Qué conservar y qué desarrollar por capítulo

Las siguientes propuestas son trabajo futuro. El orden y el relato originales se conservan.

| Capítulo | Aprendizaje y propuesta |
| --- | --- |
| 01 · Nacimiento | La luz entre las cumbres guía la mirada. Mostrar el origen del agua con dos hilos de deshielo, roca húmeda, acumulación de nieve, niebla entre planos y un vuelo de cóndor más expresivo. |
| 02 · Quebradas | Evitar cortes rectos en los saltos. Añadir raíces, edades de árboles, corteza, musgo, espuma localizada y pequeñas playas. Relacionar el dibujo, el kiosco y TECHO con objetos discretos en la ribera. |
| 03 · Muelles | El puente de Consultoría se reconoce sin leer. Diferenciar también TRES60 con instalaciones industriales, Tecton con una obra, CSIRO con sensores de cuencas, Didáctate con un campus y YOM con reparto. Modelar apoyos, amarres, caminos, ventanas y desgaste a escala. |
| 04 · Corriente | Mantener el descanso visual. Asociar cada principio a una decisión real y a un detalle del cauce, como una bifurcación o una reparación. Plegar la lista de tecnologías. |
| 05 · Faroles | La luz del atardecer funciona. Variar la aproximación y dar a cada farol un objeto reconocible. Cuatro proyectos carecen de imagen en la tarjeta. Reutilizar material real antes de encargar ilustraciones. |
| 06 · Cine | Reencuadrar ambos lienzos. Trabajar la estructura, el proyector, las bancas, el haz y el reflejo del video. Ofrecer acceso desde la tarjeta de cada proyecto, con retorno al punto de partida. |
| 07 · Mar adentro | Vincular las fotos de navegación con el velero de Hope. Añadir aparejos, velas deformables, escora, estela y gaviotas. Conservar una pausa antes del faro. |
| 08 · Desembocadura | Conservar el espacio que deja la linterna sobre el contacto. Tallar el acantilado, añadir rompientes y detalle al faro. Priorizar el correo y ofrecer regreso a proyectos o al nacimiento. |

**Los ocho faroles.** Probar un libro para Loop, un telar para Loomwool, herramientas para Un Pituto, un libro conectado para Didáctate, un gráfico para NowInvest, un velero para Hope, un portal para The Right Life y una nutria para Lontra. Mantener el farol como elemento común. Distinguir concepto, prototipo, beta y producto disponible. Usar ejemplos ficticios cuando haya datos privados.

**Evidencia profesional.** El piloto de YOM aparece en las viñetas plegadas de móvil. Hacer visibles la reducción de 40 % en distancia entre paradas y el aumento de 55 % en venta diaria, manteniendo la referencia al piloto y al grupo de 52 vendedores de control. Son cifras declaradas en el contenido del portafolio. Evitar extrapolarlas. Separar la experiencia como CTO de Didáctate de la demostración del producto.

## Avance de los siete sprints

Los siete frentes planificados quedaron implementados en la rama `codex/river-visual-audit`:

| Orden | Alcance | Estado y comprobación |
| --- | --- | --- |
| 1 | Cámara, navegación, jerarquía y lectura | **Implementado.** Encuadre vertical validado entre 41 % y 66 % en todas las paradas; primera viñeta de YOM visible sin desplegar en móvil; tecnologías plegables en «Cómo trabajo»; botón directo de pitch en `Loomwool` y `Un Pituto`; lightbox de galerías con teclado y retorno de foco; enlaces rápidos en `#contacto`. |
| 2 | Arquitectura, impostores botánicos y dirección de arte | **Implementado.** `scripts/props.py` (Blender 5.2.1) genera 24 modelos: viviendas vernáculas (`house_valley`, `house_cabin`, `house_cottage`), estaciones autocontenidas sin colisión (`station_*`), muelle con escollera/bolardos y letreros a escala humana con cubierta de madera; `scripts/render_silhouettes.py` genera impostores botánicos cruzados (`river-silhouettes.webp`), cielo de amanecer sin bandas verticales, cascadas flanqueadas y acantilado de granito esculpido en el faro. |
| 3 | Relieve y vegetación | **Implementado.** Hilos de deshielo y bruma en el nacimiento, raíces y rocas ancladas según pendiente, recarga limpia de tramos al volver río arriba (`0 → 2930 → 0`). |
| 4 | Agua y costa | **Implementado.** Doble rompiente en la desembocadura, estela y espuma de caídas diferenciadas por bioma. |
| 5 | Proyectos y cine | **Implementado.** Ocho emblemas únicos sobre las balsas de los faroles, proyector de cine de doble carrete y lightbox accesible en tarjetas con galería/imagen. |
| 6 | Luz, ambiente y fauna | **Implementado.** Cóndor esculpido en cordillera, velero detallado con aparejo/velas/estela y gaviotas instanciadas en la costa; audio estéreo modulado por bioma (vertiente, cascadas, corriente y oleaje). |
| 7 | Optimización y validación | **Implementado.** División de paquetes (`three-vendor` ~580 kB, `scene-packs` ~348 kB, `main` ~80 kB), atlas WebP/JPEG optimizados, `tsc --noEmit` limpio (`src/env.d.ts`) y verificación visual/métricas en `1440×900`, `768×1024`, `390×844` y `?view=read`. |

## Rama experimental C++20 / WebAssembly (`exp/cpp-wasm-assets`)

Para probar una metodología nativa tipo `.werkkzeug` / `manifold-3d` / `cesium-native` sin instalar herramientas C++ en Vercel, esta rama compila los generadores procedurales en C++20 mediante Zig `0.14.0` (`npm run build:cpp`) hacia dos salidas:

- `public/wasm/river_assets.wasm` (`144.777` bytes crudos / `57.413` bytes = **56,1 KB gzip**), versionado en el repositorio para que `astro build` funcione en `< 1 s`.
- `.cache/river_assets_test.exe`, binario nativo de pruebas (`cpp/tests/test_native.cpp`) que valida normales unitarias, orientación saliente, zócalos en pendiente y buffers finitos.

### Comparativa A/B medida (`codex/river-visual-audit` vs. `exp/cpp-wasm-assets`)

| Métrica medida | Base Blender + JS (`codex/river-visual-audit`) | Motor C++20 + Wasm (`exp/cpp-wasm-assets`) |
| --- | --- | --- |
| Paquete de activos geométricos | `scene-packs` JS `~348 KB` crudos (`treePack.ts` + `propPack.ts`) | **Eliminado** (`0 KB` JS) → `river_assets.wasm` **`56,1 KB` gzip** (`141,4 KB` crudo) |
| Modelo arquitectónico y normales | Mallas horneadas desindexadas con `flatShading: true` | **Normales por pliegue (38°)**, caché de vértices, **retranqueo de ventanas** y **AO de 4 rayos por vértice** |
| Viviendas en aldeas | 3 prototipos fijos sobre plataforma | **Paramétricas por semilla + pendiente del terreno** (zócalo adaptable y detalles variables) |
| Paridad altimétrica río/terreno | TypeScript (`src/scene/river.ts`) | **C++ `double` verificado (`< 1e-4 m`)** en 200 muestras (`npm run test:river`) |
| Telemetría escritorio (`1440×900`) | `#top`: `35` calls, `~345k` tri; `#job-tecton`: `80` calls, `666k` tri | `#top`: `37` calls, `377k` tri, `144 fps` (`p95 7 ms`); `#job-tecton`: `80` calls, `705k` tri; `3D 1053 ms`; `0` errores |
| Telemetría móvil (`390×844`, `#job-didactate`) | `47` calls, `502k` tri, `DPR 1.0`, `0 px` overflow | `46` calls, `524k` tri, `DPR 1.0`, `25 fps`, `3D 1762 ms`, `0 px` overflow, `0` errores |

## Rama de fotorrealismo PBR (`feat/photoreal-fab-pbr`)

> Histórico. La fase 3 reemplazó los escaneos, las siluetas y las hojas de esta rama; `scanPack.ts`, `bake_fab_scans.py`, `river-scans*`, `river-leaves.webp` y `river-silhouettes.webp` ya no existen.

Sobre `exp/cpp-wasm-assets`, esta rama sustituye los mapas planos y mallas simples por materiales PBR de Quixel Megascans, iluminación basada en imagen (IBL), posprocesamiento fílmico y botánica patagónica en Cycles, validados en cuatro ciclos de auditoría visual (**Neon Critic + Council**: **`4,3 → 6,1 → 8,5 → 8,9 / 10` global**, **`8,93 / 10`** promedio por capítulo):

- **Botánica Valdiviana y escaneos (`vegetation.ts`, `scanPack.ts`, `scripts/bake_fab_scans.py`, `scripts/build_pbr_atlases.py`)**: eliminada inversión de normales `DoubleSide`, `alphaToCoverage: false` en RT no-MSAA, dilatación RGB de 18 pasadas sin sangrado oscuro, AO `0,62–1,0`, `SILHOUETTES` corregido 1:1 (`poplar`/`leafy`), estrella radial de 4 planos sin discos horizontales, `envMapIntensity 0,20` y especular `* 0,06`, SSS esmeralda-dorado regulado por elevación solar (sin árboles blancos al atardecer), `fans.castShadow = false` en copas alpha-tested (conservando sombra en troncos) y rango 3D cercano (`splitNear [45, 72, 105, 140]`). Activos: `river-scans.bin` (`341.170` B, 22 mallas), `river-scans.webp` (`572.014` B), `river-scans-pbr.webp` (`399.202` B), `river-leaves.webp` (`146.550` B), `river-silhouettes.webp` (`85.578` B).
- **Terreno PBR y agua glacial (`terrain.ts`, `water.ts`)**: terreno (`river-ground.jpg` `435.934` B + `river-ground-pbr.webp` `314.372` B) con detalle triplanar reforzado en acantilados (`wn.y < 0,80`), estratos sedimentarios, musgo y cárcavas oscurecidas; agua en 3 marcos rotados asimétricos con micro-warp mínimo (`<= 0,18`, sin anillos marmolados), ondas capilares líquidas (`0,11`/`0,14`/`0,07` amortiguadas al ocaso), absorción Beer-Lambert, reflexión analítica con silueta de ribera y resplandor cálido/faroles sin pop en `tier <= 2`, y espuma en el nacimiento.
- **Cielo, atmósfera, VFX y placas (`sky.ts`, `atmosphere.ts`, `ibl.ts`, `particles.ts`, `glow.ts`, `textures.ts`)**: 3 capas suaves de cordillera andina con oclusión solar, rayos crepusculares en `#top`/`#pitches`, `night` estrictamente monótona (`0 → 1`) con crossfade continuo C1 `sunBlend = smoothstep(-3,0, 5,5, elev)` (`max lightDir step = 1,74°/5 m`, sin parpadeo al atardecer), `PRESET_S` ampliado a 8 puntos para PMREM suave, luna cobalto en `#contacto` (`Crush<10: 12,46% → 6,01%`), niebla ribereña acotada (`<= 0,18` forward-scatter), bandada de 3 aves, luciérnagas y placas de cedro oscuro grabadas con remaches y latón.
- **Arquitectura, costa y dispersión en C++/Wasm (`world_math.cpp`, `landmarks.cpp`, `landmarks.ts`, `river_assets.wasm` `170.854` B)**: columnas exteriores más finas y suavizado Nyquist en `#top`, anfiteatro de manantial con 15 rocas musgosas y cascada suave, estratos de basalto y falda rocosa sumergida en `#contacto`, regla de soledad para árboles altos (`above > 26 m`), bargeboards/contraventanas/caballetes/jardineras, botes meciendo, faroles `1,5×` en `#proyectos`, cine al aire libre ajustado a proporción real con haz FBM ámbar y halo radial exponencial en el faro.
- **Rendimiento, posproceso y UX multidispositivo (`main.ts`, `frameClock.ts`, `camera.ts`, `global.css`)**: `AgXToneMapping`, `UnrealBloomPass` a **media resolución** (`4×` menor fillrate), cero reasignaciones de RT al iniciar/detener scroll (`inMotion` fijo en `1,0`), reflexión planar desactivada en `tier <= 2` (sin tirones de 7 Hz), `PCFSoftShadowMap` (`±54 m`, fundido suave de `shadow.intensity`, redibujo solo al mover `> 10 m` sin temporizador periódico), `FilmicGradeShader` con proxy perceptual sRGB, `DPR 1,0` nativo, encuadre vertical sin colisión en tablet/móvil y **`0` objetivos táctiles `< 44×44 px`**.

### Scorecard Antes → Después (`scripts/eval_visuals.mjs` + Neon Critic)

| Dimensión / Parada | Baseline | Rev 3.1 | Rev 3.2 Final |
| --- | ---: | ---: | ---: |
| **Nota global Awwwards (Neon Critic)** | **`4,3 / 10`** | `8,5 / 10` | **`8,9 / 10`** |
| Árboles y follaje / Terreno y acantilados | `3,4` / `3,8` | `7,8` / `8,3` | **`8,7` / `8,4`** |
| Agua y reflejos / Arquitectura y hitos | `4,1` / `3,9` | `8,0` / `8,1` | **`9,0` / `8,3`** |
| Luz y atmósfera / Mundo vivo | `4,5` / `3,5` | `8,6` / `7,9` | **`9,0` / `8,2`** |
| Tipografía, HUD, tablet y móvil | `6,2` | `9,3` | **`9,4`** |
| `#top` · `#job-tecton` · `#job-didactate` | `4,8` · `3,6` · `3,5` | `7,9` · `8,4` · `8,7` | **`8,5` · `8,8` · `9,0`** |
| `#proyectos` · `#pitches` · `#contacto` | `5,2` · `3,8` · `5,5` | `8,9` · `8,6` · `8,9` | **`9,3` · `9,0` · `9,0`** |
| Escritorio `1440×900` (`rafFps`, `calls`, `DPR`) | `Q1 / 0,80`, `33–87`, `0` err | `57–75`, `37–89` | `Q1 / 1,00`, **`61–79 fps`**, **`35–87` calls**, `0` err |
| Tablet `768×1024` / Móvil `375×812` (`rafFps`) | `84–94` / `144` (`4` `<44px`) | `62–89` / `119–133` | **`71–85` / `133–142 fps`** (`0` `<44px`, `0 px` ovf) |

## Fase 1 de optimización (diciembre de 2026)

Medido en la compilación de producción con Chrome y render por software (SwiftShader), así que los tiempos de CPU sirven para comparar y no hay cifras de FPS. Recorrido completo de ida y vuelta, 1.800 cuadros por sentido, a `1440×900`.

| | Antes | Después |
| --- | ---: | ---: |
| Shaders compilados durante el recorrido (ida / vuelta) | `28` / `3` | **`0` / `0`** |
| Cuadro más lento de CPU, ida | `105–191 ms` | **`16–29 ms`** |
| Cuadro más lento de CPU, vuelta | `45–51 ms` | **`9–24 ms`** |
| Giro máximo de la cámara en un cuadro, a `1.500 px/s` | `109°` | **`4,2°`** |
| CLS en la peor entrada directa (escritorio / móvil) | `0,343` / `0,22` | **`0,001` / `0,004`** |

Para que siga en cero, un material nuevo tiene que existir antes de `warmUp`, con sus mapas ya asignados (agregar o quitar un mapa cambia el shader) y con `customProgramCacheKey` propio si usa `onBeforeCompile`. Las luces no deben cambiar `castShadow` en marcha.

Falta medir FPS en equipos reales con `/?riverStats&riverTour`.

## Fase 2 de optimización (diciembre de 2026)

Mismo método y mismas condiciones. «Antes» es la fase 1; el costo por cuadro se compara con `8ef8b17`, dibujando de verdad por software.

| | Antes | Después |
| --- | ---: | ---: |
| Triángulos en la parada más pesada (Tecton) | `2.117.000` | **`374.000`** |
| Triángulos por cuadro en el recorrido, mediana | `1.750.000` | **`286.000`** |
| Lo mismo en móvil | `615.000` | **`74.000`** |
| Triángulos por pasada de sombra, mediana | `700.000` | **`41.000`** |
| Búferes subidos en la bajada | `212 MB` | **`50 MB`** |
| Mayor subida de búferes en un cuadro, al volver | `741 KB` | **`36 KB`** |
| Tiempo de dibujar un cuadro, `#top` / Tecton / Hope / contacto | `2,18` / `2,29` / `1,61` / `1,17 s` | **`1,27` / `1,31` / `0,87` / `0,54 s`** |

`npm run test:river` cuenta los triángulos en vista a lo largo de todo el río y falla sobre `450.000` en escritorio o `150.000` en móvil. 

- Para sembrar una especie nueva: agregarla en `FLORA_KEYS` y `HEIGHT` (`flora.ts`) y describir sus niveles en `forestSpecies` (`vegetation.ts`).
- El terreno sigue siendo lo más caro de la escena. Cada lectura de textura que se agregue a `evalGround` se paga en casi toda la pantalla.
- El orden de dibujo importa: plantas y casas, agua profunda, terreno, orillas y al final el cielo.

## Fases 3, 4 y 5 de optimización (diciembre de 2026)

Mismo método. «Antes» es `8ef8b17`, el punto de partida.

| | Antes | Después |
| --- | ---: | ---: |
| Descarga hasta el primer cuadro 3D, escritorio / móvil | `3.192` / `3.103 KB` | **`1.236` / `1.177 KB`** |
| Triángulos en la vista más pesada, escritorio / móvil | `2.117.000` / sin medir | **`376.000` / `85.000`** |
| Tiempo de dibujar un cuadro sin antialias, `#top` / Tecton / Hope / contacto | `2,17` / `2,35` / `1,68` / `1,16 s` | **`1,03` / `0,87` / `0,61` / `0,44 s`** |
| Lo mismo en móvil, `#top` / Tecton / contacto | `0,67` / `0,61` / `0,84 s` | **`0,37` / `0,30` / `0,37 s`** |
| Texturas en la GPU, escritorio | `121 MB` | **`90 MB`** |
| Construir los hitos al arrancar | `890 ms` | **`370 ms`** |
| CLS, escritorio / móvil | `0,343` / `0,22` | **`0,001` / `0,004`** |
| Shaders compilados durante el recorrido | `28` | **`0`** |

El antialias (2 muestras en el nivel 2, 4 en el 3) se paga aparte. Por software devuelve el cuadro al tiempo de partida; en una GPU real cuesta mucho menos, y falta medirlo.

**Fase 3.** Catorce modelos nuevos reemplazan los escaneos, las siluetas y las hojas. En 99 % de los casos hay cinco siluetas o más entre un árbol y sus nueve vecinos. La torre del faro es una sola pieza torneada con franjas rectas y su roquerío, una sola malla. Cada pieza de las construcciones sabe de qué material es.

**Fase 4.** Cada capítulo tiene su luz (`KEYS` en `atmosphere.ts`). El agua usa ondas de un Ocean Modifier de Blender, la orilla tiene franja húmeda y espuma, y el terreno sabe su altura sobre el agua (`aBiome.w`). En pantallas anchas la portada gira 13° (`ASIDE` en `camera.ts`) para que la luz y las cascadas queden junto al nombre.

**Fase 5.** Los teléfonos dibujan a 1,5 de densidad como máximo en el nivel medio, sin desenfoque en las tarjetas. El nivel inicial se elige midiendo. La escena abre con atlas a media resolución; en computador los completos entran después, en franjas de 256 KB por cuadro (`sharpen` en `assets.ts`). El roquerío del faro llega cuando el viaje ya empezó.

**Mapa de horizonte: evaluado y descartado.** Con la altura real del sol (7° a 16° de día), el valle encajonado deja entre 38 % y 75 % del suelo cercano en sombra en los cinco capítulos diurnos medidos. Oscurece justo lo que la tabla de luz pide aclarar, y suma una lectura de textura al terreno, que es lo más caro de la escena.

Contraste de los textos sobre la escena: al menos `4,5:1` en siete capítulos y tres tamaños de pantalla.

## Medición en GPU real (23 de diciembre de 2026)

Compilación de producción en un portátil con dos GPU, Chromium a `1440×900`, bajando el río completo en 12 segundos y con la caché de shaders vacía. «Antes» es el sitio publicado hasta ese día.

| | Antes | Después |
| --- | ---: | ---: |
| FPS promedio, AMD Radeon integrada | `36` | **`44`** |
| FPS promedio, RTX 3050 Laptop | `87` | `82` |
| Hasta el primer cuadro 3D en la primera visita, AMD / RTX | `6,0` / `6,4 s` | `10,0` / `10,0 s` |

Es una corrida por equipo, así que sirve como orden de magnitud. Faltan un iPhone y un Android físicos.

## Arranque (30 de diciembre de 2026)

La página muestra una pantalla de carga desde la primera pintura hasta el primer cuadro del río. Tiempo hasta ese cuadro, con el navegador ya abierto y shaders que el controlador nunca vio, alternando versión anterior y nueva en el mismo portátil. Mediana de 4 rondas en escritorio y 7 en móvil.

| | Antes | Después |
| --- | ---: | ---: |
| AMD Radeon integrada, `1440×900` | `4,5 s` | **`3,1 s`** |
| RTX 3050 Laptop, `1440×900` | `3,3 s` | **`2,5 s`** |
| Móvil simulado, `390×844`, 4G (9 Mbps, 150 ms) y CPU 4 veces más lenta | `6,0 s` | **`4,4 s`** |

- Un solo contexto WebGL. `device()` abría otro solo para preguntar el nombre de la GPU.
- Los archivos de la vista inicial y los dos scripts de la escena se piden desde el `<head>`. `scripts/scene-scripts.mjs` escribe ahí los nombres de los scripts al terminar la compilación.
- La GPU compila los shaders mientras se construyen los hitos, y los del posproceso van en la misma tanda. Lo que se agregue a la escena antes de `compile()` tiene que estar en su estado final: otra luz u otra sombra es otro shader.
- De los ocho cielos de `ibl.ts` solo se hace el de la vista inicial. Los demás salen de a uno por cuadro con el río andando.
- Lo que más pesa ahora en un teléfono es construir los hitos, sobre todo el sombreado de las casas en C++ (`finalize`).

## Evidencia y límites

- Astro `7.4.14` y Three.js `0.187.0`. El Wasm versionado se compiló con Zig `0.17.1`; las cifras de la rama experimental son de Zig `0.14.0`.
- `npm run build:cpp` + `npm run test:river` verifican el binario nativo en C++, la paridad altimétrica C++↔TS (`< 1e-4 m`), `FrameClock`, el controlador de calidad, el giro de la cámara, las tandas transferidas en `low`/`high`, los niveles de detalle de cada especie y el máximo de triángulos en vista, `24` familias de props en C++ + variaciones con semilla y encuadre de todas las paradas en `360×800`, `390×844`, `430×932`, `16∶9` y `2.3`.
- En compilación de producción vista en navegador (`1440×900`, `768×1024`, `390×844` y `?view=read`): `0` errores JS/WebGL, `0 px` de desborde horizontal, `24–67` llamadas de dibujado en movimiento, `CLS < 0,01` y rehidratación completa al regresar de `#contacto` a `#top`. Falta medición de campo en Safari de iPhone y Chrome en Android físico para confirmar LCP/INP reales.
