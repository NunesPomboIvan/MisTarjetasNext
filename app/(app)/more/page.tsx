import { AppLink as Link } from "@/components/shared/app-link";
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
  Repeat,
  Tags,
} from "lucide-react";
import { SectionHeader } from "@/components/shared/section-header";
import { SignOutButton } from "@/components/shared/sign-out-button";
import {
  LocalUserName,
  LocalUserEmail,
  LocalUserInitial,
} from "@/components/shared/local-user";
import { TitularSwitcher } from "@/components/titulares/titular-switcher";
import { resolveTitulares } from "@/lib/titulares/server";
import { cn } from "@/lib/utils";

export const metadata = { title: "Cuenta" };

export default async function MorePage() {
  const { titulares, activeId } = await resolveTitulares();

  return (
    <div className="space-y-5">
      <SectionHeader title="Cuenta" backHref="/presupuesto" />

      {/* Titular: arriba de todo, con el email de la cuenta debajo. Sin titulares
          cargados queda el perfil derivado del email. */}
      <section className="overflow-hidden rounded-[20px] border border-border bg-card">
        {titulares.length > 0 ? (
          <>
            <TitularSwitcher titulares={titulares} activeId={activeId} />
            <p className="truncate border-t border-border px-4 py-2.5 has-[span:empty]:hidden text-[12px] text-muted-foreground">
              <LocalUserEmail />
            </p>
          </>
        ) : (
          <div className="flex items-center gap-3 p-4">
            <div
              className="flex h-12 w-12 items-center justify-center rounded-full font-display text-[18px] font-bold text-white"
              style={{ background: "linear-gradient(135deg, #2360BD, #1A4A96)" }}
            >
              <LocalUserInitial fallback="U" />
            </div>
            <div className="min-w-0 flex-1">
              <p className="truncate text-[15px] font-semibold text-foreground">
                <LocalUserName fallback="Usuario" />
              </p>
              <p className="truncate text-[12px] text-muted-foreground">
                <LocalUserEmail />
              </p>
            </div>
          </div>
        )}
      </section>

      {/* Tarjetas: gestión (editar, archivar, reordenar), cierres y categorías. Los
          vencimientos (tarjetas + servicios + préstamos) son una solapa. */}
      <MoreSection title="Tarjetas">
        <MoreRow
          href="/cards"
          icon={<CreditCard />}
          color="#0A84FF"
          label="Mis tarjetas"
        />
        <MoreRow
          href="/cierres"
          icon={<CalendarCheck />}
          color="#BF5AF2"
          label="Cierre de tarjetas"
        />
        <MoreRow
          href="/categorias"
          icon={<Tags />}
          color="#FF9F0A"
          label="Categorías"
          last
        />
      </MoreSection>

      <MoreSection title="Préstamos">
        <MoreRow
          href="/prestamos"
          icon={<Banknote />}
          color="#30B158"
          label="Mis préstamos"
          last
        />
      </MoreSection>

      {/* Finanzas: configuración del presupuesto, gastos fijos y plata que nos
          deben / debemos. Vencimientos e Inversiones son solapas. */}
      <MoreSection title="Finanzas">
        {/* La configuración (renglones): el presupuesto en sí es una solapa. */}
        <MoreRow
          href="/presupuesto/renglones"
          icon={<PiggyBank />}
          color="#2360BD"
          label="Presupuesto"
        />
        <MoreRow
          href="/gastos-fijos"
          icon={<Repeat />}
          color="#5E5CE6"
          label="Gastos fijos"
        />
        <MoreRow
          href="/creditos"
          icon={<HandCoins />}
          color="#FFB020"
          label="Créditos"
        />
        <MoreRow
          href="/deudas"
          icon={<HandHelping />}
          color="#FF453A"
          label="Deudas"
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
        />
        <MoreRow
          href="/settings/tipo-cambio"
          icon={<DollarSign />}
          color="#32ADE6"
          label="Tipo de cambio"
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
        />
        <MoreRow
          href="/security"
          icon={<Shield />}
          color="#5E5CE6"
          label="Privacidad y seguridad"
        />
        <MoreRow
          href="/help"
          icon={<HelpCircle />}
          color="#14B8A6"
          label="Ayuda"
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
  last,
}: {
  href: string;
  icon: React.ReactNode;
  /** Color del cuadradito del ícono. */
  color: string;
  label: string;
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

      {/* Título + dato + flecha, en una sola línea (mínimo 44 pt de alto para
          tocar). El separador vive acá para que arranque después del ícono
          en vez de cruzar toda la fila. */}
      <span
        className={cn(
          "flex min-h-[48px] min-w-0 flex-1 items-center gap-2 py-2.5 pr-4",
          !last && "border-b border-border"
        )}
      >
        <span className="min-w-0 flex-1 truncate text-[14px] font-medium text-foreground">
          {label}
        </span>
        <ChevronRight className="h-4 w-4 flex-shrink-0 text-muted-foreground/70" />
      </span>
    </Link>
  );
}
