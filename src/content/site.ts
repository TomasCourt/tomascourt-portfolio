// Every word on the site, in Spanish and English. The 3D scene and the HTML both read from here.
// Sources for each fact: docs/content-sources.md

export type Lang = "es" | "en";
export type T = Record<Lang, string>;

export const profile = {
  name: "Tomás Court",
  role: { es: "Ingeniero de software y fundador", en: "Software engineer & founder" } as T,
  tagline: {
    es: "Construyo productos de cero a uno, desde la primera conversación con el usuario hasta producción.",
    en: "I build products from zero to one, from the first conversation with a user all the way to production.",
  } as T,
  location: "Santiago, Chile",
  email: "tomascourtp18@gmail.com",
  phone: "+56997097103",
  phoneDisplay: "+56 9 9709 7103",
  linkedin: "https://www.linkedin.com/in/tomascourt/",
  github: "https://github.com/TomasCourt",
  cv: "/cv/tomas-court-cv.pdf",
  portrait: "/media/me/tomas.jpg",
};

export const ui = {
  index: { es: "Capítulos", en: "Chapters" },
  reading: { es: "Leer sin 3D", en: "Read without 3D" },
  river: { es: "Volver al río", en: "Back to the river" },
  portraitAlt: { es: "Retrato de Tomás Court", en: "Portrait of Tomás Court" },
  showImage: { es: "Ver imagen", en: "Show image" },
  zoomImage: { es: "Ampliar imagen", en: "Expand image" },
  prevImage: { es: "Imagen anterior", en: "Previous image" },
  nextImage: { es: "Siguiente imagen", en: "Next image" },
  backToProjects: { es: "Ver proyectos", en: "Back to projects" },
  backToStart: { es: "Volver al inicio", en: "Back to start" },
  scrollHint: { es: "Desliza para bajar el río", en: "Scroll to follow the river" },
  skip: { es: "Saltar al contacto", en: "Skip to contact" },
  nav: {
    origin: { es: "Origen", en: "Origin" },
    path: { es: "Trayectoria", en: "Path" },
    work: { es: "Experiencia", en: "Experience" },
    projects: { es: "Proyectos", en: "Projects" },
    pitches: { es: "Pitches", en: "Pitches" },
    contact: { es: "Contacto", en: "Contact" },
  },
  watch: { es: "Ver pitch", en: "Watch pitch" },
  close: { es: "Cerrar", en: "Close" },
  visit: { es: "Visitar", en: "Visit" },
  cv: { es: "Descargar CV", en: "Download CV" },
  copy: { es: "Copiar correo", en: "Copy email" },
  copied: { es: "Copiado", en: "Copied" },
  loading: { es: "Preparando el río", en: "Preparing the river" },
  start3d: { es: "Ver el río en 3D", en: "See the river in 3D" },
  langName: { es: "English", en: "Español" },
  langHref: { es: "/en/", en: "/" },
  now: { es: "Hoy", en: "Now" },
  footer: {
    es: "Hecho a mano con Three.js, Blender y Astro. El río se construye y se dibuja en tu navegador.",
    en: "Handmade with Three.js, Blender and Astro. The river is built and drawn in your browser.",
  },
  noWebgl: {
    es: "Tu navegador no pudo dibujar el río en 3D, pero toda la historia sigue aquí.",
    en: "Your browser couldn't draw the 3D river, but the whole story is still here.",
  },
  meta: {
    title: { es: "Tomás Court · Ingeniero de software y fundador", en: "Tomás Court · Software engineer & founder" },
    description: {
      es: "Portfolio de Tomás Court: un río en 3D que baja desde la cordillera hasta el Pacífico, con su historia, su experiencia, sus proyectos y sus pitches.",
      en: "Tomás Court's portfolio: a 3D river running from the Andes to the Pacific, carrying his story, experience, projects and pitches.",
    },
  },
};

