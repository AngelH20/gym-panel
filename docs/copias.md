# Copias de seguridad de la base real

El plan gratis de Supabase no trae copias. `scripts/copia-diaria.ps1` hace una por día en la PC de Angel, en `Documentos\Copias CAREF`, y guarda las últimas 30.

**Tienen datos personales de los socios: no van a GitHub ni se comparten.**

## Puesta en marcha (una sola vez)

1. En `Documentos\Copias CAREF\herramientas` van `pg_dump.exe`, `pg_restore.exe` y sus `.dll` (PostgreSQL 17, del zip oficial de EnterpriseDB).
2. Copiar `scripts\copia-diaria.ps1` a `Documentos\Copias CAREF` y correrlo desde ahí, para que no dependa de la rama abierta. Si se cambia en el repo, copiarlo de nuevo.
3. `copia-diaria.ps1 -Clave` pide el usuario y la contraseña de la base, la guarda cifrada y hace la primera copia.
4. `copia-diaria.ps1 -Programar` la deja todos los días a las 22:30. Si la PC estaba apagada, se hace al prenderla.

`registro.txt` dice cómo salió cada una. Si falla y no hay copia de los últimos dos días, aparece un aviso en la pantalla.

## Qué incluye

Los esquemas `public`, `private`, `backups` y `auth` (cuentas del personal): tablas, funciones, permisos y políticas. No incluye las variables de Vercel ni la configuración del panel de Supabase. Hoy no hay archivos en Storage; si se empieza a usar, hay que copiarlos aparte.

## Restaurar

Primero en una base aparte, nunca directo sobre la real. Probado el 23/12/2026 con una copia de la base real, comparando las tablas del gimnasio (después hay que borrar esa base: tiene datos de socios):

```bash
C=supabase_db_gym-panel-prueba
docker exec $C psql -U supabase_admin -d postgres -c "create database restaurar"
docker exec $C psql -U supabase_admin -d restaurar -c "create schema extensions; create extension pgcrypto schema extensions; create extension \"uuid-ossp\" schema extensions; drop schema public"
PGPASSWORD=postgres pg_restore -h 127.0.0.1 -p 54322 -U supabase_admin -d restaurar --no-owner "caref-AAAA-MM-DD-HHMMSS.dump"
```

Desde ahí se mira qué falta y se pasa a la real solo eso. Restaurar en un proyecto nuevo de Supabase no está probado: ahí `auth` ya existe y se cargan solo sus datos.
