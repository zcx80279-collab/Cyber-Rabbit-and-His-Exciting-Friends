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
export function DropDirectorySettings(){const [name,setName]=useState('');const [notice,setNotice]=useState('');useEffect(()=>{dropDirectory().then(h=>setName(h?.name||'')).catch(()=>{});},[]);return <div className="mb-5 rounded-lg border border-emerald-500/40 p-4 text-xs text-emerald-200"><b>서브보드 · 드롭 파일 저장 폴더</b><p className="my-2">{name||'저장 폴더 미지정'}</p><button className="rounded bg-emerald-700 px-3 py-2 text-white" onClick={async()=>{try{if(!(window as any).showDirectoryPicker)throw new Error('PC Chrome 또는 Edge에서 폴더 선택을 지원해요.');const h=await (window as any).showDirectoryPicker({mode:'readwrite'});await dropDirectory(h);window.dispatchEvent(new Event('desktop_drop_directory_changed'));setName(h.name);setNotice('연결했어요. 파일은 복사되어 저장되며 원본은 유지돼요.');}catch(e:any){if(e.name!=='AbortError')setNotice(e.message);}}}>저장 폴더 선택 / 다시 연결</button><p className="mt-2">{notice||'같은 이름의 파일은 번호를 붙여 저장해요. 재접속하면 권한 확인이 필요할 수 있어요.'}</p></div>}
export function ActivityPanel(){const [items,setItems]=useState<any[]>([]);useEffect(()=>{const refresh=()=>{try{const raw=JSON.parse(localStorage.getItem('desktop_activity')||'[]');setItems(Array.isArray(raw)?raw.filter(item=>item&&typeof item.text==='string'&&Number.isFinite(item.time)):[]);}catch{}};refresh();window.addEventListener('desktop_activity',refresh);return()=>window.removeEventListener('desktop_activity',refresh);},[]);return <div className="flex-1 overflow-y-auto rounded-lg border border-emerald-500/30 bg-[#030d0a] p-2 min-h-0 text-[10px] text-emerald-200">{items.length?items.map((item,i)=><div key={item.time+'-'+i} className="border-b border-emerald-900 py-2"><span className="text-emerald-500">{new Date(item.time).toLocaleTimeString('ko-KR',{hour:'2-digit',minute:'2-digit'})}</span><p>{item.text}</p></div>):'최근 작업이 여기에 표시돼요.'}</div>}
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
