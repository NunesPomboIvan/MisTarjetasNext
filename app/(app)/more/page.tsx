import Link from "next/link";
import {
  Banknote,
  BarChart3,
  CreditCard,
  CalendarCheck,
  DollarSign,
  Settings,
  HelpCircle,
  Shield,
  ChevronRight,
  HandCoins,
  HandHelping,
  PiggyBank,
  ReceiptText,
  TrendingUp,
} from "lucide-react";
import { differenceInCalendarDays, startOfDay } from "date-fns";
import { SignOutButton } from "@/components/shared/sign-out-button";
import {
  LocalUserName,
  LocalUserEmail,
  LocalUserInitial,
} from "@/components/shared/local-user";
import { StickyPageHeader } from "@/components/shared/sticky-page-header";
import { createClient } from "@/lib/supabase/server";
import { resolveTitulares } from "@/lib/titulares/server";
import { getCurrentPeriod, getNextPayment, parseLocalDate } from "@/lib/periods/calculate";
import { capitalize, cn, formatDate, nowInArgentina } from "@/lib/utils";
import { shiftMonthKey } from "@/lib/vencimientos";
import { billsForMonth } from "@/lib/bills";
import { creditsForTitular } from "@/lib/credits/titular";
import type { Bill, Card, Credit, Expense, Loan, LoanInstallment, Titular } from "@/lib/supabase/database.types";

export const metadata = { title: "Cuenta" };

/** Dato breve que se muestra a la derecha de una fila. */
interface RowValue {
  text: string;
  /** Resalta el dato (cierra / vence hoy o mañana). */
  urgent?: boolean;
}

/** "hoy" / "mañana" / "en N días". */
function inDays(days: number): string {
  if (days <= 0) return "hoy";
  if (days === 1) return "mañana";
  return `en ${days} días`;
}

/**
 * Datos en vivo para las filas de la pantalla: cantidad de
 * tarjetas, próximo vencimiento (tarjeta, servicio o cuota de préstamo), próximo cierre
 * y cantidad de préstamos. Mismos criterios que /pagos y /cierres, filtrado
 * por el titular activo.
 */
async function getRowValues(
  activeTitularId: string | null | undefined,
  titulares: Pick<Titular, "id" | "name">[]
) {
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) return {};

  let cardsQuery = supabase
    .from("cards")
    .select("*")
    .eq("user_id", user.id)
    .eq("archived", false);
  if (activeTitularId) cardsQuery = cardsQuery.eq("titular_id", activeTitularId);

  let loansQuery = supabase
    .from("loans")
    .select("*")
    .eq("user_id", user.id)
    .eq("archived", false);
  if (activeTitularId) loansQuery = loansQuery.eq("titular_id", activeTitularId);

  const [
    { data: cards },
    { data: expenses },
    { data: loans },
    { data: inst },
    { data: credits },
    { data: bills },
    { data: billPayments },
  ] = await Promise.all([
      cardsQuery,
      supabase.from("expenses").select("*").eq("user_id", user.id),
      loansQuery,
      supabase
        .from("loan_installments")
        .select("*")
        .eq("user_id", user.id)
        .eq("paid", false),
      // Créditos pendientes (si la migración 0018 no está aplicada viene null).
      supabase
        .from("credits")
        .select("*")
        .eq("user_id", user.id)
        .eq("collected", false),
      // Servicios (sin la migración 0020 viene null: no suman).
      supabase.from("bills").select("*").eq("user_id", user.id),
      supabase.from("bill_payments").select("bill_id, month, paid_date").eq("user_id", user.id),
    ]);

  // Créditos / deudas del titular activo (y los enlazados con él).
  const titularCredits = creditsForTitular((credits ?? []) as Credit[], titulares, activeTitularId ?? null);
  const allCards = (cards ?? []) as Card[];
  const allExpenses = (expenses ?? []) as Expense[];
  const allLoans = (loans ?? []) as Loan[];
  const installments = (inst ?? []) as LoanInstallment[];
  const todayStart = startOfDay(nowInArgentina());

  const cardName = (c: Card) => c.bank?.trim() || c.name?.trim() || "Tarjeta";

  // Próximo vencimiento: el más cercano entre tarjetas con saldo y cuotas
  // impagas de préstamos activos.
  let nextDue: { days: number; name: string } | null = null;
  for (const card of allCards) {
    const payment = getNextPayment(
      card,
      allExpenses.filter((e) => e.card_id === card.id)
    );
    if (!payment) continue;
    const days = differenceInCalendarDays(payment.period.due, todayStart);
    if (!nextDue || days < nextDue.days) nextDue = { days, name: cardName(card) };
  }
  const loanById = new Map(allLoans.map((l) => [l.id, l]));
  for (const i of installments) {
    const loan = loanById.get(i.loan_id);
    if (!loan) continue;
    const days = differenceInCalendarDays(parseLocalDate(i.due_date), todayStart);
    if (days < 0) continue;
    if (!nextDue || days < nextDue.days) nextDue = { days, name: loan.bank?.trim() || loan.description?.trim() || "Préstamo" };
  }
  // Servicios impagos de este mes y el que viene (mismo criterio que
  // Finanzas → Vencimientos).
  const thisMonth = formatDate(todayStart, "yyyy-MM");
  for (const month of [thisMonth, shiftMonthKey(thisMonth, 1)]) {
    for (const o of billsForMonth((bills ?? []) as Bill[], billPayments ?? [], month)) {
      // Con tarjeta no se paga aparte: ya cuenta en el vencimiento de la tarjeta.
      if (o.paid || o.bill.card_id) continue;
      const days = differenceInCalendarDays(parseLocalDate(o.dueDateKey), todayStart);
      if (days < 0) continue;
      if (!nextDue || days < nextDue.days) nextDue = { days, name: o.bill.name.trim() || "Servicio" };
    }
  }

  // Próximo cierre: el período actual que termina antes.
  let nextClose: { days: number; name: string } | null = null;
  for (const card of allCards) {
    const days = differenceInCalendarDays(getCurrentPeriod(card).end, todayStart);
    if (!nextClose || days < nextClose.days) nextClose = { days, name: cardName(card) };
  }

  // Hoy o mañana se nombra la tarjeta ("Visa hoy"); más adelante, sólo el plazo.
  const toValue = (x: { days: number; name: string } | null): RowValue | undefined =>
    x
      ? x.days <= 1
        ? { text: `${x.name} ${inDays(x.days)}`, urgent: true }
        : { text: inDays(x.days) }
      : undefined;

  return {
    cards: allCards.length > 0 ? { text: String(allCards.length) } : undefined,
    due: toValue(nextDue),
    close: toValue(nextClose),
    loans: allLoans.length > 0 ? { text: String(allLoans.length) } : undefined,
    // Cantidad de personas que deben plata.
    credits: peopleCount(titularCredits, "credit"),
    debts: peopleCount(titularCredits, "debt"),
  };
}

