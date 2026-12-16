/**
 * Vista frontal de una ubicación (rama labo-organizador).
 *
 * Dibuja la estantería, el armario, la cajonera o la balda tal como se ve de
 * frente, con sus contenedores a escala. Todos pueden verla; solo los perfiles
 * de administración (permiso location.layout) pueden cambiar medidas y estructura.
 */
import { useCallback, useEffect, useMemo, useState, type FormEvent } from 'react';
import {
  api, errorMessage,
  type FrontContainer, type FrontLocation, type FrontViewData, type FrontViewInput, type FrontViewKind, type FrontViewTypes,
} from '../api';
import { BEAM, computeLayout, occupancyColor, POST, projectColor, type FrontLayout, type PlacedContainer } from './frontLayout';

const KIND_NAME: Record<FrontViewKind, string> = {
  RACK: 'Estantería', CABINET: 'Armario', DRAWERS: 'Cajonera', SHELF: 'Balda o posición',
};

export function FrontView({ locationId }: { locationId: string }) {
  const [data, setData] = useState<FrontViewData | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [editing, setEditing] = useState(false);
  const [types, setTypes] = useState(false);

  const load = useCallback(async () => {
    setError(null);
    try {
      setData(await api.frontView(locationId));
    } catch (e) {
      setError(errorMessage(e));
    }
  }, [locationId]);
  useEffect(() => {
    setEditing(false);
    setNotice(null);
    void load();
  }, [load]);

  const layout = useMemo(() => (data ? computeLayout(data) : null), [data]);

  if (error) return <p className="alert alert-error">{error}</p>;
  if (!data) return <p className="muted">Cargando vista frontal…</p>;
  if (!layout) {
    return (
      <p className="alert alert-info">
        El tipo «{data.location.typeName}» no tiene vista frontal.
        {data.canEdit && ' Puedes asignarle una plantilla en «Tipos y medidas por defecto».'}
      </p>
    );
  }

  const projects = new Map<string, { code: string; name: string }>();
  data.containers.forEach((c) => c.projectId && projects.set(c.projectId, { code: c.projectCode ?? '', name: c.projectName ?? '' }));
  const general = data.containers.some((c) => !c.projectId);
  const warned = layout.levels.flatMap((l) => l.containers).filter((p) => p.warn);

  return (
    <section className="fv">
      <div className="section-head">
        <h3>Vista frontal · {KIND_NAME[layout.kind]}</h3>
        <span className="muted fv-size">
          {Math.round(layout.W)} × {Math.round(layout.H)} cm{data.location.depthCm ? ` · fondo ${data.location.depthCm} cm` : ''}
          {layout.autoSize && ' (automático)'}
        </span>
        {data.canEdit && !editing && (
          <>
            <button className="btn btn-small push-right" onClick={() => { setNotice(null); setEditing(true); }}>
              Editar medidas
            </button>
            <button className="btn btn-small" onClick={() => setTypes((t) => !t)}>
              Tipos y medidas por defecto
            </button>
          </>
        )}
      </div>
      {notice && <p className="alert alert-ok">{notice}</p>}
      {types && data.canEdit && <TypesPanel onClose={() => setTypes(false)} onSaved={() => void load()} />}

      <FrontSvg data={data} layout={layout} />

      <div className="fv-legend">
        {[...projects].map(([id, p]) => (
          <span key={id} className="fv-chip" title={p.name}>
            <i style={{ background: projectColor(id) }} /> {p.code} {p.name}
          </span>
        ))}
        {general && (
          <span className="fv-chip"><i style={{ background: projectColor(null) }} /> Uso general</span>
        )}
        {warned.length > 0 && <span className="fv-chip fv-chip-warn"><i /> No encaja (pasa el ratón para ver por qué)</span>}
      </div>

      {warned.length > 0 && (
        <p className="alert alert-warn fv-unplaced">
          {warned.length === 1 ? 'Un contenedor no encaja' : `${warned.length} contenedores no encajan`} en el dibujo:{' '}
          {warned.map((p) => `${p.c.code} (${p.warn!.toLowerCase()})`).join(', ')}. Es solo un aviso: revisa las medidas o su sitio.
        </p>
      )}
      {layout.unplaced.length > 0 && (
        <div className="alert alert-warn fv-unplaced">
          <strong>Sin sitio en el dibujo ({layout.unplaced.length}):</strong>{' '}
          {layout.unplaced.map((c, i) => (
            <span key={c.id}>
              {i > 0 && ', '}
              <a href={`#/contenedor/${c.id}`}>{c.code}</a>
            </span>
          ))}
          . Están en esta ubicación, pero no caben en el ancho dibujado. Revisa las medidas.
        </div>
      )}
      {layout.autoSize && !editing && (
        <p className="muted small">
          Las medidas que faltan se calculan solas a partir de lo que hay guardado.
          {data.canEdit ? ' Puedes fijarlas en «Editar medidas».' : ' Un responsable de almacén o administrador puede fijarlas.'}
        </p>
      )}

      {editing && (
        <LayoutEditor
          data={data}
          layout={layout}
          onCancel={() => setEditing(false)}
          onSaved={(d) => {
            setData(d);
            setEditing(false);
            setNotice('Medidas guardadas');
          }}
        />
      )}
    </section>
  );
}

