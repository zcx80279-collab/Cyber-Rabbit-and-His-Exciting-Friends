const fs = require('node:fs');
const path = require('node:path');

const TARGET_CONFIG_FILENAME = 'local-backup-target.json';
const MAX_BACKUP_BYTES = 256 * 1024 * 1024; // 256 MiB safety cap

function extractFileName(targetPath) {
  const raw = String(targetPath || '').trim();
  if (!raw) return '';
  if (/^[a-zA-Z]:[\\/]/.test(raw) || raw.startsWith('\\\\') || raw.includes('\\')) {
    return path.win32.basename(raw);
  }
  return path.basename(raw);
}

function normalizePathForCompare(targetPath) {
  const resolved = path.resolve(String(targetPath || ''));
  return process.platform === 'win32' ? resolved.toLowerCase() : resolved;
}

function sanitizeJsonFileName(rawName, fallback = 'cyberrabbit-os-backup.json') {
  const base = extractFileName(String(rawName || ''))
    .replace(/[<>:"/\\|?*\x00-\x1f]/g, '_')
    .trim();
  const safe = base || fallback;
  return /\.json$/i.test(safe) ? safe : `${safe}.json`;
}

function stripUtf8Bom(text) {
  if (typeof text !== 'string') return '';
  return text.charCodeAt(0) === 0xfeff ? text.slice(1) : text;
}

function validateJsonBackupContent(content) {
  const chunks = Array.isArray(content) ? content : null;
  if (!chunks && typeof content !== 'string') {
    return { ok: false, errorCode: 'INVALID_CONTENT', error: '저장할 백업 데이터 형식이 올바르지 않아요.' };
  }
  if (chunks) {
    if (chunks.length === 0 || chunks.some((c) => typeof c !== 'string')) {
      return { ok: false, errorCode: 'INVALID_CONTENT', error: '저장할 백업 청크 형식이 올바르지 않아요.' };
    }
    const byteLength = chunks.reduce((sum, c) => sum + Buffer.byteLength(c, 'utf8'), 0);
    if (byteLength === 0) {
      return { ok: false, errorCode: 'INVALID_CONTENT', error: '저장할 백업 데이터가 비어 있어요.' };
    }
    return { ok: true, byteLength };
  }
  const byteLength = Buffer.byteLength(content, 'utf8');
  if (byteLength === 0 || !content.trim()) {
    return { ok: false, errorCode: 'INVALID_CONTENT', error: '저장할 백업 데이터가 비어 있어요.' };
  }
  try {
    const parsed = JSON.parse(stripUtf8Bom(content));
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
      return {
        ok: false,
        errorCode: 'INVALID_CONTENT',
        error: '백업 JSON 최상위 구조가 올바른 객체가 아니에요.',
      };
    }
  } catch {
    return {
      ok: false,
      errorCode: 'INVALID_CONTENT',
      error: '손상된 JSON 데이터여서 기존 백업 파일 보호를 위해 저장을 중단했어요.',
    };
  }
  return { ok: true, byteLength };
}

function mapFsErrorToCode(err) {
  const code = String(err?.code || '').toUpperCase();
  if (code === 'ENOENT' || code === 'ENOTDIR') return 'FILE_NOT_FOUND';
  if (code === 'EACCES' || code === 'EPERM' || code === 'EROFS') return 'PERMISSION_REVOKED';
  return 'IO_ERROR';
}

function mapFsErrorToMessage(err, actionLabel) {
  const rawCode = String(err?.code || '').toUpperCase();
  if (rawCode === 'ENOSPC') {
    return '디스크 저장 공간이 부족해 백업 파일을 저장할 수 없어요. 저장 공간을 확보한 뒤 다시 시도해 주세요.';
  }
  if (rawCode === 'EBUSY' || rawCode === 'EMFILE' || rawCode === 'ENFILE') {
    return '다른 프로그램이 백업 파일을 사용 중이어서 접근할 수 없어요. 파일을 닫은 뒤 다시 시도해 주세요.';
  }
  const code = mapFsErrorToCode(err);
  if (code === 'FILE_NOT_FOUND') {
    return '지정한 백업 파일을 찾을 수 없어요. 파일이 이동·삭제되었거나 드라이브 연결이 해제되었는지 확인한 뒤 다시 지정해 주세요.';
  }
  if (code === 'PERMISSION_REVOKED') {
    return '백업 파일 또는 폴더에 쓰기 권한이 없어요. 읽기 전용 속성을 해제하거나 다른 위치를 지정해 주세요.';
  }
  return `${actionLabel} 중 파일 시스템 오류가 발생했어요: ${err?.message || String(err)}`;
}

function writeFileAtomicallySameDir(targetPath, content, fsModule = fs, encoding = 'utf8') {
  const dir = path.dirname(targetPath);
  fsModule.mkdirSync(dir, { recursive: true });
  const baseName = extractFileName(targetPath) || 'backup.json';
  const tempPath = path.join(
    dir,
    `.${baseName}.${process.pid}.${Date.now()}.${Math.random().toString(36).slice(2, 8)}.tmp`
  );
  const chunks = Array.isArray(content) ? content : [content];
  const buffers = chunks.map((chunk) =>
    Buffer.isBuffer(chunk) ? chunk : Buffer.from(String(chunk), encoding)
  );
  const totalBytes = buffers.reduce((sum, buf) => sum + buf.byteLength, 0);

  try {
    if (
      typeof fsModule.openSync === 'function' &&
      typeof fsModule.closeSync === 'function'
    ) {
      const fd = fsModule.openSync(tempPath, 'wx');
      try {
        for (const dataBuffer of buffers) {
          if (typeof fsModule.writeSync === 'function') {
            let offset = 0;
            while (offset < dataBuffer.byteLength) {
              const written = fsModule.writeSync(
                fd,
                dataBuffer,
                offset,
                dataBuffer.byteLength - offset
              );
              if (!written || written <= 0) {
                throw new Error('임시 백업 파일에 전체 데이터를 기록하지 못했어요.');
              }
              offset += written;
            }
          } else {
            fsModule.writeFileSync(fd, dataBuffer);
          }
        }

        if (typeof fsModule.fsyncSync === 'function') {
          try {
            fsModule.fsyncSync(fd);
          } catch (fsyncErr) {
            // Some Windows cloud-sync folders (e.g. OneDrive), exFAT, or virtual/network drives reject fsync on file handles.
            const fsyncCode = String(fsyncErr?.code || '').toUpperCase();
            if (fsyncCode !== 'EINVAL' && fsyncCode !== 'EPERM' && fsyncCode !== 'ENOTSUP') {
              throw fsyncErr;
            }
          }
        }
      } finally {
        fsModule.closeSync(fd);
      }
    } else {
      fsModule.writeFileSync(tempPath, Buffer.concat(buffers), encoding);
    }

    if (typeof fsModule.statSync === 'function') {
      const tempStat = fsModule.statSync(tempPath);
      if (tempStat.size !== totalBytes) {
        throw new Error('임시 백업 파일 크기 검증에 실패해 기존 파일을 보호했어요.');
      }
    }

    try {
      fsModule.renameSync(tempPath, targetPath);
    } catch (renameErr) {
      const code = String(renameErr?.code || '').toUpperCase();
      if (code === 'EPERM' || code === 'EACCES' || code === 'EBUSY' || code === 'EXDEV') {
        // Fallback if Windows antivirus/cloud-sync briefly locks the destination during rename
        fsModule.copyFileSync(tempPath, targetPath);
      } else {
        throw renameErr;
      }
    }

    if (typeof fsModule.statSync === 'function') {
      const finalStat = fsModule.statSync(targetPath);
      if (
        !finalStat ||
        (typeof finalStat.isFile === 'function' && !finalStat.isFile()) ||
        finalStat.size !== totalBytes ||
        (totalBytes > 0 && finalStat.size === 0)
      ) {
        throw new Error('지정한 경로에 실제 백업 파일이 생성되지 않아 저장을 완료할 수 없어요.');
      }
    }
  } finally {
    try {
      if (fsModule.existsSync(tempPath)) {
        fsModule.rmSync(tempPath, { force: true });
      }
    } catch {}
  }
}

function createTargetStore(userDataDir, fsModule = fs) {
  const privateDir = path.join(userDataDir, 'private');
  const configPath = path.join(privateDir, TARGET_CONFIG_FILENAME);

  return {
    privateDir,
    configPath,
    read() {
      try {
        if (!fsModule.existsSync(configPath)) return null;
        const raw = stripUtf8Bom(fsModule.readFileSync(configPath, 'utf8'));
        const parsed = JSON.parse(raw);
        if (!parsed || typeof parsed !== 'object' || typeof parsed.filePath !== 'string') {
          return null;
        }
        const trimmedPath = parsed.filePath.trim();
        if (!trimmedPath) return null;
        return {
          filePath: trimmedPath,
          fileName:
            typeof parsed.fileName === 'string' && parsed.fileName.trim()
              ? parsed.fileName.trim()
              : extractFileName(trimmedPath),
          updatedAt:
            typeof parsed.updatedAt === 'string' && parsed.updatedAt.trim()
              ? parsed.updatedAt.trim()
              : undefined,
        };
      } catch {
        return null;
      }
    },
    write(record) {
      const normalized = {
        filePath: String(record.filePath),
        fileName: String(record.fileName || extractFileName(record.filePath)),
        updatedAt: String(record.updatedAt || new Date().toISOString()),
      };
      writeFileAtomicallySameDir(
        configPath,
        JSON.stringify(normalized) + '\n',
        fsModule,
        'utf8'
      );
      return normalized;
    },
    clear() {
      try {
        fsModule.rmSync(configPath, { force: true });
      } catch {}
    },
  };
}

/** 바탕화면 알림창에 백업 결과를 올린다. (알림창이 없으면 아무 일도 하지 않는다) */
function postFeed(level, title, body) {
  try { globalThis.__cyberRabbitFeedPost?.({ level, source: '백업', title, body: body || '' }); } catch {}
}

function createDesktopLocalBackup({
  app,
  dialog,
  ipcMain,
  getWindow,
  isAuthorized,
  fs: fsModule = fs,
}) {
  if (!app || typeof app.getPath !== 'function') {
    throw new Error('createDesktopLocalBackup requires Electron app with getPath().');
  }
  if (!dialog || !ipcMain) {
    throw new Error('createDesktopLocalBackup requires Electron dialog and ipcMain.');
  }

  const userDataDir = app.getPath('userData');
  const store = createTargetStore(userDataDir, fsModule);
  let writeChain = Promise.resolve();

  function enqueueWrite(task) {
    const next = writeChain.then(task, task);
    writeChain = next.catch(() => {});
    return next;
  }

  function getActiveWindow() {
    try {
      const win = getWindow?.();
      if (!win) return undefined;
      if (typeof win.isDestroyed === 'function' && win.isDestroyed()) return undefined;
      return win;
    } catch {
      return undefined;
    }
  }

  function resolveRealIfPossible(targetPath) {
    if (typeof fsModule.realpathSync !== 'function') return targetPath;
    try {
      return fsModule.realpathSync(targetPath);
    } catch {
      try {
        const parent = path.dirname(targetPath);
        if (parent && parent !== targetPath) {
          return path.join(fsModule.realpathSync(parent), path.basename(targetPath));
        }
      } catch {}
      return targetPath;
    }
  }

  function isInsidePrivateDir(candidatePath) {
    const resolvedPrivate = normalizePathForCompare(resolveRealIfPossible(store.privateDir));
    const resolvedCandidate = normalizePathForCompare(resolveRealIfPossible(candidatePath));
    return (
      resolvedCandidate === resolvedPrivate ||
      resolvedCandidate.startsWith(resolvedPrivate + path.sep)
    );
  }

  function getDefaultDialogDir(existingTarget) {
    if (existingTarget?.filePath) {
      const parentDir = path.dirname(existingTarget.filePath);
      try {
        if (fsModule.existsSync(parentDir)) return parentDir;
      } catch {}
    }
    try {
      const docs = app.getPath('documents');
      if (docs && fsModule.existsSync(docs)) return docs;
    } catch {}
    return userDataDir;
  }

  function inspectTargetAccess(target) {
    if (!target || !target.filePath) {
      return { configured: false, accessible: false };
    }
    const baseInfo = {
      configured: true,
      fileName: target.fileName || extractFileName(target.filePath),
      filePath: target.filePath,
      updatedAt: target.updatedAt,
    };

    try {
      const stat = fsModule.statSync(target.filePath);
      if (stat.isDirectory()) {
        return {
          ...baseInfo,
          accessible: false,
          errorCode: 'FILE_NOT_FOUND',
          error: '지정한 경로가 올바른 백업 파일이 아니에요. 파일을 다시 지정해 주세요.',
        };
      }
      try {
        fsModule.accessSync(target.filePath, fsModule.constants.R_OK | fsModule.constants.W_OK);
      } catch (accessErr) {
        const accessCode = String(accessErr?.code || '').toUpperCase();
        if (
          accessCode === 'EACCES' ||
          accessCode === 'EPERM' ||
          accessCode === 'EROFS' ||
          !fsModule.existsSync(target.filePath)
        ) {
          throw accessErr;
        }
      }
      return {
        ...baseInfo,
        accessible: true,
      };
    } catch (err) {
      return {
        ...baseInfo,
        accessible: false,
        errorCode: mapFsErrorToCode(err),
        error: mapFsErrorToMessage(err, '백업 파일 확인'),
      };
    }
  }

  async function showSaveDialog(options) {
    const win = getActiveWindow();
    return win ? dialog.showSaveDialog(win, options) : dialog.showSaveDialog(options);
  }

  async function showOpenDialog(options) {
    const win = getActiveWindow();
    return win ? dialog.showOpenDialog(win, options) : dialog.showOpenDialog(options);
  }

  function verifyAuthorized(event) {
    if (typeof isAuthorized !== 'function') return true;
    try {
      return Boolean(isAuthorized(event));
    } catch {
      return false;
    }
  }

  async function getAutoSaveTarget() {
    const target = store.read();
    return inspectTargetAccess(target);
  }

  async function selectAutoSaveTarget(payload = {}) {
    const safePayload = payload && typeof payload === 'object' ? payload : {};
    const mode = safePayload.mode === 'open' ? 'open' : 'create';
    const safeDefaultName = sanitizeJsonFileName(
      safePayload.defaultFileName,
      'cyberrabbit-os-backup.json'
    );
    const existing = store.read();
    const defaultDir = getDefaultDialogDir(existing);

    const dialogResult =
      mode === 'open'
        ? await showOpenDialog({
            title: '자동 저장할 기존 JSON 백업 파일 선택',
            defaultPath: defaultDir,
            properties: ['openFile'],
            filters: [{ name: 'JSON 백업 파일', extensions: ['json'] }],
          })
        : await showSaveDialog({
            title: '자동 저장 JSON 백업 파일 지정',
            defaultPath: path.join(defaultDir, safeDefaultName),
            filters: [{ name: 'JSON 백업 파일', extensions: ['json'] }],
          });

    const chosenPath =
      mode === 'open'
        ? Array.isArray(dialogResult?.filePaths)
          ? dialogResult.filePaths[0]
          : ''
        : dialogResult?.filePath || '';

    if (dialogResult?.canceled || !chosenPath) {
      return {
        canceled: true,
        configured: false,
        accessible: false,
      };
    }

    const resolvedPath = String(chosenPath).trim();
    if (!resolvedPath || !path.isAbsolute(resolvedPath)) {
      return {
        canceled: false,
        configured: false,
        accessible: false,
        error: '올바른 파일 경로를 선택해 주세요.',
      };
    }

    if (isInsidePrivateDir(resolvedPath)) {
      return {
        canceled: false,
        configured: false,
        accessible: false,
        error: '앱 내부 보안 저장소 폴더 안에는 백업 파일을 지정할 수 없어요. 다른 폴더를 선택해 주세요.',
      };
    }

    try {
      const parentDir = path.dirname(resolvedPath);
      fsModule.mkdirSync(parentDir, { recursive: true });
      try {
        fsModule.accessSync(parentDir, fsModule.constants.W_OK);
      } catch {
        // Google Drive(G:\) 등 가상 드라이브에서는 accessSync(W_OK)가 오탐할 수 있으므로
        // 실제 쓰기 가능 여부만 존재 확인으로 완화
        if (!fsModule.existsSync(parentDir)) {
          throw new Error('지정한 폴더가 존재하지 않습니다.');
        }
      }

      if (mode === 'open') {
        const stat = fsModule.statSync(resolvedPath);
        if (stat.isDirectory()) {
          return {
            canceled: false,
            configured: false,
            accessible: false,
            error: '선택한 항목이 파일이 아니에요.',
          };
        }
      } else if (fsModule.existsSync(resolvedPath)) {
        const stat = fsModule.statSync(resolvedPath);
        if (stat.isDirectory()) {
          return {
            canceled: false,
            configured: false,
            accessible: false,
            error: '선택한 경로가 폴더이거나 일반 파일이 아니에요.',
          };
        }
      } else if (
        typeof fsModule.openSync === 'function' &&
        typeof fsModule.closeSync === 'function' &&
        typeof fsModule.rmSync === 'function'
      ) {
        const probePath = path.join(
          parentDir,
          `.cyberrabbit-probe.${process.pid}.${Date.now()}.${Math.random().toString(36).slice(2, 8)}.tmp`
        );
        try {
          const probeFd = fsModule.openSync(probePath, 'wx');
          fsModule.closeSync(probeFd);
        } finally {
          try {
            if (fsModule.existsSync(probePath)) {
              fsModule.rmSync(probePath, { force: true });
            }
          } catch {}
        }
      }
    } catch (err) {
      return {
        canceled: false,
        configured: false,
        accessible: false,
        error: mapFsErrorToMessage(err, '백업 파일 경로 확인'),
      };
    }

    const savedAt = new Date().toISOString();
    const fileName = extractFileName(resolvedPath);
    store.write({
      filePath: resolvedPath,
      fileName,
      updatedAt: savedAt,
    });

    return {
      canceled: false,
      configured: true,
      accessible: true,
      fileName,
      filePath: resolvedPath,
      updatedAt: savedAt,
    };
  }

  async function writeAutoSave(payload) {
    const validated = validateJsonBackupContent(payload?.content);
    if (!validated.ok) {
      return {
        ok: false,
        accessLost: false,
        errorCode: validated.errorCode,
        error: validated.error,
      };
    }
    const { byteLength } = validated;

    const requireExisting = payload.requireExisting !== false;

    return enqueueWrite(async () => {
      const target = store.read();
      if (!target || !target.filePath) {
        return {
          ok: false,
          accessLost: true,
          errorCode: 'NOT_CONFIGURED',
          error: '지정된 자동 저장 파일이 없어요.',
        };
      }

      const fileName = target.fileName || extractFileName(target.filePath);
      if (isInsidePrivateDir(target.filePath)) {
        return {
          ok: false,
          accessLost: true,
          fileName,
          filePath: target.filePath,
          errorCode: 'PERMISSION_REVOKED',
          error: '보안 저장소 내부에는 자동 저장 파일을 쓸 수 없어요. 다른 위치를 지정해 주세요.',
        };
      }

      if (requireExisting && !fsModule.existsSync(target.filePath)) {
        return {
          ok: false,
          accessLost: true,
          fileName,
          filePath: target.filePath,
          errorCode: 'FILE_NOT_FOUND',
          error: '지정한 백업 파일이 이동·삭제되어 자동 저장을 중단했어요. 파일을 다시 지정해 주세요.',
        };
      }

      try {
        if (fsModule.existsSync(target.filePath)) {
          const stat = fsModule.statSync(target.filePath);
          if (stat.isDirectory()) {
            return {
              ok: false,
              accessLost: true,
              fileName,
              filePath: target.filePath,
              errorCode: 'FILE_NOT_FOUND',
              error: '지정한 백업 경로가 파일이 아니어서 저장할 수 없어요.',
            };
          }
          try {
            fsModule.accessSync(target.filePath, fsModule.constants.W_OK);
          } catch (accessErr) {
            if (!fsModule.existsSync(target.filePath)) {
              throw accessErr;
            }
          }
        }

        writeFileAtomicallySameDir(target.filePath, payload.content, fsModule, 'utf8');
        if (!fsModule.existsSync(target.filePath)) {
          return {
            ok: false,
            accessLost: true,
            fileName,
            filePath: target.filePath,
            errorCode: 'IO_ERROR',
            error: '지정한 경로에 실제 백업 파일이 생성되지 않았어요. 저장 위치와 권한을 확인해 주세요.',
          };
        }
        if (typeof fsModule.statSync === 'function') {
          const verifiedStat = fsModule.statSync(target.filePath);
          if (!verifiedStat.isFile() || verifiedStat.size !== byteLength || verifiedStat.size === 0) {
            return {
              ok: false,
              accessLost: true,
              fileName,
              filePath: target.filePath,
              errorCode: 'IO_ERROR',
              error: '백업 파일 크기 검증에 실패했어요. 지정한 경로와 디스크 상태를 확인해 주세요.',
            };
          }
        }
        const savedAt = new Date().toISOString();
        store.write({
          filePath: target.filePath,
          fileName,
          updatedAt: savedAt,
        });

        return {
          ok: true,
          bytesWritten: byteLength,
          fileName,
          filePath: target.filePath,
          savedAt,
        };
      } catch (err) {
        return {
          ok: false,
          accessLost: true,
          fileName,
          filePath: target.filePath,
          errorCode: mapFsErrorToCode(err),
          error: mapFsErrorToMessage(err, '자동 백업 저장'),
        };
      }
    });
  }

  async function clearAutoSaveTarget() {
    await enqueueWrite(async () => {
      store.clear();
    });
    return { ok: true };
  }

  async function manualBackupSave(payload) {
    const validated = validateJsonBackupContent(payload?.content);
    if (!validated.ok) {
      return { ok: false, canceled: false, error: validated.error };
    }
    const { byteLength } = validated;

    const safeDefaultName = sanitizeJsonFileName(
      payload?.defaultFileName,
      'cyberrabbit-os-backup.json'
    );
    const defaultDir = getDefaultDialogDir(store.read());
    const dialogResult = await showSaveDialog({
      title: '수동 백업 JSON 파일 저장',
      defaultPath: path.join(defaultDir, safeDefaultName),
      filters: [{ name: 'JSON 백업 파일', extensions: ['json'] }],
    });

    if (dialogResult?.canceled || !dialogResult?.filePath) {
      return { ok: true, canceled: true };
    }

    const chosenPath = String(dialogResult.filePath).trim();
    if (!chosenPath || !path.isAbsolute(chosenPath)) {
      return { ok: false, error: '유효하지 않은 저장 경로예요.' };
    }
    if (isInsidePrivateDir(chosenPath)) {
      return {
        ok: false,
        error: '앱 내부 보안 저장소 폴더 안에는 수동 백업을 저장할 수 없어요.',
      };
    }

    try {
      writeFileAtomicallySameDir(chosenPath, payload.content, fsModule, 'utf8');
      return {
        ok: true,
        canceled: false,
        fileName: extractFileName(chosenPath),
        filePath: chosenPath,
        bytesWritten: byteLength,
        savedAt: new Date().toISOString(),
      };
    } catch (err) {
      return {
        ok: false,
        canceled: false,
        error: mapFsErrorToMessage(err, '수동 백업 저장'),
      };
    }
  }

  async function openRestoreFile() {
    const defaultDir = getDefaultDialogDir(store.read());
    const dialogResult = await showOpenDialog({
      title: '복원할 JSON 백업 파일 선택',
      defaultPath: defaultDir,
      properties: ['openFile'],
      filters: [{ name: 'JSON 백업 파일', extensions: ['json'] }],
    });

    const chosenPath = Array.isArray(dialogResult?.filePaths) ? dialogResult.filePaths[0] : '';
    if (dialogResult?.canceled || !chosenPath) {
      return { ok: true, canceled: true };
    }

    const resolvedPath = String(chosenPath).trim();
    if (!resolvedPath || !path.isAbsolute(resolvedPath)) {
      return { ok: false, canceled: false, error: '유효하지 않은 파일 경로예요.' };
    }

    try {
      const stat = fsModule.statSync(resolvedPath);
      if (!stat.isFile()) {
        return { ok: false, canceled: false, error: '선택한 항목이 파일이 아니에요.' };
      }
      if (stat.size > MAX_BACKUP_BYTES) {
        return {
          ok: false,
          canceled: false,
          error: '백업 파일 크기가 허용 한도(256MB)를 초과했어요.',
        };
      }
      const rawContent = fsModule.readFileSync(resolvedPath, 'utf8');
      const content = stripUtf8Bom(rawContent);
      const byteLength =
        content.length === rawContent.length ? stat.size : Buffer.byteLength(content, 'utf8');
      return {
        ok: true,
        canceled: false,
        fileName: extractFileName(resolvedPath),
        filePath: resolvedPath,
        byteLength,
        content,
      };
    } catch (err) {
      return {
        ok: false,
        canceled: false,
        error: mapFsErrorToMessage(err, '백업 파일 읽기'),
      };
    }
  }

  ipcMain.handle('magicrabbit-backup-get-auto-target', async (event) => {
    if (!verifyAuthorized(event)) {
      return { ok: false, error: '요청한 창을 확인할 수 없어요.' };
    }
    try {
      return { ok: true, value: await getAutoSaveTarget() };
    } catch (err) {
      return { ok: false, error: err?.message || '자동 저장 파일 상태를 확인하지 못했어요.' };
    }
  });

  ipcMain.handle('magicrabbit-backup-select-auto-target', async (event, payload) => {
    if (!verifyAuthorized(event)) {
      return { ok: false, error: '요청한 창을 확인할 수 없어요.' };
    }
    try {
      return { ok: true, value: await selectAutoSaveTarget(payload) };
    } catch (err) {
      return { ok: false, error: err?.message || '자동 저장 파일 지정 중 오류가 발생했어요.' };
    }
  });

  ipcMain.handle('magicrabbit-backup-write-auto', async (event, payload) => {
    if (!verifyAuthorized(event)) {
      return { ok: false, error: '요청한 창을 확인할 수 없어요.' };
    }
    try {
      const value = await writeAutoSave(payload);
      postFeed(value?.ok === false ? 'error' : 'success', value?.ok === false ? '자동 백업에 실패했어요' : '자동 백업을 저장했어요', value?.ok === false ? value?.error : value?.fileName);
      return { ok: true, value };
    } catch (err) {
      postFeed('error', '자동 백업에 실패했어요', err?.message);
      return { ok: false, error: err?.message || '자동 백업 저장 중 오류가 발생했어요.' };
    }
  });

  ipcMain.handle('magicrabbit-backup-clear-auto-target', async (event) => {
    if (!verifyAuthorized(event)) {
      return { ok: false, error: '요청한 창을 확인할 수 없어요.' };
    }
    try {
      return { ok: true, value: await clearAutoSaveTarget() };
    } catch (err) {
      return { ok: false, error: err?.message || '자동 저장 연결을 해제하지 못했어요.' };
    }
  });

  ipcMain.handle('magicrabbit-backup-manual-save', async (event, payload) => {
    if (!verifyAuthorized(event)) {
      return { ok: false, error: '요청한 창을 확인할 수 없어요.' };
    }
    try {
      const value = await manualBackupSave(payload);
      if (!value?.canceled) {
        postFeed(value?.ok === false ? 'error' : 'success', value?.ok === false ? '수동 백업에 실패했어요' : '수동 백업을 저장했어요', value?.ok === false ? value?.error : value?.fileName);
      }
      return { ok: true, value };
    } catch (err) {
      postFeed('error', '수동 백업에 실패했어요', err?.message);
      return { ok: false, error: err?.message || '수동 백업 저장 중 오류가 발생했어요.' };
    }
  });

  ipcMain.handle('magicrabbit-backup-open-restore-file', async (event) => {
    if (!verifyAuthorized(event)) {
      return { ok: false, error: '요청한 창을 확인할 수 없어요.' };
    }
    try {
      return { ok: true, value: await openRestoreFile() };
    } catch (err) {
      return { ok: false, error: err?.message || '백업 파일을 열지 못했어요.' };
    }
  });

  const registeredChannels = [
    'magicrabbit-backup-get-auto-target',
    'magicrabbit-backup-select-auto-target',
    'magicrabbit-backup-write-auto',
    'magicrabbit-backup-clear-auto-target',
    'magicrabbit-backup-manual-save',
    'magicrabbit-backup-open-restore-file',
  ];

  function dispose() {
    if (typeof ipcMain.removeHandler === 'function') {
      for (const ch of registeredChannels) {
        try {
          ipcMain.removeHandler(ch);
        } catch {}
      }
    }
  }

  return {
    getAutoSaveTarget,
    selectAutoSaveTarget,
    writeAutoSave,
    clearAutoSaveTarget,
    manualBackupSave,
    openRestoreFile,
    dispose,
  };
}

module.exports = {
  createDesktopLocalBackup,
  createTargetStore,
  writeFileAtomicallySameDir,
  extractFileName,
  sanitizeJsonFileName,
  validateJsonBackupContent,
  stripUtf8Bom,
};
