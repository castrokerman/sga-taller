import { useCallback, useEffect, useState, type FormEvent } from 'react';
import {
  api, errorMessage, formatDate, formatDateTime,
  type Material, type ProjectOption, type Purchase, type PurchaseArea, type PurchaseStatus, type User,
} from '../api';
import { navigate } from '../router';

/** Solicitudes de compra (Fase 4): se pide, compras aprueba y pide, y al llegar se cierra sola. */

export const PURCHASE_STATUS: Record<PurchaseStatus, { label: string; cls: string }> = {
  PENDING: { label: 'Pendiente', cls: 'badge-warn' },
  APPROVED: { label: 'Aprobada', cls: 'badge-info' },
  REJECTED: { label: 'Rechazada', cls: 'badge-off' },
  ORDERED: { label: 'Pedida', cls: 'badge-info' },
  RECEIVED: { label: 'Recibida', cls: 'badge-ok' },
  CANCELLED: { label: 'Cancelada', cls: 'badge-off' },
};
const AREA: Record<PurchaseArea, string> = { TALLER: 'Taller', LABORATORIO: 'Laboratorio', OTRO: 'Otra área' };
const OPEN: PurchaseStatus[] = ['PENDING', 'APPROVED', 'ORDERED'];

const qty = (p: Purchase) => `${p.quantity.toLocaleString('es-ES')} ${p.unit}`;
const euros = (n: number | null) => (n === null ? null : n.toLocaleString('es-ES', { style: 'currency', currency: 'EUR' }));

function Crumbs({ current, parent }: { current: string; parent?: boolean }) {
  return (
    <nav className="crumbs">
      <a href="#/inicio">Inicio</a>
      {parent && (
        <span>
          <i>›</i>
          <a href="#/compras">Compras</a>
        </span>
      )}
      <span>
        <i>›</i>
        <strong>{current}</strong>
      </span>
    </nav>
  );
}

export function PurchasesPage({ user }: { user: User }) {
  const manager = user.permissions.includes('purchase.manage');
  const [scope, setScope] = useState<'mine' | 'all'>(manager ? 'all' : 'mine');
  const [show, setShow] = useState<'open' | 'closed'>('open');
  const [data, setData] = useState<{ items: Purchase[]; canSeeAll: boolean; canRequest: boolean } | null>(null);
  const [creating, setCreating] = useState(false);
  const [notice, setNotice] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(() => api.purchases(scope).then(setData).catch((e) => setError(errorMessage(e))), [scope]);
  useEffect(() => {
    setData(null);
    void load();
  }, [load]);

  const items = (data?.items ?? []).filter((p) => (show === 'open' ? OPEN.includes(p.status) : !OPEN.includes(p.status)));

  return (
    <>
      <Crumbs current="Compras" />
      <div className="page-head">
        <div>
          <h2>Solicitudes de compra</h2>
          <p className="muted nomargin">
            {manager
              ? 'Aprueba, rechaza y marca como pedidas las solicitudes. Al pedirla, el almacén la reconocerá cuando llegue.'
              : 'Pide lo que haga falta comprar. Te avisaremos cuando se apruebe, se pida y llegue.'}
          </p>
        </div>
        {data?.canRequest && !creating && (
          <button className="btn btn-primary push-right" onClick={() => { setNotice(null); setCreating(true); }}>
            + Nueva solicitud
          </button>
        )}
      </div>
      {notice && <p className="alert alert-ok">{notice}</p>}
      {error && <p className="alert alert-error">{error}</p>}
      {creating && (
        <PurchaseForm
          onCancel={() => setCreating(false)}
          onDone={async (p) => {
            setCreating(false);
            setShow('open');
            setNotice(`${p.code} enviada a compras.`);
            await load();
          }}
        />
      )}

      <div className="filters-row">
        {data?.canSeeAll && (
          <div className="segbar" role="group" aria-label="De quién">
            <button className={scope === 'mine' ? 'on' : ''} onClick={() => setScope('mine')}>Las mías</button>
            <button className={scope === 'all' ? 'on' : ''} onClick={() => setScope('all')}>Todas</button>
          </div>
        )}
        <div className="segbar" role="group" aria-label="Estado">
          <button className={show === 'open' ? 'on' : ''} onClick={() => setShow('open')}>En curso</button>
          <button className={show === 'closed' ? 'on' : ''} onClick={() => setShow('closed')}>Cerradas</button>
        </div>
      </div>

      {data === null ? (
        <p className="muted">Cargando…</p>
      ) : items.length === 0 ? (
        <p className="muted">{show === 'open' ? 'No hay solicitudes en curso.' : 'No hay solicitudes cerradas.'}</p>
      ) : (
        <div className="list">
          {items.map((p) => (
            <button key={p.id} className={`item ${p.late ? 'item-todo' : ''}`} onClick={() => navigate(`compra/${p.id}`)}>
              <span className="item-main">
                <strong>{qty(p)} · {p.description}</strong>
                <span>
                  <span className="mono">{p.code}</span> · {AREA[p.area]}
                  {p.projectCode && ` · ${p.projectCode}`}
                  {p.supplier ? ` · ${p.supplier}` : p.suggestedSupplier ? ` · ${p.suggestedSupplier} (sugerido)` : ''}
                  {p.estimatedPrice !== null && ` · ~${euros(p.estimatedPrice)}`}
                </span>
                <small className="muted">
                  {scope === 'all' && `De ${p.requestedBy} · `}
                  {formatDate(p.createdAt)}
                  {p.status === 'ORDERED' && p.expectedDate && ` · se espera el ${formatDate(p.expectedDate)}`}
                  {OPEN.includes(p.status) && p.status !== 'ORDERED' && p.neededBy && ` · hace falta el ${formatDate(p.neededBy)}`}
                  {p.late && ' · atrasada'}
                </small>
              </span>
              <span className="item-meta">
                <span className={`badge ${PURCHASE_STATUS[p.status].cls}`}>{PURCHASE_STATUS[p.status].label}</span>
              </span>
            </button>
          ))}
        </div>
      )}
    </>
  );
}

