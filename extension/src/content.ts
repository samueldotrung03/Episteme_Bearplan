import { scanDocument } from "./extract";
import { fillFields } from "./fill";
import type { FillCommand, FillFieldResult, FrameScan } from "./types";

/** Installed on demand into every frame. The service worker calls these. */
const api = {
  scan(): FrameScan {
    return scanDocument(document, location.href);
  },
  fill(commands: FillCommand[]): FillFieldResult[] {
    return fillFields(document, commands);
  },
};

globalThis.BearPlansContent = api;

declare global {
  var BearPlansContent: {
    scan: () => FrameScan;
    fill: (commands: FillCommand[]) => FillFieldResult[];
  };
}
