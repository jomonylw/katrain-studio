/** Board hover point, shared without triggering re-renders (used by the `?` shortcut). */
let hoveredPoint: [number, number] | null = null;

export function setHoveredPoint(point: [number, number] | null): void {
  hoveredPoint = point;
}

export function getHoveredPoint(): [number, number] | null {
  return hoveredPoint;
}