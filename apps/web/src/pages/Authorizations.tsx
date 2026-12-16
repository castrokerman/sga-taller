import { useCallback, useEffect, useState } from 'react';
import { api, errorMessage, formatDate, formatDateTime, type Authorization, type AuthorizationStatus } from '../api';
import { parseNumber, QtyStepper } from '../components/Stock';
import { navigate } from '../router';

/** Autorizaciones para usar material reservado a otro proyecto o persona (Fase 4). */

const STATUS: Record<AuthorizationStatus, { label: string; cls: string }> = {
  PENDING: { label: 'Pendiente', cls: 'badge-warn' },
  APPROVED: { label: 'Autorizada', cls: 'badge-ok' },
  PARTIALLY_APPROVED: { label: 'Autorizada en parte', cls: 'badge-ok' },
  REJECTED: { label: 'Rechazada', cls: 'badge-off' },
  FULFILLED: { label: 'Usada', cls: 'badge-info' },
  CANCELLED: { label: 'Cancelada', cls: 'badge-off' },
  EXPIRED: { label: 'Caducada', cls: 'badge-off' },
};
const OPEN: AuthorizationStatus[] = ['PENDING', 'APPROVED', 'PARTIALLY_APPROVED'];

const q = (n: number | null, a: Authorization) =>
  a.quantityTracking === 'NOT_TRACKED' || n === null ? '' : `${n.toLocaleString('es-ES', { maximumFractionDigits: 4 })} ${a.unitCode}`;
const owner = (a: Authorization) =>
  a.projectCode ? `proyecto ${a.projectCode} · ${a.projectName}${a.byContainer ? ' (su contenedor)' : ''}`
    : a.responsibleName ? a.responsibleName : 'material restringido de taller';

function Crumbs({ current, parent }: { current: string; parent?: boolean }) {
  return (
    <nav className="crumbs">
      <a href="#/inicio">Inicio</a>
      {parent && (<span><i>›</i><a href="#/autorizaciones">Autorizaciones</a></span>)}
      <span><i>›</i><strong>{current}</strong></span>
    </nav>
  );
}

