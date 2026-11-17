/**
 * 브라우저 내장 경량 AI 이미지 자동 분류 엔진 (무설치 CDN MobileNet + 캔버스 시각 특징 하이브리드 분석)
 * 외부 API 키 없이 브라우저에서 직접 구동되며, 이미지를
 * '캐릭터' | '배경' | '스크린샷' | '일러스트' | '미분류' 중 가장 점수가 높은 1개 카테고리로 매핑합니다.
 */

export type PhotoCategory =
  | 'character'
  | 'background'
  | 'screenshot'
  | 'unclassified';

export const PHOTO_CATEGORY_LABELS: Record<PhotoCategory, string> = {
  character: '캐릭터',
  background: '배경',
  screenshot: '스크린샷',
  unclassified: '미분류',
};

export interface AiClassificationResult {
  category: PhotoCategory;
  categoryLabel: string;
  confidence: number; // 0 ~ 100
  scores: Record<Exclude<PhotoCategory, 'unclassified'>, number>;
  modelSource: 'mobilenet+vision' | 'vision-engine';
}

// CDN 스크립트 동적 로더 (TensorFlow.js + MobileNet)
let mobilenetModelPromise: Promise<any | null> | null = null;

function loadScriptOnce(src: string): Promise<void> {
  return new Promise((resolve, reject) => {
    const existing = document.querySelector(`script[src="${src}"]`) as HTMLScriptElement | null;
    if (existing) {
      if ((existing as any).__loaded) {
        resolve();
        return;
      }
      existing.addEventListener('load', () => resolve(), { once: true });
      existing.addEventListener('error', () => reject(new Error(`Failed to load ${src}`)), {
        once: true,
      });
      return;
    }
    const script = document.createElement('script');
    script.src = src;
    script.async = true;
    script.crossOrigin = 'anonymous';
    script.onload = () => {
      (script as any).__loaded = true;
      resolve();
    };
    script.onerror = () => reject(new Error(`Failed to load ${src}`));
    document.head.appendChild(script);
  });
}

export async function getLightweightMobileNet(): Promise<any | null> {
  if (mobilenetModelPromise) return mobilenetModelPromise;

  mobilenetModelPromise = (async () => {
    try {
      const win = window as any;
      if (!win.tf) {
        await Promise.race([
          loadScriptOnce('https://cdn.jsdelivr.net/npm/@tensorflow/tfjs@4.17.0/dist/tf.min.js'),
          new Promise((_, rej) => setTimeout(() => rej(new Error('TFJS timeout')), 6500)),
        ]);
      }
      if (!win.mobilenet) {
        await Promise.race([
          loadScriptOnce(
            'https://cdn.jsdelivr.net/npm/@tensorflow-models/mobilenet@2.1.1/dist/mobilenet.min.js'
          ),
          new Promise((_, rej) => setTimeout(() => rej(new Error('MobileNet timeout')), 6500)),
        ]);
      }
      if (win.mobilenet && typeof win.mobilenet.load === 'function') {
        const model = await Promise.race([
          win.mobilenet.load({ version: 2, alpha: 0.5 }),
          new Promise((_, rej) => setTimeout(() => rej(new Error('Model init timeout')), 8000)),
        ]);
        return model;
      }
      return null;
    } catch {
      return null;
    }
  })();

  return mobilenetModelPromise;
}

function loadImageElement(url: string): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.crossOrigin = 'anonymous';
    img.onload = () => resolve(img);
    img.onerror = (e) => reject(e);
    img.src = url;
  });
}

function rgbToHsl(r: number, g: number, b: number): [number, number, number] {
  r /= 255;
  g /= 255;
  b /= 255;
  const max = Math.max(r, g, b);
  const min = Math.min(r, g, b);
  let h = 0;
  let s = 0;
  const l = (max + min) / 2;

  if (max !== min) {
    const d = max - min;
    s = l > 0.5 ? d / (2 - max - min) : d / (max + min);
    switch (max) {
      case r:
        h = (g - b) / d + (g < b ? 6 : 0);
        break;
      case g:
        h = (b - r) / d + 2;
        break;
      case b:
        h = (r - g) / d + 4;
        break;
    }
    h /= 6;
  }
  return [h * 360, s, l];
}

/**
 * 단일 이미지를 분석하여 '캐릭터' | '배경' | '스크린샷' | '일러스트' | '미분류' 중 하나로 판별
 */
