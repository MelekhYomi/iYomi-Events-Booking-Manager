// =============================================================================
// VibeGate · public/js/pages/docs.js · Post-Build-9 alignment — API reference bootstrap
// -----------------------------------------------------------------------------
// COMMENTING STANDARD: every meaningful line says what it does, what it
// represents, and WHY it is written that way (see src/domain/errors.js).
// This file's job: mount Scalar against the live OpenAPI document. It is an
// external module (not inline) so the app's no-inline-script posture remains
// intact everywhere except the CDN library explicitly allowed only on
// /docs.html by a narrowly-scoped CSP override in app.js.
// =============================================================================

// Scalar.createApiReference: render interactive docs from the live contract.
window.Scalar?.createApiReference('#app', { // Optional chaining: a CDN failure leaves a blank mount rather than a broken app shell.
  url: '/openapi.json', // Always the served source of truth (src/http/openapi.js via routes.js).
  authentication: { preferredSecurityScheme: 'BearerAuth' }, // VibeGate protected calls use login Bearer tokens.
}); // End of Scalar mount.
