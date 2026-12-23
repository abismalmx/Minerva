# Minerva — Guía de usuario

<div align="center">

<a href="user-guide.en.md">English</a> | **Español** · [README](../README.es.md) · [Guía de desarrollo](developer-guide.es.md)

</div>

---

## Cómo leer esta guía

Este manual está escrito para lectores, no para programadores. Explica qué hace
Minerva, cómo instalarla y cómo se hace cada tarea paso a paso.

- La **negrita** marca algo que se pulsa o se escribe.
- El `monoespaciado` marca un archivo, una carpeta o una tecla.
- Cada procedimiento termina con lo que deberías ver, para saber si funcionó.
- Las secciones 1–3 explican las ideas. De la 4 a la 9 es el uso diario. Las
  secciones 10–13 cubren sincronización, respaldos y ajustes. De la 14 a la 18 es
  material de referencia.

---

## Índice

1. [Qué es Minerva (y qué no es)](#1-qué-es-minerva-y-qué-no-es)
2. [Glosario](#2-glosario)
3. [Antes de empezar](#3-antes-de-empezar)
4. [Instalar Minerva](#4-instalar-minerva)
5. [Primer arranque: la biblioteca](#5-primer-arranque-la-biblioteca)
6. [Añadir y organizar libros](#6-añadir-y-organizar-libros)
7. [Leer un libro](#7-leer-un-libro)
8. [Tomar notas](#8-tomar-notas)
9. [Personajes, conceptos y consultas](#9-personajes-conceptos-y-consultas)
10. [Sincronizar entre tus equipos](#10-sincronizar-entre-tus-equipos-opcional)
11. [Respaldos y restauración](#11-respaldos-y-restauración)
12. [Ajustes](#12-ajustes)
13. [Dónde viven tus datos](#13-dónde-viven-tus-datos)
14. [Atajos de teclado](#14-atajos-de-teclado)
15. [Preguntas frecuentes](#15-preguntas-frecuentes)
16. [Problemas frecuentes](#16-problemas-frecuentes)
17. [Límites conocidos](#17-límites-conocidos)
18. [Documentos relacionados](#18-documentos-relacionados)

---

## 1. Qué es Minerva (y qué no es)

Minerva es un lector de EPUB para escritorio Linux y para teléfonos o tabletas
Android. Abres un libro y, al lado, tienes un cuaderno: notas de todo el libro,
notas pegadas a una frase, resaltados, etiquetas y un fichero de personajes y
conceptos que vas conociendo.

**La analogía del papel y el lápiz.** Piensa en un libro impreso, un cuaderno, un
bloc de notas adhesivas y una caja de fichas. Minerva junta las cuatro cosas en
una sola ventana: el libro, el cuaderno, una nota adhesiva en el párrafo exacto
que seleccionaste y fichas de personas e ideas que quedan marcadas en el texto.

### Qué gestiona Minerva

- Tu **biblioteca**: los EPUB que importas, sus portadas y tu progreso.
- Tus **anotaciones**: resaltados, notas ancladas a un pasaje y apuntes libres de
  estudio, todos ligados al libro.
- Tu **capa de estudio**: personajes, conceptos, lugares y términos con
  descripción y avatar.
- Tus **ajustes de lectura**: tema, tipografía, efecto de paso de página y ayudas,
  recordados por dispositivo.

### Qué no hace Minerva

- No quita el DRM. Si compraste un libro protegido, Minerva no puede abrirlo.
- No vende, presta ni descarga libros. Tú aportas tus archivos `.epub`.
- No guarda tu biblioteca en la nube. Solo la sincronización opcional y cifrada
  intercambia datos entre tus propios equipos.
- No rastrea lo que lees. No hay analítica, ni cuenta, ni peticiones de fondo.

---

## 2. Glosario

| Término | Qué significa en Minerva |
| --- | --- |
| **Biblioteca** | La rejilla o lista de libros importados, con portadas, progreso y tiempo de lectura. |
| **Estantería** | Un grupo con nombre. Un libro pertenece como mucho a una estantería. |
| **EPUB** | El formato de libro electrónico abierto que lee Minerva: un ZIP con HTML dentro, metadatos y portada. |
| **CFI** | *Canonical Fragment Identifier*: la dirección precisa de una posición dentro de un EPUB. Minerva la usa para devolverte al párrafo exacto de una nota. |
| **Resaltado** | Una marca de color sobre el texto, en cinco colores predefinidos más personalizados. |
| **Nota** | Un comentario anclado a un pasaje. Conserva una cita pulsable que vuelve al texto. |
| **Apunte** | Una nota libre de todo el libro o de un capítulo, sin anclaje. |
| **Entidad** | Un personaje, concepto, lugar o término guardado con descripción y avatar. Aparece marcado en el texto. |
| **Inspector** | El panel lateral donde consultas palabras y artículos y gestionas entidades. |
| **Contraseña maestra** | La única contraseña que deriva tus claves de cifrado. Nunca se guarda ni se envía. |
| **Relay / Blossom** | Servidores públicos que solo usa la sincronización: los relays Nostr llevan eventos cifrados pequeños y los servidores Blossom, archivos cifrados. |
| **Respaldo** | Un JSON con todos tus registros más copias de libros, portadas y avatares, escrito en una carpeta que eliges. |
| **Vista previa web** | La misma interfaz en un navegador, con los datos en IndexedDB en lugar de SQLite. Útil para probar la interfaz sin instalar la app de escritorio. |

---

## 3. Antes de empezar

### Lista de comprobación

- [ ] Un equipo Linux de escritorio (x86_64) o un dispositivo Android (ARM64).
- [ ] Al menos un archivo `.epub` **sin DRM** para probar.
- [ ] Opcional: internet, para consultas a Wikipedia/diccionario y para
      sincronizar.
- [ ] Opcional: una carpeta fuera del directorio de datos donde quepan los
      respaldos.
- [ ] Para actualizar en Android: la misma clave de firma que la app instalada.

### Requisitos

| Objetivo | Necesita |
| --- | --- |
| Compilar para escritorio | Node.js 20+, Rust 1.94+ y las dependencias de sistema de Tauri |
| Compilar para Android | JDK 21, Android SDK, NDK 28 y `adb` |
| Solo leer | Nada más: ni cuenta ni conexión |

---

## 4. Instalar Minerva

Minerva se distribuye como AppImage para Linux y como APK para Android. Los dos
los produce en local `npm run release:local` y se guardan en `out/releases/` con
un archivo `.sha256` al lado de cada paquete.

### 4.1 Escritorio (Linux, AppImage)

1. Consigue `Minerva_<versión>_amd64.AppImage`.
2. Abre una terminal en la carpeta que lo contiene.
3. Dale permiso de ejecución y ábrelo:

   ```bash
   chmod +x Minerva_*_amd64.AppImage
   ./Minerva_*_amd64.AppImage
   ```

4. Se abre la biblioteca. En el primer arranque ya contiene los libros de
   demostración incluidos con la aplicación.

**Para actualizar sin perder datos**, usa `npm run install:update -- appimage`.
Sustituye el binario en la ruta a la que apunta tu entrada de escritorio
(`~/.local/share/applications/minerva.desktop`, o `MINERVA_APPIMAGE_PATH`) y
deja tus datos en `~/.local/share/minerva`.

### 4.2 Android (APK)

1. Consigue `Minerva_<versión>_arm64-v8a.apk`.
2. Conecta el dispositivo e instálalo:

   ```bash
   adb install -r Minerva_*_arm64-v8a.apk
   ```

3. Abre Minerva desde el lanzador.

**Actualizar:** el APK nuevo debe estar firmado con la misma clave y tener un
`versionCode` mayor. `npm run install:update -- apk` comprueba ambas cosas antes
de instalar. Si la clave es distinta, Android pide desinstalar primero, y eso
borra los datos de la aplicación: exporta un respaldo antes.

### 4.3 Desde el código

```bash
npm install
npm run tauri dev
```

Solo interfaz, sin Rust:

```bash
npm run dev     # luego abre http://localhost:1420
```

### 4.4 ¿Cómo sé que funcionó?

- La ventana muestra la biblioteca de Minerva con un riel de iconos a la izquierda
  y una cabecera.
- El libro de demostración se abre y su texto se compone con el tema marfil y
  bronce.
- `Esc` desde el lector vuelve a la biblioteca.

Si la ventana está en blanco en la vista previa web, comprueba que el servidor de
desarrollo está en el puerto 1420; `strictPort` hace que Vite falle en lugar de
moverse a otro puerto.

---

## 5. Primer arranque: la biblioteca

La biblioteca es la pantalla inicial. Importan tres zonas:

| Zona | Qué hay |
| --- | --- |
| **Riel izquierdo** | Navegación entre biblioteca, ajustes y el libro actual. |
| **Cabecera** | **Añadir libro**, **Respaldo**, **Sincronización** y acceso a ajustes. |
| **Barra de estanterías** | **Todas**, **Sin estantería**, cada estantería con su contador y **Nueva estantería**. |

Debajo de la barra están los libros:

- La **celda destacada** es tu última lectura, con su porcentaje y su tiempo de
  lectura.
- El resto de la colección sigue con la portada real, el título, el autor, el
  progreso y la estantería a la que pertenece.
- El selector de rejilla/lista se recuerda entre sesiones.
- El control de orden alterna entre recientes, título y progreso.

**Abrir un libro** es un clic. La dirección pasa a `#/libro/<id>`, así que el
botón atrás del navegador y los enlaces directos funcionan en la vista previa;
`Esc` vuelve a la biblioteca y devuelve el foco a la tarjeta de la que saliste.

---

## 6. Añadir y organizar libros

### 6.1 Importar

1. Pulsa **Añadir libro**.
2. Selecciona uno o varios archivos `.epub`. La selección múltiple funciona en
   escritorio, en Android y en la vista previa web.
3. Confirma. Un solo aviso informa cuántos libros se añadieron, cuántos ya estaban
   en la biblioteca y cuáles fallaron.

**Resultado esperado:** los libros nuevos aparecen con su portada, título y autor
reales. Un archivo repetido se informa como tal y no se añade dos veces, porque
los libros se identifican por su hash SHA-256.

Un archivo roto nunca detiene el lote: Minerva lo informa e importa el resto.

### 6.2 Estanterías

1. Pulsa **Nueva estantería**, escribe un nombre y confirma.
2. Usa el botón de carpeta de una tarjeta (o del libro destacado) para elegir su
   estantería.
3. Para renombrar o eliminar una estantería, usa el menú **⋯** de la píldora, o el
   clic derecho / la pulsación larga sobre ella.

Eliminar una estantería no elimina libros: simplemente quedan *sin estantería* y
el filtro vuelve a **Todas**.

### 6.3 Borrar un libro

El botón de papelera de una tarjeta pide confirmación en dos pasos. Borrar quita
el libro y su copia local. Tus notas se quedan en la base de datos, porque pueden
seguir siendo útiles y forman parte de tu registro de estudio.

---

## 7. Leer un libro

El lector ocupa toda la ventana. Una barra superior agrupa las herramientas; el
texto lo compone el motor Foliate-js con tu tema aplicado al propio libro, no
solo a la interfaz.

### 7.1 Moverse

| Acción | Cómo |
| --- | --- |
| Página siguiente | `→`, `PageDown` o clic en el margen derecho |
| Página anterior | `←`, `PageUp` o clic en el margen izquierdo |
| Sección siguiente | Espacio |
| Volver a la biblioteca | `Esc` o la flecha de vuelta |
| Índice | El botón de índice de la barra; elegir una entrada salta allí |
| Volver a donde estabas | **Volver al punto de lectura**, disponible tras saltar desde el índice, la búsqueda, los marcadores, las notas o los enlaces internos |

En ventanas suficientemente anchas, el lector compone una doble página. La
paginación se muestra por sección, en el pie.

### 7.2 Buscar dentro del libro

1. Pulsa `F` (o `Ctrl/Cmd+F`) para abrir el panel de búsqueda.
2. Escribe una palabra. Las coincidencias de todo el libro se listan con su
   contexto y se pintan en el texto.
3. Usa `Enter` / `Shift+Enter` (o las flechas) para recorrerlas y pulsa una para
   saltar a ella.

### 7.3 Marcadores

Pulsa `M` (o usa el control de marcador) para marcar la posición actual. El panel
de marcadores los lista con **Ir** y borrado en dos pasos. Los marcadores se
guardan por dispositivo y no se sincronizan.

### 7.4 Seleccionar texto: resaltados y notas

1. Selecciona texto con el ratón o con pulsación larga.
2. La barra de selección ofrece:
   - **Colores de resaltado** — cinco predefinidos (amarillo, verde, azul, rosa y
     morado) y un selector personalizado que recuerda tus últimos cuatro.
   - **RAE** — consulta la palabra en el diccionario (solo palabras sueltas).
   - **Wikipedia** — busca la selección en Wikipedia.
   - **Anotar** — escribe una nota anclada a este pasaje (**Abrir nota** si ya
     tiene una).
   - **Guardar** — crea una entidad a partir de la selección.
3. Al pulsar un resaltado existente se abren sus acciones: cambiar el color, abrir
   su nota o quitarlo.

**Resultado esperado:** los resaltados se dibujan sobre el texto mediante la capa
de superposición del motor y sobreviven a cerrar y reabrir el libro.

### 7.5 Notas al pie e imágenes

- Los enlaces de nota al pie abren una ventana temada con la nota; puedes seguir
  sus propios enlaces y volver al texto.
- Al pulsar una imagen se abre un visor con zoom de 1× a 4× y arrastre para
  desplazarte.

### 7.6 Apariencia: tipografía, temas y paso de página

**Tipografía (botón Aa).** Familia entre Literata, EB Garamond, Inter y Atkinson
Hyperlegible; tamaño; interlineado; justificación; guionado; espaciado entre
párrafos; espaciado entre letras; y el modo de lectura (paginado o continuo). Las
cuatro familias van incluidas en la aplicación: ninguna fuente se descarga de un
CDN.

**Temas.** Claro (marfil y bronce), sepia, oscuro, OLED (negro real), automático y
uno personalizado en el que eliges fondo, tinta y acento, con aviso cuando el
contraste baja de 3:1. El tema se aplica al texto del libro, a la ventana de notas
al pie, a la de artículos y a la de «Acerca de este libro».

**Efectos de paso de página.** Instantáneo, deslizar, fundido, cubrir, voltear y
«libro real». Se eligen en el lector o en **Ajustes → Lectura**. Si el sistema
pide movimiento reducido, Minerva fuerza el *instantáneo*.

### 7.7 Ayudas de lectura

- **Regla de lectura**: resalta la línea en la que estás.
- **Modo párrafo**: atenúa todo menos el párrafo actual.
- **Auto-scroll**: avanza de forma continua a la velocidad que elijas y se pausa
  mientras interactúas.
- **Acerca de este libro**: título, autor, idioma, capítulos, tamaño, la fecha en
  que se añadió y el tiempo que llevas leído.

---

## 8. Tomar notas

Abre el cuaderno con `Ctrl/Cmd+B`. Tiene dos pestañas, cada una con su contador:

### 8.1 Cuaderno — apuntes libres de estudio

1. Elige la pestaña **Cuaderno**.
2. Pulsa **Nuevo apunte**.
3. Escribe con el editor de texto enriquecido. Las notas se guardan solas mientras
   escribes.

Úsalo para resúmenes de capítulo, ideas o preguntas que no dependen de una frase
concreta.

### 8.2 Notas — notas ancladas a un pasaje

1. Selecciona texto en el libro y pulsa **Anotar** en la barra de selección
   (también puedes partir de un resaltado existente).
2. Escribe la nota y cierra el editor.

La nota conserva una **cita pulsable**. Al pulsarla vuelves al CFI exacto donde se
creó, incluso después de cerrar el libro.

### 8.3 Etiquetas

Crea etiquetas jerárquicas desde el campo de etiquetas (los niveles se separan al
escribir) y filtra el cuaderno con la lista de etiquetas. Las etiquetas forman
parte de la capa de estudio y se sincronizan cuando la sincronización está
activada.

### 8.4 Exportar

Cada pestaña tiene un botón **Exportar** que escribe un archivo Markdown `.md`
con las notas de esa sección. En escritorio eliges el destino con el diálogo
nativo; en la vista previa web, el archivo se descarga.

---

## 9. Personajes, conceptos y consultas

### 9.1 Crear una entidad

1. Selecciona el nombre en el texto y pulsa **Guardar** en la barra de selección,
   o usa el panel del inspector.
2. Elige el tipo: **personaje**, **concepto**, **lugar** o **término**.
3. Añade una descripción.
4. Escoge un avatar entre las sugerencias de Wikimedia Commons. Se muestran el
   autor y la licencia de la imagen antes de guardarla.

**Resultado esperado:** la entidad aparece en el inspector y sus apariciones quedan
marcadas en el texto con un subrayado sutil del color de acento. Al pasar el
cursor o pulsar una marca se abre su ficha.

### 9.2 Consulta al diccionario

Selecciona una palabra suelta y pulsa **RAE**. El panel muestra acepciones y
etimología, con Wikcionario como respaldo. Los resultados se cachean en local, lo
que además te protege del límite diario del servicio público (unas 100 peticiones
al día). Si tienes una clave de desarrollador, pégala en los ajustes de consulta
(el campo acepta un `X-API-Key`).

### 9.3 Wikipedia

Selecciona texto y pulsa **Wikipedia**, o usa la búsqueda del inspector. El
artículo se abre **dentro del lector**, en una ventana temada:

- Navega entre artículos sin salir del libro.
- Selecciona texto dentro del artículo para crear una entidad nueva o **ampliar**
  el concepto desde el que lo abriste.
- Lo que se guarda es texto plano; las citas e índices propios del artículo no se
  importan.

Las dos consultas solo se ejecutan al pulsar el botón. No se descarga nada en
segundo plano.

---

## 10. Sincronizar entre tus equipos (opcional)

La sincronización está **apagada por defecto**. Con ella apagada, Minerva no hace
ninguna petición de red.

### 10.1 Qué se sincroniza

Libros (el contenido cifrado), progreso de lectura, resaltados, notas, entidades,
estanterías y sus asignaciones. Los marcadores y las estadísticas de lectura se
quedan en el equipo que los creó.

### 10.2 Activarla

1. Abre **Sincronización** desde la cabecera de la biblioteca.
2. Elige una **contraseña maestra** y repítela. Cifra todo y nunca se guarda ni se
   envía. No hay recuperación: si la pierdes, los datos ya sincronizados no se
   pueden descifrar.
3. Pon nombre a este equipo, por ejemplo «Portátil» o «Móvil».
4. Pulsa **Activar sincronización**. El primer equipo muestra un **código de
   vinculación** y un **QR**.

### 10.3 Vincular un segundo equipo

1. Instala Minerva en el otro equipo y abre **Sincronización**.
2. Escribe la **misma contraseña maestra**.
3. Teclea el código de vinculación o escanea el QR con la cámara. Si no hay cámara
   o niegas el permiso, Minerva te indica que pegues el código manualmente.
4. Confirma. El código caduca a los 120 segundos y se regenera mientras está en
   pantalla; un código demasiado antiguo se rechaza con 30 segundos de margen de
   reloj.

### 10.4 Día a día

Los cambios viajan solos: una mutación se agrupa unos 250 ms y, si sigues
escribiendo, se envía como muy tarde 1,2 s después. Una suscripción viva lo
entrega al otro equipo de inmediato y los envíos fallidos se reintentan con
backoff. **Sincronizar ahora** fuerza una puesta al día, por ejemplo tras estar
desconectado.

### 10.5 Servidores avanzados

En **Servidores avanzados** puedes sustituir los relays Nostr y los servidores
Blossom por defecto, uno por línea (`wss://…` y `https://…`). Los valores por
defecto son servicios públicos gratuitos. Los relays guardan los eventos cerca de
siete días; los blobs que caducan se resuben entre pares cuando hacen falta.

### 10.6 Dispositivos vinculados y desvinculación

El panel lista los equipos que han enviado una señal de actividad, con un estado
de conexión estimado. **Desvincular** envía una orden a ese equipo y bloquea sus
nuevas actualizaciones en los equipos que reciben la orden; el destinatario
conserva su biblioteca local.

Para un **equipo perdido**:

1. Reúne en un equipo de confianza los cambios que quieras conservar.
2. Usa **Olvidar clave en este equipo**.
3. Crea un grupo de sincronización nuevo con otra contraseña maestra.
4. Vincula solo los equipos de confianza con el código nuevo.

La clave anterior sigue permitiendo leer los datos que el equipo perdido ya
descargó, así que trata el grupo viejo como comprometido.

---

## 11. Respaldos y restauración

### 11.1 Elegir carpeta

Abre **Respaldo** y elige una carpeta. Mantenla **fuera** del directorio de datos
de la aplicación: eso es lo que hace que una copia sobreviva a desinstalarla.

En Android, el selector del sistema (Storage Access Framework) pide acceso. En
Android 11 y posteriores eso significa conceder acceso a *todos los archivos*; el
panel abre la pantalla de ajustes correspondiente, comprueba el resultado al
volver y, si lo rechazas, cae a una carpeta interna con un aviso.

### 11.2 Qué contiene un respaldo

- Un archivo **JSON** con todos los registros.
- `assets/libros` — una copia de cada EPUB.
- `assets/portadas` — una copia de cada portada.
- `assets/entidades` — una copia de cada avatar.

### 11.3 Copias automáticas y retención

Cada cambio local —incluido uno recibido por sincronización— programa una copia
dos segundos después. La copia automática más reciente se reescribe mientras tenga
menos de 12 horas, así que se generan como mucho dos archivos nuevos al día:

| Antigüedad de la copia | Qué se conserva |
| --- | --- |
| Últimos 3 días | La copia más nueva de cada medio día |
| De 4 a 35 días | Una copia al día |
| Más de 35 días o más de 30 copias | Se recicla |

**Respaldar ahora** escribe una copia manual con el sufijo `-manual`. Las copias
manuales nunca se reciclan; solo las borras tú.

### 11.4 Restaurar

1. Abre **Respaldo** y elige una copia de la lista.
2. Pulsa **Restaurar** y confirma.

Restaurar **mezcla**: un registro solo se pisa si la copia del respaldo es más
reciente, los libros ya presentes conservan su archivo y no se borra nada local.
Deliberadamente no es un retroceso destructivo.

### 11.5 Mudarte a otro equipo

Dos opciones, ambas seguras:

- **Respaldo**: copia la carpeta de respaldo al equipo nuevo y restaura allí.
- **Carpeta de datos**: cierra Minerva y copia `$APPDATA/minerva` (ver sección 13)
  con la aplicación cerrada.

---

## 12. Ajustes

| Sección | Qué controla |
| --- | --- |
| **Lectura** | Animación al pasar página. La tipografía, los márgenes y el interlineado se ajustan dentro del libro, con el botón Aa. |
| **Tema** | Claro, sepia, oscuro, OLED, automático o personalizado; se muestra el actual y puedes abrir el selector. |
| **Sincronización** | Abre el panel de sincronización. Permanece desactivada hasta que la actives. |

Los cambios del lector se recuerdan y se aplican a todos los libros que abras
después.

---

## 13. Dónde viven tus datos

| Ruta | Contenido |
| --- | --- |
| `$APPDATA/minerva/minerva.db` | Base de datos SQLite con todos los registros |
| `$APPDATA/minerva/books/` | Copias de los EPUB importados |
| `$APPDATA/minerva/covers/` | Portadas extraídas |
| `$APPDATA/minerva/entities/` | Avatares de entidades |

`$APPDATA` es `app_data_dir`: `~/.local/share/minerva` en Linux,
`~/Library/Application Support/minerva` en macOS y `%APPDATA%\minerva` en
Windows.

**Desinstalar la aplicación no borra esta carpeta** en Linux, pero un gestor de
paquetes o una limpieza manual sí pueden hacerlo. Tu carpeta de respaldo es la
copia duradera.

---

## 14. Atajos de teclado

| Tecla | Acción |
| --- | --- |
| `→` / `PageDown` | Página siguiente |
| `←` / `PageUp` | Página anterior |
| Espacio | Sección siguiente |
| `F` | Buscar dentro del libro |
| `Ctrl/Cmd+F` | Buscar dentro del libro (desde cualquier estado) |
| `Enter` / `Shift+Enter` | Coincidencia siguiente / anterior mientras buscas |
| `M` | Marcar la posición actual |
| `Ctrl/Cmd+B` | Mostrar u ocultar el cuaderno |
| `Ctrl/Cmd+I` | Mostrar u ocultar el inspector |
| `Esc` | Cerrar un panel, un diálogo o el libro |

---

## 15. Preguntas frecuentes

**¿Minerva funciona sin conexión?**
Sí. Leer, anotar, resaltar, crear entidades y respaldar funcionan sin red. Solo
las consultas a Wikipedia/diccionario y la sincronización necesitan conexión, y
ambas son acciones explícitas.

**¿Dónde se guardan mis libros?**
En `$APPDATA/minerva/books/`, con los metadatos en `minerva.db`. Importar copia
el archivo; el original que seleccionaste no se toca.

**¿Puedo abrir libros con DRM?**
No. Minerva lee archivos EPUB 2 y EPUB 3 estándar y sin protección.

**¿Pierdo mis notas si borro un libro?**
Borrar quita el libro y su copia de archivo. Las notas y los resaltados siguen en
la base de datos. Además, un respaldo te permite recuperar el resto.

**¿Puedo usar la misma biblioteca en dos ordenadores?**
Usa la sincronización (cifrada y automática) o copia la carpeta de datos con la
aplicación cerrada. Copiarla mientras corre el riesgo de obtener un SQLite
inconsistente.

**¿Qué pasa si olvido la contraseña maestra?**
No hay recuperación. Los registros ya cifrados y subidos no se pueden descifrar
sin ella. Tu biblioteca **local** sigue funcionando, porque no está cifrada en
reposo; puedes activar un grupo nuevo con otra contraseña.

**¿La sincronización manda mis libros a una empresa?**
Envía blobs cifrados a servidores Blossom públicos y eventos cifrados pequeños a
relays Nostr públicos. Solo ven cifrado, tamaños rellenados a bloques y tiempos
aproximados.

**¿Por qué pide permiso de cámara?**
Solo para escanear el QR de vinculación. Si lo niegas, puedes pegar el código.

**¿Por qué Android pide acceso a todos los archivos?**
Solo para escribir respaldos en la carpeta que elijas. Si lo niegas, los respaldos
pasan a una carpeta interna.

**¿Puedo exportar mis notas?**
Sí: cada pestaña del cuaderno exporta Markdown. El mismo contenido está dentro del
JSON del respaldo.

**¿Funciona en iPhone o Windows?**
Los paquetes preparados son para Linux x86_64 y Android ARM64. Tauri puede
compilar otros objetivos de escritorio desde el código, pero los scripts de
release no los ejercitan.

---

## 16. Problemas frecuentes

| Síntoma | Causa | Qué hacer |
| --- | --- | --- |
| Un libro no se importa | EPUB inválido, dañado o protegido con DRM | Prueba otro archivo; el resumen de importación nombra el que falló. |
| Falta la portada | El libro no trae imagen de portada | Minerva dibuja una cubierta grabada a partir del título. |
| El texto se ve muy pequeño o muy grande | El tamaño es por dispositivo | Ajusta con el botón Aa; el valor se mantiene entre libros. |
| La búsqueda no encuentra nada | El texto es una imagen (libro escaneado) o tiene una codificación rara | Usa una fuente con texto real; Minerva busca texto, no imágenes. |
| Falla la consulta al diccionario | Límite diario del servicio público de la RAE | Inténtalo más tarde, busca en Wikipedia o configura una clave de desarrollador. |
| La ventana de Wikipedia está vacía | Sin conexión o el título no existe | Comprueba la conexión y prueba el título exacto. |
| La sincronización no llega al otro equipo | Contraseña distinta, versión incompatible o equipo desconectado | Verifica la contraseña en ambos, mira el estado en la lista de dispositivos y pulsa **Sincronizar ahora**. |
| El código de vinculación se rechaza | Caducó (120 s) | Lee el código nuevo en el primer equipo. |
| No aparece ningún respaldo | La carpeta no existe, no admite escritura o se retiró el permiso | Vuelve a elegir la carpeta; en Android concede el acceso de nuevo. |
| La actualización del APK no se instala | Clave de firma distinta o `versionCode` menor | Exporta un respaldo y luego desinstala e instala el APK nuevo. |
| El lector aparece en blanco tras una actualización | Se perdió un guard del motor vendorizado en el mantenimiento | Reinstala el paquete; es un problema de desarrollo, ver la guía de desarrollo. |

---

## 17. Límites conocidos

- **Sin soporte de DRM.**
- **Los marcadores y las estadísticas de lectura son locales** y no se
  sincronizan.
- **La sincronización necesita red**; los relays retienen eventos cerca de siete
  días, así que un equipo desconectado más tiempo depende de barridos bajo
  demanda.
- **Límite del diccionario público**: unas 100 peticiones diarias a la RAE sin
  clave.
- **El iframe de lectura necesita `allow-scripts` junto a `allow-same-origin`**,
  algo que algunos navegadores avisan en la consola; los scripts del EPUB se
  eliminan antes de renderizar y la CSP de la app bloquea scripts remotos.
- **La doble página necesita anchura**: por debajo de un área de lectura amplia,
  el lector usa una sola columna.
- **No hay paquete para iOS, Windows ni macOS** generado por los scripts de
  release.

---

## 18. Documentos relacionados

- [README](../README.es.md) · [README (inglés)](../README.md)
- [Guía de desarrollo](developer-guide.es.md) · [Developer guide (English)](developer-guide.en.md)
- [Avisos de terceros](../THIRD-PARTY-NOTICES.md)
- [Licencia](../LICENSE)
