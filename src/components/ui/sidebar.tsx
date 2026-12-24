/**
 * Minerva — riel de iconos (shell repartido) con panel secundario contextual.
 * En móvil el riel se convierte en barra de navegación inferior.
 * El tema se cambia en Ajustes o dentro del libro, no desde aquí.
 */
import type { CSSProperties } from "react";
import { BookOpen, Settings2 } from "lucide-react";

import { version } from "../../../package.json";
import { Button } from "./button";
import { cn } from "../../lib/utils";
import { useLanguage } from "../../lib/language";
import { isWindows } from "../../lib/platform";

export interface SidebarProps {
  onOpenLibrary: () => void;
  onOpenSettings: () => void;
  activeView: "library" | "reader" | "settings";
}

function LibraryButton({ active, onClick }: { active: boolean; onClick: () => void }) {
  const { t } = useLanguage();
  return (
    <Button
      variant="ghost"
      size="icon"
      title={t("Biblioteca")}
      aria-label={t("Biblioteca")}
      aria-current={active ? "page" : undefined}
      onClick={onClick}
      className={cn(
        active &&
          "bg-accent-soft text-accent shadow-[inset_0_0_0_2px_var(--minerva-accent)] hover:bg-accent-soft hover:text-accent",
      )}
    >
      <BookOpen aria-hidden className="h-4 w-4" />
    </Button>
  );
}

function SettingsButton({ active, onClick }: { active: boolean; onClick: () => void }) {
  const { t } = useLanguage();
  return (
    <Button
      variant="ghost"
      size="icon"
      title={t("Ajustes")}
      aria-label={t("Ajustes")}
      aria-current={active ? "page" : undefined}
      onClick={onClick}
      className={cn(
        active &&
          "bg-accent-soft text-accent shadow-[inset_0_0_0_2px_var(--minerva-accent)] hover:bg-accent-soft hover:text-accent",
      )}
    >
      <Settings2 aria-hidden className="h-4 w-4" />
    </Button>
  );
}

export function Sidebar({ onOpenLibrary, onOpenSettings, activeView }: SidebarProps) {
  return (
    <aside
      className="assemble hidden w-16 shrink-0 flex-col items-center gap-3 border-r border-border-subtle bg-surface py-4 md:flex"
      style={{ "--assemble-from": "translateX(-20px)" } as CSSProperties}
    >
      <img
        src="/minerva-logo.png"
        alt="Minerva Intelligence"
        className="h-11 w-11 object-contain"
      />

      <div className="h-px w-8 bg-border-subtle" />

      <LibraryButton active={activeView === "library"} onClick={onOpenLibrary} />
      <SettingsButton active={activeView === "settings"} onClick={onOpenSettings} />

      <div className="flex-1" />

      <span className="font-mono text-[10px] tabular-nums text-ink-muted">
        v{version}{isWindows ? " beta" : ""}
      </span>
    </aside>
  );
}

export function MobileNav({ onOpenLibrary, onOpenSettings, activeView }: SidebarProps) {
  const { language } = useLanguage();
  return (
    <nav
      aria-label={language === "en" ? "Main navigation" : "Navegación principal"}
      className="fixed inset-x-0 bottom-0 z-30 flex h-14 items-center justify-around border-t border-border-subtle bg-surface md:hidden"
    >
      <LibraryButton active={activeView === "library"} onClick={onOpenLibrary} />
      <span className="font-mono text-[10px] uppercase tracking-[0.2em] text-ink-muted">
        Minerva
      </span>
      <SettingsButton active={activeView === "settings"} onClick={onOpenSettings} />
    </nav>
  );
}
