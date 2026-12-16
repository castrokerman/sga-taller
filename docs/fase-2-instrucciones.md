# Fase 2 · Almacén físico: instrucciones

Con esta fase el sistema ya sirve para organizar el almacén: crear las
ubicaciones, dar de alta palets y cajas, imprimir sus etiquetas QR, escanearlas
con el móvil y mover contenedores. Todavía no se registra material: eso llega
en la Fase 3.

Esta guía da por hecho que la Fase 1 ya está funcionando en tu ordenador. Si
no, empieza por [fase-1-instrucciones.md](fase-1-instrucciones.md).

## 1. Actualizar el sistema

1. Haz una copia de seguridad, por precaución. En la ventana negra, situado en
   la carpeta del proyecto:

   ```
   docker compose exec backup sh /scripts/backup.sh
   ```

2. En GitHub, acepta el pull request de la Fase 2 («Merge pull request»).
3. Descarga el ZIP nuevo (botón verde «Code», «Download ZIP») y descomprímelo
   **encima** de la carpeta actual, aceptando reemplazar los ficheros. Tu
   fichero `.env` y la carpeta `backups` no se tocan.
4. Aplica la actualización:

   ```
   docker compose up --build -d
   ```

   Tarda unos minutos. La base de datos se actualiza sola y no se pierde nada.
5. Abre `https://localhost`. Si la pantalla de inicio no muestra «Escanear QR»
   y «Almacén» activos, recarga la página con Ctrl+F5.

## 2. Qué hay de nuevo

| Pantalla | Para qué sirve | Quién la ve |
| --- | --- | --- |
| **Almacén** | Recorrer el árbol de ubicaciones y ver qué contenedores hay en cada una | Todos |
| **Ficha de contenedor** | Ver dónde está, qué lleva dentro y su historial | Todos |
| **Escanear QR** | Escanear una etiqueta y abrir su ficha | Todos |
| **Mover** | Cambiar uno o varios contenedores de sitio, eligiendo el destino en una lista o escaneándolo | Todos menos consulta |
| **Etiquetas QR** | Descargar el PDF para imprimir | Todos menos consulta |
| **Crear y editar** ubicaciones y contenedores | Montar y mantener el almacén | Responsable de almacén y administrador |
| **Tipos** | Añadir tipos nuevos de ubicación y de contenedor | Administrador |

## 3. Montar el almacén

Entra con un usuario que sea responsable de almacén, por ejemplo
`demo.almacen`.

### Ubicaciones: lo que no se mueve

Las ubicaciones forman un árbol: una zona contiene pasillos, un pasillo
contiene estanterías, y así hasta la posición concreta. Los armarios y cajones
también son ubicaciones.

1. En «Almacén», pulsa «Nueva ubicación» y crea las zonas principales. Por
   ejemplo, `COM` para la zona común y `ALM-A` para el almacén principal.
2. Entra en una zona y pulsa «Nueva ubicación dentro». Elige el **tipo**; el
   código se forma solo con tres partes:
   - el código de la ubicación que la contiene;
   - el **prefijo del tipo** (Pasillo → `PAS`, Estantería → `EST`, Nivel → `NIV`…);
   - un **número**.

   Las dos primeras salen en gris y no se pueden cambiar. El número se propone
   solo (el siguiente libre) y se puede ajustar. Dentro de `ALM-A`, un pasillo
   queda `ALM-A-PAS01`.
3. Repite hasta el nivel de detalle que necesites. El tipo propuesto es el que
   ya tienen las de al lado o el que suele ir dentro.

Las **zonas** de primer nivel (`ALM-A`, `COM`, `TALLER`…) tienen código libre.

**Prefijos de los tipos.** Se ven y se cambian en «Tipos». Si cambias el de un
tipo (por ejemplo, Nivel de `NIV` a `BAL`), se recodifican solas todas las
ubicaciones de ese tipo y las que llevan dentro. Lo mismo con los tipos de
contenedor: si Caja pasa de `CAJ` a `CJA`, `CAJ-000014` pasa a `CJA-000014`.
Solo los administradores pueden cambiar los tipos.

**El código se hereda.** Si cambias el código de una ubicación, cambian solos
los de todas las que lleva dentro, a cualquier profundidad. Por ejemplo, si
`ALM-A-PAS01` pasa a ser `ALM-A-PAS10`, su estantería `ALM-A-PAS01-EST01`
pasa a `ALM-A-PAS10-EST01`, y así hacia abajo. Lo mismo ocurre si cambias su
tipo o la mueves dentro de otra (conserva su número si está libre).

