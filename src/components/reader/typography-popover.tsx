/** Controles de tipografía y modo de lectura (contenido del popover «Aa»). */
import { READER_LIMITS, type ReaderSettings } from "../../lib/reader-settings";
import { cn } from "../../lib/utils";
import { useLanguage } from "../../lib/language";

export interface TypographyPopoverProps {
  settings: ReaderSettings;
  onChange: (patch: Partial<ReaderSettings>) => void;
  editBookSettings: boolean;
  onEditBookSettings: (enabled: boolean) => void;
  hasBookSettings: boolean;
  onResetBookSettings: () => void;
  focusMode: boolean;
  onToggleFocus: (checked: boolean) => void;
}

function Segmented<T extends string>({
  label,
  value,
  options,
  onChange,
  disabled,
  hint,
}: {
  label: string;
  value: T;
  options: { value: T; label: string }[];
  onChange: (value: T) => void;
  disabled?: boolean;
  hint?: string;
}) {
  return (
    <div className="flex flex-col gap-1.5">
      <span className="font-mono text-[11px] uppercase tracking-wide text-ink-muted">
        {label}
      </span>
      <div role="group" aria-label={label} className="flex rounded-control border border-border-strong p-0.5">
        {options.map((option) => (
          <button
            key={option.value}
            type="button"
            onClick={() => onChange(option.value)}
            aria-pressed={value === option.value}
            disabled={disabled}
            className={cn(
              "h-8 flex-1 rounded-control text-xs font-medium transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent disabled:cursor-not-allowed disabled:opacity-50",
              value === option.value
                ? "bg-accent text-accent-contrast"
                : "text-ink-muted hover:text-ink",
            )}
          >
            {option.label}
          </button>
        ))}
      </div>
      {disabled && hint && (
        <span className="text-[11px] leading-snug text-ink-muted">{hint}</span>
      )}
    </div>
  );
}

function Toggle({
  label,
  checked,
  onChange,
}: {
  label: string;
  checked: boolean;
  onChange: (checked: boolean) => void;
}) {
  return (
    <div className="flex items-center justify-between gap-3">
      <span className="font-mono text-[11px] uppercase tracking-wide text-ink-muted">
        {label}
      </span>
      <button
        type="button"
        role="switch"
        aria-checked={checked}
        aria-label={label}
        onClick={() => onChange(!checked)}
        className={cn(
          "relative h-6 w-11 shrink-0 rounded-control border transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent",
          checked ? "border-accent bg-accent" : "border-border-strong bg-surface-raised",
        )}
      >
        <span
          aria-hidden
          className={cn(
            "absolute top-[2px] h-[18px] w-[18px] rounded-full bg-surface shadow-sm transition-transform",
            checked ? "translate-x-[22px]" : "translate-x-[2px]",
          )}
        />
      </button>
    </div>
  );
}

function Slider({
  label,
  value,
  display,
  min,
  max,
  step,
  onChange,
}: {
  label: string;
  value: number;
  display: string;
  min: number;
  max: number;
  step: number;
  onChange: (value: number) => void;
}) {
  return (
    <label className="flex flex-col gap-1.5">
      <span className="flex items-baseline justify-between">
        <span className="font-mono text-[11px] uppercase tracking-wide text-ink-muted">
          {label}
        </span>
        <span className="font-mono text-[11px] tabular-nums text-ink">{display}</span>
      </span>
      <input
        type="range"
        min={min}
        max={max}
        step={step}
        value={value}
        onChange={(event) => onChange(Number(event.target.value))}
        className="w-full accent-accent"
      />
    </label>
  );
}

