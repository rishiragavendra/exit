import type { PublicConfig } from './types';

/**
 * The address put into links people share (payment links, request links). Always the deployment's
 * public APP_ORIGIN from the server, so a link made on a preview URL, the Android app or a local copy
 * never points somewhere the recipient cannot open. Falls back to this page only before config loads.
 */
export function publicAppOrigin(config: PublicConfig | null): string {
  return (config?.appOrigin || window.location.origin).replace(/\/$/, '');
}
