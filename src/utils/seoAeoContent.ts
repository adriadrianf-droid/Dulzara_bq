/**
 * Re-export barrel for the React SPA.
 * Canonical source lives in `api/_lib/seoAeoContent.ts` so Vercel NodeNext ESM serverless functions
 * resolve `./_lib/seoAeoContent.js` natively without cross-directory `../src/` imports.
 */
export * from '../../api/_lib/seoAeoContent';
