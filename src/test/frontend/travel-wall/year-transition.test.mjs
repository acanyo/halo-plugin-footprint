import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
    YEAR_TRANSITION_MIN_MS,
    isWallInteractionLocked,
    yearTransitionDelay
} from '../../../main/frontend/travel-wall/year-transition.js';

test('年份切换动画至少保持一段可见时间', () => {
    assert.equal(yearTransitionDelay(100, 180, false), YEAR_TRANSITION_MIN_MS - 80);
});

test('场景准备超过最短时间后立即结束年份切换', () => {
    assert.equal(
        yearTransitionDelay(100, 100 + YEAR_TRANSITION_MIN_MS + 50, false),
        0
    );
});

test('减少动效时不额外延迟年份切换', () => {
    assert.equal(yearTransitionDelay(100, 120, true), 0);
});

test('照片仍在加载时禁止拖动与缩放', () => {
    assert.equal(isWallInteractionLocked({
        sceneReady: true,
        loadingFinished: false,
        yearTransitionPending: false
    }), true);
});

test('年份切换结束后才解除画面操作锁定', () => {
    assert.equal(isWallInteractionLocked({
        sceneReady: true,
        loadingFinished: true,
        yearTransitionPending: true
    }), true);
    assert.equal(isWallInteractionLocked({
        sceneReady: true,
        loadingFinished: true,
        yearTransitionPending: false
    }), false);
});
