import { CombinedGraphQLErrors, ServerError } from '@apollo/client/errors';
export function errorMessage(error: unknown, mutation = false): string {
  if (CombinedGraphQLErrors.is(error))
    return error.errors.map((item) => item.message).join('\n');
  if (ServerError.is(error) && error.statusCode === 401)
    return 'Pairing token rejected. Forget this connection and pair again with the current token.';
  if (mutation)
    return 'Delivery is uncertain. Read the refreshed terminal before retrying; your action may already have reached Herdr.';
  return 'Cannot reach the bridge. Check Tailscale on both devices, the bridge address, and that the bridge is running.';
}
/**
 * A failed pairing, for the person typing. The app's own messages (address,
 * token, name, secure storage) are plain Errors and shown as written. Network
 * failures, timeouts and cancels go through errorMessage: Expo's fetch rejects
 * with a plain Error whose message starts "fetch failed:" (FetchError in
 * expo/src/winter/fetch), other fetches with a TypeError or an AbortError. So
 * do the bridge's own answers.
 */
export function pairingError(reason: unknown) {
  return reason instanceof Error &&
    reason.name === 'Error' &&
    !reason.message.startsWith('fetch failed') &&
    !ServerError.is(reason) &&
    !CombinedGraphQLErrors.is(reason)
    ? reason.message
    : errorMessage(reason);
}
