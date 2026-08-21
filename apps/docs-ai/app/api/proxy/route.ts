import { openapi } from '@/lib/openapi';

export const { GET, HEAD, PUT, POST, PATCH, DELETE } = openapi.createProxy({
  // origins of the `servers` defined in `openapi.json` (the Zem server spec)
  allowedOrigins: ['http://127.0.0.1:50051'],
});
