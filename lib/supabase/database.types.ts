/**
 * database.types.ts
 * Tipos del schema de Supabase.
 * Para regenerar: npm run types:gen
 */

export type Json = string | number | boolean | null | { [key: string]: Json | undefined } | Json[];

export type CardType = "visa" | "mastercard" | "amex" | "naranja" | "cabal" | "other";
export type Currency = "ARS" | "USD";
export type BudgetLineKind = "income" | "expense" | "allocation";

export interface Database {
  public: {
    Tables: {
      cards: {
        Row: {
          id: string;
          user_id: string;
          name: string;
          type: CardType;
          last_four: string;
          close_date: string; // YYYY-MM-DD, el día del mes se usa para calcular períodos
          due_date: string;   // YYYY-MM-DD, el día del mes es el día de vencimiento
          /** Historial de fechas por período. Clave = period key "YYYY-MM" hasta el cual aplican (inclusive). null = todos los períodos usan close_date/due_date */
          date_overrides: Record<string, { close_date: string; due_date: string }> | null;
          color: string;
          bank: string | null;
          is_extension: boolean;
          parent_card_id: string | null;
          credit_limit: number | null;
          holder_name: string | null;
          expiry: string | null;
          titular_id: string | null;
          archived: boolean;
          /** Consumos del día de cierre: opción "resumen siguiente" marcada por defecto. */
          close_day_next: boolean;
          created_at: string;
          updated_at: string;
        };
        Insert: {
          id?: string;
          user_id: string;
          name: string;
          type: CardType;
          last_four: string;
          close_date: string;
          due_date: string;
          date_overrides?: Record<string, { close_date: string; due_date: string }> | null;
          color?: string;
          bank?: string | null;
          is_extension?: boolean;
          parent_card_id?: string | null;
          credit_limit?: number | null;
          holder_name?: string | null;
          expiry?: string | null;
          titular_id?: string | null;
          archived?: boolean;
          close_day_next?: boolean;
          created_at?: string;
          updated_at?: string;
        };
        Update: {
          id?: string;
          user_id?: string;
          name?: string;
          type?: CardType;
          last_four?: string;
          close_date?: string;
          due_date?: string;
          date_overrides?: Record<string, { close_date: string; due_date: string }> | null;
          color?: string;
          bank?: string | null;
          is_extension?: boolean;
          parent_card_id?: string | null;
          credit_limit?: number | null;
          holder_name?: string | null;
          expiry?: string | null;
          titular_id?: string | null;
          archived?: boolean;
          close_day_next?: boolean;
          updated_at?: string;
        };
        Relationships: [];
      };
      titulares: {
        Row: {
          id: string;
          user_id: string;
          name: string;
          color: string;
          created_at: string;
        };
        Insert: {
          id?: string;
          user_id: string;
          name: string;
          color?: string;
          created_at?: string;
        };
        Update: {
          id?: string;
          user_id?: string;
          name?: string;
          color?: string;
          created_at?: string;
        };
        Relationships: [];
      };
      categories: {
        Row: {
          id: string;
          user_id: string | null;
          name: string;
          emoji: string;
          color_bg: string;
          color_text: string;
          is_preset: boolean;
          created_at: string;
          /** Madre (subcategoría). Sin la migración 0024 no viene. */
          parent_id: string | null;
        };
        Insert: {
          id?: string;
          user_id?: string | null;
          name: string;
          emoji: string;
          color_bg: string;
          color_text: string;
          is_preset?: boolean;
          created_at?: string;
          parent_id?: string | null;
        };
        Update: {
          id?: string;
          user_id?: string | null;
          name?: string;
          emoji?: string;
          color_bg?: string;
          color_text?: string;
          is_preset?: boolean;
          parent_id?: string | null;
        };
        Relationships: [];
      };
      expenses: {
        Row: {
          id: string;
          user_id: string;
          card_id: string;
          category_id: string | null;
          description: string;
          total_amount: number;
          total_amount_with_interest: number | null;
          installments: number;
          installment_amount: number;
          /** Montos individuales por cuota. Clave = índice 0-based (string). null = todas usan installment_amount */
          installment_amounts: Record<string, number> | null;
          /** true = consumo fijo que se repite todos los meses (sin fin). El monto mensual va en installment_amount. */
          recurring: boolean;
          discount_percentage: number | null;
          discount_cap: number | null;
          expense_date: string;
          currency: Currency;
          /** Tipo de cambio (ARS por 1 USD) cuando currency = USD. null en ARS. */
          exchange_rate: number | null;
          /** true = TC personalizado: los cambios del TC global no lo pisan */
          exchange_rate_custom: boolean;
          notes: string | null;
          tags: string[];
          /** Índices 0-based excluidos del cálculo (ver installment_amounts). Se usa para "eliminar solo este período" en recurrentes. */
          excluded_installments: number[];
          /** Compra del día de cierre que el banco pasó al resumen siguiente (true). */
          next_period: boolean | null;
          created_at: string;
          updated_at: string;
        };
        Insert: {
          id?: string;
          user_id: string;
          card_id: string;
          category_id?: string | null;
          description: string;
          total_amount: number;
          total_amount_with_interest?: number | null;
          installments?: number;
          installment_amount: number;
          installment_amounts?: Record<string, number> | null;
          recurring?: boolean;
          discount_percentage?: number | null;
          discount_cap?: number | null;
          expense_date: string;
          currency?: Currency;
          exchange_rate?: number | null;
          exchange_rate_custom?: boolean;
          notes?: string | null;
          tags?: string[];
          excluded_installments?: number[];
          next_period?: boolean | null;
          created_at?: string;
          updated_at?: string;
        };
        Update: {
          id?: string;
          user_id?: string;
          card_id?: string;
          category_id?: string | null;
          description?: string;
          total_amount?: number;
          total_amount_with_interest?: number | null;
          installments?: number;
          installment_amount?: number;
          installment_amounts?: Record<string, number> | null;
          recurring?: boolean;
          discount_percentage?: number | null;
          discount_cap?: number | null;
          expense_date?: string;
          currency?: Currency;
          exchange_rate?: number | null;
          exchange_rate_custom?: boolean;
          notes?: string | null;
          tags?: string[];
          excluded_installments?: number[];
          next_period?: boolean | null;
          updated_at?: string;
        };
        Relationships: [
          {
            foreignKeyName: "expenses_card_id_fkey";
            columns: ["card_id"];
            isOneToOne: false;
            referencedRelation: "cards";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "expenses_category_id_fkey";
            columns: ["category_id"];
            isOneToOne: false;
            referencedRelation: "categories";
            referencedColumns: ["id"];
          }
        ];
      };
      loans: {
        Row: {
          id: string;
          user_id: string;
          titular_id: string | null;
          description: string;
          bank: string | null;
          color: string;
          total_amount: number;
          installment_amount: number;
          issue_date: string; // YYYY-MM-DD
          currency: Currency;
          /** Tipo de cambio (ARS por 1 USD) cuando currency = USD. null en ARS. */
          exchange_rate: number | null;
          /** true = TC propio del préstamo: los cambios del TC global no lo pisan */
          exchange_rate_custom: boolean;
          archived: boolean;
          created_at: string;
          updated_at: string;
        };
        Insert: {
          id?: string;
          user_id: string;
          titular_id?: string | null;
          description: string;
          bank?: string | null;
          color?: string;
          total_amount: number;
          installment_amount: number;
          issue_date: string;
          currency?: Currency;
          exchange_rate?: number | null;
          exchange_rate_custom?: boolean;
          archived?: boolean;
          created_at?: string;
          updated_at?: string;
        };
        Update: {
          id?: string;
          user_id?: string;
          titular_id?: string | null;
          description?: string;
          bank?: string | null;
          color?: string;
          total_amount?: number;
          installment_amount?: number;
          issue_date?: string;
          currency?: Currency;
          exchange_rate?: number | null;
          exchange_rate_custom?: boolean;
          archived?: boolean;
          updated_at?: string;
        };
        Relationships: [];
      };
      loan_installments: {
        Row: {
          id: string;
          loan_id: string;
          user_id: string;
          installment_number: number;
          amount: number;
          due_date: string; // YYYY-MM-DD
          /** TC efectivo de la cuota (ARS por 1 USD). null para préstamos en ARS. */
          exchange_rate: number | null;
          /** true = TC personalizado: los cambios globales/del préstamo no la pisan */
          exchange_rate_custom: boolean;
          paid: boolean;
          paid_date: string | null;
          created_at: string;
          updated_at: string;
        };
        Insert: {
          id?: string;
          loan_id: string;
          user_id: string;
          installment_number: number;
          amount: number;
          due_date: string;
          exchange_rate?: number | null;
          exchange_rate_custom?: boolean;
          paid?: boolean;
          paid_date?: string | null;
          created_at?: string;
          updated_at?: string;
        };
        Update: {
          id?: string;
          loan_id?: string;
          user_id?: string;
          installment_number?: number;
          amount?: number;
          due_date?: string;
          exchange_rate?: number | null;
          exchange_rate_custom?: boolean;
          paid?: boolean;
          paid_date?: string | null;
          updated_at?: string;
        };
        Relationships: [
          {
            foreignKeyName: "loan_installments_loan_id_fkey";
            columns: ["loan_id"];
            isOneToOne: false;
            referencedRelation: "loans";
            referencedColumns: ["id"];
          }
        ];
      };
      user_settings: {
        Row: {
          user_id: string;
          /** % de comisión de Mercado Pago por red: { visa: 6.53, amex: 6.99 } */
          mp_commissions: Partial<Record<CardType, number>>;
          updated_at: string;
        };
        Insert: {
          user_id: string;
          mp_commissions?: Partial<Record<CardType, number>>;
          updated_at?: string;
        };
        Update: {
          user_id?: string;
          mp_commissions?: Partial<Record<CardType, number>>;
          updated_at?: string;
        };
        Relationships: [];
      };
      exchange_rate_history: {
        Row: {
          id: string;
          user_id: string;
          /** Tipo de cambio global (ARS por 1 USD). El vigente = fila más reciente. */
          rate: number;
          created_at: string;
        };
        Insert: {
          id?: string;
          user_id: string;
          rate: number;
          created_at?: string;
        };
        Update: {
          id?: string;
          user_id?: string;
          rate?: number;
          created_at?: string;
        };
        Relationships: [];
      };
      card_period_payments: {
        Row: {
          id: string;
          user_id: string;
          card_id: string;
          period_key: string; // "YYYY-MM"
          paid: boolean;
          paid_date: string | null;
          created_at: string;
          updated_at: string;
        };
        Insert: {
          id?: string;
          user_id: string;
          card_id: string;
          period_key: string;
          paid?: boolean;
          paid_date?: string | null;
          created_at?: string;
          updated_at?: string;
        };
        Update: {
          id?: string;
          user_id?: string;
          card_id?: string;
          period_key?: string;
          paid?: boolean;
          paid_date?: string | null;
          updated_at?: string;
        };
        Relationships: [
          {
            foreignKeyName: "card_period_payments_card_id_fkey";
            columns: ["card_id"];
            isOneToOne: false;
            referencedRelation: "cards";
            referencedColumns: ["id"];
          }
        ];
      };
      budget_lines: {
        Row: {
          id: string;
          user_id: string;
          name: string;
          kind: BudgetLineKind;
          currency: Currency;
          default_amount: number;
          is_investment: boolean;
          sort_order: number;
          archived: boolean;
          /** Titular dueño (migración 0027; sin ella no viene). */
          titular_id?: string | null;
          /** Categoría conectada (migración 0023): lo gastado le resta. */
          category_id?: string | null;
          /** Categorías del renglón (migración 0028; sin ella no viene). */
          category_ids?: string[] | null;
          created_at: string;
        };
        Insert: {
          id?: string;
          user_id: string;
          name: string;
          kind: BudgetLineKind;
          currency?: Currency;
          default_amount?: number;
          is_investment?: boolean;
          sort_order?: number;
          archived?: boolean;
          titular_id?: string | null;
          category_id?: string | null;
          category_ids?: string[];
          created_at?: string;
        };
        Update: {
          name?: string;
          kind?: BudgetLineKind;
          currency?: Currency;
          default_amount?: number;
          is_investment?: boolean;
          sort_order?: number;
          archived?: boolean;
          titular_id?: string | null;
          category_id?: string | null;
          category_ids?: string[];
        };
        Relationships: [];
      };
      budget_values: {
        Row: {
          id: string;
          user_id: string;
          line_id: string;
          month: string;
          amount: number;
          updated_at: string;
        };
        Insert: {
          id?: string;
          user_id: string;
          line_id: string;
          month: string;
          amount: number;
          updated_at?: string;
        };
        Update: {
          amount?: number;
          updated_at?: string;
        };
        Relationships: [];
      };
      investments: {
        Row: {
          id: string;
          user_id: string;
          name: string;
          currency: Currency;
          amount: number;
          sort_order: number;
          color: string | null;
          icon: string;
          /** Objetivo de ahorro (migración 0035; sin ella no viene). */
          goal_id?: string | null;
          created_at: string;
          updated_at: string;
        };
        Insert: {
          id?: string;
          user_id: string;
          name: string;
          currency?: Currency;
          amount?: number;
          sort_order?: number;
          color?: string | null;
          icon?: string;
          goal_id?: string | null;
          created_at?: string;
          updated_at?: string;
        };
        Update: {
          name?: string;
          currency?: Currency;
          amount?: number;
          sort_order?: number;
          color?: string | null;
          icon?: string;
          goal_id?: string | null;
          updated_at?: string;
        };
        Relationships: [];
      };
      savings_goals: {
        Row: {
          id: string;
          user_id: string;
          name: string;
          icon: string | null;
          color: string | null;
          target_amount: number;
          currency: Currency;
          /** "YYYY-MM-DD", opcional. */
          target_date: string | null;
          sort_order: number;
          archived: boolean;
          created_at: string;
          updated_at: string;
        };
        Insert: {
          id?: string;
          user_id: string;
          name: string;
          icon?: string | null;
          color?: string | null;
          target_amount: number;
          currency?: Currency;
          target_date?: string | null;
          sort_order?: number;
          archived?: boolean;
          created_at?: string;
          updated_at?: string;
        };
        Update: {
          name?: string;
          icon?: string | null;
          color?: string | null;
          target_amount?: number;
          currency?: Currency;
          target_date?: string | null;
          sort_order?: number;
          archived?: boolean;
          updated_at?: string;
        };
        Relationships: [];
      };
      budget_funds: {
        Row: {
          id: string;
          user_id: string;
          titular_id: string | null;
          name: string;
          kind: "bank" | "wallet" | "cash";
          currency: Currency;
          sort_order: number;
          archived: boolean;
          /** Sin la migración 0030 no viene (= true). */
          in_budget?: boolean;
          created_at: string;
        };
        Insert: {
          id?: string;
          user_id: string;
          titular_id?: string | null;
          name: string;
          kind?: "bank" | "wallet" | "cash";
          currency?: Currency;
          sort_order?: number;
          archived?: boolean;
          in_budget?: boolean;
          created_at?: string;
        };
        Update: {
          titular_id?: string | null;
          name?: string;
          kind?: "bank" | "wallet" | "cash";
          currency?: Currency;
          sort_order?: number;
          archived?: boolean;
          in_budget?: boolean;
        };
        Relationships: [];
      };
      budget_fund_balances: {
        Row: {
          fund_id: string;
          user_id: string;
          month: string;
          amount: number;
          updated_at: string;
        };
        Insert: {
          fund_id: string;
          user_id: string;
          month: string;
          amount?: number;
          updated_at?: string;
        };
        Update: {
          amount?: number;
          updated_at?: string;
        };
        Relationships: [];
      };
      budget_fund_movements: {
        Row: {
          id: string;
          user_id: string;
          fund_id: string;
          /** "YYYY-MM-DD" */
          date: string;
          /** "YYYY-MM", sale de date. */
          month: string;
          kind: FundMovementKind;
          /** En la moneda del lugar. Positivo, salvo los ajustes. */
          amount: number;
          line_id: string | null;
          bill_id: string | null;
          bill_month: string | null;
          card_id: string | null;
          card_period_key: string | null;
          loan_installment_id: string | null;
          credit_id: string | null;
          /** Créditos mensuales: el mes cobrado. */
          credit_month: string | null;
          investment_id: string | null;
          note: string | null;
          created_at: string;
        };
        Insert: {
          id?: string;
          user_id: string;
          fund_id: string;
          date: string;
          month: string;
          kind: FundMovementKind;
          amount: number;
          line_id?: string | null;
          bill_id?: string | null;
          bill_month?: string | null;
          card_id?: string | null;
          card_period_key?: string | null;
          loan_installment_id?: string | null;
          credit_id?: string | null;
          credit_month?: string | null;
          investment_id?: string | null;
          note?: string | null;
          created_at?: string;
        };
        Update: {
          fund_id?: string;
          date?: string;
          month?: string;
          kind?: FundMovementKind;
          amount?: number;
          line_id?: string | null;
          bill_id?: string | null;
          bill_month?: string | null;
          card_id?: string | null;
          card_period_key?: string | null;
          loan_installment_id?: string | null;
          credit_id?: string | null;
          credit_month?: string | null;
          investment_id?: string | null;
          note?: string | null;
        };
        Relationships: [];
      };
      budget_months: {
        Row: {
          user_id: string;
          month: string;
          exchange_rate: number | null;
          updated_at: string;
        };
        Insert: {
          user_id: string;
          month: string;
          exchange_rate?: number | null;
          updated_at?: string;
        };
        Update: {
          exchange_rate?: number | null;
          updated_at?: string;
        };
        Relationships: [];
      };
      credits: {
        Row: {
          id: string;
          user_id: string;
          debtor: string;
          description: string | null;
          amount: number;
          currency: Currency;
          month: string;
          group_id: string | null;
          installment: number | null;
          installments: number | null;
          collected: boolean;
          collected_date: string | null;
          /** Se repite todos los meses desde `month` hasta `end_month`. */
          recurring: boolean;
          /** Último mes de un crédito mensual. null = sin fin. */
          end_month: string | null;
          /** credit = te deben; debt = debés. */
          kind: CreditKind;
          /** Sin fecha de pago establecida. */
          undated: boolean;
          /** Titular dueño (migración 0026; sin ella no viene). */
          titular_id?: string | null;
          /** La persona es otro titular: lo ve al revés (0026). */
          counterpart_titular_id?: string | null;
          created_at: string;
        };
        Insert: {
          id?: string;
          user_id: string;
          debtor: string;
          description?: string | null;
          amount: number;
          currency?: Currency;
          month: string;
          group_id?: string | null;
          installment?: number | null;
          installments?: number | null;
          collected?: boolean;
          collected_date?: string | null;
          recurring?: boolean;
          end_month?: string | null;
          kind?: CreditKind;
          undated?: boolean;
          titular_id?: string | null;
          counterpart_titular_id?: string | null;
          created_at?: string;
        };
        Update: {
          debtor?: string;
          description?: string | null;
          amount?: number;
          currency?: Currency;
          month?: string;
          collected?: boolean;
          collected_date?: string | null;
          end_month?: string | null;
          undated?: boolean;
          titular_id?: string | null;
          counterpart_titular_id?: string | null;
        };
        Relationships: [];
      };
      credit_payments: {
        Row: {
          id: string;
          user_id: string;
          credit_id: string;
          month: string;
          collected_date: string | null;
          created_at: string;
        };
        Insert: {
          id?: string;
          user_id: string;
          credit_id: string;
          month: string;
          collected_date?: string | null;
          created_at?: string;
        };
        Update: {
          collected_date?: string | null;
        };
        Relationships: [];
      };
      bills: {
        Row: {
          id: string;
          user_id: string;
          name: string;
          amount: number | null;
          currency: Currency;
          due_day: number;
          month: string;
          recurring: boolean;
          end_month: string | null;
          /** Tarjeta con la que se paga (migración 0022); null = efectivo. */
          card_id?: string | null;
          /** Categoría (migración 0023). */
          category_id?: string | null;
          created_at: string;
        };
        Insert: {
          id?: string;
          user_id: string;
          name: string;
          amount?: number | null;
          currency?: Currency;
          due_day: number;
          month: string;
          recurring?: boolean;
          end_month?: string | null;
          card_id?: string | null;
          category_id?: string | null;
          created_at?: string;
        };
        Update: {
          name?: string;
          amount?: number | null;
          currency?: Currency;
          due_day?: number;
          month?: string;
          end_month?: string | null;
          card_id?: string | null;
          category_id?: string | null;
        };
        Relationships: [];
      };
      bill_payments: {
        Row: {
          id: string;
          user_id: string;
          bill_id: string;
          month: string;
          paid_date: string | null;
          amount: number | null;
          /** "Eliminar solo este mes" (migración 0028; sin ella no viene). */
          skipped?: boolean;
          /** Consumo de tarjeta con que se pagó (migración 0036; sin ella no viene). */
          expense_id?: string | null;
          created_at: string;
        };
        Insert: {
          id?: string;
          user_id: string;
          bill_id: string;
          month: string;
          paid_date?: string | null;
          amount?: number | null;
          skipped?: boolean;
          expense_id?: string | null;
          created_at?: string;
        };
        Update: {
          paid_date?: string | null;
          amount?: number | null;
          skipped?: boolean;
          expense_id?: string | null;
        };
        Relationships: [];
      };
      budgets: {
        Row: {
          id: string;
          user_id: string;
          category_id: string;
          amount: number;
          period: "monthly";
          created_at: string;
        };
        Insert: {
          id?: string;
          user_id: string;
          category_id: string;
          amount: number;
          period?: "monthly";
          created_at?: string;
        };
        Update: {
          id?: string;
          user_id?: string;
          category_id?: string;
          amount?: number;
          period?: "monthly";
        };
        Relationships: [];
      };
    };
    Views: Record<string, never>;
    Functions: Record<string, never>;
    Enums: {
      card_type: CardType;
      currency: Currency;
    };
    CompositeTypes: Record<string, never>;
  };
}