Un esquema de códigos que funciona bien:

| Código | Qué es |
| --- | --- |
| `COM` | Zona común |
| `COM-ARM01` | Armario de líquidos |
| `ALM-A` | Almacén principal |
| `ALM-A-PAS01` | Pasillo 1 |
| `ALM-A-PAS01-EST01` | Estantería 1 |
| `ALM-A-PAS01-EST01-NIV02` | Nivel 2 |
| `ALM-A-PAS01-EST01-NIV02-POS01` | Posición 1 |

**Capacidad.** Al crear o editar una ubicación puedes indicar cuántos
contenedores admite. Si se supera, el sistema avisa y deja continuar.

**Cambiar un código** no cambia su QR: la etiqueta que ya esté pegada sigue
valiendo y lleva a la ubicación correcta. Lo que no cambia es el texto impreso
en ella, así que conviene reimprimir las etiquetas de las ubicaciones
afectadas. El sistema te dice cuántas han cambiado.

**Ubicaciones creadas antes de esta codificación.** En «Almacén» aparece un
aviso con la lista «ahora → pasará a». Cada una conserva su número: `ALM-A-P01`
pasa a `ALM-A-PAS01` y `ALM-A-P01-E03` a `ALM-A-PAS01-EST03`. No se aplica
nada hasta que pulsas «Recodificar».

**Desactivar una ubicación.** Solo lo puede hacer un administrador, desde
«Editar». La ubicación **no desaparece**: se sigue viendo en gris y tachada,
pero no admite contenedores ni material nuevos. Se puede volver a activar. En
las listas, el filtro «Estado» separa las activas de las desactivadas. En las
listas y en el árbol llevan la etiqueta amarilla **«Inactiva»**.

**Eliminar una ubicación.** También solo un administrador, desde «Editar» →
«🗑 Eliminar». Pide confirmación y no se puede deshacer: la ubicación
desaparece y su QR deja de funcionar. Solo se puede si está vacía (sin
ubicaciones dentro, contenedores, material ni comentarios) y sin historial de
movimientos. Si no, el sistema lo dice y hay que desactivarla.

### Editar varias a la vez

En las listas de ubicaciones, contenedores y materiales hay un botón **«Editar
en tabla»**. Abre las filas que se ven en ese momento como una hoja de cálculo:

- Cambia lo que quieras en cualquier fila. Lo cambiado se marca en amarillo.
- **«Poner en las N filas»** pone el mismo valor en todas de una vez, por
  ejemplo la misma capacidad o el mismo responsable.
- **«Guardar»** guarda todo junto. Si alguna fila tiene un error, no se guarda
  ninguna y el mensaje dice cuál es.
- Para editar solo unas cuantas, filtra primero la lista: la tabla coge
  únicamente las que se ven.
- También funciona desde la **vista de árbol** de «Almacén»: «Editar en
  tabla» coge todo lo que esté desplegado (o lo encontrado al buscar), con
  sangría para ver qué va dentro de qué. Pulsa «Desplegar todo» antes para
  editarlo todo. Si están visibles los contenedores, salen en una segunda
  tabla.

En ubicaciones se puede cambiar la parte final del código, el nombre, el tipo,
la capacidad, la descripción y si está activa. En contenedores, la
descripción, el responsable y la política. En materiales, la descripción, la
familia, el aviso de stock bajo, si se presta, el fabricante y su referencia,
el material, la calidad, las dimensiones y si está de baja.

**Duplicar.** Para crear muchas ubicaciones iguales, abre una y pulsa
«Duplicar», junto a «Editar». El sistema propone la siguiente parte final
libre (`E01` → `E02`) y el nombre con el número siguiente. El principio del
código, como al crear, no se puede cambiar.

- Si la ubicación tiene otras dentro, puedes marcar «Copiar también las
  ubicaciones de dentro». Una estantería con 4 niveles y 3 posiciones por nivel
  se copia entera, con los códigos cambiados: `ALM-A-P01-E01-N02-S03` pasa a
  `ALM-A-P01-E02-N02-S03`.
- Los contenedores no se copian. Las copias tienen QR nuevo.
- Puedes pulsar «Duplicar» varias veces seguidas desde el original: cada vez
  propone el siguiente código libre.