/** Cantidad de personas con créditos (o deudas) sin cobrar (o pagar). */
function peopleCount(rows: { debtor: string; kind?: string }[] | null, kind: "credit" | "debt") {
  const n = new Set((rows ?? []).filter((c) => (c.kind ?? "credit") === kind).map((c) => c.debtor.trim())).size;
  return n > 0 ? { text: String(n) } : undefined;
}

export default async function MorePage() {
  // Mismo origen que el saludo del inicio: el titular activo. Si no hay
  // titular cargado, caemos al nombre/inicial derivados del email (o "Usuario").
  const { active, titulares } = await resolveTitulares();
  const titularName = active?.name?.trim();
  const displayName = titularName ? capitalize(titularName) : null;
  const displayInitial = displayName
    ? displayName.charAt(0).toUpperCase()
    : null;

  const values = await getRowValues(active?.id, titulares);

  return (
    <div className="space-y-5">
      <StickyPageHeader>
        <h1 className="font-display text-[24px] font-bold tracking-tight text-foreground">
          Cuenta
        </h1>
      </StickyPageHeader>

      {/* Perfil */}
      <section className="flex items-center gap-3 rounded-[20px] border border-border bg-card p-4">
        <div
          className="flex h-12 w-12 items-center justify-center rounded-full font-display text-[18px] font-bold text-white"
          style={{ background: "linear-gradient(135deg, #0055A4, #003F7D)" }}
        >
          {displayInitial ?? <LocalUserInitial fallback="U" />}
        </div>
        <div className="min-w-0 flex-1">
          <p className="truncate text-[15px] font-semibold text-foreground">
            {displayName ?? <LocalUserName fallback="Usuario" />}
          </p>
          <p className="truncate text-[12px] text-muted-foreground">
            <LocalUserEmail />
          </p>
        </div>
      </section>

      {/* Tarjetas: gestión (editar, archivar, reordenar) y cierres. Los
          vencimientos (tarjetas + servicios + préstamos) están en Finanzas. */}
      <MoreSection title="Tarjetas">
        <MoreRow
          href="/cards"
          icon={<CreditCard />}
          color="#0A84FF"
          label="Mis tarjetas"
          subtitle="Editar, ordenar y archivar"
          value={values.cards}
        />
        <MoreRow
          href="/cierres"
          icon={<CalendarCheck />}
          color="#BF5AF2"
          label="Cierre de tarjetas"
          subtitle="Cuándo cierra cada una"
          value={values.close}
          last
        />
      </MoreSection>

      <MoreSection title="Préstamos">
        <MoreRow
          href="/prestamos"
          icon={<Banknote />}
          color="#30B158"
          label="Mis préstamos"
          subtitle="Cuotas y saldo pendiente"
          value={values.loans}
          last
        />
      </MoreSection>

      {/* Finanzas: presupuesto mensual, vencimientos y plata que nos deben / debemos */}
      <MoreSection title="Finanzas">
        <MoreRow
          href="/presupuesto"
          icon={<PiggyBank />}
          color="#0055A4"
          label="Presupuesto"
          subtitle="Ingresos, gastos e inversión del mes"
        />
        <MoreRow
          href="/vencimientos"
          icon={<ReceiptText />}
          color="#FF9F0A"
          label="Vencimientos"
          subtitle="Servicios, tarjetas y préstamos a pagar"
          value={values.due}
        />
        <MoreRow
          href="/creditos"
          icon={<HandCoins />}
          color="#FFB020"
          label="Créditos"
          subtitle="Quién te debe plata"
          value={values.credits}
        />
        <MoreRow
          href="/deudas"
          icon={<HandHelping />}
          color="#FF453A"
          label="Deudas"
          subtitle="A quién le debés plata"
          value={values.debts}
        />
        <MoreRow
          href="/inversiones"
          icon={<TrendingUp />}
          color="#30D158"
          label="Inversiones"
          subtitle="Lo que tenés invertido, en pesos y dólares"
          last
        />
      </MoreSection>

      {/* Herramientas: cosas de los datos / finanzas */}
      <MoreSection title="Herramientas">
        <MoreRow
          href="/stats"
          icon={<BarChart3 />}
          color="#FF375F"
          label="Estadísticas"
          subtitle="En qué gastás y cómo evoluciona"
        />
        <MoreRow
          href="/settings/tipo-cambio"
          icon={<DollarSign />}
          color="#32ADE6"
          label="Tipo de cambio"
          subtitle="Cotización para consumos en dólares"
          last
        />
      </MoreSection>

      {/* Cuenta: ajustes y ayuda */}
      <MoreSection title="General">
        <MoreRow
          href="/settings"
          icon={<Settings />}
          color="#8E8E93"
          label="Ajustes generales"
          subtitle="Apariencia, categorías y datos"
        />
        <MoreRow
          href="/security"
          icon={<Shield />}
          color="#5E5CE6"
          label="Privacidad y seguridad"
          subtitle="Biometría y código PIN"
        />
        <MoreRow
          href="/help"
          icon={<HelpCircle />}
          color="#14B8A6"
          label="Ayuda"
          subtitle="Cómo usar la app"
          last
        />
      </MoreSection>

      <SignOutButton />
    </div>
  );
}

