# IDOM ADA · Sistema de gestión de almacén

Sistema de Gestión de Almacén para un taller industrial: ubicaciones,
contenedores con QR, inventario, material restringido por proyecto,
documentación técnica y calibración de equipos.

## Estado

| Fase | Contenido | Estado |
| --- | --- | --- |
| 0 | Análisis y planificación | Completada |
| 1 | Cimientos: base de datos, login, roles, auditoría, backup | Completada y arrancada con Docker en Windows |
| 2 | Almacén físico: ubicaciones, contenedores, QR, escáner | Completada, pendiente de probar con móviles reales |
| 3 | Inventario: materiales, entradas, retiradas, recuentos, préstamos. Piloto en el taller | Completada, pendiente del piloto |
| 4 | Proyectos y autorizaciones: solicitudes de compra y autorizaciones para usar lo reservado | Completada ([instrucciones](docs/fase-4-instrucciones.md)) |
| 5 | Documentación, metrología y avisos por correo electrónico (los avisos dentro de la app ya funcionan) | Pendiente |
| 6 | Cierre y migración a servidor online | Pendiente |
| — | Mapa del taller con zonas pulsables | Más adelante, cuando esté el plano |
| Rama `labo-organizador` | Funciones del Organizador de laboratorio. De momento: vista frontal de estanterías, armarios y cajoneras ([instrucciones](docs/labo-organizador-instrucciones.md)) | En curso, solo en esta rama |

### Qué se puede hacer ya

- Entrar con usuario y contraseña, con cinco roles y permisos distintos.
- Montar el árbol de ubicaciones del almacén, duplicando estanterías enteras.
- Ver todo el almacén como un árbol desplegable y buscar dónde está cada cosa.
- Ordenar y filtrar las listas de ubicaciones, contenedores y usuarios.
- Editar varias ubicaciones, contenedores o materiales a la vez en una tabla.
- Códigos de ubicación heredados: al cambiar uno, cambian los de dentro.
- Fotos y comentarios (con respuestas) en ubicaciones, contenedores y contenidos, con avisos a
  responsables en una campana dentro de la app.
- Códigos de ubicación con prefijo por tipo (PAS01, EST03…), tipos editables y
  desactivar ubicaciones solo administradores, sin que desaparezcan.
- Registrar entrada paso a paso, buscador general y auditoría con filtros.
- Recepciones por identificar: foto, responsable y sitio provisional; el
  responsable completa qué es, proyecto, uso y si se guarda o se despliega.
- Eliminar ubicaciones vacías y sin historial (solo administradores).
- Proyectos con varios responsables y miembros; lo que hay en sus contenedores
  queda reservado para sus responsables.
- Herramientas y equipos por unidad: cada una con su código, su QR y su número
  de serie; si entran varias iguales, cada una se registra aparte.
- Borrar usuarios conservando su historial.
- Pre-recepciones: avisar de un pedido para que el almacén lo reconozca al recibirlo.
- El contenido va siempre en un contenedor o en una ubicación que guarda contenido
  (armario, cajonera, cajón); cada tipo de ubicación dice qué guarda y qué
  contenedores admite. Lo suelto antiguo se mete en una caja nueva con un botón.
- Mover varios contenedores a la vez y elegir cualquier destino en una lista
  desplegable, sin saberse el código.
- Registrar entrada por tipo (nuevo o ya registrado), para un proyecto o una
  persona (queda reservado) o de uso general; y varias cosas a la vez en lista.
- Familias agrupadas por tipo de contenido; tipos que se ordenan y se eliminan.
- Préstamos asociados a proyecto y estado Disponible / Prestado / Vencido.
- Inicio agrupado por bloques (Día a día, Inventario, Control, Administración);
  cada persona ve los suyos según sus permisos.
- Contenidos (antes «Materiales») con tipos editables: Material, Herramienta,
  Equipo y Consumible, cada uno con su prefijo de código (MAT-, HER-, EQU-, CSM-).
- Dar de alta contenedores, anidarlos y moverlos, con historial.
- Imprimir etiquetas QR en formato 6 × 4 pulgadas o en hojas A4 de 24.
- Escanear etiquetas con la cámara, con un lector USB o tecleando el código.
- Exportar ubicaciones y contenedores a Excel.
- Conectar móviles con una página de ayuda que descarga el certificado.
- Llevar el catálogo de materiales con familias y subfamilias propias.
- Meter, sacar, trasladar y recontar material escaneando la caja, con huella
  de quién, cuándo y para qué. Corregir errores revirtiendo movimientos.