function PurchaseForm(props: { onCancel: () => void; onDone: (p: Purchase) => void }) {
  const [area, setArea] = useState<PurchaseArea>('TALLER');
  const [materials, setMaterials] = useState<Material[]>([]);
  const [projects, setProjects] = useState<ProjectOption[]>([]);
  const [materialId, setMaterialId] = useState('');
  const [description, setDescription] = useState('');
  const [quantity, setQuantity] = useState('1');
  const [unit, setUnit] = useState('ud');
  const [projectId, setProjectId] = useState('');
  const [neededBy, setNeededBy] = useState('');
  const [supplier, setSupplier] = useState('');
  const [reference, setReference] = useState('');
  const [price, setPrice] = useState('');
  const [reason, setReason] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    api.materials().then((r) => setMaterials(r.materials)).catch(() => undefined);
    api.projectOptions().then((r) => setProjects(r.projects)).catch(() => undefined);
  }, []);

  const pickMaterial = (id: string) => {
    setMaterialId(id);
    const m = materials.find((x) => x.id === id);
    if (m) {
      setDescription(m.description);
      setUnit(m.unitCode);
    }
  };

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    const q = Number(quantity.replace(',', '.'));
    const pr = price.trim() ? Number(price.replace(',', '.')) : null;
    if (!description.trim()) return setError('Indica qué hay que comprar');
    if (!(q > 0)) return setError('Indica una cantidad mayor que cero');
    if (pr !== null && !(pr >= 0)) return setError('El precio estimado no es un número válido');
    setBusy(true);
    setError(null);
    try {
      const r = await api.createPurchase({
        area, materialId: materialId || null, description: description.trim(), quantity: q, unit: unit.trim() || 'ud',
        projectId: projectId || null, neededBy: neededBy || null, suggestedSupplier: supplier.trim() || undefined,
        reference: reference.trim() || undefined, estimatedPrice: pr, reason: reason.trim() || undefined,
      });
      props.onDone(r.item);
    } catch (err) {
      setError(errorMessage(err));
    } finally {
      setBusy(false);
    }
  };

  return (
    <form className="card form" onSubmit={submit}>
      <h3>Nueva solicitud de compra</h3>
      <div className="grid-2">
        <label className="field">
          <span>Área</span>
          <select value={area} onChange={(e) => setArea(e.target.value as PurchaseArea)}>
            {(Object.keys(AREA) as PurchaseArea[]).map((a) => <option key={a} value={a}>{AREA[a]}</option>)}
          </select>
        </label>
        <label className="field">
          <span>Del catálogo <span className="muted">(opcional)</span></span>
          <select value={materialId} onChange={(e) => pickMaterial(e.target.value)}>
            <option value="">— Algo que no está en el catálogo —</option>
            {materials.map((m) => <option key={m.id} value={m.id}>{m.internalRef} · {m.description}</option>)}
          </select>
        </label>
      </div>
      <label className="field">
        <span>Qué hay que comprar</span>
        <input value={description} onChange={(e) => setDescription(e.target.value)} maxLength={500} autoFocus placeholder="Pipetas graduadas de 10 ml" />
      </label>
      <div className="grid-2">
        <label className="field">
          <span>Cantidad</span>
          <input inputMode="decimal" value={quantity} onChange={(e) => setQuantity(e.target.value)} />
        </label>
        <label className="field">
          <span>Unidad</span>
          <input value={unit} onChange={(e) => setUnit(e.target.value)} maxLength={20} placeholder="ud, m, kg, caja…" />
        </label>
        <label className="field">
          <span>Para cuándo hace falta <span className="muted">(opcional)</span></span>
          <input type="date" value={neededBy} onChange={(e) => setNeededBy(e.target.value)} />
        </label>
        <label className="field">
          <span>Proyecto <span className="muted">(opcional)</span></span>
          <select value={projectId} onChange={(e) => setProjectId(e.target.value)}>
            <option value="">Sin proyecto</option>
            {projects.map((p) => <option key={p.id} value={p.id}>{p.code} · {p.name}</option>)}
          </select>
        </label>
        <label className="field">
          <span>Proveedor sugerido <span className="muted">(opcional)</span></span>
          <input value={supplier} onChange={(e) => setSupplier(e.target.value)} maxLength={150} placeholder="RS, Würth, Amazon…" />
        </label>
        <label className="field">
          <span>Precio estimado total, € <span className="muted">(opcional)</span></span>
          <input inputMode="decimal" value={price} onChange={(e) => setPrice(e.target.value)} placeholder="Orientativo" />
        </label>
      </div>
      <label className="field">
        <span>Referencia o enlace del producto <span className="muted">(opcional)</span></span>
        <input value={reference} onChange={(e) => setReference(e.target.value)} maxLength={500} placeholder="Ref. del fabricante o enlace a la web" />
      </label>
      <label className="field">
        <span>Para qué <span className="muted">(opcional)</span></span>
        <input value={reason} onChange={(e) => setReason(e.target.value)} maxLength={1000} placeholder="Ensayos de la semana que viene" />
      </label>
      {error && <p className="alert alert-error">{error}</p>}
      <div className="actions">
        <button type="button" className="btn" onClick={props.onCancel}>Cancelar</button>
        <button className="btn btn-primary" disabled={busy}>{busy ? 'Enviando…' : 'Enviar a compras'}</button>
      </div>
    </form>
  );
}

