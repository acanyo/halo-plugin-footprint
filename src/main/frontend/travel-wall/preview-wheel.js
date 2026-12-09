export const PREVIEW_WHEEL_COOLDOWN_MS = 320;

export function previewWheelDirection(deltaY) {
    const value = Number(deltaY);
    if (!Number.isFinite(value) || Math.abs(value) < 2) return 0;
    return value > 0 ? 1 : -1;
}
