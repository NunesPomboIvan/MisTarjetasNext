import { NextResponse, type NextRequest } from "next/server";
import { createClient } from "@/lib/supabase/server";

/**
 * Vuelta del link de confirmación de email de Supabase Auth: canjea el
 * código por la sesión (cookies) y entra a la app.
 */
export async function handleAuthCallback(request: NextRequest) {
  const { origin, searchParams } = new URL(request.url);
  const code = searchParams.get("code");
  if (code) {
    const supabase = await createClient();
    const { error } = await supabase.auth.exchangeCodeForSession(code);
    if (error) return NextResponse.redirect(`${origin}/login`);
  }
  return NextResponse.redirect(`${origin}/`);
}
