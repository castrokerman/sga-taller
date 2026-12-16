# Fase 4 · Compras y autorizaciones: instrucciones

La Fase 4 (16/12/2026) trae dos cosas:

- **Solicitudes de compra**: pedir que se compre algo y que compras lo tramite
  hasta que llega al almacén (apartados 2 a 5).
- **Autorizaciones**: pedir permiso para usar material reservado a otro
  proyecto o persona (apartados 6 a 9).

Decisiones tomadas sobre compras:

- Rol nuevo: **Responsable de compra**. Solo él aprueba, rechaza y tramita.
  No hace falta el visto bueno previo del responsable del proyecto.
- Puede pedir una compra **cualquiera salvo el usuario de consulta**.
- Vale para **cualquier compra**: taller, laboratorio u otra área.
- **Precio estimado opcional**, solo orientativo.

## 1. Actualizar el sistema

Como siempre: copia de seguridad y después `docker compose up --build -d`.
La base de datos se actualiza sola y conserva todo lo anterior.

## 2. Dar el rol a quien compra

1. Entra como administrador técnico → **Usuarios**.
2. Edita a la persona que compra y márcale el rol **«Responsable de compra»**.
   Puede tener otros roles a la vez (por ejemplo, «Usuario estándar»).

Desde ese momento le llegan a la campana las solicitudes nuevas.

## 3. Pedir una compra (cualquier usuario)

En el inicio, en *Día a día*, **«Solicitud de compra»** → **«+ Nueva solicitud»**:

- **Área**: taller, laboratorio u otra.
- **Del catálogo** (opcional): si ya existe en «Contenidos», elígelo y se
  rellenan la descripción y la unidad.
- **Qué hay que comprar**, **cantidad** y **unidad**.
- Opcional: para cuándo hace falta, proyecto, proveedor sugerido, precio
  estimado total, referencia o enlace del producto y para qué.

Al enviarla recibe un número (`SOL-000001`). En «Solicitud de compra» cada
uno ve las suyas, en curso o cerradas. Mientras no esté pedida, quien la hizo
puede **cancelarla**.

## 4. Tramitar (responsable de compra)

La tarjeta «Solicitud de compra» enseña cuántas hay por tramitar. Al abrir una:

- **Aprobar**: se avisa a quien la pidió.
- **Rechazar**: con un motivo, que se le envía.
- **Marcar como pedida**: proveedor, nº de pedido, fecha prevista y una nota
  para el almacén. Si aún no estaba aprobada, queda aprobada a la vez.
- **Cancelar**: con un motivo, también si ya estaba pedida.

Al marcarla como pedida, el sistema crea **una pre-recepción a nombre de
quien la pidió** (`PRE-…`). Cuando llega el paquete, el almacén la reconoce
al registrar la recepción, como cualquier otra. En ese momento:

- la solicitud pasa sola a **«Recibida»**;
- a quien la pidió le llega «Ha llegado lo que esperabas» para identificarlo;
- a quien la tramitó le llega «Ha llegado la compra SOL-…».

Si una compra pedida se cancela, su pre-recepción también se cancela.

Los responsables de almacén y los administradores pueden **ver** todas las
solicitudes, pero no tramitarlas. Todo queda en **Auditoría**
(«compra.solicitud», «compra.aprobada», «compra.rechazada», «compra.pedida»,
«compra.cancelada»).

## 5. Qué probar (compras)

- [ ] Dar el rol «Responsable de compra» a un usuario.
- [ ] Con un usuario estándar, pedir una compra y ver que a compras le llega el aviso.
- [ ] Con compras, aprobarla y marcarla como pedida.
- [ ] Ver la pre-recepción creada en «Pre-recepciones» de quien la pidió.
- [ ] Registrar la recepción eligiendo esa pre-recepción y ver la solicitud «Recibida».
- [ ] Rechazar otra con un motivo y ver el aviso a quien la pidió.
- [ ] Comprobar que el usuario de consulta no ve la tarjeta.

### Bloquear y desbloquear compras (solo el administrador)

En **Usuarios → Módulos**, el administrador técnico ve «Compras» con el botón
**Bloquear** / **Desbloquear**. Nadie más ve ese panel ni puede cambiarlo.

Mientras está **bloqueado**:

- Desaparecen la tarjeta «Solicitud de compra» y todas las pantallas de compras.
- El rol «Responsable de compra» deja de contar y no se ofrece al dar roles.
- Si alguien abre un enlace viejo, ve «Compras está desactivado por el administrador».

**No se borra nada**: las solicitudes, quién tiene el rol y el historial se
conservan. Al **desbloquear**, todo vuelve a estar como antes. Cada cambio
queda en Auditoría («modulo.desactivado», «modulo.activado»).

- [ ] Como administrador, bloquear compras y comprobar que el responsable de compra y un usuario estándar ya no ven la tarjeta.
- [ ] Comprobar que, al editar un usuario, el rol «Responsable de compra» no aparece.
- [ ] Desbloquear y ver que vuelven las solicitudes y el rol.
- [ ] Comprobar que un responsable de almacén no ve el panel «Módulos».

## 6. Autorizaciones: cuándo hacen falta

Un contenido está **reservado** cuando:

- está dentro de un **contenedor de un proyecto** (🔒 en la ficha), o
- entró **para un proyecto o para una persona** (en «Registrar entrada»).

Lo pueden usar sin pedir nada sus dueños: los **responsables del proyecto**,
la **persona** para la que se reservó y los **responsables de almacén**.
Cualquier otro, al pulsar «Retirar», «Trasladar» o «Prestar», ve que está
reservado y para quién.

Quién autoriza:

| Reservado para… | Autoriza |
| --- | --- |
| Un proyecto (o está en su contenedor) | Sus responsables (o sus autorizadores) |
| Una persona, sin proyecto | Esa persona, y también los responsables de almacén y administradores |
| Taller, restringido sin proyecto ni persona | Responsables de almacén y administradores |

Nadie se autoriza a sí mismo.

## 7. Pedir autorización

1. Intenta la operación como siempre: «Retirar», «Trasladar» o «Prestar».
2. Si está reservado, debajo del aviso rojo aparece **«🔓 Pedir autorización»**.
3. Indica **cuánto** necesitas y **para qué**, y pulsa «Enviar solicitud».

La solicitud recibe un número (`AUT-000001`) y a quien puede autorizarla le
llega el aviso a la campana. En **«Autorizaciones»** (inicio, *Día a día*)
ves las que has pedido y en qué estado están.

## 8. Decidir (dueños de lo reservado)

En el inicio sale **«Tienes una solicitud… esperando tu decisión»** y la
tarjeta «Autorizaciones» lleva un número. Al abrirla:

- **Autorizar**: todo lo pedido o **solo una parte**, con un comentario si quieres.
- **Rechazar**: con un motivo, que se le envía.

## 9. Usar lo autorizado

- La autorización vale **7 días** (se cambia con el parámetro
  `authorization.valid_days`). Pasado ese plazo, caduca.
- Para usarla no hay que hacer nada especial: vuelve al contenedor o a la
  ubicación y pulsa «Retirar», «Trasladar» o «Prestar». El sistema descuenta
  de la autorización y deja que lo hagas hasta lo autorizado.
- Lo que se usa con autorización **deja de estar reservado**.
- Quien la pidió puede **cancelarla** mientras no la haya gastado entera.

### Cambio: la reserva viaja al trasladar

Antes, al trasladar algo reservado a otro sitio, la reserva se quedaba en el
origen. Ahora **viaja con el contenido**: si el responsable de un proyecto
pasa material suyo a otra caja, en la nueva sigue reservado para su proyecto.
(Lo que se traslada con una autorización no viaja reservado: pasa a ser de
quien lo pidió.)

Todo queda en **Auditoría**: «autorizacion.solicitud», «autorizacion.aprobada»,
«autorizacion.rechazada», «autorizacion.cancelada», y en cada retirada o
traslado, la autorización que se usó.

## 10. Qué probar (autorizaciones)

- [ ] Poner un contenedor en un proyecto y meterle contenido.
- [ ] Con un usuario que no es responsable del proyecto, intentar retirar y
      pulsar «Pedir autorización».
- [ ] Con un responsable del proyecto, ver el aviso y autorizar solo una parte.
- [ ] Con el primero, retirar lo autorizado y comprobar que no deja retirar más.
- [ ] Rechazar otra solicitud con un motivo.
- [ ] Trasladar material reservado siendo su responsable y ver que en el
      destino sigue reservado («Tipo de stock»).
