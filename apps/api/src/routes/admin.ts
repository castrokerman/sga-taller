import type { FastifyInstance } from 'fastify';
import type pg from 'pg';
import { disabledModules, MODULES, moduleDef, moduleStates } from '../modules.js';
import { writeAudit } from '../audit.js';
import { requirePermission } from '../auth/guard.js';
import { hashPassword, passwordProblem } from '../auth/password.js';
import { revokeUserSessions } from '../auth/sessions.js';
import { withTransaction } from '../db/tx.js';
import { badRequest, conflict, forbidden, notFound } from '../errors.js';

const USERNAME_PATTERN = '^[a-z0-9][a-z0-9._-]{2,49}$';

const USER_SELECT = `
  SELECT u.id, u.username, u.full_name AS "fullName", u.email, u.active,
         u.must_change_password AS "mustChangePassword",
         u.last_login_at AS "lastLoginAt", u.created_at AS "createdAt",
         (u.locked_until IS NOT NULL AND u.locked_until > now()) AS locked,
         coalesce(array_agg(r.code ORDER BY r.code) FILTER (WHERE r.code IS NOT NULL), '{}') AS roles,
         coalesce((SELECT json_agg(json_build_object('id', p.id, 'code', p.code, 'name', p.name, 'role', pm.role) ORDER BY pm.role DESC, p.code)
                     FROM project_member pm JOIN project p ON p.id = pm.project_id
                    WHERE pm.user_id = u.id AND p.status <> 'CLOSED'), '[]') AS projects
    FROM app_user u
    LEFT JOIN user_role ur ON ur.user_id = u.id
    LEFT JOIN role r ON r.id = ur.role_id`;

async function getUser(db: pg.Pool | pg.PoolClient, id: string) {
  const r = await db.query(`${USER_SELECT} WHERE u.id = $1 GROUP BY u.id`, [id]);
  return r.rows[0];
}

async function setRoles(c: pg.PoolClient, userId: string, roleCodes: string[]) {
  // Un rol de un módulo desactivado no se puede dar; quien ya lo tenía, lo conserva.
  const off = (await disabledModules(c)).flatMap((m) => m.roles);
  if (off.length) {
    const had = (await c.query(`SELECT r.code FROM user_role ur JOIN role r ON r.id = ur.role_id WHERE ur.user_id = $1 AND r.code = ANY($2)`, [userId, off])).rows.map((x) => x.code as string);
    const added = roleCodes.filter((r) => off.includes(r) && !had.includes(r));
    if (added.length) throw conflict('Ese rol pertenece a un módulo desactivado por el administrador', 'MODULO_DESACTIVADO');
    roleCodes = [...roleCodes.filter((r) => !off.includes(r)), ...had];
  }
  const unique = [...new Set(roleCodes)];
  const roles = await c.query(`SELECT id, code FROM role WHERE code = ANY($1)`, [unique]);
  if (roles.rowCount !== unique.length) throw badRequest('Alguno de los roles indicados no existe', 'ROL_NO_EXISTE');
  await c.query(`DELETE FROM user_role WHERE user_id = $1`, [userId]);
  for (const role of roles.rows) {
    await c.query(`INSERT INTO user_role (user_id, role_id) VALUES ($1, $2)`, [userId, role.id]);
  }
}

/** El sistema no puede quedarse sin ningún administrador técnico activo. */
async function assertAdminRemains(c: pg.PoolClient) {
  const r = await c.query(
    `SELECT count(*)::int AS n FROM app_user u
       JOIN user_role ur ON ur.user_id = u.id JOIN role r ON r.id = ur.role_id
      WHERE r.code = 'ADMIN_TECNICO' AND u.active`,
  );
  if (r.rows[0].n === 0) {
    throw conflict('Debe quedar al menos un administrador técnico activo', 'ULTIMO_ADMINISTRADOR');
  }
}

const idParams = {
  type: 'object',
  required: ['id'],
  properties: { id: { type: 'string', format: 'uuid' } },
} as const;

