-- =============================================================================
-- IDOM ADA · Migración 0029 · Sububicaciones numeradas y creadas solas
--
-- Decisiones del 16/12/2026:
--   * Los niveles (de estanterías y armarios) y los cajones (de cajoneras) se
--     numeran solo con el número: ALM-EST03-01, ALM-EST03-02… en vez de
--     ALM-EST03-NIV01. Se marca por tipo («solo número»).
--   * Las existentes se recodifican (y con ellas, las de dentro). Las etiquetas
--     QR impresas siguen funcionando: el QR lleva un token, no el código.
--   * Cada tipo puede tener una sububicación: al crear una estantería se crean
--     sus niveles; un armario, sus niveles; una cajonera, sus cajones.
--     Las posiciones se siguen añadiendo a mano.
-- =============================================================================

ALTER TABLE location_type
    ADD COLUMN number_only boolean NOT NULL DEFAULT false,
    ADD COLUMN child_type_id uuid REFERENCES location_type (id),
    ADD COLUMN default_children integer NOT NULL DEFAULT 0
        CONSTRAINT location_type_default_children_chk CHECK (default_children BETWEEN 0 AND 50),
    ADD CONSTRAINT location_type_child_not_self CHECK (child_type_id IS DISTINCT FROM id);

COMMENT ON COLUMN location_type.number_only IS
    'Las ubicaciones de este tipo dentro de otra llevan solo el número (-01), sin prefijo';
COMMENT ON COLUMN location_type.child_type_id IS
    'Sububicaciones que se crean al dar de alta una ubicación de este tipo';

-- La parte propia: el número solo, o prefijo y número.
CREATE OR REPLACE FUNCTION sga_location_segment() RETURNS trigger
LANGUAGE plpgsql AS $$
DECLARE
    v_prefix text;
    v_only boolean;
BEGIN
    IF NEW.seq IS NOT NULL THEN
        IF NEW.parent_id IS NULL THEN
            RAISE EXCEPTION 'Las ubicaciones de primer nivel tienen código libre, sin número' USING ERRCODE = 'SG016';
        END IF;
        SELECT code_prefix, number_only INTO v_prefix, v_only FROM location_type WHERE id = NEW.location_type_id;
        NEW.segment := CASE WHEN v_only THEN '' ELSE v_prefix END
                       || lpad(NEW.seq::text, greatest(2, length(NEW.seq::text)), '0');
    END IF;
    RETURN NEW;
END $$;

-- Cambiar «solo número» recodifica, igual que cambiar el prefijo.
DROP TRIGGER location_type_prefix ON location_type;
CREATE TRIGGER location_type_prefix
    AFTER UPDATE OF code_prefix, number_only ON location_type
    FOR EACH ROW WHEN (OLD.code_prefix IS DISTINCT FROM NEW.code_prefix OR OLD.number_only IS DISTINCT FROM NEW.number_only)
    EXECUTE FUNCTION sga_location_type_prefix();

-- Antes de quitar los prefijos: si dentro de una misma ubicación hay, por
-- ejemplo, NIV01 y CJO01, el cajón pasa a un número libre detrás de todos para
-- que no acaben los dos en -01. Primero los niveles, luego los cajones.
DO $$
DECLARE
    r record;
    v_used integer[];
    v_parent uuid := NULL;
    v_next integer;
BEGIN
    FOR r IN
        SELECT l.id, l.parent_id, l.seq
          FROM storage_location l JOIN location_type t ON t.id = l.location_type_id
         WHERE t.code IN ('NIVEL', 'CAJON') AND l.seq IS NOT NULL
         ORDER BY l.parent_id, CASE t.code WHEN 'NIVEL' THEN 0 ELSE 1 END, l.seq
    LOOP
        IF v_parent IS DISTINCT FROM r.parent_id THEN
            v_parent := r.parent_id;
            -- Partes antiguas que ya son solo un número (sin recodificar) también ocupan.
            SELECT coalesce(array_agg(segment::integer), '{}') INTO v_used
              FROM storage_location WHERE parent_id = r.parent_id AND seq IS NULL AND segment ~ '^[0-9]{1,4}$';
            -- Los que choquen van detrás del mayor número que haya dentro.
            SELECT greatest(coalesce(max(l.seq), 0), coalesce((SELECT max(x) FROM unnest(v_used) x), 0)) + 1 INTO v_next
              FROM storage_location l JOIN location_type t ON t.id = l.location_type_id
             WHERE l.parent_id = r.parent_id AND t.code IN ('NIVEL', 'CAJON');
        END IF;
        IF r.seq = ANY (v_used) THEN
            UPDATE storage_location SET seq = v_next, updated_at = now() WHERE id = r.id;
            v_used := v_used || v_next;
            v_next := v_next + 1;
        ELSE
            v_used := v_used || r.seq;
        END IF;
    END LOOP;
END $$;

UPDATE location_type SET number_only = true WHERE code IN ('NIVEL', 'CAJON');

-- Qué se crea dentro de cada tipo, y cuántas por defecto.
UPDATE location_type p SET child_type_id = c.id, default_children = x.n
  FROM (VALUES ('ESTANTERIA', 'NIVEL', 4), ('ARMARIO', 'NIVEL', 4), ('CAJONERA', 'CAJON', 5)) AS x (parent, child, n)
  JOIN location_type c ON c.code = x.child
 WHERE p.code = x.parent;
