export type Genre = 'SF' | 'FANTASY' | 'ROMANCE_FANTASY';

export const GENRE_CONFIG: Record<Genre, {
  equipmentLabel: string;
  loreLabel: string;
  equipmentData: Array<{ title: string; desc: string }>;
}> = {
  SF: {
    equipmentLabel: '하드웨어',
    loreLabel: '비하인드 (시뮬레이션 로그)',
    equipmentData: [
      { title: '[EAR-UNIT] RABBIT SENSOR v2.4', desc: '초광대역 주파수 감청 및 심층 네트워크 신호 증폭을 담당하는 듀얼 토끼귀 안테나 유닛.' },
      { title: '[OUTER] WHITE PHANTOM JACKET', desc: '광학 위장 코팅 및 체온 유지 모듈이 내장된 커스텀 화이트 테크웨어 아우터.' },
      { title: '[DECK] OMNIS PORTABLE LINK', desc: '홀로그램 키보드와 고속 신경망 데이터 잭을 지원하는 손목 마운트형 해킹 덱.' },
      { title: '[CORE] NEON CARROT CELL', desc: '긴급 오버클럭 및 방어 배리어 전개에 사용되는 고밀도 에너지 캡슐.' },
    ],
  },
  FANTASY: {
    equipmentLabel: '마도구',
    loreLabel: '비하인드 (모험 기록)',
    equipmentData: [
      { title: '[EAR-UNIT] 엘프의 귀걸이', desc: '먼 거리의 소리를 감지하고 마력을 증폭시키는 마법 귀걸이.' },
      { title: '[OUTER] 은하수 망토', desc: '밤하늘의 별빛을 머금어 은신과 보호를 제공하는 신비로운 망토.' },
      { title: '[DECK] 고대 마도서', desc: '복잡한 마법진을 자동으로 계산하고 발동을 돕는 휴대용 마도서.' },
      { title: '[CORE] 마력 결정', desc: '강력한 마법을 연속으로 사용하게 해주는 고농축 마력 결정체.' },
    ],
  },
  ROMANCE_FANTASY: {
    equipmentLabel: '보물',
    loreLabel: '비하인드 (애정 기록)',
    equipmentData: [
      { title: '[EAR-UNIT] 보석 귀걸이', desc: '연인의 마음을 읽을 수 있다는 전설의 보석 귀걸이.' },
      { title: '[OUTER] 실크 드레스', desc: '황실 무도회에서 가장 아름답게 빛나도록 설계된 마법 드레스.' },
      { title: '[DECK] 연애 편지 세트', desc: '가장 진심 어린 마음을 전할 수 있는 마법의 편지지.' },
      { title: '[CORE] 사랑의 펜던트', desc: '영원한 사랑을 맹세하는 마법의 힘이 깃든 펜던트.' },
    ],
  },
};
