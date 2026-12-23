"use client";

import Link from "next/link";
import { useCallback, useEffect, useMemo, useRef, useState, useTransition, type ReactNode } from "react";
import { useRouter } from "next/navigation";
import { cancelStrengthSession, finishStrengthSession } from "@/app/(app)/entrenar/actions";
import { Badge, Icon } from "@/components/icon";
import { MuscleFigure } from "@/components/muscle-figure";
import { formatNumber, suggestedSet, weightStep } from "@/lib/training";
import { SaveQueue, type FlushResult, type SendResult } from "@/lib/save-queue";

export type WorkoutSet = { id: string; set_number: number; weight_kg: number | null; reps: number | null; duration_seconds: number | null; rir: number | null; completed: boolean };
export type WorkoutExercise = {
  id: string; exercise_id: string; name: string; muscle: string; equipment: string | null; position: number; target_sets: number | null;
  target_reps_min: number | null; target_reps_max: number | null; target_rir: number | null;
  target_duration_min_seconds: number | null; target_duration_max_seconds: number | null;
  target_rir_min: number | null; target_rir_max: number | null;
  rest_seconds: number | null; feeling: number | null; has_pain: boolean; notes: string | null;
  completed: boolean; sets: WorkoutSet[]; previous: Array<Omit<WorkoutSet, "id" | "rir">>; increase: number | null;
};

type SavePayload = Record<string, string | number | boolean | null>;
type SaveState = FlushResult["status"] | "saving";

const SAVE_TIMEOUT_MS = 15_000;
const SAVE_RETRY_MS = 8_000;
const saveLabels: Record<SaveState, string> = {
  saved: "Guardado",
  saving: "Guardando…",
  offline: "Sin conexión · guardado en el móvil",
  error: "Error al guardar · guardado en el móvil",
  invalid: "Hay un valor no válido",
};

async function sendSave(payload: SavePayload): Promise<SendResult> {
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), SAVE_TIMEOUT_MS);
  try {
    const response = await fetch("/api/strength/autosave", { method: "PATCH", headers: { "content-type": "application/json" }, body: JSON.stringify(payload), signal: controller.signal });
    if (response.ok) return "ok";
    return response.status === 400 ? "invalid" : "error";
  } catch {
    return "offline";
  } finally {
    clearTimeout(timeout);
  }
}

const rirOptions = [0, 1, 2, 3, 4, 5];

function exerciseIsDone(exercise: WorkoutExercise) {
  return exercise.completed || (exercise.sets.length > 0 && exercise.sets.every((set) => set.completed));
}

function currentTime() {
  return Date.now();
}

function targetText(exercise: WorkoutExercise) {
  const range = (min: number | null, max: number | null) => max !== null && max !== min ? `${formatNumber(min)}–${formatNumber(max)}` : formatNumber(min);
  const amount = exercise.target_duration_min_seconds !== null ? `${range(exercise.target_duration_min_seconds, exercise.target_duration_max_seconds)} s` : range(exercise.target_reps_min, exercise.target_reps_max);
  const rir = exercise.target_rir_min !== null ? range(exercise.target_rir_min, exercise.target_rir_max) : exercise.target_rir !== null ? formatNumber(exercise.target_rir) : null;
  return `${exercise.target_sets ?? exercise.sets.length} × ${amount}${rir ? ` · RIR ${rir}` : ""}`;
}

function previousText(sets: WorkoutExercise["previous"]) {
  if (sets.some((set) => set.duration_seconds !== null)) return `${sets.map((set) => set.duration_seconds ?? "—").join(", ")} s`;
  const weights = new Set(sets.map((set) => set.weight_kg));
  if (weights.size > 1) return sets.map((set) => `${formatNumber(set.weight_kg)}×${set.reps ?? "—"}`).join(", ");
  const reps = sets.map((set) => set.reps ?? "—").join(", ");
  return sets[0].weight_kg === null ? `${reps} reps` : `${formatNumber(sets[0].weight_kg)} kg · ${reps}`;
}

