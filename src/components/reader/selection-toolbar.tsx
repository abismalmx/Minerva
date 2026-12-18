/**
 * Barra flotante sobre la selección de texto del libro: resaltados en 5
 * colores predeterminados más colores personalizables por el usuario,
 * Diccionario según el idioma de Minerva (solo palabra), Wikipedia (nombre/concepto), Anotar
 * (cita → cuaderno) y Guardar (entidad en el inspector).
 */
import { useEffect, useRef, useState, type CSSProperties, type ReactNode } from "react";
import { BookOpen, Check, Copy, Globe, NotebookPen, Palette, UserPlus } from "lucide-react";

import { HIGHLIGHT_HEX } from "../../lib/foliate";
import { HIGHLIGHT_COLORS, type HighlightColor, type HighlightPresetColor } from "../../types";
import { useLanguage } from "../../lib/language";

export interface SelectionInfo {
  text: string;
  cfi: string;
  x: number;
  y: number;
  bottom?: number;
  index: number;
}

const COLOR_LABELS: Record<HighlightPresetColor, string> = {
  yellow: "amarillo",
  green: "verde",
  blue: "azul",
  pink: "rosa",
  purple: "púrpura",
};

const CUSTOM_COLORS_STORAGE_KEY = "minerva.custom_highlight_colors";

