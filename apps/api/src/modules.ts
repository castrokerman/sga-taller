/**
 * Módulos que el administrador puede activar o desactivar.
 *
 * Desactivar un módulo no borra nada: sus datos, los roles asignados y el
 * historial se conservan. Mientras está desactivado, sus permisos no cuentan
 * (desaparecen sus pantallas y sus tarjetas), su rol no se puede asignar y su
 * API responde que está desactivado. Al volver a activarlo, todo sigue igual.
 */
import type pg from 'pg';
import { AppError } from './errors.js';

type Db = pg.Pool | pg.PoolClient;

export interface ModuleDef {
  key: string;
  name: string;
  description: string;
  parameter: string;
  /** Permisos que solo valen con el módulo activo. */
  permissionPrefix: string;
  /** Roles que solo existen para este módulo. */
  roles: string[];
}

export const MODULES: ModuleDef[] = [
  {
    key: 'purchases',
    name: 'Compras',
    description: 'Solicitudes de compra y rol «Responsable de compra».',
    parameter: 'module.purchases.enabled',
    permissionPrefix: 'purchase.',
    roles: ['RESP_COMPRA'],
  },
];

export const moduleDef = (key: string) => MODULES.find((m) => m.key === key);

/** Estado de todos los módulos. Si no hay parámetro, están activos. */
export async function moduleStates(db: Db): Promise<Record<string, boolean>> {
  const r = await db.query(`SELECT key, value FROM system_parameter WHERE key = ANY($1)`, [MODULES.map((m) => m.parameter)]);
  const byKey = new Map(r.rows.map((x) => [x.key as string, x.value]));
  return Object.fromEntries(MODULES.map((m) => [m.key, byKey.get(m.parameter) !== false]));
}

/** Módulos desactivados ahora mismo. */
export async function disabledModules(db: Db): Promise<ModuleDef[]> {
  const s = await moduleStates(db);
  return MODULES.filter((m) => !s[m.key]);
}

/** Quita de una lista de permisos y roles lo que pertenece a módulos desactivados. */
export function stripDisabled(disabled: ModuleDef[], permissions: string[], roles: string[]) {
  if (!disabled.length) return { permissions, roles };
  return {
    permissions: permissions.filter((p) => !disabled.some((m) => p.startsWith(m.permissionPrefix))),
    roles: roles.filter((r) => !disabled.some((m) => m.roles.includes(r))),
  };
}

/** Lanza un error si el módulo está desactivado. */
export async function assertModule(db: Db, key: string): Promise<void> {
  const s = await moduleStates(db);
  if (s[key] === false) {
    const m = moduleDef(key)!;
    throw new AppError(403, 'MODULO_DESACTIVADO', `${m.name} está desactivado por el administrador`);
  }
}
