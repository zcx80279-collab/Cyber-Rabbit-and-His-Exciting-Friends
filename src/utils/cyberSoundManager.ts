/**
 * CyberRabbitOS Global UI Click Sound Manager
 * Manages cyber_ui_click_v2.wav playback across all interactive OS elements.
 */

const CLICK_SOUND_URL = '/assets/aistudio/cyber_ui_click_v2_bcc91497.wav';
const CLICK_SOUND_VOLUME = 0.35;
const DEBOUNCE_MS = 70; // Prevent duplicate playback within 70ms

let isMuted = false;
let lastPlayTime = 0;
let audioContext: AudioContext | null = null;
let soundBuffer: AudioBuffer | null = null;
let isAudioContextLoading = false;

// Fallback HTMLAudioElement pool for instant availability
const AUDIO_POOL_SIZE = 4;
let audioPool: HTMLAudioElement[] = [];
let audioPoolIndex = 0;

function initAudioPool() {
  if (typeof window === 'undefined' || audioPool.length > 0) return;
  try {
    for (let i = 0; i < AUDIO_POOL_SIZE; i++) {
      const audio = new Audio(CLICK_SOUND_URL);
      audio.volume = CLICK_SOUND_VOLUME;
      audio.preload = 'auto';
      audioPool.push(audio);
    }
  } catch (err) {
    console.warn('[CyberSound] Audio pool init warning:', err);
  }
}

function getAudioContext(): AudioContext | null {
  if (typeof window === 'undefined') return null;
  if (!audioContext) {
    try {
      const AudioCtxClass = window.AudioContext || (window as any).webkitAudioContext;
      if (AudioCtxClass) {
        audioContext = new AudioCtxClass();
      }
    } catch {}
  }
  return audioContext;
}

// Pre-load and decode sound buffer for 0ms latency
async function loadSoundBuffer() {
  if (soundBuffer || isAudioContextLoading) return;
  const ctx = getAudioContext();
  if (!ctx) return;

  isAudioContextLoading = true;
  try {
    const res = await fetch(CLICK_SOUND_URL);
    const arrayBuffer = await res.arrayBuffer();
    soundBuffer = await ctx.decodeAudioData(arrayBuffer);
  } catch (err) {
    console.warn('[CyberSound] Web Audio buffer load fallback to audio pool:', err);
  } finally {
    isAudioContextLoading = false;
  }
}

/**
 * Update mute state synchronized with OS settings
 */
export function setGlobalSoundMuted(muted: boolean) {
  isMuted = muted;
  if (muted && audioContext && audioContext.state === 'running') {
    audioContext.suspend().catch(() => {});
  }
}

/**
 * Plays the global cyber UI click sound with deduplication and mute check
 */
export function playGlobalClickSound(force = false) {
  if (isMuted) return;

  const now = performance.now();
  if (!force && now - lastPlayTime < DEBOUNCE_MS) {
    return; // Ignore duplicate within debounce window
  }
  lastPlayTime = now;

  if (!soundBuffer && !isAudioContextLoading) void loadSoundBuffer();

  // 1. Try Web Audio buffer source (lowest latency, immune to tag limits)
  const ctx = getAudioContext();
  if (ctx && soundBuffer) {
    try {
      if (ctx.state === 'suspended') {
        ctx.resume().catch(() => {});
      }
      const source = ctx.createBufferSource();
      const gainNode = ctx.createGain();
      gainNode.gain.setValueAtTime(CLICK_SOUND_VOLUME, ctx.currentTime);
      source.buffer = soundBuffer;
      source.connect(gainNode);
      gainNode.connect(ctx.destination);
      source.onended = () => {source.disconnect(); gainNode.disconnect();};
      source.start(0);
      return;
    } catch {
      // Fallback below
    }
  }

  // 2. Fallback using Audio element pool
  try {
    if (audioPool.length === 0) {
      initAudioPool();
    }
    const audio = audioPool[audioPoolIndex % audioPool.length];
    audioPoolIndex++;
    if (audio) {
      audio.currentTime = 0;
      audio.volume = CLICK_SOUND_VOLUME;
      audio.play().catch(() => {});
    }
  } catch {}
}

// Track pointer position on pointerdown to distinguish click from drag
let pointerDownPos = { x: 0, y: 0 };

function handleGlobalPointerDown(e: PointerEvent | MouseEvent) {
  pointerDownPos = { x: e.clientX, y: e.clientY };

  // Create/decode Web Audio only inside a user gesture, avoiding autoplay warnings at boot.
  if (!soundBuffer && !isAudioContextLoading) void loadSoundBuffer();

  // Resume Web Audio Context if suspended
  if (audioContext && audioContext.state === 'suspended') {
    audioContext.resume().catch(() => {});
  }
}

const TEXT_INPUT_SELECTOR =
  'input:not([type="button"]):not([type="submit"]):not([type="checkbox"]):not([type="radio"]):not([type="image"]):not([type="reset"]), textarea, [contenteditable="true"]';

