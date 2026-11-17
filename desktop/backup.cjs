const fs = require('node:fs/promises');
const path = require('node:path');
const {randomUUID} = require('node:crypto');

const isBackupName = name => typeof name === 'string' && /^siriana_(main|backup_[0-9_]+)\.json$/.test(name);

function createBackupService({userData, chooseDirectory, fsImpl = fs}) {
  const configPath = path.join(userData, 'private', 'backup-directory.json');
  let selecting = null;
  let writes = Promise.resolve();

  async function selection() {
    try {
      const value = JSON.parse(await fsImpl.readFile(configPath, 'utf8'));
      if (typeof value.id !== 'string' || typeof value.path !== 'string' || !path.isAbsolute(value.path)) return null;
      if (!(await fsImpl.stat(value.path)).isDirectory()) return null;
      return value;
    } catch { return null; }
  }
  const publicSelection = value => value ? {id: value.id, name: path.basename(value.path) || value.path} : null;
  async function selected(id) {
    const current = await selection();
    if (!current || current.id !== id) throw new Error('저장 폴더 연결을 다시 지정해 주세요.');
    return current;
  }
  async function backupPath(id, name) {
    if (!isBackupName(name)) throw new Error('앱 백업 파일만 읽고 저장할 수 있어요.');
    const current = await selected(id);
    const filename = path.join(current.path, name);
    try {
      const stat = await fsImpl.lstat(filename);
      if (!stat.isFile() || stat.isSymbolicLink()) throw new Error('일반 백업 파일을 선택해 주세요.');
    } catch (error) { if (error.code !== 'ENOENT') throw error; }
    return filename;
  }

  return {
    async current() { return publicSelection(await selection()); },
    async select() {
      if (selecting) return selecting;
      selecting = (async () => {
        const chosen = await chooseDirectory();
        if (!chosen) return null;
        const actualPath = await fsImpl.realpath(chosen);
        if (!(await fsImpl.stat(actualPath)).isDirectory()) throw new Error('저장할 폴더를 선택해 주세요.');
        const value = {id: randomUUID(), path: actualPath};
        await fsImpl.mkdir(path.dirname(configPath), {recursive: true});
        const temp = configPath + '.tmp';
        await fsImpl.writeFile(temp, JSON.stringify(value), {mode: 0o600});
        await fsImpl.rename(temp, configPath);
        return publicSelection(value);
      })();
      try { return await selecting; } finally { selecting = null; }
    },
    async stat(id, name) {
      const filename = await backupPath(id, name);
      const info = await fsImpl.stat(filename);
      return {name, size: info.size, lastModified: info.mtimeMs};
    },
    async list(id) {
      const current = await selected(id);
      const entries = await fsImpl.readdir(current.path, {withFileTypes: true});
      const result = [];
      for (const entry of entries) {
        if (entry.isFile() && !entry.isSymbolicLink() && isBackupName(entry.name)) {
          const info = await fsImpl.stat(path.join(current.path, entry.name));
          result.push({name: entry.name, size: info.size, lastModified: info.mtimeMs});
        }
      }
      return result.sort((a, b) => b.lastModified - a.lastModified);
    },
    async read(id, name) {
      const filename = await backupPath(id, name);
      const content = await fsImpl.readFile(filename, 'utf8');
      const info = await fsImpl.stat(filename);
      return {name, content, lastModified: info.mtimeMs};
    },
    write(id, name, content) {
      const job = writes.then(async () => {
        if (typeof content !== 'string' || Buffer.byteLength(content) > 512 * 1024 * 1024) throw new Error('백업 내용이나 파일 크기를 확인해 주세요.');
        const parsed = JSON.parse(content);
        if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) throw new Error('백업 파일 형식이 올바르지 않아요.');
        const filename = await backupPath(id, name);
        const temp = path.join(path.dirname(filename), `.siriana-save-${randomUUID()}.tmp`);
        let handle;
        try {
          handle = await fsImpl.open(temp, 'wx', 0o600);
          await handle.writeFile(content, 'utf8');
          await handle.sync();
          await handle.close(); handle = null;
          await fsImpl.rename(temp, filename);
        } catch (error) {
          if (handle) await handle.close().catch(() => {});
          await fsImpl.unlink(temp).catch(() => {});
          throw error;
        }
      });
      writes = job.catch(() => {});
      return job;
    },
  };
}

function registerBackupIPC({ipcMain, getWindow, origin, service}) {
  for (const [action, method] of Object.entries({current: 'current', select: 'select', stat: 'stat', list: 'list', read: 'read', write: 'write'})) {
    ipcMain.handle(`magicrabbit-backup-${action}`, async (event, ...args) => {
      const window = getWindow();
      if (!window || event.sender !== window.webContents || event.senderFrame !== window.webContents.mainFrame) {
        return {ok: false, error: '앱의 저장 요청을 확인할 수 없어요.'};
      }
      try {
        if (new URL(event.senderFrame.url).origin !== origin) return {ok: false, error: '앱의 저장 요청을 확인할 수 없어요.'};
        return {ok: true, value: await service[method](...args)};
      } catch (error) {
        const messages = {EACCES: '이 폴더에 쓸 권한이 없어요. 다른 저장 폴더를 선택해 주세요.', EPERM: '이 폴더의 파일을 변경할 수 없어요. 다른 저장 폴더를 선택해 주세요.', ENOENT: '저장 폴더나 백업 파일을 찾을 수 없어요. 폴더 연결을 확인해 주세요.', ENOSPC: '디스크 공간이 부족해 저장하지 못했어요.'};
        return {ok: false, error: messages[error.code] || (error instanceof SyntaxError ? '백업 파일 형식이 올바르지 않아요.' : error.message || '폴더 저장에 실패했어요.')};
      }
    });
  }
}

module.exports = {createBackupService, registerBackupIPC};
