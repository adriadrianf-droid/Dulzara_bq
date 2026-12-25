# DULZARA — Tienda de Maquillaje y Skincare Original (Barranquilla & Soledad)

Tienda e-commerce D2C desplegada en Vercel ([https://dulzara.vercel.app](https://dulzara.vercel.app)), diseñada mobile-first para tráfico desde TikTok e Instagram Reels, con catálogo sincronizado con Cloud Firestore, checkout directo por WhatsApp y fidelización conectada con **Club Dulzara** ([https://dulzipoints.vercel.app](https://dulzipoints.vercel.app)).

## Arquitectura y Funcionalidades

- **Tienda Pública (Mobile-First):** Catálogo, búsqueda, filtros por categoría/marca/descuento, selector rápido de tonos y vistas de producto (`/productos/:slug`).
- **Umbral de Envío Gratis Dinámico + Cupones Temporales:** Cálculo compartido servidor/cliente (`api/_lib/pricing.ts`), cupones con fecha de expiración, límite de usos, monto mínimo, porcentaje, monto fijo o envío gratis (`POST /api/coupon-validate` y validación atómica en `POST /api/orders`).
- **Club Dulzara (Dulzipuntos):** Estimación consistente `Math.floor(merchandiseNet / 1000)` en carrito, PDP y confirmación de pedido.
- **Landing Pages Virales (`/promo/:slug`):** Páginas ultraligeras (`noindex`, sin descargar el SDK de Firebase en el navegador) optimizadas para combos de TikTok/Reels con compra en 1 toque y atribución UTM (`src/utils/attribution.ts`).
- **Panel de Administración (`/admin`):** Gestión de productos, inventario, pedidos, marcas, categorías, **Cupones**, **Landings** y **Reportes de ventas** con exportación CSV segura.
- **SEO, AEO y GEO:** Renderizado SSR para bots de búsqueda e IA (`Googlebot`, `Bingbot`, `GPTBot`, `OAI-SearchBot`, `ClaudeBot`, `PerplexityBot`) vía `/api/seo-page`, JSON-LD `Product`/`ProductGroup` con `OfferShippingDetails` y `MerchantReturnPolicy`, `sitemap.xml` dinámico y `/llms.txt` + `/llms-full.txt`.
- **Seguridad (`firestore.rules`):** Creación de pedidos exclusivamente desde el servidor (`api/orders.ts` con Firebase Service Account), cupones solo lectura/escritura admin, y suite automatizada en el Emulador de Firestore.

## Desarrollo y Pruebas Locales

Requisitos: **Bun** y **Java 21+** (para el Emulador de Firebase; `firebase-tools` está fijado en v15).

```bash
# Configuración inicial completa (dependencias + Chromium + verify)
./scripts/dev-setup.sh

# Servidor de desarrollo local
bun run dev

# Verificación completa (TypeScript + tests unitarios/SEO + Emulador Firestore + build)
bun run verify

# Suites individuales
bun run lint        # tsc frontend + api/
bun run test        # Vitest (unitarios + SEO/AEO/GEO)
bun run test:rules  # Emulador de Firestore (tests/rules/firestore.rules.test.ts)
bun run test:e2e    # Playwright E2E (mobile Android, mobile iPhone y desktop)
```

> **Nota:** En `api/` respetamos el límite de **12 funciones serverless** del plan Vercel Hobby (actualmente 8). Los archivos `public/catalog-backup.json` y `src/data/catalogSnapshot.ts` son mantenidos automáticamente por GitHub Actions (`sync-catalog-backup.yml`) y no deben editarse manualmente.

## Despliegue en Vercel y Orden Obligatorio para Reglas de Firestore

Dulzara se despliega exclusivamente en **Vercel** (`vercel.json`).

> **IMPORTANTE — Orden obligatorio antes de publicar `firestore.rules`:**
> Las nuevas reglas cierran la creación pública directa de documentos en `orders` para impedir falsificación de precios, cupones o envíos. Si publicas `firestore.rules` antes de configurar la cuenta de servicio en Vercel, el checkout no podrá persistir pedidos.

Sigue exactamente este orden:

1. **Crear y cargar la cuenta de servicio en Vercel:**
   - En Firebase Console (`turing-valor-007pf`) → **Configuración del proyecto → Cuentas de servicio → Generar nueva clave privada** (JSON).
   - En Vercel → **Project Settings → Environment Variables**, agrega `FIREBASE_SERVICE_ACCOUNT_JSON` con el contenido JSON (o su versión Base64) en **Production** y **Preview**.
2. **Verificar Preview y fusionar a `main`:**
   - Verifica en el despliegue **Preview** del PR que `/api/orders?health=1` devuelva `{"serviceAccount":true}`.
   - Fusiona el PR a `main` y espera el despliegue automático de producción en Vercel.
3. **Verificar el endpoint de salud en producción:**
   - Confirma que `https://dulzara.vercel.app/api/orders?health=1` devuelva exactamente `{"serviceAccount":true}`.
4. **Publicar `firestore.rules` en la base de datos nombrada:**
   - **Solo después del paso 3**, entra a Firebase Console → **Firestore Database**, selecciona la base de datos `ai-studio-dulzaratiendadem-a5afeb1e-af60-4534-9811-a82e4d0c9908` → pestaña **Reglas** → pega el contenido de `firestore.rules` → **Publicar**.
