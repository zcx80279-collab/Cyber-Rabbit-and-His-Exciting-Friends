import { memo, useEffect, useMemo, useState } from 'react';
import {
  AlertTriangle,
  ChevronDown,
  ChevronUp,
  ClipboardList,
  ExternalLink,
  FileText,
  FolderOpen,
  FolderPlus,
  HardDrive,
  Link2,
  NotebookPen,
  Plus,
  RefreshCw,
  Save,
  Trash2,
  Unlink,
} from 'lucide-react';
import {
  STORAGE_VAULT_DEFINITIONS,
  getProjectLinkedWorkPlans,
  hydrateReferenceProject,
  hydrateStorageVaultRegistry,
  type ReferenceIndexEntry,
} from '../engine/governancePolicy.ts';
import type {
  ProjectStoragePaths,
  ReferenceDocumentFormat,
  ReferenceProject,
  StorageDriveKey,
  StorageVaultEntry,
  StorageVaultKind,
  WorkPlanRecord,
} from '../types/controlCenter.ts';
import { getWorkPlanStatusMeta } from './controlCenterAssets.ts';
import { formatDateTimeCompact } from './WorkDetailModals.tsx';

export interface PickLocalFolderResult {
  ok: boolean;
  path?: string;
  canceled?: boolean;
  error?: string;
}

export interface ReferenceLibrarySectionProps {
  storageVaults?: Partial<Record<StorageVaultKind, Partial<StorageVaultEntry>>>;
  referenceLibrary: ReferenceProject[];
  referenceIndex: ReferenceIndexEntry[];
  workPlans: WorkPlanRecord[];
  referenceStorageDir?: string | null;
  referenceReportFormat?: ReferenceDocumentFormat;
  defaultReportProjectId?: string | null;
  isDesktopStorageAvailable?: boolean;
  onFeedback: (message: string | null) => void;
  onPickLocalFolder?: (title: string) => Promise<PickLocalFolderResult>;
  onSaveStorageVaults?: (
    updates: Array<{
      kind: StorageVaultKind;
      drive: StorageDriveKey;
      path: string | null;
    }>
  ) => Promise<void> | void;
  onPickReferenceStorageDir?: () => Promise<PickLocalFolderResult>;
  onClearReferenceStorageDir?: () => void;
  onChangeReferenceReportFormat?: (format: ReferenceDocumentFormat) => void;
  onChangeDefaultReportProject?: (projectId: string | null) => void;
  onRefreshProjectDiskFiles?: (projectId?: string) => Promise<void>;
  onReadProjectDiskFile?: (
    projectId: string,
    fileName: string
  ) => Promise<{ ok: boolean; content?: string; error?: string }>;
  onUpsertReferenceProject: (params: {
    id?: string;
    name: string;
    summary: string;
    storagePaths?: Partial<ProjectStoragePaths>;
    linkedWorkPlanIds?: string[];
  }) => Promise<ReferenceProject | null> | void;
  onDeleteReferenceProject: (projectId: string) => void;
  onUpsertReferenceDocument: (params: {
    projectId: string;
    docId?: string;
    title: string;
    format: ReferenceDocumentFormat;
    content: string;
  }) => Promise<void> | void;
  onDeleteReferenceDocument: (projectId: string, docId: string) => void;
  onLinkWorkPlanToProject?: (
    projectId: string,
    planId: string
  ) => Promise<void> | void;
  onUnlinkWorkPlanFromProject?: (
    projectId: string,
    planId: string
  ) => Promise<void> | void;
  onCreateAndLinkWorkPlan?: (params: {
    projectId: string;
    title: string;
    content: string;
  }) => Promise<WorkPlanRecord | null>;
  onOpenWorkPlanModal?: (planId: string) => void;
}

type LibrarySubTab = 'vaults' | 'projects';

type VaultDraftMap = Record<
  StorageVaultKind,
  { driveD: string | null; driveG: string | null }
>;

function buildVaultDrafts(
  raw?: Partial<Record<StorageVaultKind, Partial<StorageVaultEntry>>>
): VaultDraftMap {
  const hydrated = hydrateStorageVaultRegistry(raw);
  return {
    backup: { driveD: hydrated.backup.driveD, driveG: hydrated.backup.driveG },
    project_hub: {
      driveD: hydrated.project_hub.driveD,
      driveG: hydrated.project_hub.driveG,
    },
    central_db: {
      driveD: hydrated.central_db.driveD,
      driveG: hydrated.central_db.driveG,
    },
    plan_room: {
      driveD: hydrated.plan_room.driveD,
      driveG: hydrated.plan_room.driveG,
    },
    work_reports: {
      driveD: hydrated.work_reports.driveD,
      driveG: hydrated.work_reports.driveG,
    },
    handoff: {
      driveD: hydrated.handoff.driveD,
      driveG: hydrated.handoff.driveG,
    },
    progress_reports: {
      driveD: hydrated.progress_reports.driveD,
      driveG: hydrated.progress_reports.driveG,
    },
    review: { driveD: hydrated.review.driveD, driveG: hydrated.review.driveG },
  };
}

