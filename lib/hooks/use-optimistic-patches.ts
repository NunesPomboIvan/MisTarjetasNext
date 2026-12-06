"use client";

import { useCallback, useEffect, useMemo, useRef, useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { toast } from "sonner";

type ActionResult = { success: boolean; error?: string };

interface Entry<T, P> {
  id: number;
  patch: P;
  /** Datos del servidor cuando la acción terminó bien; null = en curso. */
  confirmedOn: T | null;
}

/**
 * Cambios optimistas sobre datos que vienen del servidor (props de un Server
 * Component).
 *
 * `mutate(patch, action)` aplica el patch al instante, corre la server action
 * y, si sale bien, pide un router.refresh() en una transición (no bloquea la
 * UI). El patch se descarta recién cuando llegan datos nuevos del servidor
 * después de confirmarse, así no se ve el valor viejo entre medio. Si la
 * acción falla, se revierte y se muestra el error.
 *
 * No usa useOptimistic a propósito: ese estado vuelve al valor de las props
 * apenas termina la transición, que puede ser antes de que llegue el refresh.
 *
 * `server` tiene que ser estable mientras no cambien los datos (useMemo).
 */
export function useOptimisticPatches<T, P>(server: T, apply: (data: T, patches: P[]) => T) {
  const router = useRouter();
  const [, startTransition] = useTransition();
  const [entries, setEntries] = useState<Entry<T, P>[]>([]);
  const serverRef = useRef(server);
  const seq = useRef(0);

  useEffect(() => {
    serverRef.current = server;
  }, [server]);

  const data = useMemo(() => {
    const live = entries.filter((e) => e.confirmedOn === null || e.confirmedOn === server);
    return live.length ? apply(server, live.map((e) => e.patch)) : server;
  }, [entries, server, apply]);

  const mutate = useCallback(
    (patch: P, action: () => Promise<ActionResult>) => {
      const id = ++seq.current;
      setEntries((es) => [...es, { id, patch, confirmedOn: null }]);

      void (async () => {
        let r: ActionResult;
        try {
          r = await action();
        } catch {
          r = { success: false, error: "No se pudo guardar. Revisá la conexión." };
        }
        if (!r.success) {
          setEntries((es) => es.filter((e) => e.id !== id));
          toast.error(r.error ?? "No se pudo guardar");
          return;
        }
        const current = serverRef.current;
        setEntries((es) =>
          es
            // De paso se limpian los ya reemplazados por datos nuevos.
            .filter((e) => e.confirmedOn === null || e.confirmedOn === current)
            .map((e) => (e.id === id ? { ...e, confirmedOn: current } : e))
        );
        startTransition(() => router.refresh());
      })();
    },
    [router]
  );

  return [data, mutate] as const;
}