### Dónde va el contenido

El contenido (materiales, herramientas, equipos, consumibles) está **siempre
dentro de un contenedor**, salvo cuando está desplegado o prestado. Hay dos
clases de ubicación, y cada tipo de ubicación dice a cuál pertenece en
«Tipos», columna «Qué guarda»:

- **Contenido directamente:** muebles que hacen de contenedor. Por defecto,
  Armario, Cajonera y Cajón. Se puede registrar contenido en ellos sin caja.
- **Solo contenedores:** zonas, pasillos, estanterías, niveles, posiciones.
  Aquí se colocan palets, cajas y bandejas, y el contenido va dentro de ellos.
  En la ficha pone «solo contenedores» y no sale «+ Entrada». En las listas
  desplegables salen en gris con «(solo contenedores)».

Cada tipo de ubicación puede limitar también **qué contenedores admite**
(columna «Contenedores que admite»): por ejemplo, que en un nivel solo quepan
cajas y bandejas, no palets. Sin ninguno marcado, admite cualquiera. Si se
intenta poner uno que no admite, el sistema lo impide y dice cuáles sí.

**Contenido que ya estaba suelto.** Si una ubicación pasa a «Solo
contenedores» y tenía contenido suelto, su ficha lo avisa en amarillo con un
botón «Meter todo en una caja nueva»: crea una caja allí mismo y mete dentro
todo lo suelto, con lo reservado para proyectos incluido. Después imprime la
etiqueta de la caja.

### Contenedores: lo que se mueve

1. Entra en la ubicación donde está físicamente el contenedor y pulsa «Nuevo
   contenedor aquí».
2. Elige el tipo (palet, caja, bandeja o genérico) y cuántos. El sistema les
   da código automáticamente: `PAL-000001`, `PAL-000002`…
3. Para meter cajas dentro de un palet, abre la ficha del palet y pulsa «Nuevo
   contenedor dentro».

Las cajas son desechables por defecto y los palets y bandejas reutilizables.
Se cambia en «Editar».

**Fotos en miniatura.** Si el contenedor o el contenido tiene foto, sale en
pequeño junto a su código o su título, en su ficha y en el árbol. Al pasar el
cursor por encima de cualquier miniatura se ve en grande al lado; al pulsarla
(o tocarla en el móvil) se abre ampliada sobre la página, sin abrir la ficha.
Se cierra pulsando fuera, con la ✕ o con Esc. En la tabla «Contenido» de cada
contenedor o ubicación, cada línea lleva la miniatura de su foto (📦 si no
tiene). Las herramientas y equipos que van por unidad no tienen «Recuento»:
cada una es una sola pieza con su código.

**Dos clases de foto en cada contenedor.** En su ficha hay dos apartados:

- **Fotos del contenedor:** para reconocer el propio contenedor. La primera es
  la principal y es la que sale en miniatura en listas y árbol.
- **Foto del contenido:** lo que lleva dentro. La más reciente es la actual y
  las anteriores quedan como historial. En el móvil, «📷 Actualizar foto» abre
  directamente la cámara.

Las últimas fotos del contenido salen también arriba en la ficha, entre los
datos del contenedor y su estado: la actual más grande y, al lado, las
anteriores. Las ubicaciones con foto la muestran en miniatura junto a su
código, en su ficha y en el árbol.

Cada vez que entra o sale contenido de un contenedor (entrada, retirada,
traslado, préstamo, devolución o revertir), el aviso verde del resultado
pregunta «¿Quieres actualizar la foto de los contenidos en el interior?» con
los botones «Hacer foto» y «Ahora no».

**Descripción del contenido.** Al crear o editar un contenedor se puede
escribir qué lleva dentro («tornillería M6», «chapa aluminio 2 mm, 12
hojas»). Sale como una nube verde 📦 en la ficha, en las listas, en el árbol y
en el buscador, y el buscador la encuentra.

**Duplicar un contenedor** crea copias iguales (tipo, descripción,
responsable y política) en el mismo sitio, hasta 50 de una vez. Si lleva
otros contenedores dentro, puedes copiarlos también: se crean vacíos y con
códigos nuevos. El material nunca se copia.

### Ordenar y filtrar

Encima de cada lista de ubicaciones, contenedores o usuarios hay una barra:

- **Casilla de búsqueda:** filtra mientras escribes, sin importar tildes ni
  mayúsculas, y resalta en amarillo lo que coincide.
- **«Ordenar por»** y el botón de la flecha, que invierte el sentido. Cada
  lista recuerda en ese dispositivo el último orden elegido.
- Por código hay dos órdenes: **«Código (1, 2, 10)»** ordena los números por
  su valor, y **«Código alfanumérico (1, 10, 2)»** compara carácter a
  carácter, como un ordenador o Excel.
- **«Filtros»** abre filtros por campos. Por ejemplo, en contenedores: tipo,
  responsable, política y si llevan otros contenedores dentro. En ubicaciones:
  tipo y estado (vacías, con contenido o con la capacidad superada).

Cada filtro activo aparece como una etiqueta con su aspa para quitarlo, junto
al recuento («3 de 14 contenedores»).

### Vista de árbol

En la pantalla principal de «Almacén», el selector «Lista | Árbol» muestra todo
el almacén anidado.

- Cada rama se despliega o se pliega con su flecha. «Desplegar todo» y «Plegar
  todo» lo hacen de golpe.
- «Mostrar contenedores» añade los palets, cajas y bandejas, en azul, dentro de
  su ubicación.
- La búsqueda deja solo lo que coincide y el camino hasta ello, ya desplegado.
  Sirve para saber dónde está algo sin recorrer el almacén.
- **«Mostrar ubicaciones»** y **«Mostrar contenedores»**: sin ubicaciones,
  salen solo los contenedores, cada uno con la ubicación donde está. La lista
  **«Todos los tipos»** filtra por un tipo de ubicación o de contenedor (por
  ejemplo, solo los palets), con el camino hasta cada uno. En la ficha de una
  ubicación, en vista de lista, las mismas dos casillas ocultan una sección u
  otra.
- En el móvil, las nubes van debajo del código, una encima de otra, para que el
  código se lea entero.
- Junto a cada contenedor salen sus nubes: 📦 en verde, la descripción de lo
  que lleva dentro; en violeta, 🔒 el proyecto al que está asignado y 👤 su
  responsable y los responsables del proyecto. El tipo sale en azul en los
  contenedores y en gris en las ubicaciones.
- Pulsar una línea abre su ficha. La vista elegida se recuerda la próxima vez.
- **Dentro de cada ubicación** también está el selector «Lista | Árbol»: el
  árbol muestra solo lo que cuelga de ella.

### Exportar a Excel

En la pantalla principal de «Almacén», pulsa «Exportar a Excel» y elige
«Ubicaciones» o «Contenedores». Se descarga un fichero `.xlsx` con todo el
almacén, con la ruta completa de cada elemento y filtros en la cabecera.

Es una copia para consultar: lo que cambies en el Excel no vuelve al sistema.

## 4. Imprimir las etiquetas QR

En cualquier ubicación o contenedor, pulsa «Etiquetas QR». Se descarga un PDF.

| Formato | Cuándo usarlo |
| --- | --- |
| **6 × 4 pulgadas** | Impresora de etiquetas de rollo. Una etiqueta por página. Buena para palets y estanterías. |
| **Hoja A4 de 24 pegatinas** (70 × 37 mm) | Impresora normal, con hojas adhesivas de papelería. Buena para cajas y cajones. |

Desde una ubicación puedes imprimir de una vez su etiqueta, las de todas las
ubicaciones que contiene o las de todos sus contenedores.

**Al imprimir, elige «Tamaño real» o escala al 100 %.** Si el programa ajusta
el PDF a la página, las pegatinas de la hoja A4 salen descuadradas.

El QR solo contiene un identificador. No lleva escrito ni el sitio ni el
contenido, así que la etiqueta no hay que reimprimirla aunque el contenedor
cambie de lugar o de contenido.

## 5. Escanear y mover

En todos los pasos de «¿a dónde?» (mover, trasladar contenido, devolver un
préstamo…) hay una lista desplegable con todo el almacén, así que no hace
falta saberse el código. El escáner sigue debajo para quien prefiera la
etiqueta.

### Con la cámara

1. Pulsa «Escanear QR» y apunta a una etiqueta. Se abre la ficha de lo que
   sea: ubicación, contenedor, herramienta, equipo o material.
