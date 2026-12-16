/**
 * Material reservado y autorizaciones (Fase 4).
 *
 * Un contenido puede estar reservado de dos formas:
 *   - por una asignación restringida (stock_allocation) a un proyecto, a una
 *     persona o a ambos;
 *   - por estar dentro de un contenedor de un proyecto.
 * Lo pueden usar sin pedir permiso sus dueños (responsables del proyecto, la
 * persona) y los responsables de almacén. Cualquier otro necesita una
 * autorización aprobada (withdrawal_request), que se gasta al usarlo.
 */
import type pg from 'pg';
import { AppError } from '../errors.js';
import { freeFor, projectOfContainer, reserve, type Balance, type MaterialInfo } from './stock.js';

type User = { id: string; permissions: string[] };

const fmt = (n: number | null, unit: string) =>
  n === null ? '' : `${n.toLocaleString('es-ES', { maximumFractionDigits: 4 })} ${unit}`;

/** Marca como caducadas las autorizaciones vencidas que no se han gastado del todo. */
export async function expireAuthorizations(db: pg.PoolClient | pg.Pool): Promise<void> {
  await db.query(
    `UPDATE withdrawal_request SET status = 'EXPIRED', closed_at = now()
      WHERE status IN ('APPROVED', 'PARTIALLY_APPROVED') AND expires_at < now()`,
  );
}

/** Lo que este usuario tiene autorizado y sin gastar sobre este contenido en este sitio. */
export async function authorizedQty(c: pg.PoolClient, userId: string, bal: Balance): Promise<number> {
  const r = await c.query(
    `SELECT coalesce(sum(quantity_authorized - quantity_used), 0)::float AS n
       FROM withdrawal_request
      WHERE requester_id = $1 AND status IN ('APPROVED', 'PARTIALLY_APPROVED') AND expires_at > now()
        AND material_id = $2 AND lot_id IS NOT DISTINCT FROM $3
        AND container_id IS NOT DISTINCT FROM $4 AND location_id IS NOT DISTINCT FROM $5`,
    [userId, bal.materialId, bal.lotId, bal.containerId, bal.locationId],
  );
  return r.rows[0].n;
}

/** Gasta autorizaciones (las más antiguas primero) y libera esa cantidad de su reserva. */
async function consume(c: pg.PoolClient, userId: string, bal: Balance, amount: number): Promise<string[]> {
  const rows = (await c.query(
    `SELECT id, stock_allocation_id, (quantity_authorized - quantity_used)::float AS left,
            'AUT-' || lpad(request_number::text, 6, '0') AS code
       FROM withdrawal_request
      WHERE requester_id = $1 AND status IN ('APPROVED', 'PARTIALLY_APPROVED') AND expires_at > now()
        AND material_id = $2 AND lot_id IS NOT DISTINCT FROM $3
        AND container_id IS NOT DISTINCT FROM $4 AND location_id IS NOT DISTINCT FROM $5
      ORDER BY expires_at, created_at FOR UPDATE`,
    [userId, bal.materialId, bal.lotId, bal.containerId, bal.locationId],
  )).rows as Array<{ id: string; stock_allocation_id: string | null; left: number; code: string }>;
  const used: string[] = [];
  let rest = amount;
  for (const r of rows) {
    if (rest <= 1e-9) break;
    const t = Math.min(r.left, rest);
    rest -= t;
    used.push(r.code);
    await c.query(
      `UPDATE withdrawal_request
          SET quantity_used = quantity_used + $2,
              status = CASE WHEN quantity_used + $2 >= quantity_authorized - 1e-9 THEN 'FULFILLED' ELSE status END,
              closed_at = CASE WHEN quantity_used + $2 >= quantity_authorized - 1e-9 THEN now() ELSE closed_at END
        WHERE id = $1`,
      [r.id, t],
    );
    // Lo usado con autorización deja de estar reservado.
    if (r.stock_allocation_id) {
      await c.query(
        `UPDATE stock_allocation SET quantity = GREATEST(0, quantity - $2), updated_at = now() WHERE id = $1`,
        [r.stock_allocation_id, t],
      );
    }
  }
  return used;
}

/**
 * Comprueba lo reservado antes de retirar, trasladar o prestar. Si hace falta
 * autorización y la hay, la gasta. Devuelve cuánto se ha usado con autorización
 * y sus códigos. Si no se puede, lanza un error que la web ofrece convertir en
 * una solicitud de autorización.
 */