// ---- Dibujo -----------------------------------------------------------------

function FrontSvg({ data, layout }: { data: FrontViewData; layout: FrontLayout }) {
  const { W, H, kind } = layout;
  const M = Math.min(22, Math.max(6, Math.max(W, H) * 0.06)); // margen del dibujo (cm)
  const ox = M + POST; // origen X del interior
  const sy = (y: number) => M + H - y; // Y del dibujo (desde arriba)
  const vbW = W + 2 * POST + 2 * M;
  const font = Math.max(2.5, Math.min(10, vbW / 45));
  const vbH = H + 2 * M + font * 1.6; // abajo, sitio para el rótulo de lo que va a ras de suelo

  return (
    <div className="fv-canvas">
      <svg viewBox={`0 0 ${vbW} ${vbH}`} role="img" aria-label={`Vista frontal de ${data.location.code}`}>
        <rect x={0} y={0} width={vbW} height={vbH} fill="#f8fafc" />
        {/* suelo */}
        {kind !== 'SHELF' && <rect x={M * 0.5} y={sy(0)} width={W + 2 * POST + M} height={Math.max(1, M * 0.12)} fill="#94a3b8" />}

        {kind === 'CABINET' && (
          <rect x={M + POST / 2} y={sy(H) - POST / 2} width={W + POST} height={H + POST} fill="#fff" stroke="#475569" strokeWidth={POST} />
        )}
        {kind === 'SHELF' && <rect x={ox} y={sy(0)} width={W} height={BEAM} fill="#f97316" />}

        {kind === 'RACK' && (
          <g fill="#1e3a8a">
            <rect x={M} y={sy(H)} width={POST} height={H} />
            <rect x={ox + W} y={sy(H)} width={POST} height={H} />
            {layout.uprights.map((u) => (
              <rect key={u} x={ox + u - POST / 2} y={sy(H)} width={POST} height={H} />
            ))}
          </g>
        )}
        {kind === 'RACK' &&
          [0, ...layout.uprights, W].map((e, i, arr) => {
            const next = arr[i + 1];
            return next === undefined ? null : (
              <text key={e} x={ox + (e + next) / 2} y={M * 0.7} fontSize={font * 0.8} textAnchor="middle" fill="#1e3a8a">
                {Math.round(next - e)} cm
              </text>
            );
          })}

        {/* Cajonera */}
        {layout.drawers.map((d) => (
          <a key={d.loc.id} href={`#/almacen/${d.loc.id}`}>
            <title>{drawerTip(d.loc)}</title>
            <rect className="fv-hit" x={ox + d.x + 1} y={sy(d.y + d.h) + 1} width={d.w - 2} height={d.h - 2} rx={2} fill="#e2e8f0" stroke="#475569" strokeWidth={0.6} />
            <rect x={ox + d.x + d.w / 2 - d.w / 8} y={sy(d.y + d.h / 2) - 1.5} width={d.w / 4} height={3} rx={1.5} fill="#475569" />
            <text x={ox + d.x + 3} y={sy(d.y + d.h) + Math.min(font, d.h * 0.3) + 1.5} fontSize={Math.min(font, d.h * 0.3)} fontWeight={700} fill="#0f172a">{d.loc.code}</text>
            <text x={ox + d.x + 3} y={sy(d.y) - 2} fontSize={Math.min(font, d.h * 0.3) * 0.8} fill="#475569">
              {d.loc.containerCount} cont. · {d.loc.looseLines} contenidos
            </text>
          </a>
        ))}

        {/* Baldas, posiciones y contenedores */}
        {layout.levels.map((l, i) => (
          <g key={l.loc?.id ?? `suelo-${i}`}>
            {l.compartments.map((c, j) => (
              <a key={c.loc.id} href={`#/almacen/${c.loc.id}`}>
                <title>{`${c.loc.code} · ${c.loc.typeName}`}</title>
                <rect className="fv-hit" x={ox + c.x} y={sy(l.y + Math.min(l.clear, kind === 'SHELF' ? H : l.clear))} width={c.w} height={Math.min(l.clear, H)} fill="transparent" />
                {j > 0 && <line x1={ox + c.x} x2={ox + c.x} y1={sy(l.y)} y2={sy(l.y + Math.min(l.clear, H) * 0.9)} stroke="#94a3b8" strokeDasharray="3 3" strokeWidth={0.8} />}
                <text x={ox + c.x + 2} y={sy(l.y + Math.min(l.clear, H)) + font * 0.85} fontSize={font * 0.7} fill="#64748b">{c.loc.code}</text>
              </a>
            ))}
            {l.loc && l.y > 0.5 && kind !== 'SHELF' && (
              <a href={`#/almacen/${l.loc.id}`}>
                <title>{levelTip(l.loc, l.occupancy)}</title>
                <rect className="fv-hit" x={ox + l.x} y={sy(l.y)} width={l.w} height={BEAM} fill={l.occupancy > 100 ? '#dc2626' : '#f97316'} />
                <text x={ox + l.x + 3} y={sy(l.y) + BEAM - 1.2} fontSize={Math.min(BEAM - 1, font * 0.75)} fill="#fff" fontWeight={700}>
                  {l.loc.code} · {Math.round(l.y)} cm{l.loc.looseLines ? ` · ${l.loc.looseLines} contenidos` : ''}
                </text>
              </a>
            )}
            {l.loc && l.y <= 0.5 && kind !== 'SHELF' && (
              <a href={`#/almacen/${l.loc.id}`}>
                <title>{levelTip(l.loc, l.occupancy)}</title>
                <text x={ox + l.x + 3} y={sy(0) + (kind === 'CABINET' ? POST : 3) + font * 0.8} fontSize={font * 0.75} fill="#475569" fontWeight={700}>
                  {l.loc.code} · a ras de suelo{l.loc.looseLines ? ` · ${l.loc.looseLines} contenidos` : ''}
                </text>
              </a>
            )}
            <text x={ox + l.x + l.w - 2}
              y={kind === 'SHELF' ? sy(0) + BEAM - 1.2 : l.y > 0.5 ? sy(l.y) + BEAM - 1.2 : sy(0) + (kind === 'CABINET' ? POST : 3) + font * 0.8}
              fontSize={kind === 'SHELF' ? Math.min(BEAM - 1, font * 0.7) : font * 0.7} textAnchor="end"
              fill={kind === 'SHELF' || l.y > 0.5 ? '#fff' : occupancyColor(l.occupancy)} fontWeight={700}>
              {l.occupancy}%
            </text>
            {l.containers.map((p) => (
              <ContainerShape key={p.c.id} p={p} ox={ox} sy={sy} font={font} />
            ))}
          </g>
        ))}
      </svg>
    </div>
  );
}

