export const CHAT_IMAGE_MAX_LENGTH = 1_400_000;
const jpegPrefix = 'data:image/jpeg;base64,';

export function isChatImage(value) {
  return typeof value === 'string' && value.length <= CHAT_IMAGE_MAX_LENGTH && value.startsWith(jpegPrefix)
    && /^\/9j\/[A-Za-z0-9+/]+={0,2}$/.test(value.slice(jpegPrefix.length));
}

export function isImageItem(value) {
  return typeof value === 'string' && /^[가-힣a-zA-Z0-9][가-힣a-zA-Z0-9 -]{0,39}$/.test(value);
}
