import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
    shouldRevealFootprintLabels
} from '../../../main/frontend/travel-wall/modules/group-label-visibility.js';

const base = {
    exporting: false,
    selectedId: '',
    hoveredId: '',
    groupId: 'beijing',
    zoomLabels: false
};

test('选中城市后，悬停其他城市也显示其足迹名称', () => {
    const state = {
        ...base,
        selectedId: 'beijing',
        hoveredId: 'shanghai',
        groupId: 'shanghai'
    };
    assert.equal(shouldRevealFootprintLabels(state), true);
    assert.equal(shouldRevealFootprintLabels({
        ...state,
        groupId: 'beijing'
    }), true);
});

test('没有悬停时，选中城市后其余城市仍隐藏足迹名称', () => {
    assert.equal(shouldRevealFootprintLabels({
        ...base,
        selectedId: 'beijing',
        groupId: 'shanghai'
    }), false);
});

test('未选中城市时，只显示悬停城市的足迹名称', () => {
    assert.equal(shouldRevealFootprintLabels({
        ...base,
        hoveredId: 'shanghai',
        groupId: 'shanghai'
    }), true);
    assert.equal(shouldRevealFootprintLabels({
        ...base,
        hoveredId: 'shanghai',
        groupId: 'beijing'
    }), false);
});

test('无选中和悬停时按缩放级别决定，导出时始终显示', () => {
    assert.equal(shouldRevealFootprintLabels(base), false);
    assert.equal(shouldRevealFootprintLabels({
        ...base,
        zoomLabels: true
    }), true);
    assert.equal(shouldRevealFootprintLabels({
        ...base,
        exporting: true
    }), true);
});
