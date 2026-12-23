import Link from "next/link";
import { Icon } from "@/components/icon";
import { SectionHeading } from "@/components/section-heading";
import { createClient } from "@/lib/supabase/server";
import { formatNumber } from "@/lib/training";

type RecordRow = {
  exercise_id: string; name: string; muscle_group: string; best_max: number | null; best_weight: number | null; best_reps: number | null;
  best_on: string | null; top_weight: number; top_reps: number; top_on: string;
};

export default async function RecordsPage() {
  const { data, error } = await (await createClient()).rpc("exercise_records");
  if (error) throw new Error("No se pudieron cargar los récords.");
  const records = (data ?? []) as RecordRow[];
  const muscles = [...new Set(records.map((record) => record.muscle_group))].sort((a, b) => a.localeCompare(b, "es"));
  const year = new Date().getFullYear();
  const day = (value: string) => {
    const date = new Date(value);
    return new Intl.DateTimeFormat("es-ES", { day: "numeric", month: "short", year: date.getFullYear() === year ? undefined : "numeric", timeZone: "Europe/Madrid" }).format(date);
  };
  return (
    <main>
      <SectionHeading action={<Link aria-label="Volver a Progreso" className="icon-button" href="/progreso"><Icon name="close" size={20} /></Link>} eyebrow="Progreso" title="Récords" />
      {records.length ? muscles.map((muscle) => (
        <section className="mt-6" key={muscle}>
          <h2 className="mb-3 text-[1.0625rem] font-medium">{muscle}</h2>
          <ul className="space-y-2">{records.filter((record) => record.muscle_group === muscle).map((record) => (
            <li key={record.exercise_id}><Link className="card flex items-center gap-4 p-4" href={`/progreso/fuerza/${record.exercise_id}`}>
              <span className="min-w-0 flex-1"><span className="block font-medium">{record.name}</span><span className="mt-0.5 block text-sm text-[var(--muted)]">{record.best_max === null ? day(record.top_on) : `Mejor ${formatNumber(record.best_weight)} kg × ${record.best_reps} · ${day(record.best_on!)}`}</span></span>
              <span className="shrink-0 text-right"><span className="block">{formatNumber(record.top_weight)} kg × {record.top_reps}</span><span className="mt-0.5 block text-sm text-[var(--muted)]">{record.best_max === null ? "más peso" : `1RM ~${Math.round(record.best_max)} kg`}</span></span>
            </Link></li>
          ))}</ul>
        </section>
      )) : <p className="card p-5 text-[0.9375rem] text-[var(--muted)]">Aparecerán cuando completes series con peso.</p>}
    </main>
  );
}
