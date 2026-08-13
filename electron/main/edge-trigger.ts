import type { Display, Point, Rectangle } from 'electron';

const SIDEBAR_HEIGHT_RATIO = 0.9;
const EDGE_WIDTH_PX = 2;

export function sidebarVerticalBounds(workArea: Rectangle): { y: number; height: number } {
  const height = Math.round(workArea.height * SIDEBAR_HEIGHT_RATIO);
  return {
    y: workArea.y + Math.round((workArea.height - height) / 2),
    height,
  };
}

export function isPointInSidebarTriggerZone(point: Point, display: Display): boolean {
  const rightEdge = display.bounds.x + display.bounds.width;
  const vertical = sidebarVerticalBounds(display.workArea);
  return (
    point.x >= rightEdge - EDGE_WIDTH_PX &&
    point.x <= rightEdge + 1 &&
    point.y >= vertical.y &&
    point.y < vertical.y + vertical.height
  );
}

export class EdgeTriggerController {
  private enteredAt: number | null = null;
  private armed = true;
  private suppressedUntil = 0;

  constructor(private readonly dwellMs: number) {}

  shouldOpen(inTriggerZone: boolean, canOpen: boolean, now: number): boolean {
    if (!inTriggerZone) {
      this.enteredAt = null;
      this.armed = true;
      return false;
    }
    if (!canOpen || !this.armed || now < this.suppressedUntil) {
      this.enteredAt = null;
      return false;
    }
    if (this.enteredAt === null) {
      this.enteredAt = now;
      return false;
    }
    if (now - this.enteredAt < this.dwellMs) return false;

    this.enteredAt = null;
    this.armed = false;
    return true;
  }

  suppressUntilPointerLeaves(now: number, cooldownMs: number): void {
    this.enteredAt = null;
    this.armed = false;
    this.suppressedUntil = now + cooldownMs;
  }
}
