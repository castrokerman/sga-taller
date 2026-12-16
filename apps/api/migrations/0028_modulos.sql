-- =============================================================================
-- IDOM ADA · Migración 0028 · Activar y desactivar módulos
--
-- Decisión del 16/12/2026: el administrador puede bloquear y desbloquear las
-- funciones de compras y el rol «Responsable de compra». Solo el
-- administrador técnico (permiso admin.parameters.manage).
--
-- Desactivar no borra nada: solicitudes, roles asignados e historial se
-- conservan, y al volver a activarlo todo sigue como estaba.
-- =============================================================================

INSERT INTO system_parameter (key, value, description)
VALUES ('module.purchases.enabled', 'true', 'Módulo de compras activo (solicitudes de compra y rol Responsable de compra)')
ON CONFLICT (key) DO NOTHING;
