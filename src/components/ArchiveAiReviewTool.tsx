import React, { useState, useEffect, useCallback, useMemo } from 'react';
import {
  Sparkles,
  Play,
  RefreshCw,
  Copy,
  Check,
  AlertTriangle,
  CheckCircle2,
  FileText,
  BookOpen,
  Layers,
  ShieldAlert,
  Wand2,
  Cpu,
  Info,
  Eye,
} from 'lucide-react';
import { RabbitCheckbox } from './RabbitCheckbox';
import { getStoredCharacters } from '../utils/characterArchiveStorage';
import { INITIAL_LORE_ENTRIES } from '../data/loreData';
import { getGeminiApiKey } from '../utils/geminiApiKeyStorage';

export type GeminiModelOption =
  | 'gemini-3.8-flash'
  | 'gemini-3.1-flash-lite'
  | 'gemini-flash-latest';

export type ReviewCategoryOption = 'MAIN_STORY' | 'SUB_STORY';

export type ReviewTypeOption =
  | 'SPELL_CHECK'
  | 'SETTING_CONFLICT'
  | 'EXPRESSION_POLISH';

export interface ArchiveDocumentOption {
  id: string;
  title: string;
  content: string;
  sourceLabel: string;
  updatedAt?: string;
  category: ReviewCategoryOption;
}

export interface ReviewResultItem {
  id: string;
  originalText: string;
  suggestedText: string;
  reason: string;
  severity: 'HIGH' | 'MEDIUM' | 'POSSIBILITY' | 'LOW';
  evidenceLore?: string;
}

export interface ReviewResponsePayload {
  summary: string;
  overallScore?: number;
  items: ReviewResultItem[];
}

interface ArchiveAiReviewToolProps {
  onPlaySound?: (freq: number, duration?: number) => void;
}

const DEFAULT_MAIN_CHAPTERS = [
  {
    id: 'ch-1',
    title: '제 1장 - 네온 에메랄드',
    content: `네오 에메랄드 섹터의 0번 디렉터리는 언제나 차가운 녹색 비의 소음으로 가득했다.\n\n시리아나는 손목 덱의 터치 인터페이스를 탭하여 방화벽 보안 프로토콜을 우회했다. 듀얼 토끼귀 형태의 센서 유닛이 미세한 진동과 함께 파장을 증폭했다.\n\n"준비됐어, OMNIS. 방화벽 너머의 억압된 노드를 개방할게."`,
    lastSaved: '10:18:22',
  },
  {
    id: 'ch-2',
    title: '제 2장 - 방화벽 돌파',
    content: `섹터 07 보안 메인프레임의 인크립션 방어선이 붉은색 시그널과 함께 요동쳤다.\n\n"경고: 허가되지 않은 신경망 액세스 탐지."\n\n하지만 시리아나의 표정은 침착했다. 그녀의 자수정빛 보라색 눈동자에 홀로그램 스트림이 구세계의 패치 코드를 고속으로 연산해내기 시작했다.`,
    lastSaved: '10:21:05',
  },
  {
    id: 'ch-3',
    title: '제 3장 - 접속자',
    content: `어둠 속에서 반짝이는 라임 그린 시그널은 단순한 신호가 아니었다. 그것은 소실된 구세계의 기억이자, 이 도시에 숨겨진 마지막 아카이브의 열쇠였다.\n\n시리아나는 천천히 잭을 연결했다. 신경 싱크율 99.8%. 시야 전체가 에메랄드빛 홀로그램 데이터 스트림으로 물들어갔다.`,
    lastSaved: '10:24:17',
  },
  {
    id: 'ch-4',
    title: '제 4장 - 심층 데이터',
    content: `크리스탈 타워 지하 120미터에 위치한 데이터 코어 파편.\n\n오래된 텍스트와 이미지 레퍼런스들이 수면 위로 떠올랐다. OMNIS 하이퍼바이저가 자동 백업을 시작한다.`,
    lastSaved: '09:45:10',
  },
];

const DEFAULT_SETTING_NOTES = [
  {
    id: 'note-1',
    title: '시리아나 (SIRIANA) 캐릭터 외형 & 반응 어조',
    category: 'CHARACTER',
    content: `선명한 라임 그린(Lime Green) 레이어드 헤어와 자수정빛 보라색(Amethyst Purple) 옵티컬 홍채.\n시그니처 토끼귀 무선 센서 유닛과 오버핏 화이트 테크웨어 자켓 착용.\n쿨하고 직관적인 독립 넷러너 말투 사용.`,
    updatedAt: '2026.10.31',
  },
  {
    id: 'note-2',
    title: '네오 에메랄드 섹터 0번 디렉터리 방화벽',
    category: 'WORLD',
    content: `메가코프 기업 메인프레임과 분리된 구세계 서버 팜 지하 구역.\n초고밀도 네온 에너지 흐름과 백그라운드 퀀텀 암호화로 보호되는 아카이브 봉인 지역.`,
    updatedAt: '2026.10.30',
  },
  {
    id: 'note-3',
    title: 'OMNIS_CORE 신경망 싱크 하이퍼바이저',
    category: 'ITEM',
    content: `시리아나의 토끼귀 수신기 유닛과 상시 연동되는 백그라운드 지원 AI.\n신경 싱크율 99.8% 달성 시 광학 배리어 전개 및 데이터 디코딩 처리 속도 300% 오버클럭.`,
    updatedAt: '2026.10.29',
  },
  {
    id: 'note-4',
    title: '크리스탈 타워 지하 침투 작전 복선',
    category: 'PLOT',
    content: `크로노스 아카이브 기록원과의 무선 비밀 거래 약조.\n섹터 07 보안 센티널 부대의 추적을 피해 데이터 코어를 탈환해야 함.`,
    updatedAt: '2026.10.28',
  },
];

const MODEL_OPTIONS: Array<{
  value: GeminiModelOption;
  label: string;
  badge: string;
  desc: string;
}> = [
  {
    value: 'gemini-3.8-flash',
    label: 'Gemini 3.8 Flash (기본 권장)',
    badge: 'RECOMMENDED',
    desc: '한국어 맞춤법, 세계관 설정 대조, 문장 윤문에 최적화된 최신 고속 추론 모델',
  },
  {
    value: 'gemini-3.1-flash-lite',
    label: 'Gemini 3.1 Flash Lite (경량 고속)',
    badge: 'FAST',
    desc: '빠른 응답 속도로 오탈자 및 문장 다듬기를 신속히 수행하는 경량 모델',
  },
  {
    value: 'gemini-flash-latest',
    label: 'Gemini Flash Latest (안정 버전)',
    badge: 'STABLE',
    desc: '안정적인 문맥 분석 및 긴 원고 검수를 지원하는 표준 Flash 모델',
  },
];

