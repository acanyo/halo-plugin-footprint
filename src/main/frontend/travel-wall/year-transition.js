export const YEAR_TRANSITION_MIN_MS = 420;

export function yearTransitionDelay(startedAt, finishedAt, reducedMotion) {
    if (reducedMotion) return 0;
    const started = Number(startedAt) || 0;
    const finished = Number(finishedAt) || started;
    return Math.max(0, YEAR_TRANSITION_MIN_MS - Math.max(0, finished - started));
}

export function isWallInteractionLocked(options) {
    return !(options && options.sceneReady) ||
        !(options && options.loadingFinished) ||
        !!(options && options.yearTransitionPending);
}
