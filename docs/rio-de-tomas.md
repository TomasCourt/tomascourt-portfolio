# El río de Tomás

[Recorrido interactivo de 64 vistas](recorrido/index.html) · [Pruebas y rendimiento](river-qa.md) · [Fuentes del contenido](content-sources.md)

## Qué queremos que recuerde un visitante

Tomás construye productos desde la conversación inicial hasta su operación. El río cuenta cómo llegó a hacerlo. Nace en los Andes, atraviesa ocho capítulos y desemboca en el Pacífico. Cada parada debe explicar una decisión, mostrar una pieza de trabajo o revelar algo personal. La navegación rápida debe permitir encontrar un caso, entender el aporte de Tomás y escribirle en menos de un minuto.

El río es la identidad del sitio. Conservar su recorrido, los textos en ambos idiomas y la progresión de la luz. La geografía chilena da contexto a una historia personal. Buscar naturaleza estilizada, siluetas legibles y materiales coherentes. Usar la profundidad atmosférica de Firewatch, la escala de Jusant y el detalle artesanal de A Short Hike como referencias de dirección artística, con recursos propios.

## Qué contiene esta rama

- El relato, las fotos, los enlaces y el CV viven en HTML. La cámara acompaña el desplazamiento. El índice ofrece los ocho capítulos, lectura sin 3D, sonido opcional y vista de paisaje. El audio se sintetiza al activarlo y se suspende durante los pitches y al ocultar la página.
- Hay dos portadas WebP, una por orientación. La escena prepara primero la zona de entrada. Un worker genera tramos de terreno y vegetación. Si falla o el visitante salta de capítulo, el hilo principal puede completar el trabajo.
- El agua combina normales en movimiento, espuma, estela, rompientes y oleaje. Los perfiles superiores añaden reflejos selectivos de objetos y sombras locales. El resplandor nocturno se activa según la luz y las capacidades del equipo.
- El bosque usa diez modelos de Blender, instancias y niveles de detalle. La vegetación próxima incorpora hojas con recorte alfa. El suelo combina hierba, granito, grava y tierra según la pendiente y la altura relativa al agua. Las texturas proceden de ImageGen y están incluidas en el repositorio.
- Hay cuatro niveles de calidad. La resolución interna cambia con la carga y el movimiento. El reloj limita el reposo a unos 24 fps y excluye el reposo del cálculo de calidad. Con movimiento reducido se dibuja bajo demanda. Al alejarse se liberan búferes gráficos y recursos de video.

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
| `src/scene/main.ts`, `frameClock.ts` | Renderizado, presupuestos, ciclo de vida y liberación de recursos. |
| `terrain.ts`, `terrain.worker.ts`, `vegetation.ts`, `treePack.ts` en `src/scene/` | Mallas, transferencia de atributos, distribución y modelos empaquetados. |
| `water.ts`, `sky.ts`, `atmosphere.ts`, `glow.ts`, `particles.ts` en `src/scene/` | Materiales, luz, clima, partículas y evolución de la hora del día. |

Al añadir una parada, revisar el orden en el contenido y el anclaje `data-s` en HTML. Comprobar su posición y orilla en layout, el punto de interés y la zona de exclusión en landmarks, y el encuadre en los dos idiomas. La lista de proyectos distribuye los faroles según el total visible. Repetir las pruebas al cambiar el número de entradas. Si cambia un atributo del terreno, actualizar productor, transferencia, reconstrucción en main y comparación en el test.

### Reproducir los modelos

Blender 5.2.1 se usó para generar la biblioteca. El sitio consume el archivo ya empaquetado. Para editar los modelos, modificar `scripts/forest.py` y ejecutar desde la raíz con Blender en el PATH.

```sh
blender --background --factory-startup --python-exit-code 1 --python scripts/forest.py
npm run test:river
```

El script sobrescribe `src/scene/treePack.ts`. Revisar el diff y versionar juntos el generador y su salida. Para obtener además la escena editable y las dos láminas de estudio, añadir `-- --studio` al comando de Blender. Escribe `Bosque.blend`, `Bosque.png` y `Ribera.png` en el directorio padre del repositorio, por lo que conviene comprobar antes si ya existen. La escena muestra los modelos base. El follaje con transparencia y los materiales de terreno se aplican en Three.js.

![Pino, araucaria, quillay, álamo y peumo](recorrido/Bosque.png)
![Granito, matorral, rama, coirón y juncos](recorrido/Ribera.png)

Los atlas en `public/media/` se leen por cuadrantes. Conservar el orden visual de izquierda a derecha, fila superior primero. En `river-ground.jpg` van pradera, granito, grava y suelo de bosque. En `river-leaves.webp` van conífera, quillay, álamo y follaje de arbusto. Mantener el canal alfa de las hojas. Comprobar uniones, escala y parpadeo al avanzar y retroceder. Las portadas `source.webp` y `source-portrait.webp` se mantienen por separado y deben actualizarse si cambia el encuadre inicial.

## Auditoría del 14 de diciembre de 2026

Se revisaron 31 anclas de contenido y el final en dos formatos. Se proyectó la cámara del proyecto en reposo, con perspectiva 16∶9 y 390 × 844. Los renders auxiliares usan geometría del proyecto e iluminación aproximada. Omiten tarjetas, rótulos, reproducción de video y parte del posprocesamiento. Un cartel sin texto en estas láminas no demuestra un fallo del sitio. El navegador integrado no conectó al servidor local. Queda por confirmar el comportamiento con la interfaz y en movimiento.

