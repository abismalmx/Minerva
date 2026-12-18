/**
 * Inspector de entidades del libro: galería con filtros por tipo y búsqueda,
 * ficha de entidad, resultados de consulta bajo demanda y ajustes de RAE.
 */
import { useEffect, useMemo, useState } from "react";
import { ArrowLeft, Search, Settings2 } from "lucide-react";

import { EntityDetail } from "./entity-detail";
import { LookupResult, type EntitySeed, type LookupRequest } from "./lookup-result";
import { LookupSettings } from "./lookup-settings";
import type { EntitiesStatus } from "../../hooks/useEntities";
import { avatarSrc, cn } from "../../lib/utils";
import { ENTITY_TYPES, type BookWithProgress, type Entity, type EntityType } from "../../types";
import { useLanguage } from "../../lib/language";

const TYPE_LABELS: Record<EntityType, string> = {
  character: "Personajes",
  concept: "Conceptos",
  location: "Lugares",
  term: "Términos",
};

type Mode =
  | { t: "gallery" }
  | { t: "detail"; id: string }
  | { t: "lookup"; request: LookupRequest }
  | { t: "settings" };

export interface InspectorPanelProps {
  book: BookWithProgress;
  /** Estado de entidades elevado al lector: las marcas del texto dependen
   *  de la misma lista que muestra la galería. */
  entities: Entity[];
  status: EntitiesStatus;
  save: (entity: Entity) => Promise<void>;
  remove: (entityId: string) => Promise<void>;
  lookupRequest: LookupRequest | null;
  onLookupConsumed: () => void;
  focusEntityId: string | null;
  onFocusConsumed: () => void;
  onOpenArticle: (title: string, entityId?: string | null) => void;
}

