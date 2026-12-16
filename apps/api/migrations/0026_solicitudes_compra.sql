-- =============================================================================
-- IDOM ADA · Migración 0026 · Solicitudes de compra (Fase 4)
--
-- Decisiones del 16/12/2026:
--   * Rol nuevo: Responsable de compra. Recibe las solicitudes, las aprueba o
--     rechaza y las tramita. Solo compras aprueba (no hay visto bueno previo
--     del responsable del proyecto).
--   * Puede pedir una compra cualquiera salvo el usuario de consulta.
--   * Vale para cualquier compra (taller, laboratorio u otra área).
--   * Precio estimado opcional, orientativo y sin reglas.
--   * Estados: PENDING → APPROVED / REJECTED → ORDERED → RECEIVED
--     (CANCELLED en cualquier momento antes de recibirse).
--   * Al marcarla como pedida se crea una pre-recepción a nombre de quien la
--     pidió: cuando llega el paquete, el almacén la reconoce como siempre y la
--     solicitud pasa sola a «Recibida».
-- =============================================================================

INSERT INTO role (code, name, description, is_system) VALUES
    ('RESP_COMPRA', 'Responsable de compra', 'Recibe las solicitudes de compra, las aprueba o rechaza y las tramita hasta que llegan.', true);

INSERT INTO permission (code, description) VALUES
    ('purchase.request',  'Crear solicitudes de compra'),
    ('purchase.read_all', 'Ver las solicitudes de compra de todos'),
    ('purchase.manage',   'Aprobar, rechazar y tramitar solicitudes de compra');

INSERT INTO role_permission (role_id, permission_id)
SELECT r.id, p.id
  FROM (VALUES
    ('USUARIO', 'purchase.request'), ('RESP_PROYECTO', 'purchase.request'), ('RESP_ALMACEN', 'purchase.request'),
    ('RESP_ALMACEN', 'purchase.read_all'), ('ADMIN_TECNICO', 'purchase.read_all'),
    -- Responsable de compra: consulta lo necesario para saber qué hay y tramita.
    ('RESP_COMPRA', 'purchase.request'), ('RESP_COMPRA', 'purchase.read_all'), ('RESP_COMPRA', 'purchase.manage'),
    ('RESP_COMPRA', 'location.read'), ('RESP_COMPRA', 'container.read'), ('RESP_COMPRA', 'material.read'),
    ('RESP_COMPRA', 'stock.read'), ('RESP_COMPRA', 'project.read'), ('RESP_COMPRA', 'document.read'),
    ('RESP_COMPRA', 'equipment.read'), ('RESP_COMPRA', 'note.add'), ('RESP_COMPRA', 'photo.add')
  ) AS x (role_code, permission_code)
  JOIN role r ON r.code = x.role_code
  JOIN permission p ON p.code = x.permission_code
ON CONFLICT DO NOTHING;

CREATE TABLE purchase_request (
    id               uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    number           integer GENERATED ALWAYS AS IDENTITY UNIQUE,
    status           text NOT NULL DEFAULT 'PENDING',
    area             text NOT NULL DEFAULT 'TALLER',
    material_id      uuid REFERENCES material (id),
    description      text NOT NULL,
    quantity         numeric(18,4) NOT NULL,
    unit             text NOT NULL DEFAULT 'ud',
    project_id       uuid REFERENCES project (id),
    needed_by        date,
    suggested_supplier text,
    reference        text,                 -- referencia o enlace del producto
    estimated_price  numeric(12,2),        -- importe total orientativo (€)
    reason           text,
    requested_by     uuid NOT NULL REFERENCES app_user (id),
    created_at       timestamptz NOT NULL DEFAULT now(),
    decided_by       uuid REFERENCES app_user (id),
    decided_at       timestamptz,
    decision_note    text,
    ordered_by       uuid REFERENCES app_user (id),
    ordered_at       timestamptz,
    supplier         text,
    order_ref        text,
    expected_date    date,
    pre_receipt_id   uuid REFERENCES pre_receipt (id),
    received_at      timestamptz,
    cancelled_by     uuid REFERENCES app_user (id),
    cancelled_at     timestamptz,
    cancel_reason    text,
    CONSTRAINT purchase_status_chk CHECK (status IN ('PENDING', 'APPROVED', 'REJECTED', 'ORDERED', 'RECEIVED', 'CANCELLED')),
    CONSTRAINT purchase_area_chk CHECK (area IN ('TALLER', 'LABORATORIO', 'OTRO')),
    CONSTRAINT purchase_description_chk CHECK (length(btrim(description)) BETWEEN 1 AND 500),
    CONSTRAINT purchase_quantity_chk CHECK (quantity > 0),
    CONSTRAINT purchase_price_chk CHECK (estimated_price IS NULL OR estimated_price >= 0),
    CONSTRAINT purchase_decided_chk CHECK (status NOT IN ('APPROVED', 'REJECTED') OR decided_at IS NOT NULL),
    CONSTRAINT purchase_ordered_chk CHECK (status NOT IN ('ORDERED', 'RECEIVED') OR (ordered_at IS NOT NULL AND pre_receipt_id IS NOT NULL)),
    CONSTRAINT purchase_cancelled_chk CHECK ((status = 'CANCELLED') = (cancelled_at IS NOT NULL))
);
CREATE INDEX purchase_open_idx ON purchase_request (created_at) WHERE status IN ('PENDING', 'APPROVED', 'ORDERED');
CREATE INDEX purchase_user_idx ON purchase_request (requested_by, created_at DESC);

-- Cuando llega lo pedido (la pre-recepción pasa a recibida), la solicitud también.
CREATE FUNCTION sga_purchase_received() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
    IF NEW.status = 'RECEIVED' AND OLD.status IS DISTINCT FROM 'RECEIVED' THEN
        WITH done AS (
            UPDATE purchase_request SET status = 'RECEIVED', received_at = coalesce(NEW.received_at, now())
             WHERE pre_receipt_id = NEW.id AND status = 'ORDERED'
            RETURNING id, number, description, ordered_by, requested_by
        )
        -- A quien la pidió le avisa la recepción; a quien la tramitó, este aviso.
        INSERT INTO notification (user_id, purchase_id, message, created_by)
        SELECT d.ordered_by, d.id,
               'Ha llegado la compra SOL-' || lpad(d.number::text, 6, '0') || ': ' || d.description || '.',
               d.requested_by
          FROM done d
         WHERE d.ordered_by IS NOT NULL AND d.ordered_by <> d.requested_by;
    END IF;
    RETURN NEW;
END $$;

CREATE TRIGGER pre_receipt_purchase_received
    AFTER UPDATE OF status ON pre_receipt
    FOR EACH ROW EXECUTE FUNCTION sga_purchase_received();

-- Avisos de compras (en la campana).
ALTER TABLE notification ADD COLUMN purchase_id uuid REFERENCES purchase_request (id);
ALTER TABLE notification DROP CONSTRAINT notification_source_chk;
ALTER TABLE notification ADD CONSTRAINT notification_source_chk CHECK (num_nonnulls(note_id, inbound_id, departure_id, purchase_id) = 1);
CREATE INDEX notification_purchase_idx ON notification (purchase_id) WHERE purchase_id IS NOT NULL;
