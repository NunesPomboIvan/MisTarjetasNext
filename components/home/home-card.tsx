import { cn, formatCurrency } from "@/lib/utils";
import { getCardPalette } from "@/lib/cards/card-colors";
import { CardLogo } from "@/components/cards/card-logo";
import { splitAmount } from "@/components/cards/card-hero";
import type { HomeCardTimeline } from "@/components/home/home-cards-carousel";
import type { Card } from "@/lib/supabase/database.types";

/** Tamaño del monto: baja con importes largos para que entre junto al estado. */
function amountSize(length: number): number {
  if (length >= 10) return 20;
  if (length >= 9) return 22;
  return 26;
}

/**
 * Tarjeta del carrusel de Tarjetas: banco y últimos 4, saldo con el estado del
 * período al lado, y la línea de fechas. Es más simple que `CardHero` (el
 * detalle): sin brillo, arco ni navegación de período.
 */
export function HomeCard({
  card,
  total,
  timeline,
}: {
  card: Card;
  total: number;
  timeline: HomeCardTimeline;
}) {
  const { isLight, fg, g1, background } = getCardPalette(card.color);
  // Dos niveles de texto: pleno para lo importante y suave para el resto.
  const soft = isLight ? "rgba(18,10,4,0.72)" : "rgba(255,252,245,0.8)";
  const track = isLight ? "rgba(18,10,4,0.2)" : "rgba(255,255,255,0.3)";

  const formatted = formatCurrency(total, "ARS");
  const parts = splitAmount(formatted);

  const nodes = [
    { key: "lastDue", label: "Último venc.", date: timeline.lastDueLabel, reached: timeline.lastDueReached, pct: 0 },
    { key: "close", label: "Cierre", date: timeline.closeLabel, reached: timeline.closeReached, pct: timeline.closePct },
    { key: "due", label: "Vence", date: timeline.dueLabel, reached: timeline.dueReached, pct: 100 },
  ];
  // Los extremos van alineados al borde y el del medio, centrado en su punto.
  const shift = (pct: number) => (pct === 0 ? "0" : pct === 100 ? "-100%" : "-50%");

  return (
    <div
      className="flex h-[186px] flex-col justify-between overflow-hidden rounded-[20px] px-5 py-[18px]"
      style={{ backgroundColor: g1, background, color: fg }}
    >
      <div className="flex h-7 items-start justify-between gap-3">
        <div className="flex min-w-0 items-baseline gap-2 text-[13px] leading-tight">
          <span className="truncate font-semibold">{card.bank?.trim() || card.name}</span>
          <span className="shrink-0 font-medium tabular-nums" style={{ color: soft }}>
            {card.last_four}
          </span>
          {card.is_extension && (
            <span className="shrink-0 text-[11px] font-medium" style={{ color: soft }}>
              Adicional
            </span>
          )}
        </div>
        <CardLogo type={card.type} size="lg" fgColor={fg} />
      </div>

      <div className="flex items-baseline justify-between gap-2">
        <span
          className="whitespace-nowrap font-bold leading-none tracking-[-0.02em] tabular-nums"
          style={{ fontSize: amountSize(parts?.integer.length ?? formatted.length) }}
        >
          {parts ? (
            <>
              {parts.symbol}
              {parts.integer}
              <span style={{ fontSize: "0.6em" }}>,{parts.decimals}</span>
            </>
          ) : (
            formatted
          )}
        </span>
        <span className="shrink-0 whitespace-nowrap text-[12px] font-medium">{timeline.statusText}</span>
      </div>

      <div>
        <div className="relative h-3">
          <div className="absolute inset-x-0 top-1/2 h-[3px] -translate-y-1/2 rounded-full" style={{ background: track }} />
          <div
            className="absolute left-0 top-1/2 h-[3px] -translate-y-1/2 rounded-full"
            style={{ width: `${timeline.progressPct}%`, background: fg }}
          />
          {nodes.map((n) => (
            <span
              key={n.key}
              className="absolute top-0 h-3 w-3 rounded-full border-[2.5px]"
              style={{
                left: `${n.pct}%`,
                transform: `translateX(${shift(n.pct)})`,
                borderColor: fg,
                backgroundColor: n.reached ? fg : g1,
              }}
            />
          ))}
        </div>
        <div className="relative mt-2 h-[34px]">
          {nodes.map((n) => (
            <div
              key={n.key}
              className={cn(
                "absolute top-0 flex flex-col gap-[3px] whitespace-nowrap",
                n.pct === 0 ? "items-start" : n.pct === 100 ? "items-end" : "items-center"
              )}
              style={{ left: `${n.pct}%`, transform: `translateX(${shift(n.pct)})` }}
            >
              <span className="text-[11px] leading-[14px]" style={{ color: soft }}>
                {n.label}
              </span>
              <span
                className={cn(
                  "text-[13px] leading-[17px] tabular-nums",
                  n.key === "lastDue" ? "font-medium" : "font-semibold"
                )}
                style={{ color: n.key === "lastDue" ? soft : fg }}
              >
                {n.date}
              </span>
            </div>
          ))}
        </div>
      </div>
    </div>
  );
}
