# San Telmo Foods — V2

1. Abrir public/index.html en Chrome para probar diseño y carrito. El envío necesita el servidor; no crea pedidos en modo local.
2. Crear proyecto Supabase. En SQL Editor, ejecutar setup.sql. En Table Editor > orders se pueden ver pedidos, cambiar status y paid. Las cantidades están en este orden: Beef, Chicken, Corn & Cheese, Mushroom/Zucchini/Cheese, Lentil.
3. Subir esta carpeta a un repositorio GitHub (sin secretos). En Netlify importar el repositorio. Publicación: public. Functions: netlify/functions. No requiere build command.
4. Configurar variables de entorno del servidor en Netlify: SUPABASE_URL y SUPABASE_SERVICE_ROLE_KEY (clave service_role del proyecto; nunca en HTML ni repositorio). Redeploy.
5. Opcional: configurar RESEND_API_KEY, ORDER_EMAIL y FROM_EMAIL (remitente autorizado por Resend) para alertas por email. Los pedidos quedan guardados incluso si falla el email; revisar la tabla. Sin estas variables no hay alertas.
6. Probar un pedido real de prueba, comprobar número y registro en Supabase y email si está configurado; marcarlo Cancelled. No publicar hasta verificar operación, requisitos alimentarios y protección contra spam (p. ej. rate limiting o CAPTCHA) y añadir aviso de privacidad. No hay pagos online ni dashboard personalizado aún. El administrador es el Table Editor de Supabase, privado bajo tu cuenta.

El número de pedido lo asigna la base de datos; reintentar el mismo envío conserva el número. El precio y mínimo se validan en servidor. No hay límite de producción por tanda todavía. La entrega y los gastos se confirman manualmente.


## V3 — Diseño
Tipografías Fraunces y DM Sans desde Google Fonts, con Georgia y Arial como alternativas sin conexión. Hover, foco visible, animación de entrada y soporte de movimiento reducido. La configuración del backend no cambia.