export async function classifySingleImage(
  imageUrl: string,
  fileName = '',
  relativePath = ''
): Promise<AiClassificationResult> {
  const scores = {
    character: 0.2,
    background: 0.2,
    screenshot: 0.2,
  };

  let modelSource: 'mobilenet+vision' | 'vision-engine' = 'vision-engine';

  try {
    const img = await loadImageElement(imageUrl);
    const naturalW = img.naturalWidth || img.width || 256;
    const naturalH = img.naturalHeight || img.height || 256;
    const aspect = naturalW / Math.max(1, naturalH);

    // 1. MobileNet 추론 (로드 가능한 경우)
    const model = await getLightweightMobileNet();
    if (model) {
      try {
        const predictions: Array<{ className: string; probability: number }> =
          await model.classify(img, 5);
        if (predictions && predictions.length > 0) {
          modelSource = 'mobilenet+vision';
          for (const pred of predictions) {
            const label = pred.className.toLowerCase();
            const prob = pred.probability;

            // 스크린샷 / 모니터 / UI 관련 키워드
            if (
              /web site|website|monitor|screen|television|notebook|laptop|desktop computer|menu|scoreboard|digital clock|oscilloscope|cash machine|hand-held computer|cellular telephone|comic book|book jacket|packet|envelope/.test(
                label
              )
            ) {
              scores.screenshot += prob * 0.65;
            }

            // 배경 / 자연 / 건축 / 풍경 관련 키워드
            if (
              /alp|valley|volcano|seashore|lakeside|promontory|cliff|coral reef|sandbar|geyser|forest|Castle|palace|monastery|church|mosque|stupa|planetarium|greenhouse|bridge|viaduct|dam|dock|pier|boathouse|fountain|park|street|mountain|sky|cloud|sunset|stage|library|restaurant|cinema|theater|home theater|patio|courtyard/.test(
                label
              )
            ) {
              scores.background += prob * 0.65;
            }

            // 캐릭터 / 인물 / 의상 / 코스튬 / 동물형 캐릭터 키워드
            if (
              /wig|mask|feather boa|kimono|miniskirt|gown|suit|cloak|abaya|academic gown|apron|bikini|brassiere|cardigan|coat|cowboy hat|crown|diadem|helmet|crash helmet|gasmask|shield|cuirass|breastplate|armor|groom|bridegroom|scuba diver|ballplayer|hare|rabbit|angora|wood rabbit|fox|cat|tabby|persian cat|siamese cat|Egyptian cat|toy|doll|teddy|action figure/.test(
                label
              )
            ) {
              scores.character += prob * 0.6;
            }

            // 일러스트 / 아트웍 / 포스터 관련 키워드 -> 배경 또는 미분류로 분산
            if (
              /comic book|book jacket|jigsaw puzzle|stained glass|velvet|tapestry|pinwheel|balloon|firework|spotlight|neon|torch|jack-o'-lantern|umbrella|parachute/.test(
                label
              )
            ) {
              scores.background += prob * 0.25;
            }
          }
        }
      } catch {
        // MobileNet 추론 실패 시 캔버스 비전 분석으로 계속 진행
      }
    }

    // 2. 캔버스 픽셀/구도/엣지/색상 분포 정밀 분석 (96x96 샘플링)
    const size = 96;
    const canvas = document.createElement('canvas');
    canvas.width = size;
    canvas.height = size;
    const ctx = canvas.getContext('2d');

    if (ctx) {
      ctx.drawImage(img, 0, 0, size, size);
      const { data } = ctx.getImageData(0, 0, size, size);

      let centerVariance = 0;
      let outerVariance = 0;
      let centerCount = 0;
      let outerCount = 0;

      let skinLikePixels = 0;
      let vividPixels = 0;
      let darkUiPixels = 0;
      let lightUiPixels = 0;
      let skyTopPixels = 0;
      let groundBottomPixels = 0;
      let sharpAxisAlignedEdges = 0;
      let lineArtContrastEdges = 0;
      let transparentPixels = 0;

      const totalPixels = size * size;
      const quantColors = new Set<number>();

      for (let y = 0; y < size; y++) {
        for (let x = 0; x < size; x++) {
          const idx = (y * size + x) * 4;
          const r = data[idx];
          const g = data[idx + 1];
          const b = data[idx + 2];
          const a = data[idx + 3];

          if (a < 40) {
            transparentPixels++;
            continue;
          }

          // 양자화 색상 수 측정
          const qr = r >> 5;
          const qg = g >> 5;
          const qb = b >> 5;
          quantColors.add((qr << 6) | (qg << 3) | qb);

          const [h, s, l] = rgbToHsl(r, g, b);

          // 캐릭터 피부톤 / 파스텔 인물 톤 감지
          if (
            (h >= 5 && h <= 45 && s >= 0.15 && s <= 0.68 && l >= 0.35 && l <= 0.92) ||
            (h >= 330 && s >= 0.12 && s <= 0.55 && l >= 0.55 && l <= 0.92)
          ) {
            skinLikePixels++;
          }

          // 고채도 네온/애니메이션/일러스트 컬러 감지
          if (s >= 0.62 && l >= 0.22 && l <= 0.82) {
            vividPixels++;
          }

          // 다크/라이트 단색 UI 배경 감지 (스크린샷 특징)
          if (s < 0.12 && (l < 0.14 || l > 0.92)) {
            if (l < 0.14) darkUiPixels++;
            else lightUiPixels++;
          }

          // 상단 하늘/네온 대기권, 하단 지면/풍경 분포 (배경 특징)
          if (y < size * 0.35 && ((h >= 175 && h <= 255 && l >= 0.25) || (s < 0.25 && l > 0.6))) {
            skyTopPixels++;
          }
          if (y > size * 0.6 && ((h >= 65 && h <= 165) || (h >= 15 && h <= 50 && s < 0.5))) {
            groundBottomPixels++;
          }

          // 인접 픽셀과의 수평/수직 엣지 분석
          if (x < size - 1 && y < size - 1) {
            const rightIdx = (y * size + (x + 1)) * 4;
            const downIdx = ((y + 1) * size + x) * 4;
            const diffX =
              Math.abs(r - data[rightIdx]) +
              Math.abs(g - data[rightIdx + 1]) +
              Math.abs(b - data[rightIdx + 2]);
            const diffY =
              Math.abs(r - data[downIdx]) +
              Math.abs(g - data[downIdx + 1]) +
              Math.abs(b - data[downIdx + 2]);

            const edgeMag = (diffX + diffY) / 6;

            // 중앙 피사체 집중도 vs 외곽 집중도
            const isCenter = x >= size * 0.23 && x <= size * 0.77 && y >= size * 0.15 && y <= size * 0.85;
            if (isCenter) {
              centerVariance += edgeMag;
              centerCount++;
            } else {
              outerVariance += edgeMag;
              outerCount++;
            }

            // 수직/수평 직선 UI 테두리 또는 텍스트 엣지 (스크린샷 특징)
            if ((diffX > 180 && diffY < 12) || (diffY > 180 && diffX < 12)) {
              sharpAxisAlignedEdges++;
            }

            // 셀 애니메이션/일러스트 외곽선(선화) 대비
            if (edgeMag > 42 && s > 0.35) {
              lineArtContrastEdges++;
            }
          }
        }
      }

      const avgCenterEdge = centerVariance / Math.max(1, centerCount);
      const avgOuterEdge = outerVariance / Math.max(1, outerCount);
      const centerFocusRatio = avgCenterEdge / Math.max(1, avgOuterEdge);

      const transparentRatio = transparentPixels / totalPixels;
      const skinRatio = skinLikePixels / totalPixels;
      const vividRatio = vividPixels / totalPixels;
      const uiFlatRatio = (darkUiPixels + lightUiPixels) / totalPixels;
      const sharpRectRatio = sharpAxisAlignedEdges / totalPixels;
      const lineArtRatio = lineArtContrastEdges / totalPixels;
      const colorDiversity = quantColors.size / 220; // 0 ~ 1+

      // --- 카테고리별 비전 스코어 합산 ---

      // (A) 캐릭터 (Character):
      // - 투명 배경 스탠딩 일러스트이거나, 중앙 피사체 집중도가 높거나, 세로형 포트레이트 비율, 피부/인물 톤 포함
      if (transparentRatio > 0.08) {
        scores.character += 0.48;
      }
      if (aspect < 0.88) {
        // 세로형 포트레이트
        scores.character += 0.24;
      } else if (aspect >= 0.88 && aspect <= 1.15) {
        // 정방형 프로필/아바타
        scores.character += 0.2;
      }
      if (centerFocusRatio > 1.32) {
        scores.character += Math.min(0.32, (centerFocusRatio - 1.0) * 0.28);
      }
      if (skinRatio >= 0.04 && skinRatio <= 0.48) {
        scores.character += 0.22;
      }

      // (B) 배경 (Background):
      // - 와이드 가로형 비율 (16:9, 21:9 등), 외곽까지 고르게 분포된 디테일, 상단 하늘/하단 지면 분포
      if (aspect >= 1.45) {
        scores.background += 0.28;
      }
      if (centerFocusRatio < 1.15 && avgOuterEdge > 12) {
        scores.background += 0.25;
      }
      if (skyTopPixels / (size * size * 0.35) > 0.28 && groundBottomPixels / (size * size * 0.4) > 0.22) {
        scores.background += 0.28;
      }
      if (transparentRatio < 0.01 && aspect >= 1.3 && skinRatio < 0.06) {
        scores.background += 0.16;
      }

      // (C) 스크린샷 (Screenshot):
      // - 평탄한 UI 여백(다크/라이트), 직선형 UI/텍스트 경계선, 16:9 / 16:10 모니터 또는 모바일 세로 화면 비율
      if (sharpRectRatio > 0.022 && uiFlatRatio > 0.28) {
        scores.screenshot += 0.42;
      } else if (sharpRectRatio > 0.015 && uiFlatRatio > 0.18) {
        scores.screenshot += 0.24;
      }
      const isStandardScreenAspect =
        Math.abs(aspect - 16 / 9) < 0.06 ||
        Math.abs(aspect - 16 / 10) < 0.06 ||
        Math.abs(aspect - 9 / 16) < 0.06;
      if (isStandardScreenAspect && uiFlatRatio > 0.24) {
        scores.screenshot += 0.18;
      }

      // --- 일러스트 특징을 배경 점수에 일부 반영 (아트웍 형태의 배경) ---
      if (vividRatio > 0.18 || lineArtRatio > 0.045) {
        scores.background += 0.15;
      }
    }

    // 3. 파일명/경로 보조 힌트 (시각 점수가 경합할 때 가중치 보정)
    const hintText = `${fileName} ${relativePath}`.toLowerCase();
    if (/screen|shot|capture|캡처|스크린샷| 스샷|ui_|hud_|window/.test(hintText)) {
      scores.screenshot += 0.35;
    }
    if (/char|character|portrait|face|avatar|standing|캐릭터|인물|프로필|스탠딩|버니|토끼/.test(hintText)) {
      scores.character += 0.3;
    }
    if (/bg|background|landscape|scenery|stage|city|배경|풍경|배경화면|월페이퍼|wallpaper/.test(hintText)) {
      scores.background += 0.32;
    }
    if (/illust|art|concept|keyvisual|poster|일러스트|컨셉아트|화보|아트워크/.test(hintText)) {
      scores.background += 0.2;
    }
  } catch {
    return {
      category: 'unclassified',
      categoryLabel: PHOTO_CATEGORY_LABELS.unclassified,
      confidence: 0,
      scores,
      modelSource,
    };
  }

  // 최고 점수 카테고리 및 차순위 점수 비교
  const entries = (Object.entries(scores) as Array<[Exclude<PhotoCategory, 'unclassified'>, number]>).sort(
    (a, b) => b[1] - a[1]
  );

  const [bestCat, bestScore] = entries[0];
  const [, secondScore] = entries[1];
  const scoreMargin = bestScore - secondScore;

  // 점수가 너무 낮거나 1위와 2위의 격차가 너무 작아 모호한 경우 '미분류' 처리
  if (bestScore < 0.42 || scoreMargin < 0.04) {
    const conf = Math.min(60, Math.round(bestScore * 65));
    return {
      category: 'unclassified',
      categoryLabel: PHOTO_CATEGORY_LABELS.unclassified,
      confidence: conf,
      scores,
      modelSource,
    };
  }

  const normalizedConfidence = Math.min(
    99,
    Math.max(64, Math.round(58 + bestScore * 32 + scoreMargin * 25))
  );

  return {
    category: bestCat,
    categoryLabel: PHOTO_CATEGORY_LABELS[bestCat],
    confidence: normalizedConfidence,
    scores,
    modelSource,
  };
}
