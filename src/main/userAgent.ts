import { preferredLocale } from "./locale";

export function userAgent(): string {
  return `MayRoute/${__APP_VERSION__} (language ${preferredLocale().replaceAll("-", "_")})`;
}