// ─── Helpers ──────────────────────────────────────────────────
export type Tables<T extends keyof Database["public"]["Tables"]> =
  Database["public"]["Tables"][T]["Row"];

export type TablesInsert<T extends keyof Database["public"]["Tables"]> =
  Database["public"]["Tables"][T]["Insert"];

export type TablesUpdate<T extends keyof Database["public"]["Tables"]> =
  Database["public"]["Tables"][T]["Update"];

export type Card = Tables<"cards">;
export type CardInsert = TablesInsert<"cards">;
export type CardUpdate = TablesUpdate<"cards">;

export type Titular = Tables<"titulares">;
export type TitularInsert = TablesInsert<"titulares">;
export type TitularUpdate = TablesUpdate<"titulares">;

export type Category = Tables<"categories">;
export type CategoryInsert = TablesInsert<"categories">;
export type CategoryUpdate = TablesUpdate<"categories">;

export type Expense = Tables<"expenses">;
export type ExpenseInsert = TablesInsert<"expenses">;
export type ExpenseUpdate = TablesUpdate<"expenses">;

export type Budget = Tables<"budgets">;
export type BudgetInsert = TablesInsert<"budgets">;
export type BudgetUpdate = TablesUpdate<"budgets">;

export type Loan = Tables<"loans">;
export type LoanInsert = TablesInsert<"loans">;
export type LoanUpdate = TablesUpdate<"loans">;

