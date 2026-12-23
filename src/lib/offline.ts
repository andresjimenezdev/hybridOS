function send(message: { type: "keep"; paths: string[] } | { type: "clear" }) {
  if (!("serviceWorker" in navigator) || process.env.NODE_ENV !== "production") return;
  void navigator.serviceWorker.ready.then((registration) => registration.active?.postMessage(message));
}

/** Moving inside the app never downloads a whole page, so the ones needed without signal are asked for. */
export function keepPages(paths: string[]) {
  send({ type: "keep", paths });
}

export function forgetPages() {
  send({ type: "clear" });
}
