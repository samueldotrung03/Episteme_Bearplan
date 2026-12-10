declare module "jsdom" {
  export class JSDOM {
    constructor(html: string, options?: {
      url?: string;
      pretendToBeVisual?: boolean;
      runScripts?: "dangerously" | "outside-only";
    });
    readonly window: Window & typeof globalThis;
  }
}
