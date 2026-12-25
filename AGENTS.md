# AGENTS.md — Reglas Permanentes de Proyecto Dulzara (`Dulzara_bq`)

Instrucciones permanentes compartidas para **Google Antigravity** y **Google AI Studio**.

## 1. Arquitectura e Invariantes
- **Tienda principal:** `adriadrianf-droid/Dulzara_bq` → Vercel (`https://dulzara.vercel.app`).
- **Club Dulzara (fidelización):** repo separado `adriadrianf-droid/dulzara-rewards-production` → Vercel (`https://dulzipoints.vercel.app`; `1 Dulzipunto` = `Math.floor(merchandiseNet / 1000)`).
- **Stack:** React 19, Vite 8 (`dist/index.html` → `dist/app.html` en build para rewrites SSR), Tailwind CSS 4, TypeScript, funciones Vercel en `api/`, Firebase / Cloud Firestore.
- **Firestore de producción:** proyecto `turing-valor-007pf` (Nivel inicial de AI Studio), base de datos nombrada **`ai-studio-dulzaratiendadem-a5afeb1e-af60-4534-9811-a82e4d0c9908`**.
- **Autenticación backend en Vercel:** `api/_lib/serviceAccount.ts` soporta `FIREBASE_SERVICE_ACCOUNT_JSON` (IAM OAuth2) y el bot dedicado de mínimo privilegio de Firebase Auth (`FIREBASE_SERVER_BOT_EMAIL` + `FIREBASE_SERVER_BOT_PASSWORD`, UID inmutable `dvux7O9CqgYhMWCeC277Ztowvfu1` autorizado en `firestore.rules` para crear pedidos válidos).
- **Identidad visual:** `#A84B68`, `#592B40`, `#7A4E63`, `#FFFDFB`, `#FBF5F7`, `#F7ECEF`, `#DEC0CA`, tipografías `Playfair Display` (`font-serif-brand`) + `Plus Jakarta Sans`.

## 2. Las 4 Reglas de Oro (No Negociables)
1. **Integridad Económica y Seguridad (`firestore.rules`):** nunca debilitar permisos de `/admin`; ningún cliente puede manipular precios, descuentos, Dulzipuntos ni envío gratis. La autoridad de precios y totales vive en servidor (`api/_lib/pricing.ts`, `api/orders.ts`). Los códigos de Club Dulzara (`CANJE-`, `BESTIE-`, `DUL-`) son opcionales y nunca se queman en el checkout web: viajan en el pedido (`couponCode`) y en el resumen de WhatsApp para validarse al confirmar el pago.
2. **Validación Obligatoria en Emulador:** cualquier colección, campo sensible o regla nueva en `firestore.rules` requiere tests en `tests/rules/firestore.rules.test.ts` pasando `bun run test:rules` (Java 21+, `firebase-tools@15`).
3. **Diseño Mobile-First Real:** verificar primero 360px/390px (cero overflow horizontal, cero botones cortados, cero modales desbordados) y luego escritorio.
4. **Identidad Visual Consistente:** respetar colores, tipografía y componentes existentes de Dulzara.

## 3. Reglas Técnicas Duras
- **NUNCA editar manualmente** `public/catalog-backup.json` ni `src/data/catalogSnapshot.ts` (los actualiza `.github/workflows/sync-catalog-backup.yml`).
- **Publicación de `firestore.rules` (proyecto AI Studio Nivel inicial):** `turing-valor-007pf` es un proyecto Nivel inicial de AI Studio; la consola web de Firebase tiene el editor de `firestore.rules` en solo lectura y oculta Cuentas de servicio. Cada vez que haya que publicar `firestore.rules`, el flujo correcto es **hacer pull de `main` en Google AI Studio y pedirle a AI Studio que publique el archivo sin modificarlo**.
- **Sincronizar `firebase-blueprint.json`:** siempre que se agregue, modifique o elimine una colección, campo o regla en `firestore.rules`, actualizar `firebase-blueprint.json` en el mismo cambio para mantener sincronizado a Google AI Studio.
- **Límite Vercel Hobby:** máximo **12** funciones serverless en `api/*.ts` (actualmente 7; helpers en `api/_lib/` no cuentan).
- **Cero SDK de Firebase en `/promo/:slug`:** mantener `vendor-firebase` en `vite.config.ts` restringido exclusivamente a `node_modules/firebase/` y `node_modules/@firebase/`.
- **Seguridad en pruebas:** nunca crear pedidos reales ni abrir WhatsApp real durante tests E2E o auditorías en navegador.
- **Comandos:** usar `bun x` (no `bunx`). Verificación estándar: `bun run verify` y `bun run test:e2e`.