export function InspectorPanel({
  book,
  entities,
  status,
  save,
  remove,
  lookupRequest,
  onLookupConsumed,
  focusEntityId,
  onFocusConsumed,
  onOpenArticle,
}: InspectorPanelProps) {
  const { t, language } = useLanguage();
  const [mode, setMode] = useState<Mode>({ t: "gallery" });
  const [query, setQuery] = useState("");
  const [typeFilter, setTypeFilter] = useState<EntityType | "all">("all");

  useEffect(() => {
    if (!lookupRequest) return;
    setMode({ t: "lookup", request: lookupRequest });
    onLookupConsumed();
  }, [lookupRequest, onLookupConsumed]);

  useEffect(() => {
    if (!focusEntityId) return;
    setMode({ t: "detail", id: focusEntityId });
    onFocusConsumed();
  }, [focusEntityId, onFocusConsumed]);

  const visible = useMemo(() => {
    const q = query.trim().toLowerCase();
    return entities
      .filter((entity) => typeFilter === "all" || entity.entityType === typeFilter)
      .filter(
        (entity) =>
          !q ||
          entity.name.toLowerCase().includes(q) ||
          (entity.aliases ?? "").toLowerCase().includes(q),
      )
      .sort((a, b) => a.name.localeCompare(b.name, "es"));
  }, [entities, query, typeFilter]);

  async function createEntity(seed: EntitySeed) {
    const entity: Entity = {
      id: crypto.randomUUID(),
      bookId: book.id,
      name: seed.name,
      entityType: seed.entityType,
      avatarLocalPath: null,
      description: seed.description,
      wikiUrl: seed.wikiUrl,
      wikiSummary: seed.wikiSummary,
      raeDefinition: seed.raeDefinition,
      imageSourceUrl: null,
      imageAuthor: null,
      imageLicense: null,
      aliases: null,
      cfiAnchor: seed.cfiAnchor,
      createdAt: null,
      updatedAt: null,
    };
    await save(entity);
    setMode({ t: "detail", id: entity.id });
  }

  if (mode.t === "lookup") {
    return (
      <div className="flex min-h-0 flex-1 flex-col">
        <div className="flex items-center gap-2 border-b border-border-subtle p-3">
          <button
            type="button"
            onClick={() => setMode({ t: "gallery" })}
            aria-label={t("Volver a la galería")}
            className="inline-flex h-8 w-8 items-center justify-center rounded-control text-ink-muted transition-colors hover:bg-surface-raised hover:text-ink"
          >
            <ArrowLeft aria-hidden className="h-4 w-4" />
          </button>
          <span className="font-mono text-[10px] uppercase tracking-wide text-ink-muted">
            {t("Consulta bajo demanda")}
          </span>
        </div>
        <LookupResult
          request={mode.request}
          lang={language}
          onSaveEntity={(seed) => void createEntity(seed)}
          onRequery={(request) => setMode({ t: "lookup", request })}
          onOpenArticle={(title) => onOpenArticle(title, null)}
        />
      </div>
    );
  }

  if (mode.t === "settings") {
    return (
      <div className="flex min-h-0 flex-1 flex-col">
        <div className="flex items-center gap-2 border-b border-border-subtle p-3">
          <button
            type="button"
            onClick={() => setMode({ t: "gallery" })}
            aria-label={t("Volver a la galería")}
            className="inline-flex h-8 w-8 items-center justify-center rounded-control text-ink-muted transition-colors hover:bg-surface-raised hover:text-ink"
          >
            <ArrowLeft aria-hidden className="h-4 w-4" />
          </button>
          <span className="font-mono text-[10px] uppercase tracking-wide text-ink-muted">
            {t("Ajustes")}
          </span>
        </div>
        <div className="scrollbar-thin min-h-0 flex-1 overflow-y-auto">
          <LookupSettings />
        </div>
      </div>
    );
  }

  if (mode.t === "detail") {
    const entity = entities.find((entry) => entry.id === mode.id);
    if (entity) {
      return (
        <EntityDetail
          key={entity.id}
          entity={entity}
          book={book}
          onSave={save}
          onDelete={async (id) => {
            await remove(id);
            setMode({ t: "gallery" });
          }}
          onBack={() => setMode({ t: "gallery" })}
          onOpenArticle={onOpenArticle}
        />
      );
    }
  }

  return (
    <div className="flex min-h-0 flex-1 flex-col">
      <div className="flex flex-col gap-2 p-3 pb-0">
        <div className="relative">
          <Search
            aria-hidden
            className="pointer-events-none absolute left-3 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-ink-muted"
          />
          <input
            type="search"
            value={query}
            onChange={(event) => setQuery(event.target.value)}
            placeholder={t("Buscar entidad o alias")}
            aria-label={t("Buscar entidad o alias")}
            className="h-9 w-full rounded-control border border-border-strong bg-surface pl-8 pr-3 text-xs outline-none placeholder:text-ink-muted/80 focus-visible:ring-2 focus-visible:ring-accent"
          />
        </div>
        <div className="flex flex-wrap gap-1">
          <button
            type="button"
            onClick={() => setTypeFilter("all")}
            aria-pressed={typeFilter === "all"}
            className={cn(
              "h-7 rounded-control px-2.5 text-[11px] font-medium transition-colors",
              typeFilter === "all"
                ? "bg-accent text-accent-contrast"
                : "bg-surface-raised text-ink-muted hover:text-ink",
            )}
          >
            {t("Todos")}
          </button>
          {ENTITY_TYPES.map((type) => (
            <button
              key={type}
              type="button"
              onClick={() => setTypeFilter(type)}
              aria-pressed={typeFilter === type}
              className={cn(
                "h-7 rounded-control px-2.5 text-[11px] font-medium transition-colors",
                typeFilter === type
                  ? "bg-accent text-accent-contrast"
                  : "bg-surface-raised text-ink-muted hover:text-ink",
              )}
            >
              {t(TYPE_LABELS[type])}
            </button>
          ))}
        </div>
      </div>

      <div className="scrollbar-thin min-h-0 flex-1 overflow-y-auto p-3">
        {status === "loading" ? (
          <p className="px-1 py-6 text-sm text-ink-muted">{t("Cargando entidades…")}</p>
        ) : visible.length === 0 ? (
          <div className="flex flex-col items-center gap-3 px-4 py-10 text-center">
            <img
              src="/minerva-logo.png"
              alt=""
              aria-hidden
              className="h-12 w-12 object-contain"
            />
            <p className="font-display text-sm font-bold uppercase tracking-[0.08em] text-ink-muted">
              {t(entities.length === 0 ? "Sin entidades aún" : "Nada por aquí")}
            </p>
            <p className="max-w-56 text-xs leading-relaxed text-ink-muted">
              {entities.length === 0
                ? t("Selecciona un nombre o concepto en el texto y pulsa «Guardar»: el libro se irá poblando de caras y ideas.")
                : t("Ninguna entidad coincide con el filtro o la búsqueda.")}
            </p>
          </div>
        ) : (
          <div className="grid grid-cols-3 gap-2">
            {visible.map((entity) => {
              const avatar = avatarSrc(entity.avatarLocalPath);
              const initials = entity.name
                .split(/\s+/)
                .slice(0, 2)
                .map((word) => word[0]?.toUpperCase() ?? "")
                .join("");
              return (
                <button
                  key={entity.id}
                  type="button"
                  onClick={() => setMode({ t: "detail", id: entity.id })}
                  className="flex flex-col gap-1.5 rounded-panel border border-border-subtle bg-surface p-2 text-left transition-colors hover:bg-surface-raised focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent"
                >
                  {avatar ? (
                    <img
                      src={avatar}
                      alt={`${t("Avatar")} ${entity.name}`}
                      className="aspect-square w-full rounded-control object-cover"
                    />
                  ) : (
                    <span
                      aria-hidden
                      className="flex aspect-square w-full items-center justify-center rounded-control bg-plate font-display text-lg font-bold text-plate-foil"
                    >
                      {initials || "?"}
                    </span>
                  )}
                  <span className="line-clamp-2 text-xs font-medium leading-snug">
                    {entity.name}
                  </span>
                  <span className="font-mono text-[9px] uppercase tracking-wide text-ink-muted">
                    {t(TYPE_LABELS[entity.entityType])}
                  </span>
                </button>
              );
            })}
          </div>
        )}
      </div>

      <div className="border-t border-border-subtle p-3">
        <button
          type="button"
          onClick={() => setMode({ t: "settings" })}
          className="inline-flex h-8 items-center gap-1.5 rounded-control px-2.5 text-[11px] text-ink-muted transition-colors hover:bg-surface-raised hover:text-ink"
        >
          <Settings2 aria-hidden className="h-3.5 w-3.5" />
          {t("Ajustes de consulta (clave RAE)")}
        </button>
      </div>
    </div>
  );
}
