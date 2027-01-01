"use client";

import * as React from "react";
import { usePathname } from "next/navigation";
import { AlertTriangle } from "lucide-react";
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from "@/components/ui/alert-dialog";
import { AppLink } from "@/components/shared/app-link";
import { isFormPath } from "@/components/shared/form-paths";
import { dueTodayTitle, type DueToday } from "@/lib/due-today/items";
import { formatCurrency, formatDate, nowInArgentina } from "@/lib/utils";

const DISMISSED_KEY = "mt_due_alert_dismissed";
/** Al volver a la app no se pregunta de nuevo antes de esto. */
const RECHECK_MS = 5 * 60 * 1000;

function dismissedDay(): string | null {
  try {
    return localStorage.getItem(DISMISSED_KEY);
  } catch {
    return null;
  }
}

/**
 * Aviso al entrar a la app si hoy vence algo sin pagar. Va en el layout, así
 * sale en cualquier pantalla, y se vuelve a fijar al traer la app al frente
 * (instalada en el celular suele quedar abierta de un día para el otro).
 * Una vez cerrado no aparece más en el día.
 */
export function DueTodayAlert() {
  const pathname = usePathname() ?? "/";
  const [due, setDue] = React.useState<DueToday | null>(null);

  React.useEffect(() => {
    let lastCheck = 0;
    let cancelled = false;

    async function check() {
      if (document.visibilityState !== "visible") return;
      if (Date.now() - lastCheck < RECHECK_MS) return;
      if (dismissedDay() === formatDate(nowInArgentina(), "yyyy-MM-dd")) return;
      lastCheck = Date.now();
      try {
        const res = await fetch("/api/due-today");
        if (!res.ok) throw new Error(String(res.status));
        const data = (await res.json()) as DueToday;
        if (cancelled) return;
        setDue(data.items.length > 0 && dismissedDay() !== data.day ? data : null);
      } catch {
        // Sin conexión: se reintenta la próxima vez que se abra.
        lastCheck = 0;
      }
    }

    void check();
    document.addEventListener("visibilitychange", check);
    return () => {
      cancelled = true;
      document.removeEventListener("visibilitychange", check);
    };
  }, []);

  function close() {
    if (due) {
      try {
        localStorage.setItem(DISMISSED_KEY, due.day);
      } catch {}
    }
    setDue(null);
  }

  // En un alta o edición espera a que se salga, para no cortar la carga.
  if (!due || isFormPath(pathname)) return null;

  return (
    <AlertDialog open onOpenChange={(open) => !open && close()}>
      <AlertDialogContent>
        <AlertDialogHeader>
          <div className="flex items-center gap-3">
            <span className="flex h-10 w-10 flex-shrink-0 items-center justify-center rounded-full bg-destructive/10 text-destructive">
              <AlertTriangle className="h-5 w-5" />
            </span>
            <AlertDialogTitle className="text-left">{dueTodayTitle(due.items)}</AlertDialogTitle>
          </div>
          <AlertDialogDescription>
            {due.items.length === 1 ? "Todavía figura sin pagar." : "Todavía figuran sin pagar."}
          </AlertDialogDescription>
        </AlertDialogHeader>

        <ul className="max-h-[40dvh] space-y-2 overflow-y-auto text-sm text-foreground">
          {due.items.map((item) => (
            <li key={item.key}>
              <AppLink
                href={item.href}
                onClick={close}
                className="flex min-h-11 items-center justify-between gap-3"
              >
                <span className="min-w-0">
                  <span className="block truncate font-medium">{item.name}</span>
                  <span className="block truncate text-xs text-muted-foreground">{item.detail}</span>
                </span>
                <span className="shrink-0 tabular-nums text-muted-foreground">
                  {item.amount != null ? formatCurrency(item.amount, item.currency) : "Sin monto"}
                </span>
              </AppLink>
            </li>
          ))}
        </ul>

        <AlertDialogFooter>
          <AlertDialogAction onClick={close}>Entendido</AlertDialogAction>
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
  );
}
