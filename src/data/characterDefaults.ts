export type LoreSubTab =
  | 'APPEARANCE'
  | 'EQUIPMENT'
  | 'LORE'
  | 'RELATIONS'
  | 'GALLERY'
  | 'AI PROMPT'
  | 'UNCLASSIFIED';

export const DEFAULT_SIRIANA_PROFILE = {
// ... existing constants ... (I'll keep the full content for consistency in replacement)
  name: 'SIRIANA (시리아나)',
  status: '활성',
  classRole: 'RUNNER / TECHWEAR',
  title: 'ELITE RUNNER',
  tags: ['#라임헤어', '#보라눈동자', '#토끼귀', '#테크웨어'],
};

export const DEFAULT_SIRIANA_QUOTES = {
  quote:
    '“방화벽 너머의 세계는 생각보다 조용해. 네온 그린 시그널만 놓치지 마—내가 길을 열어줄 테니까.”',
  personalitySummary:
    '침착하고 직관적인 판단력을 지닌 독립 넷러너(Runner). 평소에는 군더더기 없는 간결하고 쿨한 반말 위주의 구어체를 사용하지만, 신뢰하는 파트너 앞에서는 은근한 장난기와 다정한 여유를 내비친다.',
};

export const DEFAULT_SIRIANA_SUBTABS = {
  APPEARANCE: [
    {
      title: '01. 헤어 & 아이 (HAIR & EYES)',
      desc: '선명한 라임 그린(Lime Green) 컬러의 레이어드 헤어와 자연스러운 앞머리. 눈동자는 어두운 공간에서도 은은하게 빛나는 자수정빛 보라색(Amethyst Purple) 옵티컬 홍채를 지니고 있다.',
    },
    {
      title: '02. 헤드기어 & 액세서리 (RABBIT EARS & CLIPS)',
      desc: '시그니처인 토끼귀 형태의 하이테크 무선 수신기 헤드셋과 귀여운 흰색 토끼 머리핀, 블랙&화이트 크로스 헤어핀을 착용해 테크니컬하면서도 개성 있는 실루엣을 완성한다.',
    },
    {
      title: '03. 의상 스타일 (WHITE TECHWEAR JACKET)',
      desc: '방수·방풍 기능성 나노 섬유로 제작된 오버핏 화이트 테크웨어 자켓에 블랙 이너웨어와 택티컬 스트랩 버클을 매치하여 기동성과 스타일을 동시에 확보했다.',
    },
  ],
  EQUIPMENT: [
    {
      title: '[EAR-UNIT] RABBIT SENSOR v2.4',
      desc: '초광대역 주파수 감청 및 심층 네트워크 신호 증폭을 담당하는 듀얼 토끼귀 안테나 유닛.',
    },
    {
      title: '[OUTER] WHITE PHANTOM JACKET',
      desc: '광학 위장 코팅 및 체온 유지 모듈이 내장된 커스텀 화이트 테크웨어 아우터.',
    },
    {
      title: '[DECK] OMNIS PORTABLE LINK',
      desc: '홀로그램 키보드와 고속 신경망 데이터 잭을 지원하는 손목 마운트형 해킹 덱.',
    },
    {
      title: '[CORE] NEON CARROT CELL',
      desc: '긴급 오버클럭 및 방어 배리어 전개에 사용되는 고밀도 에너지 캡슐.',
    },
  ],
  LORE: {
    recordCode: 'ARCHIVE RECORD // SIRIANA_BIO_001',
    classification: 'CLASSIFICATION: TOP_SECRET',
    paragraph1:
      '네오 에메랄드 섹터의 심층 데이터 계층을 자유롭게 유영하는 엘리트 러너(Runner). 구세계의 소실된 기억과 세계관 레퍼런스를 복원하는 OMNIS_CORE 아카이브의 주역 오퍼레이터로 활동하고 있다.',
    paragraph2:
      '어두운 골목에서도 단번에 눈에 띄는 라임색 머리카락과 보라색 눈동자, 그리고 순백의 테크웨어 자켓은 그녀만의 트레이드마크다. 기업 보안망의 추적을 가볍게 따돌리며, 수집한 데이터 파편을 자신만의 비밀 설정집 폴더에 완벽히 아카이빙한다.',
    stats: { hacking: 'S+ RANK', agility: 'A+ RANK', syncRate: '99.8%' },
  },
  RELATIONS: [
    {
      name: 'OMNIS_CORE (옴니스 코어 시스템)',
      desc: '시리아나의 토끼귀 헤드셋과 상시 연결된 파트너 AI 하이퍼바이저. 백업과 경로 연산을 전담한다.',
      badge: 'PARTNER',
    },
    {
      name: '크로노스 기록원 (Chronos Archivists)',
      desc: '시리아나가 수집한 구세계의 희귀 설정 데이터를 거래하고 암호 해독을 의뢰하는 우호 세력.',
      badge: 'ALLY',
    },
    {
      name: '섹터 07 보안 감시단 (Sector-07 Sentinels)',
      desc: '통제 구역의 방화벽을 돌파하는 시리아나를 추적 중인 메가코프 직속 보안 부대.',
      badge: 'HOSTILE',
    },
  ],
  GALLERY: {
    palette: [
      { hex: '#A3E635', label: 'LIME HAIR' },
      { hex: '#A855F7', label: 'PURPLE EYE' },
      { hex: '#F8FAFC', label: 'TECH WHITE' },
      { hex: '#00FF9D', label: 'NEON GREEN' },
      { hex: '#0D1117', label: 'CYBER DARK' },
    ],
  },
  AI_PROMPT: {
    positive:
      'masterpiece, best quality, ultra-detailed anime illustration, 1girl, solo, Siriana, vibrant lime green hair, layered bangs, glowing amethyst purple eyes, white mechanical bunny ears headset with neon green (#00ff9d) LED accents, cute rabbit hair ornament, cross hairclips, wearing oversized white futuristic techwear jacket, black inner crop top, tactical harness straps and buckles, cyberpunk dark terminal background, crisp cel shading, cinematic lighting',
    negative:
      'lowres, bad anatomy, bad hands, text, error, missing fingers, extra digit, fewer digits, cropped, worst quality, low quality, normal quality, jpeg artifacts, signature, watermark, blurry',
  },
};

