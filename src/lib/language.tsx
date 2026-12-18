import { createContext, useContext, useEffect, useMemo, useState, type ReactNode } from "react";

export type LanguagePreference = "auto" | "en" | "es";
export type Language = "en" | "es";
const STORAGE_KEY = "minerva.language";
const messages: Record<string, [string, string]> = {
  "Biblioteca": ["Library", "Biblioteca"], "Ajustes": ["Settings", "Ajustes"],
  "Preferencias globales de lectura, tema y sincronización.": ["Global reading, theme, and sync preferences.", "Preferencias globales de lectura, tema y sincronización."],
  "Lectura": ["Reading", "Lectura"], "Tema": ["Theme", "Tema"], "Sincronización": ["Sync", "Sincronización"],
  "Automático": ["Automatic", "Automático"], "Claro": ["Light", "Claro"], "Oscuro": ["Dark", "Oscuro"], "Sepia": ["Sepia", "Sepia"],
  "Abrir selector de tema": ["Open theme selector", "Abrir selector de tema"], "Abrir Sincronización": ["Open sync", "Abrir Sincronización"],
  "Idioma": ["Language", "Idioma"], "Idioma de la interfaz": ["Interface language", "Idioma de la interfaz"],
  "Detecta el idioma preferido del sistema. Si no es inglés ni español, se usará inglés.": ["Detects the system's preferred language. If it is neither English nor Spanish, English is used.", "Detecta el idioma preferido del sistema. Si no es inglés ni español, se usará inglés."],
  "Inglés": ["English", "Inglés"], "Español": ["Spanish", "Español"],
  "Recientes": ["Recent", "Recientes"], "Título": ["Title", "Título"], "Progreso": ["Progress", "Progreso"],
  "Sincronización entre dispositivos": ["Sync across devices", "Sincronización entre dispositivos"], "Respaldo": ["Backup", "Respaldo"],
  "Añadir libro": ["Add book", "Añadir libro"], "Importando…": ["Importing…", "Importando…"],
  "Buscar título o autor": ["Search title or author", "Buscar título o autor"], "Buscar por título o autor": ["Search by title or author", "Buscar por título o autor"],
  "Ordenar biblioteca": ["Sort library", "Ordenar biblioteca"], "Modo oscuro": ["Dark mode", "Modo oscuro"],
  "Cerrar respaldo": ["Close backup", "Cerrar respaldo"], "Cerrar (Esc)": ["Close (Esc)", "Cerrar (Esc)"],
  "Restauración aplicada. Recarga Minerva para ver la biblioteca al día.": ["Restore complete. Reload Minerva to refresh your library.", "Restauración aplicada. Recarga Minerva para ver la biblioteca al día."], "Recargar Minerva": ["Reload Minerva", "Recargar Minerva"],
  "Elige una carpeta del dispositivo donde guardar las copias. Se actualizan solas tras cada cambio (notas, resaltados, entidades, progreso y libros) y sobreviven a desinstalar Minerva.": ["Choose a device folder for your backups. They update automatically after changes (notes, highlights, entities, progress, and books) and survive uninstalling Minerva.", "Elige una carpeta del dispositivo donde guardar las copias. Se actualizan solas tras cada cambio (notas, resaltados, entidades, progreso y libros) y sobreviven a desinstalar Minerva."],
  "Abriendo…": ["Opening…", "Abriendo…"], "Elegir carpeta…": ["Choose folder…", "Elegir carpeta…"], "Esperando la carpeta…": ["Waiting for folder…", "Esperando la carpeta…"],
  "Acceso al almacenamiento concedido": ["Storage access granted", "Acceso al almacenamiento concedido"], "Falta el acceso al almacenamiento": ["Storage access required", "Falta el acceso al almacenamiento"],
  "Carpetas del dispositivo": ["Device folders", "Carpetas del dispositivo"], "Otras carpetas": ["Other folders", "Otras carpetas"], "Disponible": ["Available", "Disponible"], "Sin permiso": ["Permission required", "Sin permiso"], "Conceder acceso…": ["Grant access…", "Conceder acceso…"],
  "Respaldo automático activo": ["Automatic backup active", "Respaldo automático activo"], "Respaldo automático en pausa": ["Automatic backup paused", "Respaldo automático en pausa"], "Aún sin copias": ["No backups yet", "Aún sin copias"],
  "Esta carpeta se borra al desinstalar Minerva. Elige una carpeta del dispositivo para no perder las copias.": ["This folder is removed when Minerva is uninstalled. Choose a device folder to keep your backups.", "Esta carpeta se borra al desinstalar Minerva. Elige una carpeta del dispositivo para no perder las copias."],
  "Pausar respaldo": ["Pause backup", "Pausar respaldo"], "Activar respaldo": ["Enable backup", "Activar respaldo"], "Guardando…": ["Saving…", "Guardando…"], "Respaldar ahora": ["Back up now", "Respaldar ahora"], "Actualizar lista": ["Refresh list", "Actualizar lista"], "Cambiar carpeta": ["Change folder", "Cambiar carpeta"], "Copias guardadas": ["Saved backups", "Copias guardadas"], "Todavía no hay copias en esta carpeta.": ["There are no backups in this folder yet.", "Todavía no hay copias en esta carpeta."],
  "Restaurar": ["Restore", "Restaurar"], "Restaurando…": ["Restoring…", "Restaurando…"], "Restaurar ahora": ["Restore now", "Restaurar ahora"], "Cancelar": ["Cancel", "Cancelar"], "Borrar copia": ["Delete backup", "Borrar copia"],
  "Secciones del cuaderno": ["Notebook sections", "Secciones del cuaderno"], "Cuaderno": ["Notebook", "Cuaderno"], "Notas": ["Notes", "Notas"], "Temas": ["Topics", "Temas"], "Todo el libro": ["Entire book", "Todo el libro"], "Capítulo actual": ["Current chapter", "Capítulo actual"], "Por capítulo…": ["By chapter…", "Por capítulo…"], "Filtrar por capítulo": ["Filter by chapter", "Filtrar por capítulo"], "Buscar en las notas": ["Search notes", "Buscar en las notas"], "Buscar en el cuaderno": ["Search notebook", "Buscar en el cuaderno"], "Nuevo apunte": ["New note", "Nuevo apunte"], "Exportar": ["Export", "Exportar"], "Cargando notas…": ["Loading notes…", "Cargando notas…"], "Sin notas de pasaje": ["No passage notes", "Sin notas de pasaje"], "El cuaderno está en blanco": ["Your notebook is empty", "El cuaderno está en blanco"], "Nada por aquí": ["Nothing here", "Nada por aquí"],
  "Selecciona un pasaje del libro y pulsa «Anotar», o anota sobre un resaltado: la nota quedará anclada a ese texto.": ["Select a passage and choose “Annotate”, or annotate a highlight. The note will stay linked to that text.", "Selecciona un pasaje del libro y pulsa «Anotar», o anota sobre un resaltado: la nota quedará anclada a ese texto."], "Apuntes libres de estudio: crea uno para el libro entero o para un capítulo concreto.": ["Freeform study notes: create one for the whole book or a specific chapter.", "Apuntes libres de estudio: crea uno para el libro entero o para un capítulo concreto."], "Ninguna nota coincide con el filtro o la búsqueda.": ["No notes match this filter or search.", "Ninguna nota coincide con el filtro o la búsqueda."],
  "Ajustes de composición": ["Layout settings", "Ajustes de composición"], "Todos los libros": ["All books", "Todos los libros"], "Solo este libro": ["This book only", "Solo este libro"], "Volver a los ajustes generales": ["Return to global settings", "Volver a los ajustes generales"], "Fuente": ["Font", "Fuente"], "Usa la tipografía original del EPUB": ["Use the EPUB's original font", "Usa la tipografía original del EPUB"], "Aplicar la fuente a": ["Apply font to", "Aplicar la fuente a"], "Cuerpo": ["Body", "Cuerpo"], "Cuerpo y títulos": ["Body and headings", "Cuerpo y títulos"], "Ancho del texto": ["Text width", "Ancho del texto"], "Estrecho": ["Narrow", "Estrecho"], "Actual": ["Current", "Actual"], "Amplio": ["Wide", "Amplio"], "Panel de notas y cuaderno": ["Notes and notebook panel", "Panel de notas y cuaderno"], "Ancho de la pestaña lateral": ["Sidebar width", "Ancho de la pestaña lateral"], "Largo visible de la cita": ["Visible quote length", "Largo visible de la cita"], "El ancho cambia la pestaña lateral; el largo controla cuánto texto citado se muestra arriba de la nota. Los cambios se guardan automáticamente.": ["Width changes the sidebar; length controls how much quoted text appears above a note. Changes are saved automatically.", "El ancho cambia la pestaña lateral; el largo controla cuánto texto citado se muestra arriba de la nota."], "Páginas visibles": ["Visible pages", "Páginas visibles"], "Una página": ["One page", "Una página"], "Páginas restantes del capítulo": ["Pages left in chapter", "Páginas restantes del capítulo"], "Modo": ["Mode", "Modo"], "Paginado": ["Paginated", "Paginado"], "Continuo": ["Continuous", "Continuo"], "Zonas de paso": ["Page turn zones", "Zonas de paso"], "Justificación": ["Alignment", "Justificación"], "Justificado": ["Justified", "Justificado"], "A bandera": ["Left aligned", "A bandera"], "Guionado": ["Hyphenation", "Guionado"], "Espacio entre párrafos": ["Paragraph spacing", "Espacio entre párrafos"], "Espacio entre letras": ["Letter spacing", "Espacio entre letras"], "Números de página": ["Page numbers", "Números de página"], "Ayuda de foco": ["Reading guide", "Ayuda de foco"], "Ninguna": ["None", "Ninguna"], "Regla": ["Ruler", "Regla"], "Párrafo": ["Paragraph", "Párrafo"], "Modo concentración": ["Focus mode", "Modo concentración"], "Tamaño": ["Size", "Tamaño"], "Interlineado": ["Line spacing", "Interlineado"], "Márgenes": ["Margins", "Márgenes"],
  "Respaldo automático": ["Automatic backup", "Respaldo automático"],
  "Concede «Acceso a todos los archivos» a Minerva; al volver se abrirá el selector de carpetas.": ["Grant Minerva “All files access”. The folder picker will open when you return.", "Concede «Acceso a todos los archivos» a Minerva; al volver se abrirá el selector de carpetas."],
  "Android no deja escribir en esa carpeta (puede estar protegida o en solo lectura). Elige otra.": ["Android cannot write to that folder (it may be protected or read-only). Choose another.", "Android no deja escribir en esa carpeta (puede estar protegida o en solo lectura). Elige otra."],
  "Android todavía no deja escribir en esa carpeta. Pulsa «Conceder acceso…» y Minerva reintentará esta misma carpeta.": ["Android still cannot write to that folder. Tap “Grant access…” and Minerva will retry this folder.", "Android todavía no deja escribir en esa carpeta. Pulsa «Conceder acceso…» y Minerva reintentará esta misma carpeta."],
  "Este dispositivo no ofrece el selector de carpetas: usa una de las carpetas de la lista.": ["This device does not provide a folder picker. Choose one of the listed folders.", "Este dispositivo no ofrece el selector de carpetas: usa una de las carpetas de la lista."], "Elige dónde guardar el respaldo de Minerva": ["Choose where to save Minerva backups", "Elige dónde guardar el respaldo de Minerva"],
  "Minerva ya puede escribir en las carpetas públicas del dispositivo.": ["Minerva can now write to the device's public folders.", "Minerva ya puede escribir en las carpetas públicas del dispositivo."], "Al pulsar «Elegir carpeta…» Android pedirá este permiso primero; al concederlo se abrirá el selector de carpetas.": ["When you tap “Choose folder…”, Android will ask for this permission first, then open the folder picker.", "Al pulsar «Elegir carpeta…» Android pedirá este permiso primero; al concederlo se abrirá el selector de carpetas."],
  "Última copia": ["Last backup", "Última copia"], "copias": ["backups", "copias"], "en archivos": ["of files", "en archivos"],
  "Concede «Acceso a todos los archivos» a Minerva en Ajustes → Aplicaciones → Minerva → Permisos y elige una de las carpetas de arriba.": ["Grant Minerva “All files access” in Settings → Apps → Minerva → Permissions, then choose one of the folders above.", "Concede «Acceso a todos los archivos» a Minerva en Ajustes → Aplicaciones → Minerva → Permisos y elige una de las carpetas de arriba."], "El orden es: conceder el acceso y, en cuanto vuelvas, elegir la carpeta. También puedes tocar una de las carpetas de arriba si prefieres una ruta fija.": ["First grant access, then choose a folder when you return. You can also tap one of the folders above to use a fixed path.", "El orden es: conceder el acceso y, en cuanto vuelvas, elegir la carpeta. También puedes tocar una de las carpetas de arriba si prefieres una ruta fija."],
  "Borrar la copia": ["Delete backup", "Borrar la copia"], "Restaurar la copia del": ["Restore the backup from", "Restaurar la copia del"], "Se mezcla con lo que ya tienes: no se borra nada que sea más reciente en este dispositivo.": ["It will be merged with your existing data; nothing newer on this device will be deleted.", "Se mezcla con lo que ya tienes: no se borra nada que sea más reciente en este dispositivo."], "¿Borrar la copia del": ["Delete the backup from", "¿Borrar la copia del"],
  "Las automáticas se conservan unas 30: la más nueva de cada medio día en los últimos tres días y una por día hasta el mes. Las de «Respaldar ahora» no se reciclan nunca.": ["About 30 automatic backups are kept: the newest every 12 hours for the last three days, then one per day for a month. Backups created with “Back up now” are never rotated.", "Las automáticas se conservan unas 30: la más nueva de cada medio día en los últimos tres días y una por día hasta el mes. Las de «Respaldar ahora» no se reciclan nunca."],
};
export function translate(text: string, language: Language): string {
  if (language === "es") return messages[text]?.[1] ?? text;
  const backupSaved = text.match(/^Copia guardada · (.+?)(?: · (\d+) anteriores recicladas)?$/);
  if (backupSaved) return `Backup saved · ${backupSaved[1]}${backupSaved[2] ? ` · ${backupSaved[2]} older backups rotated` : ""}`;
  const backupActive = text.match(/^Respaldo automático activo en (.+)$/);
  if (backupActive) return `Automatic backup active at ${backupActive[1]}`;
  const restored = text.match(/^Restaurado: (\d+) nuevos, (\d+) actualizados, (\d+) intactos(.*)\.$/);
  if (restored) return `Restored: ${restored[1]} added, ${restored[2]} updated, ${restored[3]} unchanged${restored[4]}.`;
  const deleted = text.match(/^Copia (.+) eliminada\.$/);
  if (deleted) return `Backup ${deleted[1]} deleted.`;
  return messages[text]?.[0] ?? text;
}
function detectedLanguage(): Language {
  const locale = typeof navigator === "undefined" ? "en" : (navigator.languages?.[0] || navigator.language || "en");
  return locale.toLowerCase().startsWith("es") ? "es" : "en";
}
type ContextValue = { preference: LanguagePreference; language: Language; setPreference: (value: LanguagePreference) => void; t: (text: string) => string };
const LanguageContext = createContext<ContextValue | null>(null);
export function LanguageProvider({ children }: { children: ReactNode }) {
  const [preference, setPreferenceState] = useState<LanguagePreference>(() => {
    try { const stored = localStorage.getItem(STORAGE_KEY); return stored === "en" || stored === "es" || stored === "auto" ? stored : "auto"; } catch { return "auto"; }
  });
  const [systemLanguage, setSystemLanguage] = useState(detectedLanguage);
  useEffect(() => {
    const update = () => setSystemLanguage(detectedLanguage());
    window.addEventListener("languagechange", update);
    return () => window.removeEventListener("languagechange", update);
  }, []);
  const language = preference === "auto" ? systemLanguage : preference;
  useEffect(() => {
    document.documentElement.lang = language;
  }, [language]);
  const value = useMemo(() => ({ preference, language, setPreference: (next: LanguagePreference) => { setPreferenceState(next); try { localStorage.setItem(STORAGE_KEY, next); } catch { /* storage may be unavailable */ } }, t: (text: string) => translate(text, language) }), [preference, language]);
  return <LanguageContext.Provider value={value}>{children}</LanguageContext.Provider>;
}
export function useLanguage() { const value = useContext(LanguageContext); if (!value) throw new Error("useLanguage must be used inside LanguageProvider"); return value; }
