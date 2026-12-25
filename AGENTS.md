# AGENTS.md — Reglas Permanentes de Proyecto Dulzara (`Dulzara_bq`)

Instrucciones permanentes compartidas para **Google Antigravity** y **Google AI Studio**.

## 1. Arquitectura e Invariantes
- **Tienda principal:** `adriadrianf-droid/Dulzara_bq` → Vercel (`https://dulzara.vercel.app`).
- **Club Dulzara (fidelización):** repo separado `adriadrianf-droid/dulzara-rewards-production` (`https://dulzipoints.vercel.app`; `1 Dulzipunto` = `Math.floor(merchandiseNet / 1000)`).
- **Stack:** React 19, Vite 8 (`dist/index.html` → `dist/app.html` en build para rewrites SSR), Tailwind CSS 4, TypeScript, funciones Vercel en `api/`, Firebase / Cloud Firestore.
- **Firestore de producción:** proyecto `turing-valor-007pf`, base de datos nombrada `ai-studio-dulzaratiendadem-a5afeb1e-af60-4534-9811-a82e4d0c9908`.
- **Identidad visual:** `#A84B68`, `#592B40`, `#7A4E63`, `#FFFDFB`, `#FBF5F7`, `#F7ECEF`, `#DEC0CA`, tipografías `Playfair Display` (`font-serif-brand`) + `Plus Jakarta Sans`.

## 2. Las 4 Reglas de Oro (No Negociables)
1. **Integridad Económica y Seguridad (`firestore.rules`):** nunca debilitar permisos de `/admin`; ningún cliente puede manipular precios, descuentos, Dulzipuntos ni envío gratis. La autoridad de precios y cupones vive en servidor (`api/_lib/pricing.ts`, `api/_lib/coupons.ts`, `api/orders.ts`).
2. **Validación Obligatoria en Emulador:** cualquier colección, campo sensible o regla nueva en `firestore.rules` requiere tests en `tests/rules/firestore.rules.test.ts` pasando `bun run test:rules` (Java 21+, `firebase-tools@15`).
3. **Diseño Mobile-First Real:** verificar primero 360px/390px (cero overflow horizontal, cero botones cortados, cero modales desbordados) y luego escritorio.
4. **Identidad Visual Consistente:** respetar colores, tipografía y componentes existentes de Dulzara.

## 3. Reglas Técnicas Duras
- **NUNCA editar manualmente** `public/catalog-backup.json` ni `src/data/catalogSnapshot.ts` (los actualiza `.github/workflows/sync-catalog-backup.yml`).
- **Sincronizar `firebase-blueprint.json`:** siempre que se agregue, modifique o elimine una colección, campo o regla en `firestore.rules`, actualizar `firebase-blueprint.json` en el mismo cambio para mantener sincronizado a Google AI Studio.
- **Límite Vercel Hobby:** máximo **12** funciones serverless en `api/*.ts` (actualmente 8; helpers en `api/_lib/` no cuentan).
- **Cero SDK de Firebase en `/promo/:slug`:** mantener `vendor-firebase` en `vite.config.ts` restringido exclusivamente a `node_modules/firebase/` y `node_modules/@firebase/`.
- **Seguridad en pruebas:** nunca crear pedidos reales ni abrir WhatsApp real durante tests E2E o auditorías en navegador.
- **Comandos:** usar `bun x` (no `bunx`). Verificación estándar: `bun run verify` y `bun run test:e2e`.

## 4. Orden Seguro de Despliegue (`firestore.rules` + Cuenta de Servicio)
Cuando un cambio endurezca `firestore.rules` dependiendo de `FIREBASE_SERVICE_ACCOUNT_JSON` en Vercel:
1. Cargar `FIREBASE_SERVICE_ACCOUNT_JSON` en Vercel (**Production** y **Preview**).
2. Verificar `GET /api/orders?health=1` en el **Vercel Preview** del PR (`{"serviceAccount":true}`).
3. Fusionar el PR a `main`, esperar el despliegue de producción y verificar `https://dulzara.vercel.app/api/orders?health=1` === `{"serviceAccount":true}`.
4. **Solo después de confirmar paso 3**, publicar `firestore.rules` en la base `ai-studio-dulzaratiendadem-a5afeb1e-af60-4534-9811-a82e4d0c9908`.