export const sanitizeSirianaProfile = (raw: any): typeof DEFAULT_SIRIANA_PROFILE => {
  if (!raw || typeof raw !== 'object') return { ...DEFAULT_SIRIANA_PROFILE };
  const tags =
    Array.isArray(raw.tags) && raw.tags.length > 0
      ? raw.tags.map((t: any) => String(t || '').trim()).filter(Boolean)
      : DEFAULT_SIRIANA_PROFILE.tags;
  return {
    name: typeof raw.name === 'string' && raw.name.trim() ? raw.name.trim() : DEFAULT_SIRIANA_PROFILE.name,
    status: typeof raw.status === 'string' && raw.status.trim() ? raw.status.trim() : DEFAULT_SIRIANA_PROFILE.status,
    classRole:
      typeof raw.classRole === 'string' && raw.classRole.trim()
        ? raw.classRole.trim()
        : DEFAULT_SIRIANA_PROFILE.classRole,
    title:
      typeof raw.title === 'string' && raw.title.trim()
        ? raw.title.trim()
        : DEFAULT_SIRIANA_PROFILE.title,
    tags: tags.length > 0 ? tags : DEFAULT_SIRIANA_PROFILE.tags,
  };
};

export const sanitizeSirianaQuotes = (raw: any): typeof DEFAULT_SIRIANA_QUOTES => {
  if (!raw || typeof raw !== 'object') return { ...DEFAULT_SIRIANA_QUOTES };
  return {
    quote:
      typeof raw.quote === 'string' && raw.quote.trim()
        ? raw.quote.trim()
        : DEFAULT_SIRIANA_QUOTES.quote,
    personalitySummary:
      typeof raw.personalitySummary === 'string' && raw.personalitySummary.trim()
        ? raw.personalitySummary.trim()
        : DEFAULT_SIRIANA_QUOTES.personalitySummary,
  };
};