function Stepper({ label, unit, value, step, decimal, onChange }: { label: string; unit: string; value: number | null; step: number; decimal?: boolean; onChange: (value: number | null) => void }) {
  const [draft, setDraft] = useState<string | null>(null);
  const text = draft ?? (value === null ? "" : String(value).replace(".", ","));
  const change = (delta: number) => { setDraft(null); onChange(Math.max(0, Math.round(((value ?? 0) + delta) * 100) / 100)); };
  const button = "grid h-15 w-15 shrink-0 place-items-center rounded-[1.25rem] bg-[var(--raised)] active:bg-[#5a5a5a]";
  return (
    <div className="flex items-center justify-between">
      <button aria-label={`Bajar ${label}`} className={button} onClick={() => change(-step)} type="button"><Icon name="minus" size={24} /></button>
      <label className="flex min-w-0 items-baseline justify-center gap-1.5">
        <input aria-label={label} className="min-w-0 rounded-xl bg-transparent text-center !text-[2.75rem] font-medium leading-[3.25rem] tabular-nums outline-none focus:bg-[var(--raised)]" inputMode={decimal ? "decimal" : "numeric"} onBlur={() => setDraft(null)}
          onChange={(event) => {
            const typed = event.target.value.replace(decimal ? /[^\d.,]/g : /\D/g, "");
            const parsed = Number(typed.replace(",", "."));
            setDraft(typed);
            if (!Number.isNaN(parsed)) onChange(typed === "" ? null : parsed);
          }}
          onFocus={(event) => event.target.select()} placeholder="—" style={{ width: `${Math.max(1, text.length) + 0.6}ch` }} type="text" value={text} />
        <span className="text-[1.0625rem] text-[#b8b8b8]">{unit}</span>
      </label>
      <button aria-label={`Subir ${label}`} className={button} onClick={() => change(step)} type="button"><Icon name="plus" size={24} /></button>
    </div>
  );
}

