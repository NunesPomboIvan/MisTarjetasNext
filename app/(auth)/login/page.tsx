"use client";

import * as React from "react";
import { useRouter } from "next/navigation";
import { Loader2, LogIn, Eye, EyeOff, UserPlus } from "lucide-react";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Button } from "@/components/ui/button";
import { createClient } from "@/lib/supabase/client";
import { cn } from "@/lib/utils";

const EMAIL_KEY = "mt_auth_email";

/** Mensajes de Supabase Auth en castellano. */
function authError(message: string): string {
  const m = message.toLowerCase();
  if (m.includes("invalid login credentials")) return "Email o contraseña incorrectos";
  if (m.includes("email not confirmed")) return "Confirmá tu email: te mandamos un link al registrarte";
  if (m.includes("already registered")) return "Ya hay una cuenta con ese email";
  if (m.includes("password should be at least")) return "La contraseña tiene que tener al menos 6 caracteres";
  if (m.includes("rate limit")) return "Demasiados intentos, probá en unos minutos";
  return message;
}

export default function LoginPage() {
  const router = useRouter();
  const [mode, setMode] = React.useState<"login" | "signup">("login");
  const [email, setEmail] = React.useState("");
  const [password, setPassword] = React.useState("");
  const [showPassword, setShowPassword] = React.useState(false);
  const [error, setError] = React.useState<string | null>(null);
  const [notice, setNotice] = React.useState<string | null>(null);
  const [submitting, setSubmitting] = React.useState(false);
  const signup = mode === "signup";

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    setSubmitting(true);
    setError(null);
    setNotice(null);
    const supabase = createClient();
    const cleanEmail = email.trim().toLowerCase();

    if (signup) {
      const { data, error } = await supabase.auth.signUp({
        email: cleanEmail,
        password,
        options: { emailRedirectTo: `${window.location.origin}/auth/callback` },
      });
      setSubmitting(false);
      if (error) return setError(authError(error.message));
      // Con confirmación de email activada no hay sesión hasta tocar el link.
      if (!data.session) {
        setNotice("Te mandamos un email para confirmar la cuenta. Abrí el link y después ingresá.");
        setMode("login");
        return;
      }
    } else {
      const { error } = await supabase.auth.signInWithPassword({ email: cleanEmail, password });
      if (error) {
        setSubmitting(false);
        return setError(authError(error.message));
      }
    }

    try {
      localStorage.setItem(EMAIL_KEY, cleanEmail);
    } catch {}
    // Recarga completa: el proxy y los Server Components leen la sesión nueva.
    router.replace("/");
    router.refresh();
  }

  return (
    <div className="flex min-h-screen items-center justify-center bg-background px-5">
      <div className="w-full max-w-sm">
        <div className="mb-8 text-center">
          <div className="mx-auto mb-3 flex h-14 w-14 items-center justify-center rounded-2xl gradient-primary shadow-brand text-white text-2xl">
            💳
          </div>
          <h1 className="font-display text-[26px] font-bold tracking-tight text-foreground">
            Mis Tarjetas
          </h1>
          <p className="mt-1 text-[13px] text-muted-foreground">
            {signup ? "Creá tu cuenta" : "Ingresá para continuar"}
          </p>
        </div>

        <form
          onSubmit={handleSubmit}
          className="space-y-4 rounded-[20px] border border-border bg-card p-5 shadow-sm"
        >
          <div className="space-y-1.5">
            <Label htmlFor="email">Email</Label>
            <Input
              id="email"
              type="email"
              autoComplete="email"
              inputMode="email"
              autoFocus
              required
              placeholder="tu@email.com"
              value={email}
              onChange={(e) => setEmail(e.target.value)}
            />
          </div>

          <div className="space-y-1.5">
            <Label htmlFor="password">Contraseña</Label>
            <div className="relative">
              <Input
                id="password"
                type={showPassword ? "text" : "password"}
                autoComplete={signup ? "new-password" : "current-password"}
                required
                minLength={6}
                placeholder="••••••••"
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                className="pr-10"
              />
              <button
                type="button"
                onClick={() => setShowPassword((v) => !v)}
                aria-label={showPassword ? "Ocultar contraseña" : "Mostrar contraseña"}
                className="absolute right-2 top-1/2 -translate-y-1/2 rounded-md p-1.5 text-muted-foreground hover:text-foreground"
              >
                {showPassword ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
              </button>
            </div>
          </div>

          {error && <p className={cn("text-xs font-medium text-destructive")}>{error}</p>}
          {notice && <p className="text-xs font-medium text-primary">{notice}</p>}

          <Button
            type="submit"
            className="gradient-primary shadow-brand w-full font-semibold"
            disabled={submitting}
          >
            {submitting ? (
              <>
                <Loader2 className="mr-2 h-4 w-4 animate-spin" />
                {signup ? "Creando cuenta..." : "Ingresando..."}
              </>
            ) : signup ? (
              <>
                <UserPlus className="mr-2 h-4 w-4" />
                Crear cuenta
              </>
            ) : (
              <>
                <LogIn className="mr-2 h-4 w-4" />
                Ingresar
              </>
            )}
          </Button>
        </form>

        <button
          type="button"
          onClick={() => {
            setMode(signup ? "login" : "signup");
            setError(null);
            setNotice(null);
          }}
          className="mt-4 w-full text-center text-[13px] font-medium text-primary"
        >
          {signup ? "Ya tengo cuenta: ingresar" : "¿No tenés cuenta? Creala"}
        </button>
      </div>
    </div>
  );
}
