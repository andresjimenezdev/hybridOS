"use client";

import { useEffect, useState } from "react";
import { REST_ALERT_KEY } from "@/lib/rest-alert";

type State = "loading" | "unsupported" | "off" | "on";

export function RestAlerts() {
  const [state, setState] = useState<State>("loading");
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState<string | null>(null);

  useEffect(() => {
    let current = true;
    const read = async (): Promise<State> => {
      if (!("serviceWorker" in navigator) || !("PushManager" in window) || !("Notification" in window)) return "unsupported";
      const subscription = await (await navigator.serviceWorker.ready).pushManager.getSubscription();
      return subscription && localStorage.getItem(REST_ALERT_KEY) === "on" ? "on" : "off";
    };
    void read().catch(() => "unsupported" as const).then((value) => { if (current) setState(value); });
    return () => { current = false; };
  }, []);

  async function turnOn() {
    if (await Notification.requestPermission() !== "granted") return setMessage("El móvil no permite avisos de HybridOS. Actívalos en los ajustes del teléfono, en Notificaciones.");
    const response = await fetch("/api/push");
    if (!response.ok) throw new Error("keys");
    const { publicKey } = await response.json() as { publicKey: string };
    const manager = (await navigator.serviceWorker.ready).pushManager;
    const subscription = await manager.getSubscription() ?? await manager.subscribe({ userVisibleOnly: true, applicationServerKey: publicKey });
    const saved = await fetch("/api/push", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(subscription) });
    if (!saved.ok) throw new Error("save");
    localStorage.setItem(REST_ALERT_KEY, "on");
    setState("on");
  }

  async function turnOff() {
    localStorage.removeItem(REST_ALERT_KEY);
    setState("off");
    const subscription = await (await navigator.serviceWorker.ready).pushManager.getSubscription();
    if (!subscription) return;
    await fetch("/api/push", { method: "DELETE", headers: { "content-type": "application/json" }, body: JSON.stringify({ endpoint: subscription.endpoint }) });
    await subscription.unsubscribe();
  }

  async function toggle() {
    setBusy(true);
    setMessage(null);
    try {
      await (state === "on" ? turnOff() : turnOn());
    } catch {
      setMessage("No se han podido cambiar los avisos. Comprueba la conexión y vuelve a intentarlo.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="card p-5">
      <p className="font-medium">Aviso al terminar el descanso</p>
      <p className="mt-1 text-sm leading-6 text-[var(--muted)]">{state === "unsupported" ? "Para recibir avisos en iPhone, añade HybridOS a la pantalla de inicio y ábrela desde ahí." : "Te llega aunque tengas el móvil bloqueado. Funciona con conexión y descansos de hasta 4:45."}</p>
      {state === "on" || state === "off" ? <button aria-pressed={state === "on"} className="secondary-button mt-4 w-full" disabled={busy} onClick={() => void toggle()} type="button">{busy ? "Guardando…" : state === "on" ? "Desactivar avisos" : "Activar avisos"}</button> : null}
      <p className="mt-2 text-sm text-[var(--warning)] empty:hidden" role="status">{message}</p>
    </div>
  );
}
