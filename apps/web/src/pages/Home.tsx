import { useEffect, useState } from 'react';
import { api, type User } from '../api';

interface Tile {
  icon: string;
  title: string;
  text: string;
  path: string;
  permission?: string;
}

interface Group {
  title: string;
  text: string;
  /** Si se pone, el bloque solo se enseña a quien tiene este permiso (además del de cada tarjeta). */
  permission?: string;
  tiles: Tile[];
}

/**
 * El inicio se ordena en bloques por función. Cada persona ve solo los bloques
 * y las tarjetas que le tocan según sus permisos: un usuario de taller no ve
 * «Control» ni «Administración».
 */
const GROUPS: Group[] = [
  {
    title: 'Día a día',
    text: 'lo que se hace a diario',
    tiles: [
      { icon: '📷', title: 'Escanear QR', text: '', path: 'escaner', permission: 'container.read' },
      { icon: '📥', title: 'Registrar entrada', text: 'Lo que llega al taller', path: 'entrada', permission: 'stock.receive' },
      { icon: '📤', title: 'Registrar salida', text: 'Lo que se va del taller', path: 'salida', permission: 'stock.withdraw' },
      { icon: '🔀', title: 'Mover contenedor', text: 'A otro sitio del taller', path: 'mover', permission: 'container.move' },
      { icon: '📬', title: 'Recepciones', text: 'Lo que falta por identificar', path: 'recepciones' },
      { icon: '🚚', title: 'Pre-recepciones', text: 'Avisar de lo que esperas que llegue', path: 'prerecepciones' },
      { icon: '🛒', title: 'Solicitud de compra', text: 'Pedir que se compre algo', path: 'compras', permission: 'purchase.request' },
      { icon: '🔓', title: 'Autorizaciones', text: 'Usar lo reservado para otros', path: 'autorizaciones', permission: 'stock.read' },
      { icon: '🔎', title: 'Buscador', text: 'Dónde está cada cosa', path: 'buscar', permission: 'location.read' },
    ],
  },
  {
    title: 'Inventario',
    text: 'consultar qué hay y dónde',
    tiles: [
      { icon: '🏭', title: 'Almacén', text: 'Ubicaciones y contenedores', path: 'almacen', permission: 'location.read' },
      { icon: '📦', title: 'Contenidos', text: 'Catálogo y cuánto hay', path: 'contenidos', permission: 'material.read' },
      { icon: '🔧', title: 'Préstamos', text: 'Quién tiene qué y hasta cuándo', path: 'prestamos', permission: 'stock.read' },
      { icon: '📁', title: 'Proyectos', text: 'Sus responsables y lo reservado', path: 'proyectos', permission: 'project.read' },
    ],
  },
  {
    title: 'Control',
    text: 'seguimiento y trazabilidad',
    permission: 'audit.read',
    tiles: [
      { icon: '🔁', title: 'Movimientos', text: 'Entradas, salidas, traslados y recuentos', path: 'movimientos', permission: 'movement.read_all' },
      { icon: '🕘', title: 'Auditoría', text: 'Quién hizo qué y cuándo', path: 'auditoria', permission: 'audit.read' },
    ],
  },
  {
    title: 'Administración',
    text: 'configuración del sistema',
    tiles: [
      { icon: '👥', title: 'Usuarios', text: 'Altas, roles y bajas', path: 'usuarios', permission: 'admin.users.manage' },
      { icon: '🏷️', title: 'Tipos', text: 'Prefijos y códigos', path: 'tipos', permission: 'admin.masterdata.manage' },
      { icon: '🗂️', title: 'Familias', text: 'Clasificación del catálogo', path: 'familias', permission: 'admin.masterdata.manage' },
    ],
  },
];

export function HomePage({ user }: { user: User }) {
  const can = (permission?: string) => !permission || user.permissions.includes(permission);
  const [pending, setPending] = useState<{ mine: number; received: number; total: number | null } | null>(null);
  const [purchases, setPurchases] = useState<{ toProcess: number | null; mineOpen: number } | null>(null);
  const [auths, setAuths] = useState<{ toDecide: number; mineReady: number } | null>(null);
  useEffect(() => {
    api.inboundCount().then(setPending).catch(() => undefined);
    api.purchasesCount().then(setPurchases).catch(() => undefined);
    api.authorizationsCount().then(setAuths).catch(() => undefined);
  }, []);
  // Compras ve lo que tiene por tramitar; los demás, sus solicitudes en curso.
  const purchaseCount = purchases ? (purchases.toProcess ?? purchases.mineOpen) : 0;

  // En la tarjeta de Recepciones: todas las pendientes para quien las gestiona; las suyas para los demás.
  const pendingCount = pending ? (pending.total ?? pending.mine + pending.received) : 0;
  const groups = GROUPS.filter((g) => can(g.permission))
    .map((g) => ({ ...g, tiles: g.tiles.filter((t) => can(t.permission)) }))
    .filter((g) => g.tiles.length > 0);

  const intro =
    pending && pending.total
      ? `Hay ${pending.total === 1 ? 'una recepción pendiente' : `${pending.total} recepciones pendientes`} de identificar en el almacén.`
      : 'Escanea una caja o una ubicación para ver qué hay y sacar o meter contenido.';

  return (
    <>
      <h2>Hola, {user.fullName.split(' ')[0]}</h2>
      <p className="muted">{intro}</p>
      {pending && pending.mine > 0 && (
        <a className="alert alert-warn todo-banner" href="#/recepciones">
          <span>
            Tienes <strong>{pending.mine === 1 ? 'una recepción' : `${pending.mine} recepciones`}</strong> por identificar: ha llegado algo a tu nombre.
          </span>
          <span className="btn btn-primary">Identificar</span>
        </a>
      )}

      {auths && auths.toDecide > 0 && (
        <a className="alert alert-warn todo-banner" href="#/autorizaciones">
          <span>
            Tienes <strong>{auths.toDecide === 1 ? 'una solicitud' : `${auths.toDecide} solicitudes`}</strong> para usar material reservado esperando tu decisión.
          </span>
          <span className="btn btn-primary">Decidir</span>
        </a>
      )}

      {groups.map((g) => (
        <section key={g.title} className="home-group">
          <h3>
            {g.title} <span>{g.text}</span>
          </h3>
          <div className="tiles">
            {g.tiles.map((t) => (
              <a key={t.title} className="tile tile-active" href={`#/${t.path}`}>
                <strong>
                  <span className="tile-icon" aria-hidden="true">{t.icon}</span>
                  {t.title}
                  {t.path === 'recepciones' && pendingCount > 0 && <b className="tile-count">{pendingCount}</b>}
                  {t.path === 'compras' && purchaseCount > 0 && <b className="tile-count">{purchaseCount}</b>}
                  {t.path === 'autorizaciones' && auths && auths.toDecide > 0 && <b className="tile-count">{auths.toDecide}</b>}
                </strong>
                {t.text !== '' && <span>
                  {t.path === 'prestamos' && !can('loan.read_all')
                    ? 'Lo que tienes prestado'
                    : t.path === 'proyectos' && !can('project.manage')
                      ? 'Los proyectos en los que estás'
                      : t.path === 'compras' && can('purchase.manage')
                        ? 'Aprobar y tramitar lo que se pide'
                        : t.text}
                </span>}
              </a>
            ))}
          </div>
        </section>
      ))}

      <p className="home-soon">Próximamente: Mapa del taller · Documentación y avisos por correo (fase 5)</p>
    </>
  );
}
