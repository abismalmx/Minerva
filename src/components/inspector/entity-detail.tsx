/**
 * Ficha de entidad: avatar con atribución Wikimedia, datos editables,
 * resumen de Wikipedia, definición RAE y candidatos de imagen de Commons.
 * Todas las consultas nacen de un clic explícito.
 */
import { useEffect, useRef, useState } from "react";
import { ArrowLeft, BookOpen, ImagePlus, Link as LinkIcon, RefreshCw, Search, Trash2 } from "lucide-react";

import { Button } from "../ui/button";
import {
  LookupError,
  formatRaeDefinition,
  lookupWikipedia,
  lookupWord,
  saveEntityImage,
  searchImages,
  type ImageCandidate,
  type WikiCandidate,
} from "../../lib/lookup";
import { avatarSrc, cn } from "../../lib/utils";
import { ENTITY_TYPES, type BookWithProgress, type Entity, type EntityType } from "../../types";
import { useLanguage } from "../../lib/language";

const TYPE_LABELS: Record<EntityType, string> = {
  character: "Personaje",
  concept: "Concepto",
  location: "Lugar",
  term: "Término",
};

export interface EntityDetailProps {
  entity: Entity;
  book: BookWithProgress;
  onSave: (entity: Entity) => Promise<void>;
  onDelete: (entityId: string) => Promise<void>;
  onBack: () => void;
  onOpenArticle: (title: string, entityId: string) => void;
}

function articleTitleFromUrl(url: string, fallback: string): string {
  const marker = "/wiki/";
  const index = url.indexOf(marker);
  if (index < 0) return fallback;
  try {
    return decodeURIComponent(url.slice(index + marker.length)).split("#")[0] || fallback;
  } catch {
    return fallback;
  }
}

function errorMessage(cause: unknown): string {
  if (cause instanceof LookupError) return cause.message;
  return cause instanceof Error ? cause.message : "La consulta falló.";
}

