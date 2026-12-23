export type SendResult = "ok" | "invalid" | "error" | "offline";
export type FlushResult = { status: "saved" | "invalid" | "error" | "offline"; invalidKeys: string[] };

/**
 * Keeps the latest unsaved payload per key and sends one batch at a time, so an
 * older request can neither discard nor overtake an edit made while it was in flight.
 */
export class SaveQueue<Payload extends object> {
  private pending = new Map<string, Payload>();
  private inFlight: Promise<FlushResult> | null = null;

  constructor(private readonly send: (payload: Payload) => Promise<SendResult>) {}

  get size() {
    return this.pending.size;
  }

  set(key: string, payload: Payload) {
    this.pending.set(key, payload);
  }

  /** Resolves once everything queued, including edits made meanwhile, was saved or rejected. */
  flush(): Promise<FlushResult> {
    this.inFlight ??= this.drain();
    return this.inFlight;
  }

  private async drain(): Promise<FlushResult> {
    const failed = new Map<string, { payload: Payload; reason: Exclude<SendResult, "ok"> }>();
    // Yield first so `inFlight` is assigned before it can be cleared below.
    await Promise.resolve();
    while (true) {
      const batch = [...this.pending].filter(([key, payload]) => failed.get(key)?.payload !== payload);
      if (!batch.length) break;
      await Promise.all(batch.map(async ([key, payload]) => {
        const result = await this.send(payload).catch(() => "offline" as const);
        if (result !== "ok") failed.set(key, { payload, reason: result });
        else {
          failed.delete(key);
          if (this.pending.get(key) === payload) this.pending.delete(key);
        }
      }));
    }
    // Cleared in the same tick as the last check: later edits start a new flush.
    this.inFlight = null;
    const reasons = [...failed.values()].map((item) => item.reason);
    const status = reasons.includes("offline") ? "offline" : reasons.includes("error") ? "error" : reasons.includes("invalid") ? "invalid" : "saved";
    return { status, invalidKeys: [...failed].filter(([, item]) => item.reason === "invalid").map(([key]) => key) };
  }
}
