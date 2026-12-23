export const REST_ALERT_KEY = "hybridos:rest-alerts";

let armed = false;

function call(method: "POST" | "DELETE", body?: object) {
  // Without signal there is no alert, and the timer on screen keeps working.
  void fetch("/api/strength/rest", { method, keepalive: true, headers: { "content-type": "application/json" }, body: body ? JSON.stringify(body) : undefined }).catch(() => undefined);
}

/** Asks for an alert on the locked phone. Only on devices where it was turned on. */
export function armRestAlert(seconds: number) {
  if (localStorage.getItem(REST_ALERT_KEY) !== "on") return;
  armed = true;
  call("POST", { seconds: Math.round(seconds) });
}

export function cancelRestAlert() {
  if (!armed) return;
  armed = false;
  call("DELETE");
}
