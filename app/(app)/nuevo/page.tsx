import { createClient } from "@/lib/supabase/server";
import { getActiveTitularId } from "@/lib/titulares/server";
import { getGlobalExchangeRate } from "@/lib/exchange/server";
import { getMpCommissions } from "@/lib/commissions/server";
import { AddFlow } from "@/components/shared/add-flow";
import { loadSpendData } from "@/lib/budget/spend-server";
import { formatDate, nowInArgentina } from "@/lib/utils";
import { loadSplitPeople } from "@/lib/credits/people";
import { parseMercadoPagoReceipt, receiptNote } from "@/lib/receipts/mercadopago";
import type { ReceiptPrefill } from "@/components/expenses/new-expense-hero";

export const metadata = { title: "Nuevo" };

export default async function NuevoPage({
  searchParams,
}: {
  searchParams: Promise<{
    card_id?: string;
    tipo?: string;
    comprobante?: string;
    /** Desde un vencimiento previsto del presupuesto: nombre, monto y categoría. */
    desc?: string;
    monto?: string;
    cat?: string;
  }>;
}) {
  const { card_id, tipo, comprobante, desc, monto, cat } = await searchParams;
  const amount = monto != null ? Number(monto) : NaN;
  const prefill =
    desc || cat || amount > 0
      ? {
          description: desc?.slice(0, 100),
          amount: amount > 0 ? amount : undefined,
          categoryId: cat,
        }
      : undefined;
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  const activeTitularId = await getActiveTitularId();

  let cardsQuery = supabase
    .from("cards")
    .select("*")
    .eq("user_id", user!.id)
    .eq("archived", false)
    .order("name");
  if (activeTitularId) cardsQuery = cardsQuery.eq("titular_id", activeTitularId);

  const globalRatePromise = getGlobalExchangeRate();
  const [cardsResult, categoriesResult, globalRate, mpCommissions, splitOptions, spend] = await Promise.all([
    cardsQuery,
    supabase
      .from("categories")
      .select("*")
      .or(`user_id.eq.${user!.id},user_id.is.null`)
      .order("is_preset", { ascending: false })
      .order("name"),
    globalRatePromise,
    getMpCommissions(),
    loadSplitPeople(),
    globalRatePromise.then((r) => loadSpendData(r?.rate ?? null)),
  ]);

  // Comprobante compartido desde Mercado Pago (Atajo de iOS).
  let receipt: ReceiptPrefill | undefined;
  if (comprobante) {
    const parsed = parseMercadoPagoReceipt(comprobante);
    receipt = { parsed, existing: null };
    if (parsed?.operationId) {
      const { data: existing } = await supabase
        .from("expenses")
        .select("id, description, total_amount, expense_date")
        .eq("user_id", user!.id)
        .ilike("notes", `%${receiptNote(parsed.operationId)}%`)
        .limit(1)
        .maybeSingle();
      receipt.existing = existing ?? null;
    }
  }

  return (
    <AddFlow
      // Sin tipo: "Gasto", salvo que venga con tarjeta, comprobante o precarga.
      initialMode={tipo === "prestamo" ? "prestamo" : undefined}
      spend={spend}
      today={formatDate(nowInArgentina(), "yyyy-MM-dd")}
      cards={cardsResult.data ?? []}
      categories={categoriesResult.data ?? []}
      defaultCardId={card_id}
      globalRate={globalRate?.rate ?? null}
      mpCommissions={mpCommissions}
      receipt={receipt}
      prefill={prefill}
      splitOptions={splitOptions}
    />
  );
}