![Nacimiento, quebradas y muelles en escritorio](recorrido/tour0.jpg)
![Corriente, proyectos, cine y costa en escritorio](recorrido/tour1.jpg)
![Las 32 posiciones en formato vertical](recorrido/tour2.jpg)

### Lo que interrumpe la visita

El mayor problema aparece al cambiar de formato. La tabla usa porcentaje horizontal desde el borde izquierdo de la pantalla. Las cifras son centros proyectados y están redondeadas. Un valor negativo o mayor de 100 indica que el centro salió del cuadro, aunque parte del objeto siga visible.

| Parada | s aprox. | Escritorio | Móvil |
| --- | ---: | ---: | ---: |
| TRES60 | 705 | 64 % | 90 % |
| Tecton | 880 | 34 % | 3 % |
| CSIRO | 1055 | 66 % | 98 % |
| Didáctate, trabajo | 1235 | 32 % | **−2 %** |
| Consultoría | 1400 | 56 % | 68 % |
| YOM | 1565 | 29 % | **−13 %** |
| Loop | 1940 | 60 % | 80 % |
| Loomwool | 1996 | 37 % | 12 % |
| Un Pituto | 2051 | 62 % | 87 % |
| Didáctate, producto | 2107 | 36 % | 7 % |
| NowInvest | 2163 | 65 % | 94 % |
| Hope | 2219 | 36 % | 10 % |
| The Right Life | 2274 | 65 % | 96 % |
| Lontra | 2330 | 37 % | 12 % |
| Cine Loomwool | 2475 | 33 % | **−1 %** |
| Cine Un Pituto | 2570 | 67 % | **102 %** |
| Faro | 2790 | 83 % | 66 % |

Para repetir la medición, usar los valores exactos de `data-s` y añadir el final en 2930. Con la cámara de la prueba, ejecutar `rig.jump(s)`, `rig.update(s, 1/60, 0, true)` y `camera.updateMatrixWorld()`. Para el punto correspondiente usar `poi.pos.clone().project(camera)`. Calcular `50 * (1 + x)` y `50 * (1 - y)` y verificar profundidad entre −1 y 1. La prueba actual garantiza el encuadre del faro. Extenderla al resto de los puntos es parte del primer sprint.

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

## Próximos siete sprints

| Orden | Alcance | Cómo decidir si está terminado |
| --- | --- | --- |
| 1 | Cámara, navegación, jerarquía y lectura | En 360, 390 y 430 px, situar el foco entre 15 % y 85 % del ancho y dejar visible la zona de interacción con detalles abiertos y cerrados. Comprobar teclado, idiomas, capítulos, acceso rápido a proyectos y regreso desde un video. |
| 2 | Arquitectura y muelles en Blender | Reconocer cada estación sin rótulos. Revisar intersecciones, escala y sombras con la cámara real. |
| 3 | Relieve y vegetación | Revisar el nacimiento y seis quebradas en ambos sentidos. Sin plantas suspendidas, costuras visibles de textura ni saltos notorios de detalle. |
| 4 | Agua y costa | Diferenciar manantial, salto, valle y oleaje. Verificar continuidad de las orillas y espuma en contacto con roca. |
| 5 | Proyectos y cine | Ocho objetos distinguibles y evidencia por proyecto. Galerías ampliables, videos accesibles y retorno de foco al cerrar. |
| 6 | Luz, ambiente y fauna | Graduar el sonido por bioma, respetar silencio inicial, pausa y movimiento reducido. Revisar el contraste desde el amanecer hasta el faro. |
| 7 | Optimización y validación | Ejecutar la matriz de dispositivos y documentar resultados antes de publicar. Evaluar compresión de geometría, texturas y división de módulos según el perfil de carga. |

## Evidencia y límites

- Node 24.24.0, Astro 7.4.14 y Three.js 0.187.0. La compilación estática produjo las dos rutas. Vite avisó del tamaño del módulo principal de la escena, de 968 348 bytes minificado antes de compresión. Revisar en especial la dependencia del worker de vegetación y el paquete de modelos antes de añadir más recursos.
- En ambos perfiles coincidieron las 22 tandas transferidas con las generadas en el hilo principal. Los diez modelos pasaron la ida y vuelta entre niveles de detalle. El giro máximo medido por cada 2 m fue de 4,98° en las tres proporciones ensayadas.
- La porción máxima de índices dibujados del río fue 64,6 % en baja y 64,5 % en alta. Esta cifra mide geometría. No predice la mejora de FPS.
- Tras incorporar los nuevos modelos se contaron hasta 93 objetos visibles en móvil y 97 en escritorio en una simulación de la cámara principal. Las pasadas de sombras, reflejos y posprocesamiento pueden sumar llamadas. Los recuentos anteriores de 71 y 72 correspondían a otra versión del bosque.
- Faltan mediciones en Safari de iPhone, Chrome en Android y escritorio. Objetivos de 30 y 60 fps sostenidos respectivamente en móvil y escritorio, menos de 100 y 200 llamadas de dibujo, LCP ≤ 2,5 s, INP ≤ 200 ms y CLS ≤ 0,1. Registrar equipo, navegador, tamaño, versión, calidad, arranque frío y segunda pasada. La duración máxima de un evento no equivale a INP.
