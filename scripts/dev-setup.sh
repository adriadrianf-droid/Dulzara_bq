#!/usr/bin/env bash
set -euo pipefail

echo "=== Dulzara Dev Environment Setup ==="

if ! command -v bun >/dev/null 2>&1; then
  echo "ERROR: Bun no está instalado. Instálalo desde https://bun.sh" >&2
  exit 1
fi

if ! command -v java >/dev/null 2>&1; then
  echo "ERROR: Java 21+ es requerido para ejecutar el Emulador de Firebase (firestore.rules)." >&2
  exit 1
fi

JAVA_MAJOR="$(java -version 2>&1 | awk -F '"' '/version/ {print $2}' | awk -F '.' '{print ($1 == 1 ? $2 : $1)}')"
if [ -z "${JAVA_MAJOR}" ] || [ "${JAVA_MAJOR}" -lt 21 ]; then
  echo "ERROR: Se requiere Java 21+ (detectado: ${JAVA_MAJOR:-desconocido}). Nota: firebase-tools está fijado en v15 para compatibilidad con Java 21." >&2
  exit 1
fi
echo "✓ Java ${JAVA_MAJOR} detectado"

echo "→ Instalando dependencias con bun..."
bun install --frozen-lockfile

echo "→ Instalando Chromium para Playwright E2E..."
bun x playwright install chromium

echo "→ Ejecutando verificación completa (lint + unit/SEO + Firestore Emulator rules + build)..."
bun run verify

echo "=== Entorno Dulzara listo ✅ (corre 'bun run test:e2e' para ejecutar las pruebas E2E en navegador) ==="