export const chapters = {
  origin: {
    kicker: { es: "01 · El nacimiento", en: "01 · The source" },
    title: { es: "Quién soy", en: "Who I am" },
    body: [
      {
        es: "Soy Tomás, ingeniero civil en computación e ingeniero civil industrial de la Universidad Adolfo Ibáñez. Vivo en Santiago de Chile.",
        en: "I'm Tomás, a computer engineer and industrial engineer from Universidad Adolfo Ibáñez, based in Santiago, Chile.",
      },
      {
        es: "Me gusta tomar problemas ambiguos y convertirlos en sistemas que funcionan en producción. Trabajo de punta a punta: converso con quien va a usar el producto, diseño la arquitectura, escribo el código y me hago cargo de la infraestructura cuando algo falla.",
        en: "I like taking ambiguous problems and turning them into systems that run in production. I work end to end: I talk to the people who will use the product, design the architecture, write the code and own the infrastructure when something breaks.",
      },
      {
        es: "Tengo un gemelo con el que he emprendido más de una vez, y vengo de una familia donde las ideas se convierten en proyectos. Como los ríos de Chile, esta historia nace en la cordillera y termina en el Pacífico.",
        en: "I have a twin brother I've started more than one venture with, and I come from a family where ideas turn into projects. Like the rivers of Chile, this story starts in the Andes and ends in the Pacific.",
      },
    ],
  },
  path: {
    kicker: { es: "02 · Las quebradas", en: "02 · The ravines" },
    title: { es: "Quién he sido", en: "Who I've been" },
    body: [
      {
        es: "Antes de escribir código ya estaba vendiendo cosas. Cada salto de agua es uno de los momentos que me trajeron hasta aquí.",
        en: "I was selling things long before I wrote code. Each waterfall is one of the moments that brought me here.",
      },
    ],
  },
  work: {
    kicker: { es: "03 · Los muelles", en: "03 · The docks" },
    title: { es: "Dónde he trabajado", en: "Where I've worked" },
    body: [
      {
        es: "Cada parada en la orilla es un lugar donde trabajé. Algunas fueron cortas; en otras me quedé a construir.",
        en: "Each stop along the bank is a place I've worked. Some were short; at others I stayed to build.",
      },
    ],
  },
  how: {
    kicker: { es: "04 · La corriente", en: "04 · The current" },
    title: { es: "Cómo trabajo", en: "How I work" },
  },
  projects: {
    kicker: { es: "05 · Los faroles", en: "05 · The lanterns" },
    title: { es: "Lo que me apasiona: empezar cosas", en: "What drives me: starting things" },
    body: [
      {
        es: "Cada farol en el agua es un proyecto que encendí. Algunos siguen alumbrando; otros se apagaron y me dejaron la lección.",
        en: "Each lantern on the water is a project I lit. Some are still burning; others went out and left me the lesson.",
      },
    ],
  },
  pitches: {
    kicker: { es: "06 · Cine al aire libre", en: "06 · Open-air cinema" },
    title: { es: "Los primeros pitches", en: "Early pitches" },
    body: [
      {
        es: "Así presentaba mis primeros proyectos, hace unos años. Desde entonces cambió casi todo, menos las ganas de salir a contar una idea.",
        en: "This is how I pitched my first projects a few years ago. Almost everything has changed since, except the urge to get out there and tell people about an idea.",
      },
    ],
  },
  away: {
    kicker: { es: "07 · Mar adentro", en: "07 · Out to sea" },
    title: { es: "Lo que me mueve fuera del código", en: "What moves me away from the code" },
    body: [
      {
        es: "Me gusta navegar, en windsurf o en velero, donde haya viento. No es casualidad que Hope sea un simulador de velero: quería poder navegar también desde el navegador.",
        en: "I love sailing, on a windsurf board or a sailboat, wherever there's wind. It's no accident that Hope is a sailing simulator: I wanted to be able to sail from a browser too.",
      },
      {
        es: "En otros años me dio por hacer beats y videos. Las ganas de crear cosas vienen de mucho antes que el código.",
        en: "A few years back I was making beats and videos. The urge to make things started long before the code.",
      },
    ],
    photos: [
      { src: "/media/me/windsurf.jpg", caption: { es: "Listo para salir en windsurf", en: "Ready to go windsurfing" } },
      { src: "/media/me/velero.jpg", caption: { es: "Al timón", en: "At the helm" } },
    ],
  },
  contact: {
    kicker: { es: "08 · La desembocadura", en: "08 · The mouth" },
    title: { es: "El río llega al mar. ¿Construimos lo que viene?", en: "The river reaches the sea. Shall we build what's next?" },
    body: [
      {
        es: "Si quieres conversar sobre un producto, una idea o un equipo, escríbeme.",
        en: "If you'd like to talk about a product, an idea or a team, write to me.",
      },
    ],
  },
};

