/** Ajustes de consulta: clave RAE opcional (gratuita) para subir la cuota. */
import { useEffect, useState } from "react";
import { ExternalLink } from "lucide-react";

import { Button } from "../ui/button";
import { getAppSetting, setAppSetting } from "../../lib/db";
import { isTauri } from "../../hooks/useLibrary";
import { useLanguage } from "../../lib/language";

const KEY = "rae_api_key";

export function LookupSettings() {
  const { t, language } = useLanguage();
  const [value, setValue] = useState("");
  const [saved, setSaved] = useState(false);

  useEffect(() => {
    let cancelled = false;
    (async () => {
      const stored = isTauri
        ? await getAppSetting(KEY).catch(() => null)
        : localStorage.getItem(KEY);
      if (!cancelled && stored) setValue(stored);
    })();
    return () => {
      cancelled = true;
    };
  }, []);

  async function save() {
    const trimmed = value.trim();
    if (isTauri) await setAppSetting(KEY, trimmed);
    else localStorage.setItem(KEY, trimmed);
    setSaved(true);
    window.setTimeout(() => setSaved(false), 2000);
  }

  return (
    <div className="flex flex-col gap-3 p-4">
      <h3 className="font-display text-sm font-bold uppercase tracking-[0.08em] text-ink-muted">
        {t("Consultas RAE")}
      </h3>
      <p className="text-xs leading-relaxed text-ink-muted">
        {language === "en" ? "Without a key: 10 requests/min and 100/day. With a free Developer key: 60/min and 5,000/day. Local caching sends each queried word to the network only once. The key is stored only on your device." : "Sin clave: 10 consultas/min y 100/día. Con clave Developer (gratuita): 60/min y 5.000/día. La caché local hace que cada palabra consultada salga a la red una sola vez. La clave se guarda solo en tu dispositivo."}
      </p>
      <label className="flex flex-col gap-1.5">
        <span className="font-mono text-[11px] uppercase tracking-wide text-ink-muted">
          {t("Clave RAE (opcional)")}
        </span>
        <input
          type="password"
          value={value}
          onChange={(event) => setValue(event.target.value)}
          placeholder="X-API-Key"
          autoComplete="off"
          className="h-9 w-full rounded-control border border-border-strong bg-surface px-3 font-mono text-xs outline-none focus-visible:ring-2 focus-visible:ring-accent"
        />
      </label>
      <div className="flex items-center gap-2">
        <Button size="sm" onClick={() => void save()}>
          {t("Guardar")}
        </Button>
        {saved && (
          <span role="status" className="font-mono text-[10px] text-success">
            {t("Guardada en local.")}
          </span>
        )}
      </div>
      <a
        href="https://rae-api.com/dashboard"
        target="_blank"
        rel="noreferrer noopener"
        className="inline-flex items-center gap-1.5 text-xs text-accent underline-offset-2 hover:underline"
      >
        <ExternalLink aria-hidden className="h-3.5 w-3.5" />
        {t("Conseguir clave gratuita en rae-api.com")}
      </a>
    </div>
  );
}