2. Para mover un contenedor: abre su ficha, pulsa «Mover» y **elige el destino
   en la lista desplegable** o escanea su etiqueta. Puede ser una ubicación u
   otro contenedor. Las ubicaciones que no admiten ese tipo de contenedor salen
   en gris.
   Para mover **varios a la vez**, entra en la ubicación donde están, pulsa
   «Mover» en la sección «Contenedores», marca cuáles (o «Todos») y elige el
   destino.
3. Revisa el mensaje («Mover PAL-000001 a la ubicación ALM-A-P01-E02») y pulsa
   «Confirmar».

Al mover un palet se mueve todo lo que lleva dentro. Al mover una caja que
estaba dentro de un palet, sale del palet.

### Sin cámara

Debajo de la imagen de la cámara hay una casilla. Sirve para:

- **Teclear el código** legible, por ejemplo `PAL-000001`. Da igual mayúsculas
  o minúsculas.
- **Usar un lector QR USB.** Estos lectores funcionan como un teclado: haz clic
  en la casilla y dispara el lector.

En un ordenador de sobremesa sin cámara, esta es la forma normal de trabajar.

## 6. Usar el móvil

La cámara solo funciona si el móvil entra al sistema por una conexión segura
en la que confíe. Son tres pasos, y se hacen una sola vez.

### 6.1. Abrir el sistema a la red del taller

1. En el ordenador del SGA, abre la ventana negra y escribe `ipconfig`. Anota
   la «Dirección IPv4», algo como `192.168.1.50`.
2. Abre la configuración con `notepad .env` y cambia la línea `SITE_ADDRESS`:

   ```
   SITE_ADDRESS=localhost, 192.168.1.50
   DEFAULT_SNI=192.168.1.50
   ```

   La segunda línea, con la IP sola, es necesaria para que el móvil pueda
   abrir la versión segura (`https`). Sin ella, Safari dice «no ha podido
   establecer una conexión segura con el servidor».

3. Aplica el cambio con `docker compose up -d`.
4. Si Windows pregunta por el cortafuegos, permite el acceso en redes privadas.
5. En el móvil, conectado a la wifi del taller, abre `https://192.168.1.50`
   (con tu IP).

Conviene que esa IP sea fija. Si el router la cambia, el móvil dejará de
encontrar el sistema; pide a quien gestione la red que la reserve.

### 6.2. Probar primero sin instalar nada

El navegador mostrará un aviso de conexión no privada. Pulsa «Avanzado» y
«Continuar». Entra y abre «Escanear QR».

- Si la cámara funciona, puedes dejarlo así para el piloto.
- Si no pide permiso de cámara o dice que no está disponible, sigue con el
  paso 6.3.

### 6.3. Instalar el certificado del sistema en el móvil

**La forma fácil:** en el móvil, abre `http://192.168.1.50/movil` (con tu IP,
y con `http`, sin la «s»). Es una página del propio sistema con un botón para
descargar el certificado y los pasos para iPhone y Android. En iPhone hay que
abrirla con **Safari**.

La pantalla del escáner también enlaza a esa página cuando la cámara no está
disponible.

**La forma manual**, si la anterior no funciona:

1. En el ordenador del SGA, extrae el certificado a la carpeta del proyecto:

   ```
   docker compose cp proxy:/data/caddy/pki/authorities/local/root.crt sga-raiz.crt
   ```

2. Envía el fichero `sga-raiz.crt` al móvil, por correo o por cable.
3. Instálalo:

   | Dispositivo | Pasos |
   | --- | --- |
   | **Android** | Ajustes, «Seguridad» o «Seguridad y privacidad», «Más ajustes de seguridad», «Cifrado y credenciales», «Instalar un certificado», «Certificado de CA». Elige el fichero. Los nombres cambian según la marca; el buscador de Ajustes encuentra «certificado». |
   | **iPhone y iPad** | Abre el fichero y acepta «Permitir». Ve a Ajustes, «Perfil descargado», «Instalar». Después, Ajustes, General, Información, «Ajustes de confianza de certificados», y activa el del SGA. |
   | **Windows** | Doble clic en el fichero, «Instalar certificado», «Equipo local», «Colocar todos los certificados en el siguiente almacén», «Entidades de certificación raíz de confianza». |

4. Cierra el navegador del móvil del todo y vuelve a abrir la dirección. Ya no
   debe aparecer el aviso.

El fichero `sga-raiz.crt` no es secreto: se puede enviar por correo sin
problema.

