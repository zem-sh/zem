import { createGrpcWebTransport } from "@connectrpc/connect-web";
import { createClient as createConnectClient } from "@connectrpc/connect";
import { ZemService } from "@zem/proto/zem_pb";

let _client: any = null;
let _currentAddress: string | null = null;

export function createClient(baseUrl: string) {
  if (_currentAddress === baseUrl && _client) {
    return _client;
  }

  // In dev mode, use Vite proxy (relative URL) to avoid CORS
  const isDev = import.meta.env.DEV;
  const resolvedUrl = isDev ? '' : baseUrl;

  const transport = createGrpcWebTransport({
    baseUrl: resolvedUrl,
  });

  _client = createConnectClient(ZemService, transport);
  _currentAddress = baseUrl;
  return _client;
}

export function getClient(): any {
  if (!_client) {
    throw new Error("Client not initialized. Call createClient() first.");
  }
  return _client;
}

export function hasClient(): boolean {
  return _client !== null;
}

export const client = new Proxy({} as any, {
  get(_, prop) {
    if (!_client) {
      throw new Error("Client not initialized. Call createClient() first.");
    }
    return (_client as any)[prop];
  },
});

export function getCurrentAddress(): string | null {
  return _currentAddress;
}

export function disconnectClient(): void {
  _client = null;
  _currentAddress = null;
}
