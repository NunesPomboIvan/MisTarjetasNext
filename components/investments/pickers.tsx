"use client";

import { Check, Plus } from "lucide-react";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { fieldOption } from "@/components/shared/field-styles";
import { cn } from "@/lib/utils";
import {
  INVESTMENT_COLORS,
  INVESTMENT_ICON_PRESETS,
  INVESTMENT_ICONS,
  isHexColor,
  textColorFor,
} from "@/lib/investments/style";

/** Ícono de la lista o, si no está, el emoji tal cual. */
export function InvestmentIcon({ icon, className }: { icon: string; className?: string }) {
  const Icon = INVESTMENT_ICONS[icon];
  if (Icon) return <Icon className={className} strokeWidth={1.8} />;
  return (
    <span className={cn("flex items-center justify-center leading-none", className)} aria-hidden>
      {icon}
    </span>
  );
}

export function IconPicker({
  value,
  onChange,
  more,
  onMore,
}: {
  value: string;
  onChange: (v: string) => void;
  more: boolean;
  onMore: () => void;
}) {
  const isEmoji = !(value in INVESTMENT_ICONS);
  const extra = Object.keys(INVESTMENT_ICONS).filter((k) => !INVESTMENT_ICON_PRESETS.some((p) => p.key === k));
  const option = (on: boolean) =>
    cn(fieldOption(on), "flex flex-col items-center justify-center gap-1 px-1 py-2 text-center");
  return (
    <div className="space-y-1.5">
      <Label>Ícono</Label>
      <div className="grid grid-cols-4 gap-2">
        {INVESTMENT_ICON_PRESETS.map((p) => (
          <button key={p.key} type="button" aria-pressed={value === p.key} className={option(value === p.key)} onClick={() => onChange(p.key)}>
            <InvestmentIcon icon={p.key} className="h-5 w-5" />
            <span className="text-[12px]">{p.label}</span>
          </button>
        ))}
      </div>
      {more && (
        <div className="grid grid-cols-6 gap-2 pt-1">
          {extra.map((k) => (
            <button
              key={k}
              type="button"
              aria-label={k}
              aria-pressed={value === k}
              className={cn(option(value === k), "h-10")}
              onClick={() => onChange(k)}
            >
              <InvestmentIcon icon={k} className="h-5 w-5" />
            </button>
          ))}
        </div>
      )}
      <div className="flex items-center gap-2 pt-1">
        <button type="button" onClick={onMore} className="text-[12px] font-semibold text-primary">
          {more ? "Menos íconos" : "Más íconos…"}
        </button>
        <span className="ml-auto text-[12px] text-muted-foreground">o un emoji</span>
        <Input
          aria-label="Emoji"
          value={isEmoji ? value : ""}
          placeholder="🙂"
          maxLength={8}
          onChange={(e) => {
            const v = e.target.value.trim();
            onChange(v ? [...v].slice(0, 4).join("") : "layers");
          }}
          className={cn("h-9 w-16 text-center text-[18px]", isEmoji && "border-primary ring-1 ring-primary")}
        />
      </div>
    </div>
  );
}

export function ColorPicker({ value, onChange }: { value: string | null; onChange: (v: string) => void }) {
  const current = value?.toLowerCase() ?? null;
  const isCustom = value != null && !INVESTMENT_COLORS.some((c) => c.bg.toLowerCase() === current);
  return (
    <div className="space-y-1.5">
      <Label>Color</Label>
      <div className="flex flex-wrap items-center gap-3">
        {INVESTMENT_COLORS.map((c) => {
          const on = current === c.bg.toLowerCase();
          return (
            <button
              key={c.bg}
              type="button"
              aria-label={c.label}
              aria-pressed={on}
              title={c.label}
              onClick={() => onChange(c.bg)}
              className={cn(
                "flex h-9 w-9 items-center justify-center rounded-full transition-transform active:scale-90",
                on && "ring-2 ring-foreground ring-offset-2 ring-offset-background"
              )}
              style={{ background: c.bg, color: c.fg }}
            >
              {on && <Check className="h-4 w-4" strokeWidth={2.6} />}
            </button>
          );
        })}
        {/* Cualquier otro color: abre el selector del sistema. */}
        <label
          title="Otro color"
          className={cn(
            "relative flex h-9 w-9 cursor-pointer items-center justify-center overflow-hidden rounded-full transition-transform active:scale-90",
            isCustom && "ring-2 ring-foreground ring-offset-2 ring-offset-background"
          )}
          style={{
            background: isCustom
              ? value!
              : "conic-gradient(#f44, #fb3, #4c4, #3bf, #66f, #c4f, #f44)",
            color: isCustom ? textColorFor(value!) : "#fff",
          }}
        >
          {isCustom ? <Check className="h-4 w-4" strokeWidth={2.6} /> : <Plus className="h-4 w-4 drop-shadow" strokeWidth={2.6} />}
          <input
            type="color"
            aria-label="Otro color"
            value={isHexColor(value) ? value : "#888888"}
            onChange={(e) => onChange(e.target.value.toUpperCase())}
            className="absolute inset-0 cursor-pointer opacity-0"
          />
        </label>
      </div>
    </div>
  );
}
