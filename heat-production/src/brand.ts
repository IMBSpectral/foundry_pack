// The client's branding, from brand.config.json (see brand.plugin.ts).
export interface Brand {
  company: string;
  appName: string;
  shortName: string;
  description: string;
  themeColor: string;
  backgroundColor: string;
  icon: string;
  /** "<appName> · <company>", or just appName when company is empty. */
  title: string;
}
declare const __BRAND__: Brand;
// Public asset paths must follow the Vite deployment base, including nested suite URLs.
// Preserve absolute external URLs (if a client config uses one).
const assetPath = (src: string) => /^(?:[a-z][a-z\d+.-]*:|\/\/)/i.test(src)
  ? src
  : import.meta.env.BASE_URL + src.replace(/^\/+/, "");
export const brand: Brand = { ...__BRAND__, icon: assetPath(__BRAND__.icon) };
