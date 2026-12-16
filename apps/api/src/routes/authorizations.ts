/**
 * Autorizaciones para usar lo reservado (Fase 4).
 *
 * Quien necesita algo reservado para otro proyecto o persona lo pide. Lo
 * deciden sus dueños (ver sga_can_authorize en la migración 0027). Lo
 * autorizado se gasta al retirar, trasladar o prestar (inventory/reserved.ts).
 */
import type { FastifyInstance, FastifyRequest } from 'fastify';
import type pg from 'pg';
import { writeAudit } from '../audit.js';
import { requireAuth, requirePermission } from '../auth/guard.js';
import { withTransaction } from '../db/tx.js';
import { badRequest, conflict, forbidden, notFound } from '../errors.js';
import { expireAuthorizations } from '../inventory/reserved.js';
import { getMaterial, lockBalance, placeCode, projectOfContainer } from '../inventory/stock.js';
import { getParameter } from '../warehouse/queries.js';

const uuid = { type: 'string', format: 'uuid' } as const;
const idParams = { type: 'object', required: ['id'], properties: { id: uuid } } as const;
const text = (max: number) => ({ type: 'string', maxLength: max }) as const;

export const AUTH_SELECT = `
  SELECT r.id, 'AUT-' || lpad(r.request_number::text, 6, '0') AS code, r.status,
         r.material_id AS "materialId", m.internal_ref AS "internalRef", m.description, m.unit_code AS "unitCode",
         m.quantity_tracking AS "quantityTracking", lt.lot_code AS "lotCode",
         r.container_id AS "containerId", r.location_id AS "locationId", coalesce(k.code, sl.code) AS "placeCode",
         r.project_id AS "projectId", p.code AS "projectCode", p.name AS "projectName",
         r.responsible_user_id AS "responsibleUserId", ru.full_name AS "responsibleName", r.by_container AS "byContainer",
         r.quantity_requested::float AS "quantityRequested", r.quantity_authorized::float AS "quantityAuthorized",
         r.quantity_used::float AS "quantityUsed", r.reason,
         r.requester_id AS "requesterId", rq.full_name AS "requester", r.created_at AS "createdAt",
         r.decided_at AS "decidedAt", au.full_name AS "decidedBy", wa.comment AS "decisionComment",
         r.expires_at AS "expiresAt", r.closed_at AS "closedAt", cu.full_name AS "cancelledBy"
    FROM withdrawal_request r
    JOIN material m ON m.id = r.material_id
    JOIN app_user rq ON rq.id = r.requester_id
    LEFT JOIN material_lot lt ON lt.id = r.lot_id
    LEFT JOIN container k ON k.id = r.container_id
    LEFT JOIN storage_location sl ON sl.id = r.location_id
    LEFT JOIN project p ON p.id = r.project_id
    LEFT JOIN app_user ru ON ru.id = r.responsible_user_id
    LEFT JOIN withdrawal_authorization wa ON wa.request_id = r.id
    LEFT JOIN app_user au ON au.id = wa.authorizer_id
    LEFT JOIN app_user cu ON cu.id = r.cancelled_by`;

const ORDER = `ORDER BY CASE r.status WHEN 'PENDING' THEN 0 WHEN 'APPROVED' THEN 1 WHEN 'PARTIALLY_APPROVED' THEN 1 ELSE 2 END, r.created_at DESC LIMIT 300`;

const fmt = (n: number, unit: string) => `${n.toLocaleString('es-ES', { maximumFractionDigits: 4 })} ${unit}`;
const ddmm = (d: Date) => d.toLocaleDateString('es-ES', { day: '2-digit', month: '2-digit', year: 'numeric', timeZone: 'Europe/Madrid' });

/** Quién puede decidir una solicitud: dueños del proyecto o la persona, o autorizadores generales. */
async function deciders(c: pg.PoolClient, requestId: string): Promise<string[]> {
  const r = await c.query(
    `SELECT u.id FROM app_user u WHERE u.active AND u.deleted_at IS NULL AND sga_can_authorize($1, u.id)`,
    [requestId],
  );
  return r.rows.map((x) => x.id);
}

async function notify(c: pg.PoolClient, users: string[], requestId: string, message: string, from: string) {
  for (const u of new Set(users)) {
    if (u === from) continue;
    await c.query(`INSERT INTO notification (user_id, withdrawal_request_id, message, created_by) VALUES ($1, $2, $3, $4)`, [u, requestId, message, from]);
  }
}

