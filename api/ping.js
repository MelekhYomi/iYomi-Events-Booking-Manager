// =============================================================================
// VibeGate · api/ping.js · TEMPORARY DIAGNOSTIC — delete after use
// -----------------------------------------------------------------------------
// COMMENTING STANDARD: every meaningful line says what it does, what it
// represents, and WHY it is written that way (see src/domain/errors.js).
// This file's job: isolate whether ANY Vercel Function can load in this
// project. It imports nothing and only answers {ok:true}. If /api/ping works
// in production while /api/* (the catch-all) fails, the defect is in our
// module graph/entry; if /api/ping also fails, the defect is project-level
// (routing/framework/output config), not code. Deleted once diagnosed.
// =============================================================================

// handler(req, res): the whole diagnostic — one JSON answer, no imports.
export default function handler(req, res) {
  res.writeHead(200, { 'content-type': 'application/json' }); // Declare JSON...
  res.end(JSON.stringify({ ok: true, node: process.version })); // ...and answer (node version names the runtime).
} // End of handler().
