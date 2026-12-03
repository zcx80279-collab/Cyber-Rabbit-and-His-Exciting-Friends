export interface MusicTrack {
  id: string;
  title: string;
  artist: string;
  duration: number; // in seconds
  bpm: number;
  freqBase: number;
}

export interface LoreEntry {
  id: string;
  folderId?: string;
  code: string;
  title: string;
  category: '세력' | '인물' | '지역' | '기술' | '사건' | '세계관';
  appModule: string;
  summary: string;
  details: string;
  securityLevel: string;
  updatedAt: string;
  imageUrl?: string;
  subCategory?: string;
  tagText?: string;
  palette?: string[];
  refCategory?: 'face' | 'outfit' | 'body' | 'illust';
  note?: string;
}

export const MUSIC_TRACKS: MusicTrack[] = [
  {
    id: 'trk-01',
    title: 'RABBIT_PROTOCOL // NEON WARREN',
    artist: 'OMNIS SOUND TEAM',
    duration: 184,
    bpm: 128,
    freqBase: 220,
  },
  {
    id: 'trk-02',
    title: 'CYBER CARROT OVERDRIVE',
    artist: 'LORE_SYNTH_09',
    duration: 212,
    bpm: 140,
    freqBase: 261.63,
  },
  {
    id: 'trk-03',
    title: 'SECTOR 07: SILENT ARCHIVE',
    artist: 'AETHER CORE',
    duration: 165,
    bpm: 110,
    freqBase: 196,
  },
  {
    id: 'trk-04',
    title: 'EMERALD HORIZON (OS BOOT)',
    artist: 'OMNIS SOUND TEAM',
    duration: 198,
    bpm: 124,
    freqBase: 293.66,
  },
];