### 6.4. Poner el icono en la pantalla del móvil

- **Android (Chrome):** menú de los tres puntos, «Añadir a pantalla de inicio»
  o «Instalar aplicación».
- **iPhone (Safari):** botón de compartir, «Añadir a pantalla de inicio».

Se abre a pantalla completa, como una aplicación más.

## 7. Qué probar

- [ ] Tras actualizar, «Escanear QR» y «Almacén» aparecen activos en el inicio.
- [ ] Crear una zona, un pasillo dentro y una estantería dentro del pasillo.
- [ ] La ruta de arriba («Almacén › ALM-A › ALM-A-P01…») permite volver atrás.
- [ ] Crear un palet en la estantería y dos cajas dentro del palet.
- [ ] Descargar las etiquetas en los dos formatos e imprimir una hoja.
- [ ] Escanear una etiqueta impresa con el móvil: se abre su ficha.
- [ ] Mover el palet a otra estantería escaneando el destino.
- [ ] Abrir una de las cajas: indica la estantería nueva y que sigue dentro del
      palet.
- [ ] Sacar una caja del palet moviéndola a otra ubicación.
- [ ] Intentar meter el palet dentro de una de sus cajas: el sistema lo impide.
- [ ] Poner capacidad 1 a una ubicación y meter dos contenedores: avisa y deja
      continuar.
- [ ] Teclear un código a mano en el escáner, por ejemplo `pal-000001`.
- [ ] Retirar una caja vacía: desaparece de las listas pero su QR la sigue
      identificando.
- [ ] Con `demo.consulta`: se puede ver todo, pero no aparecen «Mover» ni los
      botones de crear.
- [ ] Como `admin`, en «Tipos», añadir un tipo de contenedor nuevo y usarlo.
- [ ] En «Auditoría» aparecen las altas y los movimientos.
- [ ] Duplicar una estantería con sus niveles y posiciones, y comprobar los
      códigos de la copia.
- [ ] Duplicar un palet con sus cajas, pidiendo 2 copias.
- [ ] Exportar ubicaciones y contenedores a Excel y abrir los ficheros.
- [ ] Ordenar una lista por número de contenedores e invertir el orden.
- [ ] Filtrar contenedores escribiendo parte de una descripción y con un filtro
      por tipo; quitar los filtros con su aspa.
- [ ] Pasar a la vista de árbol, desplegar todo y buscar el código de una caja.
- [ ] En «Tipos», poner que los niveles solo admiten cajas y bandejas; intentar
      crear un palet en un nivel (lo impide) y una caja (sí).
- [ ] Intentar registrar contenido directamente en una estantería (no deja) y
      en un armario (sí).
- [ ] En una ubicación con contenido suelto antiguo, pulsar «Meter todo en una
      caja nueva».
- [ ] Mover varios contenedores a la vez desde su ubicación, eligiendo el
      destino en la lista desplegable.
- [ ] Asignar un palet a un proyecto y verlo en el árbol con sus nubes de
      proyecto y responsables.
- [ ] En el móvil, abrir `http://IP/movil` e instalar el certificado.

## 8. Si algo falla

| Síntoma | Qué hacer |
| --- | --- |
| Tras actualizar, la web sigue como antes | Recarga con Ctrl+F5. Si sigue igual, comprueba que descomprimiste el ZIP encima de la carpeta correcta y repite `docker compose up --build -d`. |
| «La cámara no está disponible» | El móvil no confía en la conexión. Sigue el apartado 6.3. Mientras tanto, se puede teclear el código. |
| «No hay permiso para usar la cámara» | Se denegó el permiso. En el navegador, toca el candado junto a la dirección y permite la cámara. |
| La cámara se ve pero no lee | Acerca o aleja el móvil hasta que el QR ocupe buena parte del recuadro, y evita reflejos. Las etiquetas pequeñas se leen mejor de cerca. |
| El móvil no llega a `https://192.168.1.50` | Comprueba que está en la misma wifi, que la IP es la actual (`ipconfig`), que está en `SITE_ADDRESS` y en `DEFAULT_SNI`, y que el cortafuegos de Windows permite el acceso. |
| «No ha podido establecer una conexión segura» | Falta la línea `DEFAULT_SNI` con la IP del PC en el `.env`. Añádela y ejecuta `docker compose up -d --force-recreate proxy`. |
| Las pegatinas A4 salen descuadradas | Imprime a tamaño real, sin «Ajustar a la página». |
| «Ese código no corresponde a nada registrado» | El QR no es del SGA, o el código tecleado no existe. |

