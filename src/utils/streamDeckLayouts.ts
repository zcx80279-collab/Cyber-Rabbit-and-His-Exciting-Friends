import type { DeckThemeId } from "./streamDeckState";

export interface StreamDeckFolderContentBox {
  x: number;
  y: number;
  w: number;
  h: number;
}

export interface StreamDeckSlotLayout {
  slot: string;
  x: number;
  y: number;
  w: number;
  h: number;
  contentBox?: StreamDeckFolderContentBox;
}

export interface StreamDeckWindowControlBox {
  x: number;
  y: number;
  w: number;
  h: number;
}

export interface StreamDeckWindowControlsLayout {
  minimize: StreamDeckWindowControlBox;
  maximize: StreamDeckWindowControlBox;
  close: StreamDeckWindowControlBox;
}

export const STREAM_DECK_WINDOW_CONTROL_LAYOUTS: Record<DeckThemeId, StreamDeckWindowControlsLayout> = {
  // theme1_approx.png (824x447): glyphs centered at y=6.38%, x=88.96% / 92.66% / 96.42%
  theme1: {
    minimize: { x: 87.32, y: 3.36, w: 3.28, h: 6.04 },
    maximize: { x: 91.02, y: 3.36, w: 3.28, h: 6.04 },
    close: { x: 94.78, y: 3.36, w: 3.28, h: 6.04 },
  },
  // theme2_approx.png (820x447): glyphs centered at y=7.27%, x=90.91% / 94.45% / 97.93%
  theme2: {
    minimize: { x: 89.33, y: 4.36, w: 3.17, h: 5.82 },
    maximize: { x: 92.87, y: 4.36, w: 3.17, h: 5.82 },
    close: { x: 96.34, y: 4.36, w: 3.17, h: 5.82 },
  },
  // theme3_approx.png (902x470): glyphs centered at y=7.90%, x=91.19% / 94.51% / 97.73%
  theme3: {
    minimize: { x: 89.69, y: 5.03, w: 3.0, h: 5.74 },
    maximize: { x: 93.01, y: 5.03, w: 3.0, h: 5.74 },
    close: { x: 96.23, y: 5.03, w: 3.0, h: 5.74 },
  },
};

export interface OfficialCustomPageLayout {
  id: 'custom-page-1' | 'custom-page-2' | 'custom-page-3';
  themeId: DeckThemeId;
  pageNumber: number;
  label: string;
  description: string;
}

