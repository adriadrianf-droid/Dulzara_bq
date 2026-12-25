import fs from 'node:fs';
import path from 'node:path';

const BASE_ORIGIN = process.env.SEO_AUDIT_ORIGIN || 'https://dulzara.vercel.app';
const OUT_FILE = process.env.SEO_AUDIT_OUT || '';

interface PageAuditResult {
  url: string;
  ua: string;
  status: number;
  h1Count: number;
  h1Text: string;
  title: string;
  description: string;
  canonical: string;
  jsonLdCount: number;
  issues: string[];
}

function stripTags(html: string): string {
  return html.replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ').trim();
}

function extractAttr(tag: string, attr: string): string {
  const re = new RegExp(`${attr}\\s*=\\s*(?:"([^"]*)"|'([^']*)')`, 'i');
  const m = tag.match(re);
  return (m?.[1] ?? m?.[2] ?? '').trim();
}

function flattenJsonLdNodes(parsed: unknown): Record<string, unknown>[] {
  const nodes: Record<string, unknown>[] = [];
  const visit = (item: unknown) => {
    if (!item || typeof item !== 'object') return;
    if (Array.isArray(item)) {
      item.forEach(visit);
      return;
    }
    const obj = item as Record<string, unknown>;
    if (Array.isArray(obj['@graph'])) {
      obj['@graph'].forEach(visit);
    }
    nodes.push(obj);
  };
  visit(parsed);
  return nodes;
}

