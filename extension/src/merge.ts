import type { FrameScan, PageInfo } from "./types";
import { FIELD_LIMIT, JOB_DESCRIPTION_LIMIT } from "./types";

export function mergeFrameScans(frames: FrameScan[], tabUrl?: string): {
  page: PageInfo;
  job_description: string;
  fields: FrameScan["fields"];
} {
  const usable = frames.filter((frame) => frame && frame.page);
  if (usable.length === 0) {
    return {
      page: { url: tabUrl || "", title: "", host: "", site: "generic" },
      job_description: "",
      fields: [],
    };
  }
  const top = (tabUrl && usable.find((frame) => frame.page.url === tabUrl)) || usable[0];
  const site = usable.some((frame) => frame.page.site === "greenhouse")
    ? "greenhouse"
    : usable.some((frame) => frame.page.site === "lever")
      ? "lever"
      : top.page.site;
  const specific = usable.filter((frame) => frame.description_specific && frame.job_description.trim());
  const pool = specific.length > 0 ? specific : usable;
  const best = pool.reduce((left, right) => (right.job_description.length > left.job_description.length ? right : left));
  return {
    page: { ...top.page, site },
    job_description: best.job_description.slice(0, JOB_DESCRIPTION_LIMIT),
    fields: usable.flatMap((frame) => frame.fields).slice(0, FIELD_LIMIT),
  };
}