## 4. Orden Seguro de Despliegue (`firestore.rules` + Backend)
Cuando un cambio endurezca `firestore.rules` dependiendo de credenciales en Vercel (`FIREBASE_SERVER_BOT_EMAIL` + `FIREBASE_SERVER_BOT_PASSWORD`, o `FIREBASE_SERVICE_ACCOUNT_JSON`):
1. Confirmar las credenciales cargadas en Vercel (**Production** y **Preview**).
2. Fusionar el PR a `main`, esperar el despliegue de producción y verificar `https://dulzara.vercel.app/api/orders?health=1` === `{"serviceAccount":true,...}`.
3. **Solo después de confirmar paso 2**, hacer pull de `main` en Google AI Studio y pedirle a AI Studio que publique `firestore.rules` sin modificarlo sobre `ai-studio-dulzaratiendadem-a5afeb1e-af60-4534-9811-a82e4d0c9908`.

## 5. Regla Permanente de Máxima Autonomía
- **No delegues tareas manuales ni pidas confirmación paso a paso** para cosas que puedas verificar o ejecutar directamente.
- Antes de pedir cualquier acción manual al usuario, verifica primero tus herramientas, CLI, tokens y permisos (`gh`, `curl`, `firebase`, `vercel`, navegador, scripts, etc.).
- Ejecuta de forma autónoma todo lo que esté a tu alcance: editar código, actualizar `firebase-blueprint.json`, correr tests y emulador, hacer `commit`, `push`, abrir/fusionar PRs cuando sea seguro, revisar CI y probar endpoints en vivo.
- Pide intervención del usuario **únicamente** cuando hayas confirmado falta de acceso o credenciales (ej. publicar `firestore.rules` desde Google AI Studio o crear un usuario en Firebase Console), entregando **solo** el paso mínimo indispensable.

## 6. Sincronización Bidireccional Antigravity ↔ Google AI Studio

### A. Viaje de vuelta (`Google AI Studio → Antigravity`) — Obligatorio al iniciar tarea
- Antes de iniciar cualquier tarea nueva en un repo, ejecuta siempre `git fetch` y `git pull` para traer cambios externos subidos desde Google AI Studio.
- Si detectas commits nuevos que no hiciste tú, revísalos con `git log` y `git diff` para absorber el contexto real antes de tocar código y respeta esos cambios sin revertirlos.

### B. Viaje de ida (`Antigravity → Google AI Studio`) — Solo Bajo Demanda
- **Activación estricta:** **NUNCA** generes reportes de traspaso automáticamente tras editar. Ejecuta este protocolo **ÚNICAMENTE** cuando el usuario escriba literalmente:
  `contexto para ai studio`
- **Procedimiento multi-repo (anti-repetición y anti-bucle en Git):**
  1. Revisa **ambos repositorios** (`Dulzara_bq` y `dulzara-rewards-production`), comparando cada uno contra su propio `.agents/ai-studio-checkpoint.json`.
  2. En cada repo, calcula el delta desde `lastCommit` hasta el estado actual **excluyendo siempre** `HANDOFF_LATEST.md` y `.agents/ai-studio-checkpoint.json`:
     ```bash
     git log --oneline <lastCommit>..HEAD -- . ':!HANDOFF_LATEST.md' ':!.agents/ai-studio-checkpoint.json'
     git diff --stat <lastCommit>..HEAD -- . ':!HANDOFF_LATEST.md' ':!.agents/ai-studio-checkpoint.json'
     git status --short -- . ':!HANDOFF_LATEST.md' ':!.agents/ai-studio-checkpoint.json'
     ```
  3. **Excluye o separa los commits hechos desde Google AI Studio** para no devolverle a AI Studio su propio trabajo como si fuera nuevo.
  4. **Solo en el repositorio (o repositorios) que realmente tengan cambios nuevos** desde su último corte:
     - Si hay cambios de código sin commit, haz commit primero.
     - Construye el bloque compacto (solo delta) con 5 secciones exactas: (1) Encabezado del corte (`Contexto #N`, fecha, rama, rango de commits reales), (2) Qué se cambió y por qué, (3) Archivos tocados (sin listar `HANDOFF_LATEST.md` ni `.agents/ai-studio-checkpoint.json`), (4) Notas técnicas y advertencias para AI Studio, (5) Estado actual y pendientes.
     - **Sobrescribe** `HANDOFF_LATEST.md` (solo el último corte, nunca acumulativo), actualiza `.agents/ai-studio-checkpoint.json` (`contextNumber`, `lastCommit`, `branch`, `updatedAt`), y haz `commit` (`chore(handoff): update AI Studio context #N`) + `git push` automático a la rama actual.
  5. En el repo que **no** tuvo cambios nuevos, **no generes commits vacíos ni toques archivos**; solo repórtalo como **"sin cambios nuevos"**.
  6. En la respuesta del chat, separa claramente por app:
     - **1. Tienda — `Dulzara_bq`**
     - **2. Club Dulzara — `dulzara-rewards-production`**
