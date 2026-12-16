-- =============================================================================
-- IDOM ADA · Migración 0027 · Autorizaciones para usar lo reservado (Fase 4)
--
-- Decisiones del 16/12/2026 (sobre lo decidido en las migraciones 0004, 0005
-- y 0013):
--   * Quien necesita algo reservado para otro proyecto o persona pide
--     autorización indicando cuánto y para qué.
--   * Autorizan:
--       - lo reservado para un proyecto (o que está en un contenedor del
--         proyecto): sus responsables o sus autorizadores;
--       - lo reservado para una persona: esa persona;
--       - lo restringido sin proyecto (con o sin persona): además, quien tenga
--         el permiso restricted.authorize_general (responsables de almacén y
--         administradores), como se decidió en la migración 0005.
--     Nadie se autoriza a sí mismo (salvo que el proyecto lo permita).
--   * Se puede autorizar todo o solo una parte. La autorización vale unos
--     días (parámetro authorization.valid_days, 7 por defecto) y se gasta al
--     retirar, trasladar o prestar ese contenido desde ese mismo sitio.
--   * Lo que se usa con autorización deja de estar reservado.
--   * La solicitud guarda una copia de material, lote, lugar, proyecto y
--     persona: si la asignación desaparece, la solicitud y su historial siguen.
-- =============================================================================

ALTER TABLE withdrawal_request ALTER COLUMN stock_allocation_id DROP NOT NULL;
ALTER TABLE withdrawal_request DROP CONSTRAINT withdrawal_request_stock_allocation_id_fkey;
ALTER TABLE withdrawal_request ADD CONSTRAINT withdrawal_request_stock_allocation_id_fkey
    FOREIGN KEY (stock_allocation_id) REFERENCES stock_allocation (id) ON DELETE SET NULL;

ALTER TABLE withdrawal_request
    ADD COLUMN responsible_user_id   uuid REFERENCES app_user (id),   -- persona para la que está reservado
    ADD COLUMN by_container          boolean NOT NULL DEFAULT false,  -- reservado por estar en un contenedor del proyecto
    ADD COLUMN quantity_authorized   numeric(18,4),
    ADD COLUMN quantity_used         numeric(18,4) NOT NULL DEFAULT 0,
    ADD COLUMN expires_at            timestamptz,
    ADD COLUMN cancelled_by          uuid REFERENCES app_user (id),
    ADD CONSTRAINT withdrawal_request_used_chk CHECK (
        quantity_used >= 0 AND (quantity_authorized IS NULL OR quantity_used <= quantity_authorized));
CREATE INDEX withdrawal_request_active_idx ON withdrawal_request (requester_id, material_id)
    WHERE status IN ('APPROVED', 'PARTIALLY_APPROVED');

-- La comprobación contra la asignación solo se hace si hay asignación.
CREATE OR REPLACE FUNCTION sga_withdrawal_request_matches_allocation() RETURNS trigger
LANGUAGE plpgsql AS $$
DECLARE
    a stock_allocation%ROWTYPE;
    b stock_balance%ROWTYPE;
BEGIN
    IF NEW.stock_allocation_id IS NULL THEN
        RETURN NEW;
    END IF;
    SELECT * INTO a FROM stock_allocation WHERE id = NEW.stock_allocation_id;
    SELECT * INTO b FROM stock_balance WHERE id = a.stock_balance_id;

    IF a.project_id IS DISTINCT FROM NEW.project_id
       OR b.material_id <> NEW.material_id
       OR b.lot_id IS DISTINCT FROM NEW.lot_id
       OR b.container_id IS DISTINCT FROM NEW.container_id
       OR b.location_id IS DISTINCT FROM NEW.location_id THEN
        RAISE EXCEPTION 'La solicitud no coincide con la asignación de stock indicada'
            USING ERRCODE = 'SG012';
    END IF;
    RETURN NEW;
END $$;

