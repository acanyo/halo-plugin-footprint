import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
    cityTitleAttachmentCost,
    cityTitleAxisOffset
} from '../../../main/frontend/travel-wall/modules/city-title-layout.js';

const core = { x: 0, y: 0, w: 165, h: 127 };
const title = { w: 128, h: 52 };

function cost(candidate, side, options = {}) {
    return cityTitleAttachmentCost({
        candidate,
        coreRect: core,
        side,
        preferredEdge: options.preferredEdge || 'right',
        neighborDistance: options.neighborDistance
    });
}

test('城市标题平行轴偏移按所在边计算', () => {
    assert.equal(cityTitleAxisOffset(
        { x: 18.5, y: -58, ...title }, core, 'top'
    ), 0);
    assert.equal(cityTitleAxisOffset(
        { x: 171, y: 37.5, ...title }, core, 'right'
    ), 0);
    assert.equal(cityTitleAxisOffset(
        { x: 171, y: 75, ...title }, core, 'right'
    ), 37.5);
});

test('就近的空位优先于方向偏好和更远的首选边', () => {
    const nearbyLeft = cost({ x: -134, y: 37.5, ...title }, 'left');
    const fartherRight = cost({ x: 205, y: 37.5, ...title }, 'right');
    assert.ok(nearbyLeft < fartherRight);
});

test('同样贴近时避让邻近城市，不把所有标题都挤向首选边', () => {
    const cleanLeft = cost(
        { x: -134, y: 37.5, ...title },
        'left',
        { neighborDistance: 60 }
    );
    const crowdedRight = cost(
        { x: 171, y: 37.5, ...title },
        'right',
        { neighborDistance: 12 }
    );
    assert.ok(cleanLeft < crowdedRight);
});

test('居中贴边优先于只挨着照片组一角的同距离位置', () => {
    const centeredTop = cost(
        { x: 18.5, y: -58, ...title },
        'top',
        { preferredEdge: 'right' }
    );
    const bottomAlignedRight = cost(
        { x: 171, y: 75, ...title },
        'right',
        { preferredEdge: 'right' }
    );
    assert.ok(centeredTop < bottomAlignedRight);
});