export function EntityDetail({ entity, book, onSave, onDelete, onBack, onOpenArticle }: EntityDetailProps) {
  const { t, language } = useLanguage();
  const [name, setName] = useState(entity.name);
  const [entityType, setEntityType] = useState<EntityType>(entity.entityType);
  const [aliases, setAliases] = useState(entity.aliases ?? "");
  const [description, setDescription] = useState(entity.description ?? "");

  const [wikiBusy, setWikiBusy] = useState(false);
  const [wikiError, setWikiError] = useState<string | null>(null);
  const [wikiCandidates, setWikiCandidates] = useState<WikiCandidate[]>([]);
  const [raeBusy, setRaeBusy] = useState(false);
  const [raeError, setRaeError] = useState<string | null>(null);
  const [raeSuggestions, setRaeSuggestions] = useState<string[]>([]);
  const [imgBusy, setImgBusy] = useState(false);
  const [imgError, setImgError] = useState<string | null>(null);
  const [candidates, setCandidates] = useState<ImageCandidate[]>([]);
  const [imageSearchQuery, setImageSearchQuery] = useState(entity.name);
  const [customImageUrl, setCustomImageUrl] = useState("");
  const [showCustomUrlInput, setShowCustomUrlInput] = useState(false);
  const [confirming, setConfirming] = useState(false);
  const descriptionRef = useRef<HTMLTextAreaElement>(null);

  // La descripción crece con su contenido (hasta media pantalla) para leerla
  // y editarla cómodamente sin pelear con un cuadro diminuto.
  useEffect(() => {
    const el = descriptionRef.current;
    if (!el) return;
    el.style.height = "auto";
    el.style.height = `${Math.min(el.scrollHeight + 2, Math.round(window.innerHeight * 0.5))}px`;
  }, [description]);

  const fieldsRef = useRef({ name, entityType, aliases, description });
  fieldsRef.current = { name, entityType, aliases, description };
  const entityRef = useRef(entity);
  entityRef.current = entity;

  useEffect(() => {
    const timer = window.setTimeout(() => {
      const fields = fieldsRef.current;
      void onSave({
        ...entityRef.current,
        name: fields.name.trim() || entityRef.current.name,
        entityType: fields.entityType,
        aliases: fields.aliases.trim() || null,
        description: fields.description.trim() || null,
        updatedAt: null,
      });
    }, 600);
    return () => window.clearTimeout(timer);
  }, [name, entityType, aliases, description, onSave]);

  function patch(partial: Partial<Entity>) {
    const fields = fieldsRef.current;
    void onSave({
      ...entityRef.current,
      name: fields.name.trim() || entityRef.current.name,
      entityType: fields.entityType,
      aliases: fields.aliases.trim() || null,
      description: fields.description.trim() || null,
      ...partial,
      updatedAt: null,
    });
  }

  async function fetchWiki(query: string) {
    setWikiBusy(true);
    setWikiError(null);
    try {
      const result = await lookupWikipedia(query, language);
      if (result.kind === "summary") {
        setWikiCandidates([]);
        patch({
          wikiSummary: result.extract,
          wikiUrl: result.pageUrl,
          description: entityRef.current.description ?? result.extract,
        });
      } else {
        setWikiCandidates(result.candidates);
      }
    } catch (cause) {
      setWikiError(errorMessage(cause));
    } finally {
      setWikiBusy(false);
    }
  }

  async function fetchRae(query: string) {
    setRaeBusy(true);
    setRaeError(null);
    try {
      const result = await lookupWord(query);
      if (result.meanings.length > 0) {
        setRaeSuggestions([]);
        patch({ raeDefinition: formatRaeDefinition(result) });
      } else {
        setRaeSuggestions(result.suggestions);
      }
    } catch (cause) {
      setRaeError(errorMessage(cause));
    } finally {
      setRaeBusy(false);
    }
  }

  async function fetchImages(overrideQuery?: string) {
    const q = (overrideQuery ?? imageSearchQuery ?? fieldsRef.current.name ?? entity.name).trim();
    if (!q) return;
    setImgBusy(true);
    setImgError(null);
    try {
      setCandidates(await searchImages(q));
    } catch (cause) {
      setImgError(errorMessage(cause));
    } finally {
      setImgBusy(false);
    }
  }

  async function saveFromUrl(urlToSave: string) {
    const trimmed = urlToSave.trim();
    if (!trimmed) return;
    setImgBusy(true);
    setImgError(null);
    try {
      const path = await saveEntityImage(book.id, entity.id, trimmed);
      patch({
        avatarLocalPath: path,
        imageSourceUrl: trimmed,
        imageAuthor: "URL externa",
        imageLicense: null,
      });
      setCustomImageUrl("");
      setShowCustomUrlInput(false);
      setCandidates([]);
    } catch (cause) {
      setImgError(errorMessage(cause));
    } finally {
      setImgBusy(false);
    }
  }

  async function pickImage(candidate: ImageCandidate) {
    setImgBusy(true);
    setImgError(null);
    try {
      let path: string;
      try {
        path = await saveEntityImage(book.id, entity.id, candidate.url);
      } catch (primaryError) {
        // Algunos hosts bloquean la descarga directa; la miniatura del
        // buscador (Bing/Wikipedia) suele estar accesible y sirve de respaldo.
        if (!candidate.thumbUrl || candidate.thumbUrl === candidate.url) throw primaryError;
        path = await saveEntityImage(book.id, entity.id, candidate.thumbUrl);
      }
      patch({
        avatarLocalPath: path,
        imageSourceUrl: candidate.sourceUrl,
        imageAuthor: candidate.author,
        imageLicense: candidate.license,
      });
      setCandidates([]);
    } catch (cause) {
      setImgError(errorMessage(cause));
    } finally {
      setImgBusy(false);
    }
  }

  const avatar = avatarSrc(entity.avatarLocalPath);
  const initials = entity.name
    .split(/\s+/)
    .slice(0, 2)
    .map((word) => word[0]?.toUpperCase() ?? "")
    .join("");

  return (
    <div className="scrollbar-thin min-h-0 flex-1 overflow-y-auto">
      <div className="flex items-center gap-2 border-b border-border-subtle p-3">
        <button
          type="button"
          onClick={onBack}
          aria-label={t("Volver a la galería")}
          className="inline-flex h-8 w-8 items-center justify-center rounded-control text-ink-muted transition-colors hover:bg-surface-raised hover:text-ink"
        >
          <ArrowLeft aria-hidden className="h-4 w-4" />
        </button>
        <span className="font-mono text-[10px] uppercase tracking-wide text-ink-muted">
          {t(TYPE_LABELS[entity.entityType])}
        </span>
        <button
          type="button"
          onClick={() => {
            if (confirming) void onDelete(entity.id);
            else setConfirming(true);
          }}
          onBlur={() => setConfirming(false)}
          className="ml-auto inline-flex h-8 items-center gap-1.5 rounded-control px-2.5 text-[11px] text-ink-muted transition-colors hover:bg-danger/10 hover:text-danger"
        >
          <Trash2 aria-hidden className="h-3.5 w-3.5" />
          {t(confirming ? "¿Seguro?" : "Eliminar")}
        </button>
      </div>

      <div className="flex flex-col gap-4 p-4">
        <div className="flex items-start gap-3">
          {avatar ? (
            <img
              src={avatar}
              alt={`${t("Avatar")} ${entity.name}`}
              className="h-20 w-20 shrink-0 rounded-panel object-cover ring-1 ring-border-subtle"
            />
          ) : (
            <span
              aria-hidden
              className="flex h-20 w-20 shrink-0 items-center justify-center rounded-panel bg-plate font-display text-xl font-bold text-plate-foil"
            >
              {initials || "?"}
            </span>
          )}
          <div className="flex min-w-0 flex-1 flex-col gap-2">
            <input
              value={name}
              onChange={(event) => setName(event.target.value)}
              aria-label={t("Nombre de la entidad")}
              className="h-9 w-full rounded-control border border-border-strong bg-surface px-3 text-sm font-medium outline-none focus-visible:ring-2 focus-visible:ring-accent"
            />
            <select
              value={entityType}
              onChange={(event) => setEntityType(event.target.value as EntityType)}
              aria-label={t("Tipo de entidad")}
              className="h-9 w-full appearance-none rounded-control border border-border-strong bg-surface px-3 text-xs outline-none focus-visible:ring-2 focus-visible:ring-accent"
            >
              {ENTITY_TYPES.map((type) => (
                <option key={type} value={type}>
                  {t(TYPE_LABELS[type])}
                </option>
              ))}
            </select>
          </div>
        </div>

        {entity.imageSourceUrl && (
          <p className="break-words font-mono text-[10px] leading-relaxed text-ink-muted">
            {language === "en" ? "Image:" : "Imagen:"} {entity.imageAuthor ?? (language === "en" ? "unknown author" : "autor desconocido")} ·{" "}
            {entity.imageLicense ?? (language === "en" ? "license not specified" : "licencia no indicada")} ·{" "}
            <a
              href={entity.imageSourceUrl}
              target="_blank"
              rel="noreferrer noopener"
              className="text-accent underline-offset-2 hover:underline"
            >
              {t("fuente")}
            </a>
          </p>
        )}

        <label className="flex flex-col gap-1.5">
          <span className="font-mono text-[11px] uppercase tracking-wide text-ink-muted">
            {t("Alias en el texto (separados por coma)")}
          </span>
          <input
            value={aliases}
            onChange={(event) => setAliases(event.target.value)}
            placeholder={language === "en" ? "e.g. Schopenhauer, the philosopher" : "p. ej. Schopenhauer, el filósofo"}
            className="h-9 w-full rounded-control border border-border-strong bg-surface px-3 text-xs outline-none focus-visible:ring-2 focus-visible:ring-accent"
          />
        </label>

        <label className="flex flex-col gap-1.5">
          <span className="font-mono text-[11px] uppercase tracking-wide text-ink-muted">
            {t("Descripción")}
          </span>
          <textarea
            ref={descriptionRef}
            value={description}
            onChange={(event) => setDescription(event.target.value)}
            rows={8}
            aria-label={t("Descripción de la entidad")}
            className="max-h-[60vh] min-h-40 w-full resize-y overflow-y-auto rounded-panel border border-border-strong bg-surface px-3 py-2 text-xs leading-relaxed outline-none focus-visible:ring-2 focus-visible:ring-accent"
          />
        </label>

        <section className="flex flex-col gap-2 border-t border-border-subtle pt-3">
          <div className="flex items-center justify-between gap-2">
            <h4 className="font-display text-xs font-bold uppercase tracking-[0.08em] text-ink-muted">
              Wikipedia
            </h4>
            <Button variant="outline" size="sm" disabled={wikiBusy} onClick={() => void fetchWiki(name || entity.name)}>
              <RefreshCw aria-hidden className={cn("h-3.5 w-3.5", wikiBusy && "animate-spin")} />
              {t("Buscar")}
            </Button>
          </div>
          {wikiError && <p className="text-xs text-danger">{wikiError}</p>}
          {entity.wikiSummary ? (
            <p className="text-xs leading-relaxed text-ink">{entity.wikiSummary}</p>
          ) : (
            <p className="text-xs text-ink-muted">{t("Sin resumen guardado.")}</p>
          )}
          {entity.wikiUrl && (
            <button
              type="button"
              onClick={() =>
                onOpenArticle(articleTitleFromUrl(entity.wikiUrl!, entity.name), entity.id)
              }
              className="inline-flex items-center gap-1.5 self-start text-xs text-accent underline-offset-2 hover:underline"
            >
              <BookOpen aria-hidden className="h-3.5 w-3.5" />
              {t("Abrir artículo")}
            </button>
          )}
          {wikiCandidates.length > 0 && (
            <div className="flex flex-col gap-1">
              <p className="text-xs text-ink-muted">{t("Varios significados; elige uno:")}</p>
              {wikiCandidates.map((candidate) => (
                <button
                  key={candidate.title}
                  type="button"
                  onClick={() => void fetchWiki(candidate.title)}
                  className="rounded-control bg-surface-raised px-3 py-1.5 text-left text-xs transition-colors hover:bg-accent-soft hover:text-accent"
                >
                  {candidate.title}
                  {candidate.description ? ` — ${candidate.description}` : ""}
                </button>
              ))}
            </div>
          )}
        </section>

        <section className="flex flex-col gap-2 border-t border-border-subtle pt-3">
          <div className="flex items-center justify-between gap-2">
            <h4 className="font-display text-xs font-bold uppercase tracking-[0.08em] text-ink-muted">
              RAE
            </h4>
            <Button variant="outline" size="sm" disabled={raeBusy} onClick={() => void fetchRae(name || entity.name)}>
              <RefreshCw aria-hidden className={cn("h-3.5 w-3.5", raeBusy && "animate-spin")} />
              {t("Buscar")}
            </Button>
          </div>
          {raeError && <p className="text-xs text-danger">{raeError}</p>}
          {entity.raeDefinition ? (
            <p className="whitespace-pre-wrap text-xs leading-relaxed text-ink">
              {entity.raeDefinition}
            </p>
          ) : (
            <p className="text-xs text-ink-muted">{t("Sin definición guardada.")}</p>
          )}
          {raeSuggestions.length > 0 && (
            <div className="flex flex-wrap gap-1.5">
              {raeSuggestions.map((suggestion) => (
                <button
                  key={suggestion}
                  type="button"
                  onClick={() => void fetchRae(suggestion)}
                  className="h-7 rounded-control bg-accent-soft px-3 text-xs font-medium text-accent transition-colors hover:bg-accent/20"
                >
                  {suggestion}
                </button>
              ))}
            </div>
          )}
        </section>

        <section className="flex flex-col gap-2.5 border-t border-border-subtle pt-3">
          <div className="flex items-center justify-between gap-2">
            <h4 className="font-display text-xs font-bold uppercase tracking-[0.08em] text-ink-muted">
              {t("Imágenes (Búsqueda Web)")}
            </h4>
            <Button
              variant="outline"
              size="sm"
              disabled={imgBusy}
              onClick={() => void fetchImages()}
              className="h-7 text-xs"
            >
              <ImagePlus aria-hidden className="h-3.5 w-3.5" />
              {t("Buscar")}
            </Button>
          </div>

          {/* Barra de búsqueda interactiva */}
          <div className="flex items-center gap-1.5">
            <div className="relative flex-1">
              <Search aria-hidden className="absolute left-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-ink-muted" />
              <input
                type="text"
                value={imageSearchQuery}
                onChange={(e) => setImageSearchQuery(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === "Enter") {
                    e.preventDefault();
                    void fetchImages(imageSearchQuery);
                  }
                }}
                placeholder={t("Buscar imágenes en la web…")}
                className="h-8 w-full rounded-control border border-border-subtle bg-surface-raised pl-8 pr-2.5 text-xs text-ink placeholder:text-ink-muted focus:border-accent focus:outline-none"
              />
            </div>
            <button
              type="button"
              onClick={() => setShowCustomUrlInput((v) => !v)}
              title={t("Pegar URL directa de imagen")}
              className="inline-flex h-8 w-8 items-center justify-center rounded-control border border-border-subtle text-ink-muted hover:border-accent hover:text-accent"
            >
              <LinkIcon aria-hidden className="h-3.5 w-3.5" />
            </button>
          </div>

          {showCustomUrlInput && (
            <div className="flex items-center gap-1.5 rounded-panel border border-border-subtle bg-surface-raised p-1.5">
              <input
                type="url"
                value={customImageUrl}
                onChange={(e) => setCustomImageUrl(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === "Enter") {
                    e.preventDefault();
                    void saveFromUrl(customImageUrl);
                  }
                }}
                placeholder={t("Pegar enlace de imagen (https://...)")}
                className="h-7 flex-1 rounded-control border border-border-subtle bg-surface px-2 text-xs text-ink placeholder:text-ink-muted focus:border-accent focus:outline-none"
              />
              <Button
                size="sm"
                variant="default"
                disabled={!customImageUrl.trim() || imgBusy}
                onClick={() => void saveFromUrl(customImageUrl)}
                className="h-7 px-2.5 text-xs"
              >
                {t("Guardar")}
              </Button>
            </div>
          )}

          {imgError && <p className="text-xs text-danger">{imgError}</p>}
          {imgBusy && candidates.length === 0 && (
            <p className="text-xs text-ink-muted" role="status">{t("Buscando imágenes…")}</p>
          )}
          {candidates.length > 0 && (
            <div className="grid grid-cols-2 gap-2">
              {candidates.map((candidate) => (
                <button
                  key={candidate.url}
                  type="button"
                  onClick={() => void pickImage(candidate)}
                  className="flex flex-col gap-1 rounded-panel border border-border-subtle bg-surface p-2 text-left transition-colors hover:bg-surface-raised"
                >
                  <img
                    src={candidate.thumbUrl ?? candidate.url}
                    alt={candidate.title}
                    referrerPolicy="no-referrer"
                    className="aspect-square w-full rounded-control object-cover"
                    loading="lazy"
                  />
                  <span className="line-clamp-1 text-[10px] font-medium">{candidate.title}</span>
                  <span className="line-clamp-1 font-mono text-[9px] text-ink-muted">
                    {candidate.author ?? "Web"} · {candidate.license ?? "Web"}
                  </span>
                </button>
              ))}
            </div>
          )}
          <p className="text-[10px] leading-relaxed text-ink-muted">
            {t("Imágenes directas de la web y Wikipedia. Toca cualquier imagen para seleccionarla como avatar o pega un enlace directo.")}
          </p>
        </section>
      </div>
    </div>
  );
}