function ContainerShape({ p, ox, sy, font }: { p: PlacedContainer; ox: number; sy: (y: number) => number; font: number }) {
  const c = p.c;
  const color = projectColor(c.projectId);
  const fs = Math.max(2, Math.min(font, p.w / Math.max(4, c.code.length * 0.7), p.h * 0.45));
  const clip = `fvc-${c.id}`;
  const sub = c.contentDescription ?? c.description ?? c.typeName;
  const maxChars = Math.floor(p.w / (fs * 0.55));
  return (
    <a href={`#/contenedor/${c.id}`}>
      <title>{containerTip(p)}</title>
      <clipPath id={clip}>
        <rect x={ox + p.x} y={sy(p.y + p.h)} width={p.w} height={p.h} />
      </clipPath>
      <rect
        className="fv-hit"
        x={ox + p.x + 0.5} y={sy(p.y + p.h) + 0.5} width={Math.max(1, p.w - 1)} height={Math.max(1, p.h - 1)} rx={2}
        fill={color} fillOpacity={0.85}
        stroke={p.warn ? '#dc2626' : '#0f172a'} strokeOpacity={p.warn ? 1 : 0.35}
        strokeWidth={p.warn ? 2 : 0.8} strokeDasharray={p.warn ? '4 2' : undefined}
      />
      {c.typeCode === 'PALET' && p.h > 14 && (
        <rect x={ox + p.x + 0.5} y={sy(p.y + 12)} width={Math.max(1, p.w - 1)} height={12} fill="#b7793a" opacity={0.9} />
      )}
      {p.h > fs + 2 && (
        <text clipPath={`url(#${clip})`} x={ox + p.x + 2} y={sy(p.y + p.h) + fs + 1} fontSize={fs} fontWeight={700} fill="#fff">{c.code}</text>
      )}
      {p.h > fs * 2.6 + (c.typeCode === 'PALET' ? 12 : 0) && sub && (
        <text clipPath={`url(#${clip})`} x={ox + p.x + 2} y={sy(p.y + p.h) + fs * 2.2 + 1} fontSize={fs * 0.8} fill="#fff">
          {sub.length > maxChars ? `${sub.slice(0, Math.max(1, maxChars - 1))}…` : sub}
        </text>
      )}
    </a>
  );
}

