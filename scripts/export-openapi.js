// =============================================================================
// VibeGate · scripts/export-openapi.js · Post-Build-9 alignment — OpenAPI snapshot
// -----------------------------------------------------------------------------
// COMMENTING STANDARD: every meaningful line says what it does, what it
// represents, and WHY it is written that way (see src/domain/errors.js).
// RUN: npm run export:openapi
// Writes the live OpenAPI document (src/http/openapi.js) to docs/openapi.json
// for tools that import a file (Hoppscotch, Postman, Insomnia). The served
// copy remains GET /openapi.json; this snapshot is for offline import.
// =============================================================================

import { writeFileSync } from 'node:fs'; // File writing for the snapshot artifact.
import { openApiDocument } from '../src/http/openapi.js'; // Source-of-truth document (same object the route serves).
import { PORT } from '../src/config.js'; // Configured local port for the exported server URL.

const file = new URL('../docs/openapi.json', import.meta.url); // Snapshot destination anchored to the repo (never cwd-relative).
const document = { ...openApiDocument, servers: [{ url: `http://localhost:${PORT}`, description: 'Local server' }] }; // Exported copies use an absolute local URL (the live doc stays relative).
writeFileSync(file, `${JSON.stringify(document, null, 2)}\n`); // Pretty-printed snapshot with a trailing newline (git-friendly diffs).
console.log('Wrote docs/openapi.json'); // Operator confirmation.
