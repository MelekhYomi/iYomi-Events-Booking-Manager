// =============================================================================
// VibeGate · src/http/securityHeaders.js · Build 9 — response hardening
// -----------------------------------------------------------------------------
// COMMENTING STANDARD: every meaningful line says what it does, what it
// represents, and WHY it is written that way (see src/domain/errors.js).
//
// This file's job: stamp security headers on EVERY response. The load-
// bearing one is Content-Security-Policy with script-src 'self' and NO
// inline scripts — even if markup ever got injected, it could not execute
// as script. Combined with our textContent-only rendering, XSS needs to
// defeat both the DOM builder and the CSP. The rest stop MIME sniffing,
// referrer leakage of ticket/token URLs, and framing clickjacking.
// =============================================================================

// CONTENT_SECURITY_POLICY: the single policy string applied app-wide.
// 'self' only (our pages are same-origin static + modules); no inline
// scripts/styles needed anywhere (verified: frontend has zero inline code).
export const CONTENT_SECURITY_POLICY = "default-src 'self'; script-src 'self'; style-src 'self'; img-src 'self' data:; object-src 'none'; base-uri 'self'; frame-ancestors 'none'";

// SECURITY_HEADERS: header name -> value (frozen: policy is not negotiable at call sites).
export const SECURITY_HEADERS = Object.freeze({
  'Content-Security-Policy': CONTENT_SECURITY_POLICY, // The XSS/clickjacking backstop above.
  'X-Content-Type-Options': 'nosniff', // Browsers must honour declared Content-Type (no MIME sniffing into script).
  'Referrer-Policy': 'no-referrer', // Ticket/token URLs and internal paths never leak via Referer to third parties.
  'X-Frame-Options': 'DENY', // Belt-and-braces framing refusal (CSP frame-ancestors above is primary).
});

// applySecurityHeaders(response): set every header on a live ServerResponse.
// Called once per request at the top of app.js dispatch (before any writeHead,
// so JSON, static and error responses all carry them identically).
export function applySecurityHeaders(response) {
  for (const [name, value] of Object.entries(SECURITY_HEADERS)) response.setHeader(name, value); // Set each policy header (setHeader merges safely with later writeHead calls).
  return response; // Chainable convenience (callers may ignore it).
} // End of applySecurityHeaders().
