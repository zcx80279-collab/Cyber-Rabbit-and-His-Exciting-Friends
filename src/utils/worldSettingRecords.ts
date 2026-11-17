import {readStoredList,persistStoredList} from './storedList';
export const WORLD_RECORD_KEY='omnis_world_setting_records_v1';
export const WORLD_KINDS={info:'기본 정보',overview:'세계관 개요',features:'세계관 특징',locations:'지역 정보',factions:'주요 세력',rules:'규칙 & 설정',characters:'관련 인물'} as const;
export type WorldKind=keyof typeof WORLD_KINDS;
export interface WorldRecord {id:string;kind:WorldKind;title:string;description:string;image?:string}
const row=(id:string,kind:WorldKind,title:string,description:string,image?:string):WorldRecord=>({id,kind,title,description,...(image?{image}:{})});
const city='/assets/aistudio/file_000000008fa48206be610601eaafcb9c_ea5625b2.png';
const portrait='/assets/aistudio/1793230512950_1__1__1d7eec28.png',jade='/assets/aistudio/1793250877272_856726df.png';
export const DEFAULT_WORLD_RECORDS:WorldRecord[]=[
 row('name','info','세계관명','엘리시움 (Elysium)'),row('genre','info','장르','SF / 판타지 혼합'),row('era','info','시대','현대 이후 (제3차 재건 시대)'),row('scale','info','규모','다중 행성 규모'),row('keywords','info','핵심 키워드','#테크놀로지 #마도 #공존'),
 row('intro','overview','모든 것이 다시 시작되는 곳, 그곳이 — 엘리시움.','엘리시움은 기술과 마법이 공존하는, 인류의 새로운 시대를 맞이한 세계이다. 수많은 종족과 세력이 얽혀있는 이곳에서, 각자의 이유로 살아가는 이들의 이야기가 지금도 계속되고 있다.'),
 row('tech','features','기술과 마법의 공존','과학과 마력이 함께 발전한 독특한 세계관'),row('species','features','다양한 종족과 세력','인류, 이종족, 그리고 신비한 존재들'),row('conflicts','features','끝나지 않는 갈등','평화와 전쟁이 반복되는 순환의 시대'),
 row('city','locations','엘리시움 시티','세계의 중심이자, 모든 것이 모이는 곳.',city),row('frost','locations','프로스트 대지','끝없는 얼음의 땅, 그리고 숨겨진 비밀.',portrait),row('sky','locations','하늘의 섬들','구름 위에 존재하는, 또 다른 세상.',jade),
 row('tower','locations','센트럴 엘리시움 타워','양자 궤도 링이 회전하며 대도시 전체의 에너지 분배를 총괄하는 중심 구역.'),row('undercity','locations','네오 에메랄드 언더시티','러너들의 아지트이자 비밀 시장이 형성된 하층 구역.'),
 row('periphery','locations','프로스트 페리페리 침묵지대','전파가 도달하지 않는 절대 영도의 설원 지대로 고대 마도 유적이 깊이 묻혀 있습니다.'),row('aetheria','locations','부유 군도 아에테리아','반중력 광석에 의해 공중에 떠 있는 천공의 섬들로 고대 신목의 정기가 보존된 성소.'),
 row('core','factions','OMNIS_CORE 하이퍼바이저','자율 방어 및 기록 보존 연합'),row('chronos','factions','크로노스 기록원 길드','시공간 왜곡 방지 및 학술 교단'),row('sector','factions','섹터-07 메가코프 가디언','데이터 독점과 엄격한 방화벽 통제로 도시 질서를 유지하는 중앙 통제 정부군.'),
 row('aether','rules','에테르 파동 보존의 법칙','마력과 전자기파는 상호 변환이 가능하며, 소모된 에테르는 대지 속 네온 회로망을 통해 순환합니다.'),row('interface','rules','넷러너 신경 인터페이스 프로토콜','토끼귀 형태의 래빗 센서 유닛을 착용한 오퍼레이터는 고감도 동기화로 데이터를 직접 조작할 수 있습니다.'),
 row('siriana','characters','시리아나 (SIRIANA)','엘리트 넷러너 / 화이트 테크웨어',portrait),row('bunny','characters','메카닉 버니 R-00','양자 연산 자율 보조 기체',jade),
];
export function normaliseWorldRecord(v:any):WorldRecord|null{return v&&typeof v.id==='string'&&Object.hasOwn(WORLD_KINDS,v.kind)&&typeof v.title==='string'&&typeof v.description==='string'&&(v.image===undefined||typeof v.image==='string')?{id:v.id,kind:v.kind,title:v.title,description:v.description,...(v.image?{image:v.image}:{})}:null;}
export const readWorldRecords=()=>readStoredList(WORLD_RECORD_KEY,DEFAULT_WORLD_RECORDS,normaliseWorldRecord);
export function writeWorldRecords(records:WorldRecord[],issue=''){if(!records.every(normaliseWorldRecord))throw new Error('항목 형식을 확인해 주세요.');persistStoredList(WORLD_RECORD_KEY,records,issue);}
export function upsertWorldRecord(records:WorldRecord[],record:WorldRecord):WorldRecord[]{if(!normaliseWorldRecord(record)||!record.title.trim())throw new Error('제목을 입력해 주세요.');return records.some(r=>r.id===record.id)?records.map(r=>r.id===record.id?record:r):[...records,record];}
