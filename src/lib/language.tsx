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
};
export function translate(text: string, language: Language): string { return messages[text]?.[language === "en" ? 0 : 1] ?? text; }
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
  const value = useMemo(() => ({ preference, language, setPreference: (next: LanguagePreference) => { setPreferenceState(next); try { localStorage.setItem(STORAGE_KEY, next); } catch { /* storage may be unavailable */ } }, t: (text: string) => translate(text, language) }), [preference, language]);
  return <LanguageContext.Provider value={value}>{children}</LanguageContext.Provider>;
}
export function useLanguage() { const value = useContext(LanguageContext); if (!value) throw new Error("useLanguage must be used inside LanguageProvider"); return value; }
