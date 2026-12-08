import { cache } from "react";
import { cookies } from "next/headers";
import { createServerClient } from "@supabase/ssr";
import type { Database } from "./database.types";

/**
 * Usuario fijo de antes de tener login real (mono-usuario con anon key).
 * Ya no se usa en la app: queda como referencia para el SQL que pasó esos
 * datos a la cuenta real (migrations/0026_usuarios_reales.sql).
 */
export const DEFAULT_USER_ID = "00000000-0000-0000-0000-000000000001";

async function createSessionClient() {
  const cookieStore = await cookies();
  return createServerClient<Database>(
    process.env.NEXT_PUBLIC_SUPABASE_URL!,
    process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY!,
    {
      cookies: {
        getAll() {
          return cookieStore.getAll();
        },
        setAll(cookiesToSet) {
          // En un Server Component no se pueden escribir cookies: la sesión
          // la refresca el proxy, así que se ignora.
          try {
            for (const { name, value, options } of cookiesToSet) {
              cookieStore.set(name, value, options);
            }
          } catch {}
        },
      },
    }
  );
}

/**
 * Usuario de la sesión, una sola vez por request: varias funciones (titular
 * activo, tipo de cambio…) llaman a getUser() y cada llamada va al servidor
 * de Auth.
 */
const getSessionUser = cache(async () => {
  const client = await createSessionClient();
  return client.auth.getUser();
});

/**
 * Cliente de Supabase para Server Components, Server Actions y Route
 * Handlers, con la sesión del usuario logueado (cookies). Las tablas tienen
 * RLS: cada usuario ve sólo sus filas.
 */
export async function createClient() {
  const client = await createSessionClient();
  const original = client.auth.getUser.bind(client.auth);
  client.auth.getUser = ((jwt?: string) =>
    jwt ? original(jwt) : getSessionUser()) as typeof client.auth.getUser;
  return client;
}