export function adminRoutes(app: FastifyInstance, deps: { pool: pg.Pool }) {
  const { pool } = deps;

  app.get('/api/admin/roles', { preHandler: requirePermission('admin.users.manage') }, async () => {
    const r = await pool.query(
      `SELECT r.code, r.name, r.description,
              coalesce(array_agg(p.code ORDER BY p.code) FILTER (WHERE p.code IS NOT NULL), '{}') AS permissions
         FROM role r
         LEFT JOIN role_permission rp ON rp.role_id = r.id
         LEFT JOIN permission p ON p.id = rp.permission_id
        GROUP BY r.id ORDER BY r.name`,
    );
    // Los roles de módulos desactivados no se ofrecen.
    const off = (await disabledModules(pool)).flatMap((m) => m.roles);
    return { roles: r.rows.filter((x) => !off.includes(x.code)), disabledRoles: off };
  });

  // ---- Módulos (solo el administrador técnico) ---------------------------
  app.get('/api/admin/modules', { preHandler: requirePermission('admin.parameters.manage') }, async () => {
    const states = await moduleStates(pool);
    const modules = [];
    for (const m of MODULES) {
      const users = await pool.query(
        `SELECT u.full_name AS "fullName" FROM app_user u JOIN user_role ur ON ur.user_id = u.id JOIN role r ON r.id = ur.role_id
          WHERE r.code = ANY($1) AND u.active AND u.deleted_at IS NULL ORDER BY u.full_name`,
        [m.roles],
      );
      const open = m.key === 'purchases'
        ? (await pool.query(`SELECT count(*)::int AS n FROM purchase_request WHERE status IN ('PENDING', 'APPROVED', 'ORDERED')`)).rows[0].n
        : 0;
      modules.push({ key: m.key, name: m.name, description: m.description, enabled: states[m.key], roleHolders: users.rows.map((x) => x.fullName), open });
    }
    return { modules };
  });

  app.put(
    '/api/admin/modules/:key',
    {
      preHandler: requirePermission('admin.parameters.manage'),
      schema: {
        params: { type: 'object', required: ['key'], properties: { key: { type: 'string', maxLength: 40 } } },
        body: { type: 'object', required: ['enabled'], additionalProperties: false, properties: { enabled: { type: 'boolean' } } },
      },
    },
    async (request) => {
      const { key } = request.params as { key: string };
      const { enabled } = request.body as { enabled: boolean };
      const m = moduleDef(key);
      if (!m) throw notFound('Ese módulo no existe');
      return withTransaction(pool, async (c) => {
        const before = (await moduleStates(c))[key];
        await c.query(
          `INSERT INTO system_parameter (key, value, description, updated_at, updated_by)
           VALUES ($1, to_jsonb($2::boolean), $3, now(), $4)
           ON CONFLICT (key) DO UPDATE SET value = EXCLUDED.value, updated_at = now(), updated_by = EXCLUDED.updated_by`,
          [m.parameter, enabled, `Módulo ${m.name} activo`, request.user!.id],
        );
        await writeAudit(c, {
          userId: request.user!.id, action: enabled ? 'modulo.activado' : 'modulo.desactivado', entityType: 'module', entityId: key,
          before: { activo: before }, after: { activo: enabled }, ip: request.ip, requestId: request.id,
        });
        return { key, enabled };
      });
    },
  );

  app.get('/api/admin/users', { preHandler: requirePermission('admin.users.manage') }, async () => {
    const r = await pool.query(`${USER_SELECT} WHERE u.deleted_at IS NULL GROUP BY u.id ORDER BY u.full_name`);
    return { users: r.rows };
  });

  app.post(
    '/api/admin/users',
    {
      preHandler: requirePermission('admin.users.manage', 'admin.roles.manage'),
      schema: {
        body: {
          type: 'object',
          required: ['username', 'fullName', 'password', 'roles'],
          additionalProperties: false,
          properties: {
            username: { type: 'string', pattern: USERNAME_PATTERN },
            fullName: { type: 'string', minLength: 1, maxLength: 150 },
            email: { type: 'string', maxLength: 200 },
            password: { type: 'string', minLength: 1, maxLength: 200 },
            roles: { type: 'array', minItems: 1, maxItems: 10, items: { type: 'string' } },
          },
        },
      },
    },
    async (request, reply) => {
      const body = request.body as { username: string; fullName: string; email?: string; password: string; roles: string[] };
      const problem = passwordProblem(body.password);
      if (problem) throw badRequest(problem, 'CONTRASENA_DEBIL');
      const passwordHash = await hashPassword(body.password);

      const user = await withTransaction(pool, async (c) => {
        const exists = await c.query(`SELECT 1 FROM app_user WHERE username = $1`, [body.username]);
        if (exists.rowCount) throw conflict('Ya existe un usuario con ese nombre', 'USUARIO_DUPLICADO');

        // La contraseña la pone el administrador: el usuario debe cambiarla al entrar.
        const created = await c.query(
          `INSERT INTO app_user (username, full_name, email, password_hash, must_change_password)
           VALUES ($1, $2, $3, $4, true) RETURNING id`,
          [body.username, body.fullName.trim(), body.email?.trim() || null, passwordHash],
        );
        const id = created.rows[0].id as string;
        await setRoles(c, id, body.roles);
        const result = await getUser(c, id);
        await writeAudit(c, {
          userId: request.user!.id, action: 'usuario.alta', entityType: 'app_user', entityId: id,
          after: { username: result.username, fullName: result.fullName, roles: result.roles },
          ip: request.ip, requestId: request.id,
        });
        return result;
      });

      reply.code(201);
      return { user };
    },
  );

  app.patch(
    '/api/admin/users/:id',
    {
      preHandler: requirePermission('admin.users.manage'),
      schema: {
        params: idParams,
        body: {
          type: 'object',
          additionalProperties: false,
          minProperties: 1,
          properties: {
            fullName: { type: 'string', minLength: 1, maxLength: 150 },
            email: { type: 'string', maxLength: 200 },
            active: { type: 'boolean' },
            roles: { type: 'array', minItems: 1, maxItems: 10, items: { type: 'string' } },
          },
        },
      },
    },
    async (request) => {
      const { id } = request.params as { id: string };
      const body = request.body as { fullName?: string; email?: string; active?: boolean; roles?: string[] };
      const me = request.user!;

      if (body.roles && !me.permissions.includes('admin.roles.manage')) throw forbidden();
      if (id === me.id && body.active === false) {
        throw conflict('No puedes desactivar tu propio usuario', 'AUTODESACTIVACION');
      }

      const user = await withTransaction(pool, async (c) => {
        const before = await getUser(c, id);
        if (!before) throw notFound('El usuario no existe');

        await c.query(
          `UPDATE app_user
              SET full_name = coalesce($2, full_name),
                  email = CASE WHEN $3::text IS NULL THEN email ELSE nullif($3, '') END,
                  active = coalesce($4, active),
                  updated_at = now()
            WHERE id = $1`,
          [id, body.fullName?.trim() ?? null, body.email?.trim() ?? null, body.active ?? null],
        );
        if (body.roles) await setRoles(c, id, body.roles);
        await assertAdminRemains(c);

        // Al desactivar un usuario se cierran sus sesiones. Los cambios de rol se
        // aplican en la siguiente petición: los permisos se leen de la base de datos cada vez.
        if (body.active === false) await revokeUserSessions(c, id);

        const after = await getUser(c, id);
        await writeAudit(c, {
          userId: me.id, action: 'usuario.modificacion', entityType: 'app_user', entityId: id,
          before: { fullName: before.fullName, email: before.email, active: before.active, roles: before.roles },
          after: { fullName: after.fullName, email: after.email, active: after.active, roles: after.roles },
          ip: request.ip, requestId: request.id,
        });
        return after;
      });

      return { user };
    },
  );

  // ---- Borrar -------------------------------------------------------------
  // El usuario desaparece de las listas y no puede entrar, pero su registro se
  // conserva: el historial sigue diciendo quién hizo cada cosa.
  app.delete('/api/admin/users/:id', { preHandler: requirePermission('admin.users.manage'), schema: { params: idParams } }, async (request) => {
    const { id } = request.params as { id: string };
    const me = request.user!;
    if (id === me.id) throw conflict('No puedes borrar tu propio usuario', 'AUTOBORRADO');
    return withTransaction(pool, async (c) => {
      const before = await getUser(c, id);
      if (!before || (await c.query(`SELECT 1 FROM app_user WHERE id = $1 AND deleted_at IS NOT NULL`, [id])).rowCount) {
        throw notFound('El usuario no existe');
      }
      // Lo que tiene pendiente se resuelve antes: si no, se quedaría sin dueño.
      const pending = (await c.query(
        `SELECT (SELECT count(*)::int FROM tool_loan WHERE borrower_id = $1 AND status = 'OPEN') AS loans,
                (SELECT count(*)::int FROM inbound_item WHERE responsible_user_id = $1 AND status = 'PENDING') AS inbound,
                (SELECT string_agg(p.code, ', ' ORDER BY p.code) FROM project p
                  WHERE p.status <> 'CLOSED'
                    AND EXISTS (SELECT 1 FROM project_member pm WHERE pm.project_id = p.id AND pm.user_id = $1 AND pm.role = 'RESPONSIBLE')
                    AND NOT EXISTS (SELECT 1 FROM project_member pm JOIN app_user u ON u.id = pm.user_id
                                     WHERE pm.project_id = p.id AND pm.user_id <> $1 AND pm.role = 'RESPONSIBLE' AND u.active)) AS projects`,
        [id],
      )).rows[0];
      const why = [
        pending.loans && `tiene ${pending.loans} préstamo${pending.loans === 1 ? '' : 's'} sin devolver`,
        pending.inbound && `tiene ${pending.inbound} recepci${pending.inbound === 1 ? 'ón' : 'ones'} por identificar (pásaselas a otra persona)`,
        pending.projects && `es el único responsable de ${pending.projects} (añade otro responsable antes)`,
      ].filter(Boolean);
      if (why.length) throw conflict(`No se puede borrar a ${before.fullName}: ${why.join('; ')}.`, 'USUARIO_CON_PENDIENTES');

      await c.query(`DELETE FROM user_role WHERE user_id = $1`, [id]);
      await assertAdminRemains(c);
      await c.query(`DELETE FROM project_member WHERE user_id = $1`, [id]);
      // Si era el responsable principal de algún proyecto, pasa a serlo el siguiente.
      await c.query(
        `UPDATE project p SET responsible_user_id = (
            SELECT pm.user_id FROM project_member pm WHERE pm.project_id = p.id AND pm.role = 'RESPONSIBLE' ORDER BY pm.position, pm.created_at LIMIT 1)
          WHERE p.responsible_user_id = $1
            AND EXISTS (SELECT 1 FROM project_member pm WHERE pm.project_id = p.id AND pm.role = 'RESPONSIBLE')`,
        [id],
      );
      await c.query(`UPDATE container SET responsible_user_id = NULL WHERE responsible_user_id = $1`, [id]);
      await c.query(
        `UPDATE app_user
            SET active = false, deleted_at = now(), deleted_by = $2, email = NULL, password_hash = '!borrado',
                username = 'borrado-' || substr(replace(id::text, '-', ''), 1, 12), updated_at = now()
          WHERE id = $1`,
        [id, me.id],
      );
      await revokeUserSessions(c, id);
      await writeAudit(c, {
        userId: me.id, action: 'usuario.baja', entityType: 'app_user', entityId: id,
        before: { username: before.username, fullName: before.fullName, email: before.email, roles: before.roles },
        ip: request.ip, requestId: request.id,
      });
      return { ok: true, fullName: before.fullName };
    });
  });

  app.post(
    '/api/admin/users/:id/reset-password',
    {
      preHandler: requirePermission('admin.users.manage'),
      schema: {
        params: idParams,
        body: {
          type: 'object',
          required: ['newPassword'],
          additionalProperties: false,
          properties: { newPassword: { type: 'string', minLength: 1, maxLength: 200 } },
        },
      },
    },
    async (request) => {
      const { id } = request.params as { id: string };
      const { newPassword } = request.body as { newPassword: string };
      const problem = passwordProblem(newPassword);
      if (problem) throw badRequest(problem, 'CONTRASENA_DEBIL');
      const newHash = await hashPassword(newPassword);

      await withTransaction(pool, async (c) => {
        const r = await c.query(
          `UPDATE app_user
              SET password_hash = $2, must_change_password = true, failed_login_count = 0,
                  locked_until = NULL, updated_at = now()
            WHERE id = $1`,
          [id, newHash],
        );
        if (!r.rowCount) throw notFound('El usuario no existe');
        await revokeUserSessions(c, id);
        await writeAudit(c, {
          userId: request.user!.id, action: 'usuario.restablecer_contrasena', entityType: 'app_user', entityId: id,
          ip: request.ip, requestId: request.id,
        });
      });
      return { ok: true };
    },
  );

  // Registro de auditoría, del más reciente al más antiguo, por páginas y con filtros.
  app.get(
    '/api/admin/audit',
    {
      preHandler: requirePermission('audit.read'),
      schema: {
        querystring: {
          type: 'object',
          additionalProperties: false,
          properties: {
            limit: { type: 'integer', minimum: 1, maximum: 1000, default: 200 },
            before: { type: 'integer', minimum: 1 },
            // Una operación concreta (stock.retirada) o un grupo (stock.)
            action: { type: 'string', maxLength: 60 },
            userId: { type: 'string', format: 'uuid' },
            from: { type: 'string', format: 'date' },
            to: { type: 'string', format: 'date' },
            q: { type: 'string', maxLength: 100 },
          },
        },
      },
    },
    async (request) => {
      const q = request.query as { limit: number; before?: number; action?: string; userId?: string; from?: string; to?: string; q?: string };
      const r = await pool.query(
        `SELECT a.id::int, a.occurred_at AS "occurredAt", a.action, a.entity_type AS "entityType",
                a.entity_id AS "entityId", a.before_data AS "before", a.after_data AS "after",
                u.username, u.full_name AS "fullName"
           FROM audit_log a LEFT JOIN app_user u ON u.id = a.user_id
          WHERE ($2::bigint IS NULL OR a.id < $2)
            AND ($3::text IS NULL OR (CASE WHEN right($3, 1) = '.' THEN left(a.action, length($3)) = $3 ELSE a.action = $3 END))
            AND ($4::uuid IS NULL OR a.user_id = $4)
            AND ($5::date IS NULL OR a.occurred_at >= $5::date)
            AND ($6::date IS NULL OR a.occurred_at < $6::date + 1)
            AND ($7::text IS NULL OR a.after_data::text ILIKE '%' || $7 || '%' OR a.before_data::text ILIKE '%' || $7 || '%'
                 OR a.entity_id ILIKE '%' || $7 || '%')
          ORDER BY a.id DESC LIMIT $1`,
        [q.limit + 1, q.before ?? null, q.action || null, q.userId ?? null, q.from ?? null, q.to ?? null, q.q?.trim() || null],
      );
      // Una de más para saber si hay más páginas.
      const more = r.rows.length > q.limit;
      return { entries: r.rows.slice(0, q.limit), more };
    },
  );

  // Operaciones que aparecen en el registro, con cuántas veces, para el filtro.
  app.get('/api/admin/audit/actions', { preHandler: requirePermission('audit.read') }, async () => {
    const r = await pool.query(`SELECT action, count(*)::int AS n FROM audit_log GROUP BY action ORDER BY action`);
    const users = await pool.query(
      `SELECT DISTINCT u.id, u.full_name AS "fullName" FROM audit_log a JOIN app_user u ON u.id = a.user_id ORDER BY 2`,
    );
    return { actions: r.rows, users: users.rows };
  });
}
