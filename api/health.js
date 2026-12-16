/**
 * Serverless Health Check API — liveness probe for the CatchUp backend.
 * Lets uptime checks and the frontend verify the API layer is reachable
 * without spending an inference call or hitting the rate limiter.
 */

export default async function handler(req, res) {
  // Origin-validated CORS (same policy as /api/chat and /api/composio)
  const origin = req.headers?.origin || '';
  const isAllowedOrigin =
    !origin ||
    origin.includes('localhost') ||
    origin.includes('127.0.0.1') ||
    origin.endsWith('.vercel.app');

  res.setHeader('Access-Control-Allow-Origin', isAllowedOrigin ? (origin || '*') : 'null');
  res.setHeader('Access-Control-Allow-Methods', 'GET, OPTIONS');
  res.setHeader('Access-Control-Allow-Headers', 'Content-Type, Authorization');

  if (req.method === 'OPTIONS') {
    return res.status(200).end();
  }

  if (req.method !== 'GET') {
    return res.status(405).json({ success: false, error: 'Method not allowed. Use GET.' });
  }

  return res.status(200).json({
    success: true,
    status: 'ok',
    service: 'catchup-api',
    timestamp: new Date().toISOString(),
  });
}