export const ReferenceLibrarySection = memo(function ReferenceLibrarySection({
  storageVaults,
  referenceLibrary,
  referenceIndex,
  workPlans,
  referenceStorageDir = null,
  referenceReportFormat = 'md',
  defaultReportProjectId = null,
  isDesktopStorageAvailable = false,
  onFeedback,
  onPickLocalFolder,
  onSaveStorageVaults,
  onPickReferenceStorageDir,
  onClearReferenceStorageDir,
  onChangeReferenceReportFormat,
  onChangeDefaultReportProject,
  onRefreshProjectDiskFiles,
  onReadProjectDiskFile,
  onUpsertReferenceProject,
  onDeleteReferenceProject,
  onUpsertReferenceDocument,
  onDeleteReferenceDocument,
  onLinkWorkPlanToProject,
  onUnlinkWorkPlanFromProject,
  onCreateAndLinkWorkPlan,
  onOpenWorkPlanModal,
}: ReferenceLibrarySectionProps) {
  const [subTab, setSubTab] = useState<LibrarySubTab>('vaults');
  const [localError, setLocalError] = useState<string | null>(null);
  const [storageBusy, setStorageBusy] = useState(false);

  // Vault drafts (synchronized from persisted store)
  const savedVaults = useMemo(
    () => hydrateStorageVaultRegistry(storageVaults),
    [storageVaults]
  );
  const [vaultDrafts, setVaultDrafts] = useState<VaultDraftMap>(() =>
    buildVaultDrafts(storageVaults)
  );

  useEffect(() => {
    setVaultDrafts(buildVaultDrafts(storageVaults));
  }, [storageVaults]);

  // Project management state
  const hydratedProjects = useMemo(
    () => referenceLibrary.map(hydrateReferenceProject),
    [referenceLibrary]
  );
  const [selectedProjectId, setSelectedProjectId] = useState<string | null>(
    () => hydratedProjects[0]?.id ?? null
  );
  const [isAddingProject, setIsAddingProject] = useState(false);
  const [newProjName, setNewProjName] = useState('');
  const [newProjSummary, setNewProjSummary] = useState('');
  const [newProjDriveD, setNewProjDriveD] = useState<string | null>(null);
  const [newProjDriveG, setNewProjDriveG] = useState<string | null>(null);

  // Selected project editable drafts
  const [editProjName, setEditProjName] = useState('');
  const [editProjSummary, setEditProjSummary] = useState('');
  const [editProjDriveD, setEditProjDriveD] = useState<string | null>(null);
  const [editProjDriveG, setEditProjDriveG] = useState<string | null>(null);

  // Plan linking & viewing inside project
  const [linkPlanSelectId, setLinkPlanSelectId] = useState('');
  const [showNewPlanForm, setShowNewPlanForm] = useState(false);
  const [newPlanTitle, setNewPlanTitle] = useState('');
  const [newPlanContent, setNewPlanContent] = useState('');
  const [viewingPlanId, setViewingPlanId] = useState<string | null>(null);

  // Preserved legacy report settings & project document index
  const [showLegacyStorageConfig, setShowLegacyStorageConfig] = useState(false);
  const [showDocsIndex, setShowDocsIndex] = useState(false);
  const [selectedDocId, setSelectedDocId] = useState<string | null>(null);
  const [editingDocId, setEditingDocId] = useState<string | null>(null);
  const [docTitleDraft, setDocTitleDraft] = useState('');
  const [docFormatDraft, setDocFormatDraft] =
    useState<ReferenceDocumentFormat>('md');
  const [docContentDraft, setDocContentDraft] = useState('');
  const [loadedDiskContents, setLoadedDiskContents] = useState<
    Record<string, string>
  >({});
  const [loadingDiskDocId, setLoadingDiskDocId] = useState<string | null>(null);

  // Keep selectedProjectId valid
  useEffect(() => {
    if (!selectedProjectId && hydratedProjects.length > 0) {
      setSelectedProjectId(hydratedProjects[0].id);
    } else if (
      selectedProjectId &&
      !hydratedProjects.some((p) => p.id === selectedProjectId)
    ) {
      setSelectedProjectId(hydratedProjects[0]?.id ?? null);
      setSelectedDocId(null);
      setViewingPlanId(null);
    }
  }, [hydratedProjects, selectedProjectId]);

  const selectedProject = useMemo(
    () => hydratedProjects.find((p) => p.id === selectedProjectId) ?? null,
    [hydratedProjects, selectedProjectId]
  );

  // Sync selected project editable drafts when switching projects or after store update
  useEffect(() => {
    if (!selectedProject) {
      setEditProjName('');
      setEditProjSummary('');
      setEditProjDriveD(null);
      setEditProjDriveG(null);
      return;
    }
    setEditProjName(selectedProject.name);
    setEditProjSummary(selectedProject.summary);
    setEditProjDriveD(selectedProject.storagePaths?.driveD ?? null);
    setEditProjDriveG(selectedProject.storagePaths?.driveG ?? null);
  }, [
    selectedProject?.id,
    selectedProject?.name,
    selectedProject?.summary,
    selectedProject?.storagePaths?.driveD,
    selectedProject?.storagePaths?.driveG,
  ]);

  const linkedPlans = useMemo(
    () => getProjectLinkedWorkPlans(selectedProject, workPlans),
    [selectedProject, workPlans]
  );

  const unlinkedPlans = useMemo(() => {
    const linkedSet = new Set(selectedProject?.linkedWorkPlanIds ?? []);
    return workPlans.filter(
      (p) => !linkedSet.has(p.id) && p.status !== 'DISCARDED'
    );
  }, [selectedProject, workPlans]);

  const selectedDoc = useMemo(
    () =>
      selectedProject?.documents.find((d) => d.id === selectedDocId) ?? null,
    [selectedProject, selectedDocId]
  );

  // Vault counts & dirty checks
  const driveDConfiguredCount = STORAGE_VAULT_DEFINITIONS.filter((def) =>
    Boolean(savedVaults[def.kind].driveD)
  ).length;
  const driveGConfiguredCount = STORAGE_VAULT_DEFINITIONS.filter((def) =>
    Boolean(savedVaults[def.kind].driveG)
  ).length;

  const dirtyVaultUpdates = useMemo(() => {
    const list: Array<{
      kind: StorageVaultKind;
      drive: StorageDriveKey;
      path: string | null;
    }> = [];
    for (const def of STORAGE_VAULT_DEFINITIONS) {
      const saved = savedVaults[def.kind];
      const draft = vaultDrafts[def.kind];
      if ((draft.driveD ?? null) !== (saved.driveD ?? null)) {
        list.push({ kind: def.kind, drive: 'driveD', path: draft.driveD });
      }
      if ((draft.driveG ?? null) !== (saved.driveG ?? null)) {
        list.push({ kind: def.kind, drive: 'driveG', path: draft.driveG });
      }
    }
    return list;
  }, [savedVaults, vaultDrafts]);

  const pickDirectoryHonest = async (
    dialogTitle: string
  ): Promise<string | null> => {
    setLocalError(null);
    if (!isDesktopStorageAvailable || !onPickLocalFolder) {
      setLocalError(
        '웹 미리보기 환경에서는 로컬 폴더에 접근할 수 없습니다. Windows 설치형(Electron) 환경에서 실제 폴더를 지정해 주세요.'
      );
      return null;
    }
    setStorageBusy(true);
    try {
      const res = await onPickLocalFolder(dialogTitle);
      if (res.canceled) return null;
      if (res.ok && res.path) {
        return res.path;
      }
      setLocalError(res.error || '폴더 경로를 지정할 수 없습니다.');
      return null;
    } finally {
      setStorageBusy(false);
    }
  };

  const handlePickVaultFolder = async (
    kind: StorageVaultKind,
    drive: StorageDriveKey,
    label: string
  ) => {
    const driveLabel =
      drive === 'driveD' ? 'D드라이브 원본 저장소' : 'G드라이브 백업 저장소';
    const pickedPath = await pickDirectoryHonest(
      `${driveLabel} — ${label} 폴더 선택`
    );
    if (!pickedPath) return;
    setVaultDrafts((prev) => ({
      ...prev,
      [kind]: {
        ...prev[kind],
        [drive]: pickedPath,
      },
    }));
  };

  const handleClearVaultDraft = (
    kind: StorageVaultKind,
    drive: StorageDriveKey
  ) => {
    setLocalError(null);
    setVaultDrafts((prev) => ({
      ...prev,
      [kind]: {
        ...prev[kind],
        [drive]: null,
      },
    }));
  };

  const handleSaveSingleVault = async (
    kind: StorageVaultKind,
    drive: StorageDriveKey,
    label: string
  ) => {
    setLocalError(null);
    const nextPath = vaultDrafts[kind][drive];
    if (nextPath && !isDesktopStorageAvailable) {
      setLocalError(
        '웹 미리보기 환경에서는 로컬 폴더 경로를 실제로 확인하거나 저장할 수 없습니다.'
      );
      return;
    }
    if (!onSaveStorageVaults) return;
    await onSaveStorageVaults([{ kind, drive, path: nextPath }]);
    const driveTag = drive === 'driveD' ? 'D드라이브' : 'G드라이브';
    onFeedback(
      nextPath
        ? `[${driveTag}] ${label} 보관소 경로를 저장했습니다.`
        : `[${driveTag}] ${label} 보관소 경로 지정을 해제했습니다.`
    );
  };

  const handleSaveAllDirtyVaults = async () => {
    setLocalError(null);
    if (dirtyVaultUpdates.length === 0 || !onSaveStorageVaults) return;
    const hasNonNullPath = dirtyVaultUpdates.some((item) => Boolean(item.path));
    if (hasNonNullPath && !isDesktopStorageAvailable) {
      setLocalError(
        '웹 미리보기 환경에서는 로컬 드라이브 경로를 저장할 수 없습니다. Windows 설치형 환경에서 진행해 주세요.'
      );
      return;
    }
    await onSaveStorageVaults(dirtyVaultUpdates);
    onFeedback(
      `보관소 경로 변경 사항 ${dirtyVaultUpdates.length}건을 저장했습니다.`
    );
  };

  // Legacy report folder handlers (preserved)
  const handlePickLegacyFolder = async () => {
    setLocalError(null);
    if (!isDesktopStorageAvailable || !onPickReferenceStorageDir) {
      setLocalError(
        '웹 미리보기 환경에서는 로컬 저장 폴더를 지정할 수 없습니다. Windows 설치형(Electron) 환경에서 이용해 주세요.'
      );
      return;
    }
    setStorageBusy(true);
    try {
      const res = await onPickReferenceStorageDir();
      if (res.canceled) return;
      if (res.ok && res.path) {
        onFeedback(`서명 보고서 기본 저장 폴더를 지정했습니다: ${res.path}`);
      } else {
        setLocalError(res.error || '저장 폴더를 지정할 수 없습니다.');
      }
    } finally {
      setStorageBusy(false);
    }
  };

  const handleRefreshStorageFolders = async () => {
    if (!onRefreshProjectDiskFiles) return;
    setStorageBusy(true);
    try {
      await onRefreshProjectDiskFiles();
      onFeedback('프로젝트 저장 폴더의 자료 목록을 새로고침했습니다.');
    } finally {
      setStorageBusy(false);
    }
  };

  // Project CRUD handlers
  const handleCreateProject = async (e: React.FormEvent) => {
    e.preventDefault();
    setLocalError(null);
    if (!newProjName.trim()) return;
    const created = await onUpsertReferenceProject({
      name: newProjName.trim(),
      summary: newProjSummary.trim(),
      storagePaths: {
        driveD: newProjDriveD,
        driveG: newProjDriveG,
      },
    });
    if (created?.id) {
      setSelectedProjectId(created.id);
    }
    setIsAddingProject(false);
    setNewProjName('');
    setNewProjSummary('');
    setNewProjDriveD(null);
    setNewProjDriveG(null);
    onFeedback('새 프로젝트를 등록했습니다.');
  };

  const isProjectInfoDirty = selectedProject
    ? editProjName.trim() !== selectedProject.name ||
      editProjSummary.trim() !== selectedProject.summary
    : false;

  const isProjectStorageDirty = selectedProject
    ? (editProjDriveD ?? null) !== (selectedProject.storagePaths?.driveD ?? null) ||
      (editProjDriveG ?? null) !== (selectedProject.storagePaths?.driveG ?? null)
    : false;

  const handleSaveSelectedProjectInfo = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedProject || !editProjName.trim()) return;
    setLocalError(null);
    await onUpsertReferenceProject({
      id: selectedProject.id,
      name: editProjName.trim(),
      summary: editProjSummary.trim(),
    });
    onFeedback(`프로젝트 [${editProjName.trim()}] 정보를 저장했습니다.`);
  };

  const handleSaveSelectedProjectStorage = async () => {
    if (!selectedProject) return;
    setLocalError(null);
    if ((editProjDriveD || editProjDriveG) && !isDesktopStorageAvailable) {
      setLocalError(
        '웹 미리보기 환경에서는 로컬 프로젝트 보관소 경로를 저장할 수 없습니다.'
      );
      return;
    }
    await onUpsertReferenceProject({
      id: selectedProject.id,
      name: selectedProject.name,
      summary: selectedProject.summary,
      storagePaths: {
        driveD: editProjDriveD,
        driveG: editProjDriveG,
      },
    });
    onFeedback(
      `프로젝트 [${selectedProject.name}] D/G 보관소 경로를 저장했습니다.`
    );
  };

  const handleLinkExistingPlan = async () => {
    if (!selectedProject || !linkPlanSelectId || !onLinkWorkPlanToProject) {
      return;
    }
    await onLinkWorkPlanToProject(selectedProject.id, linkPlanSelectId);
    setLinkPlanSelectId('');
    onFeedback('기존 작업 계획서를 프로젝트에 연결했습니다.');
  };

  const handleCreateAndLinkPlanSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (
      !selectedProject ||
      !newPlanTitle.trim() ||
      !onCreateAndLinkWorkPlan
    ) {
      return;
    }
    const created = await onCreateAndLinkWorkPlan({
      projectId: selectedProject.id,
      title: newPlanTitle.trim(),
      content: newPlanContent,
    });
    if (created) {
      setViewingPlanId(created.id);
    }
    setShowNewPlanForm(false);
    setNewPlanTitle('');
    setNewPlanContent('');
    onFeedback('새 작업 계획서를 등록하고 현재 프로젝트에 연결했습니다.');
  };

  // Preserved document index handlers
  const handleToggleViewDocument = async (
    projectId: string,
    doc: ReferenceProject['documents'][number]
  ) => {
    if (selectedDocId === doc.id) {
      setSelectedDocId(null);
      return;
    }
    setSelectedDocId(doc.id);
    if (
      !doc.content &&
      doc.fileName &&
      loadedDiskContents[doc.id] === undefined &&
      onReadProjectDiskFile
    ) {
      setLoadingDiskDocId(doc.id);
      try {
        const res = await onReadProjectDiskFile(projectId, doc.fileName);
        if (res.ok && typeof res.content === 'string') {
          setLoadedDiskContents((prev) => ({
            ...prev,
            [doc.id]: res.content!,
          }));
        } else {
          setLocalError(res.error || '자료 파일을 열람할 수 없습니다.');
        }
      } finally {
        setLoadingDiskDocId((curr) => (curr === doc.id ? null : curr));
      }
    }
  };

  const handleEditDocument = async (
    projectId: string,
    doc: ReferenceProject['documents'][number]
  ) => {
    let body = doc.content || loadedDiskContents[doc.id] || '';
    if (!body && doc.fileName && onReadProjectDiskFile) {
      setLoadingDiskDocId(doc.id);
      try {
        const res = await onReadProjectDiskFile(projectId, doc.fileName);
        if (res.ok && typeof res.content === 'string') {
          body = res.content;
          setLoadedDiskContents((prev) => ({ ...prev, [doc.id]: body }));
        }
      } finally {
        setLoadingDiskDocId((curr) => (curr === doc.id ? null : curr));
      }
    }
    setEditingDocId(doc.id);
    setDocTitleDraft(doc.title);
    setDocFormatDraft(doc.format);
    setDocContentDraft(body);
  };

  const handleSaveDocument = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedProject || !docTitleDraft.trim()) return;
    await onUpsertReferenceDocument({
      projectId: selectedProject.id,
      docId: editingDocId ?? undefined,
      title: docTitleDraft.trim(),
      format: docFormatDraft,
      content: docContentDraft,
    });
    if (editingDocId) {
      setLoadedDiskContents((prev) => ({
        ...prev,
        [editingDocId]: docContentDraft,
      }));
    }
    setEditingDocId(null);
    setDocTitleDraft('');
    setDocContentDraft('');
    onFeedback('프로젝트 자료 문서를 저장했습니다.');
  };

  const renderDriveVaultColumn = (drive: StorageDriveKey) => {
    const isDriveD = drive === 'driveD';
    const title = isDriveD ? 'D드라이브 원본 저장소' : 'G드라이브 백업 저장소';
    const configuredCount = isDriveD
      ? driveDConfiguredCount
      : driveGConfiguredCount;
    const accentBorder = isDriveD
      ? 'border-cyan-400/35'
      : 'border-purple-400/35';
    const accentBadge = isDriveD
      ? 'border-cyan-400/45 bg-cyan-500/15 text-cyan-200'
      : 'border-fuchsia-400/45 bg-fuchsia-500/15 text-fuchsia-200';
    const accentIcon = isDriveD ? 'text-cyan-300' : 'text-fuchsia-300';

    return (
      <div
        className={`flex min-w-0 flex-col rounded-xl border ${accentBorder} bg-[#120d24] p-2.5`}
      >
        <div className="mb-2 flex items-center justify-between gap-2 border-b border-purple-400/15 pb-2">
          <div className="flex min-w-0 items-center gap-1.5">
            <HardDrive className={`h-3.5 w-3.5 shrink-0 ${accentIcon}`} />
            <h4 className="truncate text-xs font-bold text-purple-50">
              {title}
            </h4>
          </div>
          <span
            className={`shrink-0 rounded border px-1.5 py-0.5 font-mono text-[10px] font-semibold tabular-nums ${accentBadge}`}
          >
            {configuredCount}/{STORAGE_VAULT_DEFINITIONS.length}
          </span>
        </div>

        <div className="space-y-1.5">
          {STORAGE_VAULT_DEFINITIONS.map((vault) => {
            const savedPath = savedVaults[vault.kind][drive];
            const draftPath = vaultDrafts[vault.kind][drive];
            const isDirty = (draftPath ?? null) !== (savedPath ?? null);
            const hasPath = Boolean(draftPath);

            return (
              <div
                key={`${drive}-${vault.kind}`}
                className={`rounded-lg border p-2 transition-colors ${
                  isDirty
                    ? 'border-amber-400/50 bg-[#1a1333]'
                    : 'border-purple-400/20 bg-[#0e0a1d]'
                }`}
              >
                <div className="flex items-center justify-between gap-1.5">
                  <div className="flex min-w-0 items-center gap-1.5">
                    <span className="shrink-0 font-mono text-[10px] text-slate-400 tabular-nums">
                      {vault.order}.
                    </span>
                    <span className="truncate text-[11.5px] font-semibold text-purple-100">
                      {vault.label}
                    </span>
                  </div>
                  <span
                    className={`shrink-0 rounded px-1.5 py-0.2 text-[9.5px] font-medium ${
                      isDirty
                        ? 'border border-amber-400/45 bg-amber-500/15 text-amber-200'
                        : savedPath
                          ? 'border border-emerald-400/35 bg-emerald-500/12 text-emerald-200'
                          : 'border border-slate-500/35 bg-slate-600/20 text-slate-400'
                    }`}
                  >
                    {isDirty ? '변경됨' : savedPath ? '저장됨' : '미지정'}
                  </span>
                </div>

                <div
                  title={draftPath ?? '경로 미지정'}
                  className="mt-1.5 rounded border border-purple-400/15 bg-[#090713] px-2 py-1 font-mono text-[10.5px] leading-snug break-all"
                >
                  {draftPath ? (
                    <span
                      className={
                        isDirty ? 'text-amber-200' : 'text-emerald-200/95'
                      }
                    >
                      {draftPath}
                    </span>
                  ) : (
                    <span className="text-slate-500">경로 미지정</span>
                  )}
                </div>

                <div className="mt-1.5 flex flex-wrap items-center justify-end gap-1">
                  <button
                    type="button"
                    disabled={storageBusy}
                    onClick={() =>
                      void handlePickVaultFolder(vault.kind, drive, vault.label)
                    }
                    className="inline-flex items-center gap-1 rounded border border-cyan-400/45 bg-cyan-600/20 px-2 py-0.5 text-[10px] font-semibold text-cyan-100 hover:bg-cyan-500/30 disabled:opacity-45 cursor-pointer"
                  >
                    <FolderOpen className="h-3 w-3" />
                    <span>{hasPath ? '경로 변경' : '폴더 지정'}</span>
                  </button>
                  {hasPath && (
                    <button
                      type="button"
                      disabled={storageBusy}
                      onClick={() => handleClearVaultDraft(vault.kind, drive)}
                      className="rounded border border-rose-400/35 bg-rose-500/10 px-1.5 py-0.5 text-[10px] font-medium text-rose-200 hover:bg-rose-500/25 disabled:opacity-45 cursor-pointer"
                    >
                      해제
                    </button>
                  )}
                  <button
                    type="button"
                    disabled={
                      storageBusy ||
                      !isDirty ||
                      (Boolean(draftPath) && !isDesktopStorageAvailable)
                    }
                    onClick={() =>
                      void handleSaveSingleVault(vault.kind, drive, vault.label)
                    }
                    className="inline-flex items-center gap-1 rounded border border-purple-400/60 bg-purple-600/80 px-2 py-0.5 text-[10px] font-semibold text-white hover:bg-purple-500 disabled:opacity-35 cursor-pointer"
                  >
                    <Save className="h-3 w-3" />
                    <span>저장</span>
                  </button>
                </div>
              </div>
            );
          })}
        </div>
      </div>
    );
  };

  return (
    <section className="space-y-3 min-w-0">
      {/* Header + Sub-Section Switcher */}
      <div className="flex flex-wrap items-start justify-between gap-2 border-b border-purple-400/20 pb-2.5">
        <div className="min-w-0">
          <div className="flex flex-wrap items-center gap-2">
            <h3 className="text-sm font-semibold text-purple-100">
              통합 자료실
            </h3>
            <span className="rounded border border-cyan-400/35 bg-cyan-500/12 px-1.5 py-0.5 font-mono text-[10px] text-cyan-200">
              인덱스 프로젝트 {referenceIndex.length}개
            </span>
          </div>
          <p className="mt-1 text-[11px] text-slate-300">
            저장소 용도별 경로(D원본·G백업)와 프로젝트별 계획서·보관소 정보를
            구조화해 독립 관리합니다.
          </p>
        </div>

        <div
          role="tablist"
          aria-label="통합 자료실 영역 전환"
          className="inline-flex shrink-0 rounded-lg border border-purple-400/30 bg-[#0e0a1d] p-0.5"
        >
          <button
            type="button"
            role="tab"
            aria-selected={subTab === 'vaults'}
            onClick={() => {
              setSubTab('vaults');
              setLocalError(null);
            }}
            className={`inline-flex items-center gap-1.5 rounded-md px-2.5 py-1 text-[11px] font-semibold transition-colors cursor-pointer ${
              subTab === 'vaults'
                ? 'bg-purple-600/75 text-white'
                : 'text-slate-300 hover:text-white'
            }`}
          >
            <HardDrive className="h-3.5 w-3.5" />
            <span>보관소 관리</span>
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={subTab === 'projects'}
            onClick={() => {
              setSubTab('projects');
              setLocalError(null);
            }}
            className={`inline-flex items-center gap-1.5 rounded-md px-2.5 py-1 text-[11px] font-semibold transition-colors cursor-pointer ${
              subTab === 'projects'
                ? 'bg-purple-600/75 text-white'
                : 'text-slate-300 hover:text-white'
            }`}
          >
            <FolderOpen className="h-3.5 w-3.5" />
            <span>프로젝트 관리</span>
            <span className="rounded bg-black/25 px-1 font-mono text-[9.5px] tabular-nums">
              {hydratedProjects.length}
            </span>
          </button>
        </div>
      </div>

      {/* Honest Environment Notice & Local Errors */}
      {!isDesktopStorageAvailable && (
        <div className="flex items-start gap-2 rounded-lg border border-amber-400/35 bg-amber-500/10 px-3 py-2 text-[11px] text-amber-100">
          <AlertTriangle className="mt-0.5 h-3.5 w-3.5 shrink-0 text-amber-300" />
          <span>
            현재 웹 미리보기 환경에서는 로컬 드라이브(D/G) 폴더 탐색 및 로컬 경로
            확인이 불가능합니다. 실제 폴더 지정·변경 및 저장은 Windows
            설치형(Electron) 환경에서 활성화됩니다.
          </span>
        </div>
      )}

      {localError && (
        <div className="flex items-center justify-between gap-2 rounded-lg border border-rose-400/45 bg-rose-500/12 px-3 py-2 text-xs text-rose-200">
          <span>{localError}</span>
          <button
            type="button"
            onClick={() => setLocalError(null)}
            className="shrink-0 text-[11px] text-rose-300 hover:text-white cursor-pointer"
          >
            닫기
          </button>
        </div>
      )}

      {/* SUB-TAB 1: 보관소 관리 (50:50 D원본 | G백업) */}
      {subTab === 'vaults' && (
        <div className="space-y-3 min-w-0">
          <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-purple-400/20 bg-[#100c20] px-3 py-2">
            <span className="text-[11px] text-slate-300">
              D드라이브(원본)와 G드라이브(백업)는 동시에 독립 등록·관리됩니다.
              직접 지정 전까지 임의 경로나 폴더를 생성하지 않습니다.
            </span>
            {dirtyVaultUpdates.length > 0 && (
              <button
                type="button"
                disabled={storageBusy}
                onClick={() => void handleSaveAllDirtyVaults()}
                className="inline-flex shrink-0 items-center gap-1 rounded-md border border-purple-400 bg-purple-600/85 px-2.5 py-1 text-[11px] font-semibold text-white hover:bg-purple-500 disabled:opacity-45 cursor-pointer"
              >
                <Save className="h-3.5 w-3.5" />
                <span>변경 설정 저장 ({dirtyVaultUpdates.length})</span>
              </button>
            )}
          </div>

          {/* 50:50 Symmetrical Split */}
          <div className="grid grid-cols-1 gap-3 md:grid-cols-2">
            {renderDriveVaultColumn('driveD')}
            {renderDriveVaultColumn('driveG')}
          </div>

          {/* Preserved Existing Report Export Folder Settings (Collapsible) */}
          <div className="rounded-xl border border-purple-400/20 bg-[#100c20]">
            <button
              type="button"
              onClick={() => setShowLegacyStorageConfig((prev) => !prev)}
              className="flex w-full items-center justify-between gap-2 px-3 py-2 text-left text-[11px] font-semibold text-purple-200 hover:text-white cursor-pointer"
            >
              <span className="flex min-w-0 items-center gap-1.5">
                <FileText className="h-3.5 w-3.5 shrink-0 text-purple-300" />
                <span className="truncate">
                  기존 서명 보고서 기본 저장 설정 (.md · .txt)
                </span>
                {referenceStorageDir && (
                  <span className="shrink-0 rounded border border-emerald-400/35 bg-emerald-500/12 px-1.5 py-0.2 text-[9.5px] text-emerald-200">
                    지정됨
                  </span>
                )}
              </span>
              {showLegacyStorageConfig ? (
                <ChevronUp className="h-3.5 w-3.5 shrink-0 text-slate-400" />
              ) : (
                <ChevronDown className="h-3.5 w-3.5 shrink-0 text-slate-400" />
              )}
            </button>

            {showLegacyStorageConfig && (
              <div className="space-y-2 border-t border-purple-400/15 p-3">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <span className="text-[11px] text-slate-300">
                    기본 서명 보고서 로컬 루트 폴더
                  </span>
                  <div className="flex flex-wrap items-center gap-1.5">
                    <button
                      type="button"
                      disabled={storageBusy}
                      onClick={() => void handlePickLegacyFolder()}
                      className="inline-flex items-center gap-1 rounded border border-cyan-400/50 bg-cyan-600/20 px-2 py-0.5 text-[10.5px] font-semibold text-cyan-100 hover:bg-cyan-500/30 disabled:opacity-45 cursor-pointer"
                    >
                      <FolderOpen className="h-3 w-3" />
                      <span>
                        {referenceStorageDir ? '폴더 변경' : '폴더 지정'}
                      </span>
                    </button>
                    {referenceStorageDir && onRefreshProjectDiskFiles && (
                      <button
                        type="button"
                        disabled={storageBusy}
                        onClick={() => void handleRefreshStorageFolders()}
                        className="inline-flex items-center gap-1 rounded border border-purple-400/35 bg-[#1b1535] px-2 py-0.5 text-[10.5px] text-purple-100 hover:border-purple-400/65 disabled:opacity-45 cursor-pointer"
                      >
                        <RefreshCw className="h-3 w-3" />
                        <span>목록 새로고침</span>
                      </button>
                    )}
                    {referenceStorageDir && onClearReferenceStorageDir && (
                      <button
                        type="button"
                        disabled={storageBusy}
                        onClick={() => {
                          onClearReferenceStorageDir();
                          onFeedback('서명 보고서 기본 저장 폴더 지정을 해제했습니다.');
                        }}
                        className="rounded border border-rose-400/35 bg-rose-500/12 px-2 py-0.5 text-[10.5px] text-rose-200 hover:bg-rose-500/25 cursor-pointer"
                      >
                        지정 해제
                      </button>
                    )}
                  </div>
                </div>

                <div className="rounded border border-purple-400/15 bg-[#090713] px-2.5 py-1.5 font-mono text-[10.5px] break-all">
                  {referenceStorageDir ? (
                    <span className="text-emerald-200">
                      {referenceStorageDir}
                    </span>
                  ) : (
                    <span className="text-slate-500">경로 미지정</span>
                  )}
                </div>

                <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
                  <label className="flex items-center justify-between gap-2 rounded border border-purple-400/20 bg-[#0e0a1d] px-2.5 py-1.5 text-[11px]">
                    <span className="text-slate-300">서명 보고서 형식</span>
                    <select
                      aria-label="서명 보고서 기본 저장 형식"
                      value={referenceReportFormat}
                      onChange={(e) =>
                        onChangeReferenceReportFormat?.(
                          e.target.value as ReferenceDocumentFormat
                        )
                      }
                      className="rounded border border-purple-400/30 bg-[#17122e] px-2 py-0.5 font-mono text-[11px] text-purple-100"
                    >
                      <option value="md">.md (Markdown)</option>
                      <option value="txt">.txt (TXT)</option>
                    </select>
                  </label>

                  <label className="flex items-center justify-between gap-2 rounded border border-purple-400/20 bg-[#0e0a1d] px-2.5 py-1.5 text-[11px]">
                    <span className="shrink-0 text-slate-300">
                      기본 보고서 프로젝트
                    </span>
                    <select
                      aria-label="기본 서명 보고서 저장 프로젝트"
                      value={defaultReportProjectId ?? ''}
                      onChange={(e) =>
                        onChangeDefaultReportProject?.(e.target.value || null)
                      }
                      disabled={hydratedProjects.length === 0}
                      className="min-w-0 max-w-[170px] rounded border border-purple-400/30 bg-[#17122e] px-2 py-0.5 text-[11px] text-purple-100 disabled:opacity-45"
                    >
                      {hydratedProjects.length === 0 ? (
                        <option value="">등록된 프로젝트 없음</option>
                      ) : (
                        hydratedProjects.map((proj) => (
                          <option key={proj.id} value={proj.id}>
                            {proj.name}
                          </option>
                        ))
                      )}
                    </select>
                  </label>
                </div>
              </div>
            )}
          </div>
        </div>
      )}

      {/* SUB-TAB 2: 프로젝트 관리 */}
      {subTab === 'projects' && (
        <div className="grid grid-cols-1 gap-3 lg:grid-cols-12 min-w-0">
          {/* Left Column: Project List & Quick Add */}
          <div className="space-y-2.5 lg:col-span-4 min-w-0">
            <div className="flex items-center justify-between gap-2 rounded-lg border border-purple-400/25 bg-[#120d24] px-2.5 py-2">
              <span className="text-xs font-semibold text-purple-100">
                등록 프로젝트 ({hydratedProjects.length})
              </span>
              <button
                type="button"
                onClick={() => {
                  setIsAddingProject((prev) => !prev);
                  setLocalError(null);
                }}
                className="inline-flex items-center gap-1 rounded-md border border-purple-400/55 bg-purple-600/75 px-2 py-1 text-[10.5px] font-semibold text-white hover:bg-purple-500 cursor-pointer"
              >
                <FolderPlus className="h-3 w-3" />
                <span>{isAddingProject ? '닫기' : '프로젝트 추가'}</span>
              </button>
            </div>

            {isAddingProject && (
              <form
                onSubmit={(e) => void handleCreateProject(e)}
                className="space-y-2 rounded-xl border border-purple-400/35 bg-[#140f2a] p-2.5"
              >
                <div className="text-[11px] font-semibold text-purple-200">
                  새 프로젝트 등록
                </div>
                <input
                  type="text"
                  required
                  value={newProjName}
                  onChange={(e) => setNewProjName(e.target.value)}
                  placeholder="프로젝트 이름 (필수)"
                  className="w-full rounded-md border border-purple-400/30 bg-[#0c0918] px-2.5 py-1.5 text-xs text-white placeholder:text-slate-500 focus:border-purple-400 focus:outline-none"
                />
                <textarea
                  rows={2}
                  value={newProjSummary}
                  onChange={(e) => setNewProjSummary(e.target.value)}
                  placeholder="간략한 프로젝트 설명 (선택)"
                  className="w-full rounded-md border border-purple-400/30 bg-[#0c0918] p-2 text-xs text-white placeholder:text-slate-500 focus:border-purple-400 focus:outline-none"
                />

                <div className="space-y-1.5 rounded-lg border border-purple-400/20 bg-[#0e0a1d] p-2">
                  <div className="flex items-center justify-between gap-1 text-[10px]">
                    <span className="font-semibold text-cyan-200">
                      D드라이브 원본
                    </span>
                    <button
                      type="button"
                      disabled={storageBusy}
                      onClick={async () => {
                        const p = await pickDirectoryHonest(
                          '새 프로젝트 D드라이브 원본 보관소 선택'
                        );
                        if (p) setNewProjDriveD(p);
                      }}
                      className="rounded border border-cyan-400/45 bg-cyan-600/20 px-1.5 py-0.5 text-[10px] text-cyan-100 hover:bg-cyan-500/30 cursor-pointer"
                    >
                      {newProjDriveD ? '변경' : '지정'}
                    </button>
                  </div>
                  <div className="truncate font-mono text-[10px] text-slate-400">
                    {newProjDriveD ?? '경로 미지정'}
                  </div>

                  <div className="flex items-center justify-between gap-1 pt-1 text-[10px] border-t border-purple-400/15">
                    <span className="font-semibold text-fuchsia-200">
                      G드라이브 백업
                    </span>
                    <button
                      type="button"
                      disabled={storageBusy}
                      onClick={async () => {
                        const p = await pickDirectoryHonest(
                          '새 프로젝트 G드라이브 백업 보관소 선택'
                        );
                        if (p) setNewProjDriveG(p);
                      }}
                      className="rounded border border-fuchsia-400/45 bg-fuchsia-600/20 px-1.5 py-0.5 text-[10px] text-fuchsia-100 hover:bg-fuchsia-500/30 cursor-pointer"
                    >
                      {newProjDriveG ? '변경' : '지정'}
                    </button>
                  </div>
                  <div className="truncate font-mono text-[10px] text-slate-400">
                    {newProjDriveG ?? '경로 미지정'}
                  </div>
                </div>

                <div className="flex items-center justify-end gap-1.5">
                  <button
                    type="button"
                    onClick={() => {
                      setIsAddingProject(false);
                      setNewProjName('');
                      setNewProjSummary('');
                      setNewProjDriveD(null);
                      setNewProjDriveG(null);
                    }}
                    className="rounded-md border border-slate-500/40 px-2.5 py-1 text-[11px] text-slate-300 hover:text-white cursor-pointer"
                  >
                    취소
                  </button>
                  <button
                    type="submit"
                    disabled={!newProjName.trim()}
                    className="inline-flex items-center gap-1 rounded-md border border-purple-400 bg-purple-600/85 px-3 py-1 text-[11px] font-semibold text-white hover:bg-purple-500 disabled:opacity-40 cursor-pointer"
                  >
                    <Plus className="h-3 w-3" />
                    <span>등록 저장</span>
                  </button>
                </div>
              </form>
            )}

            <div className="cc-scroll max-h-[420px] space-y-1.5 pr-0.5">
              {hydratedProjects.length === 0 ? (
                <div className="rounded-lg border border-dashed border-purple-400/20 bg-[#100c20] p-4 text-center text-[11px] text-slate-400">
                  등록된 프로젝트가 없습니다.
                  <br />
                  상단 <strong>프로젝트 추가</strong> 버튼으로 등록하세요.
                </div>
              ) : (
                hydratedProjects.map((proj) => {
                  const active = proj.id === selectedProjectId;
                  const planCount = proj.linkedWorkPlanIds?.length ?? 0;
                  const hasD = Boolean(proj.storagePaths?.driveD);
                  const hasG = Boolean(proj.storagePaths?.driveG);

                  return (
                    <button
                      key={proj.id}
                      type="button"
                      onClick={() => {
                        setSelectedProjectId(proj.id);
                        setSelectedDocId(null);
                        setEditingDocId(null);
                        setViewingPlanId(null);
                        setShowNewPlanForm(false);
                        setLocalError(null);
                      }}
                      className={`w-full rounded-lg border p-2 text-left transition-colors cursor-pointer ${
                        active
                          ? 'border-purple-400 bg-purple-500/20'
                          : 'border-purple-400/20 bg-[#120d24] hover:border-purple-400/45'
                      }`}
                    >
                      <div className="flex items-center justify-between gap-1.5 min-w-0">
                        <span className="truncate text-xs font-semibold text-white">
                          {proj.name}
                        </span>
                        <div className="flex shrink-0 items-center gap-1">
                          <span
                            title={
                              hasD
                                ? `D드라이브 지정됨: ${proj.storagePaths?.driveD}`
                                : 'D드라이브 미지정'
                            }
                            className={`rounded border px-1 py-0.2 font-mono text-[9px] font-semibold ${
                              hasD
                                ? 'border-cyan-400/45 bg-cyan-500/15 text-cyan-200'
                                : 'border-slate-600/40 bg-slate-800/40 text-slate-500'
                            }`}
                          >
                            D
                          </span>
                          <span
                            title={
                              hasG
                                ? `G드라이브 지정됨: ${proj.storagePaths?.driveG}`
                                : 'G드라이브 미지정'
                            }
                            className={`rounded border px-1 py-0.2 font-mono text-[9px] font-semibold ${
                              hasG
                                ? 'border-fuchsia-400/45 bg-fuchsia-500/15 text-fuchsia-200'
                                : 'border-slate-600/40 bg-slate-800/40 text-slate-500'
                            }`}
                          >
                            G
                          </span>
                        </div>
                      </div>
                      <div className="mt-1 flex items-center gap-2 text-[10px] text-slate-400">
                        <span>계획서 {planCount}건</span>
                        <span>·</span>
                        <span>자료 {proj.documents.length}건</span>
                      </div>
                    </button>
                  );
                })
              )}
            </div>
          </div>

          {/* Right Column: Selected Project Structured Management */}
          <div className="space-y-3 lg:col-span-8 min-w-0">
            {!selectedProject ? (
              <div className="rounded-xl border border-dashed border-purple-400/20 bg-[#100c20] p-6 text-center text-xs text-slate-400">
                왼쪽 목록에서 프로젝트를 선택하거나 새 프로젝트를 추가하세요.
              </div>
            ) : (
              <>
                {/* 1. 프로젝트 이름 및 기본 정보 */}
                <form
                  onSubmit={(e) => void handleSaveSelectedProjectInfo(e)}
                  className="rounded-xl border border-purple-400/25 bg-[#120d24] p-3 space-y-2 min-w-0"
                >
                  <div className="flex flex-wrap items-center justify-between gap-2 border-b border-purple-400/15 pb-1.5">
                    <div className="flex min-w-0 items-center gap-2">
                      <h4 className="text-xs font-bold text-purple-100">
                        프로젝트 이름 및 기본 정보
                      </h4>
                      <span className="truncate rounded border border-purple-400/25 bg-[#0d091a] px-1.5 py-0.2 font-mono text-[9.5px] text-slate-400">
                        ID: {selectedProject.id}
                      </span>
                    </div>
                    <button
                      type="button"
                      onClick={() => {
                        onDeleteReferenceProject(selectedProject.id);
                        onFeedback(
                          `프로젝트 [${selectedProject.name}]를 삭제했습니다.`
                        );
                      }}
                      className="inline-flex items-center gap-1 rounded border border-rose-500/35 bg-rose-500/10 px-2 py-0.5 text-[10px] text-rose-200 hover:bg-rose-500/25 cursor-pointer"
                    >
                      <Trash2 className="h-3 w-3" />
                      <span>프로젝트 삭제</span>
                    </button>
                  </div>

                  <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
                    <label className="block space-y-1">
                      <span className="text-[10.5px] text-slate-400">
                        프로젝트 이름
                      </span>
                      <input
                        type="text"
                        required
                        value={editProjName}
                        onChange={(e) => setEditProjName(e.target.value)}
                        className="w-full rounded-md border border-purple-400/30 bg-[#0c0918] px-2.5 py-1.5 text-xs font-semibold text-white focus:border-purple-400 focus:outline-none"
                      />
                    </label>
                    <label className="block space-y-1">
                      <span className="text-[10.5px] text-slate-400">
                        프로젝트 설명
                      </span>
                      <input
                        type="text"
                        value={editProjSummary}
                        onChange={(e) => setEditProjSummary(e.target.value)}
                        placeholder="간략한 프로젝트 요약"
                        className="w-full rounded-md border border-purple-400/30 bg-[#0c0918] px-2.5 py-1.5 text-xs text-slate-100 placeholder:text-slate-500 focus:border-purple-400 focus:outline-none"
                      />
                    </label>
                  </div>

                  <div className="flex items-center justify-between gap-2 pt-0.5">
                    <span className="text-[10.5px] text-slate-400">
                      {isProjectInfoDirty
                        ? '변경 사항이 있습니다.'
                        : `최근 수정: ${formatDateTimeCompact(selectedProject.updatedAt)}`}
                    </span>
                    <button
                      type="submit"
                      disabled={!isProjectInfoDirty || !editProjName.trim()}
                      className="inline-flex items-center gap-1 rounded-md border border-purple-400 bg-purple-600/85 px-3 py-1 text-[11px] font-semibold text-white hover:bg-purple-500 disabled:opacity-40 cursor-pointer"
                    >
                      <Save className="h-3 w-3" />
                      <span>기본 정보 저장</span>
                    </button>
                  </div>
                </form>

                {/* 2. 프로젝트 보관소 지정 (D원본 · G백업 독립 지정) */}
                <div className="rounded-xl border border-purple-400/25 bg-[#120d24] p-3 space-y-2.5 min-w-0">
                  <div className="flex flex-wrap items-center justify-between gap-2 border-b border-purple-400/15 pb-1.5">
                    <div className="flex items-center gap-1.5">
                      <HardDrive className="h-3.5 w-3.5 text-cyan-300" />
                      <h4 className="text-xs font-bold text-purple-100">
                        프로젝트 보관소 지정
                      </h4>
                    </div>
                    <button
                      type="button"
                      disabled={
                        storageBusy ||
                        !isProjectStorageDirty ||
                        (Boolean(editProjDriveD || editProjDriveG) &&
                          !isDesktopStorageAvailable)
                      }
                      onClick={() => void handleSaveSelectedProjectStorage()}
                      className="inline-flex items-center gap-1 rounded-md border border-purple-400 bg-purple-600/85 px-2.5 py-1 text-[10.5px] font-semibold text-white hover:bg-purple-500 disabled:opacity-35 cursor-pointer"
                    >
                      <Save className="h-3 w-3" />
                      <span>보관소 경로 저장</span>
                    </button>
                  </div>

                  <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
                    {/* Project D-Drive Primary */}
                    <div className="rounded-lg border border-cyan-400/25 bg-[#0e0a1d] p-2 space-y-1.5 min-w-0">
                      <div className="flex items-center justify-between gap-1">
                        <span className="text-[11px] font-semibold text-cyan-200">
                          D드라이브 프로젝트 원본 보관소
                        </span>
                      </div>
                      <div className="rounded border border-purple-400/15 bg-[#090713] px-2 py-1 font-mono text-[10.5px] break-all">
                        {editProjDriveD ? (
                          <span className="text-emerald-200">
                            {editProjDriveD}
                          </span>
                        ) : (
                          <span className="text-slate-500">경로 미지정</span>
                        )}
                      </div>
                      <div className="flex items-center justify-end gap-1">
                        <button
                          type="button"
                          disabled={storageBusy}
                          onClick={async () => {
                            const p = await pickDirectoryHonest(
                              `[${selectedProject.name}] D드라이브 프로젝트 원본 보관소 선택`
                            );
                            if (p) setEditProjDriveD(p);
                          }}
                          className="inline-flex items-center gap-1 rounded border border-cyan-400/45 bg-cyan-600/20 px-2 py-0.5 text-[10px] font-semibold text-cyan-100 hover:bg-cyan-500/30 disabled:opacity-45 cursor-pointer"
                        >
                          <FolderOpen className="h-3 w-3" />
                          <span>{editProjDriveD ? '변경' : '지정'}</span>
                        </button>
                        {editProjDriveD && (
                          <button
                            type="button"
                            disabled={storageBusy}
                            onClick={() => setEditProjDriveD(null)}
                            className="rounded border border-rose-400/35 bg-rose-500/10 px-1.5 py-0.5 text-[10px] text-rose-200 hover:bg-rose-500/25 cursor-pointer"
                          >
                            해제
                          </button>
                        )}
                      </div>
                    </div>

                    {/* Project G-Drive Backup */}
                    <div className="rounded-lg border border-fuchsia-400/25 bg-[#0e0a1d] p-2 space-y-1.5 min-w-0">
                      <div className="flex items-center justify-between gap-1">
                        <span className="text-[11px] font-semibold text-fuchsia-200">
                          G드라이브 프로젝트 백업 보관소
                        </span>
                      </div>
                      <div className="rounded border border-purple-400/15 bg-[#090713] px-2 py-1 font-mono text-[10.5px] break-all">
                        {editProjDriveG ? (
                          <span className="text-emerald-200">
                            {editProjDriveG}
                          </span>
                        ) : (
                          <span className="text-slate-500">경로 미지정</span>
                        )}
                      </div>
                      <div className="flex items-center justify-end gap-1">
                        <button
                          type="button"
                          disabled={storageBusy}
                          onClick={async () => {
                            const p = await pickDirectoryHonest(
                              `[${selectedProject.name}] G드라이브 프로젝트 백업 보관소 선택`
                            );
                            if (p) setEditProjDriveG(p);
                          }}
                          className="inline-flex items-center gap-1 rounded border border-fuchsia-400/45 bg-fuchsia-600/20 px-2 py-0.5 text-[10px] font-semibold text-fuchsia-100 hover:bg-fuchsia-500/30 disabled:opacity-45 cursor-pointer"
                        >
                          <FolderOpen className="h-3 w-3" />
                          <span>{editProjDriveG ? '변경' : '지정'}</span>
                        </button>
                        {editProjDriveG && (
                          <button
                            type="button"
                            disabled={storageBusy}
                            onClick={() => setEditProjDriveG(null)}
                            className="rounded border border-rose-400/35 bg-rose-500/10 px-1.5 py-0.5 text-[10px] text-rose-200 hover:bg-rose-500/25 cursor-pointer"
                          >
                            해제
                          </button>
                        )}
                      </div>
                    </div>
                  </div>
                </div>

                {/* 3. 계획서 (기존 작업 계획서와 중복 없이 단일 원본 연결·등록·열람) */}
                <div className="rounded-xl border border-purple-400/25 bg-[#120d24] p-3 space-y-2.5 min-w-0">
                  <div className="flex flex-wrap items-center justify-between gap-2 border-b border-purple-400/15 pb-1.5">
                    <div className="flex items-center gap-1.5">
                      <ClipboardList className="h-3.5 w-3.5 text-cyan-300" />
                      <h4 className="text-xs font-bold text-purple-100">
                        연결된 계획서 ({linkedPlans.length})
                      </h4>
                    </div>
                    {onCreateAndLinkWorkPlan && (
                      <button
                        type="button"
                        onClick={() => setShowNewPlanForm((prev) => !prev)}
                        className="inline-flex items-center gap-1 rounded border border-purple-400/45 bg-purple-600/30 px-2 py-0.5 text-[10.5px] font-semibold text-purple-100 hover:bg-purple-500/40 cursor-pointer"
                      >
                        <Plus className="h-3 w-3" />
                        <span>
                          {showNewPlanForm ? '등록 닫기' : '새 계획서 등록·연결'}
                        </span>
                      </button>
                    )}
                  </div>

                  {/* Link an existing WorkPlanRecord without duplication */}
                  <div className="flex flex-wrap items-center gap-1.5">
                    <select
                      aria-label="기존 작업 계획서 연결 선택"
                      value={linkPlanSelectId}
                      onChange={(e) => setLinkPlanSelectId(e.target.value)}
                      disabled={unlinkedPlans.length === 0}
                      className="min-w-0 flex-1 rounded-md border border-purple-400/30 bg-[#0c0918] px-2.5 py-1.5 text-[11px] text-purple-100 disabled:opacity-45"
                    >
                      <option value="">
                        {unlinkedPlans.length === 0
                          ? '연결 가능한 기존 작업 계획서 없음'
                          : '기존 작업 계획서를 선택해 연결...'}
                      </option>
                      {unlinkedPlans.map((plan) => (
                        <option key={plan.id} value={plan.id}>
                          [{getWorkPlanStatusMeta(plan.status).label}] {plan.title}
                        </option>
                      ))}
                    </select>
                    <button
                      type="button"
                      disabled={!linkPlanSelectId || !onLinkWorkPlanToProject}
                      onClick={() => void handleLinkExistingPlan()}
                      className="inline-flex shrink-0 items-center gap-1 rounded-md border border-cyan-400/50 bg-cyan-600/25 px-2.5 py-1.5 text-[11px] font-semibold text-cyan-100 hover:bg-cyan-500/35 disabled:opacity-40 cursor-pointer"
                    >
                      <Link2 className="h-3.5 w-3.5" />
                      <span>연결</span>
                    </button>
                  </div>

                  {/* Create new plan in shared store.workPlans and link to this project */}
                  {showNewPlanForm && onCreateAndLinkWorkPlan && (
                    <form
                      onSubmit={(e) => void handleCreateAndLinkPlanSubmit(e)}
                      className="space-y-2 rounded-lg border border-purple-400/30 bg-[#0e0a1d] p-2.5"
                    >
                      <div className="text-[10.5px] font-semibold text-purple-200">
                        새 작업 계획서 등록 (작업 계획서 목록과 자동 연동)
                      </div>
                      <input
                        type="text"
                        required
                        value={newPlanTitle}
                        onChange={(e) => setNewPlanTitle(e.target.value)}
                        placeholder="계획서 제목"
                        className="w-full rounded border border-purple-400/30 bg-[#090713] px-2.5 py-1.5 text-xs text-white placeholder:text-slate-500 focus:border-purple-400 focus:outline-none"
                      />
                      <textarea
                        rows={4}
                        value={newPlanContent}
                        onChange={(e) => setNewPlanContent(e.target.value)}
                        placeholder="계획서 본문을 자유롭게 입력하세요..."
                        className="cc-scroll w-full rounded border border-purple-400/30 bg-[#090713] p-2 text-xs leading-relaxed text-slate-100 placeholder:text-slate-500 focus:border-purple-400 focus:outline-none"
                      />
                      <div className="flex justify-end gap-1.5">
                        <button
                          type="button"
                          onClick={() => {
                            setShowNewPlanForm(false);
                            setNewPlanTitle('');
                            setNewPlanContent('');
                          }}
                          className="rounded border border-slate-500/40 px-2 py-1 text-[10.5px] text-slate-300 hover:text-white cursor-pointer"
                        >
                          취소
                        </button>
                        <button
                          type="submit"
                          disabled={!newPlanTitle.trim()}
                          className="inline-flex items-center gap-1 rounded border border-purple-400 bg-purple-600/85 px-2.5 py-1 text-[10.5px] font-semibold text-white hover:bg-purple-500 disabled:opacity-40 cursor-pointer"
                        >
                          <Save className="h-3 w-3" />
                          <span>등록 및 연결</span>
                        </button>
                      </div>
                    </form>
                  )}

                  {/* Linked Plans List & Inline Reader */}
                  <div className="cc-scroll max-h-[220px] space-y-1.5 pr-0.5">
                    {linkedPlans.length === 0 ? (
                      <div className="rounded-lg border border-dashed border-purple-400/20 bg-[#0e0a1d] p-3 text-center text-[11px] text-slate-400">
                        이 프로젝트에 연결된 계획서가 없습니다.
                      </div>
                    ) : (
                      linkedPlans.map((plan) => {
                        const meta = getWorkPlanStatusMeta(plan.status);
                        const isViewing = viewingPlanId === plan.id;

                        return (
                          <div
                            key={plan.id}
                            className="rounded-lg border border-purple-400/20 bg-[#0e0a1d] p-2"
                          >
                            <div className="flex flex-wrap items-center justify-between gap-1.5">
                              <button
                                type="button"
                                onClick={() =>
                                  setViewingPlanId((curr) =>
                                    curr === plan.id ? null : plan.id
                                  )
                                }
                                className="flex min-w-0 flex-1 items-center gap-1.5 text-left cursor-pointer"
                              >
                                <ClipboardList className="h-3.5 w-3.5 shrink-0 text-cyan-300" />
                                <span className="truncate text-xs font-semibold text-purple-100">
                                  {plan.title}
                                </span>
                                <span
                                  className={`shrink-0 rounded border px-1.5 py-0.2 text-[9px] font-semibold ${meta.badge}`}
                                >
                                  {meta.label}
                                </span>
                              </button>

                              <div className="flex shrink-0 items-center gap-1">
                                <button
                                  type="button"
                                  onClick={() =>
                                    setViewingPlanId((curr) =>
                                      curr === plan.id ? null : plan.id
                                    )
                                  }
                                  className="rounded border border-purple-400/30 px-1.5 py-0.5 text-[10px] text-purple-200 hover:bg-purple-500/20 cursor-pointer"
                                >
                                  {isViewing ? '접기' : '열람'}
                                </button>
                                {onOpenWorkPlanModal && (
                                  <button
                                    type="button"
                                    onClick={() => onOpenWorkPlanModal(plan.id)}
                                    title="작업 계획서 큰 창에서 열람·편집"
                                    className="inline-flex items-center gap-0.5 rounded border border-cyan-400/40 bg-cyan-600/15 px-1.5 py-0.5 text-[10px] text-cyan-200 hover:bg-cyan-500/25 cursor-pointer"
                                  >
                                    <ExternalLink className="h-2.5 w-2.5" />
                                    <span>큰 창</span>
                                  </button>
                                )}
                                {onUnlinkWorkPlanFromProject && (
                                  <button
                                    type="button"
                                    onClick={() => {
                                      void onUnlinkWorkPlanFromProject(
                                        selectedProject.id,
                                        plan.id
                                      );
                                      if (viewingPlanId === plan.id) {
                                        setViewingPlanId(null);
                                      }
                                      onFeedback(
                                        '프로젝트에서 계획서 연결을 해제했습니다.'
                                      );
                                    }}
                                    title="프로젝트 연결 해제 (계획서 원본은 유지)"
                                    className="inline-flex items-center gap-0.5 rounded border border-rose-400/35 px-1.5 py-0.5 text-[10px] text-rose-200 hover:bg-rose-500/20 cursor-pointer"
                                  >
                                    <Unlink className="h-2.5 w-2.5" />
                                    <span>해제</span>
                                  </button>
                                )}
                              </div>
                            </div>

                            {isViewing && (
                              <div className="cc-scroll mt-2 max-h-44 overflow-y-auto whitespace-pre-wrap break-words rounded border border-purple-400/20 bg-[#090713] p-2.5 text-[11px] leading-relaxed text-slate-200">
                                {plan.content.trim()
                                  ? plan.content
                                  : '(작성된 본문 내용이 없습니다.)'}
                              </div>
                            )}
                          </div>
                        );
                      })
                    )}
                  </div>
                </div>

                {/* 4. 추가 기록 영역 (향후 확장 공간 — 세부 기능 미구현) */}
                <div className="rounded-xl border border-dashed border-purple-400/30 bg-[#100c20]/90 p-3 space-y-1.5 min-w-0">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="flex items-center gap-1.5">
                      <NotebookPen className="h-3.5 w-3.5 text-purple-300" />
                      <h4 className="text-xs font-bold text-purple-100">
                        추가 기록 영역
                      </h4>
                    </div>
                    <span className="rounded border border-purple-400/30 bg-purple-500/12 px-1.5 py-0.5 text-[9.5px] font-medium text-purple-200">
                      확장 예정 공간
                    </span>
                  </div>
                  <p className="text-[11px] leading-relaxed text-slate-400">
                    향후 이 프로젝트의 작업 일지 및 기타 프로젝트 기록을 추가·연결하기
                    위한 전용 확장 영역입니다.
                  </p>
                  <div className="grid grid-cols-1 gap-1.5 pt-1 sm:grid-cols-2">
                    <div className="rounded-lg border border-purple-400/15 bg-[#0c0918] px-2.5 py-2 text-[10.5px] text-slate-400">
                      작업 일지 연동 슬롯 (
                      {selectedProject.additionalRecords?.workLogIds.length ?? 0}건)
                    </div>
                    <div className="rounded-lg border border-purple-400/15 bg-[#0c0918] px-2.5 py-2 text-[10.5px] text-slate-400">
                      기타 프로젝트 기록 슬롯 (
                      {selectedProject.additionalRecords?.extraItems.length ?? 0}건)
                    </div>
                  </div>
                </div>

                {/* 5. 기존 프로젝트 자료 인덱스 (.md · .txt) 유지 */}
                <div className="rounded-xl border border-purple-400/20 bg-[#100c20] min-w-0">
                  <button
                    type="button"
                    onClick={() => setShowDocsIndex((prev) => !prev)}
                    className="flex w-full items-center justify-between gap-2 px-3 py-2 text-left text-[11px] font-semibold text-purple-200 hover:text-white cursor-pointer"
                  >
                    <span className="flex items-center gap-1.5">
                      <FileText className="h-3.5 w-3.5 text-purple-300" />
                      <span>
                        프로젝트 자료 인덱스 ({selectedProject.documents.length}건 ·
                        Markdown/TXT)
                      </span>
                    </span>
                    {showDocsIndex ? (
                      <ChevronUp className="h-3.5 w-3.5 text-slate-400" />
                    ) : (
                      <ChevronDown className="h-3.5 w-3.5 text-slate-400" />
                    )}
                  </button>

                  {showDocsIndex && (
                    <div className="space-y-2.5 border-t border-purple-400/15 p-3">
                      <form
                        onSubmit={(e) => void handleSaveDocument(e)}
                        className="space-y-2 rounded-lg border border-purple-400/20 bg-[#0e0a1d] p-2.5"
                      >
                        <div className="flex items-center justify-between text-[10.5px] font-semibold text-purple-200">
                          <span>
                            {editingDocId ? '자료 수정' : '새 자료 등록'}
                          </span>
                          {editingDocId && (
                            <button
                              type="button"
                              onClick={() => {
                                setEditingDocId(null);
                                setDocTitleDraft('');
                                setDocContentDraft('');
                              }}
                              className="text-[10px] text-slate-400 hover:text-white cursor-pointer"
                            >
                              취소
                            </button>
                          )}
                        </div>

                        <div className="flex gap-2">
                          <input
                            type="text"
                            required
                            value={docTitleDraft}
                            onChange={(e) => setDocTitleDraft(e.target.value)}
                            placeholder="자료 제목"
                            className="min-w-0 flex-1 rounded border border-purple-400/30 bg-[#090713] px-2.5 py-1 text-xs text-white placeholder:text-slate-500 focus:border-purple-400 focus:outline-none"
                          />
                          <select
                            aria-label="문서 형식 선택"
                            value={docFormatDraft}
                            onChange={(e) =>
                              setDocFormatDraft(
                                e.target.value as ReferenceDocumentFormat
                              )
                            }
                            className="rounded border border-purple-400/30 bg-[#090713] px-2 py-1 font-mono text-xs text-purple-100"
                          >
                            <option value="md">.md</option>
                            <option value="txt">.txt</option>
                          </select>
                        </div>

                        <textarea
                          rows={4}
                          value={docContentDraft}
                          onChange={(e) => setDocContentDraft(e.target.value)}
                          placeholder="자료 본문 (Markdown 또는 일반 텍스트)"
                          className="cc-scroll w-full rounded border border-purple-400/30 bg-[#090713] p-2 font-mono text-[11px] leading-relaxed text-slate-100 placeholder:text-slate-500 focus:border-purple-400 focus:outline-none"
                        />

                        <div className="flex justify-end">
                          <button
                            type="submit"
                            disabled={!docTitleDraft.trim()}
                            className="inline-flex items-center gap-1 rounded border border-purple-400/60 bg-purple-600/80 px-2.5 py-1 text-[10.5px] font-semibold text-white hover:bg-purple-500 disabled:opacity-40 cursor-pointer"
                          >
                            <Save className="h-3 w-3" />
                            <span>
                              {editingDocId ? '자료 수정 저장' : '자료 등록'}
                            </span>
                          </button>
                        </div>
                      </form>

                      <div className="cc-scroll max-h-56 space-y-1.5">
                        {selectedProject.documents.length === 0 ? (
                          <div className="rounded border border-dashed border-purple-400/20 bg-[#0e0a1d] p-3 text-center text-[11px] text-slate-400">
                            등록된 자료 문서가 없습니다.
                          </div>
                        ) : (
                          selectedProject.documents.map((doc) => {
                            const isViewing = doc.id === selectedDoc?.id;
                            const isLoadingBody = loadingDiskDocId === doc.id;
                            const displayBody =
                              doc.content || loadedDiskContents[doc.id] || '';
                            return (
                              <div
                                key={doc.id}
                                className="rounded-lg border border-purple-400/20 bg-[#0e0a1d] p-2 text-xs"
                              >
                                <div className="flex items-center justify-between gap-2">
                                  <button
                                    type="button"
                                    onClick={() =>
                                      void handleToggleViewDocument(
                                        selectedProject.id,
                                        doc
                                      )
                                    }
                                    className="flex min-w-0 flex-1 items-center gap-1.5 text-left cursor-pointer"
                                  >
                                    <FileText className="h-3.5 w-3.5 shrink-0 text-purple-300" />
                                    <span className="truncate font-semibold text-purple-100">
                                      {doc.title}
                                    </span>
                                    <span className="shrink-0 rounded border border-purple-400/30 bg-purple-500/15 px-1 py-0.2 font-mono text-[9.5px] text-purple-200">
                                      .{doc.format}
                                    </span>
                                  </button>
                                  <div className="flex shrink-0 items-center gap-1">
                                    <button
                                      type="button"
                                      onClick={() =>
                                        void handleEditDocument(
                                          selectedProject.id,
                                          doc
                                        )
                                      }
                                      className="rounded border border-purple-400/30 px-1.5 py-0.5 text-[10px] text-purple-200 hover:bg-purple-500/20 cursor-pointer"
                                    >
                                      편집
                                    </button>
                                    <button
                                      type="button"
                                      onClick={() => {
                                        onDeleteReferenceDocument(
                                          selectedProject.id,
                                          doc.id
                                        );
                                        if (selectedDocId === doc.id) {
                                          setSelectedDocId(null);
                                        }
                                        onFeedback('자료를 삭제했습니다.');
                                      }}
                                      aria-label="자료 삭제"
                                      className="rounded border border-rose-500/35 p-1 text-rose-200 hover:bg-rose-500/20 cursor-pointer"
                                    >
                                      <Trash2 className="h-3 w-3" />
                                    </button>
                                  </div>
                                </div>

                                {isViewing && (
                                  <pre className="cc-scroll mt-2 max-h-44 overflow-y-auto whitespace-pre-wrap break-words rounded border border-purple-400/20 bg-[#090713] p-2 font-mono text-[10.5px] leading-relaxed text-slate-200">
                                    {isLoadingBody
                                      ? '로컬 파일 내용을 불러오는 중...'
                                      : displayBody || '(내용 없음)'}
                                  </pre>
                                )}
                              </div>
                            );
                          })
                        )}
                      </div>
                    </div>
                  )}
                </div>
              </>
            )}
          </div>
        </div>
      )}
    </section>
  );
});
