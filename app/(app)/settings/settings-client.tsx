"use client";

import { useState, useTransition } from "react";
import Link from "next/link";
import { useTheme } from "next-themes";
import { useRouter } from "next/navigation";
import { toast } from "sonner";
import {
  Moon, Sun, Monitor, Download, Upload,
  Check, ChevronRight, FileDown, FileSpreadsheet,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { Label } from "@/components/ui/label";
import { Separator } from "@/components/ui/separator";
import { Badge } from "@/components/ui/badge";
import { Sheet, SheetContent, SheetHeader, SheetTitle } from "@/components/ui/sheet";
import {
  exportData,
  importData,
  exportExpensesCsv,
  importExpensesCsv,
  exportCsvTemplate,
  type ExportExpensesFilters,
} from "@/actions/backup";
import { setHomeCardOrder } from "@/actions/preferences";
import { HOME_CARD_ORDERS, type HomeCardOrder } from "@/lib/home-card-order";
import type { Card } from "@/lib/supabase/database.types";
import { cn } from "@/lib/utils";
import type { MpCommissions } from "@/lib/commissions/mercadopago";
import { MpCommissionsSection } from "./mp-commissions-section";
import { SectionHeader } from "@/components/shared/section-header";

const THEMES = [
  { value: "light",  label: "Claro",     icon: Sun     },
  { value: "dark",   label: "Oscuro",    icon: Moon    },
  { value: "system", label: "Sistema",   icon: Monitor },
] as const;

type ExportCard = Pick<Card, "id" | "name" | "bank" | "last_four" | "is_extension" | "type">;

interface SettingsClientProps {
  cards: ExportCard[];
  homeCardOrder: HomeCardOrder;
  mpCommissions: MpCommissions;
}

export function SettingsClient({
  cards,
  homeCardOrder: initialHomeCardOrder,
  mpCommissions,
}: SettingsClientProps) {
  const { theme, setTheme } = useTheme();
  const router = useRouter();

  // Orden de las tarjetas del inicio: optimista, vuelve atrás si falla.
  const [homeCardOrder, setHomeCardOrderState] = useState(initialHomeCardOrder);
  const [, startOrderTransition] = useTransition();

  function handleHomeCardOrder(order: HomeCardOrder) {
    if (order === homeCardOrder) return;
    const previous = homeCardOrder;
    setHomeCardOrderState(order);
    startOrderTransition(async () => {
      const res = await setHomeCardOrder(order);
      if (!res.success) {
        setHomeCardOrderState(previous);
        toast.error(res.error);
      }
    });
  }

  async function handleExport() {
    const result = await exportData();
    if (!result.success) return toast.error(result.error);
    const blob = new Blob([JSON.stringify(result.data, null, 2)], { type: "application/json" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = `mis-tarjetas-backup-${new Date().toISOString().split("T")[0]}.json`;
    a.click();
    URL.revokeObjectURL(url);
    toast.success("Backup exportado");
  }

  async function handleImport(e: React.ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    if (!file) return;
    try {
      const text = await file.text();
      const data = JSON.parse(text);
      const result = await importData(data);
      if (result.success) {
        toast.success("Datos importados correctamente");
        router.refresh();
      } else {
        toast.error(result.error);
      }
    } catch {
      toast.error("Archivo inválido");
    }
    e.target.value = "";
  }

  // Sheet de opciones de exportación de consumos
  const [exportOpen, setExportOpen] = useState(false);
  const [exportCardIds, setExportCardIds] = useState<string[]>([]);
  const [exportDateFrom, setExportDateFrom] = useState("");
  const [exportDateTo, setExportDateTo] = useState("");

  function toggleExportCard(id: string) {
    setExportCardIds((prev) =>
      prev.includes(id) ? prev.filter((c) => c !== id) : [...prev, id]
    );
  }

  function cardLabel(card: ExportCard) {
    const bank = card.bank || (card.is_extension ? "Adicional" : card.name);
    return `${bank} ····${card.last_four}`;
  }

  async function handleExportCsv(filters?: ExportExpensesFilters) {
    const result = await exportExpensesCsv(filters);
    if (!result.success) return toast.error(result.error);
    const blob = new Blob([result.csv], { type: "text/csv;charset=utf-8;" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = `mis-tarjetas-consumos-${new Date().toISOString().split("T")[0]}.csv`;
    a.click();
    URL.revokeObjectURL(url);
    toast.success("Consumos exportados");
  }

  function handleConfirmExport() {
    setExportOpen(false);
    void handleExportCsv({
      cardIds: exportCardIds.length ? exportCardIds : undefined,
      dateFrom: exportDateFrom || undefined,
      dateTo: exportDateTo || undefined,
    });
  }

  async function handleDownloadPeriodSummary() {
    try {
      const res = await fetch("/api/export/period-summary");
      if (!res.ok) {
        toast.error("No se pudo generar el resumen");
        return;
      }
      const blob = await res.blob();
      const disposition = res.headers.get("Content-Disposition") ?? "";
      const match = disposition.match(/filename="([^"]+)"/);
      const filename = match?.[1] ?? "Resumen_General.xlsx";
      const url = URL.createObjectURL(blob);
      const a = document.createElement("a");
      a.href = url;
      a.download = filename;
      a.click();
      URL.revokeObjectURL(url);
      toast.success("Resumen descargado");
    } catch {
      toast.error("No se pudo generar el resumen");
    }
  }

  async function handleDownloadTemplate() {
    const result = await exportCsvTemplate();
    const blob = new Blob([result.csv], { type: "text/csv;charset=utf-8;" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = "plantilla-consumos.csv";
    a.click();
    URL.revokeObjectURL(url);
    toast.success("Plantilla descargada");
  }

  async function handleImportCsv(e: React.ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    if (!file) return;
    try {
      const text = await file.text();
      const result = await importExpensesCsv(text);
      if (result.success) {
        toast.success(
          `${result.imported} consumos importados${
            result.skipped ? ` · ${result.skipped} omitidos` : ""
          }`
        );
        router.refresh();
      } else {
        toast.error(result.error);
      }
    } catch {
      toast.error("Archivo inválido");
    }
    e.target.value = "";
  }

  return (
    <div className="space-y-5">
      <SectionHeader title="Ajustes generales" />

      {/* Tema */}
      <section className="rounded-[20px] border border-border bg-card p-4 space-y-3">
        <h2 className="font-semibold">Apariencia</h2>
        <div className="flex gap-2">
          {THEMES.map(({ value, label, icon: Icon }) => (
            <button
              key={value}
              onClick={() => setTheme(value)}
              className={`flex flex-1 flex-col items-center gap-1.5 rounded-xl border p-3 text-xs font-medium transition-all ${
                theme === value
                  ? "border-primary bg-primary/10 text-primary"
                  : "border-border text-muted-foreground hover:border-primary/50"
              }`}
            >
              <Icon className="h-5 w-5" />
              {label}
            </button>
          ))}
        </div>
      </section>

      {/* Orden de las tarjetas del inicio */}
      <section className="rounded-[20px] border border-border bg-card p-4 space-y-3">
        <div>
          <h2 className="font-semibold">Orden de las tarjetas</h2>
          <p className="text-xs text-muted-foreground">Cómo se ordenan en Tarjetas</p>
        </div>
        <div role="radiogroup" aria-label="Orden de las tarjetas" className="space-y-1.5">
          {HOME_CARD_ORDERS.map(({ value, label, description }) => {
            const selected = homeCardOrder === value;
            return (
              <button
                key={value}
                type="button"
                role="radio"
                aria-checked={selected}
                onClick={() => handleHomeCardOrder(value)}
                className={cn(
                  "flex w-full items-center gap-3 rounded-xl border px-3 py-2.5 text-left transition-all",
                  selected
                    ? "border-primary bg-primary/10"
                    : "border-border hover:border-primary/50"
                )}
              >
                <div className="min-w-0 flex-1">
                  <p className={cn("text-sm font-medium", selected ? "text-primary" : "text-foreground")}>
                    {label}
                  </p>
                  <p className="text-xs text-muted-foreground">{description}</p>
                </div>
                {selected && <Check className="h-4 w-4 flex-shrink-0 text-primary" />}
              </button>
            );
          })}
        </div>
      </section>

      {/* Comisión de Mercado Pago (pagos con tarjeta de crédito) */}
      <MpCommissionsSection
        initial={mpCommissions}
        cardTypes={[...new Set(cards.map((c) => c.type))]}
      />

      {/* Las categorías tienen su propia sección */}
      <Link
        href="/categorias"
        className="flex items-center gap-3 rounded-[20px] border border-border bg-card p-4 transition-colors hover:bg-muted/50"
      >
        <span className="min-w-0 flex-1">
          <span className="block font-semibold">Mis categorías</span>
          <span className="block text-xs text-muted-foreground">
            Crear, editar y ver el gasto en Categorías+
          </span>
        </span>
        <ChevronRight className="h-4 w-4 flex-shrink-0 text-muted-foreground/70" />
      </Link>

      {/* Backup */}
      <section className="rounded-[20px] border border-border bg-card p-4 space-y-3">
        <h2 className="font-semibold">Datos</h2>
        <div className="flex flex-col gap-2">
          <Button variant="outline" size="sm" onClick={handleExport}>
            <Download className="mr-2 h-4 w-4" />
            Exportar backup (JSON)
          </Button>
          <label className="cursor-pointer">
            <div className="flex h-9 items-center justify-center gap-2 rounded-md border border-border px-3 text-sm font-medium text-foreground hover:bg-muted transition-colors">
              <Upload className="h-4 w-4" />
              Importar desde backup
            </div>
            <input type="file" accept=".json" className="hidden" onChange={handleImport} />
          </label>
          <Button variant="outline" size="sm" onClick={handleDownloadPeriodSummary}>
            <FileSpreadsheet className="mr-2 h-4 w-4" />
            Descargar resumen del período (Excel)
          </Button>
        </div>
        <p className="text-xs text-muted-foreground">
          El backup incluye tarjetas, consumos y categorías. La importación no elimina datos existentes.
        </p>

        <Separator />

        <p className="text-xs font-medium text-muted-foreground">
          Consumos (Excel / CSV)
        </p>
        <div className="flex flex-col gap-2">
          <Button variant="outline" size="sm" onClick={handleDownloadTemplate}>
            <FileDown className="mr-2 h-4 w-4" />
            Descargar plantilla (CSV)
          </Button>
          <Button variant="outline" size="sm" onClick={() => setExportOpen(true)}>
            <Download className="mr-2 h-4 w-4" />
            Exportar consumos (CSV)
          </Button>
          <label className="cursor-pointer">
            <div className="flex h-9 items-center justify-center gap-2 rounded-md border border-border px-3 text-sm font-medium text-foreground hover:bg-muted transition-colors">
              <Upload className="h-4 w-4" />
              Importar consumos (CSV)
            </div>
            <input
              type="file"
              accept=".csv,text/csv"
              className="hidden"
              onChange={handleImportCsv}
            />
          </label>
        </div>
        <p className="text-xs text-muted-foreground">
          El CSV se abre en Excel y tiene las mismas columnas que la exportación.
          Para importar, el <strong>Banco</strong> y el <strong>NumeroTarjeta</strong>{" "}
          deben coincidir con una tarjeta existente. La fecha admite{" "}
          <strong>DD/MM/AAAA</strong>.
        </p>
      </section>

      <Sheet open={exportOpen} onOpenChange={setExportOpen}>
        <SheetContent side="bottom" className="pb-safe">
          <SheetHeader className="pb-2">
            <SheetTitle>Exportar consumos</SheetTitle>
          </SheetHeader>

          <div className="space-y-4 px-1 pb-2">
            <div className="space-y-2">
              <Label>Tarjetas</Label>
              <div className="flex flex-wrap gap-2">
                <button
                  type="button"
                  onClick={() => setExportCardIds([])}
                  className={cn(
                    "rounded-full border px-3.5 py-1.5 text-[13px] font-medium transition-all",
                    exportCardIds.length === 0
                      ? "border-primary bg-primary/10 text-primary shadow-sm"
                      : "border-border bg-card text-muted-foreground hover:border-primary/40 hover:text-foreground"
                  )}
                >
                  Todas
                </button>
                {cards.map((card) => {
                  const active = exportCardIds.includes(card.id);
                  return (
                    <button
                      key={card.id}
                      type="button"
                      onClick={() => toggleExportCard(card.id)}
                      className={cn(
                        "rounded-full border px-3.5 py-1.5 text-[13px] font-medium transition-all",
                        active
                          ? "border-primary bg-primary/10 text-primary shadow-sm"
                          : "border-border bg-card text-muted-foreground hover:border-primary/40 hover:text-foreground"
                      )}
                    >
                      {cardLabel(card)}
                    </button>
                  );
                })}
              </div>
            </div>

            <div className="space-y-2">
              <Label>Período</Label>
              <div className="grid grid-cols-2 gap-3">
                <div className="space-y-1.5">
                  <Label htmlFor="export-from" className="text-xs font-normal text-muted-foreground">
                    Desde
                  </Label>
                  <input
                    id="export-from"
                    type="date"
                    value={exportDateFrom}
                    onChange={(e) => setExportDateFrom(e.target.value)}
                    className="h-10 w-full rounded-lg border border-border bg-card px-3 text-sm outline-none focus:border-primary"
                  />
                </div>
                <div className="space-y-1.5">
                  <Label htmlFor="export-to" className="text-xs font-normal text-muted-foreground">
                    Hasta
                  </Label>
                  <input
                    id="export-to"
                    type="date"
                    value={exportDateTo}
                    onChange={(e) => setExportDateTo(e.target.value)}
                    className="h-10 w-full rounded-lg border border-border bg-card px-3 text-sm outline-none focus:border-primary"
                  />
                </div>
              </div>
              <p className="text-xs text-muted-foreground">Dejalo vacío para incluir todo el período.</p>
            </div>

            <Button className="btn-glass-primary w-full" onClick={handleConfirmExport}>
              <Download className="mr-2 h-4 w-4" />
              Exportar
            </Button>
          </div>
        </SheetContent>
      </Sheet>
    </div>
  );
}