export function AuthorizationsPage() {
  const [scope, setScope] = useState<'todo' | 'mine' | 'all'>('mine');
  const [show, setShow] = useState<'open' | 'closed'>('open');
  const [data, setData] = useState<{ items: Authorization[]; toDecide: number; canSeeAll: boolean } | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [first, setFirst] = useState(true);

  const load = useCallback(() => api.authorizations(scope).then((d) => {
    // La primera vez, si hay algo que decidir, se abre directamente esa lista.
    if (first && scope === 'mine' && d.toDecide > 0) {
      setFirst(false);
      setScope('todo');
      return;
    }
    setFirst(false);
    setData(d);
  }).catch((e) => setError(errorMessage(e))), [scope, first]);
  useEffect(() => {
    setData(null);
    void load();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [scope]);

  const items = (data?.items ?? []).filter((a) => (show === 'open' ? OPEN.includes(a.status) : !OPEN.includes(a.status)));

  return (
    <>
      <Crumbs current="Autorizaciones" />
      <div className="page-head">
        <div>
          <h2>Autorizaciones</h2>
          <p className="muted nomargin">
            Para usar material reservado a otro proyecto o persona. Se pide desde «Retirar», «Trasladar» o «Prestar» cuando el sistema
            dice que está reservado.
          </p>
        </div>
      </div>
      {error && <p className="alert alert-error">{error}</p>}
      <div className="filters-row">
        <div className="segbar" role="group" aria-label="Cuáles">
          <button className={scope === 'todo' ? 'on' : ''} onClick={() => setScope('todo')}>
            Me toca decidir{data && data.toDecide > 0 ? ` (${data.toDecide})` : ''}
          </button>
          <button className={scope === 'mine' ? 'on' : ''} onClick={() => setScope('mine')}>Las que he pedido</button>
          {data?.canSeeAll && <button className={scope === 'all' ? 'on' : ''} onClick={() => setScope('all')}>Todas</button>}
        </div>
        <div className="segbar" role="group" aria-label="Estado">
          <button className={show === 'open' ? 'on' : ''} onClick={() => setShow('open')}>En curso</button>
          <button className={show === 'closed' ? 'on' : ''} onClick={() => setShow('closed')}>Cerradas</button>
        </div>
      </div>
      {data === null ? (
        <p className="muted">Cargando…</p>
      ) : items.length === 0 ? (
        <p className="muted">{scope === 'todo' && show === 'open' ? 'No tienes nada que decidir.' : 'No hay solicitudes aquí.'}</p>
      ) : (
        <div className="list">
          {items.map((a) => (
            <button key={a.id} className={`item ${a.status === 'PENDING' && scope === 'todo' ? 'item-todo' : ''}`} onClick={() => navigate(`autorizacion/${a.id}`)}>
              <span className="item-main">
                <strong>{q(a.quantityRequested, a)}{a.quantityTracking !== 'NOT_TRACKED' ? ' · ' : ''}{a.description}</strong>
                <span><span className="mono">{a.code}</span> · en {a.placeCode} · reservado para {owner(a)}</span>
                <small className="muted">
                  {scope !== 'mine' && `Pide ${a.requester} · `}{formatDate(a.createdAt)} · {a.reason}
                  {(a.status === 'APPROVED' || a.status === 'PARTIALLY_APPROVED') && a.expiresAt && ` · vale hasta el ${formatDate(a.expiresAt)}`}
                </small>
              </span>
              <span className="item-meta"><span className={`badge ${STATUS[a.status].cls}`}>{STATUS[a.status].label}</span></span>
            </button>
          ))}
        </div>
      )}
    </>
  );
}

export function AuthorizationPage({ authorizationId }: { authorizationId: string }) {
  const [data, setData] = useState<{ item: Authorization; canDecide: boolean; canCancel: boolean } | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [mode, setMode] = useState<'none' | 'approve' | 'reject'>('none');
  const [qty, setQty] = useState('');
  const [comment, setComment] = useState('');
  const [busy, setBusy] = useState(false);

  const load = useCallback(() => api.authorization(authorizationId).then((d) => {
    setData(d);
    setQty(d.item.quantityRequested.toLocaleString('es-ES', { maximumFractionDigits: 4, useGrouping: false }));
  }).catch((e) => setError(errorMessage(e))), [authorizationId]);
  useEffect(() => {
    void load();
  }, [load]);

  const act = async (fn: () => Promise<unknown>, text: string) => {
    setBusy(true);
    setError(null);
    try {
      await fn();
      setMode('none');
      setComment('');
      await load();
      setNotice(text);
    } catch (e) {
      setError(errorMessage(e));
    } finally {
      setBusy(false);
    }
  };

  if (!data) return error ? <p className="alert alert-error">{error}</p> : <p className="muted">Cargando…</p>;
  const a = data.item;
  const tracked = a.quantityTracking !== 'NOT_TRACKED';
  const left = a.quantityAuthorized !== null ? a.quantityAuthorized - a.quantityUsed : null;

  return (
    <>
      <Crumbs current={a.code} parent />
      <div className="page-head">
        <div>
          <h2>{a.code} <span className={`badge ${STATUS[a.status].cls}`}>{STATUS[a.status].label}</span></h2>
          <p className="muted nomargin">{tracked ? `${q(a.quantityRequested, a)} de ` : ''}{a.description} · en {a.placeCode}</p>
        </div>
      </div>
      {notice && <p className="alert alert-ok">{notice}</p>}
      {error && <p className="alert alert-error">{error}</p>}

      {data.canDecide && mode === 'none' && (
        <div className="toolbar">
          <button className="btn btn-primary" onClick={() => setMode('approve')}>Autorizar</button>
          <button className="btn btn-danger" onClick={() => setMode('reject')}>Rechazar</button>
        </div>
      )}
      {mode === 'approve' && (
        <div className="card form">
          <h3>Autorizar</h3>
          {tracked && (
            <>
              <span className="field-l">Cuánto autorizas (pide {q(a.quantityRequested, a)})</span>
              <QtyStepper value={qty} onChange={setQty} decimals={4} unit={a.unitCode} />
            </>
          )}
          <label className="field" style={{ marginTop: '0.8rem' }}>
            <span>Comentario <span className="muted">(opcional)</span></span>
            <input value={comment} onChange={(e) => setComment(e.target.value)} maxLength={500} />
          </label>
          <div className="actions">
            <button className="btn" onClick={() => setMode('none')}>Volver</button>
            <button className="btn btn-primary" disabled={busy || (tracked && !parseNumber(qty))}
              onClick={() => void act(() => api.decideAuthorization(a.id, { approve: true, quantity: tracked ? parseNumber(qty) : undefined, comment: comment.trim() || undefined }), 'Autorizada. Se ha avisado a quien la pidió.')}>
              Autorizar
            </button>
          </div>
        </div>
      )}
      {mode === 'reject' && (
        <div className="card form">
          <h3>Rechazar</h3>
          <label className="field">
            <span>Motivo (se le envía a quien la pidió)</span>
            <input value={comment} onChange={(e) => setComment(e.target.value)} maxLength={500} autoFocus />
          </label>
          <div className="actions">
            <button className="btn" onClick={() => setMode('none')}>Volver</button>
            <button className="btn btn-primary" disabled={busy || !comment.trim()}
              onClick={() => void act(() => api.decideAuthorization(a.id, { approve: false, comment: comment.trim() }), 'Rechazada. Se ha avisado a quien la pidió.')}>
              Rechazar
            </button>
          </div>
        </div>
      )}

      <section className="card">
        <dl className="facts">
          <dt>Pide</dt><dd>{a.requester} · {formatDateTime(a.createdAt)}</dd>
          <dt>Para qué</dt><dd>{a.reason}</dd>
          <dt>Contenido</dt><dd><a href={`#/contenido/${a.materialId}`}>{a.internalRef}</a> · {a.description}{a.lotCode ? ` · lote ${a.lotCode}` : ''}</dd>
          <dt>Dónde</dt><dd>{a.containerId ? <a href={`#/contenedor/${a.containerId}`}>{a.placeCode}</a> : <a href={`#/almacen/${a.locationId}`}>{a.placeCode}</a>}</dd>
          <dt>Reservado para</dt><dd>{owner(a)}</dd>
          {tracked && (<><dt>Pedido</dt><dd>{q(a.quantityRequested, a)}</dd></>)}
          {a.decidedAt && (
            <>
              <dt>{a.status === 'REJECTED' ? 'Rechazada por' : 'Autorizada por'}</dt>
              <dd>{a.decidedBy} · {formatDateTime(a.decidedAt)}{a.decisionComment ? ` · ${a.decisionComment}` : ''}</dd>
            </>
          )}
          {a.quantityAuthorized !== null && tracked && (<><dt>Autorizado</dt><dd>{q(a.quantityAuthorized, a)} · usado {q(a.quantityUsed, a)}</dd></>)}
          {a.expiresAt && a.status !== 'REJECTED' && (<><dt>Vale hasta</dt><dd>{formatDateTime(a.expiresAt)}</dd></>)}
          {a.cancelledBy && (<><dt>Cancelada por</dt><dd>{a.cancelledBy}</dd></>)}
        </dl>
      </section>

      {(a.status === 'APPROVED' || a.status === 'PARTIALLY_APPROVED') && a.requesterId && (
        <p className="alert alert-info">
          {tracked && left !== null ? `Quedan ${q(left, a)} por usar. ` : ''}
          Para usarlo, ve a {a.placeCode} y pulsa «Retirar», «Trasladar» o «Prestar» como siempre: el sistema tendrá en cuenta esta autorización.
        </p>
      )}
      {data.canCancel && (
        <button className="btn btn-ghost" disabled={busy} onClick={() => void act(() => api.cancelAuthorization(a.id), 'Solicitud cancelada.')}>
          Cancelar solicitud
        </button>
      )}
    </>
  );
}
