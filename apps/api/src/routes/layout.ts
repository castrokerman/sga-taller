/**
 * Vista frontal de ubicaciones (rama labo-organizador).
 *
 * - Cualquiera que pueda ver ubicaciones puede ver la vista frontal.
 * - Cambiar medidas, baldas, puntales o el tamaño de un contenedor exige el
 *   permiso location.layout, que solo tienen los perfiles de administración.
 *
 * Todas las medidas van en centímetros. Las coordenadas de una ubicación o un
 * contenedor (frameX, frameY) son su sitio dentro del frontal de la ubicación
 * que lo contiene: X desde la izquierda, Y desde el suelo.
 */
import type { FastifyInstance } from 'fastify';
import type pg from 'pg';
import { writeAudit } from '../audit.js';
import { requirePermission } from '../auth/guard.js';
import { withTransaction } from '../db/tx.js';
import { badRequest, notFound } from '../errors.js';
import { locationPath } from '../warehouse/queries.js';

const uuid = { type: 'string', format: 'uuid' } as const;
const idParams = { type: 'object', required: ['id'], properties: { id: uuid } } as const;
/** Medida en cm, o null para quitarla y volver a la automática. */
const cm = { type: ['number', 'null'], exclusiveMinimum: 0, maximum: 10000 } as const;
const pos = { type: ['number', 'null'], minimum: 0, maximum: 10000 } as const;
export const FRONT_VIEWS = ['RACK', 'CABINET', 'DRAWERS', 'SHELF'] as const;

const LOCATION_GEO = `
  l.id, l.code, l.name, l.active, t.code AS "typeCode", t.name AS "typeName", t.front_view AS "frontView",
  t.holds_content AS "holdsContent",
  l.width_cm::float AS "widthCm", l.height_cm::float AS "heightCm", l.depth_cm::float AS "depthCm",
  l.frame_x::float AS "frameX", l.frame_y::float AS "frameY",
  coalesce((SELECT array_agg(u::float ORDER BY u) FROM unnest(l.uprights) u), '{}') AS uprights,
  l.parent_id AS "parentId",
  (SELECT count(*)::int FROM stock_balance b WHERE b.location_id = l.id) AS "looseLines",
  (SELECT count(*)::int FROM storage_location c WHERE c.parent_id = l.id AND c.active) AS "childCount",
  (SELECT count(*)::int FROM container c WHERE c.location_id = l.id AND c.status = 'ACTIVE') AS "containerCount"`;

const CONTAINER_GEO = `
  SELECT c.id, c.code, c.location_id AS "locationId", t.code AS "typeCode", t.name AS "typeName",
         coalesce(c.width_cm, t.default_width_cm)::float AS "widthCm",
         coalesce(c.height_cm, t.default_height_cm)::float AS "heightCm",
         (c.width_cm IS NOT NULL OR c.height_cm IS NOT NULL) AS "ownSize",
         c.frame_x::float AS "frameX", c.frame_y::float AS "frameY",
         c.description, c.content_description AS "contentDescription",
         c.project_id AS "projectId", pr.code AS "projectCode", pr.name AS "projectName",
         ru.full_name AS "responsibleName",
         (SELECT count(*)::int FROM container k WHERE k.parent_container_id = c.id AND k.status = 'ACTIVE') AS "childCount",
         (SELECT count(*)::int FROM stock_balance b WHERE b.container_id = c.id) AS "contentLines"
    FROM container c
    JOIN container_type t ON t.id = c.container_type_id
    LEFT JOIN app_user ru ON ru.id = c.responsible_user_id
    LEFT JOIN project pr ON pr.id = c.project_id`;

interface GeoItem {
  id: string;
  frameX?: number | null;
  frameY?: number | null;
  widthCm?: number | null;
  heightCm?: number | null;
}

interface LayoutBody {
  widthCm?: number | null;
  heightCm?: number | null;
  depthCm?: number | null;
  uprights?: number[];
  children?: GeoItem[];
  containers?: GeoItem[];
}

