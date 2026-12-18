/**
 * Resultado de una consulta bajo demanda (RAE o Wikipedia) nacida de la
 * barra de selección. Estados: carga, error con reintento, límite de
 * velocidad con cuenta atrás, palabra inexistente con sugerencias,
 * desambiguación con candidatos. Guardar convierte el resultado en entidad.
 */
import { useCallback, useEffect, useState } from "react";
import { openUrl } from "@tauri-apps/plugin-opener";
import { BookOpen, ExternalLink, UserPlus } from "lucide-react";

import { Button } from "../ui/button";
import {
  LookupError,
  MERRIAM_API_KEY_REQUIRED,
  formatRaeDefinition,
  lookupMerriamWebster,
  lookupWikipedia,
  lookupWord,
  type WikiLookup,
  type WordLookup,
} from "../../lib/lookup";
import { isTauri } from "../../hooks/useLibrary";
import type { EntityType } from "../../types";
import { useLanguage } from "../../lib/language";
import { getAppSetting, setAppSetting } from "../../lib/db";

export interface LookupRequest {
  kind: "rae" | "merriam" | "wiki";
  query: string;
  /** Ocurrencia del libro desde la que se abrió la consulta. */
  cfiAnchor: string | null;
}

export interface EntitySeed {
  name: string;
  entityType: EntityType;
  description: string | null;
  wikiUrl: string | null;
  wikiSummary: string | null;
  raeDefinition: string | null;
  cfiAnchor: string | null;
}

export interface LookupResultProps {
  request: LookupRequest;
  lang: string;
  onSaveEntity: (seed: EntitySeed) => void;
  onRequery: (request: LookupRequest) => void;
  onOpenArticle: (title: string) => void;
}

function openExternal(url: string) {
  if (isTauri) void openUrl(url).catch(() => undefined);
  else window.open(url, "_blank", "noopener");
}

