import { useState } from "react";
import { Check, ChevronsUpDown, RefreshCw, Search } from "lucide-react";

import { Button } from "@/components/ui/button";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { cn } from "@/lib/utils";
import { useSettingsStore } from "@/stores/settingsStore";
import { useKaTrainStore } from "@/stores/useKaTrainStore";

interface ModelPickerProps {
  value: string;
  onChange: (model: string) => void;
  placeholder?: string;
  /** Called when the user asks for a fresh list from the provider. */
  onRefresh?: () => void;
  busy?: boolean;
}

/**
 * Searchable model chooser. A native `<datalist>` popup is drawn by the OS and ignored our
 * theme (it appeared as a black slab), so this uses a themed popover with a filter box —
 * which also helps when the provider lists dozens of models.
 */
export function ModelPicker({ value, onChange, placeholder, onRefresh, busy }: ModelPickerProps) {
  const models = useSettingsStore((s) => s.models);
  const t = useKaTrainStore((s) => s.t);
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState("");
  const effectivePlaceholder = placeholder ?? t("coach:select-model", undefined, "Select model");

  const filtered = models.filter((m) => {
    const needle = query.trim().toLowerCase();
    if (!needle) return true;
    return m.id.toLowerCase().includes(needle) || (m.label || "").toLowerCase().includes(needle);
  });

  return (
    <Popover open={open} onOpenChange={setOpen}>
      <PopoverTrigger asChild>
        <button
          type="button"
          className={cn(
            "flex h-8 w-full items-center justify-between gap-2 rounded-lg border border-input bg-secondary/50 px-2.5 text-xs",
            "cursor-pointer transition-colors hover:bg-secondary focus:outline-none focus:ring-1 focus:ring-ring"
          )}
        >
          <span className={cn("truncate font-mono", !value && "text-muted-foreground")}>{value || effectivePlaceholder}</span>
          <ChevronsUpDown className="h-3.5 w-3.5 shrink-0 text-muted-foreground" />
        </button>
      </PopoverTrigger>
      <PopoverContent align="start" className="w-72 p-0">
        <div className="flex items-center gap-1.5 border-b border-border px-2 py-1.5">
          <Search className="h-3.5 w-3.5 shrink-0 text-muted-foreground" />
          <input
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder={t("coach:search-models", undefined, "Search models…")}
            className="w-full bg-transparent text-xs outline-none placeholder:text-muted-foreground"
          />
          {onRefresh && (
            <Button
              size="icon-sm"
              variant="ghost"
              onClick={onRefresh}
              disabled={busy}
              title={t("coach:refresh-models", undefined, "Refresh model list")}
            >
              <RefreshCw className={cn("h-3.5 w-3.5", busy && "animate-spin")} />
            </Button>
          )}
        </div>
        <div className="max-h-64 overflow-y-auto p-1">
          {filtered.length === 0 ? (
            <div className="px-2 py-3 text-center text-[11px] text-muted-foreground">
              {models.length === 0
                ? t("coach:no-models-yet", undefined, "No models loaded yet. Click refresh above.")
                : t("coach:no-matching-models", undefined, "No matching models")}
            </div>
          ) : (
            filtered.map((model) => (
              <button
                key={model.id}
                type="button"
                onClick={() => {
                  onChange(model.id);
                  setOpen(false);
                  setQuery("");
                }}
                className={cn(
                  "flex w-full items-center gap-2 rounded-md px-2 py-1.5 text-left text-xs transition-colors hover:bg-accent",
                  model.id === value && "bg-accent/60 font-medium"
                )}
              >
                <Check className={cn("h-3.5 w-3.5 shrink-0", model.id === value ? "text-primary" : "opacity-0")} />
                <span className="min-w-0 flex-1 truncate font-mono">{model.label || model.id}</span>
                {model.maxOutputTokens ? (
                  <span className="shrink-0 text-[10px] tabular-nums text-muted-foreground">
                    {Math.round(model.maxOutputTokens / 1000)}k
                  </span>
                ) : null}
              </button>
            ))
          )}
        </div>
      </PopoverContent>
    </Popover>
  );
}