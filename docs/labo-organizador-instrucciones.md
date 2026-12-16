# Rama «labo-organizador» · Vista frontal de ubicaciones: instrucciones

Esta rama es una versión aparte del SGA donde se van incorporando funciones del
«Organizador de laboratorio» (el HTML con plano, proyectos, cronograma y
almacén de palés). La versión principal (`main`) no cambia.

Primera entrega (16/12/2026): **vista frontal** de estanterías, armarios,
cajoneras y baldas dentro de Almacén.

Decisiones tomadas:

- La vista sale del árbol de ubicaciones que ya existe. No hay un segundo
  modelo: una balda es un Nivel, un cajón es un Cajón, y cada contenedor se
  dibuja en la ubicación donde está.
- Todas las medidas son opcionales. Lo que no tiene medidas se coloca solo.
- Si algo no encaja en el dibujo (no cabe en altura, atraviesa un puntal, se
  sale de la balda o se solapa), **solo se avisa**, igual que con la capacidad.
- Cambiar medidas y estructura solo lo pueden hacer los perfiles de
  administración: **Administrador técnico** y **Responsable de almacén**. El
  usuario estándar, el responsable de proyecto y el de consulta solo ven la vista.

## 1. Instalar la rama sin tocar la versión del piloto

La rama se instala como un **segundo programa**, en otra carpeta, con su propia
base de datos y en otro puerto. El piloto sigue funcionando igual.

1. Entra en <https://github.com/castrokerman/sga-taller/tree/labo-organizador>,
   pulsa «Code» → «Download ZIP» y descomprímelo en una carpeta **nueva**, por
   ejemplo `C:\sga-labo`. Nunca encima de `C:\sga-taller`.
2. Copia el archivo `.env` de `C:\sga-taller` a `C:\sga-labo` y, en la copia,
   cambia estas líneas (ya existen, solo cambia el valor):

   ```
   HTTP_PORT=8080
   HTTPS_PORT=8443
   HTTPS_SUFFIX=:8443
   BACKUP_PATH=./backups
   ADMIN_PASSWORD=una-contrasena-de-10-o-mas
   SEED_DEMO=true
   ```

   `BACKUP_PATH` evita que sus copias se mezclen con las del piloto.
   `ADMIN_PASSWORD` hace falta porque esta base de datos empieza vacía.
3. En la ventana negra:

   ```
   cd C:\sga-labo
   docker compose up --build -d
   ```

   En esta rama el `docker-compose.yml` se llama `sga-labo` (el del piloto,
   `sga-taller`), así que Docker crea contenedores y base de datos aparte.
4. Abre <https://localhost:8443>. El piloto sigue en <https://localhost>.

Para pararla: `cd C:\sga-labo` y `docker compose down` (sin `-v`). No afecta al piloto.

### Probar con una copia de los datos reales (opcional)

1. Copia un fichero `sga-....dump` de la carpeta de copias del piloto a
   `C:\sga-labo\backups`.
2. En `C:\sga-labo`:

   ```
   docker compose stop api
   docker compose exec backup sh /scripts/restore.sh /backups/sga-AAAAMMDD-HHMMSS.dump
   docker compose start api
   ```

   La prueba pasa a tener los datos del piloto de ese momento, y al arrancar se
   le añade lo nuevo de la rama. El piloto no se entera de nada.

## 2. Ver una ubicación de frente

1. Entra en **Almacén** y abre una estantería, un armario, una cajonera o un nivel.
2. Arriba a la derecha, junto a «Lista» y «Árbol», pulsa **«Frontal»**.
   La elección se recuerda para la próxima vez.

Qué se ve:

- **Estantería:** puntales (azul), baldas (naranja) con su código y su altura,
  y encima los contenedores a escala. Las posiciones de cada balda aparecen
  separadas con una línea discontinua.
- **Armario:** el marco y sus baldas.
- **Cajonera:** los cajones apilados, con cuántos contenedores y contenidos tiene cada uno.
- **Nivel, posición o cajón:** esa balda en detalle.
- El **color** de cada contenedor es el de su proyecto; gris es uso general.
- El **%** de cada balda es el ancho ocupado.
- Si un contenedor **no encaja**, sale con borde rojo discontinuo y un aviso
  debajo con el motivo.

Al pasar el ratón por un contenedor se ve su ficha rápida (proyecto,
responsable, contenido). Al pulsarlo se abre su ficha. Al pulsar una balda o
un cajón se entra en esa ubicación.

## 3. Fijar medidas (solo administración)

En la vista frontal, **«Editar medidas»**:

- **Ancho, alto y fondo** de la ubicación, en cm.
- **Puntales intermedios** (solo estanterías): su posición en cm desde la
  izquierda, separados por comas. Ejemplo: `135` para dos vanos en una
  estantería de 270.
- **Baldas:** altura de cada balda desde el suelo, desde dónde empieza y su
  ancho (si solo ocupa un vano).
- **Contenedores:** ancho y alto (vacío = las medidas de su tipo), y dónde
  está en su balda: desde la izquierda y a qué altura (más de 0 = apilado).

Un campo vacío se calcula solo; el número en gris es el que se está usando.
**«Fijar lo automático»** copia esos números a los campos vacíos, para
retocar a partir de ahí. Si añades puntales, guarda primero y fija después:
así la colocación automática ya los tiene en cuenta.

**«Tipos y medidas por defecto»** cambia, para todo un tipo:

- qué dibujo usa cada tipo de ubicación (estantería, armario, cajonera, balda o ninguno);
- las medidas de frente de cada tipo de contenedor (de partida: palet 120 × 100,
  caja 40 × 30, bandeja 60 × 10, genérico 50 × 40).

Todos los cambios quedan en **Auditoría** («ubicacion.vista_frontal»,
«tipo_ubicacion.vista_frontal», «tipo_contenedor.medidas»).

Cuando un contenedor se mueve a otra ubicación, pierde su sitio en el dibujo
anterior y se coloca solo en el nuevo.

## 4. Qué viene después en esta rama

1. **Arrastrar contenedores** en la vista: dentro de la misma balda solo cambia
   el dibujo; a otra balda es un traslado real con huella.
2. **Editor de estructura arrastrando** baldas y puntales (solo administración).
3. Exportar la vista a PDF o imagen para pegarla en la estantería.
4. Otras funciones del organizador: plano del laboratorio con zonas, reservas
   de zonas por proyecto y cronograma.

## Para quien mantenga el código

- Migración `0026_vista_frontal.sql`: plantilla por tipo (`location_type.front_view`),
  medidas y posición en `storage_location` y `container`, medidas por defecto en
  `container_type`, trigger que borra la posición al cambiar de ubicación y
  permiso `location.layout` (ADMIN_TECNICO y RESP_ALMACEN).
- API: `apps/api/src/routes/layout.ts` (`GET/PUT /api/locations/:id/front-view`,
  `PUT /api/location-types/:code/front-view`, `PUT /api/container-types/:code/size`,
  `GET /api/front-view/types`). Pruebas en `apps/api/test/vista-frontal.test.ts`.
- Web: el cálculo está en `apps/web/src/components/frontLayout.ts` (sin dibujo)
  y el dibujo SVG y el editor en `FrontView.tsx`.
- Los cambios en archivos de `main` son mínimos (registro de rutas, una columna
  más en `LOCATION_SELECT`, el botón «Frontal»), para que fusionar sea sencillo.
