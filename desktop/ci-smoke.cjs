const fs = require('node:fs');
const path = require('node:path');
const {spawnSync} = require('node:child_process');
const root = path.join(__dirname, '..');
const profile = path.join(root, '.desktop-smoke', 'ci');
const executable = path.join(root, 'release', 'win-unpacked', 'Cyber Rabbit OS.exe');
for (let run = 0; run < 2; run++) {
  const result = spawnSync(executable, [`--smoke-test=${profile}`], {cwd: root, windowsHide: true, stdio: 'inherit', timeout: 90000});
  if (result.error || result.status !== 0) throw result.error || new Error(`Packaged app exited with ${result.status}`);
  const report = JSON.parse(fs.readFileSync(path.join(profile, 'smoke-report.json'), 'utf8'));
  if (!report.saveControlsRestored) throw new Error('Restored save/export controls are missing.');
  if (!report.updaterMenu) throw new Error('App update menu is missing.');
  if (!report.nativeFolderSaved || report.downloadRequests) throw new Error('Selected-folder backup was not written directly.');
  if (run === 1 && (report.previous !== 'persisted' || report.idbPrevious !== 'persisted' || !report.settingsPreviouslyConfigured)) {
    throw new Error('Data or encrypted API settings did not survive restart.');
  }
  if (run === 1 && !report.nativeDirectoryPreviouslyConnected) throw new Error('Selected backup folder did not survive restart.');
}
console.log('Packaged app and restart checks passed.');
