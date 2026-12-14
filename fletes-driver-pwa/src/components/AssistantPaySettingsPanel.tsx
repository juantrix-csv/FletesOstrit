import { useEffect, useState, type FormEvent } from 'react';
import toast from 'react-hot-toast';
import { setAssistantJuanJobPay, setAssistantLongDistanceRate, setAssistantOtherDriverJobPay } from '../lib/api';
import { useAssistantPaySettings } from '../hooks/useAssistantPaySettings';

type FieldProps = {
  id: string;
  label: string;
  note: string;
  stored: number | null;
  fallback: string;
  percent?: boolean;
  save: (value: number | null) => Promise<unknown>;
  reload: () => Promise<unknown>;
};

function Field({ id, label, note, stored, fallback, percent = false, save, reload }: FieldProps) {
  const [draft, setDraft] = useState('');
  const [dirty, setDirty] = useState(false);
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    if (!dirty) setDraft(stored == null ? '' : String(percent ? stored * 100 : stored));
  }, [stored, percent, dirty]);

  const submit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const value = draft.trim() === '' ? null : Number(draft);
    if (value != null && (!Number.isFinite(value) || value < 0 || (percent && value > 100))) {
      toast.error('Ingresá un valor válido');
      return;
    }
    setSaving(true);
    try {
      await save(value == null ? null : percent ? value / 100 : value);
      setDirty(false);
      await reload();
      toast.success(`${label} actualizado`);
    } catch {
      toast.error(`No se pudo guardar ${label.toLowerCase()}`);
    } finally {
      setSaving(false);
    }
  };

  return (
    <form onSubmit={submit} className="grid gap-2 border-b border-slate-200 py-4 last:border-b-0 sm:grid-cols-[minmax(0,1fr)_120px_84px] sm:items-center">
      <div>
        <label htmlFor={id} className="block text-sm font-semibold text-slate-900">{label}</label>
        <p className="mt-1 text-xs text-slate-600">{note}</p>
        {stored == null && <p className="mt-1 text-xs text-amber-700">Sin configurar: {fallback}</p>}
      </div>
      <div className="relative">
        <input
          id={id}
          type="number"
          min="0"
          max={percent ? 100 : undefined}
          step={percent ? '0.01' : '0.01'}
          value={draft}
          onChange={(event) => { setDraft(event.target.value); setDirty(true); }}
          placeholder={percent ? '4.5' : '$'}
          className="min-h-11 w-full rounded border border-slate-300 bg-white px-3 pr-8 text-sm text-slate-900 focus:border-emerald-700 focus:outline-none"
        />
        <span className="pointer-events-none absolute right-3 top-3 text-sm text-slate-500">{percent ? '%' : '$'}</span>
      </div>
      <button type="submit" disabled={saving || !dirty} className="min-h-11 rounded bg-emerald-800 px-3 text-xs font-semibold text-white hover:bg-emerald-900 disabled:cursor-not-allowed disabled:opacity-50">
        {saving ? 'Guardando…' : 'Guardar'}
      </button>
    </form>
  );
}

export default function AssistantPaySettingsPanel({ classic = false }: { classic?: boolean }) {
  const query = useAssistantPaySettings();
  const settings = query.data;
  return (
    <section className={classic ? 'rounded-2xl border border-slate-200 bg-white p-4 shadow-sm' : 'v2-panel px-5 py-4'} aria-label="Parámetros de pago del asistente">
      <div className="mb-1">
        <p className="text-xs font-bold uppercase tracking-widest text-emerald-800">AGENDA</p>
        <h2 className="mt-1 text-lg font-semibold text-slate-900">Pago del asistente</h2>
        <p className="mt-1 text-xs text-slate-600">Se aplica al cálculo semanal de fletes completados. Es informativo; no registra liquidaciones ni modifica el neto.</p>
      </div>
      {query.loading && !settings ? <p className="py-4 text-sm text-slate-600">Cargando valores…</p> : !settings ? (
        <button type="button" onClick={() => void query.reload()} className="mt-4 min-h-11 rounded border border-slate-300 px-3 text-sm text-slate-700">No se pudieron cargar los valores. Reintentar</button>
      ) : (
        <div>
          <Field id="assistant-juan-pay" label="Flete de Juan" note="Importe fijo para cada flete normal de Juan." stored={settings.juanJobPay} fallback="$4.000 si factura menos de 3 h; $8.000 desde 3 h" save={setAssistantJuanJobPay} reload={query.reload} />
          <Field id="assistant-other-pay" label="Flete de otro chofer" note="Importe fijo para cada flete normal de otro conductor." stored={settings.otherDriverJobPay} fallback="$4.000 por flete" save={setAssistantOtherDriverJobPay} reload={query.reload} />
          <Field id="assistant-ld-rate" label="Larga distancia" note="Porcentaje del precio fijo por kilómetros, sin ayudantes." stored={settings.longDistanceRate} fallback="4,5%" percent save={setAssistantLongDistanceRate} reload={query.reload} />
        </div>
      )}
    </section>
  );
}