export async function guardReserved(
  c: pg.PoolClient, user: User, bal: Balance, m: MaterialInfo, quantity: number | null, verb: string,
): Promise<{ viaAuthorization: number; codes: string[] }> {
  const none = { viaAuthorization: 0, codes: [] as string[] };
  if (user.permissions.includes('project.manage')) return none;

  // Reservado por estar en un contenedor del proyecto.
  const project = await projectOfContainer(c, bal.containerId);
  let containerBlocked = false;
  if (project) {
    const r = await c.query(`SELECT 1 FROM project_member WHERE project_id = $1 AND user_id = $2 AND role = 'RESPONSIBLE'`, [project.id, user.id]);
    containerBlocked = !r.rowCount;
  }

  let need: number;
  const tracked = m.tracking !== 'NOT_TRACKED' && quantity !== null && bal.quantity !== null;
  if (!tracked) {
    need = containerBlocked ? 1 : 0;
  } else if (containerBlocked) {
    need = Math.min(quantity!, bal.quantity!);
  } else {
    const free = (await freeFor(c, bal, user)) ?? bal.quantity!;
    need = free >= bal.quantity! ? 0 : Math.max(0, Math.min(quantity!, bal.quantity!) - free);
  }
  if (need <= 1e-9) return none;

  await expireAuthorizations(c);
  const auth = await authorizedQty(c, user.id, bal);
  if (auth + 1e-9 < need) {
    if (containerBlocked) {
      throw new AppError(
        403, 'MATERIAL_RESERVADO',
        `Está reservado para el proyecto ${project!.code} · ${project!.name}: solo sus responsables pueden ${verb}lo. Puedes pedirles autorización`,
      );
    }
    const free = tracked ? Math.max(0, Math.min(quantity!, bal.quantity!) - need) : 0;
    throw new AppError(
      409, 'MATERIAL_RESTRINGIDO',
      (free > 0
        ? `Solo ${fmt(free, m.unitCode)} están libres; el resto está reservado para un proyecto o una persona`
        : 'Está reservado para un proyecto o una persona')
        + (auth > 0 ? `. Tu autorización cubre ${fmt(auth, m.unitCode)}` : '')
        + '. Puedes pedir autorización a su responsable',
    );
  }
  // En lo que no se cuenta, la autorización se gasta entera.
  const codes = await consume(c, user.id, bal, tracked ? need : auth);
  return { viaAuthorization: need, codes };
}

/**
 * Al trasladar, lo reservado viaja con el contenido (antes se quedaba en el
 * origen). Se lleva primero lo reservado para quien traslada, después lo libre
 * y, si hace falta (responsables de almacén), lo reservado para otros.
 * Lo usado con autorización ya no está reservado y no viaja.
 * Hay que llamarla ANTES de mover el contenido; devuelve qué reservar en el destino.
 */
export async function planReservedMove(
  c: pg.PoolClient, user: User, bal: Balance, quantity: number, viaAuthorization: number,
): Promise<Array<{ projectId: string | null; responsibleUserId: string | null; quantity: number }>> {
  if (bal.quantity === null) return [];
  const allocs = (await c.query(
    `SELECT a.id, a.project_id, a.responsible_user_id, a.quantity::float AS quantity,
            (a.responsible_user_id = $2 OR EXISTS (
               SELECT 1 FROM project_member pm WHERE pm.project_id = a.project_id AND pm.user_id = $2 AND pm.role = 'RESPONSIBLE')) AS mine
       FROM stock_allocation a
      WHERE a.stock_balance_id = $1 AND a.availability = 'RESTRICTED' AND a.quantity > 0
      ORDER BY a.created_at FOR UPDATE`,
    [bal.id, user.id],
  )).rows as Array<{ id: string; project_id: string | null; responsible_user_id: string | null; quantity: number; mine: boolean }>;
  if (!allocs.length) return [];

  const reserved = allocs.reduce((s, a) => s + a.quantity, 0);
  let rest = quantity - viaAuthorization;
  let unreserved = Math.max(0, bal.quantity - reserved - viaAuthorization);
  const moves: Array<{ a: (typeof allocs)[number]; t: number }> = [];
  for (const a of allocs.filter((x) => x.mine)) {
    if (rest <= 1e-9) break;
    const t = Math.min(a.quantity, rest);
    moves.push({ a, t });
    rest -= t;
  }
  const fromFree = Math.min(unreserved, rest);
  rest -= fromFree;
  unreserved -= fromFree;
  for (const a of allocs.filter((x) => !x.mine)) {
    if (rest <= 1e-9) break;
    const t = Math.min(a.quantity, rest);
    moves.push({ a, t });
    rest -= t;
  }
  for (const { a, t } of moves) {
    await c.query(`UPDATE stock_allocation SET quantity = GREATEST(0, quantity - $2), updated_at = now() WHERE id = $1`, [a.id, t]);
  }
  return moves.filter((x) => x.t > 1e-9).map(({ a, t }) => ({ projectId: a.project_id, responsibleUserId: a.responsible_user_id, quantity: t }));
}

/** Aplica en el destino las reservas que viajan con el traslado. */
export async function applyReservedMove(
  c: pg.PoolClient, to: { materialId: string; lotId: string | null; containerId: string | null; locationId: string | null },
  moves: Array<{ projectId: string | null; responsibleUserId: string | null; quantity: number }>,
): Promise<void> {
  for (const mv of moves) await reserve(c, to, mv.quantity, { projectId: mv.projectId, responsibleUserId: mv.responsibleUserId });
}
