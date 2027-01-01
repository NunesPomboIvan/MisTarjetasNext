"use client";

import { useEffect, useState, useTransition } from "react";
import { toast } from "sonner";
import { Bell, BellOff, Loader2, Send } from "lucide-react";
import { Button } from "@/components/ui/button";
import { deletePushSubscription, savePushSubscription, sendTestPush } from "@/actions/push";

type Status = "loading" | "install" | "unsupported" | "blocked" | "off" | "on";

function toBytes(base64Url: string): Uint8Array<ArrayBuffer> {
  const base64 = base64Url.replace(/-/g, "+").replace(/_/g, "/");
  const raw = atob(base64.padEnd(Math.ceil(base64.length / 4) * 4, "="));
  return Uint8Array.from(raw, (c) => c.charCodeAt(0));
}

/** La suscripción de este dispositivo, o null. */
async function currentSubscription() {
  const registration = await navigator.serviceWorker.getRegistration();
  return (await registration?.pushManager.getSubscription()) ?? null;
}

async function readStatus(): Promise<Status> {
  if (!("serviceWorker" in navigator && "PushManager" in window && "Notification" in window)) {
    // En iPhone las notificaciones existen sólo con la app instalada.
    const ios = /iPad|iPhone|iPod/.test(navigator.userAgent);
    return ios && !window.matchMedia("(display-mode: standalone)").matches ? "install" : "unsupported";
  }
  if (Notification.permission === "denied") return "blocked";
  return (await currentSubscription()) ? "on" : "off";
}

const HELP: Record<Exclude<Status, "loading">, string> = {
  install:
    "En iPhone hace falta instalar la app: en Safari tocá Compartir → Agregar a inicio, abrila desde ahí y volvé a esta pantalla.",
  unsupported: "Este navegador no recibe notificaciones.",
  blocked: "Las notificaciones están bloqueadas. Habilitalas para esta app en los ajustes del celular.",
  off: "Te llega una notificación a la mañana el día que vence algo sin pagar, aunque la app esté cerrada.",
  on: "Activadas en este dispositivo. Te avisa a la mañana el día que vence algo sin pagar.",
};

/** Cuenta → Ajustes: notificación en el celular cuando hoy vence algo. */
export function NotificationsSection({ publicKey }: { publicKey: string | null }) {
  const [status, setStatus] = useState<Status>("loading");
  const [isPending, startTransition] = useTransition();

  useEffect(() => {
    readStatus().then(setStatus, () => setStatus("unsupported"));
  }, []);

  function enable() {
    if (!publicKey) return;
    startTransition(async () => {
      try {
        // Primero el permiso: en iPhone tiene que salir directo del toque.
        const permission = await Notification.requestPermission();
        if (permission !== "granted") {
          setStatus(permission === "denied" ? "blocked" : "off");
          return;
        }
        const registration = await navigator.serviceWorker.getRegistration();
        if (!registration) {
          toast.error("La app todavía se está instalando. Cerrala, abrila y probá de nuevo");
          return;
        }
        const subscription = await registration.pushManager.subscribe({
          userVisibleOnly: true,
          applicationServerKey: toBytes(publicKey),
        });
        const res = await savePushSubscription(subscription.toJSON());
        if (!res.success) {
          await subscription.unsubscribe();
          toast.error(res.error);
          return;
        }
        setStatus("on");
        toast.success("Notificaciones activadas");
      } catch {
        toast.error("No se pudieron activar las notificaciones");
      }
    });
  }

  function disable() {
    startTransition(async () => {
      try {
        const subscription = await currentSubscription();
        if (subscription) {
          const { endpoint } = subscription;
          await subscription.unsubscribe();
          await deletePushSubscription(endpoint);
        }
        setStatus("off");
      } catch {
        toast.error("No se pudieron desactivar");
      }
    });
  }

  function test() {
    startTransition(async () => {
      try {
        const subscription = await currentSubscription();
        if (!subscription) return setStatus("off");
        const res = await sendTestPush(subscription.endpoint);
        if (res.success) toast.success("Prueba enviada");
        else toast.error(res.error);
      } catch {
        toast.error("No se pudo mandar la prueba");
      }
    });
  }

  return (
    <section className="space-y-3 rounded-[20px] border border-border bg-card p-4">
      <div>
        <h2 className="font-semibold">Avisos de vencimientos</h2>
        <p className="text-xs text-muted-foreground">
          {!publicKey
            ? "Falta configurar las notificaciones en el servidor."
            : status === "loading"
              ? "Revisando este dispositivo…"
              : HELP[status]}
        </p>
      </div>
      {publicKey && status === "off" && (
        <Button size="sm" className="w-full" onClick={enable} disabled={isPending}>
          {isPending ? <Loader2 className="mr-2 h-4 w-4 animate-spin" /> : <Bell className="mr-2 h-4 w-4" />}
          Activar en este dispositivo
        </Button>
      )}
      {publicKey && status === "on" && (
        <div className="flex gap-2">
          <Button variant="outline" size="sm" className="flex-1" onClick={test} disabled={isPending}>
            <Send className="mr-2 h-4 w-4" />
            Enviar prueba
          </Button>
          <Button variant="outline" size="sm" className="flex-1" onClick={disable} disabled={isPending}>
            <BellOff className="mr-2 h-4 w-4" />
            Desactivar
          </Button>
        </div>
      )}
    </section>
  );
}
