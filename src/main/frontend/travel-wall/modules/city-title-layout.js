const SIDE_PENALTIES = {
    same: 0,
    adjacent: 1.5,
    opposite: 3.5
};

const TITLE_EXTRA_GAP = 10;
const TITLE_GAP_WEIGHT = 1.4;
const TITLE_OFFSET_WEIGHT = 0.12;
const TITLE_NEIGHBOR_GAP = 40;
const TITLE_NEIGHBOR_WEIGHT = 0.22;

function rectDistance(a, b) {
    const dx = Math.max(0, a.x - (b.x + b.w), b.x - (a.x + a.w));
    const dy = Math.max(0, a.y - (b.y + b.h), b.y - (a.y + a.h));
    return Math.hypot(dx, dy);
}

function sidePenalty(side, preferredEdge) {
    if (!side || !preferredEdge || side === preferredEdge) {
        return SIDE_PENALTIES.same;
    }
    const horizontal = side === 'left' || side === 'right';
    const preferredHorizontal = preferredEdge === 'left' ||
        preferredEdge === 'right';
    return horizontal === preferredHorizontal
        ? SIDE_PENALTIES.adjacent
        : SIDE_PENALTIES.opposite;
}

/**
 * 城市标题的平行轴偏移。标题若沿照片组的一侧贴边，但另一端已经伸到
 * 组外很远，会在这里被扣分，避免标题只挨着一张照片、却远离整组。
 */
export function cityTitleAxisOffset(candidate, coreRect, side) {
    const horizontal = side === 'left' || side === 'right';
    if (horizontal) {
        return Math.abs(
            candidate.y + candidate.h / 2 -
            (coreRect.y + coreRect.h / 2)
        );
    }
    return Math.abs(
        candidate.x + candidate.w / 2 -
        (coreRect.x + coreRect.w / 2)
    );
}

/**
 * 城市标题优先贴着照片组的真实外框，而不是只贴着其中一张照片。
 * 空位距离决定主要得分；标题与整组是否居中对齐、旁边是否有其他城市，
 * 以及地图方向偏好只用于相近位置的取舍。
 */
export function cityTitleAttachmentCost({
    candidate,
    coreRect,
    side,
    preferredEdge,
    neighborDistance
}) {
    const distance = rectDistance(candidate, coreRect);
    const excess = Math.max(0, distance - TITLE_EXTRA_GAP);
    const axisOffset = cityTitleAxisOffset(candidate, coreRect, side);
    const crowded = Number.isFinite(neighborDistance)
        ? Math.max(0, TITLE_NEIGHBOR_GAP - neighborDistance)
        : 0;
    return distance * TITLE_GAP_WEIGHT +
        excess * excess * 0.18 +
        axisOffset * TITLE_OFFSET_WEIGHT +
        sidePenalty(side, preferredEdge) +
        crowded * TITLE_NEIGHBOR_WEIGHT;
}