/** The ravines: one waterfall-side marker each, oldest first. */
export const milestones: { year: string | T; title: T; body: T }[] = [
  {
    year: "2008",
    title: { es: "Sueño con ser pintor", en: "Dreaming of being a painter" },
    body: {
      es: "En primero básico quería ser pintor. Hacía dibujos y se los vendía a quien quisiera comprarlos.",
      en: "In first grade I wanted to be a painter. I made drawings and sold them to anyone who wanted one.",
    },
  },
  {
    year: { es: "Básica", en: "Grade school" },
    title: { es: "Amigo de todos", en: "Friends with everyone" },
    body: {
      es: "Nunca tuve un grupo definido en el curso: me llevaba con todos. Dos veces me tocó el premio al mejor compañero, pero lo que me quedó fue otra cosa: el respeto, que sigue siendo la base de cómo soy.",
      en: "I never belonged to one group in my class; I got along with everyone. Twice I ended up with the best-classmate award, but what stayed with me was something else: respect, which is still the core of who I am.",
    },
  },
  {
    year: "2013",
    title: { es: "El kiosco clandestino", en: "The undercover candy store" },
    body: {
      es: "Durante varios años vendí Kojak y dulces en el colegio, aunque las reglas no lo permitían.",
      en: "For several years I sold lollipops and candy at school, even though the rules didn't allow it.",
    },
  },
  {
    year: "2017–2019",
    title: { es: "Aprender más allá de la sala", en: "Learning beyond the classroom" },
    body: {
      es: "En primero y segundo medio estuve en el Taller de Razonamiento Matemático de la UC, para escolares destacados en matemáticas, y me quedé el segundo año por el desafío y la gente. Después vinieron eventos como el Maker Camp de la UDD, siempre buscando tecnologías nuevas: Arduino, software e impresión 3D.",
      en: "In my first two years of high school I was in UC's Mathematical Reasoning Workshop for students gifted in maths, and stayed a second year for the challenge and the people. Then came events like UDD's Maker Camp, always chasing new technology: Arduino, software and 3D printing.",
    },
  },
  {
    year: "2017–2024",
    title: { es: "Siete años en TECHO", en: "Seven years at TECHO" },
    body: {
      es: "Construí viviendas en campamentos, junto a las familias que iban a vivir en ellas. Con los años pasé a liderar a los voluntarios, siempre con la misma convicción: toda familia merece un lugar digno donde vivir.",
      en: "I built homes in informal settlements, alongside the families who would live in them. Over the years I went on to lead the volunteers, always with the same conviction: every family deserves a decent place to live.",
    },
  },
  {
    year: "2019",
    title: { es: "Dos ingenierías a la vez", en: "Two engineering degrees at once" },
    body: {
      es: "Entré a la Universidad Adolfo Ibáñez a estudiar Ingeniería Civil en Computación e Ingeniería Civil Industrial al mismo tiempo. Me titulé de ambas en 2025.",
      en: "I started Computer Engineering and Industrial Engineering at the same time at Universidad Adolfo Ibáñez, and earned both professional degrees in 2025.",
    },
  },
];