async function frontView(db: pg.Pool | pg.PoolClient, id: string) {
  const loc = await db.query(`SELECT ${LOCATION_GEO} FROM storage_location l JOIN location_type t ON t.id = l.location_type_id WHERE l.id = $1`, [id]);
  if (!loc.rowCount) throw notFound('La ubicación no existe');
  const [path, children, grandchildren, containers] = await Promise.all([
    locationPath(db, id),
    db.query(
      `SELECT ${LOCATION_GEO} FROM storage_location l JOIN location_type t ON t.id = l.location_type_id
        WHERE l.parent_id = $1 AND l.active ORDER BY l.code`,
      [id],
    ),
    db.query(
      `SELECT ${LOCATION_GEO} FROM storage_location l JOIN location_type t ON t.id = l.location_type_id
        WHERE l.active AND l.parent_id IN (SELECT id FROM storage_location WHERE parent_id = $1 AND active) ORDER BY l.code`,
      [id],
    ),
    // Contenedores raíz en la ubicación, en sus baldas y en las posiciones de sus baldas.
    db.query(
      `${CONTAINER_GEO}
        WHERE c.status = 'ACTIVE' AND c.location_id IN (
          SELECT $1::uuid
          UNION ALL SELECT id FROM storage_location WHERE parent_id = $1 AND active
          UNION ALL SELECT g.id FROM storage_location g JOIN storage_location p ON p.id = g.parent_id
                     WHERE p.parent_id = $1 AND p.active AND g.active)
        ORDER BY c.code`,
      [id],
    ),
  ]);
  return { location: loc.rows[0], path, children: children.rows, grandchildren: grandchildren.rows, containers: containers.rows };
}