const CATEGORY_OPTIONS: Array<{
  value: ReviewCategoryOption;
  label: string;
}> = [
  { value: 'MAIN_STORY', label: '메인 스토리' },
  { value: 'SUB_STORY', label: '서브 스토리' },
];

const REVIEW_TYPE_OPTIONS: Array<{
  value: ReviewTypeOption;
  label: string;
  desc: string;
}> = [
  {
    value: 'SPELL_CHECK',
    label: '맞춤법 검사',
    desc: '오타, 띄어쓰기, 맞춤법, 문법 오류를 검사하며 의도적인 캐릭터 말투와 고유명사는 유지합니다.',
  },
  {
    value: 'SETTING_CONFLICT',
    label: '설정 충돌 및 오류 검사',
    desc: '아카이브의 캐릭터·세계관·행성·사건 설정과 대조하여 모순 및 충돌 가능성을 탐지합니다.',
  },
  {
    value: 'EXPRESSION_POLISH',
    label: '표현 다듬기',
    desc: '원문의 의미와 사이버펑크 분위기를 유지하면서 어색한 문장과 단어의 대체 표현을 제안합니다.',
  },
];

export const ArchiveAiReviewTool: React.FC<ArchiveAiReviewToolProps> = ({
  onPlaySound,
}) => {
  // ① Gemini 모델 선택
  const [selectedModel, setSelectedModel] = useState<GeminiModelOption>('gemini-3.8-flash');
  // ② 분류 선택 (메인 스토리 / 서브 스토리)
  const [selectedCategory, setSelectedCategory] = useState<ReviewCategoryOption>('MAIN_STORY');
  // ③ 유형 선택 (맞춤법 검사 / 설정 충돌 및 오류 검사 / 표현 다듬기)
  const [selectedReviewType, setSelectedReviewType] = useState<ReviewTypeOption>('SPELL_CHECK');
  // ④ 검수할 글 선택
  const [documents, setDocuments] = useState<ArchiveDocumentOption[]>([]);
  const [selectedDocId, setSelectedDocId] = useState<string>('');
  const [showDocPreview, setShowDocPreview] = useState<boolean>(true);

  // ⑤ AI 검수 실행 상태 및 결과
  const [isRunning, setIsRunning] = useState<boolean>(false);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [reviewResult, setReviewResult] = useState<ReviewResponsePayload | null>(null);
  const [lastReviewedMeta, setLastReviewedMeta] = useState<{
    model: GeminiModelOption;
    category: ReviewCategoryOption;
    reviewType: ReviewTypeOption;
    docTitle: string;
    timestamp: string;
  } | null>(null);

  // 사용자가 선택한 제안 체크박스 상태 (원본은 절대 자동 수정하지 않음)
  const [checkedItemIds, setCheckedItemIds] = useState<Record<string, boolean>>({});
  const [copyFeedback, setCopyFeedback] = useState<string | null>(null);

  const playBlip = (freq = 700, dur = 0.07) => {
    if (onPlaySound) onPlaySound(freq, dur);
  };

  // 아카이브에 실제 저장된 문서 목록 로드 및 자동 갱신
  const loadArchiveDocuments = useCallback(() => {
    const loaded: ArchiveDocumentOption[] = [];

    // 1. 메인 스토리: 집필실 챕터 데이터 (omnis_story_writing_chapters)
    try {
      const savedChaptersRaw = localStorage.getItem('omnis_story_writing_chapters');
      const chapters = savedChaptersRaw ? JSON.parse(savedChaptersRaw) : DEFAULT_CHAPTERS_FALLBACK();
      if (Array.isArray(chapters) && chapters.length > 0) {
        chapters.forEach((ch: any) => {
          if (ch && ch.title) {
            loaded.push({
              id: `main-ch-${ch.id}`,
              title: ch.title,
              content: ch.content || '',
              sourceLabel: '집필실 챕터',
              updatedAt: ch.lastSaved || '최근 저장',
              category: 'MAIN_STORY',
            });
          }
        });
      }
    } catch {
      DEFAULT_MAIN_CHAPTERS.forEach((ch) => {
        loaded.push({
          id: `main-ch-${ch.id}`,
          title: ch.title,
          content: ch.content,
          sourceLabel: '집필실 챕터',
          updatedAt: ch.lastSaved,
          category: 'MAIN_STORY',
        });
      });
    }

    // 2. 메인 스토리: 아카이브 STORY 카테고리 문서 (omnis_lore_items_STORY)
    try {
      const savedStoryRaw = localStorage.getItem('omnis_lore_items_STORY');
      const storyItems = savedStoryRaw ? JSON.parse(savedStoryRaw) : [];
      if (Array.isArray(storyItems)) {
        storyItems.forEach((item: any) => {
          if (item && item.title) {
            loaded.push({
              id: `main-story-${item.id}`,
              title: item.title,
              content: item.content || item.summary || '',
              sourceLabel: '메인 스토리 로그',
              updatedAt: item.date || '',
              category: 'MAIN_STORY',
            });
          }
        });
      }
    } catch {}

    // 3. 메인 스토리 & 서브 스토리: 아카이브 세부 설정 문서 (omnis_lore_data)
    try {
      const savedLoreRaw = localStorage.getItem('omnis_lore_data');
      const loreItems = savedLoreRaw ? JSON.parse(savedLoreRaw) : INITIAL_LORE_ENTRIES;
      if (Array.isArray(loreItems)) {
        loreItems.forEach((item: any) => {
          if (!item || !item.title) return;
          const isMain =
            item.category === 'MAIN_STORY' ||
            item.tagText === '메인 스토리' ||
            (typeof item.appModule === 'string' && item.appModule.includes('메인 스토리'));
          const isSub =
            item.category === 'SUB_STORY' ||
            item.category === 'SIDE_STORY' ||
            item.tagText === '서브 스토리' ||
            item.folderId === 'folder-sub' ||
            (Array.isArray(item.tags) &&
              item.tags.some((t: string) => t.includes('서브') || t.includes('외전') || t.includes('단편')));
          if (isMain) {
            loaded.push({
              id: `lore-main-${item.id}`,
              title: item.title,
              content: item.details || item.summary || item.content || '',
              sourceLabel: '아카이브 메인 스토리',
              updatedAt: item.updatedAt || '',
              category: 'MAIN_STORY',
            });
          } else {
            loaded.push({
              id: `lore-sub-${item.id}`,
              title: item.title,
              content: item.details || item.summary || item.content || '',
              sourceLabel: isSub ? '서브 스토리 문서' : '아카이브 세부 문서',
              updatedAt: item.updatedAt || '',
              category: 'SUB_STORY',
            });
          }
        });
      }
    } catch {}

    // 4. 서브 스토리: 집필실 설정 메모 / 플롯 노트 (omnis_story_setting_notes)
    try {
      const savedNotesRaw = localStorage.getItem('omnis_story_setting_notes');
      const notes = savedNotesRaw ? JSON.parse(savedNotesRaw) : DEFAULT_SETTING_NOTES;
      if (Array.isArray(notes)) {
        notes.forEach((note: any) => {
          if (note && note.title) {
            loaded.push({
              id: `sub-note-${note.id}`,
              title: note.title,
              content: note.content || '',
              sourceLabel: `서브 설정/플롯 (${note.category || 'NOTE'})`,
              updatedAt: note.updatedAt || '',
              category: 'SUB_STORY',
            });
          }
        });
      }
    } catch {}

    // 5. 서브 스토리: SCRAP / EVENTS / WORLD 세부 문서 (omnis_lore_items_SCRAP, EVENTS, WORLD)
    (['SCRAP', 'EVENTS', 'WORLD'] as const).forEach((catKey) => {
      try {
        const raw = localStorage.getItem(`omnis_lore_items_${catKey}`);
        if (!raw) return;
        const parsed = JSON.parse(raw);
        if (Array.isArray(parsed)) {
          parsed.forEach((item: any) => {
            if (item && item.title) {
              loaded.push({
                id: `sub-${catKey.toLowerCase()}-${item.id}`,
                title: item.title,
                content: item.content || item.summary || '',
                sourceLabel:
                  catKey === 'SCRAP'
                    ? '서브 스크랩'
                    : catKey === 'EVENTS'
                    ? '사건/에피소드 기록'
                    : '세계관 세부 기록',
                updatedAt: item.date || '',
                category: 'SUB_STORY',
              });
            }
          });
        }
      } catch {}
    });

    // 6. 서브 스토리: 미분류 스크랩 (omnis_unclassified_scraps)
    try {
      const scrapsRaw = localStorage.getItem('omnis_unclassified_scraps');
      const scraps = scrapsRaw ? JSON.parse(scrapsRaw) : [];
      if (Array.isArray(scraps)) {
        scraps.forEach((sc: any, idx: number) => {
          if (sc && sc.text) {
            loaded.push({
              id: `sub-scrap-${sc.id || idx}`,
              title: `서브 스크랩 #${idx + 1} (${sc.text.slice(0, 18)}...)`,
              content: sc.text,
              sourceLabel: '미분류 스크랩',
              updatedAt: sc.createdAt || '',
              category: 'SUB_STORY',
            });
          }
        });
      }
    } catch {}

    setDocuments(loaded);
  }, []);

  function DEFAULT_CHAPTERS_FALLBACK() {
    return DEFAULT_MAIN_CHAPTERS;
  }

  useEffect(() => {
    loadArchiveDocuments();
    const handleRefresh = () => loadArchiveDocuments();
    window.addEventListener('storage', handleRefresh);
    window.addEventListener('omnis-backup-restored', handleRefresh);
    window.addEventListener('focus', handleRefresh);
    return () => {
      window.removeEventListener('storage', handleRefresh);
      window.removeEventListener('omnis-backup-restored', handleRefresh);
      window.removeEventListener('focus', handleRefresh);
    };
  }, [loadArchiveDocuments]);

  // 현재 선택된 분류(메인 스토리 / 서브 스토리)에 해당하는 문서 필터링
  const categoryDocuments = useMemo(
    () => documents.filter((doc) => doc.category === selectedCategory),
    [documents, selectedCategory]
  );

  // 분류 변경 시 또는 목록 갱신 시 선택된 문서 ID 동기화
  useEffect(() => {
    if (categoryDocuments.length === 0) {
      setSelectedDocId('');
      return;
    }
    const exists = categoryDocuments.some((d) => d.id === selectedDocId);
    if (!exists) {
      setSelectedDocId(categoryDocuments[0].id);
    }
  }, [categoryDocuments, selectedDocId]);

  const selectedDocument = useMemo(
    () => categoryDocuments.find((d) => d.id === selectedDocId) || null,
    [categoryDocuments, selectedDocId]
  );

  // 아카이브 전체 세계관·캐릭터·사건·행성 설정 컨텍스트 수집
  const buildArchiveLoreContext = useCallback((): string => {
    const sections: string[] = [];

    // 1. 세계관 기본 설정 (엘리시움 & 네오 에메랄드 섹터)
    sections.push(
      `[세계관 핵심 설정 - 엘리시움 (Elysium)]
- 세계관명: 엘리시움 (Elysium)
- 장르: SF / 판타지(마도 공학) / 사이버펑크 넷러너 혼합
- 시대: 현대 이후 (제3차 재건 시대, 현재)
- 규모: 다중 행성 규모 (워프 게이트로 연결)
- 역사 타임라인:
  1) 제1차 대붕괴 (약 3,000년 전, B.C. 3000): 원초의 에테르 에너지 과부하와 대규모 차원 균열로 고대 마도 도시 붕괴 및 아카이브 봉인.
  2) 제2차 재건 시대 (약 1,200년 전, B.C. 1200): 고대 마법석과 양자 컴퓨팅을 결합한 '네온 에메랄드 코어' 기술 개발.
  3) 제3차 재건 시대 (현재): 엘리시움 시티를 중심으로 행성 간 워프 게이트 연결, OMNIS_CORE 시스템 온라인 전환.
- 주요 세력:
  1) 옴니스 코어 하이퍼바이저 (OMNIS_CORE): 자율 방어 및 구세계 기록 보존 연합. 시리아나와 메카닉 버니 R-00 소속.
  2) 크로노스 기록원 길드 (Chronos Archivist): 시간선 왜곡을 방지하고 금기된 기술 설정을 보호하는 중립 학술·연구 교단.
  3) 섹터-07 메가코프 가디언: 중앙 통제 정부군 및 기업 보안 센티널. 데이터 독점과 엄격한 방화벽 통제 수행.
- 주요 지역 및 행성 거점:
  1) 센트럴 엘리시움 타워 (엘리시움 시티): 양자 궤도 링이 회전하며 대도시 에너지를 총괄하는 중심 구역.
  2) 네오 에메랄드 섹터 (0번 디렉터리 / 언더시티): 초고밀도 네온 에너지 흐름과 구세계 서버 팜 지하 구역. 차가운 녹색 비가 내리는 러너들의 거점.
  3) 프로스트 대지 (프로스트 페리페리 침묵지대): 전파가 닿지 않는 절대 영도의 설원 지대, 고대 마도 유적 매장지.
  4) 하늘의 섬들 (부유 군도 아에테리아): 반중력 광석으로 떠 있는 천공의 섬들, 고대 신목의 성소.
  5) 크리스탈 타워 지하 120m: 구세계 데이터 코어 파편이 봉인된 심층 구역.
- 세계관 물리/에테르 법칙:
  1) 에테르 파동 보존의 법칙: 마력과 전자기파는 상호 변환 가능하며 대지 속 네온 회로망을 통해 순환.
  2) 넷러너 신경 인터페이스 프로토콜: 토끼귀 형태의 래빗 센서 유닛을 착용한 오퍼레이터는 99.8% 고감도 신경 싱크율로 방화벽 우회 및 광학 배리어 전개 가능.`
    );

    // 2. 아카이브 인물 도감 데이터 (getStoredCharacters)
    try {
      const characters = getStoredCharacters();
      if (Array.isArray(characters) && characters.length > 0) {
        const charSummaries = characters.map((ch) => {
          const tagsStr = Array.isArray(ch.tags) ? ch.tags.join(', ') : '';
          return `- 인물명: ${ch.name} (${ch.title || ch.idCode || ''})
  역할/분류: ${ch.role} / ${ch.category}
  소속/출신: ${ch.affiliation || '독립 넷러너'} / ${ch.origin || '네오 에메랄드 섹터'}
  나이/종족/싱크율: ${ch.age || '미상'} / ${ch.race || '인류'} / ${ch.syncRate || '99.8%'}
  태그: ${tagsStr}
  성격/어조 특징: ${ch.personality || ''}
  대표 대사: ${ch.quote || ''}`;
        });
        sections.push(`[아카이브 등록 캐릭터 프로필]\n${charSummaries.join('\n\n')}`);
      }
    } catch {}

    // 3. 아카이브 세부 설정 문서 (omnis_lore_data)
    try {
      const savedLoreRaw = localStorage.getItem('omnis_lore_data');
      const loreItems = savedLoreRaw ? JSON.parse(savedLoreRaw) : INITIAL_LORE_ENTRIES;
      if (Array.isArray(loreItems) && loreItems.length > 0) {
        const loreLines = loreItems.map(
          (item: any) =>
            `- [${item.title}] (${item.category || item.tagText || ''}): ${item.details || item.summary}`
        );
        sections.push(`[아카이브 세부 설정 기록]\n${loreLines.join('\n')}`);
      }
    } catch {}

    // 4. 집필실 설정 메모 (omnis_story_setting_notes)
    try {
      const savedNotesRaw = localStorage.getItem('omnis_story_setting_notes');
      const notes = savedNotesRaw ? JSON.parse(savedNotesRaw) : DEFAULT_SETTING_NOTES;
      if (Array.isArray(notes) && notes.length > 0) {
        const noteLines = notes.map(
          (n: any) => `- [${n.category}] ${n.title}: ${n.content}`
        );
        sections.push(`[집필실 설정 메모]\n${noteLines.join('\n')}`);
      }
    } catch {}

    return sections.join('\n\n');
  }, []);

  // ⑤ AI 시작 핸들러 (사용자가 직접 버튼을 눌렀을 때만 실행)
  const handleRunAiReview = async () => {
    playBlip(880, 0.1);
    setErrorMessage(null);

    if (!selectedDocument) {
      setErrorMessage('검수할 문서를 먼저 선택해 주세요.');
      return;
    }

    if (!selectedDocument.content || !selectedDocument.content.trim()) {
      setErrorMessage('선택한 문서의 본문 내용이 비어 있습니다. 내용이 있는 문서를 선택해 주세요.');
      return;
    }

    setIsRunning(true);
    setReviewResult(null);
    setCheckedItemIds({});

    try {
      const memoryKey = getGeminiApiKey();
      const archiveContext = buildArchiveLoreContext();
      const response = await fetch('/api/gemini/review', {
        method: 'POST',
        credentials: 'same-origin',
        headers: {
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({
          apiKey: memoryKey || undefined,
          model: selectedModel,
          category: selectedCategory,
          reviewType: selectedReviewType,
          documentTitle: selectedDocument.title,
          documentContent: selectedDocument.content,
          archiveContext,
        }),
      });

      const data = await response.json();

      if (!response.ok) {
        throw new Error(
          data?.error || `AI 검수 요청 실패 (상태 코드: ${response.status})`
        );
      }

      const normalizedItems: ReviewResultItem[] = Array.isArray(data.items)
        ? data.items.map((item: any, idx: number) => ({
            id: `rev-item-${idx}-${Date.now()}`,
            originalText: item.originalText || '',
            suggestedText: item.suggestedText || '',
            reason: item.reason || '',
            severity:
              item.severity === 'HIGH' ||
              item.severity === 'MEDIUM' ||
              item.severity === 'POSSIBILITY' ||
              item.severity === 'LOW'
                ? item.severity
                : 'MEDIUM',
            evidenceLore: item.evidenceLore || '',
          }))
        : [];

      const initialChecks: Record<string, boolean> = {};
      normalizedItems.forEach((it) => {
        initialChecks[it.id] = true;
      });
      setCheckedItemIds(initialChecks);

      setReviewResult({
        summary: data.summary || '검수가 완료되었습니다.',
        overallScore: typeof data.overallScore === 'number' ? data.overallScore : undefined,
        items: normalizedItems,
      });

      setLastReviewedMeta({
        model: selectedModel,
        category: selectedCategory,
        reviewType: selectedReviewType,
        docTitle: selectedDocument.title,
        timestamp: new Date().toLocaleTimeString('ko-KR', { hour12: false }),
      });
      playBlip(960, 0.12);
    } catch (err: any) {
      console.error('AI Review error:', err);
      setErrorMessage(
        err?.message ||
          'Gemini API 호출 중 오류가 발생했습니다. 잠시 후 다시 시도해 주세요.'
      );
      playBlip(360, 0.15);
    } finally {
      setIsRunning(false);
    }
  };

  const triggerCopyFeedback = (msg: string) => {
    setCopyFeedback(msg);
    setTimeout(() => setCopyFeedback(null), 2500);
  };

  // 전체 검수 리포트 복사
  const handleCopyFullReport = async () => {
    if (!reviewResult || !lastReviewedMeta) return;
    playBlip(820, 0.08);
    const typeLabel =
      REVIEW_TYPE_OPTIONS.find((t) => t.value === lastReviewedMeta.reviewType)?.label ||
      lastReviewedMeta.reviewType;
    const catLabel =
      CATEGORY_OPTIONS.find((c) => c.value === lastReviewedMeta.category)?.label ||
      lastReviewedMeta.category;

    const lines: string[] = [
      `[사이버토끼OS 아카이브 AI 검수 리포트]`,
      `- 모델: ${lastReviewedMeta.model}`,
      `- 분류: ${catLabel}`,
      `- 검수 유형: ${typeLabel}`,
      `- 대상 문서: ${lastReviewedMeta.docTitle}`,
      `- 검수 시각: ${lastReviewedMeta.timestamp}`,
      ``,
      `■ 종합 요약: ${reviewResult.summary}`,
      ``,
    ];

    reviewResult.items.forEach((item, idx) => {
      lines.push(`${idx + 1}. [${item.severity === 'POSSIBILITY' ? '충돌 가능성' : item.severity}]`);
      lines.push(`   - 원문: ${item.originalText}`);
      lines.push(`   - 제안: ${item.suggestedText}`);
      lines.push(`   - 설명: ${item.reason}`);
      if (item.evidenceLore) {
        lines.push(`   - 참고 설정 근거: ${item.evidenceLore}`);
      }
      lines.push('');
    });

    try {
      await navigator.clipboard.writeText(lines.join('\n'));
      triggerCopyFeedback('전체 검수 결과가 클립보드에 복사되었습니다.');
    } catch {
      triggerCopyFeedback('복사에 실패했습니다.');
    }
  };

  // 선택한 제안만 복사 (원본 문서는 절대 덮어쓰지 않음)
  const handleCopySelectedSuggestions = async () => {
    if (!reviewResult) return;
    playBlip(840, 0.08);
    const selected = reviewResult.items.filter((it) => checkedItemIds[it.id]);
    if (selected.length === 0) {
      triggerCopyFeedback('선택된 제안 항목이 없습니다.');
      return;
    }

    const textToCopy = selected
      .map(
        (it, idx) =>
          `[${idx + 1}] 수정 전: ${it.originalText}\n    수정 후: ${it.suggestedText}\n    사유: ${it.reason}${
            it.evidenceLore ? `\n    근거 설정: ${it.evidenceLore}` : ''
          }`
      )
      .join('\n\n');

    try {
      await navigator.clipboard.writeText(textToCopy);
      triggerCopyFeedback(`선택한 ${selected.length}건의 수정 제안이 복사되었습니다.`);
    } catch {
      triggerCopyFeedback('복사에 실패했습니다.');
    }
  };

  const toggleAllItems = (checked: boolean) => {
    if (!reviewResult) return;
    playBlip(680, 0.05);
    const next: Record<string, boolean> = {};
    reviewResult.items.forEach((it) => {
      next[it.id] = checked;
    });
    setCheckedItemIds(next);
  };

  const renderSeverityBadge = (severity: ReviewResultItem['severity'], reviewType: ReviewTypeOption) => {
    if (reviewType === 'SETTING_CONFLICT') {
      if (severity === 'HIGH') {
        return (
          <span className="px-2 py-0.5 rounded text-[10px] font-extrabold bg-rose-950/90 border border-rose-500 text-rose-300">
            설정 충돌 확인
          </span>
        );
      }
      if (severity === 'POSSIBILITY') {
        return (
          <span className="px-2 py-0.5 rounded text-[10px] font-extrabold bg-amber-950/90 border border-amber-400 text-amber-300">
            충돌 가능성 안내
          </span>
        );
      }
      return (
        <span className="px-2 py-0.5 rounded text-[10px] font-extrabold bg-cyan-950/90 border border-cyan-400 text-cyan-300">
          설정 참고 확인
        </span>
      );
    }

    if (reviewType === 'SPELL_CHECK') {
      return (
        <span className="px-2 py-0.5 rounded text-[10px] font-extrabold bg-emerald-950/90 border border-[#00ff9d]/70 text-[#00ff9d]">
          맞춤법 · 문법 교정
        </span>
      );
    }

    return (
      <span className="px-2 py-0.5 rounded text-[10px] font-extrabold bg-purple-950/90 border border-purple-400 text-purple-200">
        대체 표현 제안
      </span>
    );
  };

  return (
    <div className="bg-[#061612]/95 border border-emerald-500/40 rounded-lg p-3.5 flex flex-col gap-3 flex-1 min-h-0 overflow-y-auto custom-scrollbar font-mono text-emerald-100">
      {/* 상단 타이틀 & 원본 보호 배지 */}
      <div className="flex flex-wrap items-center justify-between gap-2 pb-2.5 border-b border-emerald-500/25 shrink-0">
        <div className="flex items-center gap-2">
          <div className="w-7 h-7 rounded-lg bg-[#082b1f] border border-[#00ff9d] flex items-center justify-center shadow-[0_0_12px_rgba(0,255,157,0.3)]">
            <Sparkles className="w-4 h-4 text-[#00ff9d]" />
          </div>
          <div>
            <h3 className="text-xs sm:text-sm font-black text-[#00ff9d] tracking-wide flex items-center gap-2">
              <span>아카이브 AI 검수 도구 // GEMINI LORE &amp; MANUSCRIPT AUDITOR</span>
            </h3>
            <p className="text-[10px] text-emerald-400/80">
              아카이브에 저장된 원고와 세계관·캐릭터·사건 설정을 연동하여 Gemini API로 정밀 검수합니다.
            </p>
          </div>
        </div>

        <div className="flex items-center gap-1.5">
          <span className="px-2 py-1 rounded bg-[#04120d] border border-[#00ff9d]/50 text-[10px] font-bold text-[#00ff9d] flex items-center gap-1">
            <CheckCircle2 className="w-3 h-3 text-[#00ff9d]" />
            <span>원본 자동 수정 방지 (READ-ONLY)</span>
          </span>
          <button
            type="button"
            onClick={() => {
              playBlip(740, 0.06);
              loadArchiveDocuments();
              triggerCopyFeedback('아카이브 문서 목록을 최신 상태로 갱신했습니다.');
            }}
            className="px-2.5 py-1 rounded bg-[#072319] hover:bg-[#00ff9d] text-[#00ff9d] hover:text-black border border-emerald-500/50 text-[10px] font-bold flex items-center gap-1 transition-all cursor-pointer active:scale-95"
            title="아카이브 문서 목록 새로고침"
          >
            <RefreshCw className="w-3 h-3" />
            <span>목록 갱신</span>
          </button>
        </div>
      </div>

      {/* 토스트 알림 */}
      {copyFeedback && (
        <div className="px-3 py-2 rounded-lg bg-[#092e21] border border-[#00ff9d] text-[#00ff9d] text-xs font-bold flex items-center justify-between shadow-[0_0_15px_rgba(0,255,157,0.3)] animate-in fade-in duration-150 shrink-0">
          <span className="flex items-center gap-1.5">
            <Check className="w-3.5 h-3.5" />
            {copyFeedback}
          </span>
          <button
            type="button"
            onClick={() => setCopyFeedback(null)}
            className="text-[10px] opacity-80 hover:opacity-100"
          >
            ✕
          </button>
        </div>
      )}

      {/* 검수 설정 컨트롤 패널 (① 모델 선택 / ② 분류 선택 / ③ 유형 선택 / ④ 글 선택 / ⑤ AI 시작) */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-3 shrink-0">
        {/* 좌측 설정 영역: ① 모델 선택, ② 분류 선택, ③ 유형 선택 */}
        <div className="lg:col-span-5 bg-[#030d0a] border border-emerald-500/35 rounded-lg p-3 flex flex-col justify-between gap-2.5">
          <div className="space-y-2.5">
            {/* ① Gemini 모델 선택 */}
            <div>
              <label className="block text-[11px] font-extrabold text-[#00ff9d] mb-1 flex items-center justify-between">
                <span className="flex items-center gap-1.5">
                  <Cpu className="w-3.5 h-3.5 text-[#00ff9d]" />
                  <span>① Gemini 모델 선택</span>
                </span>
                <span className="text-[9px] text-emerald-400/80 font-normal">Gemini API 전용</span>
              </label>
              <select
                value={selectedModel}
                onChange={(e) => {
                  playBlip(660, 0.05);
                  setSelectedModel(e.target.value as GeminiModelOption);
                }}
                className="w-full bg-[#061813] border border-[#00ff9d]/60 rounded-lg px-2.5 py-2 text-xs text-emerald-100 font-bold focus:outline-none focus:border-[#00ff9d] cursor-pointer"
              >
                {MODEL_OPTIONS.map((m) => (
                  <option key={m.value} value={m.value} className="bg-[#061813] text-emerald-100">
                    {m.label}
                  </option>
                ))}
              </select>
              <p className="text-[10px] text-emerald-400/75 mt-1 leading-snug">
                {MODEL_OPTIONS.find((m) => m.value === selectedModel)?.desc}
              </p>
            </div>

            {/* ② 분류 선택 */}
            <div>
              <label className="block text-[11px] font-extrabold text-[#00ff9d] mb-1 flex items-center gap-1.5">
                <Layers className="w-3.5 h-3.5 text-[#00ff9d]" />
                <span>② 분류 선택</span>
              </label>
              <select
                value={selectedCategory}
                onChange={(e) => {
                  playBlip(660, 0.05);
                  setSelectedCategory(e.target.value as ReviewCategoryOption);
                }}
                className="w-full bg-[#061813] border border-[#00ff9d]/60 rounded-lg px-2.5 py-2 text-xs text-emerald-100 font-bold focus:outline-none focus:border-[#00ff9d] cursor-pointer"
              >
                {CATEGORY_OPTIONS.map((cat) => (
                  <option key={cat.value} value={cat.value} className="bg-[#061813] text-emerald-100">
                    {cat.label}
                  </option>
                ))}
              </select>
            </div>

            {/* ③ 유형 선택 (분류 바로 아래 배치) */}
            <div>
              <label className="block text-[11px] font-extrabold text-[#00ff9d] mb-1 flex items-center gap-1.5">
                <Wand2 className="w-3.5 h-3.5 text-[#00ff9d]" />
                <span>③ 유형 선택</span>
              </label>
              <select
                value={selectedReviewType}
                onChange={(e) => {
                  playBlip(660, 0.05);
                  setSelectedReviewType(e.target.value as ReviewTypeOption);
                }}
                className="w-full bg-[#061813] border border-[#00ff9d]/60 rounded-lg px-2.5 py-2 text-xs text-emerald-100 font-bold focus:outline-none focus:border-[#00ff9d] cursor-pointer"
              >
                {REVIEW_TYPE_OPTIONS.map((rt) => (
                  <option key={rt.value} value={rt.value} className="bg-[#061813] text-emerald-100">
                    {rt.label}
                  </option>
                ))}
              </select>
              <p className="text-[10px] text-emerald-300/80 mt-1 leading-snug bg-[#061812] p-1.5 rounded border border-emerald-500/20">
                {REVIEW_TYPE_OPTIONS.find((rt) => rt.value === selectedReviewType)?.desc}
              </p>
            </div>
          </div>

          {/* ⑤ AI 시작 버튼 */}
          <div className="pt-2 border-t border-emerald-500/20">
            <button
              type="button"
              disabled={isRunning || !selectedDocument}
              onClick={handleRunAiReview}
              className={`w-full py-2.5 px-4 rounded-lg font-extrabold text-xs flex items-center justify-center gap-2 transition-all cursor-pointer shadow-[0_0_18px_rgba(0,255,157,0.35)] ${
                isRunning
                  ? 'bg-emerald-900/60 text-emerald-300 border border-emerald-500/40 cursor-wait'
                  : 'bg-[#00ff9d] hover:bg-emerald-300 text-black border border-[#00ff9d] active:scale-98'
              }`}
            >
              {isRunning ? (
                <>
                  <RefreshCw className="w-4 h-4 animate-spin" />
                  <span>Gemini AI 검수 진행 중...</span>
                </>
              ) : (
                <>
                  <Play className="w-4 h-4 fill-current" />
                  <span>⑤ AI 검수 시작</span>
                </>
              )}
            </button>
            <p className="text-[9px] text-emerald-400/70 text-center mt-1">
              * 버튼을 누르기 전에는 자동으로 검수가 실행되지 않으며, 원본 문서는 변경되지 않습니다.
            </p>
          </div>
        </div>

        {/* 우측 영역: ④ 검수할 글 선택 + 선택된 원고 미리보기 */}
        <div className="lg:col-span-7 bg-[#030d0a] border border-emerald-500/35 rounded-lg p-3 flex flex-col justify-between gap-2.5">
          <div className="flex items-center justify-between border-b border-emerald-500/20 pb-1.5">
            <label className="text-[11px] font-extrabold text-[#00ff9d] flex items-center gap-1.5">
              <BookOpen className="w-3.5 h-3.5 text-[#00ff9d]" />
              <span>
                ④ 검수할 글 선택 (
                {selectedCategory === 'MAIN_STORY' ? '메인 스토리' : '서브 스토리'} 총{' '}
                {categoryDocuments.length}건)
              </span>
            </label>
            <button
              type="button"
              onClick={() => setShowDocPreview(!showDocPreview)}
              className="text-[10px] text-emerald-300 hover:text-[#00ff9d] flex items-center gap-1 cursor-pointer"
            >
              <Eye className="w-3 h-3" />
              <span>{showDocPreview ? '원문 미리보기 접기' : '원문 미리보기 펼치기'}</span>
            </button>
          </div>

          {/* 문서 목록 리스트 (클릭 선택) */}
          {categoryDocuments.length === 0 ? (
            <div className="p-4 text-center border border-dashed border-emerald-800 rounded-lg text-xs text-emerald-500">
              해당 분류에 저장된 문서가 없습니다. 집필실이나 아카이브에서 글을 추가해 주세요.
            </div>
          ) : (
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-1.5 max-h-36 overflow-y-auto pr-1 custom-scrollbar">
              {categoryDocuments.map((doc) => {
                const isSelected = doc.id === selectedDocId;
                return (
                  <button
                    key={doc.id}
                    type="button"
                    onClick={() => {
                      playBlip(680, 0.05);
                      setSelectedDocId(doc.id);
                    }}
                    className={`p-2 rounded-lg border text-left transition-all cursor-pointer flex flex-col justify-between gap-1 ${
                      isSelected
                        ? 'bg-[#093022] border-[#00ff9d] shadow-[0_0_12px_rgba(0,255,157,0.25)]'
                        : 'bg-[#061812] border-emerald-900/80 hover:border-emerald-500/50'
                    }`}
                  >
                    <div className="flex items-center justify-between gap-1">
                      <span className="px-1.5 py-0.5 rounded text-[9px] font-bold bg-[#04120d] border border-[#00ff9d]/40 text-[#00ff9d] truncate">
                        {doc.sourceLabel}
                      </span>
                      <span className="text-[9px] text-emerald-400/70 shrink-0">
                        {doc.content.trim().length}자
                      </span>
                    </div>
                    <div className="text-xs font-extrabold text-emerald-100 truncate">
                      {doc.title}
                    </div>
                  </button>
                );
              })}
            </div>
          )}

          {/* 선택한 문서 원문 미리보기 (읽기 전용) */}
          {showDocPreview && selectedDocument && (
            <div className="flex-1 flex flex-col bg-[#05140f] border border-emerald-500/30 rounded-lg p-2.5 min-h-[105px] max-h-40 overflow-hidden">
              <div className="flex items-center justify-between text-[10px] text-[#00ff9d] font-bold pb-1 mb-1 border-b border-emerald-500/20 shrink-0">
                <span className="truncate flex items-center gap-1">
                  <FileText className="w-3 h-3 shrink-0" />
                  <span>선택된 원고: {selectedDocument.title}</span>
                </span>
                <span className="text-emerald-400/80 shrink-0">읽기 전용 (원본 보존)</span>
              </div>
              <div className="flex-1 overflow-y-auto text-[11px] text-emerald-100/90 whitespace-pre-wrap leading-relaxed pr-1 custom-scrollbar">
                {selectedDocument.content}
              </div>
            </div>
          )}
        </div>
      </div>

      {/* 오류 및 진행 상태 영역 */}
      {errorMessage && (
        <div className="p-3 rounded-lg bg-rose-950/80 border border-rose-500 text-rose-200 text-xs flex items-start gap-2.5 shadow-lg shrink-0">
          <AlertTriangle className="w-4 h-4 text-rose-400 shrink-0 mt-0.5" />
          <div className="flex-1 space-y-1">
            <div className="font-extrabold text-rose-300">AI 검수 실행 오류 안내</div>
            <p className="text-[11px] leading-relaxed">{errorMessage}</p>
          </div>
          <button
            type="button"
            onClick={() => setErrorMessage(null)}
            className="text-rose-300 hover:text-white text-xs font-bold px-1.5"
          >
            ✕
          </button>
        </div>
      )}

      {isRunning && (
        <div className="p-5 rounded-lg bg-[#030d0a] border border-[#00ff9d]/50 flex flex-col items-center justify-center gap-2 text-center shadow-inner shrink-0">
          <RefreshCw className="w-6 h-6 text-[#00ff9d] animate-spin" />
          <div className="text-xs font-extrabold text-[#00ff9d]">
            [{selectedModel}] 모델이 [{selectedDocument?.title}] 문서를 분석하고 있습니다...
          </div>
          <p className="text-[10px] text-emerald-400/80">
            {selectedReviewType === 'SETTING_CONFLICT'
              ? '아카이브의 캐릭터 프로필, 엘리시움 세계관, 타임라인 및 사건 설정과 원고를 정밀 대조 중입니다.'
              : selectedReviewType === 'SPELL_CHECK'
              ? '캐릭터 고유의 어조와 세계관 고유명사를 유지하면서 맞춤법·띄어쓰기·문법 오류를 점검 중입니다.'
              : '사이버펑크 세계관 분위기와 원문 의미를 보존하면서 자연스러운 대체 표현을 탐색 중입니다.'}
          </p>
        </div>
      )}

      {/* 5. AI 검수 결과 표시 영역 (원본을 수정하지 않고 별도 결과 영역에 표시 + 복사/선택 기능 제공) */}
      {reviewResult && lastReviewedMeta && !isRunning && (
        <div className="bg-[#030d0a] border-2 border-[#00ff9d]/70 rounded-lg p-3.5 space-y-3 shadow-[0_0_25px_rgba(0,255,157,0.18)]">
          {/* 결과 상단 요약 헤더 및 복사 버튼 */}
          <div className="flex flex-wrap items-center justify-between gap-2 pb-2.5 border-b border-emerald-500/30">
            <div className="space-y-0.5">
              <div className="flex items-center gap-2 flex-wrap">
                <span className="px-2 py-0.5 rounded bg-[#00ff9d] text-black text-[10px] font-black">
                  AI 검수 완료
                </span>
                <span className="text-xs font-extrabold text-[#00ff9d]">
                  {
                    REVIEW_TYPE_OPTIONS.find((t) => t.value === lastReviewedMeta.reviewType)
                      ?.label
                  }{' '}
                  결과 ({reviewResult.items.length}건)
                </span>
                {typeof reviewResult.overallScore === 'number' && (
                  <span className="px-2 py-0.5 rounded bg-[#092b20] border border-[#00ff9d]/50 text-[#00ff9d] text-[10px] font-bold">
                    완성도 지수: {reviewResult.overallScore}점
                  </span>
                )}
              </div>
              <p className="text-[10px] text-emerald-400/80">
                대상: <strong>{lastReviewedMeta.docTitle}</strong> | 모델:{' '}
                <strong>{lastReviewedMeta.model}</strong> | 시각: {lastReviewedMeta.timestamp}
              </p>
            </div>

            <div className="flex items-center gap-1.5 flex-wrap">
              <button
                type="button"
                onClick={handleCopySelectedSuggestions}
                className="px-2.5 py-1.5 rounded-lg bg-[#082b1f] hover:bg-[#00ff9d] text-[#00ff9d] hover:text-black border border-[#00ff9d]/70 text-xs font-extrabold flex items-center gap-1.5 transition-all cursor-pointer"
              >
                <Copy className="w-3.5 h-3.5" />
                <span>선택한 제안 복사</span>
              </button>
              <button
                type="button"
                onClick={handleCopyFullReport}
                className="px-3 py-1.5 rounded-lg bg-[#00ff9d] hover:bg-emerald-300 text-black text-xs font-extrabold flex items-center gap-1.5 transition-all cursor-pointer shadow-[0_0_12px_rgba(0,255,157,0.3)]"
              >
                <Copy className="w-3.5 h-3.5" />
                <span>검수 결과 전체 복사</span>
              </button>
            </div>
          </div>

          {/* 종합 요약 박스 */}
          <div className="p-2.5 rounded-lg bg-[#061813] border border-emerald-500/40 text-xs text-emerald-100 leading-relaxed flex items-start gap-2">
            <Info className="w-4 h-4 text-[#00ff9d] shrink-0 mt-0.5" />
            <div>
              <span className="font-bold text-[#00ff9d] mr-1.5">[종합 분석]</span>
              <span>{reviewResult.summary}</span>
            </div>
          </div>

          {/* 제안 항목 전체 선택 / 해제 컨트롤 */}
          {reviewResult.items.length > 0 && (
            <div className="flex items-center justify-between px-1 text-[11px] text-emerald-300">
              <div className="flex items-center gap-2">
                <RabbitCheckbox
                  checked={
                    reviewResult.items.length > 0 &&
                    reviewResult.items.every((it) => checkedItemIds[it.id])
                  }
                  onChange={(checked) => toggleAllItems(checked)}
                  label="모든 수정 제안 선택 / 해제 (체크한 항목만 선별 복사 가능)"
                />
              </div>
              <span className="text-[10px] text-emerald-400">
                선택됨: {reviewResult.items.filter((it) => checkedItemIds[it.id]).length} /{' '}
                {reviewResult.items.length}건
              </span>
            </div>
          )}

          {/* 항목별 상세 카드 리스트 */}
          {reviewResult.items.length === 0 ? (
            <div className="p-4 rounded-lg bg-[#061813] border border-emerald-500/30 text-center text-xs text-[#00ff9d] font-bold">
              발견된 오류나 충돌 사항이 없습니다. 원고가 현재 아카이브 설정 및 문법 기준에 잘 부합합니다!
            </div>
          ) : (
            <div className="space-y-2.5">
              {reviewResult.items.map((item, idx) => {
                const isChecked = !!checkedItemIds[item.id];
                return (
                  <div
                    key={item.id}
                    className={`p-3 rounded-lg border transition-all space-y-2 ${
                      isChecked
                        ? 'bg-[#061a14] border-[#00ff9d]/70 shadow-[0_0_12px_rgba(0,255,157,0.12)]'
                        : 'bg-[#04100c] border-emerald-900/70 opacity-80'
                    }`}
                  >
                    <div className="flex items-center justify-between gap-2 flex-wrap">
                      <div className="flex items-center gap-2">
                        <RabbitCheckbox
                          checked={isChecked}
                          onChange={(checked) => {
                            playBlip(720, 0.05);
                            setCheckedItemIds((prev) => ({
                              ...prev,
                              [item.id]: checked,
                            }));
                          }}
                        />
                        <span className="text-xs font-black text-[#00ff9d]">
                          #{idx + 1}
                        </span>
                        {renderSeverityBadge(item.severity, lastReviewedMeta.reviewType)}
                      </div>

                      <button
                        type="button"
                        onClick={async () => {
                          playBlip(800, 0.06);
                          await navigator.clipboard.writeText(item.suggestedText);
                          triggerCopyFeedback(`#${idx + 1} 수정 제안 문장이 복사되었습니다.`);
                        }}
                        className="px-2 py-0.5 rounded bg-[#082b1f] hover:bg-[#00ff9d] text-[#00ff9d] hover:text-black border border-emerald-500/50 text-[10px] font-bold flex items-center gap-1 cursor-pointer"
                      >
                        <Copy className="w-3 h-3" />
                        <span>제안 문장만 복사</span>
                      </button>
                    </div>

                    {/* 수정 전 / 수정 후 비교 그리드 */}
                    <div className="grid grid-cols-1 md:grid-cols-2 gap-2 text-xs">
                      <div className="p-2.5 rounded bg-[#030b08] border border-rose-500/35 space-y-1">
                        <div className="text-[10px] font-extrabold text-rose-300 flex items-center justify-between">
                          <span>
                            {lastReviewedMeta.reviewType === 'SETTING_CONFLICT'
                              ? '문제가 되는 원문 문장'
                              : '수정 전 (원문)'}
                          </span>
                        </div>
                        <p className="text-emerald-100/90 leading-relaxed whitespace-pre-wrap">
                          {item.originalText}
                        </p>
                      </div>

                      <div className="p-2.5 rounded bg-[#03120d] border border-[#00ff9d]/50 space-y-1">
                        <div className="text-[10px] font-extrabold text-[#00ff9d] flex items-center justify-between">
                          <span>
                            {lastReviewedMeta.reviewType === 'SETTING_CONFLICT'
                              ? '설정 반영 수정 제안'
                              : lastReviewedMeta.reviewType === 'EXPRESSION_POLISH'
                              ? '다듬은 대체 표현 제안'
                              : '수정 후 (교정안)'}
                          </span>
                        </div>
                        <p className="text-[#e2f8ea] font-semibold leading-relaxed whitespace-pre-wrap">
                          {item.suggestedText}
                        </p>
                      </div>
                    </div>

                    {/* 검수 사유 및 아카이브 근거 자료 표시 */}
                    <div className="pt-1 space-y-1 text-[11px]">
                      <div className="text-emerald-200/90">
                        <strong className="text-[#00ff9d] mr-1.5">• 설명 및 근거:</strong>
                        <span>{item.reason}</span>
                      </div>

                      {item.evidenceLore && (
                        <div className="p-2 rounded bg-[#04120e] border border-cyan-500/40 text-cyan-200 flex items-start gap-1.5">
                          <ShieldAlert className="w-3.5 h-3.5 text-cyan-400 shrink-0 mt-0.5" />
                          <div>
                            <strong className="text-cyan-300 mr-1">[참고 아카이브 설정 자료]</strong>
                            <span>{item.evidenceLore}</span>
                          </div>
                        </div>
                      )}
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </div>
      )}
    </div>
  );
};