export function auditHtmlDocument(url: string, html: string, status: number, ua: string): PageAuditResult {
  const issues: string[] = [];
  if (status !== 200) {
    issues.push(`HTTP ${status} (esperado 200)`);
  }

  const h1Matches = Array.from(html.matchAll(/<h1\b[^>]*>([\s\S]*?)<\/h1>/gi));
  const h1Texts = h1Matches.map((m) => stripTags(m[1]));
  const h1Count = h1Matches.length;
  const h1Text = h1Texts[0] || '';
  if (h1Count !== 1) {
    issues.push(`Cantidad de <h1> incorrecta: ${h1Count} (esperado 1)`);
  } else if (!h1Text) {
    issues.push('<h1> vacío');
  }

  const titleMatch = html.match(/<title\b[^>]*>([\s\S]*?)<\/title>/i);
  const title = titleMatch ? stripTags(titleMatch[1]) : '';
  if (!title) issues.push('<title> ausente o vacío');

  const metaTags = Array.from(html.matchAll(/<meta\b[^>]*>/gi)).map((m) => m[0]);
  const descTag = metaTags.find((t) => extractAttr(t, 'name').toLowerCase() === 'description');
  const description = descTag ? extractAttr(descTag, 'content') : '';
  if (!description) issues.push('Meta description ausente o vacía');

  const robotsTag = metaTags.find((t) => extractAttr(t, 'name').toLowerCase() === 'robots');
  const robotsVal = robotsTag ? extractAttr(robotsTag, 'content').toLowerCase() : '';
  if (robotsVal.includes('noindex')) {
    issues.push(`Meta robots bloquea indexación: "${robotsVal}"`);
  }

  const linkTags = Array.from(html.matchAll(/<link\b[^>]*>/gi)).map((m) => m[0]);
  const canonicalTag = linkTags.find((t) => extractAttr(t, 'rel').toLowerCase() === 'canonical');
  const canonical = canonicalTag ? extractAttr(canonicalTag, 'href') : '';
  if (!canonical) issues.push('Link canonical ausente');

  const ldScripts = Array.from(
    html.matchAll(/<script\b[^>]*type=["']application\/ld\+json["'][^>]*>([\s\S]*?)<\/script>/gi)
  );
  const allNodes: Record<string, unknown>[] = [];
  for (let i = 0; i < ldScripts.length; i++) {
    const raw = ldScripts[i][1].trim();
    try {
      const parsed = JSON.parse(raw);
      allNodes.push(...flattenJsonLdNodes(parsed));
    } catch (err) {
      issues.push(
        `JSON-LD #${i + 1} inválido: ${err instanceof Error ? err.message : String(err)}`
      );
    }
  }
  if (ldScripts.length === 0) {
    issues.push('Sin bloques JSON-LD');
  }

  const parsedUrl = new URL(url, BASE_ORIGIN);
  const isProductPage = parsedUrl.pathname.startsWith('/productos/');
  if (isProductPage) {
    const productGroupNode = allNodes.find((n) => {
      const t = n['@type'];
      return t === 'ProductGroup' || (Array.isArray(t) && t.includes('ProductGroup'));
    });
    const standaloneProductNode = allNodes.find((n) => {
      const t = n['@type'];
      return t === 'Product' || (Array.isArray(t) && t.includes('Product'));
    });

    const variantsToCheck: Record<string, unknown>[] = [];
    if (productGroupNode) {
      if (!productGroupNode.name) issues.push('ProductGroup JSON-LD sin name');
      if (!productGroupNode.description) issues.push('ProductGroup JSON-LD sin description');
      if (!productGroupNode.image) issues.push('ProductGroup JSON-LD sin image');
      if (!productGroupNode.productGroupID) issues.push('ProductGroup JSON-LD sin productGroupID');
      if (productGroupNode.aggregateRating) {
        issues.push('ProductGroup JSON-LD incluye aggregateRating no respaldado');
      }
      if (productGroupNode.review) {
        issues.push('ProductGroup JSON-LD incluye review no respaldado');
      }
      const rawVariants = Array.isArray(productGroupNode.hasVariant)
        ? (productGroupNode.hasVariant as Record<string, unknown>[])
        : [];
      if (rawVariants.length === 0) {
        issues.push('ProductGroup JSON-LD sin hasVariant');
      } else {
        variantsToCheck.push(...rawVariants);
      }
    } else if (standaloneProductNode) {
      variantsToCheck.push(standaloneProductNode);
    } else {
      issues.push('Página de producto sin nodo JSON-LD @type=Product ni @type=ProductGroup');
    }

    for (const productNode of variantsToCheck) {
      if (!productNode.name) issues.push('Product JSON-LD sin name');
      if (!productNode.description) issues.push('Product JSON-LD sin description');
      if (!productNode.image) issues.push('Product JSON-LD sin image');
      if (!productNode.sku) issues.push('Product JSON-LD sin sku');
      if (productNode.aggregateRating) {
        issues.push('Product JSON-LD incluye aggregateRating sin reseñas reales verificadas');
      }
      if (productNode.review) {
        issues.push('Product JSON-LD incluye review sin reseñas reales verificadas');
      }

      const rawOffers = productNode.offers;
      const offer = Array.isArray(rawOffers)
        ? (rawOffers[0] as Record<string, unknown> | undefined)
        : (rawOffers as Record<string, unknown> | undefined);
      if (!offer || typeof offer !== 'object') {
        issues.push('Product JSON-LD sin offers');
      } else {
        const priceNum = Number(offer.price ?? offer.lowPrice);
        if (!Number.isFinite(priceNum) || priceNum <= 0) {
          issues.push(`Product offers sin price válido (${String(offer.price)})`);
        }
        if (offer.priceCurrency !== 'COP') {
          issues.push(`Product offers priceCurrency=${String(offer.priceCurrency)} (esperado COP)`);
        }
        const avail = String(offer.availability || '');
        if (!avail.startsWith('https://schema.org/')) {
          issues.push(`Product offers availability inválido: "${avail}"`);
        }
        if (!offer.url) {
          issues.push('Product offers sin url');
        }
        if (!offer.shippingDetails) {
          issues.push('Product offers sin shippingDetails');
        }
        if (!offer.hasMerchantReturnPolicy) {
          issues.push('Product offers sin hasMerchantReturnPolicy');
        }
      }
    }
  }

  return {
    url,
    ua,
    status,
    h1Count,
    h1Text,
    title,
    description,
    canonical,
    jsonLdCount: ldScripts.length,
    issues,
  };
}

async function fetchWithUa(url: string, ua: string): Promise<{ status: number; text: string }> {
  const res = await fetch(url, {
    headers: { 'User-Agent': ua, Accept: 'text/html,application/xhtml+xml,text/plain' },
  });
  return { status: res.status, text: await res.text() };
}

async function runPool<T, R>(items: T[], concurrency: number, fn: (item: T) => Promise<R>): Promise<R[]> {
  const results: R[] = new Array(items.length);
  let idx = 0;
  const workers = Array.from({ length: Math.min(concurrency, items.length) }, async () => {
    while (idx < items.length) {
      const current = idx++;
      results[current] = await fn(items[current]);
    }
  });
  await Promise.all(workers);
  return results;
}

async function main() {
  const sitemapRes = await fetchWithUa(`${BASE_ORIGIN}/sitemap.xml`, 'Googlebot/2.1');
  if (sitemapRes.status !== 200) {
    throw new Error(`Failed to fetch sitemap.xml: HTTP ${sitemapRes.status}`);
  }
  const urls = Array.from(sitemapRes.text.matchAll(/<loc>([^<]+)<\/loc>/g)).map((m) =>
    m[1].trim()
  );

  const llmsSummary = await fetchWithUa(`${BASE_ORIGIN}/llms.txt`, 'GPTBot/1.0');
  const llmsFull = await fetchWithUa(`${BASE_ORIGIN}/llms-full.txt`, 'GPTBot/1.0');

  const googlebotResults = await runPool(urls, 6, async (url) => {
    const { status, text } = await fetchWithUa(url, 'Googlebot/2.1 (+http://www.google.com/bot.html)');
    return auditHtmlDocument(url, text, status, 'Googlebot');
  });

  const gptBotResults = await runPool(urls, 6, async (url) => {
    const { status, text } = await fetchWithUa(url, 'GPTBot/1.0');
    return auditHtmlDocument(url, text, status, 'GPTBot');
  });

  const allResults = [...googlebotResults, ...gptBotResults];
  const failing = allResults.filter((r) => r.issues.length > 0);

  const llmsIssues: string[] = [];
  if (llmsSummary.status !== 200) llmsIssues.push(`/llms.txt HTTP ${llmsSummary.status}`);
  if (llmsFull.status !== 200) llmsIssues.push(`/llms-full.txt HTTP ${llmsFull.status}`);
  if (!llmsFull.text.includes('COP')) llmsIssues.push('/llms-full.txt no menciona precios en COP');
  if (!/disponib|stock|inmediat|pedido/i.test(llmsFull.text)) {
    llmsIssues.push('/llms-full.txt no indica disponibilidad');
  }

  const lines: string[] = [
    `# Auditoría SEO / AEO / GEO en producción (${BASE_ORIGIN})`,
    '',
    `- Fecha: ${new Date().toISOString()}`,
    `- URLs en sitemap.xml: ${urls.length}`,
    `- Comprobaciones totales (Googlebot + GPTBot): ${allResults.length}`,
    `- Páginas con hallazgos: ${failing.length}`,
    `- /llms.txt: HTTP ${llmsSummary.status} (${llmsSummary.text.length} bytes)`,
    `- /llms-full.txt: HTTP ${llmsFull.status} (${llmsFull.text.length} bytes)`,
    '',
  ];

  if (llmsIssues.length > 0) {
    lines.push('## Hallazgos en llms.txt / llms-full.txt', '');
    for (const iss of llmsIssues) lines.push(`- ${iss}`);
    lines.push('');
  }

  if (failing.length === 0) {
    lines.push('## Hallazgos por URL', '', 'Sin errores detectados en las URLs auditadas.', '');
  } else {
    lines.push('## Hallazgos por URL', '');
    for (const item of failing) {
      lines.push(`### [${item.ua}] ${item.url}`);
      lines.push(`- HTTP ${item.status} | H1 (${item.h1Count}): \`${item.h1Text}\` | JSON-LD: ${item.jsonLdCount}`);
      for (const issue of item.issues) {
        lines.push(`- **Hallazgo:** ${issue}`);
      }
      lines.push('');
    }
  }

  const report = lines.join('\n');
  if (OUT_FILE) {
    fs.mkdirSync(path.dirname(OUT_FILE), { recursive: true });
    fs.writeFileSync(OUT_FILE, report, 'utf8');
  }
  console.log(report);
}

const isMain =
  typeof process !== 'undefined' &&
  process.argv[1] &&
  path.resolve(process.argv[1]).endsWith('seo-live-audit.ts');

if (isMain) {
  main().catch((err) => {
    console.error(err);
    process.exit(1);
  });
}
