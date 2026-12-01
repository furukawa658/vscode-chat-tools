import { SessionFile, summarizeSessionFiles } from "../core/session";
import { SessionOption } from "./sidebar";

export interface SessionOptionDetail {
  path: string;
  title: string;
  requestCount: number;
  usagePercent?: number;
}

export function createSessionOptions(files: SessionFile[], selectedDetail?: SessionOptionDetail): SessionOption[] {
  return summarizeSessionFiles(files).map((option, index) => {
    const file = files[index];
    const detail = selectedDetail?.path === file.path ? selectedDetail : undefined;
    return {
      ...option,
      title: detail?.title ?? option.title,
      requestCount: detail?.requestCount,
      usagePercent: detail?.usagePercent,
    };
  });
}
