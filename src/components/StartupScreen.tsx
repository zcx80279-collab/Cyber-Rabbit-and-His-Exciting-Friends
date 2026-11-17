import React, {useEffect, useRef, useState} from 'react';
export function StartupScreen({onComplete}:{onComplete:()=>void}) {
  const video = useRef<HTMLVideoElement>(null);
  const [waiting,setWaiting] = useState(false);
  const [failed,setFailed] = useState(false);
  const start = () => {setWaiting(false);void video.current?.play().catch(()=>setWaiting(true));};
  useEffect(start,[]);
  return <div className="startup-video-overlay" role="dialog" aria-label="사이버토끼OS 부팅 화면">
    <video ref={video} src="/assets/boot-intro.mp4" autoPlay muted playsInline preload="auto" poster="/assets/boot-poster.jpg" onEnded={onComplete} onError={()=>setFailed(true)}/>
    {waiting && !failed && <button className="startup-play" type="button" onClick={start}>부팅 영상 재생</button>}
    {failed && <p role="alert">부팅 영상을 불러오지 못했어요. 건너뛰기를 눌러 OS를 시작하세요.</p>}
    <button type="button" onClick={onComplete}>건너뛰기</button>
  </div>;
}