export function TypographyPopover({ settings, onChange, editBookSettings, onEditBookSettings, hasBookSettings, onResetBookSettings, focusMode, onToggleFocus }: TypographyPopoverProps) {
  const { t } = useLanguage();
  return (
    <div className="flex w-full flex-col gap-4">
      <Segmented
        label={t("Ajustes de composición")}
        value={editBookSettings ? "book" : "all"}
        options={[{ value: "all", label: t("Todos los libros") }, { value: "book", label: t("Solo este libro") }]}
        onChange={(scope) => onEditBookSettings(scope === "book")}
      />
      {editBookSettings && hasBookSettings && (
        <button type="button" className="self-start text-sm text-accent underline" onClick={onResetBookSettings}>
          {t("Volver a los ajustes generales")}
        </button>
      )}
      <div className="flex flex-col gap-1.5">
        <span className="font-mono text-[11px] uppercase tracking-wide text-ink-muted">
          {t("Fuente")}
        </span>
        <div role="group" aria-label={t("Fuente")} className="grid grid-cols-2 gap-1.5">
          {(
            [
              { value: "serif", label: "Literata", sample: "Aa", stack: '"Literata", Georgia, serif' },
              { value: "garamond", label: "Garamond", sample: "Aa", stack: '"EB Garamond", Georgia, serif' },
              { value: "sans", label: "Inter", sample: "Aa", stack: '"Inter Variable", system-ui, sans-serif' },
              { value: "hyperlegible", label: "Hyperlegible", sample: "Aa", stack: '"Atkinson Hyperlegible", system-ui, sans-serif' },
              { value: "original", label: "Original", sample: "Aa", stack: 'Georgia, "Times New Roman", serif' },
            ] as const
          ).map((option) => (
            <button
              key={option.value}
              type="button"
              onClick={() => onChange({ font: option.value })}
              aria-pressed={settings.font === option.value}
              title={option.value === "original" ? t("Usa la tipografía original del EPUB") : undefined}
              className={cn(
                "flex flex-col items-start gap-0.5 rounded-control border px-2.5 py-2 text-left transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent",
                settings.font === option.value
                  ? "border-accent bg-accent-soft text-accent"
                  : "border-border-strong text-ink-muted hover:text-ink",
              )}
            >
              <span aria-hidden className="text-lg leading-none" style={{ fontFamily: option.stack }}>
                {option.sample}
              </span>
              <span className="text-[11px] font-medium">{option.label}</span>
            </button>
          ))}
        </div>
      </div>
      <Segmented<ReaderSettings["fontScope"]>
        label={t("Aplicar la fuente a")}
        value={settings.fontScope}
        disabled={settings.font === "original"}
        options={[{ value: "body", label: t("Cuerpo") }, { value: "all", label: t("Cuerpo y títulos") }]}
        onChange={(fontScope) => onChange({ fontScope })}
      />
      <Segmented<ReaderSettings["textWidth"]>
        label={t("Ancho del texto")}
        value={settings.textWidth}
        options={[{ value: "narrow", label: t("Estrecho") }, { value: "current", label: t("Actual") }, { value: "wide", label: t("Amplio") }]}
        onChange={(textWidth) => onChange({ textWidth })}
      />
      <section className="flex flex-col gap-3 border-t border-border-subtle pt-4" aria-label={t("Panel de notas y cuaderno")}>
        <h3 className="font-display text-xs font-bold uppercase tracking-wide text-ink">
          {t("Panel de notas y cuaderno")}
        </h3>
        <Slider
          label={t("Ancho de la pestaña lateral")}
          value={settings.notebookPanelWidth}
          display={`${settings.notebookPanelWidth} px`}
          min={READER_LIMITS.notebookPanelWidth.min}
          max={READER_LIMITS.notebookPanelWidth.max}
          step={20}
          onChange={(notebookPanelWidth) => onChange({ notebookPanelWidth })}
        />
        <Slider
          label={t("Largo visible de la cita")}
          value={settings.notebookQuoteHeight}
          display={`${settings.notebookQuoteHeight} px`}
          min={READER_LIMITS.notebookQuoteHeight.min}
          max={READER_LIMITS.notebookQuoteHeight.max}
          step={12}
          onChange={(notebookQuoteHeight) => onChange({ notebookQuoteHeight })}
        />
        <p className="text-xs leading-relaxed text-ink-muted">
          {t("El ancho cambia la pestaña lateral; el largo controla cuánto texto citado se muestra arriba de la nota. Los cambios se guardan automáticamente.")}
        </p>
      </section>
      <Segmented<ReaderSettings["columns"]>
        label={t("Páginas visibles")}
        value={settings.columns}
        disabled={settings.mode === "scroll"}
        options={[{ value: "auto", label: t("Automático") }, { value: "single", label: t("Una página") }]}
        onChange={(columns) => onChange({ columns })}
      />
      <Toggle label={t("Páginas restantes del capítulo")} checked={settings.chapterRemaining}
        onChange={(chapterRemaining) => onChange({ chapterRemaining })} />
      <Segmented
        label={t("Modo")}
        value={settings.mode}
        options={[
          { value: "paginated", label: t("Paginado") },
          { value: "scroll", label: t("Continuo") },
        ]}
        onChange={(mode) => onChange({ mode })}
      />
      <Toggle
        label={t("Zonas de paso")}
        checked={settings.tapZones}
        onChange={(tapZones) => onChange({ tapZones })}
      />
      <Segmented
        label={t("Justificación")}
        value={settings.justify ? "justify" : "left"}
        options={[
          { value: "justify", label: t("Justificado") },
          { value: "left", label: t("A bandera") },
        ]}
        onChange={(value) => onChange({ justify: value === "justify" })}
      />
      <Toggle
        label={t("Guionado")}
        checked={settings.hyphens}
        onChange={(hyphens) => onChange({ hyphens })}
      />
      <Slider
        label={t("Espacio entre párrafos")}
        value={settings.paragraphSpacing}
        display={`${settings.paragraphSpacing.toFixed(1)} em`}
        min={READER_LIMITS.paragraphSpacing.min}
        max={READER_LIMITS.paragraphSpacing.max}
        step={0.1}
        onChange={(paragraphSpacing) => onChange({ paragraphSpacing })}
      />
      <Slider
        label={t("Espacio entre letras")}
        value={settings.letterSpacing}
        display={`${settings.letterSpacing.toFixed(2)} em`}
        min={READER_LIMITS.letterSpacing.min}
        max={READER_LIMITS.letterSpacing.max}
        step={0.01}
        onChange={(letterSpacing) => onChange({ letterSpacing })}
      />
      <Toggle
        label={t("Números de página")}
        checked={settings.footerPages}
        onChange={(footerPages) => onChange({ footerPages })}
      />
      <Segmented
        label={t("Ayuda de foco")}
        value={settings.focusAid}
        options={[
          { value: "none", label: t("Ninguna") },
          { value: "ruler", label: t("Regla") },
          { value: "paragraph", label: t("Párrafo") },
        ]}
        onChange={(focusAid) => onChange({ focusAid })}
      />
      <Toggle
        label={t("Modo concentración")}
        checked={focusMode}
        onChange={onToggleFocus}
      />
      <Slider
        label={t("Tamaño")}
        value={settings.fontSize}
        display={`${settings.fontSize} px`}
        min={READER_LIMITS.fontSize.min}
        max={READER_LIMITS.fontSize.max}
        step={1}
        onChange={(fontSize) => onChange({ fontSize })}
      />
      <Slider
        label={t("Interlineado")}
        value={settings.lineHeight}
        display={settings.lineHeight.toFixed(2)}
        min={READER_LIMITS.lineHeight.min}
        max={READER_LIMITS.lineHeight.max}
        step={0.05}
        onChange={(lineHeight) => onChange({ lineHeight })}
      />
      <Slider
        label={t("Márgenes")}
        value={settings.margin}
        display={`${settings.margin} px`}
        min={READER_LIMITS.margin.min}
        max={READER_LIMITS.margin.max}
        step={4}
        onChange={(margin) => onChange({ margin })}
      />
    </div>
  );
}
