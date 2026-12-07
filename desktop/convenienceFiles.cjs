const fs = require('node:fs');
const path = require('node:path');
const { randomBytes } = require('node:crypto');

const INVALID_NAME_REGEX = /[<>:"/\\|?*\x00-\x1f]/;

function sanitizeSingleEntryName(rawName) {
  if (typeof rawName !== 'string') return null;
  const trimmed = rawName.trim();
  if (!trimmed || trimmed === '.' || trimmed === '..') return null;
  if (INVALID_NAME_REGEX.test(trimmed)) return null;
  return trimmed;
}

function isInsideOrEqualPath(candidatePath, targetDir) {
  const resolvedCandidate = path.resolve(candidatePath);
  const resolvedTarget = path.resolve(targetDir);
  if (process.platform === 'win32') {
    const a = resolvedCandidate.toLowerCase();
    const b = resolvedTarget.toLowerCase();
    return a === b || a.startsWith(b + path.sep);
  }
  return resolvedCandidate === resolvedTarget || resolvedCandidate.startsWith(resolvedTarget + path.sep);
}

function isPrivateCredentialPath(app, candidatePath) {
  if (!app || typeof app.getPath !== 'function') return false;
  try {
    const userData = app.getPath('userData');
    if (!userData) return false;
    const privateDir = path.join(userData, 'private');
    return isInsideOrEqualPath(candidatePath, privateDir);
  } catch {
    return false;
  }
}

function resolveDirectoryWithSegments(app, rootDir, pathSegments = []) {
  if (typeof rootDir !== 'string' || !rootDir.trim()) {
    throw new Error('유효한 폴더 경로가 아니에요.');
  }
  const resolvedRoot = path.resolve(rootDir.trim());
  if (isPrivateCredentialPath(app, resolvedRoot)) {
    throw new Error('앱 보안 저장소 폴더에는 접근할 수 없어요.');
  }

  const segments = Array.isArray(pathSegments) ? pathSegments : [];
  let current = resolvedRoot;
  for (const rawSeg of segments) {
    const seg = sanitizeSingleEntryName(rawSeg);
    if (!seg) {
      throw new Error('유효하지 않은 하위 폴더 경로가 포함되어 있어요.');
    }
    current = path.join(current, seg);
  }

  const resolvedCurrent = path.resolve(current);
  if (!isInsideOrEqualPath(resolvedCurrent, resolvedRoot)) {
    throw new Error('허용된 폴더 범위를 벗어난 경로예요.');
  }
  if (isPrivateCredentialPath(app, resolvedCurrent)) {
    throw new Error('앱 보안 저장소 폴더에는 접근할 수 없어요.');
  }
  if (!fs.existsSync(resolvedCurrent) || !fs.statSync(resolvedCurrent).isDirectory()) {
    throw new Error('선택한 폴더를 찾을 수 없어요.');
  }
  return resolvedCurrent;
}

function createDesktopConvenienceFiles({ app, dialog, ipcMain, getWindow, isAuthorized }) {
  const wrap = (handler) => async (event, payload) => {
    if (!isAuthorized(event)) {
      return { ok: false, error: '요청한 창을 확인할 수 없어요.' };
    }
    try {
      const value = await handler(payload || {});
      return { ok: true, value };
    } catch (err) {
      return {
        ok: false,
        code: err && typeof err.code === 'string' ? err.code : undefined,
        error: err?.message || '파일 작업을 완료하지 못했어요.',
      };
    }
  };

  ipcMain.handle(
    'magicrabbit-fs-pick-directory',
    wrap(async (payload) => {
      const win = typeof getWindow === 'function' ? getWindow() : undefined;
      const dialogOpts = {
        title: typeof payload.title === 'string' && payload.title.trim() ? payload.title.trim() : '폴더 선택',
        properties: ['openDirectory', 'createDirectory'],
      };
      if (typeof payload.defaultPath === 'string' && payload.defaultPath.trim()) {
        const resolvedDefault = path.resolve(payload.defaultPath.trim());
        if (fs.existsSync(resolvedDefault)) {
          dialogOpts.defaultPath = resolvedDefault;
        }
      }
      const picked = win
        ? await dialog.showOpenDialog(win, dialogOpts)
        : await dialog.showOpenDialog(dialogOpts);
      if (picked.canceled || !Array.isArray(picked.filePaths) || !picked.filePaths[0]) {
        return { canceled: true };
      }
      const dirPath = path.resolve(picked.filePaths[0]);
      if (isPrivateCredentialPath(app, dirPath)) {
        throw new Error('앱 보안 저장소 폴더는 선택할 수 없어요.');
      }
      if (!fs.existsSync(dirPath) || !fs.statSync(dirPath).isDirectory()) {
        throw new Error('유효한 폴더를 선택해 주세요.');
      }
      return {
        canceled: false,
        dirPath,
        name: path.basename(dirPath) || dirPath,
      };
    })
  );

  ipcMain.handle(
    'magicrabbit-fs-list-directory',
    wrap(async (payload) => {
      const targetDir = resolveDirectoryWithSegments(app, payload.rootDir, payload.pathSegments);
      const dirents = await fs.promises.readdir(targetDir, { withFileTypes: true });
      const entries = [];
      for (const d of dirents) {
        if (!d || typeof d.name !== 'string') continue;
        if (d.name.startsWith('.magicrabbit-tmp-')) continue;
        const fullPath = path.join(targetDir, d.name);
        let size = 0;
        let modifiedAt = '';
        let isDirectory = d.isDirectory();
        try {
          const st = await fs.promises.stat(fullPath);
          isDirectory = st.isDirectory();
          size = isDirectory ? 0 : st.size;
          modifiedAt = st.mtime ? st.mtime.toISOString() : '';
        } catch {
          // Keep entry even if individual stat fails
        }
        entries.push({
          name: d.name,
          kind: isDirectory ? 'folder' : 'file',
          size,
          modifiedAt,
          fullPath,
        });
      }
      return { dirPath: targetDir, entries };
    })
  );

  ipcMain.handle(
    'magicrabbit-fs-create-directory',
    wrap(async (payload) => {
      const parentDir = resolveDirectoryWithSegments(app, payload.rootDir, payload.pathSegments);
      const safeName = sanitizeSingleEntryName(payload.folderName);
      if (!safeName) {
        throw new Error('폴더 이름에 사용할 수 없는 문자가 포함되어 있어요.');
      }
      const targetPath = path.join(parentDir, safeName);
      if (fs.existsSync(targetPath)) {
        throw new Error('같은 이름의 폴더 또는 파일이 이미 존재해요.');
      }
      await fs.promises.mkdir(targetPath, { recursive: false });
      return { dirPath: targetPath, name: safeName };
    })
  );

  ipcMain.handle(
    'magicrabbit-fs-rename-entry',
    wrap(async (payload) => {
      const parentDir = resolveDirectoryWithSegments(app, payload.rootDir, payload.pathSegments);
      const oldName = sanitizeSingleEntryName(payload.oldName);
      const newName = sanitizeSingleEntryName(payload.newName);
      if (!oldName || !newName) {
        throw new Error('이름에 사용할 수 없는 문자가 포함되어 있어요.');
      }
      const oldPath = path.join(parentDir, oldName);
      const newPath = path.join(parentDir, newName);
      if (!fs.existsSync(oldPath)) {
        throw new Error('원본 항목을 찾을 수 없어요.');
      }
      if (oldName !== newName && fs.existsSync(newPath)) {
        throw new Error('같은 이름의 항목이 이미 존재해요.');
      }
      if (oldName !== newName) {
        await fs.promises.rename(oldPath, newPath);
      }
      return { fullPath: newPath, name: newName };
    })
  );

  ipcMain.handle(
    'magicrabbit-fs-delete-entry',
    wrap(async (payload) => {
      const parentDir = resolveDirectoryWithSegments(app, payload.rootDir, payload.pathSegments);
      const safeName = sanitizeSingleEntryName(payload.entryName);
      if (!safeName) {
        throw new Error('삭제할 항목 이름이 올바르지 않아요.');
      }
      const targetPath = path.join(parentDir, safeName);
      if (!fs.existsSync(targetPath)) {
        throw new Error('삭제할 항목을 찾을 수 없어요.');
      }
      await fs.promises.rm(targetPath, { recursive: Boolean(payload.isFolder), force: false });
      return { deleted: true };
    })
  );

  ipcMain.handle(
    'magicrabbit-fs-write-files',
    wrap(async (payload) => {
      const targetDir = resolveDirectoryWithSegments(app, payload.destDirPath, payload.pathSegments);
      const files = Array.isArray(payload.files) ? payload.files : [];
      let count = 0;
      for (const item of files) {
        const safeName = sanitizeSingleEntryName(item?.name);
        if (!safeName) {
          throw new Error('저장할 파일 이름이 올바르지 않아요.');
        }
        const destPath = path.join(targetDir, safeName);
        const tempPath = path.join(targetDir, `.magicrabbit-tmp-${Date.now()}-${randomBytes(4).toString('hex')}`);
        const buf = Buffer.from(typeof item.dataBase64 === 'string' ? item.dataBase64 : '', 'base64');
        try {
          await fs.promises.writeFile(tempPath, buf);
          await fs.promises.rename(tempPath, destPath);
          count++;
        } catch (err) {
          await fs.promises.rm(tempPath, { force: true }).catch(() => {});
          throw err;
        }
      }
      return { count, dirPath: targetDir };
    })
  );

  ipcMain.handle(
    'magicrabbit-fs-read-file',
    wrap(async (payload) => {
      let targetPath = '';
      if (typeof payload.rootDir === 'string' && payload.rootDir.trim()) {
        const parentDir = resolveDirectoryWithSegments(app, payload.rootDir, payload.pathSegments);
        const safeName = sanitizeSingleEntryName(payload.fileName);
        if (!safeName) throw new Error('파일 이름이 올바르지 않아요.');
        targetPath = path.join(parentDir, safeName);
      } else if (typeof payload.filePath === 'string' && payload.filePath.trim()) {
        targetPath = path.resolve(payload.filePath.trim());
        if (isPrivateCredentialPath(app, targetPath)) {
          throw new Error('앱 보안 저장소 파일에는 접근할 수 없어요.');
        }
      } else {
        throw new Error('읽을 파일 경로가 지정되지 않았어요.');
      }

      const st = await fs.promises.stat(targetPath);
      if (!st.isFile()) {
        throw new Error('선택한 경로가 파일이 아니에요.');
      }
      const buf = await fs.promises.readFile(targetPath);
      return {
        fileName: path.basename(targetPath),
        filePath: targetPath,
        size: st.size,
        dataBase64: buf.toString('base64'),
      };
    })
  );

  ipcMain.handle(
    'magicrabbit-fs-check-conflict',
    wrap(async (payload) => {
      const targetDir = resolveDirectoryWithSegments(app, payload.destDirPath, payload.pathSegments);
      const safeName = sanitizeSingleEntryName(payload.fileName);
      if (!safeName) {
        throw new Error('파일 이름에 사용할 수 없는 문자가 포함되어 있어요.');
      }
      const destFilePath = path.join(targetDir, safeName);
      let exists = false;
      let isDirectory = false;
      try {
        const st = await fs.promises.stat(destFilePath);
        exists = true;
        isDirectory = st.isDirectory();
      } catch {
        exists = false;
      }
      return {
        exists,
        isDirectory,
        destDirPath: targetDir,
        destFilePath,
        dirName: path.basename(targetDir) || targetDir,
      };
    })
  );

  ipcMain.handle(
    'magicrabbit-fs-move-file',
    wrap(async (payload) => {
      const targetDir = resolveDirectoryWithSegments(app, payload.destDirPath, payload.destPathSegments);
      const safeName = sanitizeSingleEntryName(payload.fileName);
      if (!safeName) {
        throw new Error('이동할 파일 이름에 사용할 수 없는 문자가 포함되어 있어요.');
      }
      const destFilePath = path.join(targetDir, safeName);

      let sourcePath = '';
      if (typeof payload.sourceRootDir === 'string' && payload.sourceRootDir.trim() && typeof payload.sourceFileName === 'string') {
        const srcDir = resolveDirectoryWithSegments(app, payload.sourceRootDir, payload.sourcePathSegments);
        const safeSrcName = sanitizeSingleEntryName(payload.sourceFileName);
        if (!safeSrcName) {
          throw new Error('원본 파일 이름이 올바르지 않아요.');
        }
        sourcePath = path.join(srcDir, safeSrcName);
      } else if (typeof payload.sourceFilePath === 'string' && payload.sourceFilePath.trim()) {
        sourcePath = path.resolve(payload.sourceFilePath.trim());
        if (isPrivateCredentialPath(app, sourcePath)) {
          throw new Error('앱 보안 저장소 파일은 이동할 수 없어요.');
        }
      }

      if (sourcePath) {
        const normalizedSrc = process.platform === 'win32' ? sourcePath.toLowerCase() : sourcePath;
        const normalizedDst = process.platform === 'win32' ? destFilePath.toLowerCase() : destFilePath;
        if (normalizedSrc === normalizedDst) {
          throw new Error('이미 같은 폴더에 있는 파일이에요.');
        }
        if (!fs.existsSync(sourcePath)) {
          throw new Error('이동할 원본 파일을 찾을 수 없어요.');
        }
        const srcStat = await fs.promises.stat(sourcePath);
        if (!srcStat.isFile()) {
          throw new Error('폴더가 아닌 파일만 이동할 수 있어요.');
        }
      }

      if (fs.existsSync(destFilePath)) {
        const destStat = await fs.promises.stat(destFilePath);
        if (destStat.isDirectory()) {
          throw new Error('대상 폴더에 같은 이름의 하위 폴더가 있어 이동할 수 없어요.');
        }
        if (payload.overwrite !== true) {
          const conflictError = new Error('대상 폴더에 같은 이름의 파일이 이미 존재해요.');
          conflictError.code = 'EEXIST';
          throw conflictError;
        }
      }

      const tempDest = path.join(targetDir, `.magicrabbit-tmp-${Date.now()}-${randomBytes(4).toString('hex')}`);

      if (sourcePath) {
        const srcStat = await fs.promises.stat(sourcePath);
        if (!fs.existsSync(destFilePath)) {
          try {
            await fs.promises.rename(sourcePath, destFilePath);
            const finalStat = await fs.promises.stat(destFilePath);
            return {
              destDirPath: targetDir,
              destFilePath,
              dirName: path.basename(targetDir) || targetDir,
              size: finalStat.size,
              modifiedAt: finalStat.mtime ? finalStat.mtime.toISOString() : new Date().toISOString(),
            };
          } catch (renameErr) {
            if (renameErr && renameErr.code !== 'EXDEV') {
              throw renameErr;
            }
          }
        }

        // Cross-drive move (e.g. C:\ -> D:\) or confirmed overwrite:
        // copy to temp file -> verify byte length -> replace destination -> remove source.
        try {
          await fs.promises.copyFile(sourcePath, tempDest);
          const tempStat = await fs.promises.stat(tempDest);
          if (tempStat.size !== srcStat.size) {
            throw new Error('파일 복사 무결성 확인에 실패해 이동을 취소했어요.');
          }
          await fs.promises.rename(tempDest, destFilePath);
          await fs.promises.unlink(sourcePath);
        } catch (err) {
          await fs.promises.rm(tempDest, { force: true }).catch(() => {});
          throw err;
        }

        const finalStat = await fs.promises.stat(destFilePath);
        return {
          destDirPath: targetDir,
          destFilePath,
          dirName: path.basename(targetDir) || targetDir,
          size: finalStat.size,
          modifiedAt: finalStat.mtime ? finalStat.mtime.toISOString() : new Date().toISOString(),
        };
      }

      if (typeof payload.dataBase64 !== 'string') {
        throw new Error('이동할 파일 데이터가 없어요.');
      }

      const buf = Buffer.from(payload.dataBase64, 'base64');
      try {
        await fs.promises.writeFile(tempDest, buf);
        await fs.promises.rename(tempDest, destFilePath);
      } catch (err) {
        await fs.promises.rm(tempDest, { force: true }).catch(() => {});
        throw err;
      }

      const finalStat = await fs.promises.stat(destFilePath);
      return {
        destDirPath: targetDir,
        destFilePath,
        dirName: path.basename(targetDir) || targetDir,
        size: finalStat.size,
        modifiedAt: finalStat.mtime ? finalStat.mtime.toISOString() : new Date().toISOString(),
      };
    })
  );

  ipcMain.handle(
    'magicrabbit-fs-copy-entry',
    wrap(async (payload) => {
      const srcDir = resolveDirectoryWithSegments(app, payload.sourceRootDir, payload.sourcePathSegments);
      const safeSrcName = sanitizeSingleEntryName(payload.sourceName);
      if (!safeSrcName) {
        throw new Error('복사할 대상 이름이 올바르지 않아요.');
      }
      const sourcePath = path.join(srcDir, safeSrcName);
      if (!fs.existsSync(sourcePath)) {
        throw new Error('복사할 원본을 찾을 수 없어요.');
      }

      const targetDir = resolveDirectoryWithSegments(app, payload.destRootDir, payload.destPathSegments);
      const destName = sanitizeSingleEntryName(payload.destName || safeSrcName) || safeSrcName;
      let destPath = path.join(targetDir, destName);

      const normalizedSrc = process.platform === 'win32' ? sourcePath.toLowerCase() : sourcePath;
      const normalizedDst = process.platform === 'win32' ? destPath.toLowerCase() : destPath;
      if (normalizedSrc === normalizedDst) {
        if (payload.autoRenameOnSameDir) {
          const ext = path.extname(destName);
          const base = ext ? destName.slice(0, -ext.length) : destName;
          let idx = 1;
          while (fs.existsSync(destPath)) {
            const candidate = idx === 1 ? `${base} - 복사본${ext}` : `${base} - 복사본 (${idx})${ext}`;
            destPath = path.join(targetDir, candidate);
            idx += 1;
          }
        } else {
          throw new Error('같은 위치로 복사할 수 없어요.');
        }
      } else if (fs.existsSync(destPath) && payload.overwrite !== true) {
        const conflictError = new Error('대상 폴더에 같은 이름의 항목이 이미 존재해요.');
        conflictError.code = 'EEXIST';
        throw conflictError;
      }

      await fs.promises.cp(sourcePath, destPath, {
        recursive: true,
        force: payload.overwrite === true,
        errorOnExist: payload.overwrite !== true,
      });

      return {
        destDirPath: targetDir,
        destPath,
        name: path.basename(destPath),
      };
    })
  );

  ipcMain.handle(
    'magicrabbit-fs-move-entry',
    wrap(async (payload) => {
      const srcDir = resolveDirectoryWithSegments(app, payload.sourceRootDir, payload.sourcePathSegments);
      const safeSrcName = sanitizeSingleEntryName(payload.sourceName);
      if (!safeSrcName) {
        throw new Error('이동할 대상 이름이 올바르지 않아요.');
      }
      const sourcePath = path.join(srcDir, safeSrcName);
      if (!fs.existsSync(sourcePath)) {
        throw new Error('이동할 원본을 찾을 수 없어요.');
      }

      const targetDir = resolveDirectoryWithSegments(app, payload.destRootDir, payload.destPathSegments);
      const destName = sanitizeSingleEntryName(payload.destName || safeSrcName) || safeSrcName;
      const destPath = path.join(targetDir, destName);

      const normalizedSrc = process.platform === 'win32' ? sourcePath.toLowerCase() : sourcePath;
      const normalizedDst = process.platform === 'win32' ? destPath.toLowerCase() : destPath;
      if (normalizedSrc === normalizedDst) {
        throw new Error('이미 같은 폴더에 있는 항목이에요.');
      }
      if (isInsideOrEqualPath(targetDir, sourcePath)) {
        throw new Error('자기 자신의 하위 폴더로는 이동할 수 없어요.');
      }

      if (fs.existsSync(destPath) && payload.overwrite !== true) {
        const conflictError = new Error('대상 폴더에 같은 이름의 항목이 이미 존재해요.');
        conflictError.code = 'EEXIST';
        throw conflictError;
      }

      try {
        await fs.promises.rename(sourcePath, destPath);
      } catch (err) {
        if (err && err.code === 'EXDEV') {
          await fs.promises.cp(sourcePath, destPath, {
            recursive: true,
            force: payload.overwrite === true,
            errorOnExist: payload.overwrite !== true,
          });
          await fs.promises.rm(sourcePath, { recursive: true, force: true });
        } else {
          throw err;
        }
      }

      return {
        destDirPath: targetDir,
        destPath,
        name: path.basename(destPath),
      };
    })
  );

  ipcMain.handle(
    'magicrabbit-fs-open-path',
    wrap(async (payload) => {
      const targetDir = resolveDirectoryWithSegments(app, payload.rootDir, payload.pathSegments);
      const safeName = sanitizeSingleEntryName(payload.name);
      if (!safeName) {
        throw new Error('열 수 없는 파일 이름이에요.');
      }
      const targetPath = path.join(targetDir, safeName);
      if (!fs.existsSync(targetPath)) {
        throw new Error('파일을 찾을 수 없어요.');
      }
      const { shell } = require('electron');
      const errMsg = await shell.openPath(targetPath);
      if (errMsg) {
        throw new Error(errMsg);
      }
      return { opened: true, targetPath };
    })
  );

  ipcMain.handle(
    'magicrabbit-fs-save-text-file',
    wrap(async (payload) => {
      const targetDir = resolveDirectoryWithSegments(app, payload.rootDir, payload.pathSegments);
      const safeName = sanitizeSingleEntryName(payload.name);
      if (!safeName) {
        throw new Error('저장할 파일 이름이 올바르지 않아요.');
      }
      const targetPath = path.join(targetDir, safeName);
      if (isPrivateCredentialPath(app, targetPath)) {
        throw new Error('앱 보안 저장소 파일은 수정할 수 없어요.');
      }
      const content = typeof payload.content === 'string' ? payload.content : '';
      const tempPath = path.join(targetDir, `.magicrabbit-tmp-${Date.now()}-${randomBytes(4).toString('hex')}`);
      await fs.promises.writeFile(tempPath, content, 'utf8');
      try {
        await fs.promises.rename(tempPath, targetPath);
      } catch (err) {
        await fs.promises.rm(tempPath, { force: true }).catch(() => {});
        throw err;
      }
      const stat = await fs.promises.stat(targetPath);
      return {
        saved: true,
        targetPath,
        size: stat.size,
        modifiedAt: stat.mtime ? stat.mtime.toISOString() : new Date().toISOString(),
      };
    })
  );
}

module.exports = {
  createDesktopConvenienceFiles,
  sanitizeSingleEntryName,
};
