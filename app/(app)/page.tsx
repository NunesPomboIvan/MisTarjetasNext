import { redirect } from "next/navigation";

/**
 * Inicio: la app abre en Presupuesto (las tarjetas están en /tarjetas).
 * Se redirige en vez de mover Presupuesto a "/" para que la app instalada
 * (start_url "/") y los links viejos sigan andando.
 */
export default async function HomePage({
  searchParams,
}: {
  searchParams: Promise<{ comprobante?: string }>;
}) {
  // El Atajo de iOS "Cargar en Tarjetas" abre `/?comprobante=<texto del PDF>`:
  // lo mandamos directo al alta de consumo con los datos precargados.
  const { comprobante } = await searchParams;
  if (comprobante?.trim()) {
    redirect(`/nuevo?comprobante=${encodeURIComponent(comprobante)}`);
  }
  redirect("/presupuesto");
}
