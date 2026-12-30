"use client";

import * as React from "react";

import {
  NewExpenseHero,
  type ExpensePrefill,
  type ReceiptPrefill,
} from "@/components/expenses/new-expense-hero";
import type { MpCommissions } from "@/lib/commissions/mercadopago";
import type { SplitPeopleOptions } from "@/lib/credits/people";
import { LoanForm } from "@/components/loans/loan-form";
import { SpendForm } from "@/components/budget/spend-form";
import type { SpendData } from "@/lib/budget/spend-server";
import { StickySaveBar } from "@/components/shared/sticky-save-bar";
import { FolderTabs } from "@/components/shared/folder-tabs";
import { CloseButton } from "@/components/shared/close-button";
import { BackButton } from "@/components/shared/back-button";
import type { Card, Category } from "@/lib/supabase/database.types";

type Mode = "gasto" | "consumo" | "prestamo";

const GASTO_FORM_ID = "add-gasto-form";
const CONSUMO_FORM_ID = "add-consumo-form";
const PRESTAMO_FORM_ID = "add-prestamo-form";

interface AddFlowProps {
  /**
   * Con qué arranca. Sin indicar: "consumo" (Tarjeta de crédito).
   */
  initialMode?: Mode;
  /** Datos para "Gasto" (desde el dinero disponible). Sin esto no se ofrece. */
  spend?: SpendData;
  /** Hoy, "YYYY-MM-DD" (Argentina): fecha por defecto del gasto. */
  today?: string;
  cards: Card[];
  categories: Category[];
  defaultCardId?: string;
  globalRate: number | null;
  /** Modo "gastos de tarjeta": sólo consumo, sin selector de tipo. */
  feeMode?: boolean;
  /** Arranca el consumo como "fijo mensual" (recurrente). */
  recurringMode?: boolean;
  /** Datos de un comprobante de Mercado Pago compartido desde el Atajo de iOS. */
  receipt?: ReceiptPrefill;
  /** % de comisión de Mercado Pago por red (Ajustes). */
  mpCommissions?: MpCommissions;
  /** Precarga del consumo (ej. desde un vencimiento previsto del presupuesto). */
  prefill?: ExpensePrefill;
  /** Personas para dividir un consumo (se les carga un crédito). */
  splitOptions?: SplitPeopleOptions;
}

interface FormState {
  canSave: boolean;
  saving: boolean;
}

/**
 * Pantalla de alta del botón (+) flotante, y también de `/expenses/new` y
 * `/prestamos/new`. Sin título (se sale con la cruz o el "atrás" del sistema):
 *
 *   1. Solapas Tarjeta de crédito (el consumo) | Préstamo | Gasto
 *   2. Formulario: importe + una card por campo, sobre el fondo de la app
 *   3. Tilde ✓ de guardar, fijo abajo a la derecha (`StickySaveBar`)
 *
 * Ambos formularios quedan montados y sólo se alterna cuál se ve con `hidden`,
 * así los datos ya cargados se conservan al ir y volver entre modos. El botón
 * de guardar dispara el `<form>` activo por su id (`requestSubmit()`).
 */
export function AddFlow({
  initialMode,
  spend,
  today,
  cards,
  categories,
  defaultCardId,
  globalRate,
  feeMode = false,
  recurringMode = false,
  receipt,
  mpCommissions,
  prefill,
  splitOptions,
}: AddFlowProps) {
  const [mode, setMode] = React.useState<Mode>(() => {
    if (feeMode) return "consumo";
    const wanted = initialMode ?? "consumo";
    return wanted === "gasto" && !(spend && today) ? "consumo" : wanted;
  });
  const [gastoState, setGastoState] = React.useState<FormState>({
    canSave: false,
    saving: false,
  });

  const [consumoState, setConsumoState] = React.useState<FormState>({
    canSave: false,
    saving: false,
  });
  const [prestamoState, setPrestamoState] = React.useState<FormState>({
    canSave: false,
    saving: false,
  });

  const active = mode === "gasto" ? gastoState : mode === "consumo" ? consumoState : prestamoState;
  const activeFormId =
    mode === "gasto" ? GASTO_FORM_ID : mode === "consumo" ? CONSUMO_FORM_ID : PRESTAMO_FORM_ID;

  function submitActive() {
    const form = document.getElementById(activeFormId);
    if (form instanceof HTMLFormElement) form.requestSubmit();
  }

  return (
    // El margen negativo compensa el safe-area que el layout suma dos veces
    // (padding de `main` + padding de `body`): sin él queda scroll vacío abajo.
    <div className="-mb-[env(safe-area-inset-bottom)]">
      <div className="space-y-1">
        {feeMode ? (
          <BackButton href="/tarjetas" iconOnly />
        ) : (
          <FolderTabs<Mode>
            aria-label="Tipo de carga"
            options={[
              { value: "consumo", label: "Tarjeta de crédito" },
              { value: "prestamo", label: "Préstamo" },
              ...(spend && today ? [{ value: "gasto" as const, label: "Gasto" }] : []),
            ]}
            value={mode}
            onChange={setMode}
            trailing={<CloseButton />}
          />
        )}

        {spend && today && (
          <div hidden={mode !== "gasto"}>
            <SpendForm data={spend} today={today} formId={GASTO_FORM_ID} onStateChange={setGastoState} />
          </div>
        )}

        <div hidden={mode !== "consumo"}>
          <NewExpenseHero
            cards={cards}
            categories={categories}
            defaultCardId={defaultCardId}
            feeMode={feeMode}
            recurringMode={recurringMode}
            globalRate={globalRate}
            receipt={receipt}
            prefill={prefill}
            mpCommissions={mpCommissions}
            splitOptions={splitOptions}
            formId={CONSUMO_FORM_ID}
            onStateChange={setConsumoState}
          />
        </div>

        <div hidden={mode !== "prestamo"}>
          <LoanForm
            globalRate={globalRate}
            formId={PRESTAMO_FORM_ID}
            onStateChange={setPrestamoState}
          />
        </div>
      </div>

      {/* Reserva lugar para que el botón fijo no tape el final del form. */}
      <div aria-hidden className="h-8" />

      {!(mode === "consumo" && cards.length === 0) && (
        <StickySaveBar
          enabled={active.canSave}
          saving={active.saving}
          onClick={submitActive}
        />
      )}
    </div>
  );
}