export function getStoredCustomColors(): string[] {
  try {
    const raw = localStorage.getItem(CUSTOM_COLORS_STORAGE_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    if (Array.isArray(parsed)) {
      return parsed.filter((c): c is string => typeof c === "string" && /^#[0-9a-fA-F]{6}$/i.test(c));
    }
  } catch {
    // ignorar
  }
  return [];
}

function saveStoredCustomColors(colors: string[]): void {
  try {
    localStorage.setItem(CUSTOM_COLORS_STORAGE_KEY, JSON.stringify(colors));
  } catch {
    // ignorar
  }
}

export interface SelectionToolbarProps {
  selection: SelectionInfo;
  hasNote?: boolean;
  onHighlight: (color: HighlightColor) => void;
  onNote: () => void;
  onRae: () => void;
  onMerriamWebster: () => void;
  onWiki: () => void;
  onEntity: () => void;
  onCopy?: () => void;
}

export function SelectionToolbar({
  selection,
  hasNote = false,
  onHighlight,
  onNote,
  onRae,
  onMerriamWebster,
  onWiki,
  onEntity,
  onCopy,
}: SelectionToolbarProps) {
  const { t, language } = useLanguage();
  const dictionaryLabel = language === "en" ? "Merriam-Webster" : "RAE";
  const isWord = selection.text.trim().split(/\s+/).length === 1;
  const [customColors, setCustomColors] = useState<string[]>(() => getStoredCustomColors());
  const [copied, setCopied] = useState(false);
  const colorInputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    setCustomColors(getStoredCustomColors());
  }, []);

  const handleCopy = async () => {
    try {
      if (navigator.clipboard?.writeText) {
        await navigator.clipboard.writeText(selection.text);
      } else {
        const textarea = document.createElement("textarea");
        textarea.value = selection.text;
        textarea.style.position = "fixed";
        textarea.style.opacity = "0";
        document.body.appendChild(textarea);
        textarea.focus();
        textarea.select();
        document.execCommand("copy");
        document.body.removeChild(textarea);
      }
      setCopied(true);
      window.setTimeout(() => setCopied(false), 1500);
      onCopy?.();
    } catch {
      try {
        const textarea = document.createElement("textarea");
        textarea.value = selection.text;
        textarea.style.position = "fixed";
        textarea.style.opacity = "0";
        document.body.appendChild(textarea);
        textarea.focus();
        textarea.select();
        document.execCommand("copy");
        document.body.removeChild(textarea);
        setCopied(true);
        window.setTimeout(() => setCopied(false), 1500);
        onCopy?.();
      } catch {
        // Fallback silencioso
      }
    }
  };

  const handleCustomColorChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const newColor = e.target.value.toLowerCase();
    if (!newColor || !/^#[0-9a-fA-F]{6}$/i.test(newColor)) return;

    // Actualizar lista de colores personalizados (máximo 4 recientes)
    const updated = [newColor, ...customColors.filter((c) => c !== newColor)].slice(0, 4);
    setCustomColors(updated);
    saveStoredCustomColors(updated);
    onHighlight(newColor);
  };

  const handleRemoveCustomColor = (e: React.MouseEvent, colorToRemove: string) => {
    e.preventDefault();
    e.stopPropagation();
    const updated = customColors.filter((c) => c !== colorToRemove);
    setCustomColors(updated);
    saveStoredCustomColors(updated);
  };

  const action = (label: string, icon: ReactNode, onClick: () => void, disabled = false) => (
    <button
      type="button"
      onClick={onClick}
      disabled={disabled}
      title={
        disabled
            ? t(language === "en" ? "Selecciona una sola palabra para consultar Merriam-Webster" : "Selecciona una sola palabra para consultar la RAE")
          : label
      }
      className="inline-flex h-8.5 items-center gap-2 rounded-control px-2.5 text-[13px] font-medium text-ink transition-colors hover:bg-surface-raised active:scale-95 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent disabled:opacity-40 sm:h-8 sm:gap-1.5 sm:px-2 sm:text-xs"
    >
      {icon}
      {label}
    </button>
  );

  // Medir el viewport
  const windowWidth = typeof window !== "undefined" ? window.innerWidth : 400;
  const isMobile = windowWidth < 640;

  // Altura estimada del menú con margen de resguardo
  const estimatedToolbarHeight = isMobile ? 115 : 55;

  // Si la selección está en la parte superior del visor y colocar el menú ARRIBA
  // invadiría o rozaría la cabecera (header ~58px + toolbar ~115px), lo colocamos DEBAJO
  // de la selección para garantizar cero solapamiento con el menú superior.
  const isNearTop = selection.y < estimatedToolbarHeight + 45;

  const top = isNearTop
    ? (selection.bottom ?? selection.y + 28) + 12
    : Math.max(estimatedToolbarHeight + 16, selection.y - 12);

  const yTranslateClass = isNearTop ? "translate-y-0" : "-translate-y-full";

  // En pantallas móviles estrechas (< 640px), centrar horizontalmente al 50% de la pantalla
  // para que nunca se desborde ni se comprima lateralmente.
  // En escritorio (PC), seguir la posición X de la selección con clamp seguro.
  const leftStyle: CSSProperties["left"] = isMobile
    ? "50%"
    : Math.max(200, Math.min(windowWidth - 200, selection.x));

  return (
    <div
      className={`absolute z-35 -translate-x-1/2 ${yTranslateClass} w-max max-w-[calc(100vw-20px)] transition-all duration-75`}
      style={{ left: leftStyle, top }}
      onClick={(e) => e.stopPropagation()}
    >
      <div
        role="toolbar"
        aria-label={t("Acciones sobre la selección")}
        className="assemble flex w-max max-w-[calc(100vw-20px)] flex-col items-center justify-center gap-1.5 rounded-panel border border-border-subtle bg-surface px-3 py-2 shadow-[0_4px_16px_var(--minerva-shadow),0_20px_40px_-15px_var(--minerva-shadow)] sm:max-w-[min(94vw,560px)] sm:flex-row sm:gap-2 sm:rounded-control sm:px-3 sm:py-1.5"
        style={{ "--assemble-from": isNearTop ? "translateY(-6px)" : "translateY(6px)" } as CSSProperties}
      >
        {/* Fila de colores de resaltado */}
        <div className="flex items-center justify-center gap-2 sm:gap-1.5">
          {HIGHLIGHT_COLORS.map((color) => (
            <button
              key={color}
              type="button"
              title={`Resaltar en ${COLOR_LABELS[color]}`}
              aria-label={`Resaltar en ${COLOR_LABELS[color]}`}
              onClick={() => onHighlight(color)}
              className="h-6.5 w-6.5 rounded-full ring-1 ring-border-strong transition-transform hover:scale-115 active:scale-95 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent sm:h-5.5 sm:w-5.5"
              style={{ backgroundColor: HIGHLIGHT_HEX[color] }}
            />
          ))}

          {customColors.map((color) => (
            <button
              key={color}
              type="button"
              title={`Resaltar en color personalizado (${color}). Clic derecho para quitar.`}
              aria-label={`Resaltar en color personalizado ${color}`}
              onClick={() => onHighlight(color)}
              onContextMenu={(e) => handleRemoveCustomColor(e, color)}
              className="relative h-6.5 w-6.5 rounded-full ring-1 ring-accent/60 transition-transform hover:scale-115 active:scale-95 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent sm:h-5.5 sm:w-5.5"
              style={{ backgroundColor: color }}
            />
          ))}

          <label
            title={t("Elegir color personalizado")}
            aria-label={t("Elegir color personalizado")}
            className="relative inline-flex h-6.5 w-6.5 cursor-pointer items-center justify-center rounded-full border border-dashed border-border-strong text-ink-muted transition-all hover:scale-115 hover:border-accent hover:text-accent focus-within:ring-2 focus-within:ring-accent sm:h-5.5 sm:w-5.5"
          >
            <Palette aria-hidden className="h-3.5 w-3.5 sm:h-3 sm:w-3" />
            <input
              ref={colorInputRef}
              type="color"
              defaultValue="#e056fd"
              onChange={handleCustomColorChange}
              className="sr-only"
              tabIndex={-1}
            />
          </label>
        </div>

        {/* Separador: horizontal en móvil, vertical en escritorio */}
        <div aria-hidden className="h-px w-full bg-border-subtle sm:h-5 sm:w-px sm:mx-0.5" />

        {/* Fila de acciones */}
        <div className="flex flex-wrap items-center justify-center gap-1 sm:gap-1.5">
          {action(
            t(copied ? "Copiado" : "Copiar"),
            copied ? (
              <Check aria-hidden className="h-4 w-4 text-accent sm:h-3.5 sm:w-3.5" />
            ) : (
              <Copy aria-hidden className="h-4 w-4 sm:h-3.5 sm:w-3.5" />
            ),
            () => void handleCopy(),
          )}
          {action(
            dictionaryLabel,
            <BookOpen aria-hidden className="h-4 w-4 sm:h-3.5 sm:w-3.5" />,
            language === "en" ? onMerriamWebster : onRae,
            !isWord,
          )}
          {action("Wikipedia", <Globe aria-hidden className="h-4 w-4 sm:h-3.5 sm:w-3.5" />, onWiki)}
          {action(t(hasNote ? "Abrir nota" : "Anotar"), <NotebookPen aria-hidden className="h-4 w-4 sm:h-3.5 sm:w-3.5" />, onNote)}
          {action(t("Guardar"), <UserPlus aria-hidden className="h-4 w-4 sm:h-3.5 sm:w-3.5" />, onEntity)}
        </div>
      </div>
    </div>
  );
}
