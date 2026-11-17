import React, {useState, useEffect, useRef} from 'react';
import {initDB} from '../utils/idbStorage';
const KEY='desktop_drop_directory';
export async function dropDirectory(write?: FileSystemDirectoryHandle): Promise<any> {
 const db=await initDB();
 return new Promise((resolve,reject)=>{const tx=db.transaction('appData',write?'readwrite':'readonly');const store=tx.objectStore('appData');const req=write?store.put(write,KEY):store.get(KEY);req.onerror=()=>reject(req.error);tx.oncomplete=()=>resolve(write||req.result);tx.onerror=()=>reject(tx.error);});
}
export function logActivity(text: string) {
  let items: Array<{text: string; time: number}> = [];
  try { const raw = JSON.parse(localStorage.getItem('desktop_activity') || '[]'); if (Array.isArray(raw)) items = raw.filter(item => item && typeof item.text === 'string' && Number.isFinite(item.time)); } catch {}
  const latest = items[0];
  if (latest?.text === text && Date.now() - latest.time < 1000) return;
  items = [{text, time: Date.now()}, ...items].slice(0, 60);
  try { localStorage.setItem('desktop_activity', JSON.stringify(items)); } catch {}
  window.dispatchEvent(new Event('desktop_activity'));
}
let dropQueue: Promise<unknown> = Promise.resolve();
export function saveDroppedFiles(files: FileList | File[]) {
  const snapshot = Array.from(files);
  const job = dropQueue.then(() => saveDroppedFilesNow(snapshot));
  dropQueue = job.catch(() => {});
  return job;
}
async function saveDroppedFilesNow(files:FileList|File[]){
 const handle=await dropDirectory();if(!handle)throw new Error('환경설정에서 드롭 파일 저장 폴더를 먼저 선택해 주세요.');
 if(await handle.queryPermission({mode:'readwrite'})!=='granted' && await handle.requestPermission({mode:'readwrite'})!=='granted')throw new Error('저장 폴더의 쓰기 권한이 필요해요. 환경설정에서 다시 연결해 주세요.');
 let count=0;
 for(const file of Array.from(files)){let name=file.name;let n=1;while(true){try{await handle.getFileHandle(name);const dot=file.name.lastIndexOf('.');name=dot>0?`${file.name.slice(0,dot)} (${n++})${file.name.slice(dot)}`:`${file.name} (${n++})`;}catch(err:any){if(err.name==='NotFoundError')break;throw err;}}
 const target=await handle.getFileHandle(name,{create:true});const writer=await target.createWritable();try{await writer.write(file);await writer.close();count++;}catch(err){await writer.abort().catch(()=>{});throw err;}}
 logActivity(`서브보드에서 파일 ${count}개를 ${handle.name} 폴더에 저장`);return count;
}
export function DesktopIcon({ id, title, onOpen, children, defaultPosition }: React.PropsWithChildren<{
  id: string;
  title: string;
  onOpen: () => void;
  defaultPosition?: { x: number; y: number };
}>) {
  const [pos, setPos] = useState(() => {
    try {
      return JSON.parse(localStorage.getItem(`${id}_position`) || 'null') || defaultPosition || { x: 20, y: 20 };
    } catch {
      return defaultPosition || { x: 20, y: 20 };
    }
  });
  const drag = useRef<any>(null);
  const moved = useRef(false);

  return (
    <button
      type="button"
      style={{ position: 'absolute', left: pos.x, top: pos.y, width: 90, touchAction: 'none' }}
      data-desktop-icon={id}
      className="desktop-icon flex flex-col items-center rounded p-2 text-white hover:bg-white/10 focus:bg-white/10 cyber-interactive"
      onPointerDown={e => {
        if (e.button !== 0) return;
        e.stopPropagation();
        moved.current = false;
        drag.current = { x: e.clientX, y: e.clientY, pos };
        e.currentTarget.setPointerCapture(e.pointerId);
        window.dispatchEvent(new CustomEvent('trigger-neon-particle', { detail: { x: e.clientX, y: e.clientY } }));
      }}
      onPointerMove={e => {
        if (!drag.current) return;
        const d = drag.current;
        const dx = e.clientX - d.x;
        const dy = e.clientY - d.y;
        if (Math.hypot(dx, dy) < 5 && !moved.current) return;
        moved.current = true;
        const bounds = e.currentTarget.parentElement!.getBoundingClientRect();
        setPos({ x: Math.max(0, Math.min(bounds.width - 90, d.pos.x + dx)), y: Math.max(0, Math.min(bounds.height - 100, d.pos.y + dy)) });
      }}
      onPointerUp={() => {
        drag.current = null;
        try { localStorage.setItem(`${id}_position`, JSON.stringify(pos)); } catch {}
      }}
      onPointerCancel={() => { drag.current = null; }}
      onClick={e => { e.stopPropagation(); if (!moved.current) onOpen(); }}
      onDoubleClick={e => e.stopPropagation()}
    >
      {children}
      <span className="text-[11px] text-center drop-shadow">{title}</span>
    </button>
  );
}