-- ¿Puede esta persona autorizar esta solicitud? La usa el trigger y la API.
CREATE FUNCTION sga_can_authorize(p_request uuid, p_user uuid) RETURNS boolean
LANGUAGE sql STABLE AS $$
    SELECT EXISTS (
        SELECT 1 FROM withdrawal_request r
         WHERE r.id = p_request
           AND (
                -- La persona para la que está reservado (la de la solicitud o la de su asignación).
                coalesce(r.responsible_user_id,
                         (SELECT a.responsible_user_id FROM stock_allocation a WHERE a.id = r.stock_allocation_id)) = p_user
                -- Con proyecto: sus responsables y sus autorizadores.
             OR (r.project_id IS NOT NULL AND (
                    EXISTS (SELECT 1 FROM project p WHERE p.id = r.project_id AND p.responsible_user_id = p_user)
                 OR EXISTS (SELECT 1 FROM project_member pm WHERE pm.project_id = r.project_id AND pm.user_id = p_user AND pm.role = 'RESPONSIBLE')
                 OR EXISTS (SELECT 1 FROM project_authorizer pa WHERE pa.project_id = r.project_id AND pa.user_id = p_user)))
                -- Sin proyecto: además, los autorizadores generales (decisión del 13/11/2026).
             OR (r.project_id IS NULL AND EXISTS (
                    SELECT 1 FROM app_user u
                      JOIN user_role ur ON ur.user_id = u.id
                      JOIN role_permission rp ON rp.role_id = ur.role_id
                      JOIN permission pe ON pe.id = rp.permission_id
                     WHERE u.id = p_user AND u.active AND u.deleted_at IS NULL
                       AND pe.code = 'restricted.authorize_general'))
           )
           AND (r.requester_id <> p_user OR EXISTS (
                SELECT 1 FROM project p WHERE p.id = r.project_id AND p.allow_self_approval))
    )
$$;

CREATE OR REPLACE FUNCTION sga_withdrawal_authorization_rules() RETURNS trigger
LANGUAGE plpgsql AS $$
DECLARE
    r withdrawal_request%ROWTYPE;
BEGIN
    SELECT * INTO r FROM withdrawal_request WHERE id = NEW.request_id;

    IF NEW.authorizer_id = r.requester_id AND NOT EXISTS (
        SELECT 1 FROM project p WHERE p.id = r.project_id AND p.allow_self_approval
    ) THEN
        RAISE EXCEPTION 'Un usuario no puede aprobar su propia solicitud' USING ERRCODE = 'SG008';
    END IF;
    IF NOT sga_can_authorize(NEW.request_id, NEW.authorizer_id) THEN
        RAISE EXCEPTION 'El usuario no puede autorizar esta solicitud' USING ERRCODE = 'SG009';
    END IF;

    IF NEW.decision = 'APPROVED' AND NEW.quantity_authorized <> r.quantity_requested THEN
        RAISE EXCEPTION 'Una aprobación total debe autorizar la cantidad solicitada' USING ERRCODE = 'SG010';
    END IF;
    IF NEW.decision = 'PARTIALLY_APPROVED' AND NEW.quantity_authorized >= r.quantity_requested THEN
        RAISE EXCEPTION 'Una aprobación parcial debe autorizar menos de lo solicitado' USING ERRCODE = 'SG010';
    END IF;

    RETURN NEW;
END $$;

-- Días que vale una autorización.
INSERT INTO system_parameter (key, value, description)
VALUES ('authorization.valid_days', '7', 'Días que vale una autorización para usar material reservado')
ON CONFLICT (key) DO NOTHING;

-- Avisos de autorizaciones (en la campana).
ALTER TABLE notification ADD COLUMN withdrawal_request_id uuid REFERENCES withdrawal_request (id);
ALTER TABLE notification DROP CONSTRAINT notification_source_chk;
ALTER TABLE notification ADD CONSTRAINT notification_source_chk
    CHECK (num_nonnulls(note_id, inbound_id, departure_id, purchase_id, withdrawal_request_id) = 1);
CREATE INDEX notification_withdrawal_idx ON notification (withdrawal_request_id) WHERE withdrawal_request_id IS NOT NULL;
