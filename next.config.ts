import type { NextConfig } from 'next';

const dev = process.env.NODE_ENV !== 'production';
// Next inyecta scripts y estilos en línea; el resto solo puede salir de esta web
const csp = [
  "default-src 'self'",
  `script-src 'self' 'unsafe-inline'${dev ? " 'unsafe-eval'" : ''}`,
  "style-src 'self' 'unsafe-inline'",
  "img-src 'self' data:",
  "font-src 'self'",
  `connect-src 'self'${dev ? ' ws:' : ''}`,
  "object-src 'none'",
  "base-uri 'self'",
  "form-action 'self' https://checkout.stripe.com", // el pago real redirige allí
  "frame-ancestors 'none'",
].join('; ');

const config: NextConfig = {
  agentRules: false, devIndicators: false, turbopack: { root: import.meta.dirname },
  poweredByHeader: false,
  headers: async () => [{
    source: '/:path*',
    headers: [
      { key: 'Content-Security-Policy', value: csp },
      { key: 'X-Content-Type-Options', value: 'nosniff' },
      { key: 'X-Frame-Options', value: 'DENY' },
      // Los enlaces de pago llevan su llave en la dirección: que no salga hacia otras webs
      { key: 'Referrer-Policy', value: 'same-origin' },
      { key: 'Permissions-Policy', value: 'camera=(), microphone=(), geolocation=()' },
      ...(dev ? [] : [{ key: 'Strict-Transport-Security', value: 'max-age=31536000; includeSubDomains' }]),
    ],
  }],
};
export default config;