export interface Job {
  id: string;
  /** a plain string when the name is the same in both languages */
  company: string | T;
  /** how the stop looks on the river: a village with a dock (default), a footbridge or a river station */
  kind?: "village" | "bridge" | "station";
  role: T;
  period: T;
  /** second line painted on the village sign */
  sign: T;
  accent: string;
  summary: T;
  bullets: T[];
  link?: string;
  current?: boolean;
}

/** Oldest first: the river reaches them in this order. */
export const experience: Job[] = [
  {
    id: "tres60",
    company: "TRES60",
    role: { es: "Ingeniero en Computación", en: "Computer Engineer" },
    period: { es: "Ene – Mar 2022", en: "Jan – Mar 2022" },
    sign: { es: "Datos y dashboards · 2022", en: "Data & dashboards · 2022" },
    accent: "#3d7ea6",
    summary: {
      es: "Mi primera parada: datos operacionales y las personas que los necesitaban.",
      en: "My first stop: operational data and the people who needed it.",
    },
    bullets: [
      {
        es: "Analicé datos con SQL y Qlik y construí dashboards que convertían lo que pedían las áreas en métricas accionables.",
        en: "Analysed data with SQL and Qlik and built dashboards that turned what each team asked for into actionable metrics.",
      },
      {
        es: "Resolví incidentes y tickets para que la operación diaria no se detuviera.",
        en: "Resolved incidents and tickets to keep day-to-day operations running.",
      },
    ],
  },
  {
    id: "tecton",
    company: "Constructora Tecton",
    role: { es: "Software Engineer", en: "Software Engineer" },
    period: { es: "Feb – Mar 2023", en: "Feb – Mar 2023" },
    sign: { es: "App de escritorio · 2023", en: "Desktop app · 2023" },
    accent: "#c0703a",
    summary: {
      es: "Software a la medida para contabilidad, remuneraciones y el equipo técnico de una constructora.",
      en: "Custom software for a construction company's accounting, payroll and technical teams.",
    },
    bullets: [
      {
        es: "Construí una aplicación de escritorio, con interfaz y lógica de negocio, que ordenó sus procesos.",
        en: "Built a desktop application, UI and business logic, that streamlined their processes.",
      },
      {
        es: "Levanté requerimientos con personas no técnicas, documenté el sistema y lo presenté como solución.",
        en: "Gathered requirements from non-technical people, documented the system and presented it as a delivered solution.",
      },
      {
        es: "La instalé en varios puestos de trabajo y di soporte en producción.",
        en: "Deployed it across several workstations and supported it in production.",
      },
    ],
  },
  {
    id: "csiro",
    company: "CSIRO",
    kind: "station",
    role: { es: "Asistente de investigación en teledetección multiespectral", en: "Research Assistant, Multispectral Remote Sensing" },
    period: { es: "Dic 2023 – Feb 2024", en: "Dec 2023 – Feb 2024" },
    sign: { es: "Investigación · 2023", en: "Research · 2023" },
    accent: "#4f9d5d",
    summary: {
      es: "Un estudio privado sobre el agua de dos cuencas de Colombia, mirado desde el espacio con imágenes satelitales Landsat y Sentinel.",
      en: "A private study of the water in two Colombian river basins, seen from space through Landsat and Sentinel satellite imagery.",
    },
    bullets: [
      {
        es: "Analicé series históricas de bandas espectrales (visible, NIR, SWIR y térmica, de 10 a 100 m de resolución) de las cuencas de los ríos Fundación y Aracataca.",
        en: "Analysed historical series of spectral bands (visible, NIR, SWIR and thermal, at 10 to 100 m resolution) for the Fundación and Aracataca river basins.",
      },
      {
        es: "Calculé índices como NDVI, EVI, NDWI y NDSI en Python y Jupyter, sobre la infraestructura DataCube del Data Observatory, para seguir cómo cambiaban en el tiempo.",
        en: "Computed indices such as NDVI, EVI, NDWI and NDSI in Python and Jupyter, on the Data Observatory's DataCube infrastructure, to track how they changed over time.",
      },
      {
        es: "Ayudé a interpretar tendencias y a validar la metodología. El informe de investigación se entregó a la institución colombiana que encargó el estudio.",
        en: "Helped interpret trends and validate the methodology. The research report went to the Colombian institution that commissioned the study.",
      },
    ],
  },
  {
    id: "didactate",
    company: "Didáctate",
    role: { es: "CTO y fundador", en: "CTO & Founder" },
    period: { es: "Sep 2024 – Jun 2026", en: "Sep 2024 – Jun 2026" },
    sign: { es: "CTO y fundador · 2024", en: "CTO & founder · 2024" },
    accent: "#7a5cc7",
    summary: {
      es: "Mi startup al salir de la universidad: un producto EdTech basado en IA, construido de cero a producción.",
      en: "My startup straight out of university: an AI-based EdTech product, built from zero to production.",
    },
    bullets: [
      {
        es: "Lideré el desarrollo de punta a punta, desde la arquitectura hasta producción en didactate.com.",
        en: "Led development end to end, from the architecture to production at didactate.com.",
      },
      {
        es: "Construí frontend en React y TypeScript, backend en Python y FastAPI, grafos de agentes con LLM y capas de datos no relacionales.",
        en: "Built the React and TypeScript frontend, the Python and FastAPI backend, LLM agent graphs and non-relational data layers.",
      },
      {
        es: "Fui dueño de toda la infraestructura: servidores, contenedores, seguridad, testing, monitoreo, logs, respaldos y soporte.",
        en: "Owned the whole infrastructure: servers, containers, security, testing, monitoring, logging, backups and support.",
      },
      {
        es: "Tomé las decisiones técnicas clave equilibrando velocidad, escalabilidad y deuda técnica.",
        en: "Made the key technical calls, balancing speed, scalability and technical debt.",
      },
    ],
  },
  {
    id: "consultoria",
    company: { es: "Consultoría de software", en: "Software consulting" },
    kind: "bridge",
    role: { es: "Consultor independiente", en: "Independent consultant" },
    period: { es: "2026 · dos meses", en: "2026 · two months" },
    sign: { es: "Consultor independiente · 2026", en: "Independent consultant · 2026" },
    accent: "#2f9e8f",
    summary: {
      es: "Didáctate no levantó y me tocó adaptarme. Mientras cerrábamos la startup, trabajé como consultor de software independiente.",
      en: "Didáctate didn't take off, and I had to adapt. While we wound the startup down, I worked as an independent software consultant.",
    },
    bullets: [
      {
        es: "Ayudé a dos empresas con su software: Sortea2 e INVES SpA.",
        en: "Helped two companies with their software: Sortea2 and INVES SpA.",
      },
      {
        es: "Fue un puente corto: duró hasta el día en que me contrataron en YOM. Tenía hambre de estar en una empresa tecnológica.",
        en: "A short bridge: it lasted until the day YOM hired me. I was hungry to be at a tech company.",
      },
    ],
  },
  {
    id: "yom",
    company: "YOM",
    role: { es: "Software Engineer", en: "Software Engineer" },
    period: { es: "Jul 2026 – hoy", en: "Jul 2026 – present" },
    sign: { es: "Software Engineer · hoy", en: "Software Engineer · now" },
    accent: "#6c4cf0",
    current: true,
    summary: {
      es: "Software para equipos de venta en terreno: rutas, agentes y la app que usan todos los días.",
      en: "Software for field sales teams: routes, agents and the app they use every day.",
    },
    bullets: [
      {
        es: "Smart Routing: territorios balanceados y rutas más cortas, sincronizadas con el día y la hora de compra de cada tienda. En un piloto bajó 40% la distancia entre paradas y subió 55% la venta diaria, mientras los 52 vendedores de control se mantuvieron planos.",
        en: "Smart Routing: balanced territories and shortest routes timed to each store's buying day and hour. In a pilot it cut the distance between stops by 40% and lifted daily sales by 55%, while the 52 control reps stayed flat.",
      },
      {
        es: "Un agente de ventas por WhatsApp (Python, OpenAI Agents SDK, Kapso y Meta) que arma el carro, recomienda canastas y productos, ofrece descuentos y cierra el pedido.",
        en: "A WhatsApp sales agent (Python, OpenAI Agents SDK, Kapso and Meta) that builds the cart, recommends baskets and products, offers deals and places the order.",
      },
      {
        es: "El pipeline de releases de la app Android (Python, GCP), con tests smoke, unitarios e instrumentados y selección de tests según el diff: detecta bugs antes de producción gastando menos cómputo.",
        en: "The Android app's release pipeline (Python, GCP), with smoke, unit and instrumented tests plus diff-based test selection: it catches bugs before production at lower compute cost.",
      },
    ],
  },
];

