export const PREVIEW_TITLE_MAX = 200;
export const PREVIEW_DESCRIPTION_MAX = 500;
export const PREVIEW_SITE_NAME_MAX = 80;
export const PREVIEW_IMAGE_URL_MAX = 2048;
export const PREVIEW_HTML_MAX_BYTES = 1_000_000;
export const PREVIEW_IMAGE_MAX_BYTES = 5_000_000;
export const PREVIEW_TIMEOUT_MS = 5000;
export const PREVIEW_FRESH_MS = 24 * 60 * 60 * 1000;
export const PREVIEW_MAX_REDIRECTS = 3;
export const PREVIEW_USER_AGENT = "ShareLinksPreview/1.0";
export const PREVIEW_UUID =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
