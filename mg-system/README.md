# MG System - MG REPARACIONES

Sistema Web de Gestión de Reparaciones, Inventario y Ventas para el taller técnico **MG REPARACIONES** (Proyecto de Software - Código 404, UTCD Sede San Estanislao, 2026).

## Requisitos previos
- Node.js (v18 o superior)
- PostgreSQL (v14 o superior)
- Visual Studio Code

## Instalación paso a paso

1. **Abrir la carpeta `mg-system` en Visual Studio Code.**
2. **Crear la base de datos en PostgreSQL:**
   ```sql
   CREATE DATABASE mg_system;
   ```
3. **Ejecutar los scripts SQL en pgAdmin o psql:**
   - Primero: `database/schema.sql`
   - Segundo: `database/seeds.sql`
4. **Configurar variables de entorno:**
   - Copiar `.env.example` y renombrarlo a `.env`.
   - Completar `DB_PASSWORD` con tu contraseña de PostgreSQL.
5. **Colocar tu fondo (opcional):**
   - Copiar tu imagen `cmd.jpg` dentro de `public/img/` con el nombre `fondo.jpg`.
6. **Instalar dependencias y arrancar el servidor** (en la terminal de VS Code):
   ```bash
   npm install
   npm start
   ```
7. **Abrir en el navegador:**
   `http://localhost:3000`

## Credenciales de prueba (Docente / Administrador)
- **Usuario:** `admin`
- **Contraseña:** `mg2026`