- Prestar herramientas con fecha de devolución (14 días por defecto).
- Exportar materiales y stock a Excel.
- Consultar la auditoría y hacer copias de seguridad.

El registro de material llega en la Fase 3.

## Arranque

La guía paso a paso está en
[docs/fase-1-instrucciones.md](docs/fase-1-instrucciones.md). En resumen, hace
falta Docker (en Windows, Docker Desktop) y:

```
cp .env.example .env        # y cambiar las contraseñas
docker compose up --build -d
```

Después, abrir `https://localhost`. El navegador avisará de que el certificado
no es de confianza: es el certificado propio del sistema, y es lo esperado en
una instalación local. El primer administrador es el definido en `.env`, y el
sistema obliga a cambiar su contraseña al entrar.

### Qué se ha comprobado y qué no

| Elemento | Comprobado |
| --- | --- |
| Base de datos y reglas de integridad | Sí, 38 pruebas contra PostgreSQL 16 |
| API de acceso | Sí, 28 pruebas |
| Ubicaciones, contenedores y movimientos | Sí, 26 pruebas |
| Duplicar, exportar a Excel y árbol | Sí, 17 pruebas |
| Inventario (Fase 3) | Sí, 27 pruebas |
| Código heredado y edición en tabla | Sí, 12 pruebas y recorrido con navegador real |
| Fotos, comentarios y avisos | Sí, 9 pruebas y recorrido con navegador real, también en móvil |
| Prefijos por tipo, buscador, auditoría y registrar entrada | Sí, 7 pruebas y recorrido con navegador real |
| Recepciones por identificar y eliminar ubicaciones | Sí, 8 pruebas y recorrido con navegador real con tres usuarios |
| Tipos de contenido y listas desplegables | Sí, 3 pruebas y recorrido con navegador real sobre datos antiguos |
| Proyectos, responsables y reserva | Sí, 7 pruebas y recorrido con navegador real con tres usuarios |
| Herramientas y equipos por unidad | Sí, 3 pruebas y recorrido con navegador real con datos antiguos |
| Comentarios con respuestas, borrar usuarios y pre-recepciones | Sí, 4 pruebas y recorrido con navegador real |
| Ordenar, filtrar y vista de árbol | Sí, recorrido con un navegador real |
| Etiquetas QR legibles en los dos formatos | Sí, 4 pruebas que leen el QR del PDF |
| Web, API y proxy HTTPS funcionando juntos | Sí, recorrido completo con un navegador real |
| Mover escaneando con la cámara | Sí, con una cámara simulada que muestra una etiqueta real |
| Copia de seguridad y restauración sobre una base nueva | Sí, ejecutando los scripts contra PostgreSQL 16 |
| Arranque con `docker compose` en Windows | Sí, en el PC del taller (Fase 1) |
| Cámara e instalación del certificado en móviles reales | **No** |
| Impresión en papel de las etiquetas | **No** |

## Estructura

```
apps/api/migrations   Definición de la base de datos (SQL)
apps/api/src          Código de la API
apps/api/test         Pruebas automáticas
apps/web              Interfaz web (React)
infra/proxy           Proxy HTTPS (Caddy)
infra/backup          Copias de seguridad y restauración
docs                  Documentación
docker-compose.yml    Arranque del sistema completo
```

## Documentación

- [Instrucciones de instalación y uso (Fase 1)](docs/fase-1-instrucciones.md)
- [Almacén físico, etiquetas y móviles (Fase 2)](docs/fase-2-instrucciones.md)
- [Inventario: materiales, entradas, retiradas y préstamos (Fase 3)](docs/fase-3-instrucciones.md)
- [Modelo de datos](docs/modelo-de-datos.md)

## Tecnología

Node.js 22, TypeScript, PostgreSQL 16, React y Docker Compose.

## Para desarrolladores

Pruebas, contra un PostgreSQL vacío que se pueda borrar:

```
cd apps/api
npm ci
TEST_DATABASE_URL=postgresql://usuario:clave@localhost:5432/sga_test npm test
```

Desarrollo sin Docker, con dos terminales:

```
cd apps/api && DATABASE_URL=postgresql://... COOKIE_SECURE=false ADMIN_USERNAME=admin ADMIN_PASSWORD=... npm run dev
cd apps/web && npm run dev
```
