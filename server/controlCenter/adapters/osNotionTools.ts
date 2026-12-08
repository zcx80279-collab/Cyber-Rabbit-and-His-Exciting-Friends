import { getSharedNotionService, type NotionWorkspaceService } from '../../notion/notionService.ts';
import type {
  NotionAiCommandInput,
  NotionAiCommandResult,
  NotionFileInput,
} from '../../notion/types.ts';
import { getWorkOrder } from '../workOrderService.ts';

export type OsNotionToolName =
  | 'os_notion_inspect'
  | 'os_notion_list'
  | 'os_notion_create'
  | 'os_notion_update'
  | 'os_notion_schedule'
  | 'os_notion_list_schedules'
  | 'os_notion_cancel_schedule';

const TOOL_TO_ACTION: Record<OsNotionToolName, NotionAiCommandInput['action']> = {
  os_notion_inspect: 'inspect',
  os_notion_list: 'list',
  os_notion_create: 'create',
  os_notion_update: 'update',
  os_notion_schedule: 'schedule',
  os_notion_list_schedules: 'list_schedules',
  os_notion_cancel_schedule: 'cancel_schedule',
};

function parseFileInputs(
  raw: unknown,
  role: NotionFileInput['role']
): NotionFileInput[] | undefined {
  if (!Array.isArray(raw)) return undefined;
  const out: NotionFileInput[] = [];
  for (const item of raw) {
    if (typeof item === 'string' && item.trim()) {
      out.push({
        fileName: item.split(/[\\/]/).pop() || 'file',
        filePath: item.trim(),
        role,
      });
    } else if (item && typeof item === 'object') {
      const obj = item as Record<string, unknown>;
      const filePath = typeof obj.filePath === 'string' ? obj.filePath.trim() : undefined;
      const dataBase64 = typeof obj.dataBase64 === 'string' ? obj.dataBase64 : undefined;
      const fileName =
        typeof obj.fileName === 'string' && obj.fileName.trim()
          ? obj.fileName.trim()
          : filePath
            ? filePath.split(/[\\/]/).pop() || 'file'
            : 'upload.bin';
      if (filePath || dataBase64) {
        out.push({
          fileName,
          filePath,
          dataBase64,
          mimeType: typeof obj.mimeType === 'string' ? obj.mimeType : undefined,
          role,
        });
      }
    }
  }
  return out.length > 0 ? out : undefined;
}

/**
 * Common OS Notion bridge invoked by Control Center AIs.
 * - Never exposes the Notion Integration Token to any AI.
 * - Enforces target allowlist (only user-registered targets).
 * - Respects Control Center work-order approval rules.
 */
export async function executeControlCenterNotionTool(
  agentId: string,
  toolName: OsNotionToolName,
  args: Record<string, unknown>,
  options?: { service?: NotionWorkspaceService }
): Promise<NotionAiCommandResult> {
  const action = TOOL_TO_ACTION[toolName];
  if (!action) {
    return {
      ok: false,
      status: 'error',
      agentId,
      action: 'list',
      targetId: String(args.targetId || ''),
      errorCode: 'UNKNOWN_NOTION_TOOL',
      message: `알 수 없는 OS 노션 도구입니다: ${toolName}`,
    };
  }

  const workOrderId = typeof args.workOrderId === 'string' ? args.workOrderId.trim() : undefined;
  let approved = Boolean(args.approved);

  // If a Control Center workOrderId is provided, verify approval against the live work-order state
  if (workOrderId) {
    const order = getWorkOrder(workOrderId);
    if (!order) {
      return {
        ok: false,
        status: 'denied',
        agentId,
        action,
        targetId: String(args.targetId || ''),
        errorCode: 'WORK_ORDER_NOT_FOUND',
        message: `유효하지 않은 중앙통제실 업무지시서(${workOrderId})입니다.`,
      };
    }
    const approvedStatuses = new Set(['approved', 'in_progress', 'executing', 'completed']);
    approved = approved || approvedStatuses.has(String(order.status || ''));
  }

  const service = options?.service || getSharedNotionService();
  return service.executeAiCommand({
    agentId,
    action,
    targetId: String(args.targetId || ''),
    dataSourceId: typeof args.dataSourceId === 'string' ? args.dataSourceId : undefined,
    pageId: typeof args.pageId === 'string' ? args.pageId : undefined,
    jobId: typeof args.jobId === 'string' ? args.jobId : undefined,
    title: typeof args.title === 'string' ? args.title : undefined,
    description: typeof args.description === 'string' ? args.description : undefined,
    date: typeof args.date === 'string' ? args.date : undefined,
    tags: Array.isArray(args.tags) ? args.tags.map(String) : undefined,
    properties:
      args.properties && typeof args.properties === 'object'
        ? (args.properties as Record<string, unknown>)
        : undefined,
    previewImages: parseFileInputs(args.previewImages, 'preview_image'),
    textureFiles: parseFileInputs(args.textureFiles, 'texture_file'),
    attachments: parseFileInputs(args.attachments, 'attachment'),
    scheduledFor: typeof args.scheduledFor === 'string' ? args.scheduledFor : undefined,
    approved,
    workOrderId,
  });
}

export function isOsNotionToolName(name: string): name is OsNotionToolName {
  return name in TOOL_TO_ACTION;
}
