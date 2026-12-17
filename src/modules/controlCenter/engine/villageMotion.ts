// 중앙통제실 캐릭터 움직임 규칙: 일하는 친구만 계속 움직이고, 아무도 일하지 않으면 무작위로 한 번씩 움직인다.
// 어느 경우든 동시에 움직이는 캐릭터는 MAX_MOVING명까지다.

export const MAX_MOVING = 3;
export const WORK_ROTATE_MS = 10_000;
export const IDLE_GAP_MIN_MS = 3_000;
export const IDLE_GAP_MAX_MS = 12_000;

/** 일하는 친구가 MAX_MOVING명보다 많으면 차례(turn)마다 다음 묶음으로 넘어간다. */
export function pickWorkingWindow<T>(working: T[], turn: number): T[] {
  if (working.length <= MAX_MOVING) return working.slice();
  const start = (turn * MAX_MOVING) % working.length;
  return Array.from({ length: MAX_MOVING }, (_, i) => working[(start + i) % working.length]);
}

export interface VillageMotionOptions<T> {
  ids: T[];
  working: T[];
  cycleMs: (id: T) => number;
  onChange: (moving: T[]) => void;
  random?: () => number;
}

/** 움직임 예약을 시작한다. 돌려주는 함수를 부르면 남은 예약이 모두 취소된다. */
export function startVillageMotion<T>({
  ids,
  working,
  cycleMs,
  onChange,
  random = Math.random,
}: VillageMotionOptions<T>): () => void {
  const timers = new Set<ReturnType<typeof setTimeout>>();
  const later = (ms: number, run: () => void) => {
    const timer = setTimeout(() => {
      timers.delete(timer);
      run();
    }, ms);
    timers.add(timer);
  };
  const stop = () => {
    timers.forEach(clearTimeout);
    timers.clear();
  };

  if (working.length > 0) {
    const show = (turn: number) => {
      onChange(pickWorkingWindow(working, turn));
      if (working.length > MAX_MOVING) later(WORK_ROTATE_MS, () => show(turn + 1));
    };
    show(0);
    return stop;
  }

  // 대기: 자리(slot) MAX_MOVING개가 각자 "쉬기 → 한 명 골라 한 바퀴 → 쉬기"를 반복한다.
  const moving = new Set<T>();
  const runSlot = () => {
    const gap = IDLE_GAP_MIN_MS + random() * (IDLE_GAP_MAX_MS - IDLE_GAP_MIN_MS);
    later(gap, () => {
      const resting = ids.filter((id) => !moving.has(id));
      if (resting.length === 0) return runSlot();
      const id = resting[Math.floor(random() * resting.length)];
      moving.add(id);
      onChange([...moving]);
      later(cycleMs(id), () => {
        moving.delete(id);
        onChange([...moving]);
        runSlot();
      });
    });
  };
  onChange([]);
  for (let slot = 0; slot < Math.min(MAX_MOVING, ids.length); slot += 1) runSlot();
  return stop;
}