function containerTip(p: PlacedContainer) {
  const c = p.c;
  return [
    `${c.code} · ${c.typeName}`,
    c.description,
    c.contentDescription && `Contenido: ${c.contentDescription}`,
    c.projectCode ? `Proyecto: ${c.projectCode} ${c.projectName ?? ''}` : 'Uso general',
    c.responsibleName && `Responsable: ${c.responsibleName}`,
    `${c.contentLines} contenidos${c.childCount ? ` · ${c.childCount} contenedores dentro` : ''}`,
    `${p.w} × ${p.h} cm${p.auto ? ' · colocado automáticamente' : ''}`,
    p.warn && `⚠ ${p.warn}`,
  ].filter(Boolean).join('\n');
}
const levelTip = (l: FrontLocation, occ: number) =>
  `${l.code} · ${l.typeName}\n${l.containerCount} contenedores · ${l.looseLines} contenidos\nOcupación del ancho: ${occ}%`;
const drawerTip = (l: FrontLocation) => `${l.code} · ${l.typeName}\n${l.containerCount} contenedores · ${l.looseLines} contenidos`;

// ---- Edición (solo administración) --------------------------------------------

const num = (s: string): number | null => {
  const t = s.trim().replace(',', '.');
  if (!t) return null;
  const n = Number(t);
  return Number.isFinite(n) ? n : NaN;
};
const str = (n: number | null | undefined) => (n === null || n === undefined ? '' : String(n));

type Row = Record<'frameX' | 'frameY' | 'widthCm' | 'heightCm', string>;
const EMPTY: Row = { frameX: '', frameY: '', widthCm: '', heightCm: '' };

