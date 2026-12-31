# Tousapp
## Levantar
    cp .env.example .env   # cambiar la contraseña
    docker compose up --build
Probar: https://localhost/api/health
## Hecho
Modelo de datos, reglas de negocio con pruebas, API mínima, Docker Compose.
## Falta
1. Registro, verificación SMS y mail, sesiones, roles
2. Comercios, catálogo, CSV, mapa
3. Pedidos, turnos, cupones, reseñas
4. Chat, contactos, notificaciones
5. Planes, destacados, Getnet, administración
6. Web (PWA) y móvil

printf 'node_modules\n.env\ndist\n' > .gitignore
printf '**/node_modules\n.env\n.git\n' > .dockerignore
printf 'POSTGRES_PASSWORD=cambiar\nDOMAIN=localhost\nOTP_DEV=1\n' > .env.example
git add .gitignore .dockerignore .env.example
git commit -m "Agregar archivos de configuración"
git push