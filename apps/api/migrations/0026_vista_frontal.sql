-- =============================================================================
-- IDOM ADA · Migración 0026 · Vista frontal de ubicaciones (rama labo-organizador)
--
-- Decisiones del 16/12/2026:
--   * Dentro de Almacén, cada ubicación puede verse de frente: la estantería
--     con sus puntales y baldas, el armario, la cajonera o una balda en detalle,
--     con los contenedores dibujados a su tamaño.
--   * La vista sale del árbol de ubicaciones que ya existe: cada ubicación de
--     dentro y cada contenedor ocupa un rectángulo (en cm) en el frontal de la
--     ubicación que lo contiene. Todas las medidas son opcionales; lo que no
--     tenga medidas se coloca solo al dibujarlo.
--   * Cada tipo de ubicación dice qué dibujo usa (plantilla de vista frontal).
--   * Cambiar las medidas y la estructura (baldas, puntales, tamaños) solo lo
--     pueden hacer perfiles de administración, nunca el usuario estándar.
-- =============================================================================

-- Plantilla de dibujo por tipo de ubicación.
--   RACK     estantería: puntales y baldas; las ubicaciones de dentro son baldas.
--   CABINET  armario: marco y baldas.
--   DRAWERS  cajonera: cajones apilados.
--   SHELF    una balda o posición en detalle: contenedores en fila.
ALTER TABLE location_type ADD COLUMN front_view text;
ALTER TABLE location_type ADD CONSTRAINT location_type_front_view_chk
    CHECK (front_view IS NULL OR front_view IN ('RACK', 'CABINET', 'DRAWERS', 'SHELF'));
UPDATE location_type SET front_view = 'RACK'    WHERE code = 'ESTANTERIA';
UPDATE location_type SET front_view = 'CABINET' WHERE code = 'ARMARIO';
UPDATE location_type SET front_view = 'DRAWERS' WHERE code = 'CAJONERA';
UPDATE location_type SET front_view = 'SHELF'   WHERE code IN ('NIVEL', 'POSICION', 'CAJON');

-- Medidas de la ubicación y su sitio en el frontal de la que la contiene.
--   frame_x  distancia desde la izquierda del frontal superior (cm)
--   frame_y  altura desde el suelo del frontal superior (cm). En una balda es
--            la altura de su superficie.
--   uprights posiciones de los puntales intermedios de una estantería (cm desde
--            la izquierda). Separan los vanos.
ALTER TABLE storage_location
    ADD COLUMN width_cm  numeric(8,1),
    ADD COLUMN height_cm numeric(8,1),
    ADD COLUMN depth_cm  numeric(8,1),
    ADD COLUMN frame_x   numeric(8,1),
    ADD COLUMN frame_y   numeric(8,1),
    ADD COLUMN uprights  numeric(8,1)[] NOT NULL DEFAULT '{}',
    ADD CONSTRAINT storage_location_size_chk CHECK (
        (width_cm  IS NULL OR width_cm  > 0) AND
        (height_cm IS NULL OR height_cm > 0) AND
        (depth_cm  IS NULL OR depth_cm  > 0) AND
        (frame_x   IS NULL OR frame_x  >= 0) AND
        (frame_y   IS NULL OR frame_y  >= 0));

-- Medidas por defecto de cada tipo de contenedor (frente: ancho × alto).
ALTER TABLE container_type
    ADD COLUMN default_width_cm  numeric(8,1),
    ADD COLUMN default_height_cm numeric(8,1),
    ADD CONSTRAINT container_type_size_chk CHECK (
        (default_width_cm  IS NULL OR default_width_cm  > 0) AND
        (default_height_cm IS NULL OR default_height_cm > 0));
UPDATE container_type SET default_width_cm = 120, default_height_cm = 100 WHERE code = 'PALET';
UPDATE container_type SET default_width_cm = 40,  default_height_cm = 30  WHERE code = 'CAJA';
UPDATE container_type SET default_width_cm = 60,  default_height_cm = 10  WHERE code = 'BANDEJA';
UPDATE container_type SET default_width_cm = 50,  default_height_cm = 40  WHERE code = 'GENERICO';

-- Medidas propias del contenedor (si no son las de su tipo) y su sitio en el
-- frontal de la ubicación donde está. frame_y > 0 sobre una balda = apilado.
ALTER TABLE container
    ADD COLUMN width_cm  numeric(8,1),
    ADD COLUMN height_cm numeric(8,1),
    ADD COLUMN frame_x   numeric(8,1),
    ADD COLUMN frame_y   numeric(8,1),
    ADD CONSTRAINT container_size_chk CHECK (
        (width_cm  IS NULL OR width_cm  > 0) AND
        (height_cm IS NULL OR height_cm > 0) AND
        (frame_x   IS NULL OR frame_x  >= 0) AND
        (frame_y   IS NULL OR frame_y  >= 0));

-- Al cambiar de ubicación, el contenedor pierde su sitio en el dibujo anterior:
-- se recoloca solo en el nuevo.
CREATE FUNCTION sga_container_reset_frame() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
    IF NEW.location_id IS DISTINCT FROM OLD.location_id THEN
        NEW.frame_x := NULL;
        NEW.frame_y := NULL;
    END IF;
    RETURN NEW;
END $$;

CREATE TRIGGER container_reset_frame
    BEFORE UPDATE OF location_id ON container
    FOR EACH ROW EXECUTE FUNCTION sga_container_reset_frame();

-- Permiso para cambiar medidas y estructura: solo perfiles de administración
-- (administrador técnico y responsable de almacén). El usuario estándar, el
-- responsable de proyecto y el de consulta solo ven la vista.
INSERT INTO permission (code, description) VALUES
    ('location.layout', 'Cambiar medidas y estructura de ubicaciones (vista frontal)');
INSERT INTO role_permission (role_id, permission_id)
SELECT r.id, p.id FROM role r, permission p
 WHERE r.code IN ('ADMIN_TECNICO', 'RESP_ALMACEN') AND p.code = 'location.layout';