function LayoutEditor(props: { data: FrontViewData; layout: FrontLayout; onCancel: () => void; onSaved: (d: FrontViewData) => void }) {
  const { data, layout } = props;
  const loc = data.location;
  const kind = layout.kind;
  const [w, setW] = useState(str(loc.widthCm));
  const [h, setH] = useState(str(loc.heightCm));
  const [d, setD] = useState(str(loc.depthCm));
  const [ups, setUps] = useState(loc.uprights.join(', '));
  const initRows = <T extends { id: string }>(list: T[], f: (x: T) => Row) => Object.fromEntries(list.map((x) => [x.id, f(x)]));
  const [kids, setKids] = useState<Record<string, Row>>(() =>
    initRows(data.children, (k) => ({ frameX: str(k.frameX), frameY: str(k.frameY), widthCm: str(k.widthCm), heightCm: str(k.heightCm) })),
  );
  const [conts, setConts] = useState<Record<string, Row>>(() =>
    initRows(data.containers, (c) => ({
      frameX: str(c.frameX), frameY: str(c.frameY), widthCm: c.ownSize ? str(c.widthCm) : '', heightCm: c.ownSize ? str(c.heightCm) : '',
    })),
  );
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  // Valores que se están usando ahora (calculados), para mostrarlos de guía y poder fijarlos.
  const autoKid = new Map(layout.levels.filter((l) => l.loc).map((l) => [l.loc!.id, { frameX: l.x, frameY: l.y, widthCm: l.w, heightCm: null as number | null }]));
  layout.drawers.forEach((dr) => autoKid.set(dr.loc.id, { frameX: dr.x, frameY: dr.y, widthCm: dr.w, heightCm: dr.h }));
  const placed = new Map<string, PlacedContainer>();
  layout.levels.forEach((l) => l.containers.forEach((p) => placed.set(p.c.id, p)));
  // Posición del contenedor relativa a su ubicación (como se guarda).
  const relOf = (c: FrontContainer) => {
    const p = placed.get(c.id);
    if (!p) return null;
    const lv = layout.levels.find((l) => l.containers.includes(p))!;
    const comp = lv.compartments.find((s) => s.loc.id === c.locationId);
    return { frameX: Math.round(p.x - (comp ? comp.x : lv.x)), frameY: Math.round(p.y - lv.y) };
  };

  const fixAuto = () => {
    if (!w) setW(String(Math.round(layout.W)));
    if (!h) setH(String(Math.round(layout.H)));
    setKids((prev) => {
      const next = { ...prev };
      for (const k of data.children) {
        const a = autoKid.get(k.id);
        if (!a) continue;
        const r: Row = { ...(next[k.id] ?? EMPTY) };
        if (!r.frameY) r.frameY = String(Math.round(a.frameY));
        if (kind === 'DRAWERS') {
          if (!r.frameX) r.frameX = String(Math.round(a.frameX));
          if (!r.widthCm) r.widthCm = String(Math.round(a.widthCm));
          if (!r.heightCm && a.heightCm) r.heightCm = String(Math.round(a.heightCm));
        }
        next[k.id] = r;
      }
      return next;
    });
    setConts((prev) => {
      const next = { ...prev };
      for (const c of data.containers) {
        const rel = relOf(c);
        if (!rel) continue;
        const r: Row = { ...(next[c.id] ?? EMPTY) };
        if (!r.frameX) r.frameX = String(rel.frameX);
        if (!r.frameY) r.frameY = String(rel.frameY);
        next[c.id] = r;
      }
      return next;
    });
  };

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    setError(null);
    const body: FrontViewInput = { widthCm: num(w), heightCm: num(h), depthCm: num(d) };
    if (kind === 'RACK') {
      const list = ups.split(/[;,\s]+/).map((s) => s.trim()).filter(Boolean).map(Number);
      if (list.some((n) => !Number.isFinite(n) || n <= 0)) return setError('Los puntales deben ser números positivos separados por comas');
      body.uprights = list;
    }
    const conv = (rows: Record<string, Row>) =>
      Object.entries(rows).map(([id, r]) => ({ id, frameX: num(r.frameX), frameY: num(r.frameY), widthCm: num(r.widthCm), heightCm: num(r.heightCm) }));
    body.children = conv(kids);
    body.containers = conv(conts);
    const all = [body.widthCm, body.heightCm, body.depthCm, ...body.children.flatMap((x) => [x.frameX, x.frameY, x.widthCm, x.heightCm]),
      ...body.containers.flatMap((x) => [x.frameX, x.frameY, x.widthCm, x.heightCm])];
    if (all.some((v) => v !== null && v !== undefined && Number.isNaN(v))) return setError('Hay una medida que no es un número');
    setBusy(true);
    try {
      props.onSaved(await api.saveFrontView(loc.id, body));
    } catch (err) {
      setError(errorMessage(err));
    } finally {
      setBusy(false);
    }
  };

  const cell = (rows: Record<string, Row>, set: (f: (p: Record<string, Row>) => Record<string, Row>) => void, id: string, k: keyof Row, ph: number | null | undefined) => (
    <input
      className="fv-num" inputMode="decimal" value={rows[id]?.[k] ?? ''} placeholder={ph === null || ph === undefined ? 'auto' : String(Math.round(ph))}
      onChange={(e) => set((p) => ({ ...p, [id]: { ...(p[id] ?? EMPTY), [k]: e.target.value } }))}
    />
  );
  const childLabel = kind === 'DRAWERS' ? 'Cajones' : kind === 'SHELF' ? 'Posiciones' : 'Baldas (ubicaciones de dentro)';

  return (
    <form className="card form fv-editor" onSubmit={submit}>
      <h3>Medidas y estructura de {loc.code}</h3>
      <p className="muted small">
        En centímetros. Deja un campo vacío para que se calcule solo (el gris es el valor que se está usando).
        X se mide desde la izquierda y la altura desde el suelo de la ubicación que lo contiene.
      </p>
      <div className="fv-grid3">
        <label>Ancho<input className="fv-num" inputMode="decimal" value={w} placeholder={String(Math.round(layout.W))} onChange={(e) => setW(e.target.value)} /></label>
        <label>Alto<input className="fv-num" inputMode="decimal" value={h} placeholder={String(Math.round(layout.H))} onChange={(e) => setH(e.target.value)} /></label>
        <label>Fondo<input className="fv-num" inputMode="decimal" value={d} placeholder="—" onChange={(e) => setD(e.target.value)} /></label>
      </div>
      {kind === 'RACK' && (
        <label>
          Puntales intermedios (cm desde la izquierda, separados por comas)
          <input value={ups} placeholder="Ej.: 135 (dos vanos)" onChange={(e) => setUps(e.target.value)} />
        </label>
      )}

      {data.children.length > 0 && (
        <>
          <h4>{childLabel}</h4>
          <div className="table-wrap">
            <table className="fv-table">
              <thead>
                <tr>
                  <th>Código</th>
                  <th>{kind === 'DRAWERS' ? 'Altura base' : 'Altura balda'}</th>
                  <th>Desde izq.</th>
                  <th>Ancho</th>
                  {kind === 'DRAWERS' && <th>Alto</th>}
                </tr>
              </thead>
              <tbody>
                {data.children.map((k) => {
                  const a = autoKid.get(k.id);
                  return (
                    <tr key={k.id}>
                      <td>{k.code}</td>
                      <td>{cell(kids, setKids, k.id, 'frameY', a?.frameY)}</td>
                      <td>{cell(kids, setKids, k.id, 'frameX', a?.frameX)}</td>
                      <td>{cell(kids, setKids, k.id, 'widthCm', a?.widthCm)}</td>
                      {kind === 'DRAWERS' && <td>{cell(kids, setKids, k.id, 'heightCm', a?.heightCm)}</td>}
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </>
      )}

      {data.containers.length > 0 && (
        <>
          <h4>Contenedores</h4>
          <p className="muted small">Ancho y alto vacíos = las medidas de su tipo. Altura mayor que 0 = apilado sobre otro.</p>
          <div className="table-wrap">
            <table className="fv-table">
              <thead>
                <tr><th>Código</th><th>Dónde</th><th>Ancho</th><th>Alto</th><th>Desde izq.</th><th>Altura</th></tr>
              </thead>
              <tbody>
                {data.containers.map((c) => {
                  const rel = relOf(c);
                  const where = [loc, ...data.children, ...data.grandchildren].find((l) => l.id === c.locationId)?.code ?? '';
                  return (
                    <tr key={c.id}>
                      <td>{c.code}</td>
                      <td className="muted">{where}</td>
                      <td>{cell(conts, setConts, c.id, 'widthCm', c.widthCm)}</td>
                      <td>{cell(conts, setConts, c.id, 'heightCm', c.heightCm)}</td>
                      <td>{cell(conts, setConts, c.id, 'frameX', rel?.frameX)}</td>
                      <td>{cell(conts, setConts, c.id, 'frameY', rel?.frameY)}</td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </>
      )}

      {error && <p className="alert alert-error">{error}</p>}
      <div className="toolbar">
        <button className="btn btn-primary" disabled={busy}>{busy ? 'Guardando…' : 'Guardar'}</button>
        <button type="button" className="btn" onClick={fixAuto}>Fijar lo automático</button>
        <button type="button" className="btn btn-ghost" onClick={props.onCancel}>Cancelar</button>
      </div>
    </form>
  );
}

function TypesPanel(props: { onClose: () => void; onSaved: () => void }) {
  const [t, setT] = useState<FrontViewTypes | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [msg, setMsg] = useState<string | null>(null);
  useEffect(() => {
    api.frontViewTypes().then(setT).catch((e) => setError(errorMessage(e)));
  }, []);
  const run = async (fn: () => Promise<unknown>, text: string) => {
    setError(null);
    setMsg(null);
    try {
      await fn();
      setMsg(text);
      setT(await api.frontViewTypes());
      props.onSaved();
    } catch (e) {
      setError(errorMessage(e));
    }
  };
  return (
    <div className="card form fv-editor">
      <h3>Tipos y medidas por defecto</h3>
      <p className="muted small">Afecta a todas las ubicaciones o contenedores de ese tipo.</p>
      {!t && !error && <p className="muted">Cargando…</p>}
      {t && (
        <div className="fv-two">
          <div>
            <h4>Dibujo por tipo de ubicación</h4>
            <table className="fv-table">
              <tbody>
                {t.locationTypes.map((lt) => (
                  <tr key={lt.code}>
                    <td>{lt.name}</td>
                    <td>
                      <select value={lt.frontView ?? ''} onChange={(e) => void run(() => api.setFrontViewKind(lt.code, (e.target.value || null) as FrontViewKind | null), `${lt.name}: plantilla guardada`)}>
                        <option value="">Sin vista frontal</option>
                        {(Object.keys(KIND_NAME) as FrontViewKind[]).map((k) => <option key={k} value={k}>{KIND_NAME[k]}</option>)}
                      </select>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <div>
            <h4>Medidas de frente por tipo de contenedor (cm)</h4>
            <table className="fv-table">
              <thead><tr><th>Tipo</th><th>Ancho</th><th>Alto</th></tr></thead>
              <tbody>
                {t.containerTypes.map((ct) => (
                  <ContainerTypeRow key={ct.code} ct={ct} onSave={(wv, hv) => run(() => api.setContainerTypeSize(ct.code, wv, hv), `${ct.name}: medidas guardadas`)} />
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}
      {msg && <p className="alert alert-ok">{msg}</p>}
      {error && <p className="alert alert-error">{error}</p>}
      <div className="toolbar"><button className="btn btn-ghost" onClick={props.onClose}>Cerrar</button></div>
    </div>
  );
}

function ContainerTypeRow(props: { ct: FrontViewTypes['containerTypes'][number]; onSave: (w: number | null, h: number | null) => Promise<void> }) {
  const [w, setW] = useState(str(props.ct.widthCm));
  const [h, setH] = useState(str(props.ct.heightCm));
  const dirty = w !== str(props.ct.widthCm) || h !== str(props.ct.heightCm);
  return (
    <tr>
      <td>{props.ct.name}</td>
      <td><input className="fv-num" inputMode="decimal" value={w} onChange={(e) => setW(e.target.value)} /></td>
      <td><input className="fv-num" inputMode="decimal" value={h} onChange={(e) => setH(e.target.value)} /></td>
      <td>
        {dirty && (
          <button type="button" className="btn btn-small" onClick={() => void props.onSave(num(w), num(h))}>Guardar</button>
        )}
      </td>
    </tr>
  );
}