const INTERACTIVE_SELECTORS = [
  'button',
  'a[href]',
  'input[type="button"]',
  'input[type="submit"]',
  'input[type="checkbox"]',
  'input[type="radio"]',
  'input[type="image"]',
  'input[type="reset"]',
  'select',
  'option',
  'summary',
  '[role="button"]',
  '[role="checkbox"]',
  '[role="switch"]',
  '[role="tab"]',
  '[role="menuitem"]',
  '[role="link"]',
  '.rabbit-checkbox-container',
  '.rabbit-checkbox',
  '.rabbit-checkbox-wrapper',
  '.cyber-interactive',
  '.interior-button',
  '.interior-nav-item',
  '.archive-hero-open',
  '.desktop-icon',
  '.cyber-start-button',
  '.cyber-taskbar-tabs button',
  '.cyber-start-entries button',
  '.cyber-window-quick-close',
  '.window-control-btn',
  '[data-interactive="true"]',
  '[data-clickable="true"]',
  '[data-start-entry]',
  '[data-taskbar-window]',
  '[data-desktop-icon]',
].join(', ');

/**
 * Checks if target is an interactive UI control
 */
function isInteractiveControl(target: EventTarget | null): boolean {
  if (!target || !(target instanceof Element)) return false;

  // Never play on text input / textarea / editable areas
  if (target.closest(TEXT_INPUT_SELECTOR)) return false;

  if (target.closest(INTERACTIVE_SELECTORS)) {
    return true;
  }

  // Check ancestor tree up to 4 levels for pointer cursor class without forcing style recalc
  let el: Element | null = target;
  let depth = 0;
  while (el && depth < 4 && el !== document.body) {
    if (el.classList.contains('cursor-pointer') || el.classList.contains('cyber-interactive')) {
      return true;
    }
    el = el.parentElement;
    depth++;
  }

  return false;
}

function handleGlobalClick(e: MouseEvent) {
  // Only handle trusted user events
  if (!e.isTrusted && !e.clientX && !e.clientY) return;

  // If user dragged more than 8 pixels, treat as drag (not a discrete click)
  const dist = Math.hypot(e.clientX - pointerDownPos.x, e.clientY - pointerDownPos.y);
  if (e.detail !== 0 && dist > 8) {
    return;
  }

  if (isInteractiveControl(e.target)) {
    playGlobalClickSound();
  }
}

/**
 * Plays a distinct cyber sound effect based on notification importance level (1, 2, or 3)
 */
export function playNotificationSound(level: 1 | 2 | 3) {
  if (isMuted) return;
  const ctx = getAudioContext();
  if (!ctx) return;

  try {
    if (ctx.state === 'suspended') {
      ctx.resume().catch(() => {});
    }
    const now = ctx.currentTime;
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();

    osc.connect(gain);
    gain.connect(ctx.destination);

    if (level === 1) {
      // Level 1: Clean single chime (880Hz sine)
      osc.type = 'sine';
      osc.frequency.setValueAtTime(880, now);
      gain.gain.setValueAtTime(0.2, now);
      gain.gain.exponentialRampToValueAtTime(0.001, now + 0.15);
      osc.start(now);
      osc.stop(now + 0.15);
    } else if (level === 2) {
      // Level 2: Double chirp warning (660Hz -> 880Hz triangle)
      osc.type = 'triangle';
      osc.frequency.setValueAtTime(660, now);
      osc.frequency.setValueAtTime(880, now + 0.1);
      gain.gain.setValueAtTime(0.25, now);
      gain.gain.exponentialRampToValueAtTime(0.001, now + 0.25);
      osc.start(now);
      osc.stop(now + 0.25);
    } else {
      // Level 3: Urgent multi-tone alert (520Hz -> 780Hz -> 1040Hz square)
      osc.type = 'square';
      osc.frequency.setValueAtTime(520, now);
      osc.frequency.setValueAtTime(780, now + 0.08);
      osc.frequency.setValueAtTime(1040, now + 0.16);
      gain.gain.setValueAtTime(0.3, now);
      gain.gain.exponentialRampToValueAtTime(0.001, now + 0.35);
      osc.start(now);
      osc.stop(now + 0.35);
    }
  } catch (err) {
    console.warn('[CyberSound] Notification sound warning:', err);
  }
}

/**
 * Initializes global event listener for CyberRabbitOS
 */
let isInitialized = false;

export function initGlobalClickSoundListener(): () => void {
  if (typeof window === 'undefined') return () => {};
  if (isInitialized) return () => {};

  isInitialized = true;
  initAudioPool();

  // Use capture phase so we catch clicks even if child stops propagation
  window.addEventListener('pointerdown', handleGlobalPointerDown, { capture: true, passive: true });
  window.addEventListener('click', handleGlobalClick, { capture: true, passive: true });

  return () => {
    isInitialized = false;
    window.removeEventListener('pointerdown', handleGlobalPointerDown, { capture: true });
    window.removeEventListener('click', handleGlobalClick, { capture: true });
  };
}
