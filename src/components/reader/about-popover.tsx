/**
 * «Acerca de» del libro: metadatos, portada y borrado. Sustituye al antiguo
 * panel de detalle de la biblioteca (library/inspector.tsx).
 */
import { useEffect, useState } from "react";
import { ask } from "@tauri-apps/plugin-dialog";
import { ChevronDown, ChevronUp, RotateCcw, Trash2 } from "lucide-react";

import { Button } from "../ui/button";
import { CoverPlate } from "../library/cover-plate";
import { useCoverUrl } from "../../lib/covers";
import { formatDate, formatDuration, formatSize, localDayKey } from "../../lib/format";
import * as repo from "../../lib/sync/repo";
import type { ReadingStats } from "../../types";
import { cn } from "../../lib/utils";
import { isTauri } from "../../hooks/useLibrary";
import type { BookWithProgress } from "../../types";
import { useLanguage } from "../../lib/language";

export interface AboutPopoverProps {
  book: BookWithProgress;
  onDelete: (book: BookWithProgress) => Promise<void>;
  /** Avisa al lector de que el progreso se reinició y conviene recentrar. */
  onProgressReset?: () => void;
}

export function AboutPopover({ book, onDelete, onProgressReset }: AboutPopoverProps) {
  const { t } = useLanguage();
  const coverUrl = useCoverUrl(book);
  const [showFullDescription, setShowFullDescription] = useState(false);
  const [reading, setReading] = useState<ReadingStats | null>(null);
  const [confirmingReset, setConfirmingReset] = useState(false);
  const [resetting, setResetting] = useState(false);
  useEffect(() => {
    let cancelled = false;
    void repo
      .getReadingStats(book.id)
      .then((stats) => {
        if (!cancelled) setReading(stats);
      })
      .catch(() => undefined);
    return () => {
      cancelled = true;
    };
  }, [book.id]);
  const descriptionIsLong = (book.description?.length ?? 0) > 170;

  async function handleResetProgress() {
    setResetting(true);
    try {
      // Solo el marcador de progreso: notas, resaltados, entidades, marcadores
      // y el tiempo leído se conservan.
      await repo.resetReadingProgress(book.id);
      setConfirmingReset(false);
      onProgressReset?.();
    } finally {
      setResetting(false);
    }
  }

  async function handleDelete() {
    const confirmed = await ask(
      t(`¿Eliminar «${book.title}» de tu biblioteca? Se borrarán también sus notas, resaltados y entidades.`),
      { title: t("Eliminar libro"), kind: "warning" },
    );
    if (confirmed) await onDelete(book);
  }

  return (
    <div className="flex w-72 flex-col gap-4">
      {coverUrl ? (
        <img
          src={coverUrl}
          alt={`Portada de ${book.title}`}
          className="mx-auto aspect-[2/3] w-28 rounded-panel object-cover ring-1 ring-border-subtle"
        />
      ) : (
        <CoverPlate book={book} size="lg" className="mx-auto w-28 rounded-[3px]" />
      )}

      <div>
        <h3 className="font-display text-sm font-bold uppercase leading-snug tracking-[0.04em]">
          {book.title}
        </h3>
        <p className="mt-1 text-xs text-ink-muted">
          {book.author ?? t("Autor desconocido")}
        </p>
      </div>

      {book.description && (
        <div className="flex flex-col gap-1">
          <p
            className={cn(
              "text-xs leading-relaxed text-ink-muted",
              !showFullDescription && descriptionIsLong && "line-clamp-4",
            )}
          >
            {book.description}
          </p>
          {descriptionIsLong && (
            <button
              type="button"
              aria-expanded={showFullDescription}
              onClick={() => setShowFullDescription((current) => !current)}
              className="inline-flex items-center gap-1 self-start text-[11px] font-medium text-accent underline-offset-2 hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent"
            >
              {showFullDescription ? (
                <>
                  <ChevronUp aria-hidden className="h-3 w-3" />
                  {t("Mostrar menos")}
                </>
              ) : (
                <>
                  <ChevronDown aria-hidden className="h-3 w-3" />
                  {t("Mostrar más")}
                </>
              )}
            </button>
          )}
        </div>
      )}

      <dl className="grid grid-cols-[auto_1fr] gap-x-4 gap-y-1.5 border-t border-border-subtle pt-3 text-xs">
        <dt className="text-ink-muted">{t("Tamaño")}</dt>
        <dd className="text-right font-mono tabular-nums">{formatSize(book.fileSizeBytes)}</dd>
        <dt className="text-ink-muted">{t("Capítulos")}</dt>
        <dd className="text-right font-mono tabular-nums">{book.totalChapters}</dd>
        <dt className="text-ink-muted">{t("Idioma")}</dt>
        <dd className="text-right font-mono uppercase">{book.language ?? "—"}</dd>
        <dt className="text-ink-muted">{t("Añadido")}</dt>
        <dd className="text-right font-mono tabular-nums">{formatDate(book.createdAt)}</dd>
      </dl>

      {reading && reading.totalSeconds > 0 && (
        <dl className="grid grid-cols-[auto_1fr] gap-x-4 gap-y-1.5 border-t border-border-subtle pt-3 text-xs">
          <dt className="text-ink-muted">{t("Tiempo leído")}</dt>
          <dd className="text-right font-mono tabular-nums">{formatDuration(reading.totalSeconds)}</dd>
          <dt className="text-ink-muted">{t("Hoy")}</dt>
          <dd className="text-right font-mono tabular-nums">
            {formatDuration(reading.dailySeconds[localDayKey()] ?? 0)}
          </dd>
          <dt className="text-ink-muted">{t("Sesiones")}</dt>
          <dd className="text-right font-mono tabular-nums">{reading.sessions}</dd>
        </dl>
      )}

      <p className="break-all font-mono text-[10px] leading-relaxed text-ink-muted">
        SHA-256 · {book.fileHash}
      </p>

      <div className="flex flex-col gap-2">
        <Button
          variant={confirmingReset ? "secondary" : "outline"}
          size="sm"
          onClick={() => {
            if (confirmingReset) void handleResetProgress();
            else setConfirmingReset(true);
          }}
          onBlur={() => setConfirmingReset(false)}
          disabled={resetting}
          aria-label={
            confirmingReset
              ? t("Confirmar reinicio del progreso de lectura")
              : t("Reiniciar progreso de lectura")
          }
          title={t("Vuelve al principio del libro; conserva notas, resaltados y tiempo leído")}
        >
          <RotateCcw aria-hidden className="h-4 w-4" />
          {resetting
            ? t("Reiniciando…")
            : confirmingReset
              ? t("¿Confirmar reinicio?")
              : t("Reiniciar progreso de lectura")}
        </Button>
        {isTauri && (
          <Button variant="danger" size="sm" onClick={() => void handleDelete()}>
            <Trash2 aria-hidden className="h-4 w-4" />
            {t("Eliminar libro")}
          </Button>
        )}
      </div>
    </div>
  );
}