export const INITIAL_LORE_ENTRIES: LoreEntry[] = [
  {
    id: 'REF-001',
    folderId: 'folder-1',
    code: 'REF-001',
    title: '메카 이어피스 & 페이스 디테일',
    category: '인물',
    refCategory: 'face',
    tagText: '얼굴/표정',
    appModule: '세계관 설정집 // 캐릭터 레퍼런스',
    summary: '광학 반투명 후드와 네온 그린 안구 하이라이트',
    details:
      '광학 반투명 후드와 네온 그린 안구 하이라이트를 탑재한 사이버네틱 페이스 파츠. 고정밀 센서와 메카 래빗 음향 감지 모듈이 일체화되어 있습니다.',
    securityLevel: 'LEVEL 4',
    updatedAt: '2026.10.29',
    palette: ['#10b981', '#34d399', '#064e3b', '#022c22'],
    imageUrl: '/assets/aistudio/1793230512950_1__1__1d7eec28.png',
  },
  {
    id: 'REF-002',
    folderId: 'folder-1',
    code: 'REF-002',
    title: '클리어 코트 & 하네스 버클 구조',
    category: '기술',
    refCategory: 'outfit',
    tagText: '의상/소품',
    appModule: '세계관 설정집 // 텍티컬 아머',
    summary: '비닐 재질 방수 코트와 체스트 텍티컬 스트랩',
    details:
      '비닐 재질 방수 코트와 체스트 텍티컬 스트랩. 유연한 나노 섬유와 결합하여 내구성과 기동성을 동시에 확보한 표준 탐사복입니다.',
    securityLevel: 'LEVEL 3',
    updatedAt: '2026.10.29',
    palette: ['#059669', '#a7f3d0', '#111827', '#ffffff'],
  },
  {
    id: 'REF-003',
    folderId: 'folder-1',
    code: 'REF-003',
    title: '대형 낫 무기 기동 스탠스',
    category: '기술',
    refCategory: 'body',
    tagText: '전신/포즈',
    appModule: '세계관 설정집 // 전투 모듈',
    summary: '후방 45도 전투 각도 및 부츠 접지 디자인',
    details:
      '후방 45도 전투 각도 및 부츠 접지 디자인. 네온 에너지 블레이드를 전개하여 데이터 왜곡체를 절단하는 주력 근접 무장 스탠스입니다.',
    securityLevel: 'LEVEL 5',
    updatedAt: '2026.10.28',
    palette: ['#047857', '#065f46', '#0f172a', '#10b981'],
  },
  {
    id: 'REF-004',
    folderId: 'folder-1',
    code: 'REF-004',
    title: '네오 에메랄드 시티 키비주얼',
    category: '지역',
    refCategory: 'illust',
    tagText: '일러스트',
    appModule: '세계관 설정집 // 환경 아카이브',
    summary: '비 내리는 사이버 섹터 배경과 보이드 홀로그램',
    details:
      '비 내리는 사이버 섹터 배경과 보이드 홀로그램. 상층 타워에서 쏟아지는 에메랄드 그린 빛과 지면의 빗물 반사가 자아내는 사이버펑크 메가스트럭처 전경입니다.',
    securityLevel: 'LEVEL 2',
    updatedAt: '2026.10.27',
    palette: ['#10b981', '#064e3b', '#000000', '#6ee7b7'],
    imageUrl: '/assets/aistudio/1793250877272_856726df.png',
  },
  {
    id: 'lore-01',
    folderId: 'folder-1',
    code: 'ARC-001',
    title: '옴니스 코어 (Omnis Core) & 메카 래빗 유닛',
    category: '기술',
    refCategory: 'illust',
    tagText: '메인 스토리',
    appModule: '세계관 설정집 // 코어 시스템',
    summary: '구세계의 데이터 파편을 수집·복원하는 자율형 양자 연산 중추 및 수호 기체.',
    details:
      '대붕괴 이후 유실된 인류의 역사와 세계관 기록을 보존하기 위해 설계된 하이퍼바이저 OS입니다. 상단 프레임의 메카닉 토끼 유닛(R-00)은 비인가 침입을 감지하고 아카이브 무결성을 유지합니다.',
    securityLevel: 'LEVEL 5',
    updatedAt: '2089.11.04',
    palette: ['#10b981', '#34d399', '#064e3b', '#022c22'],
  },
  {
    id: 'lore-02',
    folderId: 'folder-3',
    code: 'CHR-014',
    title: '세라핀 (SERAPHIN-X) // 백색 기공체',
    category: '인물',
    refCategory: 'face',
    tagText: '얼굴/표정',
    appModule: '인물 사전 // 관리자',
    summary: '네온 그린 광학 귀 모듈을 장착한 아카이브 수석 관리자이자 전술 오퍼레이터.',
    details:
      '배경 레이어에 투영되는 주역 기체로, 광대역 신경망 링크를 통해 다중 우주의 설정 데이터를 실시간으로 동기화합니다. 당근 형태의 고밀도 에너지 캡슐을 주 동력원으로 사용합니다.',
    securityLevel: 'LEVEL 4',
    updatedAt: '2089.11.12',
    palette: ['#059669', '#a7f3d0', '#111827', '#ffffff'],
  },
  {
    id: 'lore-03',
    folderId: 'folder-4',
    code: 'LOC-007',
    title: '네오 에메랄드 섹터 (Neo-Emerald Sector)',
    category: '지역',
    refCategory: 'illust',
    tagText: '서브 스토리',
    appModule: '서브 스토리 // 탐사 기록',
    summary: '초고층 데이터 타워와 녹색 홀로그램 안개로 뒤덮인 최하층 메가시티.',
    details:
      '태양광이 닿지 않는 심층 구역에 위치하며, 모든 건축물의 외벽이 생체 발광 네온 라인(#00FF9D)으로 연결되어 도시 전체가 하나의 거대한 회로 기판처럼 작동합니다.',
    securityLevel: 'LEVEL 2',
    updatedAt: '2089.11.19',
    palette: ['#047857', '#065f46', '#0f172a', '#10b981'],
  },
  {
    id: 'lore-04',
    folderId: 'folder-2',
    code: 'FAC-003',
    title: '크로노스 기록원 (Chronos Archivists)',
    category: '세력',
    refCategory: 'outfit',
    tagText: '서브 스토리',
    appModule: '메인 스토리 // 기록원',
    summary: '세계관의 시간선 왜곡을 교정하고 금기된 설정을 봉인하는 중립 기술 교단.',
    details:
      '이들은 사이버토끼OS의 검색 프로토콜을 관장하며, 왜곡된 패러독스 설정이 발견될 경우 즉각 격리 레이어를 가동합니다.',
    securityLevel: 'LEVEL 3',
    updatedAt: '2089.11.23',
    palette: ['#10b981', '#064e3b', '#000000', '#6ee7b7'],
  },
  {
    id: 'lore-05',
    folderId: 'folder-5',
    code: 'MEM-001',
    title: '시작의 날 - 오프닝 메모리',
    category: '사건',
    refCategory: 'illust',
    tagText: '메인 스토리',
    appModule: '추억의 조각 // 과거 회상',
    summary: '처음 옴니스 터미널이 가동되었을 때 기록된 최초의 회상 메모리 파편.',
    details:
      '네온 그린 빛이 터미널 메카닉 프레임 전체로 번져 나가던 첫 순간. 시스템 로그에 영구 보존된 추억의 첫 장입니다.',
    securityLevel: 'LEVEL 1',
    updatedAt: '2089.11.28',
    palette: ['#059669', '#a7f3d0', '#111827', '#ffffff'],
  },
];

