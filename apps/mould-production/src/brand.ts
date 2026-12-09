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
export const brand: Brand = __BRAND__;