function MoreSection({
  title,
  children,
}: {
  title: string;
  children: React.ReactNode;
}) {
  return (
    <section className="space-y-2">
      <h2 className="px-1 text-[11px] font-bold uppercase tracking-[0.16em] text-muted-foreground">
        {title}
      </h2>
      <nav className="overflow-hidden rounded-[20px] border border-border bg-card">
        {children}
      </nav>
    </section>
  );
}

function MoreRow({
  href,
  icon,
  color,
  label,
  subtitle,
  value,
  last,
}: {
  href: string;
  icon: React.ReactNode;
  /** Color del cuadradito del ícono. */
  color: string;
  label: string;
  subtitle?: string;
  value?: RowValue;
  last?: boolean;
}) {
  return (
    <Link
      href={href}
      className="group flex items-center gap-3 pl-4 transition-colors hover:bg-muted/50 active:bg-muted/80"
    >
      {/* Ícono: cuadrado redondeado de color con el dibujo en blanco */}
      <span
        className="flex h-[34px] w-[34px] flex-shrink-0 items-center justify-center rounded-[10px] text-white transition-transform duration-150 group-active:scale-90 [&>svg]:h-[18px] [&>svg]:w-[18px]"
        style={{
          background: `linear-gradient(180deg, color-mix(in srgb, ${color} 82%, white) 0%, ${color} 100%)`,
          boxShadow: `0 4px 10px -4px ${color}, inset 0 1px 0 rgba(255,255,255,0.25)`,
        }}
      >
        {icon}
      </span>

      {/* Texto + dato + flecha. El separador vive acá para que arranque
          después del ícono en vez de cruzar toda la fila. */}
      <span
        className={cn(
          "flex min-w-0 flex-1 items-center gap-2 py-3 pr-4",
          !last && "border-b border-border"
        )}
      >
        <span className="min-w-0 flex-1">
          <span className="block truncate text-[14px] font-medium text-foreground">
            {label}
          </span>
          {subtitle && (
            <span className="block truncate text-[12px] text-muted-foreground">
              {subtitle}
            </span>
          )}
        </span>
        {value && (
          <span
            className={cn(
              "flex-shrink-0 text-[13px] tabular-nums",
              value.urgent
                ? "rounded-full px-2 py-0.5 font-semibold"
                : "text-muted-foreground"
            )}
            style={
              value.urgent
                ? { color: "#FF9F0A", background: "rgba(255,159,10,0.14)" }
                : undefined
            }
          >
            {value.text}
          </span>
        )}
        <ChevronRight className="h-4 w-4 flex-shrink-0 text-muted-foreground/70" />
      </span>
    </Link>
  );
}
