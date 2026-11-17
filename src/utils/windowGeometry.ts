export function fitWindowPosition(
  position: {x: number; y: number},
  size: {width: number; height: number},
  viewport = {width: window.innerWidth, height: window.innerHeight}
): {x: number; y: number} {
  const margin = 6;
  const width = Math.min(size.width, Math.max(1, viewport.width - margin * 2));
  const height = Math.min(size.height, Math.max(1, viewport.height - 52));
  return {
    x: Math.round(Math.max(margin, Math.min(Number.isFinite(position.x) ? position.x : margin, viewport.width - width - margin))),
    y: Math.round(Math.max(margin, Math.min(Number.isFinite(position.y) ? position.y : margin, viewport.height - height - 52))),
  };
}