export const STREAM_DECK_THEME_LAYOUTS: Record<DeckThemeId, StreamDeckSlotLayout[]> = {
  "theme1": [
    {
      "slot": "browser",
      "x": 26.092,
      "y": 24.609,
      "w": 16.383,
      "h": 18.121
    },
    {
      "slot": "draw",
      "x": 43.204,
      "y": 25.951,
      "w": 13.228,
      "h": 16.555
    },
    {
      "slot": "3d",
      "x": 57.282,
      "y": 24.385,
      "w": 12.743,
      "h": 18.121
    },
    {
      "slot": "video",
      "x": 70.874,
      "y": 25.951,
      "w": 13.35,
      "h": 16.779
    },
    {
      "slot": "setting",
      "x": 85.073,
      "y": 25.28,
      "w": 12.5,
      "h": 17.45
    },
    {
      "slot": "audio",
      "x": 27.67,
      "y": 44.519,
      "w": 14.199,
      "h": 15.884
    },
    {
      "slot": "game",
      "x": 42.84,
      "y": 44.295,
      "w": 13.714,
      "h": 16.107
    },
    {
      "slot": "folder",
      "x": 57.403,
      "y": 44.295,
      "w": 12.743,
      "h": 16.107
    },
    {
      "slot": "note",
      "x": 71.238,
      "y": 44.519,
      "w": 12.743,
      "h": 15.884
    },
    {
      "slot": "download",
      "x": 84.951,
      "y": 44.295,
      "w": 12.379,
      "h": 16.107
    },
    {
      "slot": "web",
      "x": 28.641,
      "y": 61.969,
      "w": 13.35,
      "h": 15.884
    },
    {
      "slot": "link",
      "x": 42.961,
      "y": 62.192,
      "w": 13.107,
      "h": 15.66
    },
    {
      "slot": "macro",
      "x": 57.039,
      "y": 61.969,
      "w": 13.714,
      "h": 15.884
    },
    {
      "slot": "apps",
      "x": 71.602,
      "y": 62.192,
      "w": 12.864,
      "h": 15.66
    },
    {
      "slot": "power",
      "x": 85.68,
      "y": 61.074,
      "w": 11.893,
      "h": 18.121
    }
  ],
  "theme2": [
    {
      "slot": "browser",
      "x": 18.537,
      "y": 19.016,
      "w": 21.829,
      "h": 23.49
    },
    {
      "slot": "draw",
      "x": 41.585,
      "y": 25.28,
      "w": 13.902,
      "h": 17.673
    },
    {
      "slot": "3d",
      "x": 56.585,
      "y": 25.951,
      "w": 14.268,
      "h": 17.002
    },
    {
      "slot": "video",
      "x": 72.073,
      "y": 25.503,
      "w": 15,
      "h": 17.226
    },
    {
      "slot": "setting",
      "x": 88.293,
      "y": 32.886,
      "w": 11.707,
      "h": 18.568
    },
    {
      "slot": "audio",
      "x": 24.268,
      "y": 44.743,
      "w": 17.195,
      "h": 16.779
    },
    {
      "slot": "game",
      "x": 42.561,
      "y": 44.966,
      "w": 14.024,
      "h": 16.555
    },
    {
      "slot": "folder",
      "x": 57.805,
      "y": 45.19,
      "w": 13.659,
      "h": 16.331
    },
    {
      "slot": "note",
      "x": 72.561,
      "y": 44.966,
      "w": 14.512,
      "h": 16.331
    },
    {
      "slot": "download",
      "x": 88.415,
      "y": 53.468,
      "w": 11.585,
      "h": 14.541
    },
    {
      "slot": "web",
      "x": 29.024,
      "y": 63.758,
      "w": 13.171,
      "h": 16.107
    },
    {
      "slot": "link",
      "x": 43.293,
      "y": 63.982,
      "w": 12.561,
      "h": 15.884
    },
    {
      "slot": "macro",
      "x": 56.951,
      "y": 63.758,
      "w": 14.146,
      "h": 16.107
    },
    {
      "slot": "apps",
      "x": 72.317,
      "y": 63.535,
      "w": 14.756,
      "h": 16.331
    },
    {
      "slot": "power",
      "x": 89.512,
      "y": 67.338,
      "w": 10.122,
      "h": 18.568
    }
  ],
  "theme3": [
    {
      "slot": "browser",
      "x": 22.949,
      "y": 27.447,
      "w": 14.191,
      "h": 17.872
    },
    {
      "slot": "draw",
      "x": 38.137,
      "y": 27.66,
      "w": 13.525,
      "h": 17.66
    },
    {
      "slot": "3d",
      "x": 52.661,
      "y": 28.936,
      "w": 13.415,
      "h": 16.383
    },
    {
      "slot": "video",
      "x": 67.073,
      "y": 27.872,
      "w": 13.636,
      "h": 17.66
    },
    {
      "slot": "setting",
      "x": 81.707,
      "y": 28.936,
      "w": 13.636,
      "h": 16.596
    },
    {
      "slot": "audio",
      "x": 23.06,
      "y": 47.021,
      "w": 13.858,
      "h": 15.745
    },
    {
      "slot": "game",
      "x": 37.916,
      "y": 47.021,
      "w": 13.636,
      "h": 15.745
    },
    {
      "slot": "folder",
      "x": 52.55,
      "y": 47.234,
      "w": 13.636,
      "h": 15.745
    },
    {
      "slot": "note",
      "x": 67.295,
      "y": 47.234,
      "w": 13.525,
      "h": 15.745
    },
    {
      "slot": "download",
      "x": 81.929,
      "y": 47.234,
      "w": 13.636,
      "h": 15.745
    },
    {
      "slot": "web",
      "x": 24.058,
      "y": 64.681,
      "w": 13.304,
      "h": 15.957
    },
    {
      "slot": "link",
      "x": 38.47,
      "y": 64.894,
      "w": 13.304,
      "h": 15.745
    },
    {
      "slot": "macro",
      "x": 52.882,
      "y": 64.894,
      "w": 13.636,
      "h": 15.745
    },
    {
      "slot": "apps",
      "x": 67.627,
      "y": 64.894,
      "w": 13.525,
      "h": 15.957
    },
    {
      "slot": "power",
      "x": 82.262,
      "y": 65.106,
      "w": 13.415,
      "h": 15.745
    }
  ]
};

export const STREAM_DECK_OFFICIAL_LAYOUTS: Record<'custom-page-1' | 'custom-page-2' | 'custom-page-3', OfficialCustomPageLayout> = {
  'custom-page-1': {
    id: 'custom-page-1',
    themeId: 'theme1',
    pageNumber: 1,
    label: '커스텀 페이지 1 (디지털 가든)',
    description: '드러누워 있는 토끼 메인 레이아웃',
  },
  'custom-page-2': {
    id: 'custom-page-2',
    themeId: 'theme2',
    pageNumber: 2,
    label: '커스텀 페이지 2 (나이트 스카이라인)',
    description: '상단 폴더 탭 및 사이버 HUD 카드 재배치 레이아웃',
  },
  'custom-page-3': {
    id: 'custom-page-3',
    themeId: 'theme3',
    pageNumber: 3,
    label: '커스텀 페이지 3 (사쿠라 스트림덱)',
    description: '벚꽃 · 랩톱 토끼 5×3 폴더 레이아웃',
  },
};

export function getSlotContentBox(
  themeId: DeckThemeId,
  slot: string
): StreamDeckFolderContentBox {
  if (themeId === 'theme1') {
    if (slot === 'power') {
      return { x: 12, y: 12, w: 76, h: 76 };
    }
    return { x: 4, y: 10, w: 92, h: 86 };
  }

  if (themeId === 'theme2') {
    if (slot === 'browser') {
      return { x: 4, y: 17, w: 92, h: 79 };
    }
    if (slot === 'power') {
      return { x: 11, y: 12, w: 78, h: 76 };
    }
    if (slot === 'setting' || slot === 'download') {
      return { x: 6, y: 7, w: 88, h: 89 };
    }
    return { x: 4, y: 7, w: 92, h: 89 };
  }

  // theme3
  if (slot === 'browser' || slot === 'draw' || slot === 'video') {
    return { x: 4, y: 12.5, w: 92, h: 83.5 };
  }
  if (slot === 'setting') {
    return { x: 4, y: 10.5, w: 92, h: 85.5 };
  }
  return { x: 4, y: 9.5, w: 92, h: 86.5 };
}