export function WorkoutClient({ sessionId, sessionName, initialExercises, notice }: { sessionId: string; sessionName: string; initialExercises: WorkoutExercise[]; notice?: ReactNode }) {
  const router = useRouter();
  const storageKey = `hybridos:strength:${sessionId}`;
  const restStorageKey = `${storageKey}:rest-ends-at`;
  const [exercises, setExercises] = useState(initialExercises);
  const [activeIndex, setActiveIndex] = useState(() => Math.max(0, initialExercises.findIndex((item) => !exerciseIsDone(item))));
  const [saveState, setSaveState] = useState<SaveState>("saved");
  const [invalidKeys, setInvalidKeys] = useState<string[]>([]);
  const [finishError, setFinishError] = useState<string | null>(null);
  const [selectedSetId, setSelectedSetId] = useState<string | null>(null);
  const [showList, setShowList] = useState(false);
  const [restTotal, setRestTotal] = useState(0);
  const [showCompletion, setShowCompletion] = useState(false);
  const [showCancelConfirm, setShowCancelConfirm] = useState(false);
  const [cancelError, setCancelError] = useState<string | null>(null);
  const [restRemaining, setRestRemaining] = useState(0);
  const [restEndsAt, setRestEndsAt] = useState<number | null>(null);
  const [finishing, startTransition] = useTransition();
  const [cancelling, startCancelling] = useTransition();
  const finishRequested = useRef(false);
  const queue = useRef(new SaveQueue<SavePayload>(sendSave));
  const loadedExercises = useRef(initialExercises);
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);

  const flush = useCallback(async (): Promise<FlushResult> => {
    if (!navigator.onLine) { setSaveState("offline"); return { status: "offline", invalidKeys: [] }; }
    if (queue.current.size) setSaveState("saving");
    const result = await queue.current.flush();
    // An edit made after this flush ended has its own save scheduled.
    if (result.status !== "saved" || !queue.current.size) setSaveState(result.status);
    setInvalidKeys(result.invalidKeys);
    if (!queue.current.size) localStorage.removeItem(storageKey);
    return result;
  }, [storageKey]);

  const scheduleSave = useCallback((key: string, payload: SavePayload) => {
    queue.current.set(key, payload);
    setSaveState(navigator.onLine ? "saving" : "offline");
    if (timer.current) clearTimeout(timer.current);
    timer.current = setTimeout(() => { void flush(); }, 650);
  }, [flush]);

  useEffect(() => {
    const draft = localStorage.getItem(storageKey);
    if (draft) {
      try {
        // A draft only owns what the user typed; targets and history come from the server.
        const drafts = new Map((JSON.parse(draft) as WorkoutExercise[]).map((exercise) => [exercise.id, exercise]));
        const parsed = loadedExercises.current.map((exercise) => {
          const { feeling, has_pain, notes, completed, sets } = drafts.get(exercise.id) ?? exercise;
          return { ...exercise, feeling, has_pain, notes, completed, sets };
        });
        parsed.forEach((exercise) => {
          queue.current.set(`exercise:${exercise.id}`, { entity: "exercise", id: exercise.id, feeling: exercise.feeling, has_pain: exercise.has_pain, notes: exercise.notes, completed: exercise.completed });
          exercise.sets.forEach((set) => queue.current.set(`set:${set.id}`, { entity: "set", id: set.id, weight_kg: set.weight_kg, reps: set.reps, duration_seconds: set.duration_seconds, rir: set.rir, completed: set.completed }));
        });
        const frame = requestAnimationFrame(() => {
          setExercises(parsed);
          setActiveIndex(Math.max(0, parsed.findIndex((item) => !exerciseIsDone(item))));
          void flush();
        });
        return () => cancelAnimationFrame(frame);
      } catch {
        localStorage.removeItem(storageKey);
      }
    }
  }, [flush, storageKey]);

  useEffect(() => {
    // Only unsaved edits are a draft: storing what the server sent would later
    // overwrite newer data, or replace a draft that is still being restored.
    if (exercises === loadedExercises.current || !queue.current.size) return;
    localStorage.setItem(storageKey, JSON.stringify(exercises));
  }, [exercises, storageKey]);

  useEffect(() => {
    const handleOnline = () => { void flush(); };
    window.addEventListener("online", handleOnline);
    return () => { window.removeEventListener("online", handleOnline); if (timer.current) clearTimeout(timer.current); };
  }, [flush]);

  useEffect(() => {
    if (saveState !== "offline" && saveState !== "error") return;
    const interval = window.setInterval(() => { void flush(); }, SAVE_RETRY_MS);
    return () => window.clearInterval(interval);
  }, [flush, saveState]);

  useEffect(() => {
    const storedEnd = Number(localStorage.getItem(restStorageKey));
    if (!Number.isFinite(storedEnd) || storedEnd <= Date.now()) {
      localStorage.removeItem(restStorageKey);
      return;
    }
    const frame = requestAnimationFrame(() => {
      setRestEndsAt(storedEnd);
      setRestRemaining(Math.max(0, Math.ceil((storedEnd - Date.now()) / 1000)));
    });
    return () => cancelAnimationFrame(frame);
  }, [restStorageKey]);

  useEffect(() => {
    if (!restEndsAt) return;
    const synchronizeRest = () => {
      const remaining = Math.max(0, Math.ceil((restEndsAt - Date.now()) / 1000));
      setRestRemaining(remaining);
      if (remaining === 0) {
        setRestEndsAt(null);
        localStorage.removeItem(restStorageKey);
      }
    };
    synchronizeRest();
    const interval = window.setInterval(synchronizeRest, 1000);
    window.addEventListener("focus", synchronizeRest);
    window.addEventListener("pageshow", synchronizeRest);
    document.addEventListener("visibilitychange", synchronizeRest);
    return () => {
      window.clearInterval(interval);
      window.removeEventListener("focus", synchronizeRest);
      window.removeEventListener("pageshow", synchronizeRest);
      document.removeEventListener("visibilitychange", synchronizeRest);
    };
  }, [restEndsAt, restStorageKey]);

  useEffect(() => {
    if (!showList) return;
    const close = (event: KeyboardEvent) => { if (event.key === "Escape") setShowList(false); };
    window.addEventListener("keydown", close);
    return () => window.removeEventListener("keydown", close);
  }, [showList]);

  const current = exercises[activeIndex];
  const completedExerciseCount = useMemo(() => exercises.filter(exerciseIsDone).length, [exercises]);
  if (!current) return <p>No hay ejercicios en esta sesión.</p>;

  function invalidMessage(keys: string[]) {
    const names = exercises.filter((exercise) => keys.includes(`exercise:${exercise.id}`) || exercise.sets.some((set) => keys.includes(`set:${set.id}`))).map((exercise) => exercise.name);
    return `Revisa ${names.join(", ") || "los datos"}: hay un valor fuera de rango y no se ha guardado. Sensaciones va de 1 a 10, el peso de 0 a 1000 kg y los segundos de 1 a 3600.`;
  }

  function updateSet(setId: string, changes: Partial<WorkoutSet>) {
    const existing = current.sets.find((set) => set.id === setId);
    if (!existing) return;
    const updated = { ...existing, ...changes };
    setExercises((items) => items.map((exercise, index) => index !== activeIndex ? exercise : {
      ...exercise,
      sets: exercise.sets.map((set) => set.id === setId ? updated : set),
    }));
    scheduleSave(`set:${setId}`, { entity: "set", id: updated.id, weight_kg: updated.weight_kg, reps: updated.reps, duration_seconds: updated.duration_seconds, rir: updated.rir, completed: updated.completed });
    if (changes.completed === true && !existing.completed && current.rest_seconds) startRest(current.rest_seconds);
  }

  function startRest(seconds = current.rest_seconds ?? 0) {
    if (seconds <= 0) return;
    const endsAt = currentTime() + seconds * 1000;
    setRestEndsAt(endsAt);
    setRestRemaining(seconds);
    setRestTotal(seconds);
    localStorage.setItem(restStorageKey, String(endsAt));
  }

  function addRestTime(seconds: number) {
    const now = currentTime();
    const endsAt = Math.max(restEndsAt ?? now, now) + seconds * 1000;
    setRestEndsAt(endsAt);
    setRestRemaining(Math.max(0, Math.ceil((endsAt - now) / 1000)));
    setRestTotal((total) => Math.max(total, Math.ceil((endsAt - now) / 1000)));
    localStorage.setItem(restStorageKey, String(endsAt));
  }

  function stopRest() {
    setRestEndsAt(null);
    setRestRemaining(0);
    localStorage.removeItem(restStorageKey);
  }

  function updateExercise(changes: Partial<WorkoutExercise>) {
    const updated = { ...current, ...changes };
    setExercises((items) => items.map((item, index) => index === activeIndex ? updated : item));
    scheduleSave(`exercise:${current.id}`, { entity: "exercise", id: current.id, feeling: updated.feeling, has_pain: updated.has_pain, notes: updated.notes, completed: updated.completed });
  }

  const timed = current.target_duration_min_seconds !== null;
  const pendingSet = current.sets.find((set) => !set.completed);
  const activeSet = current.sets.find((set) => set.id === selectedSetId) ?? pendingSet;
  const nextIndex = [...exercises.keys()].map((offset) => (activeIndex + 1 + offset) % exercises.length).find((index) => index !== activeIndex && !exerciseIsDone(exercises[index]));
  const pendingSets = exercises.reduce((sum, exercise) => sum + exercise.sets.filter((set) => !set.completed).length, 0);

  /** What a set shows: its own values, or a proposal that is only stored once accepted. */
  function shown(set: WorkoutSet) {
    if (set.completed) return set;
    const doneToday = current.sets.filter((item) => item.completed && item.set_number < set.set_number).at(-1);
    const proposal = doneToday ? { weight: doneToday.weight_kg, reps: doneToday.reps }
      : suggestedSet({ previous: current.previous, index: set.set_number - 1, increase: current.increase, repsMin: current.target_reps_min });
    const previousSeconds = (current.previous[set.set_number - 1] ?? current.previous.at(-1))?.duration_seconds;
    return {
      ...set, weight_kg: set.weight_kg ?? proposal.weight,
      reps: timed ? set.reps : set.reps ?? proposal.reps,
      duration_seconds: timed ? set.duration_seconds ?? doneToday?.duration_seconds ?? previousSeconds ?? current.target_duration_min_seconds : set.duration_seconds,
      rir: set.rir ?? current.target_rir_min ?? current.target_rir,
    };
  }

  function completeSet(set: WorkoutSet) {
    const { weight_kg, reps, duration_seconds, rir } = shown(set);
    updateSet(set.id, { weight_kg, reps, duration_seconds, rir, completed: true });
    setSelectedSetId(null);
  }

  function goTo(index: number) {
    if (current.sets.length && current.sets.every((set) => set.completed) && !current.completed) updateExercise({ completed: true });
    setActiveIndex(index);
    setSelectedSetId(null);
    setShowList(false);
    window.scrollTo({ top: 0 });
  }

  async function finish() {
    if (finishRequested.current) return;
    finishRequested.current = true;
    setFinishError(null);
    setShowList(false);
    stopRest();
    if (exerciseIsDone(current)) updateExercise({ completed: true });
    const { status } = await flush();
    if (status !== "saved") {
      finishRequested.current = false;
      if (status !== "invalid") setFinishError("No se han podido guardar todos los cambios. Comprueba la conexión y vuelve a intentarlo.");
      return;
    }
    startTransition(async () => {
      try {
        await finishStrengthSession(sessionId);
        localStorage.removeItem(storageKey);
        localStorage.removeItem(restStorageKey);
        setShowCompletion(true);
        await new Promise((resolve) => window.setTimeout(resolve, 1600));
        router.replace("/hoy");
        router.refresh();
      } catch {
        finishRequested.current = false;
        setFinishError("No se ha podido terminar el entrenamiento. Tus series siguen guardadas; vuelve a intentarlo.");
      }
    });
  }

  function cancel() {
    setCancelError(null);
    startCancelling(async () => {
      try {
        await cancelStrengthSession(sessionId);
        localStorage.removeItem(storageKey);
        localStorage.removeItem(restStorageKey);
        router.replace("/hoy");
        router.refresh();
      } catch {
        setCancelError("No se ha podido cancelar el entrenamiento. La sesión sigue intacta; vuelve a intentarlo.");
        setShowCancelConfirm(false);
      }
    });
  }

  const values = activeSet ? shown(activeSet) : null;
  const rirChoices = values?.rir != null && !rirOptions.includes(values.rir) ? [...rirOptions, values.rir].sort((a, b) => a - b) : rirOptions;
  const setText = (set: WorkoutSet) => timed ? `${set.duration_seconds ?? "—"} s${set.weight_kg ? ` · ${formatNumber(set.weight_kg)} kg` : ""}` : `${set.weight_kg === null ? "" : `${formatNumber(set.weight_kg)} kg × `}${set.reps ?? "—"}${set.weight_kg === null ? " reps" : ""}`;
  const finishDisabled = finishing || saveState === "offline";
  const alerts = [invalidKeys.length ? invalidMessage(invalidKeys) : null, finishError, cancelError].filter((message) => message !== null);

  return (
    <main className="-mt-6 pb-32">
      {showCompletion ? <div className="completion-overlay" role="status"><div className="completion-mark" aria-hidden="true">✓</div><p className="mt-12 text-2xl font-medium">Entreno completado</p></div> : null}

      {showList ? (
        <div aria-labelledby="workout-list-title" aria-modal="true" className="fixed inset-0 z-[60] flex flex-col justify-end bg-black/60" onClick={(event) => { if (event.target === event.currentTarget) setShowList(false); }} role="dialog">
          <div className="mx-auto max-h-[88dvh] w-full max-w-2xl overflow-y-auto rounded-t-[2.25rem] bg-[var(--background)] px-6 pb-[calc(env(safe-area-inset-bottom)+1.25rem)] pt-5">
            <div className="mb-4 flex items-center justify-between"><div><h2 className="page-title" id="workout-list-title">{sessionName}</h2><p className="mt-1 text-[0.9375rem] text-[var(--muted)]">{completedExerciseCount} de {exercises.length} ejercicios</p></div><button aria-label="Cerrar" autoFocus className="icon-button" onClick={() => setShowList(false)} type="button"><Icon name="close" size={20} /></button></div>
            <ol className="space-y-2">
              {exercises.map((exercise, index) => {
                const active = index === activeIndex;
                return <li key={exercise.id}><button aria-current={active ? "step" : undefined} className={`row-pill w-full text-left ${active ? "border-white bg-white text-black" : ""}`} onClick={() => goTo(index)} type="button"><span className="min-w-0">{exercise.name}</span><span className={`ml-auto shrink-0 text-sm ${active ? "text-[#555]" : "text-[var(--muted)]"}`}>{exercise.sets.filter((set) => set.completed).length} de {exercise.sets.length}</span>{exerciseIsDone(exercise) ? <Badge name="check" size={24} /> : null}</button></li>;
              })}
            </ol>
            <button className="primary-button mt-6 w-full" disabled={finishDisabled} onClick={() => void finish()} type="button">Terminar entreno</button>
            {pendingSets ? <p className="mt-2 text-center text-sm text-[var(--muted)]">{pendingSets === 1 ? "Queda 1 serie" : `Quedan ${pendingSets} series`} sin completar</p> : null}
            <button className="mt-2 min-h-12 w-full text-[var(--danger)]" disabled={finishing || cancelling} onClick={() => { setShowList(false); setShowCancelConfirm(true); }} type="button">Cancelar entreno</button>
          </div>
        </div>
      ) : null}

      {showCancelConfirm ? <div aria-labelledby="cancel-workout-title" aria-modal="true" className="fixed inset-0 z-[70] grid place-items-end bg-black/60 p-4 pb-[max(1rem,env(safe-area-inset-bottom))] sm:place-items-center" role="dialog"><div className="card w-full max-w-md p-6"><h2 className="page-title" id="cancel-workout-title">¿Cancelar entreno?</h2><p className="mt-2 leading-6 text-[#b8b8b8]">Se descartarán las series de esta sesión. Si formaba parte de tu planificación, volverá a aparecer como pendiente.</p><div className="mt-6 grid gap-2"><button autoFocus className="primary-button" disabled={cancelling} onClick={() => setShowCancelConfirm(false)} type="button">Seguir entrenando</button><button className="secondary-button text-[var(--danger)]" disabled={cancelling} onClick={cancel} type="button">{cancelling ? "Cancelando…" : "Sí, cancelar sesión"}</button></div></div></div> : null}

      <header className="topbar full-bleed mb-6">
        <div className="mx-auto max-w-2xl">
          <div className="flex items-center justify-between gap-3">
            <Link aria-label="Salir sin terminar" className="grid h-12 w-12 shrink-0 place-items-center rounded-2xl bg-[#2a2a2a] text-[#c4c4c4]" href="/hoy"><Icon name="close" /></Link>
            <div className="min-w-0 text-center"><p className="truncate text-[0.9375rem] text-[#b8b8b8]">{sessionName}</p><p className={`text-[0.8125rem] leading-4 ${saveState === "saved" ? "text-[var(--success)]" : saveState === "saving" ? "text-[var(--muted)]" : "text-[var(--warning)]"}`} role="status">{saveLabels[saveState]}</p></div>
            <button aria-label="Ver todos los ejercicios" className="grid h-12 w-12 shrink-0 place-items-center rounded-2xl bg-[#2a2a2a] text-[#c4c4c4]" onClick={() => setShowList(true)} type="button"><Icon name="list" /></button>
          </div>
          <div aria-label={`Ejercicio ${activeIndex + 1} de ${exercises.length}`} className="mt-3 flex gap-1.5" role="img">{exercises.map((exercise, index) => <span className={`h-1 flex-1 rounded-full ${index === activeIndex ? "bg-white" : exerciseIsDone(exercise) ? "bg-[var(--success)]" : "bg-[#3a3a3a]"}`} key={exercise.id} />)}</div>
        </div>
      </header>

      {notice}
      {alerts.map((message) => <p className="card mb-4 p-4 text-[0.9375rem] leading-6 text-[var(--warning)]" key={message} role="alert">{message}</p>)}

      <div className="flex items-center gap-3.5"><div className="min-w-0 flex-1"><h1 className="page-title">{current.name}</h1><p className="mt-1.5 text-[0.9375rem] text-[var(--muted)]">{targetText(current)}</p></div><MuscleFigure muscle={current.muscle} size={76} /></div>
      <p className="mt-3 flex items-center justify-between gap-3 text-[0.9375rem] text-[#c8c8c8]"><span>{current.previous.length ? `Última vez ${previousText(current.previous)}` : "Primera vez que lo registras"}</span>{current.increase ? <span className="flex shrink-0 items-center gap-1.5 text-[var(--success)]"><Badge name="up" /><span className="sr-only">Hoy sube </span>{formatNumber(current.increase)} kg</span> : null}</p>

      <ol className="mt-4 space-y-2">
        {current.sets.map((set) => set.id === activeSet?.id && values ? (
          <li className="rounded-[1.75rem] bg-[var(--surface)] p-4" key={set.id}>
            <p className="mb-3 text-center text-[0.9375rem] text-[#b8b8b8]">Serie {set.set_number} de {current.sets.length}</p>
            <div className="space-y-3">
              <Stepper decimal key={`${set.id}-weight`} label="Peso" onChange={(weight_kg) => updateSet(set.id, { weight_kg })} step={weightStep(current.equipment)} unit="kg" value={values.weight_kg} />
              {timed ? <Stepper key={`${set.id}-seconds`} label="Segundos" onChange={(duration_seconds) => updateSet(set.id, { duration_seconds })} step={5} unit="s" value={values.duration_seconds} />
                : <Stepper key={`${set.id}-reps`} label="Repeticiones" onChange={(reps) => updateSet(set.id, { reps })} step={1} unit="reps" value={values.reps} />}
              <div aria-label="Repeticiones en reserva" className="flex items-center gap-1.5" role="group"><span className="mr-auto text-[0.9375rem] text-[#b8b8b8]">RIR</span>{rirChoices.map((value) => <button aria-label={`RIR ${formatNumber(value)}`} aria-pressed={values.rir === value} className={`h-11 min-w-0 flex-1 rounded-[0.9375rem] sm:max-w-14 ${values.rir === value ? "bg-white text-black" : "bg-[var(--raised)]"}`} key={value} onClick={() => updateSet(set.id, { rir: value })} type="button">{formatNumber(value)}</button>)}</div>
            </div>
            {set.completed ? <button className="mt-2 min-h-11 w-full text-[0.9375rem] text-[#c8c8c8]" onClick={() => updateSet(set.id, { completed: false })} type="button">Marcar como no hecha</button> : null}
          </li>
        ) : (
          <li key={set.id}><button aria-label={`Editar serie ${set.set_number}: ${setText(shown(set))}${set.completed ? ", hecha" : ""}`} className={`row-pill w-full gap-3.5 ${set.completed ? "completed-set-row" : "text-[var(--muted)]"}`} onClick={() => setSelectedSetId(set.id)} type="button"><span className="text-[var(--muted)]">{set.set_number}</span><span>{setText(shown(set))}</span><span className="ml-auto text-sm text-[var(--muted)]">{shown(set).rir === null ? "" : `RIR ${formatNumber(shown(set).rir)}`}</span>{set.completed ? <span className="completed-set-check flex"><Badge name="check" size={24} /></span> : null}</button></li>
        ))}
      </ol>

      <details className="mt-5" key={current.id} open={current.has_pain || undefined}>
        <summary className="flex min-h-12 cursor-pointer list-none items-center justify-between text-[var(--muted)] [&::-webkit-details-marker]:hidden"><span>Sensaciones y notas</span><Icon name="chevronDown" size={20} /></summary>
        <div className="card mt-1 space-y-5 p-5">
          <label className="block text-[0.9375rem]">Sensaciones, de 1 a 10<input className="field mt-2" inputMode="numeric" max="10" min="1" onChange={(event) => updateExercise({ feeling: event.target.value === "" ? null : Number(event.target.value) })} type="number" value={current.feeling ?? ""} /></label>
          <div aria-label="Molestia" role="group"><p className="text-[0.9375rem]">¿Has notado molestias?</p><div className="mt-2 grid grid-cols-2 gap-2"><button aria-pressed={!current.has_pain} className={`secondary-button ${current.has_pain ? "" : "bg-white text-black"}`} onClick={() => updateExercise({ has_pain: false })} type="button">No</button><button aria-pressed={current.has_pain} className={`secondary-button ${current.has_pain ? "bg-[var(--danger)] text-black" : ""}`} onClick={() => updateExercise({ has_pain: true })} type="button">Sí</button></div></div>
          <label className="block text-[0.9375rem]">Notas<textarea className="field mt-2 min-h-24 resize-y" onChange={(event) => updateExercise({ notes: event.target.value })} value={current.notes ?? ""} /></label>
        </div>
      </details>

      <div className="bottom-action">
        <div className="w-full max-w-[39rem]">
          {restRemaining > 0 ? (
            <div className="relative flex h-16 items-center gap-2 overflow-hidden rounded-[1.25rem] bg-[var(--surface)] pl-5 pr-2">
              <span aria-hidden="true" className="absolute bottom-0 left-0 h-1 bg-white transition-[width] duration-1000 ease-linear" style={{ width: `${Math.min(100, (restRemaining / Math.max(restTotal, current.rest_seconds ?? 0, restRemaining)) * 100)}%` }} />
              <span className="text-[0.9375rem] text-[#b8b8b8]">Descanso</span><span className="mr-auto text-[1.625rem] font-medium tabular-nums" role="timer">{Math.floor(restRemaining / 60)}:{String(restRemaining % 60).padStart(2, "0")}</span>
              <button className="h-12 shrink-0 rounded-[0.9375rem] bg-[var(--raised)] px-3.5 text-[0.9375rem]" onClick={() => addRestTime(30)} type="button">+30 s</button><button className="h-12 shrink-0 rounded-[0.9375rem] bg-white px-3.5 text-[0.9375rem] text-black" onClick={stopRest} type="button">Seguir</button>
            </div>
          ) : activeSet && !activeSet.completed ? <button className="primary-button h-16 w-full" onClick={() => completeSet(activeSet)} type="button">Completar serie</button>
            : activeSet ? <button className="primary-button h-16 w-full" onClick={() => setSelectedSetId(null)} type="button">Listo</button>
              : nextIndex !== undefined ? <button className="primary-button h-16 w-full" onClick={() => goTo(nextIndex)} type="button"><span className="truncate">Siguiente: {exercises[nextIndex].name}</span></button>
                : <button className="primary-button h-16 w-full" disabled={finishDisabled} onClick={() => void finish()} type="button">{finishing ? "Terminando…" : "Terminar entreno"}</button>}
        </div>
      </div>
    </main>
  );
}