export function layoutRoutes(app: FastifyInstance, { pool }: { pool: pg.Pool }) {
  app.get('/api/locations/:id/front-view', { preHandler: requirePermission('location.read'), schema: { params: idParams } }, async (request) => {
    const { id } = request.params as { id: string };
    const view = await frontView(pool, id);
    return { ...view, canEdit: request.user!.permissions.includes('location.layout') };
  });

  const geoItem = {
    type: 'object', required: ['id'], additionalProperties: false,
    properties: { id: uuid, frameX: pos, frameY: pos, widthCm: cm, heightCm: cm },
  } as const;

  app.put(
    '/api/locations/:id/front-view',
    {
      preHandler: requirePermission('location.layout'),
      schema: {
        params: idParams,
        body: {
          type: 'object', additionalProperties: false,
          properties: {
            widthCm: cm, heightCm: cm, depthCm: cm,
            uprights: { type: 'array', maxItems: 50, items: { type: 'number', exclusiveMinimum: 0, maximum: 10000 } },
            children: { type: 'array', maxItems: 500, items: geoItem },
            containers: { type: 'array', maxItems: 1000, items: geoItem },
          },
        },
      },
    },
    async (request) => {
      const { id } = request.params as { id: string };
      const body = request.body as LayoutBody;
      return withTransaction(pool, async (c) => {
        const before = await frontView(c, id);
        const loc = before.location;
        const width = body.widthCm !== undefined ? body.widthCm : loc.widthCm;

        if (body.uprights) {
          const ups = [...body.uprights].sort((a, b) => a - b);
          if (new Set(ups).size !== ups.length) throw badRequest('Hay dos puntales en la misma posición', 'PUNTAL_DUPLICADO');
          if (width != null && ups.some((u) => u >= width)) throw badRequest(`Un puntal queda fuera de la estantería (${width} cm de ancho)`, 'PUNTAL_FUERA');
          body.uprights = ups;
        }

        const sets: string[] = [];
        const vals: unknown[] = [];
        const put = (col: string, v: unknown) => { vals.push(v); sets.push(`${col} = $${vals.length}`); };
        if (body.widthCm !== undefined) put('width_cm', body.widthCm);
        if (body.heightCm !== undefined) put('height_cm', body.heightCm);
        if (body.depthCm !== undefined) put('depth_cm', body.depthCm);
        if (body.uprights) put('uprights', body.uprights);
        if (sets.length) {
          vals.push(id);
          await c.query(`UPDATE storage_location SET ${sets.join(', ')}, updated_at = now() WHERE id = $${vals.length}`, vals);
        }

        // Ubicaciones de dentro (baldas, cajones…): solo las hijas directas.
        const childIds = new Set(before.children.map((x: { id: string }) => x.id));
        for (const ch of body.children ?? []) {
          if (!childIds.has(ch.id)) throw badRequest('Una de las ubicaciones no está dentro de esta', 'UBICACION_AJENA');
          await updateGeo(c, 'storage_location', ch);
        }

        // Contenedores: los que están en esta ubicación o en las de dentro.
        const contIds = new Set(before.containers.map((x: { id: string }) => x.id));
        for (const co of body.containers ?? []) {
          if (!contIds.has(co.id)) throw badRequest('Uno de los contenedores no está en esta ubicación', 'CONTENEDOR_AJENO');
          await updateGeo(c, 'container', co);
        }

        const after = await frontView(c, id);
        await writeAudit(c, {
          userId: request.user!.id, action: 'ubicacion.vista_frontal', entityType: 'storage_location', entityId: id,
          before: geoSnapshot(before), after: geoSnapshot(after), ip: request.ip, requestId: request.id,
        });
        return { ...after, canEdit: true };
      });
    },
  );

  // Plantilla de dibujo de un tipo de ubicación.
  app.put(
    '/api/location-types/:code/front-view',
    {
      preHandler: requirePermission('location.layout'),
      schema: {
        params: { type: 'object', required: ['code'], properties: { code: { type: 'string', maxLength: 30 } } },
        body: {
          type: 'object', required: ['frontView'], additionalProperties: false,
          properties: { frontView: { anyOf: [{ type: 'null' }, { type: 'string', enum: [...FRONT_VIEWS] }] } },
        },
      },
    },
    async (request) => {
      const { code } = request.params as { code: string };
      const { frontView: fv } = request.body as { frontView: string | null };
      const r = await pool.query(`UPDATE location_type SET front_view = $2 WHERE code = $1 RETURNING code, front_view AS "frontView"`, [code, fv]);
      if (!r.rowCount) throw notFound('El tipo de ubicación no existe');
      await writeAudit(pool, {
        userId: request.user!.id, action: 'tipo_ubicacion.vista_frontal', entityType: 'location_type', entityId: code,
        after: { frontView: fv }, ip: request.ip, requestId: request.id,
      });
      return { type: r.rows[0] };
    },
  );

  // Medidas por defecto de un tipo de contenedor.
  app.put(
    '/api/container-types/:code/size',
    {
      preHandler: requirePermission('location.layout'),
      schema: {
        params: { type: 'object', required: ['code'], properties: { code: { type: 'string', maxLength: 30 } } },
        body: {
          type: 'object', required: ['widthCm', 'heightCm'], additionalProperties: false,
          properties: { widthCm: cm, heightCm: cm },
        },
      },
    },
    async (request) => {
      const { code } = request.params as { code: string };
      const b = request.body as { widthCm: number | null; heightCm: number | null };
      const r = await pool.query(
        `UPDATE container_type SET default_width_cm = $2, default_height_cm = $3 WHERE code = $1
         RETURNING code, default_width_cm::float AS "widthCm", default_height_cm::float AS "heightCm"`,
        [code, b.widthCm, b.heightCm],
      );
      if (!r.rowCount) throw notFound('El tipo de contenedor no existe');
      await writeAudit(pool, {
        userId: request.user!.id, action: 'tipo_contenedor.medidas', entityType: 'container_type', entityId: code,
        after: b, ip: request.ip, requestId: request.id,
      });
      return { type: r.rows[0] };
    },
  );

  // Plantillas y medidas por defecto, para la pantalla de tipos.
  app.get('/api/front-view/types', { preHandler: requirePermission('location.read') }, async () => {
    const [lt, ct] = await Promise.all([
      pool.query(`SELECT code, name, front_view AS "frontView" FROM location_type WHERE active ORDER BY sort_order, name`),
      pool.query(`SELECT code, name, default_width_cm::float AS "widthCm", default_height_cm::float AS "heightCm"
                    FROM container_type WHERE active ORDER BY sort_order, name`),
    ]);
    return { locationTypes: lt.rows, containerTypes: ct.rows };
  });
}

async function updateGeo(c: pg.PoolClient, table: 'storage_location' | 'container', g: GeoItem) {
  const cols: Array<[keyof GeoItem, string]> = [['frameX', 'frame_x'], ['frameY', 'frame_y'], ['widthCm', 'width_cm'], ['heightCm', 'height_cm']];
  const sets: string[] = [];
  const vals: unknown[] = [];
  for (const [k, col] of cols) {
    if (g[k] === undefined) continue;
    vals.push(g[k]);
    sets.push(`${col} = $${vals.length}`);
  }
  if (!sets.length) return;
  vals.push(g.id);
  await c.query(`UPDATE ${table} SET ${sets.join(', ')}, updated_at = now() WHERE id = $${vals.length}`, vals);
}

function geoSnapshot(v: Awaited<ReturnType<typeof frontView>>) {
  const pick = (x: Record<string, unknown>) => ({ code: x.code, frameX: x.frameX, frameY: x.frameY, widthCm: x.widthCm, heightCm: x.heightCm });
  return {
    widthCm: v.location.widthCm, heightCm: v.location.heightCm, depthCm: v.location.depthCm, uprights: v.location.uprights,
    children: v.children.map(pick), containers: v.containers.map(pick),
  };
}