export type LoanInstallment = Tables<"loan_installments">;
export type LoanInstallmentInsert = TablesInsert<"loan_installments">;
export type LoanInstallmentUpdate = TablesUpdate<"loan_installments">;

export type ExchangeRateEntry = Tables<"exchange_rate_history">;

export type BudgetLine = Tables<"budget_lines">;
export type BudgetValue = Tables<"budget_values">;
export type Credit = Tables<"credits">;
export type CreditPayment = Tables<"credit_payments">;
export type Investment = Tables<"investments">;
export type SavingsGoal = Tables<"savings_goals">;
export type BudgetFund = Tables<"budget_funds">;
export type BudgetFundBalance = Tables<"budget_fund_balances">;
export type FundMovementKind = "payment" | "income" | "adjustment" | "investment";
export type FundMovement = Tables<"budget_fund_movements">;
export type CreditKind = "credit" | "debt";
export type Bill = Tables<"bills">;
export type BillPayment = Tables<"bill_payments">;

export type CardPeriodPayment = Tables<"card_period_payments">;
export type CardPeriodPaymentInsert = TablesInsert<"card_period_payments">;
export type CardPeriodPaymentUpdate = TablesUpdate<"card_period_payments">;

export type LoanWithInstallments = Loan & { installments: LoanInstallment[] };

export type ExpenseWithCategory = Expense & { category: Category | null };
export type ExpenseWithCard = Expense & { card: Card };
export type ExpenseWithAll = Expense & { category: Category | null; card: Card };
