import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
    previewWheelDirection
} from '../../../main/frontend/travel-wall/preview-wheel.js';

test('滚轮向下切到下一张，向上切到上一张', () => {
    assert.equal(previewWheelDirection(80), 1);
    assert.equal(previewWheelDirection(-80), -1);
});

test('轻微触控板噪声不触发图片切换', () => {
    assert.equal(previewWheelDirection(1), 0);
    assert.equal(previewWheelDirection(-1), 0);
    assert.equal(previewWheelDirection(Number.NaN), 0);
});