const canReadAll = (request: FastifyRequest) => request.user!.permissions.includes('request.read_all');

export function authorizationRoutes(app: FastifyInstance, deps: { pool: pg.Pool }) {
  const { pool } = deps;

  app.get(
    '/api/authorizations',
    {
      preHandler: requireAuth(),
      schema: {
        querystring: {
          type: 'object', additionalProperties: false,
          properties: { scope: { type: 'string', enum: ['mine', 'todo', 'all'], default: 'mine' } },
        },
      },
    },
    async (request) => {
      await expireAuthorizations(pool);
      const { scope } = request.query as { scope: 'mine' | 'todo' | 'all' };
      const uid = request.user!.id;
      const r = scope === 'todo'
        ? await pool.query(`${AUTH_SELECT} WHERE sga_can_authorize(r.id, $1) ${ORDER}`, [uid])
        : scope === 'all' && canReadAll(request)
          ? await pool.query(`${AUTH_SELECT} ${ORDER}`)
          : await pool.query(`${AUTH_SELECT} WHERE r.requester_id = $1 ${ORDER}`, [uid]);
      const todo = await pool.query(
        `SELECT count(*)::int AS n FROM withdrawal_request r WHERE r.status = 'PENDING' AND sga_can_authorize(r.id, $1)`, [uid],
      );
      return { items: r.rows, toDecide: todo.rows[0].n, canSeeAll: canReadAll(request) };
    },
  );

  app.get('/api/authorizations/count', { preHandler: requireAuth() }, async (request) => {
    const r = await pool.query(
      `SELECT count(*) FILTER (WHERE r.status = 'PENDING' AND sga_can_authorize(r.id, $1))::int AS "toDecide",
              count(*) FILTER (WHERE r.requester_id = $1 AND r.status IN ('APPROVED', 'PARTIALLY_APPROVED') AND r.expires_at > now())::int AS "mineReady"
         FROM withdrawal_request r`,
      [request.user!.id],
    );
    return r.rows[0];
  });

  app.get('/api/authorizations/:id', { preHandler: requireAuth(), schema: { params: idParams } }, async (request) => {
    const { id } = request.params as { id: string };
    await expireAuthorizations(pool);
    const r = await pool.query(`${AUTH_SELECT} WHERE r.id = $1`, [id]);
    const item = r.rows[0];
    if (!item) throw notFound('La solicitud de autorización no existe');
    const can = (await pool.query(`SELECT sga_can_authorize($1, $2) AS ok`, [id, request.user!.id])).rows[0].ok as boolean;
    if (item.requesterId !== request.user!.id && !can && !canReadAll(request)) throw forbidden();
    return {
      item,
      canDecide: can && item.status === 'PENDING',
      canCancel: item.requesterId === request.user!.id && ['PENDING', 'APPROVED', 'PARTIALLY_APPROVED'].includes(item.status),
    };
  });

  // Pedir autorización sobre un contenido en un sitio.
  app.post(
    '/api/authorizations',
    {
      preHandler: requirePermission('request.create'),
      schema: {
        body: {
          type: 'object', required: ['balanceId', 'reason'], additionalProperties: false,
          properties: {
            balanceId: uuid,
            quantity: { type: 'number', exclusiveMinimum: 0, maximum: 1e12 },
            reason: { type: 'string', minLength: 1, maxLength: 500 },
          },
        },
      },
    },
    async (request, reply) => {
      const b = request.body as { balanceId: string; quantity?: number; reason: string };
      if (!b.reason.trim()) throw badRequest('Indica para qué lo necesitas', 'FALTA_MOTIVO');
      const user = request.user!;
      const out = await withTransaction(pool, async (c) => {
        const bal = await lockBalance(c, b.balanceId);
        const m = await getMaterial(c, bal.materialId);
        const code = await placeCode(c, bal.containerId, bal.locationId);
        const tracked = m.tracking !== 'NOT_TRACKED' && bal.quantity !== null;
        const quantity = tracked ? (b.quantity ?? bal.quantity!) : 1;
        if (tracked && quantity > bal.quantity! + 1e-9) throw conflict(`Solo hay ${fmt(bal.quantity!, m.unitCode)} en ${code}`, 'STOCK_INSUFICIENTE');

        // ¿Qué lo bloquea para esta persona? Primero el contenedor del proyecto; después la asignación más grande ajena.
        let projectId: string | null = null;
        let responsibleUserId: string | null = null;
        let allocationId: string | null = null;
        let byContainer = false;
        const project = await projectOfContainer(c, bal.containerId);
        if (project && !(await c.query(`SELECT 1 FROM project_member WHERE project_id = $1 AND user_id = $2 AND role = 'RESPONSIBLE'`, [project.id, user.id])).rowCount) {
          projectId = project.id;
          byContainer = true;
        } else {
          const a = (await c.query(
            `SELECT a.id, a.project_id, a.responsible_user_id
               FROM stock_allocation a
              WHERE a.stock_balance_id = $1 AND a.availability = 'RESTRICTED' AND a.quantity > 0
                AND a.responsible_user_id IS DISTINCT FROM $2
                AND NOT EXISTS (SELECT 1 FROM project_member pm WHERE pm.project_id = a.project_id AND pm.user_id = $2 AND pm.role = 'RESPONSIBLE')
              ORDER BY a.quantity DESC LIMIT 1`,
            [bal.id, user.id],
          )).rows[0];
          if (!a) throw conflict('No está reservado para otros: lo puedes usar sin pedir autorización', 'NO_HACE_FALTA');
          allocationId = a.id;
          projectId = a.project_id;
          responsibleUserId = a.responsible_user_id;
        }

        const r = await c.query(
          `INSERT INTO withdrawal_request (requester_id, stock_allocation_id, material_id, lot_id, container_id, location_id,
                                           project_id, responsible_user_id, by_container, quantity_requested, reason)
           VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11)
           RETURNING id, 'AUT-' || lpad(request_number::text, 6, '0') AS code`,
          [user.id, allocationId, bal.materialId, bal.lotId, bal.containerId, bal.locationId, projectId, responsibleUserId,
            byContainer, quantity, b.reason.trim()],
        );
        const { id, code: reqCode } = r.rows[0];
        const who = await deciders(c, id);
        const what = tracked ? `${fmt(quantity, m.unitCode)} de ${m.description}` : m.description;
        await notify(c, who, id, `${user.fullName} pide autorización para usar ${what} de ${code}: ${b.reason.trim()}`, user.id);
        await writeAudit(c, {
          userId: user.id, action: 'autorizacion.solicitud', entityType: 'withdrawal_request', entityId: id,
          after: { codigo: reqCode, material: m.internalRef, sitio: code, cantidad: quantity, motivo: b.reason.trim() },
          ip: request.ip, requestId: request.id,
        });
        if (!who.length) {
          return { id, code: reqCode, warning: 'No hay nadie activo que pueda autorizarlo. Habla con el responsable de almacén.' };
        }
        return { id, code: reqCode, warning: null };
      });
      reply.code(201);
      return out;
    },
  );

  // Decidir: aprobar todo, una parte o rechazar.
  app.post(
    '/api/authorizations/:id/decide',
    {
      preHandler: requireAuth(),
      schema: {
        params: idParams,
        body: {
          type: 'object', required: ['approve'], additionalProperties: false,
          properties: { approve: { type: 'boolean' }, quantity: { type: 'number', exclusiveMinimum: 0, maximum: 1e12 }, comment: text(500) },
        },
      },
    },
    async (request) => {
      const { id } = request.params as { id: string };
      const b = request.body as { approve: boolean; quantity?: number; comment?: string };
      const user = request.user!;
      return withTransaction(pool, async (c) => {
        const req = (await c.query(`SELECT * FROM withdrawal_request WHERE id = $1 FOR UPDATE`, [id])).rows[0];
        if (!req) throw notFound('La solicitud de autorización no existe');
        if (req.status !== 'PENDING') throw conflict('Esta solicitud ya está decidida', 'AUTORIZACION_DECIDIDA');
        if (req.requester_id === user.id) throw forbidden('No puedes autorizar tu propia solicitud');
        if (!(await c.query(`SELECT sga_can_authorize($1, $2) AS ok`, [id, user.id])).rows[0].ok) {
          throw forbidden('Solo los responsables de lo reservado pueden decidir esta solicitud');
        }
        if (!b.approve && !b.comment?.trim()) throw badRequest('Indica por qué se rechaza', 'FALTA_MOTIVO');
        const requested = Number(req.quantity_requested);
        const qty = b.approve ? (b.quantity ?? requested) : null;
        if (qty !== null && qty > requested + 1e-9) throw badRequest('No se puede autorizar más de lo pedido');
        const decision = !b.approve ? 'REJECTED' : qty! < requested - 1e-9 ? 'PARTIALLY_APPROVED' : 'APPROVED';
        await c.query(
          `INSERT INTO withdrawal_authorization (request_id, authorizer_id, decision, quantity_authorized, comment)
           VALUES ($1, $2, $3, $4, $5)`,
          [id, user.id, decision, decision === 'APPROVED' ? requested : qty, b.comment?.trim() || null],
        );
        const days = Number(await getParameter(c, 'authorization.valid_days', 7)) || 7;
        const expires = new Date(Date.now() + days * 86_400_000);
        await c.query(
          `UPDATE withdrawal_request
              SET status = $2, decided_at = now(),
                  quantity_authorized = $3, expires_at = $4,
                  closed_at = CASE WHEN $2 = 'REJECTED' THEN now() END
            WHERE id = $1`,
          [id, decision, decision === 'REJECTED' ? null : decision === 'APPROVED' ? requested : qty, decision === 'REJECTED' ? null : expires],
        );
        const item = (await c.query(`${AUTH_SELECT} WHERE r.id = $1`, [id])).rows[0];
        const tracked = item.quantityTracking !== 'NOT_TRACKED';
        const what = tracked ? `${fmt(decision === 'APPROVED' ? requested : qty ?? 0, item.unitCode)} de ${item.description}` : item.description;
        await notify(
          c, [req.requester_id], id,
          decision === 'REJECTED'
            ? `No se ha autorizado ${item.code} (${item.description} en ${item.placeCode}): ${b.comment!.trim()}`
            : `${decision === 'PARTIALLY_APPROVED' ? 'Autorizado en parte' : 'Autorizado'}: puedes usar ${what} de ${item.placeCode} hasta el ${ddmm(expires)}.${b.comment?.trim() ? ` ${b.comment.trim()}` : ''}`,
          user.id,
        );
        await writeAudit(c, {
          userId: user.id, action: decision === 'REJECTED' ? 'autorizacion.rechazada' : 'autorizacion.aprobada',
          entityType: 'withdrawal_request', entityId: id,
          after: { codigo: item.code, decision, cantidad: qty, comentario: b.comment ?? null }, ip: request.ip, requestId: request.id,
        });
        return { item };
      });
    },
  );

  // Cancelar: quien la pidió, mientras no se haya gastado del todo.
  app.post('/api/authorizations/:id/cancel', { preHandler: requireAuth(), schema: { params: idParams } }, async (request) => {
    const { id } = request.params as { id: string };
    return withTransaction(pool, async (c) => {
      const req = (await c.query(`SELECT requester_id, status, 'AUT-' || lpad(request_number::text, 6, '0') AS code FROM withdrawal_request WHERE id = $1 FOR UPDATE`, [id])).rows[0];
      if (!req) throw notFound('La solicitud de autorización no existe');
      if (req.requester_id !== request.user!.id) throw forbidden('Solo quien la pidió puede cancelarla');
      if (!['PENDING', 'APPROVED', 'PARTIALLY_APPROVED'].includes(req.status)) throw conflict('Esta solicitud ya está cerrada', 'AUTORIZACION_CERRADA');
      await c.query(`UPDATE withdrawal_request SET status = 'CANCELLED', closed_at = now(), cancelled_by = $2 WHERE id = $1`, [id, request.user!.id]);
      if (req.status === 'PENDING') {
        await c.query(`UPDATE notification SET read_at = coalesce(read_at, now()) WHERE withdrawal_request_id = $1`, [id]);
      }
      await writeAudit(c, {
        userId: request.user!.id, action: 'autorizacion.cancelada', entityType: 'withdrawal_request', entityId: id,
        after: { codigo: req.code }, ip: request.ip, requestId: request.id,
      });
      return { item: (await c.query(`${AUTH_SELECT} WHERE r.id = $1`, [id])).rows[0] };
    });
  });
}
