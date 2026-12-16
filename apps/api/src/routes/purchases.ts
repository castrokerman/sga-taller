/**
 * Solicitudes de compra (Fase 4).
 *
 * Cualquiera salvo el usuario de consulta pide una compra. El responsable de
 * compra la aprueba o la rechaza y la marca como pedida: entonces se crea una
 * pre-recepción a nombre de quien la pidió, y cuando el almacén la recibe la
 * solicitud pasa sola a «Recibida» (trigger de la migración 0026).
 */
import type { FastifyInstance, FastifyRequest } from 'fastify';
import type pg from 'pg';
import { writeAudit } from '../audit.js';
import { requireAuth, requirePermission } from '../auth/guard.js';
import { withTransaction } from '../db/tx.js';
import { badRequest, conflict, forbidden, notFound } from '../errors.js';
import { assertModule } from '../modules.js';

const uuid = { type: 'string', format: 'uuid' } as const;
const idParams = { type: 'object', required: ['id'], properties: { id: uuid } } as const;
const text = (max: number) => ({ type: 'string', maxLength: max }) as const;
const nullable = <T extends object>(s: T) => ({ anyOf: [s, { type: 'null' }] }) as const;

export const PURCHASE_SELECT = `
  SELECT r.id, r.number, 'SOL-' || lpad(r.number::text, 6, '0') AS code, r.status, r.area,
         r.material_id AS "materialId", m.internal_ref AS "materialRef",
         r.description, r.quantity::float AS quantity, r.unit,
         r.project_id AS "projectId", p.code AS "projectCode", p.name AS "projectName",
         r.needed_by AS "neededBy", r.suggested_supplier AS "suggestedSupplier", r.reference,
         r.estimated_price::float AS "estimatedPrice", r.reason,
         r.requested_by AS "requestedById", ru.full_name AS "requestedBy", r.created_at AS "createdAt",
         du.full_name AS "decidedBy", r.decided_at AS "decidedAt", r.decision_note AS "decisionNote",
         ou.full_name AS "orderedBy", r.ordered_at AS "orderedAt", r.supplier, r.order_ref AS "orderRef",
         r.expected_date AS "expectedDate",
         r.pre_receipt_id AS "preReceiptId",
         CASE WHEN r.pre_receipt_id IS NULL THEN NULL ELSE 'PRE-' || lpad(pr.number::text, 6, '0') END AS "preReceiptCode",
         pr.inbound_id AS "inboundId",
         r.received_at AS "receivedAt",
         cu.full_name AS "cancelledBy", r.cancelled_at AS "cancelledAt", r.cancel_reason AS "cancelReason",
         (r.status IN ('PENDING', 'APPROVED') AND r.needed_by IS NOT NULL AND r.needed_by < current_date)
           OR (r.status = 'ORDERED' AND r.expected_date IS NOT NULL AND r.expected_date < current_date) AS late
    FROM purchase_request r
    JOIN app_user ru ON ru.id = r.requested_by
    LEFT JOIN app_user du ON du.id = r.decided_by
    LEFT JOIN app_user ou ON ou.id = r.ordered_by
    LEFT JOIN app_user cu ON cu.id = r.cancelled_by
    LEFT JOIN material m ON m.id = r.material_id
    LEFT JOIN project p ON p.id = r.project_id
    LEFT JOIN pre_receipt pr ON pr.id = r.pre_receipt_id`;

const can = (request: FastifyRequest, p: string) => request.user!.permissions.includes(p);

interface Row {
  id: string;
  code: string;
  status: string;
  description: string;
  quantity: number;
  unit: string;
  requestedById: string;
  projectId: string | null;
  supplier: string | null;
  orderRef: string | null;
}

async function load(db: pg.Pool | pg.PoolClient, id: string, lock = false): Promise<Row> {
  const r = await db.query(`${PURCHASE_SELECT} WHERE r.id = $1${lock ? ' FOR UPDATE OF r' : ''}`, [id]);
  if (!r.rowCount) throw notFound('La solicitud de compra no existe');
  return r.rows[0];
}

/** Personas activas que tramitan compras. */
async function purchasers(c: pg.PoolClient): Promise<string[]> {
  const r = await c.query(
    `SELECT DISTINCT u.id FROM app_user u
       JOIN user_role ur ON ur.user_id = u.id
       JOIN role_permission rp ON rp.role_id = ur.role_id
       JOIN permission p ON p.id = rp.permission_id
      WHERE p.code = 'purchase.manage' AND u.active AND u.deleted_at IS NULL`,
  );
  return r.rows.map((x) => x.id);
}