// ---- Ficha de una solicitud ----------------------------------------------------

export function PurchasePage({ purchaseId }: { purchaseId: string }) {
  const [data, setData] = useState<{ item: Purchase; canManage: boolean; canCancel: boolean } | null>(null);
  const [panel, setPanel] = useState<'none' | 'reject' | 'order' | 'cancel'>('none');
  const [notice, setNotice] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const load = useCallback(() => api.purchase(purchaseId).then(setData).catch((e) => setError(errorMessage(e))), [purchaseId]);
  useEffect(() => {
    void load();
  }, [load]);

  const run = async (fn: () => Promise<{ item: Purchase }>, text: string) => {
    setBusy(true);
    setError(null);
    try {
      await fn();
      setPanel('none');
      await load();
      setNotice(text);
    } catch (e) {
      setError(errorMessage(e));
    } finally {
      setBusy(false);
    }
  };

  if (!data) return error ? <p className="alert alert-error">{error}</p> : <p className="muted">Cargando…</p>;
  const p = data.item;
  const st = PURCHASE_STATUS[p.status];

  return (
    <>
      <Crumbs current={p.code} parent />
      <div className="page-head">
        <div>
          <h2>{p.code} <span className={`badge ${st.cls}`}>{st.label}</span></h2>
          <p className="muted nomargin">{qty(p)} · {p.description}</p>
        </div>
      </div>
      {notice && <p className="alert alert-ok">{notice}</p>}
      {error && <p className="alert alert-error">{error}</p>}

      <div className="toolbar">
        {data.canManage && p.status === 'PENDING' && (
          <button className="btn btn-primary" disabled={busy} onClick={() => run(() => api.decidePurchase(p.id, true), 'Solicitud aprobada. Se ha avisado a quien la pidió.')}>
            Aprobar
          </button>
        )}
        {data.canManage && (p.status === 'PENDING' || p.status === 'APPROVED') && (
          <>
            <button className={`btn ${p.status === 'APPROVED' ? 'btn-primary' : ''}`} onClick={() => setPanel('order')}>Marcar como pedida</button>
            <button className="btn btn-danger" onClick={() => setPanel('reject')}>Rechazar</button>
          </>
        )}
        {data.canCancel && <button className="btn btn-ghost" onClick={() => setPanel('cancel')}>Cancelar solicitud</button>}
      </div>

      {panel === 'reject' && (
        <ReasonForm title="Rechazar la solicitud" label="Motivo (se le envía a quien la pidió)" action="Rechazar" busy={busy}
          onCancel={() => setPanel('none')} onSubmit={(r) => run(() => api.decidePurchase(p.id, false, r), 'Solicitud rechazada.')} />
      )}
      {panel === 'cancel' && (
        <ReasonForm title="Cancelar la solicitud" label={data.canManage ? 'Motivo' : 'Motivo (opcional)'} optional={!data.canManage} action="Cancelar solicitud" busy={busy}
          onCancel={() => setPanel('none')} onSubmit={(r) => run(() => api.cancelPurchase(p.id, r || undefined), 'Solicitud cancelada.')} />
      )}
      {panel === 'order' && (
        <OrderForm p={p} busy={busy} onCancel={() => setPanel('none')}
          onSubmit={(d) => run(() => api.orderPurchase(p.id, d), 'Marcada como pedida. Se ha creado la pre-recepción para que el almacén la reconozca al llegar.')} />
      )}

      <section className="card">
        <dl className="facts">
          <dt>Pedida por</dt><dd>{p.requestedBy} · {formatDateTime(p.createdAt)}</dd>
          <dt>Área</dt><dd>{AREA[p.area]}</dd>
          {p.materialRef && (<><dt>Del catálogo</dt><dd><span className="mono">{p.materialRef}</span></dd></>)}
          {p.projectCode && (<><dt>Proyecto</dt><dd>{p.projectCode} · {p.projectName}</dd></>)}
          {p.neededBy && (<><dt>Hace falta</dt><dd>{formatDate(p.neededBy)}{p.late && p.status !== 'ORDERED' ? ' · atrasada' : ''}</dd></>)}
          {p.reason && (<><dt>Para qué</dt><dd>{p.reason}</dd></>)}
          {p.suggestedSupplier && (<><dt>Proveedor sugerido</dt><dd>{p.suggestedSupplier}</dd></>)}
          {p.reference && (<><dt>Referencia</dt><dd>{/^https?:\/\//i.test(p.reference) ? <a href={p.reference} target="_blank" rel="noreferrer noopener">{p.reference}</a> : p.reference}</dd></>)}
          {p.estimatedPrice !== null && (<><dt>Precio estimado</dt><dd>{euros(p.estimatedPrice)}</dd></>)}
        </dl>
      </section>

      <section>
        <h3>Seguimiento</h3>
        <ol className="timeline">
          <li>Solicitada por {p.requestedBy} · {formatDateTime(p.createdAt)}</li>
          {p.decidedAt && p.status !== 'REJECTED' && <li>Aprobada por {p.decidedBy} · {formatDateTime(p.decidedAt)}{p.decisionNote ? ` · ${p.decisionNote}` : ''}</li>}
          {p.status === 'REJECTED' && <li>Rechazada por {p.decidedBy} · {formatDateTime(p.decidedAt)} · {p.decisionNote}</li>}
          {p.orderedAt && (
            <li>
              Pedida por {p.orderedBy} a <strong>{p.supplier}</strong>{p.orderRef ? ` (pedido ${p.orderRef})` : ''} · {formatDateTime(p.orderedAt)}
              {p.expectedDate && ` · se espera el ${formatDate(p.expectedDate)}`}
              {p.preReceiptCode && <> · <a href="#/prerecepciones">{p.preReceiptCode}</a></>}
            </li>
          )}
          {p.receivedAt && (
            <li>
              Recibida · {formatDateTime(p.receivedAt)}
              {p.inboundId && <> · <a href={`#/recepcion/${p.inboundId}`}>ver la recepción</a></>}
            </li>
          )}
          {p.cancelledAt && <li>Cancelada por {p.cancelledBy} · {formatDateTime(p.cancelledAt)}{p.cancelReason ? ` · ${p.cancelReason}` : ''}</li>}
        </ol>
      </section>
    </>
  );
}

function ReasonForm(props: { title: string; label: string; action: string; optional?: boolean; busy: boolean; onCancel: () => void; onSubmit: (reason: string) => void }) {
  const [reason, setReason] = useState('');
  const [error, setError] = useState<string | null>(null);
  return (
    <form className="card form" onSubmit={(e) => {
      e.preventDefault();
      if (!props.optional && !reason.trim()) return setError('Indica el motivo');
      props.onSubmit(reason.trim());
    }}>
      <h3>{props.title}</h3>
      <label className="field">
        <span>{props.label}</span>
        <input value={reason} onChange={(e) => setReason(e.target.value)} maxLength={1000} autoFocus />
      </label>
      {error && <p className="alert alert-error">{error}</p>}
      <div className="actions">
        <button type="button" className="btn" onClick={props.onCancel}>Volver</button>
        <button className="btn btn-primary" disabled={props.busy}>{props.action}</button>
      </div>
    </form>
  );
}

function OrderForm(props: { p: Purchase; busy: boolean; onCancel: () => void; onSubmit: (d: { supplier: string; orderRef?: string; expectedDate?: string | null; note?: string }) => void }) {
  const [supplier, setSupplier] = useState(props.p.suggestedSupplier ?? '');
  const [orderRef, setOrderRef] = useState('');
  const [expected, setExpected] = useState('');
  const [note, setNote] = useState('');
  const [error, setError] = useState<string | null>(null);
  return (
    <form className="card form" onSubmit={(e) => {
      e.preventDefault();
      if (!supplier.trim()) return setError('Indica a qué proveedor se ha pedido');
      props.onSubmit({ supplier: supplier.trim(), orderRef: orderRef.trim() || undefined, expectedDate: expected || null, note: note.trim() || undefined });
    }}>
      <h3>Marcar como pedida</h3>
      {props.p.status === 'PENDING' && <p className="muted small">Aún no estaba aprobada: al marcarla como pedida queda aprobada también.</p>}
      <div className="grid-2">
        <label className="field">
          <span>Proveedor</span>
          <input value={supplier} onChange={(e) => setSupplier(e.target.value)} maxLength={150} autoFocus />
        </label>
        <label className="field">
          <span>Nº de pedido <span className="muted">(opcional)</span></span>
          <input value={orderRef} onChange={(e) => setOrderRef(e.target.value)} maxLength={80} />
        </label>
        <label className="field">
          <span>Cuándo se espera <span className="muted">(opcional)</span></span>
          <input type="date" value={expected} onChange={(e) => setExpected(e.target.value)} />
        </label>
        <label className="field">
          <span>Nota para el almacén <span className="muted">(opcional)</span></span>
          <input value={note} onChange={(e) => setNote(e.target.value)} maxLength={1000} placeholder="Llega en dos bultos" />
        </label>
      </div>
      <small className="muted">Se crea una pre-recepción a nombre de {props.p.requestedBy}: cuando llegue, el almacén la reconocerá y se le avisará.</small>
      {error && <p className="alert alert-error">{error}</p>}
      <div className="actions">
        <button type="button" className="btn" onClick={props.onCancel}>Volver</button>
        <button className="btn btn-primary" disabled={props.busy}>Marcar como pedida</button>
      </div>
    </form>
  );
}
