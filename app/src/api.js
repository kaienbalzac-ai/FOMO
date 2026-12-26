import { Platform } from 'react-native';

// Web preview is served by the game server itself. Phones need EXPO_PUBLIC_API_URL.
export const API_URL = process.env.EXPO_PUBLIC_API_URL
  || (Platform.OS === 'web' ? globalThis.location.origin : 'http://localhost:3000');

export async function request(path, { token, body, method = body ? 'POST' : 'GET', headers } = {}) {
  let res, data;
  try {
    res = await fetch(API_URL + path, {
      method,
      headers: { ...(token && { authorization: `Bearer ${token}` }), ...(body && { 'content-type': 'application/json' }), ...headers },
      body: body ? JSON.stringify(body) : undefined,
    });
    data = await res.json();
  } catch {
    throw Object.assign(new Error('NETWORK'), { code: 'NETWORK' });
  }
  if (!res.ok) throw Object.assign(new Error(data.error), { code: data.error, status: res.status });
  return data;
}
