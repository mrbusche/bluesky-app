import { clientMetadata } from '#lib/oauth.js';

export function GET({ url }) {
  return Response.json(clientMetadata(url.origin), {
    headers: { 'Access-Control-Allow-Origin': '*' },
  });
}
