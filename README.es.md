<div align="center">

<img src="docs/assets/minerva-logo.png" alt="Minerva" width="140" height="140" />

# Minerva — lector de libros EPUB

[![Tauri](https://img.shields.io/badge/Tauri-v2-24C8DB?logo=tauri&logoColor=white)](https://tauri.app)
[![React](https://img.shields.io/badge/React-19-61DAFB?logo=react&logoColor=black)](https://react.dev)
[![Licencia](https://img.shields.io/badge/Licencia-AGPL--3.0-blue.svg)](LICENSE)
[![Privacidad](https://img.shields.io/badge/Privacidad-sin%20telemetr%C3%ADa-brightgreen)](#privacidad-y-modelo-de-seguridad)
[![Pruebas de seguridad](https://img.shields.io/badge/Pruebas%20de%20seguridad-incluidas-blue)](#pruebas-de-seguridad-incluidas)
[![Plataformas](https://img.shields.io/badge/Plataformas-Linux%20%C2%B7%20Android-lightgrey)](#instalación)

**Análisis de versiones:** [![VirusTotal](https://img.shields.io/badge/VirusTotal-informe%20APK-394EFF?logo=virustotal&logoColor=white)](https://www.virustotal.com/gui/file/d0473ce06946c808555fd292c264599a234cc2cd3bf24c007a2e44fc03599750?nocache=1) [![VirusTotal](https://img.shields.io/badge/VirusTotal-informe%20AppImage-394EFF?logo=virustotal&logoColor=white)](https://www.virustotal.com/gui/file/0d236916b6d7045117926b00330acfd1202ddbd4d7fd4af5b842f3dac8ab1d10?nocache=1) [![VirusTotal](https://img.shields.io/badge/VirusTotal-informe%20Windows-394EFF?logo=virustotal&logoColor=white)](https://www.virustotal.com/gui/file/a9f3e54fb6e4015e0dff60a7924c3b64e1e49cbdaf3a7789ad60d159253166c0?nocache=1)<br>
[![Hybrid Analysis](https://img.shields.io/badge/Hybrid%20Analysis-informe%20APK-16A085)](https://hybrid-analysis.com/sample/d0473ce06946c808555fd292c264599a234cc2cd3bf24c007a2e44fc03599750) [![Hybrid Analysis](https://img.shields.io/badge/Hybrid%20Analysis-informe%20AppImage-16A085)](https://hybrid-analysis.com/sample/0d236916b6d7045117926b00330acfd1202ddbd4d7fd4af5b842f3dac8ab1d10) [![Hybrid Analysis](https://img.shields.io/badge/Hybrid%20Analysis-informe%20Windows-16A085)](https://hybrid-analysis.com/sample/a9f3e54fb6e4015e0dff60a7924c3b64e1e49cbdaf3a7789ad60d159253166c0)

**Lee a tu ritmo. Guarda tus ideas. Vuelve a cada nota desde el pasaje que la inspiró.**  
Minerva reúne tus libros EPUB y tus notas de lectura en un solo lugar. Guarda citas e ideas vinculadas a cada pasaje; tu biblioteca permanece en tu dispositivo y la sincronización cifrada entre equipos es opcional.

<p>
  <a href="README.md">English</a> | <strong>Español</strong>
</p>

<p align="center">
  <img src="docs/assets/minerva-demo-es.gif" alt="Demostración de Minerva en español: lectura de un EPUB y notas en el cuaderno" width="800" />
</p>

<p>
  📖 <strong>Guía de usuario:</strong> <a href="docs/user-guide.es.md">Español</a> &bull; <a href="docs/user-guide.en.md">English</a>
  &nbsp;&bull;&nbsp;
  💻 <strong>Guía de desarrollo:</strong> <a href="docs/developer-guide.es.md">Español</a> &bull; <a href="docs/developer-guide.en.md">English</a>
  <br>
  📜 <strong>Avisos de terceros:</strong> <a href="THIRD-PARTY-NOTICES.md">THIRD-PARTY-NOTICES.md</a>
  &nbsp;&bull;&nbsp;
  ⚖️ <strong>Licencia:</strong> <a href="LICENSE">AGPL-3.0</a>
</p>

</div>

---

## Índice

- [Visión general](#visión-general)
- [Qué la hace distinta](#qué-la-hace-distinta)
- [Funciones](#funciones)
  - [Biblioteca](#biblioteca) · [Lector](#lector) · [Cuaderno](#cuaderno) · [Inspector](#inspector) · [Sincronización](#sincronización-opcional) · [Respaldo](#respaldo)
- [Privacidad y modelo de seguridad](#privacidad-y-modelo-de-seguridad)
- [Pruebas de seguridad](#pruebas-de-seguridad-incluidas)
- [Requisitos](#requisitos)
- [Instalación](#instalación)
- [Compilar y desarrollar](#compilar-y-desarrollar)
- [Dónde viven tus datos](#dónde-viven-tus-datos)
- [Estado y límites conocidos](#estado-y-límites-conocidos)
- [Documentación](#documentación)
- [Licencia](#licencia)
- [Créditos](#créditos)

---

## Visión general

**Minerva** es un lector de EPUB de escritorio y Android construido alrededor de
una idea: leer y estudiar ocurren en el mismo sitio. El libro está a la izquierda
y, a la derecha, un cuaderno con tus notas, citas, etiquetas, personajes y
conceptos, anclado al pasaje exacto que estás leyendo.

Está construido con **Tauri v2** (backend en Rust) y **React 19 + TypeScript +
Vite + Tailwind CSS 4**. Todo —libros, notas, resaltados, entidades, progreso y
estadísticas— vive en una base SQLite dentro del directorio de datos de la
aplicación. Sin cuentas, sin telemetría y sin tráfico de red de fondo. La
sincronización entre tus equipos es opcional y va cifrada de extremo a extremo.

El motor de lectura es [Foliate-js](https://github.com/johnfactotum/foliate-js),
vendorizado para que sus guards de carga y el saneado de EPUB sigan bajo nuestro
control, y los efectos de paso de página están adaptados de
[Readest](https://github.com/readest/readest).

---

## Qué la hace distinta

| | Minerva |
| :--- | :--- |
| **Notas junto al texto** | Dos cuadernos en un panel: apuntes libres por libro o capítulo y notas ancladas a un pasaje, con una cita pulsable que vuelve a la posición exacta. |
| **Capa de estudio** | Personajes, conceptos, lugares y términos se guardan como entidades con avatar, descripción y marcas dentro del texto del libro. |
| **Consultas sin salir del libro** | Diccionario (RAE, con Wikcionario de respaldo) y artículos de Wikipedia dentro del lector, con el tema de la aplicación. |
| **Los datos son de tu dispositivo** | SQLite y archivos bajo `$APPDATA/minerva`. Los respaldos son JSON y assets en una carpeta que eliges, fuera del directorio de datos. |
| **Sincronización sin servidor propio** | Los registros cifrados viajan por relays Nostr públicos; los blobs van a almacenamiento Blossom. Las claves se derivan de tu contraseña maestra y no salen del equipo. |
| **Lectura que se siente como papel** | Seis efectos de paso de página, cinco temas más uno personalizado, cuatro fuentes incluidas, justificación, guionado, regla de lectura, modo párrafo y auto-scroll. |

Minerva lee **EPUB 2 y EPUB 3 sin DRM**. No gestiona DRM, no vende libros y no
sube tu biblioteca a ningún sitio.

---

## Funciones

### Biblioteca

- Importa uno o varios `.epub` a la vez. Los duplicados se detectan por SHA-256,
  así que importar dos veces el mismo archivo no crea una copia extra, y un
  archivo roto no detiene al resto del lote.
- Portada real, título, autor, idioma, descripción y número de secciones leídos
  del propio libro.
- Estanterías con creación y renombrado en línea, un libro por estantería, orden
  por recientes/título/progreso y vista de rejilla o lista.
- Celda destacada con tu última lectura, anillo de progreso y tiempo de lectura
  acumulado (medido en local, solo mientras el documento está visible).
- Borrado en dos pasos: se va la copia local del libro, tus notas se quedan.

### Lector

- Índice, búsqueda interna con coincidencias señaladas y navegación con
  `Enter`/`Shift+Enter`, marcadores y resaltados en cinco colores
  predefinidos más hasta cuatro colores personalizados.
- Barra de selección: resaltar, RAE, Wikipedia, anotar, guardar como entidad.
- Notas al pie en una ventana temada; imágenes con zoom (1×–4×) y
  desplazamiento.
- Doble página en ventanas anchas, paginación por sección, zonas de clic en los
  márgenes y paso de página por teclado.
- Seis efectos de paso de página (instantáneo, deslizar, fundido, cubrir, voltear
  y libro real), forzados a instantáneo con `prefers-reduced-motion`.
- Temas: claro, sepia, oscuro, OLED, automático y uno personalizado con aviso de
  contraste por debajo de 3:1.
- Tipografía: Literata, EB Garamond, Inter y Atkinson Hyperlegible; tamaño,
  interlineado, justificación, guionado y espaciado entre párrafos y letras.
- Regla de lectura, modo párrafo, auto-scroll con velocidad y pausa, y «volver al
  punto de lectura» tras saltar desde el índice, la búsqueda, los marcadores o
  los enlaces.

### Cuaderno

- **Cuaderno**: apuntes libres de estudio por libro o capítulo.
- **Notas**: notas ancladas a un pasaje (CFI), creadas desde una selección o
  sobre un resaltado, con una cita pulsable.
- Editor de texto enriquecido con autoguardado, etiquetas jerárquicas y
  exportación a Markdown por sección.

### Inspector

- Entidades de tipo personaje, concepto, lugar o término, buscables por nombre o
  alias, con avatar elegido en Wikimedia Commons (autor y licencia visibles).
- Marcas de entidad dibujadas sobre el texto del libro, con tarjeta al pasar el
  cursor o pulsar.
- Artículos de Wikipedia dentro del lector: navegación interna, selección de
  texto y «ampliar este concepto» desde una selección.

### Sincronización (opcional)

- Sincronización cifrada de extremo a extremo de libros, progreso, resaltados,
  notas, entidades y estanterías entre tus equipos.
- Contraseña maestra → PBKDF2-SHA256 (100 000 iteraciones) → claves
  independientes → AES-256-GCM. Las claves no son extraíbles y se guardan en un
  llavero aparte.
- Vinculación por código o QR (cámara); los códigos caducan a los 120 segundos.
- Relleno del cifrado a bloques de tamaño y envíos con jitter para difuminar el
  tamaño de cada registro y el tiempo fino en el relay.
- Lista de dispositivos vinculados con desvinculación remota y una vía de
  «olvidar clave en este equipo» para equipos perdidos.
- Relays Nostr y servidores Blossom configurables; con la sincronización
  desactivada no hay ninguna petición de red.

### Respaldo

- Copias automáticas en una carpeta que eliges, fuera del directorio de datos de
  la aplicación, de modo que sobreviven a desinstalarla.
- Un JSON con todos los registros más `assets/libros`, `assets/portadas` y
  `assets/entidades`.
- Retención escalonada: la copia más nueva de cada medio día durante tres días,
  una al día hasta 35 días y un tope de 30 copias. Las manuales nunca se
  reciclan.
- Restaurar mezcla por fecha y nunca borra registros locales.

---

## Privacidad y modelo de seguridad

- **Sin telemetría, sin cuentas y sin peticiones automáticas.** Leer funciona
  completamente sin conexión.
- **Las consultas las inicias tú.** Wikipedia, Wikcionario y RAE solo se
  consultan al pulsar el botón correspondiente.
- **Sincronización de conocimiento cero.** Relays y servidores de blobs solo
  reciben cifrado. La contraseña maestra no se guarda ni viaja.
- **Los scripts del EPUB se eliminan** antes de renderizar el documento, y la CSP
  de la aplicación es `script-src 'self'`. El iframe de lectura necesita
  `allow-scripts` junto a `allow-same-origin` (limitación del motor): por eso
  existe el saneado y hay que conservarlo al actualizar el motor.
- **Capacidades acotadas.** La ventana de Tauri solo alcanza `$APPDATA/**`; no
  hay permisos de shell ni de procesos arbitrarios.

### Informes antivirus

**Minerva no es malware.** Es un lector de EPUB local-first de código abierto
(AGPL-3.0) construido con Tauri. Lee archivos EPUB locales, guarda la
biblioteca, las notas y las anotaciones en una base SQLite local, ofrece
sincronización cifrada de extremo a extremo opcional y solo consulta Wikipedia,
Wikcionario, RAE o Merriam-Webster (o busca imágenes) cuando pulsas un botón de
consulta. No tiene telemetría, ni cuentas, ni peticiones de red automáticas en
segundo plano, ni permisos de shell o de procesos arbitrarios: su capacidad de
sistema de archivos se limita a `$APPDATA/**`.

Algunos analizadores marcan Minerva por los runtimes de empaquetado que usa, no
por algo que haga Minerva. Informes de la versión 1.1.0:

| Plataforma | VirusTotal | Hybrid Analysis |
| --- | --- | --- |
| APK Android (`Minerva_1.1.0_arm64-v8a.apk`) | [Informe APK](https://www.virustotal.com/gui/file/d0473ce06946c808555fd292c264599a234cc2cd3bf24c007a2e44fc03599750?nocache=1) | [Informe APK](https://hybrid-analysis.com/sample/d0473ce06946c808555fd292c264599a234cc2cd3bf24c007a2e44fc03599750) |
| AppImage Linux (`Minerva_1.1.0_amd64.AppImage`) | [Informe AppImage](https://www.virustotal.com/gui/file/0d236916b6d7045117926b00330acfd1202ddbd4d7fd4af5b842f3dac8ab1d10?nocache=1) | [Informe AppImage](https://hybrid-analysis.com/sample/0d236916b6d7045117926b00330acfd1202ddbd4d7fd4af5b842f3dac8ab1d10) |
| Instalador Windows beta (`Minerva_1.1.0-beta_x64-setup.exe`) | [Informe Windows](https://www.virustotal.com/gui/file/a9f3e54fb6e4015e0dff60a7924c3b64e1e49cbdaf3a7789ad60d159253166c0?nocache=1) | [Informe Windows](https://hybrid-analysis.com/sample/a9f3e54fb6e4015e0dff60a7924c3b64e1e49cbdaf3a7789ad60d159253166c0) |

El APK de Android es el mismo código de Minerva empaquetado con Tauri para
Android. Solicita acceso a red solo para consultas iniciadas por el usuario,
búsqueda de imágenes y sincronización cifrada opcional, y acceso a la cámara
solo para escanear el código QR de vinculación; la lectura y las notas funcionan
completamente sin conexión.

#### AppImage (Hybrid Analysis)

Hybrid Analysis da al AppImage una puntuación de amenaza por comportamiento y
lo etiqueta como "MALICIOSO", pero sus motores antivirus reportan cero
detecciones (0/0). Todos los indicadores provienen del
[runtime estándar de AppImage tipo 2](https://github.com/AppImage/type2-runtime),
que monta el sistema de archivos empaquetado e inicia Minerva dentro de él:

- **"Descarta salida de comando(s)"** se relaciona con MITRE
  [T1070.003, borrar el historial de comandos](https://attack.mitre.org/techniques/T1070%2F003/):
  el runtime redirige la salida del lanzador a `/dev/null` mientras inicia la
  aplicación. Abrir `/dev/null` no borra el historial de comandos del usuario.
- **"Intenta demonizar el proceso mediante llamadas al sistema"** se relaciona
  con MITRE [T1543.002](https://attack.mitre.org/techniques/T1543%2F002/): el
  runtime llama a `setsid` para separarse de la terminal que lo controla y
  gestionar procesos auxiliares en segundo plano. No crea ni modifica un
  servicio de systemd.
- **"Elimina el proceso(s) (syscall)"** se relaciona con MITRE
  [T1685](https://attack.mitre.org/techniques/T1685/): el runtime envía
  `SIGTERM` para detener un proceso auxiliar durante la limpieza normal. No
  desactiva herramientas de seguridad ni destruye datos del sistema.

#### Instalador de Windows (VirusTotal y Hybrid Analysis)

- **VirusTotal:** 1 de 70 motores marca el instalador, Microsoft como
  `Trojan:Win32/Wacatac.Cl!ml`. El sufijo `!ml` indica una heurística
  genérica de aprendizaje automático, y Wacatac es una etiqueta amplia que se
  aplica con frecuencia a instaladores NSIS y de otros tipos. El instalador es
  un paquete NSIS generado por Tauri y no tiene firma Authenticode, algo que
  suele disparar heurísticas genéricas de instaladores. Los otros 69 motores no
  reportan detección.
- **Hybrid Analysis:** su único indicador es una lectura de registro por
  `msedgewebview2.exe` en `HKLM` y `HKCU\Software\Microsoft\IdentityCRL` e
  `Immersive\Production`. Microsoft Edge WebView2 es el webview del sistema que
  Tauri usa para renderizar la interfaz de Minerva en Windows; esas claves
  guardan la identidad y el estado de la propia aplicación WebView2. La alerta
  lo etiqueta como robo de credenciales de correo del registro, pero el código
  de Minerva no lee credenciales de correo ni el registro de Windows; ese acceso
  es comportamiento estándar de WebView2.

El código propio de Minerva no descarga malware, no ejecuta archivos
descargados, no desactiva herramientas de seguridad ni accede a archivos fuera
de su directorio de datos. El instalador de Windows no está firmado, por lo que
SmartScreen podría avisar en el primer arranque; puedes verificar el archivo con
el checksum `.sha256` publicado con cada versión.

### Pruebas de seguridad incluidas

El proyecto incluye pruebas automatizadas para controles sensibles de seguridad.
Se ejecutan localmente con `npm test`; esta lista describe cobertura implementada,
no una certificación ni un informe de auditoría independiente.

| Área | Cobertura automatizada |
| --- | --- |
| Criptografía de sincronización | Derivación de claves, cifrado autenticado AES-GCM, descifrado, contraseña incorrecta y manejo de IV (`src/lib/crypto.test.ts`, `src/lib/sync/keys.test.ts`) |
| Protocolo y vinculación entre dispositivos | Validación de mensajes, emparejamiento, QR, replay, límites y flujo de sincronización (`src/lib/sync/*.test.ts`) |
| Contenido recibido y límites de trabajo | Estructura de notas sincronizadas, marcado de entidades y límites de operaciones (`src/lib/note-text.test.ts`, `src/components/inspector/entity-marks.test.ts`) |
| Persistencia nativa | Pruebas Rust de esquema, migraciones y disposición de almacenamiento (`npm run test:rust`) |

### Ataques contemplados y defensas

Esta sección explica qué riesgos aborda el diseño actual y dónde están los
controles. No representa un registro histórico de vulnerabilidades reportadas y
corregidas: el proyecto no mantiene un registro de CVE, pentests ni auditorías
externas.

| Riesgo o vector | Defensa implementada | Pruebas o ubicación |
| --- | --- | --- |
| EPUB con JavaScript o contenido activo que intente ejecutar código en el origen de Minerva | El motor elimina scripts del EPUB antes de mostrarlo. La CSP limita scripts a `'self'`; el iframe conserva `allow-scripts` y `allow-same-origin` por una limitación del motor, por lo que el saneado es esencial. | `third_party/foliate-js/epub.js`; configuración CSP en `src-tauri/tauri.conf.json` |
| Contenido de un libro que intente alcanzar archivos o comandos del sistema | Las capacidades Tauri limitan el sistema de archivos a `$APPDATA/**`; no se conceden permisos de shell ni ejecución arbitraria. El protocolo de assets limita las rutas de portadas y entidades. | `src-tauri/capabilities/default.json`; `src-tauri/tauri.conf.json` |
| Relay, servidor de blobs u observador de red que intente leer o alterar datos sincronizados | Los registros se cifran con AES-256-GCM usando claves derivadas localmente. La contraseña maestra no se almacena ni se envía; la autenticación del cifrado permite detectar alteraciones. | `src/lib/crypto.ts`, `src/lib/sync/keys.ts` y pruebas de sync |
| Mensajes remotos malformados, repetidos o excesivos | El protocolo valida formas y límites; el motor de sincronización controla replay, colas y ritmo de trabajo. Las notas remotas se validan antes de renderizarse. | `src/lib/sync/protocol.ts`, `replay.ts`, `limiter.ts`, `src/lib/note-text.ts` y suites correspondientes |
| Abuso de funciones nativas desde la interfaz Android | Los métodos del puente nativo están limitados a tema, portapapeles, selector de carpeta de respaldo y permisos; no exponen la biblioteca. | `src-tauri/gen/android/app/src/main/java/com/minerva/app/MainActivity.kt` |

Las pruebas automatizadas verifican partes de estos controles, pero no prueban
la ausencia de todas las vulnerabilidades. No se afirma que Minerva haya pasado
un pentest ni una revisión independiente.

Las comprobaciones de tipos y compilación ayudan a detectar errores, pero no son
un análisis estático de seguridad. El proyecto no declara aquí resultados de
escáneres de vulnerabilidades, pentests ni auditorías externas.

---

## Requisitos

| Objetivo | Necesita |
| --- | --- |
| Escritorio | Node.js 20+, Rust 1.94+ y las [dependencias de sistema de Tauri v2](https://tauri.app/start/prerequisites/) |
| Paquetes Linux | `webkit2gtk4.1-devel`, `gtk3-devel`, `librsvg2-devel`, `libxdo-devel`, `openssl-devel` (nombres de Fedora) |
| Android | JDK 21, Android SDK + build-tools, NDK 28 y `adb` |
| Vista previa web | Solo Node.js 20+, sin toolchain de Rust |

---

## Instalación

### Paquetes preparados (los genera el script de release en local)

```bash
npm run release:local              # AppImage x86_64 + APK ARM64, verificados
npm run release:local -- --check   # solo informa versiones y requisitos del host
```

Los artefactos quedan en `out/releases/` con su `.sha256` al lado.

### Escritorio

```bash
chmod +x Minerva_*_amd64.AppImage
./Minerva_*_amd64.AppImage
```

### Android

```bash
adb install -r Minerva_*_arm64-v8a.apk
```

Las actualizaciones deben mantener la misma clave de firma y un `versionCode`
mayor; si no, Android obliga a desinstalar y borra los datos.
`npm run install:update` hace ambas actualizaciones en sitio y rechaza paquetes
que romperían esa regla.

### Desde el código

```bash
npm install
npm run tauri dev      # aplicación de escritorio con recarga en caliente
npm run dev            # solo el frontend, en el navegador (vista previa web)
```

---

## Compilar y desarrollar

| Comando | Para qué sirve |
| --- | --- |
| `npm run dev` | Servidor de Vite en el puerto 1420 (vista previa web) |
| `npm run build` | `tsc` + `vite build` |
| `npm run typecheck` | Comprobación de tipos de la app y de la configuración de pruebas |
| `npm test` | Tipos, todas las suites del frontend y `cargo test` |
| `npm run test:sync` | Diez suites de sync: claves, fusión, vinculación, outbox, replay, protocolo, Blossom, relay, motor, QR |
| `npm run test:rust` | Pruebas del backend (`cargo test`) |
| `npm run tauri dev` / `npm run tauri build` | Desarrollo y empaquetado de escritorio |
| `npm run android:build` | APK Android para `aarch64` |
| `npm run release:local` | AppImage + APK con verificación de versión, ABI y firma |
| `npm run install:update` | Instala los paquetes generados en sitio, conservando datos |

Las suites del frontend corren con el type stripping de Node, sin empaquetador:

```bash
node --experimental-strip-types --no-warnings src/lib/sync/keys.test.ts
```

Los scripts de humo con navegador headless están en `scripts/`
(`smoke-reader.mjs`, `smoke-inspector.mjs`, `smoke-parity.mjs`,
`smoke-tags.mjs`, `smoke-page-turn.mjs`, `smoke-sync.mjs`, `smoke-qr.mjs`).
Esperan el servidor de desarrollo en el puerto 1420 y un Chrome/Chromium local.

---

## Dónde viven tus datos

| Ruta | Contenido |
| --- | --- |
| `$APPDATA/minerva/minerva.db` | SQLite: libros, progreso, resaltados, notas, entidades, estanterías, marcadores, estadísticas, etiquetas, caché de consultas y estado de sync |
| `$APPDATA/minerva/books/` | Copias locales de los EPUB importados |
| `$APPDATA/minerva/covers/` | Portadas extraídas |
| `$APPDATA/minerva/entities/` | Avatares de entidades |

`$APPDATA` es `app_data_dir` en Tauri: `~/.local/share/minerva` en Linux,
`~/Library/Application Support/minerva` en macOS y `%APPDATA%\minerva` en
Windows.

---

## Estado y límites conocidos

- Versión **1.0.5**. El frontend, sus suites y la vista previa web son las rutas
  más ejercitadas; `scripts/build-releases.sh` produce el AppImage y el APK.
- Las consultas al diccionario sin clave de API están limitadas por el servicio
  público de la RAE (unas 100 peticiones al día); los resultados se cachean y se
  puede configurar una clave de desarrollador.
- Los marcadores y las estadísticas de lectura son locales de cada equipo y no se
  sincronizan.
- Los relays Nostr guardan los eventos cerca de siete días; los equipos
  desconectados más tiempo se ponen al día con barridos bajo demanda.
- Los EPUB con DRM no son compatibles.
- No se incluye configuración de CI; las comprobaciones se ejecutan en local.

---

## Documentación

| Documento | English | Español |
| :--- | :--- | :--- |
| Guía de usuario — instalar, leer, anotar, sincronizar, respaldos, FAQ | [user-guide.en.md](docs/user-guide.en.md) | [user-guide.es.md](docs/user-guide.es.md) |
| Guía de desarrollo — arquitectura, modelo de datos, sync, release | [developer-guide.en.md](docs/developer-guide.en.md) | [developer-guide.es.md](docs/developer-guide.es.md) |
| Avisos de terceros | [THIRD-PARTY-NOTICES.md](THIRD-PARTY-NOTICES.md) | — |
| Licencia | [LICENSE](LICENSE) | — |

---

## Licencia

Minerva se distribuye bajo la **GNU Affero General Public License v3.0**. Ver
[LICENSE](LICENSE).

El proyecto incluye componentes de paso de página adaptados de **Readest**
(AGPL-3.0), y por eso el conjunto es AGPL-3.0, y el motor de lectura
**Foliate-js** (MIT). Las fuentes se incluyen bajo la SIL Open Font License 1.1.
El detalle completo está en [THIRD-PARTY-NOTICES.md](THIRD-PARTY-NOTICES.md).

Si distribuyes una versión modificada, o la ofreces como servicio en red, la
AGPL-3.0 exige poner su código fuente completo correspondiente a disposición bajo
la misma licencia.

---

## Créditos

- [Foliate-js](https://github.com/johnfactotum/foliate-js) de John Factotum — el
  motor que hace posible renderizar EPUB de maquetación fluida.
- [Readest](https://github.com/readest/readest) — los renderizadores de página
  (curl y flip) que este proyecto adapta.
- [Tauri](https://tauri.app), [React](https://react.dev),
  [Vite](https://vite.dev), [Tailwind CSS](https://tailwindcss.com) y
  [Tiptap](https://tiptap.dev) — la base tecnológica.
- Wikipedia, Wikimedia Commons, Wikcionario y la API pública de la RAE — las
  fuentes del inspector.