export const principles: { title: T; body: T }[] = [
  {
    title: { es: "De punta a punta", en: "End to end" },
    body: {
      es: "Me hago cargo del problema completo: entender a quien lo sufre, diseñar, construir, desplegar y sostenerlo en producción.",
      en: "I own the whole problem: understanding who has it, designing, building, shipping and keeping it alive in production.",
    },
  },
  {
    title: { es: "Iterar rápido, medir siempre", en: "Ship fast, measure always" },
    body: {
      es: "Prefiero algo que se pueda probar esta semana a algo perfecto en tres meses, y alineo lo que construyo con métricas reales del negocio.",
      en: "I'd rather have something testable this week than something perfect in three months, and I tie what I build to real business metrics.",
    },
  },
  {
    title: { es: "Deuda técnica con intención", en: "Technical debt on purpose" },
    body: {
      es: "Velocidad, escalabilidad y deuda técnica se equilibran. Decido qué pagar ahora y qué después, y lo dejo escrito.",
      en: "Speed, scalability and technical debt get balanced. I decide what to pay now and what later, and I write it down.",
    },
  },
  {
    title: { es: "Traducir entre mundos", en: "Translating between worlds" },
    body: {
      es: "Paso de una conversación con un vendedor o un contador a una de arquitectura sin perder el hilo. Vender me enseñó a escuchar.",
      en: "I can go from talking with a sales rep or an accountant to an architecture review without losing the thread. Selling taught me to listen.",
    },
  },
];