async function notify(c: pg.PoolClient, users: string[], purchaseId: string, message: string, from: string) {
  for (const u of new Set(users)) {
    if (u === from) continue;
    await c.query(`INSERT INTO notification (user_id, purchase_id, message, created_by) VALUES ($1, $2, $3, $4)`, [u, purchaseId, message, from]);
  }
}

const qtyText = (r: Row) => `${Number(r.quantity).toLocaleString('es-ES')} ${r.unit}`;

export function purchaseRoutes(app: FastifyInstance, deps: { pool: pg.Pool }) {
  const { pool } = deps;

  // Con el módulo de compras desactivado, nada de esto responde.
  app.addHook('preHandler', async (request) => {
    if (request.url.startsWith('/api/purchases')) await assertModule(pool, 'purchases');
  });

  // Mis solicitudes o, para quien puede, todas.
  app.get(
    '/api/purchases',
    {
      preHandler: requireAuth(),
      schema: {
        querystring: {
          type: 'object', additionalProperties: false,
          properties: { scope: { type: 'string', enum: ['mine', 'all'], default: 'mine' } },
        },
      },
    },
    async (request) => {
      const { scope } = request.query as { scope: 'mine' | 'all' };
      const all = scope === 'all' && can(request, 'purchase.read_all');
      const order = `ORDER BY CASE r.status WHEN 'PENDING' THEN 0 WHEN 'APPROVED' THEN 1 WHEN 'ORDERED' THEN 2 ELSE 3 END, r.created_at DESC LIMIT 500`;
      const r = all
        ? await pool.query(`${PURCHASE_SELECT} ${order}`)
        : await pool.query(`${PURCHASE_SELECT} WHERE r.requested_by = $1 ${order}`, [request.user!.id]);
      return {
        items: r.rows,
        canSeeAll: can(request, 'purchase.read_all'),
        canManage: can(request, 'purchase.manage'),
        canRequest: can(request, 'purchase.request'),
      };
    },
  );

  // Para la tarjeta del inicio: lo que espera a compras y lo mío abierto.
  app.get('/api/purchases/count', { preHandler: requireAuth() }, async (request) => {
    const r = await pool.query(
      `SELECT count(*) FILTER (WHERE status IN ('PENDING', 'APPROVED'))::int AS "toProcess",
              count(*) FILTER (WHERE requested_by = $1 AND status IN ('PENDING', 'APPROVED', 'ORDERED'))::int AS "mineOpen"
         FROM purchase_request`,
      [request.user!.id],
    );
    const row = r.rows[0];
    return { toProcess: can(request, 'purchase.manage') ? row.toProcess : null, mineOpen: row.mineOpen };
  });

  app.get('/api/purchases/:id', { preHandler: requireAuth(), schema: { params: idParams } }, async (request) => {
    const { id } = request.params as { id: string };
    const item = await load(pool, id);
    const mine = item.requestedById === request.user!.id;
    if (!mine && !can(request, 'purchase.read_all')) throw forbidden('Solo puedes ver tus solicitudes de compra');
    const manage = can(request, 'purchase.manage');
    return {
      item,
      canManage: manage,
      canCancel: (mine && ['PENDING', 'APPROVED'].includes(item.status)) || (manage && ['PENDING', 'APPROVED', 'ORDERED'].includes(item.status)),
    };
  });

  app.post(
    '/api/purchases',
    {
      preHandler: requirePermission('purchase.request'),
      schema: {
        body: {
          type: 'object', required: ['description', 'quantity'], additionalProperties: false,
          properties: {
            area: { type: 'string', enum: ['TALLER', 'LABORATORIO', 'OTRO'] },
            materialId: nullable(uuid),
            description: { type: 'string', minLength: 1, maxLength: 500 },
            quantity: { type: 'number', exclusiveMinimum: 0, maximum: 1e9 },
            unit: { type: 'string', minLength: 1, maxLength: 20 },
            projectId: nullable(uuid),
            neededBy: nullable({ type: 'string', format: 'date' }),
            suggestedSupplier: text(150),
            reference: text(500),
            estimatedPrice: nullable({ type: 'number', minimum: 0, maximum: 1e9 }),
            reason: text(1000),
          },
        },
      },
    },
    async (request, reply) => {
      const b = request.body as {
        area?: string; materialId?: string | null; description: string; quantity: number; unit?: string; projectId?: string | null;
        neededBy?: string | null; suggestedSupplier?: string; reference?: string; estimatedPrice?: number | null; reason?: string;
      };
      if (!b.description.trim()) throw badRequest('Indica qué hay que comprar', 'FALTA_DESCRIPCION');
      const out = await withTransaction(pool, async (c) => {
        let unit = b.unit?.trim() || 'ud';
        if (b.materialId) {
          const m = await c.query(`SELECT m.unit_code AS unit FROM material m WHERE m.id = $1 AND m.deleted_at IS NULL`, [b.materialId]);
          if (!m.rowCount) throw badRequest('El contenido elegido no existe', 'CONTENIDO_NO_VALIDO');
          if (!b.unit) unit = m.rows[0].unit;
        }
        if (b.projectId && !(await c.query(`SELECT 1 FROM project WHERE id = $1 AND status <> 'CLOSED'`, [b.projectId])).rowCount) {
          throw badRequest('El proyecto no existe o está cerrado', 'PROYECTO_NO_VALIDO');
        }
        const r = await c.query(
          `INSERT INTO purchase_request (area, material_id, description, quantity, unit, project_id, needed_by,
                                         suggested_supplier, reference, estimated_price, reason, requested_by)
           VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12) RETURNING id`,
          [b.area ?? 'TALLER', b.materialId ?? null, b.description.trim(), b.quantity, unit, b.projectId ?? null, b.neededBy ?? null,
            b.suggestedSupplier?.trim() || null, b.reference?.trim() || null, b.estimatedPrice ?? null, b.reason?.trim() || null,
            request.user!.id],
        );
        const item = await load(c, r.rows[0].id);
        await notify(
          c, await purchasers(c), item.id,
          `Nueva solicitud de compra ${item.code} de ${request.user!.fullName}: ${qtyText(item)} de ${item.description}.`,
          request.user!.id,
        );
        await writeAudit(c, {
          userId: request.user!.id, action: 'compra.solicitud', entityType: 'purchase_request', entityId: item.id,
          after: { codigo: item.code, ...b }, ip: request.ip, requestId: request.id,
        });
        return item;
      });
      reply.code(201);
      return { item: out };
    },
  );

  // Aprobar o rechazar (solo compras).
  app.post(
    '/api/purchases/:id/decide',
    {
      preHandler: requirePermission('purchase.manage'),
      schema: {
        params: idParams,
        body: {
          type: 'object', required: ['approve'], additionalProperties: false,
          properties: { approve: { type: 'boolean' }, note: text(1000) },
        },
      },
    },
    async (request) => {
      const { id } = request.params as { id: string };
      const { approve, note } = request.body as { approve: boolean; note?: string };
      if (!approve && !note?.trim()) throw badRequest('Indica por qué se rechaza', 'FALTA_MOTIVO');
      return withTransaction(pool, async (c) => {
        const item = await load(c, id, true);
        const allowed = approve ? ['PENDING'] : ['PENDING', 'APPROVED'];
        if (!allowed.includes(item.status)) throw conflict(`La solicitud ${item.code} ya no se puede ${approve ? 'aprobar' : 'rechazar'}`, 'COMPRA_ESTADO');
        await c.query(
          `UPDATE purchase_request SET status = $2, decided_by = $3, decided_at = now(), decision_note = $4 WHERE id = $1`,
          [id, approve ? 'APPROVED' : 'REJECTED', request.user!.id, note?.trim() || null],
        );
        await notify(
          c, [item.requestedById], id,
          approve
            ? `Tu solicitud de compra ${item.code} (${item.description}) está aprobada.${note?.trim() ? ` ${note.trim()}` : ''}`
            : `Tu solicitud de compra ${item.code} (${item.description}) se ha rechazado: ${note!.trim()}`,
          request.user!.id,
        );
        await writeAudit(c, {
          userId: request.user!.id, action: approve ? 'compra.aprobada' : 'compra.rechazada', entityType: 'purchase_request', entityId: id,
          before: { estado: item.status }, after: { codigo: item.code, nota: note ?? null }, ip: request.ip, requestId: request.id,
        });
        return { item: await load(c, id) };
      });
    },
  );

  // Marcar como pedida: crea la pre-recepción a nombre de quien la pidió.
  app.post(
    '/api/purchases/:id/order',
    {
      preHandler: requirePermission('purchase.manage'),
      schema: {
        params: idParams,
        body: {
          type: 'object', required: ['supplier'], additionalProperties: false,
          properties: {
            supplier: { type: 'string', minLength: 1, maxLength: 150 },
            orderRef: text(80),
            expectedDate: nullable({ type: 'string', format: 'date' }),
            note: text(1000),
          },
        },
      },
    },
    async (request) => {
      const { id } = request.params as { id: string };
      const b = request.body as { supplier: string; orderRef?: string; expectedDate?: string | null; note?: string };
      if (!b.supplier.trim()) throw badRequest('Indica a qué proveedor se ha pedido', 'FALTA_PROVEEDOR');
      return withTransaction(pool, async (c) => {
        const item = await load(c, id, true);
        // Pedir directamente una pendiente equivale a aprobarla.
        if (!['PENDING', 'APPROVED'].includes(item.status)) throw conflict(`La solicitud ${item.code} ya no se puede pedir`, 'COMPRA_ESTADO');
        const pre = await c.query(
          `INSERT INTO pre_receipt (description, supplier, order_ref, note, project_id, expected_date, created_by)
           VALUES ($1, $2, $3, $4, $5, $6, $7) RETURNING id, 'PRE-' || lpad(number::text, 6, '0') AS code`,
          [`${qtyText(item)} de ${item.description}`, b.supplier.trim(), b.orderRef?.trim() || null,
            `Compra ${item.code}${b.note?.trim() ? `. ${b.note.trim()}` : ''}`, item.projectId, b.expectedDate ?? null, item.requestedById],
        );
        await c.query(
          `UPDATE purchase_request
              SET status = 'ORDERED', ordered_by = $2, ordered_at = now(), supplier = $3, order_ref = $4, expected_date = $5,
                  pre_receipt_id = $6,
                  decided_by = coalesce(decided_by, $2), decided_at = coalesce(decided_at, now())
            WHERE id = $1`,
          [id, request.user!.id, b.supplier.trim(), b.orderRef?.trim() || null, b.expectedDate ?? null, pre.rows[0].id],
        );
        const when = b.expectedDate ? ` Se espera para el ${b.expectedDate.split('-').reverse().join('/')}.` : '';
        await notify(
          c, [item.requestedById], id,
          `Tu solicitud de compra ${item.code} (${item.description}) se ha pedido a ${b.supplier.trim()}${b.orderRef?.trim() ? ` (pedido ${b.orderRef.trim()})` : ''}.${when} Te avisaremos cuando llegue.`,
          request.user!.id,
        );
        await writeAudit(c, {
          userId: request.user!.id, action: 'compra.pedida', entityType: 'purchase_request', entityId: id,
          before: { estado: item.status }, after: { codigo: item.code, preRecepcion: pre.rows[0].code, ...b },
          ip: request.ip, requestId: request.id,
        });
        return { item: await load(c, id) };
      });
    },
  );

  // Cancelar: quien la pidió mientras no esté pedida; compras, hasta que llegue.
  app.post(
    '/api/purchases/:id/cancel',
    {
      preHandler: requireAuth(),
      schema: {
        params: idParams,
        body: { type: 'object', additionalProperties: false, properties: { reason: text(1000) } },
      },
    },
    async (request) => {
      const { id } = request.params as { id: string };
      const { reason } = (request.body ?? {}) as { reason?: string };
      return withTransaction(pool, async (c) => {
        const item = await load(c, id, true);
        const mine = item.requestedById === request.user!.id;
        const manage = can(request, 'purchase.manage');
        if (!mine && !manage) throw forbidden('Solo quien la pidió o compras puede cancelarla');
        const allowed = manage ? ['PENDING', 'APPROVED', 'ORDERED'] : ['PENDING', 'APPROVED'];
        if (!allowed.includes(item.status)) {
          throw conflict(
            item.status === 'ORDERED' ? 'Ya está pedida: pide a compras que la cancele' : `La solicitud ${item.code} ya está cerrada`,
            'COMPRA_ESTADO',
          );
        }
        if (manage && !mine && !reason?.trim()) throw badRequest('Indica por qué se cancela', 'FALTA_MOTIVO');
        await c.query(
          `UPDATE purchase_request SET status = 'CANCELLED', cancelled_by = $2, cancelled_at = now(), cancel_reason = $3 WHERE id = $1`,
          [id, request.user!.id, reason?.trim() || null],
        );
        // Si ya se había pedido, lo que se esperaba deja de esperarse.
        await c.query(
          `UPDATE pre_receipt SET status = 'CANCELLED', cancelled_at = now(), cancelled_by = $2
            WHERE id = (SELECT pre_receipt_id FROM purchase_request WHERE id = $1) AND status = 'OPEN'`,
          [id, request.user!.id],
        );
        const text = `La solicitud de compra ${item.code} (${item.description}) se ha cancelado${reason?.trim() ? `: ${reason.trim()}` : '.'}`;
        await notify(c, mine ? await purchasers(c) : [item.requestedById], id, text, request.user!.id);
        await writeAudit(c, {
          userId: request.user!.id, action: 'compra.cancelada', entityType: 'purchase_request', entityId: id,
          before: { estado: item.status }, after: { codigo: item.code, motivo: reason ?? null }, ip: request.ip, requestId: request.id,
        });
        return { item: await load(c, id) };
      });
    },
  );
}
