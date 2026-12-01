# Poblada de NutriExpress

Llena el sistema con datos de demostración: 21 productos con foto y valor nutricional, 36 insumos
comprados (con lote y vencimiento los perecederos), una receta activa «Porción estándar» por producto
y órdenes de producción finalizadas para que haya stock moderado (de 8 a 24 por producto). Las aguas y
el yogur bebible se compran ya hechos.

- `datos.mjs`: los insumos, los productos, sus recetas y el stock que se quiere.
- `fotos/`: las fotos de los productos, recuperadas del respaldo del sistema anterior (monolito).
- `poblar.mjs`: lo carga todo **por la API del gateway**, como un administrador desde la pantalla, para
  que cada microservicio guarde lo suyo y las réplicas viajen por eventos (RNF-ARQ-02).

Se puede correr varias veces: lo que ya existe (por nombre) no se repite, y solo compra y produce lo
que falta para llegar al stock de `datos.mjs`. A los productos que ya existían no les cambia el precio.

## Correrla

En el VPS (Node 22 ya está instalado), después de subir esta carpeta a
`/opt/nutriexpress/herramientas/poblar`:

```bash
cd /opt/nutriexpress/herramientas/poblar && NX_URL=http://127.0.0.1:8090/api node poblar.mjs
```

En la PC, con `docker compose up`: `node herramientas/poblar/poblar.mjs` (usa
`http://127.0.0.1:8080/api`). Pide la contraseña del usuario `admin` (o el de `NX_USUARIO`).

Corrida en el VPS el 25-nov-2026: 26 insumos, 11 productos y 18 recetas nuevos, 21 fotos, una compra de
28 insumos y 18 órdenes de producción (números 3 a 20).

Con `NX_SOLO_CATALOGO=1` carga solo insumos, productos y recetas, sin comprar ni producir (lo usa la
historia).

# Historia: seis meses de operación (HU-28, HU-29, HU-30)

Para que los reportes muestren algo: del 1 de junio hasta hoy, un local en Montero que vende en el
mostrador y a domicilio y que crece mes a mes. Personal con turnos (tres cajeros, dos cocineros, un
almacenero, tres repartidores; dos entran a mitad del período), unos 130 clientes que se registran de a
poco, compras de la mañana a cinco proveedores, producción en dos tandas, cobros en efectivo, QR y
tarjeta, pedidos que se cancelan o no se entregan, ventas anuladas, lotes que vencen, devoluciones al
proveedor con su reposición, la merma del cierre y el conteo de fin de mes. Influyen el día de la
semana, la quincena, los feriados, el calor y los surazos.

- `historia-datos.mjs`: el escenario (personal y turnos, nombres, calles, demanda de cada producto por
  franja horaria, proveedores, precios de temporada).
- `historia.mjs`: la simulación. **Todo pasa por la API del gateway**, en orden de hora simulada, como
  lo haría el personal: reservas, cobros, notas de inventario y réplicas viajan como en la operación
  real (RNF-ARQ-02). Anota cada llamada con su hora real y la simulada en `trabajo/segmentos.csv`.
- `mover-fechas.sql`: en la base de cada servicio, lleva a su hora simulada **solo lo que nació durante
  la corrida**. Lo que ya existía no se toca, y aplicarlo dos veces no mueve nada dos veces.
- `historia.sh`: lo corre todo. Respalda las bases, apaga ms-reportes (es el único que manda correos, y
  los clientes son inventados), corre la historia y después mueve las fechas, devuelve el modo de cobro
  que había, vacía la cola `ms-reportes.eventos` y enciende ms-reportes, que arma su copia completa sin
  mandar avisos. Ese cierre se hace aunque la historia se corte.

Con el cobro en modo **Real**, la historia lo pasa a Simulado mientras corre (un QR de la historia sería
una deuda de verdad en Libélula) y al final lo devuelve con su fecha y autor originales. Los productos
con precio menor a Bs 1 (precios de prueba de la pasarela) quedan fuera. El stock que ya había antes de
la primera corrida no se vende ni se da de baja.

Los clientes tienen correo en `example.com` (dominio reservado: ahí no le llega nada a nadie) y no
tienen teléfono. Las contraseñas de las cuentas que crea quedan en `trabajo/cuentas.json` (fuera de Git,
solo para su dueño): las necesita para retomar.

```bash
# En la PC, con docker compose up (Node corre en un contenedor de la red, con el reloj de las bases):
NX_CATALOGO=1 bash herramientas/poblar/historia.sh          # la primera vez: catálogo + historia
bash herramientas/poblar/historia.sh                         # retomar donde quedó

# En el VPS, desde /opt/nutriexpress:
NX_COMPOSE="docker compose -f docker-compose.yml -f docker-compose.prod.yml" NX_EN_HOST=1 \
  NX_URL=http://127.0.0.1:8090/api NX_RESPALDO=/root/respaldos-historia/antes \
  bash herramientas/poblar/historia.sh

# Ensayo: simula solo la demanda de todo el período, sin escribir nada (para calibrar).
NX_ENSAYO=1 node herramientas/poblar/historia.mjs
```

Variables: `NX_DESDE` (por omisión 2026-06-01), `NX_HASTA` (hoy: lo de hoy llega hasta dos horas antes de
empezar), `NX_SEMILLA` (la misma semilla da los mismos días), `NX_USUARIO`/`NX_CLAVE` (el administrador).
Si se corta, al volver a correrla sigue desde el día siguiente al último empezado. Deshacerla: restaurar
el respaldo del paso 1 (ver `herramientas/vps/LEEME.md`).
