import { test, expect, E2E_CATALOG, E2E_PURCHASABLE_PRODUCTS } from './fixtures';

function toSlug(text: string): string {
  return String(text || '')
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/(^-|-$)/g, '');
}

const FIRST_PRODUCT = E2E_PURCHASABLE_PRODUCTS[0];
const FIRST_PRODUCT_SLUG = toSlug(
  String(FIRST_PRODUCT.slug || FIRST_PRODUCT.name || FIRST_PRODUCT.id)
);

test.describe('Dulzara E2E Storefront (Mobile & Desktop)', () => {
  test('core routes render exactly one h1 with zero horizontal overflow', async ({
    page,
    safety: _safety,
  }) => {
    const routes = [
      '/',
      '/catalogo',
      '/categorias',
      '/marcas',
      `/productos/${FIRST_PRODUCT_SLUG}`,
    ];

    for (const route of routes) {
      await page.goto(route, { waitUntil: 'domcontentloaded' });
      await expect(page.locator('h1').first()).toBeVisible({ timeout: 10000 });

      const h1Count = await page.locator('h1').count();
      expect(h1Count, `Expected exactly 1 <h1> on ${route}`).toBe(1);

      const h1Text = (await page.locator('h1').first().innerText()).trim();
      expect(h1Text.length, `Expected non-empty <h1> on ${route}`).toBeGreaterThan(0);

      const overflow = await page.evaluate(() => ({
        scrollWidth: document.documentElement.scrollWidth,
        innerWidth: window.innerWidth,
      }));
      expect(
        overflow.scrollWidth,
        `Horizontal overflow detected on ${route}: ${overflow.scrollWidth} > ${overflow.innerWidth}`
      ).toBeLessThanOrEqual(overflow.innerWidth + 1);
    }
  });

  test('cart dynamic free-shipping threshold, coupon recalculation, Dulzipuntos, and mobile checkout submit', async ({
    page,
    safety,
  }) => {
    // Pick the highest-priced purchasable product so crossing $90,000 COP requires <= 6 taps
    const targetProduct = [...E2E_PURCHASABLE_PRODUCTS].sort(
      (a, b) => Number(b.price || 0) - Number(a.price || 0)
    )[0];
    const targetSlug = toSlug(
      String(targetProduct.slug || targetProduct.name || targetProduct.id)
    );

    await page.goto(`/productos/${targetSlug}`, { waitUntil: 'domcontentloaded' });

    const addBtn = page.getByRole('button', { name: /Agregar a la bolsa/i }).first();
    await expect(addBtn).toBeVisible({ timeout: 10000 });
    await addBtn.click();

    // Open cart drawer
    const openBagBtn = page.getByRole('button', { name: 'Abrir bolsa de compras' });
    await openBagBtn.click();

    const cartDialog = page.getByRole('dialog', { name: 'Bolsa de compras' });
    await expect(cartDialog).toBeVisible();

    const shippingBar = cartDialog.getByTestId('cart-free-shipping-bar');
    await expect(shippingBar).toBeVisible();
    await expect(shippingBar).toContainText('Te faltan');

    // Increment quantity until free shipping threshold is crossed
    const incBtn = cartDialog.getByRole('button', { name: 'Aumentar cantidad' }).first();
    const threshold = Number(E2E_CATALOG.settings?.freeShippingThreshold || 90000);
    let crossed = false;
    for (let i = 0; i < 15; i++) {
      const text = await shippingBar.innerText();
      if (text.includes('¡Listo! Tienes envío gratis')) {
        crossed = true;
        break;
      }
      if (await incBtn.isDisabled()) break;
      await incBtn.click();
    }
    expect(crossed, `Expected cart to cross free-shipping threshold (${threshold} COP)`).toBe(true);

    // Verify Dulzipuntos estimate matches floor(net / 1000)
    const netTextBefore = await cartDialog.getByTestId('cart-net-total').innerText();
    const netBefore = Number(netTextBefore.replace(/[^0-9]/g, ''));
    const expectedPointsBefore = Math.floor(netBefore / 1000);
    await expect(cartDialog.getByTestId('cart-dulzipuntos-banner')).toContainText(
      `${expectedPointsBefore} Dulzipuntos`
    );

    // Apply mocked coupon DULZA10 (10%) inside CartDrawer
    await cartDialog.getByRole('button', { name: /¿Tienes cupón\?/i }).click();
    await cartDialog.getByLabel('Código de cupón').fill('DULZA10');
    await cartDialog.getByRole('button', { name: 'Aplicar' }).click();

    await expect(cartDialog.getByTestId('cart-discount-row')).toBeVisible();
    const netTextAfter = await cartDialog.getByTestId('cart-net-total').innerText();
    const netAfter = Number(netTextAfter.replace(/[^0-9]/g, ''));
    const expectedDiscount = Math.floor((netBefore * 10) / 100);
    expect(netAfter).toBe(netBefore - expectedDiscount);

    // Verify Dulzipuntos updated to net after coupon
    const expectedPointsAfter = Math.floor(netAfter / 1000);
    await expect(cartDialog.getByTestId('cart-dulzipuntos-banner')).toContainText(
      `${expectedPointsAfter} Dulzipuntos`
    );

    // If netAfter dropped below threshold, free shipping bar should dynamically update to "Te faltan"
    if (netAfter < threshold) {
      await expect(shippingBar).toContainText('Te faltan');
    }

    // Proceed to CheckoutModal
    await cartDialog.getByRole('button', { name: /Proceder a la entrega/i }).click();
    const checkoutDialog = page.getByRole('dialog', { name: 'Finalizar pedido' });
    await expect(checkoutDialog).toBeVisible();

    // Ensure CheckoutModal fits viewport without horizontal overflow and submit button is visible
    const checkoutBox = await checkoutDialog.locator('> div.relative').boundingBox();
    const viewport = page.viewportSize()!;
    expect(checkoutBox).not.toBeNull();
    expect(checkoutBox!.width).toBeLessThanOrEqual(viewport.width + 1);
    expect(checkoutBox!.height).toBeLessThanOrEqual(viewport.height + 1);

    const submitBtn = checkoutDialog.getByRole('button', {
      name: /FINALIZAR PEDIDO POR WHATSAPP/i,
    });
    await expect(submitBtn).toBeVisible();
    await expect(checkoutDialog.getByTestId('checkout-discount-row')).toBeVisible();

    // Fill checkout form and submit (intercepted by mocked /api/orders, zero real writes)
    await checkoutDialog.getByPlaceholder('Ej: Sofia Restrepo').fill('Camila Prueba');
    await checkoutDialog.getByPlaceholder('310 123 4567').fill('3001234567');
    await checkoutDialog.getByPlaceholder('Calle, Carrera, N° de casa o Apto').fill('Cra 50 # 70-20');
    await checkoutDialog.getByPlaceholder(/Ej: Villa Carolina|Ej: Los Robles/i).fill('El Prado');

    await submitBtn.click();

    const confirmDialog = page.getByRole('dialog', { name: 'Confirmación de pedido' });
    await expect(confirmDialog).toBeVisible({ timeout: 10000 });
    await expect(confirmDialog).toContainText('Cupón (DULZA10)');

    // Confirm mocked /api/orders was called with couponCode
    await expect.poll(() => safety.orderRequests.length).toBeGreaterThanOrEqual(1);
    expect(safety.orderRequests[0].couponCode).toBe('DULZA10');
  });

  test('/promo/combo-viral loads without vendor-firebase chunk and completes 1-tap combo to checkout', async ({
    page,
    safety,
  }) => {
    await page.goto('/promo/combo-viral?utm_source=tiktok&utm_medium=social&utm_campaign=combo-viral', {
      waitUntil: 'networkidle',
    });

    await expect(page.getByRole('heading', { level: 1, name: 'Combo Glow Viral TikTok' })).toBeVisible({
      timeout: 10000,
    });
    expect(await page.locator('h1').count()).toBe(1);

    // Verify robots noindex meta is active
    const robotsContent = await page.locator('meta[name="robots"]').getAttribute('content');
    expect(robotsContent || '').toContain('noindex');

    // Verify 756 KB vendor-firebase chunk was NEVER requested on landing page
    const loadedFirebaseChunk = safety.requestedScripts.some((u) =>
      u.toLowerCase().includes('vendor-firebase')
    );
    expect(loadedFirebaseChunk, `Unexpected vendor-firebase load: ${safety.requestedScripts.join(', ')}`).toBe(
      false
    );

    // Zero horizontal overflow
    const overflow = await page.evaluate(() => ({
      scrollWidth: document.documentElement.scrollWidth,
      innerWidth: window.innerWidth,
    }));
    expect(overflow.scrollWidth).toBeLessThanOrEqual(overflow.innerWidth + 1);

    // Single tap adds combo items, applies DULZA10, and opens CheckoutModal directly
    await page.getByTestId('landing-one-tap-cta').click();
    const checkoutDialog = page.getByRole('dialog', { name: 'Finalizar pedido' });
    await expect(checkoutDialog).toBeVisible({ timeout: 10000 });
    await expect(checkoutDialog.getByTestId('checkout-discount-row')).toBeVisible();
  });

  test('AdminLoginModal opens cleanly and fits viewport', async ({ page, safety: _safety }) => {
    await page.goto('/', { waitUntil: 'domcontentloaded' });
    const adminBtn = page.locator('footer button[aria-label="Acceso interno"]');
    await adminBtn.scrollIntoViewIfNeeded();
    await adminBtn.click();

    // Admin login dialog appears cleanly inside viewport
    const passwordInput = page.locator('input[type="password"]');
    await expect(passwordInput).toBeVisible({ timeout: 10000 });

    const overflow = await page.evaluate(() => ({
      scrollWidth: document.documentElement.scrollWidth,
      innerWidth: window.innerWidth,
    }));
    expect(overflow.scrollWidth).toBeLessThanOrEqual(overflow.innerWidth + 1);
  });
});