export const sanitizeSirianaSubTabs = (raw: any): typeof DEFAULT_SIRIANA_SUBTABS => {
  if (!raw || typeof raw !== 'object') return { ...DEFAULT_SIRIANA_SUBTABS };

  const validAppearance =
    Array.isArray(raw.APPEARANCE) &&
    raw.APPEARANCE.length > 0 &&
    raw.APPEARANCE.every((item: any) => item && typeof item.title === 'string' && typeof item.desc === 'string')
      ? raw.APPEARANCE
      : DEFAULT_SIRIANA_SUBTABS.APPEARANCE;

  const validEquipment =
    Array.isArray(raw.EQUIPMENT) &&
    raw.EQUIPMENT.length > 0 &&
    raw.EQUIPMENT.every((item: any) => item && typeof item.title === 'string' && typeof item.desc === 'string')
      ? raw.EQUIPMENT
      : DEFAULT_SIRIANA_SUBTABS.EQUIPMENT;

  const rawLore = raw.LORE && typeof raw.LORE === 'object' ? raw.LORE : {};
  const rawStats = rawLore.stats && typeof rawLore.stats === 'object' ? rawLore.stats : {};
  const validLore = {
    recordCode:
      typeof rawLore.recordCode === 'string' && rawLore.recordCode.trim()
        ? rawLore.recordCode
        : DEFAULT_SIRIANA_SUBTABS.LORE.recordCode,
    classification:
      typeof rawLore.classification === 'string' && rawLore.classification.trim()
        ? rawLore.classification
        : DEFAULT_SIRIANA_SUBTABS.LORE.classification,
    paragraph1:
      typeof rawLore.paragraph1 === 'string' && rawLore.paragraph1.trim()
        ? rawLore.paragraph1
        : DEFAULT_SIRIANA_SUBTABS.LORE.paragraph1,
    paragraph2:
      typeof rawLore.paragraph2 === 'string' && rawLore.paragraph2.trim()
        ? rawLore.paragraph2
        : DEFAULT_SIRIANA_SUBTABS.LORE.paragraph2,
    stats: {
      hacking:
        typeof rawStats.hacking === 'string' && rawStats.hacking.trim()
          ? rawStats.hacking
          : DEFAULT_SIRIANA_SUBTABS.LORE.stats.hacking,
      agility:
        typeof rawStats.agility === 'string' && rawStats.agility.trim()
          ? rawStats.agility
          : DEFAULT_SIRIANA_SUBTABS.LORE.stats.agility,
      syncRate:
        typeof rawStats.syncRate === 'string' && rawStats.syncRate.trim()
          ? rawStats.syncRate
          : DEFAULT_SIRIANA_SUBTABS.LORE.stats.syncRate,
    },
  };

  const validRelations =
    Array.isArray(raw.RELATIONS) &&
    raw.RELATIONS.length > 0 &&
    raw.RELATIONS.every((item: any) => item && typeof item.name === 'string' && typeof item.desc === 'string')
      ? raw.RELATIONS.map((r: any) => ({
          name: r.name,
          desc: r.desc,
          badge: typeof r.badge === 'string' ? r.badge : 'PARTNER',
        }))
      : DEFAULT_SIRIANA_SUBTABS.RELATIONS;

  const rawGallery = raw.GALLERY && typeof raw.GALLERY === 'object' ? raw.GALLERY : {};
  const validPalette =
    Array.isArray(rawGallery.palette) &&
    rawGallery.palette.length > 0 &&
    rawGallery.palette.every((c: any) => c && typeof c.hex === 'string' && typeof c.label === 'string')
      ? rawGallery.palette
      : DEFAULT_SIRIANA_SUBTABS.GALLERY.palette;

  const rawPrompt = raw.AI_PROMPT && typeof raw.AI_PROMPT === 'object' ? raw.AI_PROMPT : {};
  const validPrompt = {
    positive:
      typeof rawPrompt.positive === 'string' && rawPrompt.positive.trim()
        ? rawPrompt.positive
        : DEFAULT_SIRIANA_SUBTABS.AI_PROMPT.positive,
    negative:
      typeof rawPrompt.negative === 'string' && rawPrompt.negative.trim()
        ? rawPrompt.negative
        : DEFAULT_SIRIANA_SUBTABS.AI_PROMPT.negative,
  };

  return {
    APPEARANCE: validAppearance,
    EQUIPMENT: validEquipment,
    LORE: validLore,
    RELATIONS: validRelations,
    GALLERY: { palette: validPalette },
    AI_PROMPT: validPrompt,
  };
};