export const stack = [
  "Python", "TypeScript", "React", "FastAPI", "LangGraph", "MCP", "OpenAI Agents SDK",
  "Anthropic API", "Docker", "GCP", "AWS", "Azure", "SQL", "NoSQL", "CI/CD", "Three.js",
];

export interface Project {
  id: string;
  name: string;
  year: string;
  role: T;
  summary: T;
  status: T;
  tags: string[];
  link?: string;
  image?: string;
  /** extra images, shown as thumbnails over the main one (include the main image first) */
  gallery?: string[];
  /** shown over the image, e.g. to say it's concept art */
  caption?: T;
  /** listed in docs, hidden from the site until confirmed */
  draft?: boolean;
}

/** English names for the project tags written in Spanish; tags not listed read the same in both. */
export const tagEn: Record<string, string> = {
  Producto: "Product",
  Emprendimiento: "Entrepreneurship",
  Comunidad: "Community",
  Bienestar: "Wellbeing",
  IA: "AI",
  Finanzas: "Finance",
  Física: "Physics",
  Agentes: "Agents",
  "Agentes de IA": "AI agents",
};

/** Oldest first: the first lantern you pass is the first project. */
export const projects: Project[] = [
  {
    id: "loop",
    name: "Loop",
    year: "2020",
    role: { es: "Cofundador", en: "Co-founder" },
    summary: {
      es: "Un manual vivo para cualquier emprendedor, no solo startups: cómo registrar una marca, armar la cadena de suministro y mandar a fabricar, llevar la contabilidad o contratar a los primeros trabajadores. La guía paso a paso para que un emprendimiento salga bien.",
      en: "A living manual for any entrepreneur, not just startups: how to register a trademark, set up a supply chain and get products made, keep the books or hire your first employees. Step-by-step guidance so a new business actually works.",
    },
    status: { es: "Quedó en ideas: apareció Un Pituto y apostamos por él.", en: "Stayed an idea: Un Pituto came along and we bet on it instead." },
    tags: ["Producto", "Emprendimiento"],
    image: "/media/projects/loop.png",
  },
  {
    id: "loomwool",
    name: "Loomwool",
    year: "2021",
    role: { es: "Cofundador y pitch", en: "Co-founder & pitch" },
    summary: {
      es: "Nació de mi mamá: comunidades que se juntan a tejer, una actividad que le hace bien al cuerpo y a la mente, con un sistema de tejido tan fácil que cualquiera puede hacerlo.",
      en: "Born from my mom's idea: communities that come together to knit, an activity that's good for body and mind, with a loom so easy anyone can use it.",
    },
    status: { es: "Proyecto temporal.", en: "A temporary project." },
    tags: ["Comunidad", "Bienestar"],
  },
  {
    id: "un-pituto",
    name: "Un Pituto",
    year: "2022",
    role: { es: "Cofundador, con mi gemelo", en: "Co-founder, with my twin" },
    summary: {
      es: "Conecta a quien necesita que le hagan una tarea con quien quiere ganarse unas lucas haciéndola: ordenar una bodega, pintar una pared, ayudar a un adulto mayor con el computador o hacer un trámite.",
      en: "Connects people who need a task done with people who want to earn some cash doing it: clearing out a storage room, painting a wall, helping an older person with their computer or running an errand.",
    },
    status: { es: "Prototipo y video de lanzamiento.", en: "Prototype and launch video." },
    tags: ["Marketplace", "App"],
  },
  {
    id: "didactate",
    name: "Didáctate",
    year: "2024",
    role: { es: "CTO y fundador", en: "CTO & founder" },
    summary: {
      es: "Producto EdTech basado en IA. Lo llevé de cero a producción: arquitectura, grafos de agentes con LLM, frontend, backend e infraestructura completa.",
      en: "An AI-based EdTech product I took from zero to production: architecture, LLM agent graphs, frontend, backend and the full infrastructure.",
    },
    status: { es: "2024 – 2026.", en: "2024 – 2026." },
    tags: ["IA", "EdTech", "FastAPI", "React"],
  },
  {
    id: "nowinvest",
    name: "NowInvest",
    year: "2026",
    role: { es: "Cofundador, con Diego Cornejo", en: "Co-founder, with Diego Cornejo" },
    summary: {
      es: "Un bot que invierte de forma autónoma en acciones del S&P 500. Combina modelos de machine learning con un montón de indicadores técnicos para estimar qué acciones van a subir en las próximas cinco semanas, y reparte el capital de forma diversificada.",
      en: "A bot that invests autonomously in S&P 500 stocks. It combines machine-learning models with a large set of technical indicators to estimate which stocks will rise over the next five weeks, and spreads capital across a diversified portfolio.",
    },
    status: { es: "En desarrollo desde comienzos de 2026.", en: "In development since early 2026." },
    tags: ["Machine learning", "Python", "Finanzas"],
    image: "/media/projects/nowinvest.svg",
  },
  {
    id: "hope",
    name: "Hope",
    year: "2026",
    role: { es: "Creador", en: "Creator" },
    summary: {
      es: "Un simulador de velero realista que corre en el navegador. El viento mueve todo: velas, escora, velocidad, olas, espuma y sonido. Se navega un ILCA (Laser), un Oceanis 411 Clipper o un Swan 65 clásico frente a la costa real de la bahía de Algarrobo, reconstruida con datos de OpenStreetMap, con física validada contra las polares de barcos reales.",
      en: "A realistic sailing simulator that runs in the browser. The wind drives everything: sails, heel, speed, waves, foam and sound. You sail an ILCA (Laser), an Oceanis 411 Clipper or a classic Swan 65 off the real coast of Algarrobo Bay, rebuilt from OpenStreetMap data, with physics checked against real boats' polars.",
    },
    status: { es: "Construido entre octubre y noviembre de 2026.", en: "Built between October and November 2026." },
    tags: ["Three.js", "TypeScript", "Física", "OpenStreetMap"],
    image: "/media/projects/hope-1.jpg",
    gallery: ["/media/projects/hope-1.jpg", "/media/projects/hope-2.jpg", "/media/projects/hope-3.jpg"],
  },
  {
    id: "the-right-life",
    name: "The Right Life",
    year: "2026",
    role: { es: "Cocreador, con mi hermano Nicolás Court", en: "Co-creator, with my brother Nicolás Court" },
    summary: {
      es: "Un MMORPG para PC en Unreal Engine 5 que estamos construyendo con mi hermano mayor, Nicolás: él es un gran gamer y una máquina de ideas; yo pongo la técnica para construir el mundo, los sistemas y todo lo que haga falta, junto a un equipo de agentes de IA.",
      en: "A PC MMORPG in Unreal Engine 5 that I'm building with my older brother, Nicolás: he's a serious gamer with endless ideas; I bring the engineering to build the world, the systems and whatever else it takes, alongside a team of AI agents.",
    },
    status: { es: "Partió en noviembre de 2026. Lanzamiento en unos dos años.", en: "Started in November 2026. Launch in about two years." },
    tags: ["Unreal Engine 5", "Agentes"],
    image: "/media/projects/the-right-life-1.jpg",
    gallery: ["/media/projects/the-right-life-1.jpg", "/media/projects/the-right-life-2.jpg"],
    caption: { es: "Arte conceptual del mundo", en: "World concept art" },
  },
  {
    id: "lontra",
    name: "Lontra",
    year: "2026",
    role: { es: "Cofundador, con Maximiliano Cifuentes", en: "Co-founder, with Maximiliano Cifuentes" },
    summary: {
      es: "Un agente que busca trabajo por ti. Le cuentas tu historia profesional una vez y, con eso, encuentra ofertas reales que calzan contigo, prepara cada postulación con tu voz y, cuando la apruebas, la envía y sigue el proceso hasta que te respondan.",
      en: "An agent that job-hunts for you. You tell it your professional story once; it finds real openings that fit you, drafts each application in your own voice and, once you approve, submits it and follows the process until you hear back.",
    },
    status: { es: "Beta privada.", en: "Private beta." },
    tags: ["Agentes de IA", "Python", "FastAPI", "React"],
  },
];

export interface Pitch {
  id: string;
  title: string;
  year: string;
  summary: T;
  video: { src: string; poster: string; loop: string; aspect: number };
}

export const pitches: Pitch[] = [
  {
    id: "loomwool",
    title: "Loomwool",
    year: "2021",
    summary: {
      es: "Presento Loomwool y muestro cómo funciona el telar que permite que cualquiera teja.",
      en: "I present Loomwool and show how the loom that lets anyone knit works.",
    },
    video: { src: "/media/pitches/loomwool.mp4", poster: "/media/pitches/loomwool.jpg", loop: "/media/pitches/loomwool-loop.mp4", aspect: 720 / 1280 },
  },
  {
    id: "un-pituto",
    title: "Un Pituto",
    year: "2022",
    summary: {
      es: "El video de lanzamiento que hicimos con mi gemelo: una tarea publicada, un pituto que llega a resolverla.",
      en: "The launch video my twin and I made: a task gets posted, someone shows up to get it done.",
    },
    video: { src: "/media/pitches/un-pituto.mp4", poster: "/media/pitches/un-pituto.jpg", loop: "/media/pitches/un-pituto-loop.mp4", aspect: 16 / 9 },
  },
];

export const visibleProjects = projects.filter((p) => !p.draft);
