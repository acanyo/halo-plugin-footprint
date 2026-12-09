import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
    buildSpreadBreadcrumb
} from '../../../main/frontend/memory-shelf/modules/book-crumbs.js';

const province = { name: '浙江省' };

test('翻到书本尾页时，省份面包屑仍可返回目录', () => {
    const result = buildSpreadBreadcrumb({
        left: { kind: 'colophon', tocPage: 2 },
        right: undefined,
        province,
        spreadIndex: 8
    });

    assert.equal(result.crumb[1].label, province.name);
    assert.equal(result.crumb[1].to, 'page');
    assert.equal(result.crumb[1].page, 2);
    assert.equal(result.crumb[2].label, '尾页');
    assert.equal(result.crumb[2].to, undefined);
});

test('尾页面包屑不会被省份当前项替换掉', () => {
    const result = buildSpreadBreadcrumb({
        left: { kind: 'colophon', tocPage: 5 },
        province,
        spreadIndex: 10
    });

    assert.equal(result.crumb.at(-1).label, '尾页');
    assert.equal(result.crumb.some((item) => item.label === province.name && !item.to), false);
});