export function LookupResult({ request, lang, onSaveEntity, onRequery, onOpenArticle }: LookupResultProps) {
  const { t, language } = useLanguage();
  const [word, setWord] = useState<WordLookup | null>(null);
  const [wiki, setWiki] = useState<WikiLookup | null>(null);
  const [busy, setBusy] = useState(true);
  const [error, setError] = useState<LookupError | null>(null);
  const [countdown, setCountdown] = useState(0);
  const [merriamApiKey, setMerriamApiKey] = useState("");

  useEffect(() => {
    let cancelled = false;
    void (async () => {
      const stored = isTauri
        ? await getAppSetting("merriam_webster_api_key").catch(() => null)
        : (() => { try { return localStorage.getItem("merriam_webster_api_key"); } catch { return null; } })();
      if (!cancelled && stored) setMerriamApiKey(stored);
    })();
    return () => { cancelled = true; };
  }, []);

  const run = useCallback(async () => {
    setBusy(true);
    setError(null);
    setWord(null);
    setWiki(null);
    try {
      if (request.kind === "rae") {
        setWord(await lookupWord(request.query));
      } else if (request.kind === "merriam") {
        setWord(await lookupMerriamWebster(request.query));
      } else {
        setWiki(await lookupWikipedia(request.query, lang));
      }
    } catch (cause) {
      const lookupError =
        cause instanceof LookupError
          ? cause
          : new LookupError(
              cause instanceof Error ? cause.message : "La consulta falló.",
            );
      setError(lookupError);
      if (lookupError.retryAfter) setCountdown(lookupError.retryAfter);
    } finally {
      setBusy(false);
    }
  }, [request, lang]);

  useEffect(() => {
    void run();
  }, [run]);

  useEffect(() => {
    if (countdown <= 0) return;
    const timer = window.setTimeout(() => setCountdown((current) => current - 1), 1000);
    return () => window.clearTimeout(timer);
  }, [countdown]);

  const browserUrl =
    request.kind === "rae"
      ? `https://dle.rae.es/${encodeURIComponent(request.query)}`
      : `https://${lang || "es"}.wikipedia.org/wiki/${encodeURIComponent(request.query)}`;

  function save() {
    if (request.kind === "rae" && word) {
      onSaveEntity({
        name: word.word,
        entityType: "term",
        description: null,
        wikiUrl: null,
        wikiSummary: null,
        raeDefinition: formatRaeDefinition(word),
        cfiAnchor: request.cfiAnchor,
      });
      return;
    }
    if (wiki && wiki.kind === "summary") {
      onSaveEntity({
        name: wiki.title,
        entityType: "character",
        description: wiki.extract,
        wikiUrl: wiki.pageUrl,
        wikiSummary: wiki.extract,
        raeDefinition: null,
        cfiAnchor: request.cfiAnchor,
      });
    }
  }

  return (
    <div className="scrollbar-thin min-h-0 flex-1 overflow-y-auto p-4">
      <p className="font-mono text-[10px] uppercase tracking-wide text-ink-muted">
        {t(request.kind === "rae" ? "Consulta RAE" : request.kind === "merriam" ? "Consulta Merriam-Webster" : "Consulta Wikipedia")} · «{request.query}»
      </p>

      {busy && (
        <p className="py-6 text-sm text-ink-muted" role="status">{t("Consultando…")}</p>
      )}

      {error && (
        <div className="flex flex-col gap-3 py-4">
          <p className="text-sm leading-relaxed text-ink">
            {error.message === MERRIAM_API_KEY_REQUIRED
              ? (language === "en"
                  ? "Merriam-Webster requires a free API key to show definitions inside Minerva. The key stays on this device."
                  : "Merriam-Webster requiere una clave API gratuita para mostrar definiciones dentro de Minerva. La clave se guarda en este dispositivo.")
              : error.message}
          </p>
          {request.kind === "merriam" && error.message === MERRIAM_API_KEY_REQUIRED && (
            <div className="flex flex-col gap-2 rounded-panel border border-border-subtle bg-surface-raised p-3">
              <input
                type="password"
                value={merriamApiKey}
                onChange={(event) => setMerriamApiKey(event.target.value)}
                placeholder={language === "en" ? "Merriam-Webster API key" : "Clave API de Merriam-Webster"}
                autoComplete="off"
                className="h-9 w-full rounded-control border border-border-strong bg-surface px-3 font-mono text-xs outline-none focus-visible:ring-2 focus-visible:ring-accent"
              />
              <div className="flex flex-wrap items-center gap-2">
                <Button
                  size="sm"
                  disabled={!merriamApiKey.trim()}
                  onClick={() => {
                    const saveKey = isTauri
                      ? setAppSetting("merriam_webster_api_key", merriamApiKey.trim())
                      : Promise.resolve().then(() => localStorage.setItem("merriam_webster_api_key", merriamApiKey.trim()));
                    void saveKey.then(() => run());
                  }}
                >
                  {language === "en" ? "Save key and search" : "Guardar clave y buscar"}
                </Button>
                <a
                  href="https://www.dictionaryapi.com/register/index"
                  target="_blank"
                  rel="noreferrer noopener"
                  className="inline-flex items-center gap-1 text-xs text-accent underline-offset-2 hover:underline"
                >
                  <ExternalLink aria-hidden className="h-3.5 w-3.5" />
                  {language === "en" ? "Get an API key" : "Obtener una clave API"}
                </a>
              </div>
            </div>
          )}
          {countdown > 0 && (
            <p className="font-mono text-xs tabular-nums text-warning" role="status">
              {language === "en" ? `Retry available in ${countdown} s` : `Reintento disponible en ${countdown} s`}
            </p>
          )}
          <div className="flex flex-wrap gap-2">
            <Button size="sm" onClick={() => void run()} disabled={countdown > 0}>
              {t("Reintentar")}
            </Button>
            {request.kind !== "merriam" && <Button variant="outline" size="sm" onClick={() => openExternal(browserUrl)}>
              <ExternalLink aria-hidden className="h-3.5 w-3.5" />
              {t("Abrir en el navegador")}
            </Button>}
          </div>
        </div>
      )}

      {word && !busy && (
        <div className="flex flex-col gap-3 py-3">
          <div className="flex items-baseline justify-between gap-2">
            <h3 className="font-display text-lg font-bold uppercase tracking-[0.04em]">
              {word.word}
            </h3>
            <span className="font-mono text-[10px] uppercase text-ink-muted">
              {word.source === "rae" ? "RAE" : word.source === "merriam-webster" ? "Merriam-Webster" : "Wikcionario"}
              {word.cached ? (language === "en" ? " · cached" : " · caché") : ""}
            </span>
          </div>

          {word.meanings.length === 0 && (
            <div className="flex flex-col gap-2">
              <p className="text-sm text-ink-muted">
                {request.kind === "merriam"
                  ? (language === "en" ? "Merriam-Webster has no entry for this word." : "Merriam-Webster no registra esta palabra.")
                  : t("La RAE no registra esta palabra.")}
              </p>
              {word.suggestions.length > 0 && (
                <div className="flex flex-wrap gap-1.5">
                  {word.suggestions.map((suggestion) => (
                    <button
                      key={suggestion}
                      type="button"
                      onClick={() => onRequery({ ...request, query: suggestion })}
                      className="h-7 rounded-control bg-accent-soft px-3 text-xs font-medium text-accent transition-colors hover:bg-accent/20"
                    >
                      {suggestion}
                    </button>
                  ))}
                </div>
              )}
            </div>
          )}

          {word.meanings.map((meaning, meaningIndex) => (
            <div key={meaningIndex} className="flex flex-col gap-1.5">
              {meaning.origin && (
                <p className="text-xs italic leading-relaxed text-ink-muted">
                  {meaning.origin}
                </p>
              )}
              {meaning.senses.map((sense, senseIndex) => (
                <div key={senseIndex} className="text-sm leading-relaxed">
                  <p>
                    <span className="font-mono text-xs text-accent">
                      {meaningIndex + 1}.{senseIndex + 1}.
                    </span>{" "}
                    {sense.description}
                  </p>
                  {(sense.categoryLabels.length > 0 || sense.fields.length > 0) && (
                    <p className="mt-0.5 font-mono text-[10px] text-ink-muted">
                      {[...sense.categoryLabels, ...sense.fields].join(" · ")}
                    </p>
                  )}
                  {sense.synonyms.length > 0 && (
                    <p className="mt-0.5 text-xs text-ink-muted">
                      {t("Sinónimos:")} {sense.synonyms.join(", ")}
                    </p>
                  )}
                </div>
              ))}
            </div>
          ))}

          {word.meanings.length > 0 && (
            <Button size="sm" className="self-start" onClick={save}>
              <UserPlus aria-hidden className="h-4 w-4" />
              {t("Guardar como término")}
            </Button>
          )}
        </div>
      )}

      {wiki && !busy && wiki.kind === "summary" && (
        <div className="flex flex-col gap-3 py-3">
          <div className="flex items-baseline justify-between gap-2">
            <h3 className="font-display text-lg font-bold uppercase tracking-[0.04em]">
              {wiki.title}
            </h3>
            <span className="font-mono text-[10px] uppercase text-ink-muted">
              Wikipedia{wiki.cached ? (language === "en" ? " · cached" : " · caché") : ""}
            </span>
          </div>
          {wiki.description && (
            <p className="text-xs uppercase tracking-wide text-ink-muted">
              {wiki.description}
            </p>
          )}
          {wiki.thumbnailUrl && (
            <figure className="flex flex-col gap-1">
              <img
                src={wiki.thumbnailUrl}
                alt={language === "en" ? `Image of ${wiki.title} on Wikipedia` : `Imagen de ${wiki.title} en Wikipedia`}
                className="max-h-56 w-full rounded-panel object-cover ring-1 ring-border-subtle"
              />
              <figcaption className="font-mono text-[10px] text-ink-muted">
                {t("Imagen propuesta · fuente: Wikipedia")}
              </figcaption>
            </figure>
          )}
          {wiki.extract && (
            <p className="text-sm leading-relaxed text-ink">{wiki.extract}</p>
          )}
          <div className="flex flex-wrap gap-2">
            <Button size="sm" onClick={save}>
              <UserPlus aria-hidden className="h-4 w-4" />
              {t("Guardar como entidad")}
            </Button>
            {wiki.pageUrl && (
              <Button variant="outline" size="sm" onClick={() => onOpenArticle(wiki.title)}>
                <BookOpen aria-hidden className="h-3.5 w-3.5" />
                {t("Artículo")}
              </Button>
            )}
          </div>
          <p className="text-[11px] leading-relaxed text-ink-muted">
            {t("La imagen se guarda con su atribución desde la ficha de la entidad (candidatos de Wikimedia Commons).")}
          </p>
        </div>
      )}

      {wiki && !busy && wiki.kind !== "summary" && (
        <div className="flex flex-col gap-2 py-3">
          <p className="text-sm text-ink-muted">
            {language === "en" ? `“${request.query}” has multiple meanings. Choose one:` : `«${request.query}» tiene varios significados. Elige uno:`}
          </p>
          {wiki.candidates.length === 0 && (
            <p className="text-sm text-ink-muted">{t("Sin candidatos en Wikipedia.")}</p>
          )}
          {wiki.candidates.map((candidate) => (
            <button
              key={candidate.title}
              type="button"
              onClick={() => onRequery({ ...request, query: candidate.title })}
              className="flex items-center gap-3 rounded-panel border border-border-subtle bg-surface p-2.5 text-left transition-colors hover:bg-surface-raised"
            >
              {candidate.thumbnailUrl ? (
                <img
                  src={candidate.thumbnailUrl}
                  alt=""
                  aria-hidden
                  className="h-10 w-10 shrink-0 rounded-control object-cover"
                />
              ) : (
                <span aria-hidden className="h-10 w-10 shrink-0 rounded-control bg-surface-raised" />
              )}
              <span className="min-w-0">
                <span className="block truncate text-sm font-medium">{candidate.title}</span>
                {candidate.description && (
                  <span className="block truncate text-xs text-ink-muted">
                    {candidate.description}
                  </span>
                )}
              </span>
            </button>
          ))}
        </div>
      )}
    </div>
  );
}
