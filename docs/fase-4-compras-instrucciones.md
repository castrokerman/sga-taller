# Fase 4 · Solicitudes de compra: instrucciones

Primera parte de la Fase 4 (16/12/2026): **pedir que se compre algo** y que
compras lo tramite hasta que llega al almacén.

Decisiones tomadas:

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

## 5. Qué probar

- [ ] Dar el rol «Responsable de compra» a un usuario.
- [ ] Con un usuario estándar, pedir una compra y ver que a compras le llega el aviso.
- [ ] Con compras, aprobarla y marcarla como pedida.
- [ ] Ver la pre-recepción creada en «Pre-recepciones» de quien la pidió.
- [ ] Registrar la recepción eligiendo esa pre-recepción y ver la solicitud «Recibida».
- [ ] Rechazar otra con un motivo y ver el aviso a quien la pidió.
- [ ] Comprobar que el usuario de consulta no ve la tarjeta.

## Lo que queda de la Fase 4

- Pedir autorización para usar lo reservado a otro proyecto o persona.
- Fotos o adjuntos en la solicitud (presupuesto, captura del producto), si
  hacen falta.
