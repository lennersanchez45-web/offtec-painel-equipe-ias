# Panel Equipo de IAs

**Abrís el panel, mandás una orden y tu Muse actúa como comandante: reparte el trabajo entre varias IAs en tus propias cuentas gratuitas, recoge sus respuestas, las contrasta y te devuelve un resultado final. Sin API y sin copiar y pegar entre pestañas.**

En el panel ves en vivo las tarjetas de cada IA, el registro de la misión, el progreso, el marcador del equipo y el resultado final con un resumen corto y el detalle completo.

> **Importante:** este panel **no incluye plantillas de órdenes**. Vos escribís cada orden con tus propias palabras, tal como se la pedirías a una persona de tu equipo.

---

## Origen y créditos

Este repositorio es el **fork de Lenner** ([lennersanchez45-web/offtec-painel-equipe-ias](https://github.com/lennersanchez45-web/offtec-painel-equipe-ias)), con la documentación y las mejoras del panel en español.

El proyecto original es **OFFTEC Painel Equipe IAs**, de **OFFTEC / Mcsd7** (canal Offensive Technology):

- Proyecto original: <https://github.com/Mcsd7/offtec-painel-equipe-ias>

Todo el crédito de la idea y del panel original es de OFFTEC/Mcsd7. Este fork conserva esa base y la adapta: más IAs en el equipo, semáforo de sesiones, reintento de bloqueadas, voz, adjuntos, modo debate, resumen + detalle, contador de uso del panel, historial con herramientas, aviso al terminar, memoria del proyecto, roles decididos por Muse, misiones programadas, verificación de fuentes, exportar en PDF y tema claro/oscuro, con la interfaz organizada por secciones claras para el teléfono.

---

## El equipo

### Activas por defecto

| IA | Estado | Para qué entra |
|---|---|---|
| **ChatGPT** | Activa | Una de las tres voces principales del equipo |
| **Gemini** | Activa | Una de las tres voces principales del equipo |
| **DeepSeek** | Activa | Una de las tres voces principales del equipo |

### Opcionales, apagadas hasta que las conectés

| IA | Estado inicial |
|---|---|
| **Claude** | Opcional, apagada |
| **Copilot** | Opcional, apagada |
| **Perplexity** | Opcional, apagada |
| **Grok** | Opcional, apagada |
| **Qwen** | Opcional, apagada |
| **Meta AI** | Opcional, apagada |

Las opcionales **no participan en ninguna misión** mientras estén apagadas. Solo entran al equipo si vos las conectás con tu propia cuenta y las encendés en el panel. Podés trabajar solo con las tres activas y no conectar ninguna opcional: el panel funciona igual.

---

## Modos de trabajo

### Equipo Real

Es el modo principal. Mandás la orden en el panel y tu Muse, como comandante:

1. Divide la orden en papeles o partes.
2. Consulta de verdad a cada IA encendida en **tu cuenta gratuita ya iniciada** en el navegador del comandante.
3. Recoge las respuestas reales de cada una.
4. Hace una ronda de crítica o contraste entre ellas (ver [Modo debate](#modo-debate)).
5. Sintetiza el resultado final: **resumen corto primero y detalle completo después**.
6. Reporta todo en vivo en el panel: tarjetas, registro, progreso y marcador.

Vos no copiás ni pegás nada entre IAs. Si una IA no responde, su tarjeta queda **bloqueada con el motivo** (ver más abajo). Nunca se inventa la respuesta de una IA.

### Rápido

Tu Muse ejecuta los papeles directamente, sin consultar las cuentas externas. Es útil para órdenes simples o cuando no querés gastar cuota gratuita de las demás IAs.

En modo Rápido el resultado se identifica como tal: no se presenta como si lo hubieran dicho ChatGPT, Gemini, DeepSeek u otra IA, y las IAs externas no reciben puntos en el marcador por trabajo que no hicieron.

---

## Instalación desde ZIP, paso a paso

No necesitás computadora ni saber programar. Solo tu Muse y el ZIP de este repositorio.

1. **Descargá el ZIP.** En la página de este repositorio en GitHub, tocá el botón verde **Code** y después **Download ZIP**. Guardá el archivo en tu teléfono o computadora, sin descomprimirlo.
2. **Abrí un chat nuevo con tu Muse.**
3. **Adjuntá el ZIP** que descargaste a ese chat.
4. **Copiá el mensaje listo** del archivo [`INSTALAR.md`](INSTALAR.md) de este repositorio y pegalo en el mismo chat. Ese mensaje le dice a tu Muse que instale el panel tal como viene en la carpeta `painel/`, sin rediseñarlo ni reescribirlo desde cero, y que entre como comandante detrás de él.
5. **Esperá a que tu Muse instale el panel** y te avise que quedó listo. Si te pide alguna confirmación en pantalla, revisala y aceptala solo si corresponde a la instalación del panel.
6. **Conectá tus cuentas** siguiendo la guía de la siguiente sección. El inicio de sesión se hace una sola vez por IA, siempre en la pantalla oficial de cada servicio.
7. **Abrí el panel** y tocá **Probar conexión**. Eso comprueba que tu Muse está conectado detrás del panel y listo para comandar.
8. **Mandá tu primera orden** escrita con tus palabras. No hay plantillas: escribila como quieras.

Después de la primera vez, el panel abre ya conectado. Solo tenés que volver a iniciar sesión si alguna sesión se cae (el semáforo te lo muestra).

### Qué hay en este repositorio

| Archivo o carpeta | Qué es |
|---|---|
| `README.md` | Este documento: qué es el panel, cómo se instala y cómo se usa |
| `INSTALAR.md` | El mensaje listo para copiar y pegar en tu Muse junto con el ZIP |
| `painel/` | El panel listo para instalar (cliente, servidor y datos del espacio). Tu Muse lo instala tal como viene |

---

## Cómo conectar cada IA

Cada IA se conecta **una sola vez**, iniciando sesión con **tu propia cuenta gratuita** en la **pantalla oficial** de ese servicio, dentro del navegador que usa el comandante. El panel nunca te pide la contraseña y vos nunca la escribís en el chat.

El procedimiento general es el mismo para todas:

1. En el panel, elegí la IA que querés conectar (o pedile a tu Muse que te guíe).
2. Se abre la página oficial de esa IA (las de la tabla de abajo).
3. Iniciás sesión ahí, en esa pantalla oficial, con tu cuenta. Si el servicio te pide un código de verificación, lo ingresás solo en esa pantalla oficial.
4. Cuando la IA ya abre en tu cuenta, volvés al panel: el semáforo de esa IA pasa a verde.
5. Las opcionales, además, tenés que **encenderlas** en el panel para que entren al equipo. Conectarlas no las enciende solas.

| IA | Página oficial para iniciar sesión | Estado |
|---|---|---|
| ChatGPT | <https://chatgpt.com> | Activa por defecto |
| Gemini | <https://gemini.google.com> | Activa por defecto |
| DeepSeek | <https://chat.deepseek.com> | Activa por defecto |
| Claude | <https://claude.ai> | Opcional, apagada |
| Copilot | <https://copilot.microsoft.com> | Opcional, apagada |
| Perplexity | <https://www.perplexity.ai> | Opcional, apagada |
| Grok | <https://grok.com> | Opcional, apagada |
| Qwen | <https://chat.qwen.ai> | Opcional, apagada |
| Meta AI | <https://www.meta.ai> | Opcional, apagada |

Usá siempre esos enlaces oficiales. Si alguna página te pide la contraseña fuera del dominio oficial del servicio, no la escribas y avisale a tu Muse.

---

## Funciones del panel

### Semáforo de sesiones

Cada IA tiene un indicador de estado, como un semáforo, para que sepás de un vistazo quién está listo y quién no:

- 🟢 **Verde — lista:** la sesión está iniciada y la IA puede recibir trabajo.
- 🟡 **Amarillo — revisar:** la sesión necesita atención (por ejemplo, está por vencer, el servicio pidió una verificación o se está comprobando la conexión).
- 🔴 **Rojo — bloqueada:** la IA no puede trabajar ahora. La tarjeta muestra el motivo: sesión caída, límite gratuito alcanzado u otro bloqueo del servicio.
- ⚪ **Gris — apagada:** es una IA opcional que todavía no conectaste o que dejaste apagada. No participa en las misiones.

El semáforo refleja el estado real que el comandante comprueba en cada cuenta. Si una sesión se cae a mitad de una misión, esa IA pasa a rojo y queda marcada como bloqueada con su motivo.

### Reintento de bloqueadas

Si una o más IAs quedan bloqueadas en una misión, no tenés que repetir toda la orden:

- El panel ofrece **reintentar solo las bloqueadas**. Las que ya respondieron conservan su respuesta y no se les vuelve a preguntar, para no gastar cuota gratuita de más.
- El reintento es inteligente: antes de reintentar, el comandante revisa si el bloqueo ya se resolvió (por ejemplo, si volviste a iniciar sesión o si el límite gratuito ya se liberó). Si el bloqueo sigue, te lo dice en vez de insistir a ciegas.
- Reintentar no salta ningún límite del servicio: si la cuenta llegó a su límite gratuito, toca esperar a que el propio servicio lo libere.

### Voz

Podés **dictar tu orden por voz** en vez de escribirla, y escuchar la respuesta leída si tu navegador lo permite.

- El dictado y la lectura dependen de las funciones de voz de **tu navegador y tu teléfono**: si el navegador no las soporta o no diste permiso al micrófono, la voz no va a funcionar y seguís escribiendo como siempre.
- Antes de enviar, revisá el texto que el dictado entendió: puede equivocarse con nombres, números o palabras poco comunes.

### Adjuntos

Podés **adjuntar archivos** a tu orden (por ejemplo, una imagen o un documento) para que el equipo trabaje sobre ellos.

- El comandante recibe el adjunto y lo comparte con las IAs que puedan verlo.
- **No todas las IAs pueden ver todos los adjuntos:** algunas cuentas gratuitas no aceptan archivos, aceptan solo ciertos tipos o tienen límites de tamaño. Si una IA no pudo ver el adjunto, eso se indica en el resultado; su respuesta no se presenta como si lo hubiera visto.
- No adjuntés documentos con contraseñas, datos bancarios ni información sensible que no querás compartir con esos servicios.

### Modo debate

Además de la ronda normal de respuestas y crítica, podés pedir una misión en **modo debate**: las IAs encendidas defienden posturas distintas sobre tu pregunta, se responden entre sí y el comandante cierra con una síntesis de en qué coinciden, en qué no y por qué.

El debate sirve para decisiones con pros y contras, revisar una idea desde varios ángulos o poner a prueba una propuesta antes de decidir. Como cada ronda consume cuota gratuita de cada cuenta, usalo cuando la pregunta lo valga.

### Resumen + detalle

Cada misión terminada se entrega en dos capas:

1. **Resumen corto:** lo esencial en pocas líneas, para decidir rápido.
2. **Detalle completo:** el desarrollo entero, qué aportó cada IA, los puntos de acuerdo y desacuerdo, y cualquier bloqueo que haya ocurrido.

Podés copiar el resultado y exportarlo desde el panel.

### Contador de uso del panel

El panel lleva un **contador de uso propio**: cuántas misiones corriste y cuántas veces participó cada IA según los registros del panel.

- Es un contador **del panel, no oficial**: no es el contador de ChatGPT, Gemini, DeepSeek ni de ningún otro servicio, y no conoce tu cuota real restante en cada cuenta.
- Sirve como referencia para repartir el trabajo y no agotar siempre la misma cuenta. El límite que manda es siempre el que muestre cada servicio en tu cuenta.

### Historial con herramientas

Todas tus misiones quedan en el **historial** del panel, con herramientas para trabajar sobre ellas:

- Ver misiones anteriores y su resultado (resumen y detalle).
- **Cancelar** una misión que está corriendo.
- **Reintentar solo las bloqueadas** de una misión anterior.
- **Exportar** el resultado de una misión.
- Ver el panel en **pantalla completa**.
- Copiar el resultado final con un toque.

### Memoria del proyecto

En la sección **Memoria** guardás una vez el contexto permanente de tu proyecto y se incluye solo en cada misión nueva, sin repetirlo en cada orden. Podés editarlo o borrarlo cuando quieras. Nunca guardes contraseñas ahí.

### Roles decididos por Muse

No configurás roles: en cada misión, Muse comandante decide el rol concreto de cada IA según tu orden y la fortaleza de cada una, y lo deja claro en el plan y en la tarea de cada paso.

### Misiones programadas

En la sección **Programadas** dejás una orden para una hora o para cada día, en Equipo Real o Rápido, con debate opcional. Podés pausarla, reactivarla o borrarla, y hay un **tope diario** configurable para cuidar tus mensajes gratis. Como el panel no tiene un reloj de fondo propio, una programación corre en la primera revisión del panel después de su hora, si no hay otra misión trabajando ni se pasó el tope diario.

### Verificación de fuentes

Antes de cerrar, el comandante revisa datos, precios, fechas, cifras y enlaces afirmados por el equipo. El resultado cierra con una sección **Verificación de fuentes** que separa lo confirmado (con fuente real), lo dudoso y lo no comprobado. Nunca se inventan fuentes ni enlaces.

### Exportar en PDF

Además de Markdown, cada misión se puede **exportar en PDF** desde el resultado, listo para compartir o guardar en el teléfono. El PDF se genera en el propio teléfono, sin subir tu resultado a ningún servicio.

### Tema claro y oscuro

En **Ajustes**, el botón **Tema claro / Tema oscuro** cambia la interfaz y recuerda tu elección. La interfaz es normal, tipo chat: encabezado «Muse esperando», menú con iconos en círculos de colores (**Chat, Equipo, Programadas, Memoria, Historial y Ajustes**), chat grande visible y caja de orden en píldora con **+**, micrófono y enviar. Sin etapas numeradas.

### Ronda 3: conversaciones, favoritos, estilo y compartir

- **Conectar guiado:** cada IA, activa o apagada, tiene botón **Conectar** que guía el ingreso en su pantalla oficial. El semáforo se pone verde solo cuando la sesión queda verificada; no hay marcado manual de «lista».
- **Conversaciones por proyecto:** botón **＋ Nueva** en Chat para separar proyectos. Cada conversación guarda su memoria, misiones e historial sin mezclar temas; una conversación con misiones no se borra.
- **Compartir:** botones para compartir el resumen o el PDF por WhatsApp u otra app; si el teléfono no comparte directo, copia el texto o descarga el PDF y lo avisa.
- **Favoritos:** estrella ☆/★ en misión e historial, con filtro «Solo favoritos».
- **Largo y tono:** por misión y programada elegís respuesta corta, normal o detallada y tono simple, técnico o ventas; Muse lo aplica a todo el equipo.
- **Progreso claro:** barra con pasos, porcentaje, tiempo transcurrido, paso actual y cancelar grande.

### Aviso al terminar

Cuando una misión termina —bien, con bloqueos o cancelada— el panel te muestra un **aviso de fin** con el estado final, para que no tengás que estar mirando la pantalla mientras el equipo trabaja. Si alguna IA quedó bloqueada, el aviso lo indica y podés reintentar solo esa parte.

---

## Ética de cuentas

Este panel trabaja con **tus** cuentas. Para cuidarlas, estas reglas no se negocian:

- **Solo cuentas propias.** Conectá únicamente cuentas que sean tuyas. Nada de cuentas de otras personas, cuentas prestadas ni cuentas falsas.
- **Inicio de sesión solo en pantallas oficiales.** Las contraseñas se escriben únicamente en la página oficial de cada servicio (las de la tabla de arriba). **Nunca** en el panel y **nunca** en el chat con tu Muse.
- **Respetar los límites gratuitos y los términos de cada servicio.** El panel consulta tus cuentas a un ritmo normal, como lo haría una persona. Si un servicio marca un límite, se espera; no se busca la forma de saltarlo.
- **Nada de spam ni evasión.** No usar el equipo para envíos masivos, mensajes no deseados, crear cuentas en cadena, evadir bloqueos o límites, ni ninguna automatización abusiva que ponga en riesgo tus cuentas o viole los términos de los servicios.
- **Bloqueado se muestra como bloqueado, con su motivo.** Si una IA no pudo responder —sesión caída, límite alcanzado, verificación pendiente—, su tarjeta lo dice claramente.
- **Nunca inventar respuestas.** Ninguna respuesta se atribuye a una IA que no la dio. En modo Rápido, el trabajo de tu Muse se identifica como suyo.
- **Aprobación antes de envíos externos.** El equipo prepara, analiza y propone, pero cualquier acción hacia afuera —enviar un mensaje a un tercero, publicar, comprar, borrar algo— se detiene y te pide tu aprobación explícita antes de ejecutarse. Nada sale sin tu sí.

---

## Límites honestos

Para que no haya sorpresas, esto es lo que el panel **no** puede prometer:

- **Las sesiones se caen.** Cada servicio puede cerrar tu sesión, pedir verificación o cambiar su pantalla sin aviso. Cuando pase, el semáforo lo muestra en rojo o amarillo y toca volver a iniciar sesión en la pantalla oficial.
- **Los límites gratuitos mandan.** Cada cuenta gratuita tiene su cuota (mensajes, archivos, velocidad). El panel la cuida —preguntas cortas, resúmenes, no repetir lo ya respondido—, pero no la elimina ni la salta. Si una cuenta se agota, esa IA queda bloqueada hasta que el servicio libere cuota.
- **El navegador del comandante es separado del de tu teléfono.** Tu Muse comanda las IAs desde su propio navegador, no desde el Chrome de tu teléfono. Por eso el inicio de sesión se hace en las pantallas que te guía el comandante: estar conectado en tu teléfono no significa estar conectado en el navegador del comandante, y al revés.
- **Los adjuntos pueden no ser visibles para algunas IAs.** Según el servicio, el tipo de archivo y la cuenta gratuita, una IA puede no aceptar o no poder leer un adjunto. El resultado indica quién lo vio y quién no.
- **La voz depende de tu navegador.** El dictado y la lectura en voz alta usan las funciones de voz de tu navegador y tu teléfono, con tu permiso de micrófono. En navegadores sin soporte, simplemente no aparecen o no funcionan, y el panel se usa escribiendo.
- **El contador de uso es solo del panel.** No refleja la cuota oficial restante en cada servicio (ver [Contador de uso del panel](#contador-de-uso-del-panel)).
- **No hay plantillas.** El panel no trae órdenes prehechas ni plantillas de mensajes: cada orden la escribís vos. Esto es una decisión de diseño, no una función faltante.
- **La calidad depende de las IAs y de tu orden.** El comandante contrasta y sintetiza, pero cada IA puede equivocarse. Para decisiones importantes, revisá el detalle y las fuentes antes de actuar.

---

## En resumen

1. Descargás el ZIP, lo adjuntás a un chat nuevo con tu Muse y pegás el mensaje de [`INSTALAR.md`](INSTALAR.md).
2. Conectás ChatGPT, Gemini y DeepSeek en sus pantallas oficiales (y, solo si querés, encendés alguna opcional).
3. Abrís el panel, tocás **Probar conexión** y mandás tu orden escrita por vos, dictada por voz o con adjuntos.
4. El equipo trabaja en **Equipo Real** o en **Rápido**, con semáforo de sesiones, reintento de bloqueadas, debate si lo pedís, resumen + detalle, contador de uso del panel, historial con herramientas, aviso al terminar, memoria del proyecto, roles decididos por Muse, misiones programadas, verificación de fuentes, exportar en PDF, tema claro/oscuro, conversaciones por proyecto, favoritos, largo/tono, compartir y progreso claro.

Proyecto original de **OFFTEC / Mcsd7**: <https://github.com/Mcsd7/offtec-painel-equipe-ias>
Fork de Lenner, en español, con el equipo ampliado.