## 5. Regla Permanente de Máxima Autonomía
- **No delegues tareas manuales ni pidas confirmación paso a paso** para cosas que puedas verificar o ejecutar directamente.
- Antes de pedir cualquier acción manual al usuario, verifica primero tus herramientas, CLI, tokens y permisos (`gh`, `curl`, `firebase`, `vercel`, navegador, scripts, etc.).
- Ejecuta de forma autónoma todo lo que esté a tu alcance: editar código, actualizar `firebase-blueprint.json`, correr tests y emulador, hacer `commit`, `push`, abrir/fusionar PRs cuando sea seguro, revisar CI y probar endpoints en vivo.
- Pide intervención del usuario **únicamente** cuando hayas confirmado falta de acceso o credenciales (ej. generar clave privada en Firebase Console o pegar un secreto en Vercel Web UI), entregando **solo** el paso mínimo indispensable que tú no puedes ejecutar.

## 6. Protocolo de Traspaso a Google AI Studio (Solo Bajo Demanda)
- **Activación estricta:** **NUNCA** generes reportes de traspaso automáticamente tras editar. Ejecuta este protocolo **ÚNICAMENTE** cuando el usuario escriba literalmente:
  `contexto para ai studio`
- **Procedimiento exacto (anti-repetición y anti-bucle en Git):**
  1. Lee `.agents/ai-studio-checkpoint.json` (`contextNumber`, `lastCommit`, `branch`, `updatedAt`).
  2. Calcula el delta **únicamente** desde `lastCommit` hasta el estado actual (incluyendo cambios locales sin commit) **excluyendo siempre** los propios archivos del handoff para evitar bucles:
     ```bash
     git log --oneline <lastCommit>..HEAD -- . ':!HANDOFF_LATEST.md' ':!.agents/ai-studio-checkpoint.json'
     git diff --stat <lastCommit>..HEAD -- . ':!HANDOFF_LATEST.md' ':!.agents/ai-studio-checkpoint.json'
     git status --short -- . ':!HANDOFF_LATEST.md' ':!.agents/ai-studio-checkpoint.json'
     ```
  3. Construye un bloque compacto (solo cambios nuevos desde el último corte) con estas 5 secciones exactas:
     1. **Encabezado del corte:** `Contexto #N`, fecha, rama y rango de commits reales.
     2. **Qué se cambió y por qué:** resumen breve del objetivo de los cambios nuevos.
     3. **Archivos tocados:** lista exacta (creados, modificados, eliminados) y propósito de cada cambio (sin listar `HANDOFF_LATEST.md` ni `.agents/ai-studio-checkpoint.json`).
     4. **Notas técnicas y advertencias para AI Studio:** variables, dependencias, `firestore.rules`, `firebase-blueprint.json`, `/admin`, Club Dulzara o SEO/AEO/GEO a respetar.
     5. **Estado actual y pendientes:** qué quedó terminado y qué sigue abierto.
  4. Si existen cambios de código sin commit, haz commit primero para dejar limpio el rango.
  5. **Sobrescribe** `HANDOFF_LATEST.md` en la raíz con ese bloque (solo el último corte, nunca acumulativo) y actualiza `.agents/ai-studio-checkpoint.json` incrementando `contextNumber` y guardando el último commit de código (`lastCommit`), la rama y la fecha UTC.
  6. Haz `commit` (`chore(handoff): update AI Studio context #N`) y `git push` automático a la rama actual.
  7. Entrega el mismo bloque listo para copiar y pegar en el chat, confirmando que `HANDOFF_LATEST.md` ya quedó sincronizado en GitHub.