Si no se resuelve, envía el resultado de:

```
docker compose ps
docker compose logs --tail 200
```

## 9. Qué está comprobado y qué no

| Elemento | Estado |
| --- | --- |
| Ubicaciones, contenedores anidados, movimientos y retiradas | Comprobado: 26 pruebas automáticas |
| Duplicar ubicaciones y contenedores, y exportar a Excel | Comprobado: pruebas automáticas y navegador real |
| Ordenar, filtrar y vista de árbol | Comprobado con un navegador real, en escritorio y móvil |
| Página para conectar el móvil y descarga del certificado | Comprobado: el certificado descargado valida la conexión segura |
| Los QR de las etiquetas en PDF se leen, en los dos formatos | Comprobado: se genera el PDF, se convierte en imagen y se lee el QR |
| Recorrido completo en la web, en escritorio y móvil | Comprobado con un navegador real |
| Mover un contenedor escaneando una etiqueta con la cámara | Comprobado con una cámara simulada que muestra una etiqueta real |
| Actualización de una base de datos de la Fase 1 | Comprobado |
| Cámara de un móvil real, Android o iPhone | **Sin comprobar** |
| Instalación del certificado en móviles | **Sin comprobar**: los pasos son los habituales, pero los menús varían |
| Impresión en papel y lectura de la etiqueta impresa | **Sin comprobar** |
| Lector QR USB | **Sin comprobar** |

## Retirar un contenedor que lleva cosas

En la ficha del contenedor, **«Retirar»**. Si está vacío, se retira (conserva
su historial y su QR). Si lleva cosas, sale la lista de lo que hay dentro y,
**para cada una**, eliges:

- **🗑 A la basura:** sale del inventario (queda como retirada en el
  historial). Una herramienta o equipo con su código queda de baja.
- **🚚 A otro sitio del taller:** eliges el sitio en la lista y se traslada
  allí. Si estaba reservado para un proyecto, la reserva va con ello.
- **📤 A un sitio externo:** escribes a dónde va (proveedor, cliente, obra…) y
  sale del inventario con ese destino anotado.

Los **contenedores de dentro** se mueven a otro sitio del taller con lo que
lleven. Con varias cosas, «Lo mismo para todas» marca la misma opción en
todas. El botón dice cuántas faltan por decidir; cuando no falta ninguna,
«Retirar» lo hace todo de una vez.

## Sububicaciones: niveles y cajones -01, -02…

Desde el 16/12/2026 los **niveles** y los **cajones** se codifican solo con
el número: `ALM1-EST01-01` es el nivel 1 de la estantería ALM1-EST01, y
`ALM1-CJN01-03` el cajón 3 de la cajonera. Las posiciones siguen con su
prefijo: `ALM1-EST01-02-POS01`.

- **Al actualizar**, los niveles y cajones que ya existían se recodifican
  solos (`…-EST03-NIV02` pasa a `…-EST03-02`), y con ellos lo que tengan
  dentro. Las etiquetas QR impresas siguen funcionando porque el QR no lleva
  el código, pero el texto impreso queda antiguo: conviene reimprimirlas.
  Si un armario tenía niveles y cajones con el mismo número, los cajones
  pasan a los números siguientes para que no se repitan.
- **Al crear** una estantería o un armario, el formulario pregunta cuántos
  niveles crear dentro (4 por defecto); en una cajonera, cuántos cajones
  (5). Se crean con el número y un nombre («Nivel 1», «Cajón 1»…). Pon 0
  para no crear ninguno; siempre se pueden añadir más luego, con el
  siguiente número libre.
- **Configurarlo** (solo el administrador): en **Tipos → Sububicaciones** se
  elige qué crea dentro cada tipo, cuántas por defecto y qué tipos van «solo
  con número». Cambiar esto último recodifica las ubicaciones de ese tipo.

Qué probar:

- [ ] Crear una estantería con 4 niveles y ver ALM…-01 a -04.
- [ ] Crear una cajonera con sus cajones.
- [ ] Añadir a mano un nivel más y ver que propone el -05.
- [ ] Comprobar que los niveles antiguos del piloto se han recodificado.
