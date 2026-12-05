import test from 'node:test';
import assert from 'node:assert/strict';
import {
    groupDistanceText,
    groupCollectionMembers,
    groupRange,
    groupTripDistance,
    resolveFootprintGroup,
    resolveFootprintGroups,
    normalizeCollectionGroupMode,
    sortGroupMembers,
    uniqueGroupMemberNames,
    wishStatusRank
} from '../../../main/frontend/travel-memory/modules/footprint-group-model.js';

const bj = (over = {}) => ({
    key: 'bj',
    name: '北京',
    city: '北京',
    cityAdcode: '110100',
    province: '北京',
    provinceAdcode: '110000',
    lng: 116.4074,
    lat: 39.9042,
    createTime: '2024-10-01T09:00:00Z',
    ...over
});

const sh = {
    key: 'sh',
    name: '上海',
    city: '上海',
    cityAdcode: '310100',
    province: '上海',
    provinceAdcode: '310000',
    lng: 121.4737,
    lat: 31.2304,
    createTime: '2024-10-02T10:00:00Z'
};

const group = (over = {}) => ({
    apiVersion: 'footprint.lik.cc/v1alpha1',
    kind: 'FootprintGroup',
    metadata: {
        name: 'national-day',
        creationTimestamp: '2024-10-01T00:00:00Z',
        ...(over.metadata || {})
    },
    spec: {
        groupType: 'trip',
        title: '国庆旅程',
        visibility: 'public',
        memberNames: ['sh', 'bj'],
        targetCount: undefined,
        footprintTypes: ['旅游'],
        ...(over.spec || {})
    }
});

test('成员去重、空值清理与完整时间排序', () => {
    assert.deepEqual(uniqueGroupMemberNames(['a', 'a', '', null, 'b']), ['a', 'b']);
    const members = sortGroupMembers([
        bj({ key: 'late', createTime: '2024-10-01T18:00:00Z' }),
        bj({ key: 'early', createTime: '2024-10-01T08:30:00Z' })
    ]);
    assert.deepEqual(members.map(item => item.key), ['early', 'late']);
});

test('未来足迹状态排序为已订票、计划中、心愿、已实现', () => {
    assert.deepEqual(
        ['visited', 'wish', 'booked', 'planning'].sort(
            (a, b) => wishStatusRank(a) - wishStatusRank(b)
        ),
        ['booked', 'planning', 'wish', 'visited']
    );
});

test('日期范围使用访问时间而非录入顺序', () => {
    const range = groupRange([sh, bj()]);
    assert.equal(range.start, bj().createTime);
    assert.equal(range.end, sh.createTime);
    assert.equal(range.days, 2);
});

test('旅程路线按 createTime 排序，同城距离也计入', () => {
    const sameCityA = bj({ key: 'bj-a', createTime: '2024-10-01T08:00:00Z', lng: 116.4074 });
    const sameCityB = bj({ key: 'bj-b', createTime: '2024-10-01T10:00:00Z', lng: 116.5000 });
    const members = sortGroupMembers([sameCityB, sh, sameCityA]);
    assert.deepEqual(members.map(item => item.key), ['bj-a', 'bj-b', 'sh']);
    const distance = groupTripDistance(members);
    assert.ok(distance > 1000);
    assert.match(groupDistanceText({ km: 8, sameCity: true }), /市内直线约 8 公里/);
});

test('缺失成员计数、公开/删除状态过滤和封面兜底', () => {
    const footprintMap = new Map([['bj', bj()], ['sh', sh]]);
    const resolved = resolveFootprintGroup(
        group({ spec: { memberNames: ['bj', 'missing', 'sh'] } }),
        footprintMap,
        { imageUrlOf: member => member.key === 'bj' ? '/bj.jpg' : '' }
    );
    assert.equal(resolved.members.length, 2);
    assert.equal(resolved.missingCount, 1);
    assert.equal(resolved.cover, '/bj.jpg');
    assert.equal(
        resolveFootprintGroup(
            group({ spec: { memberNames: ['bj'], visibility: 'private' } }),
            footprintMap
        ),
        null
    );
    assert.equal(
        resolveFootprintGroup(
            group({ metadata: { deletionTimestamp: '2024-10-03T00:00:00Z' } }),
            footprintMap
        ),
        null
    );
});

test('空收藏保留并计算目标，收藏不生成路线', () => {
    const resolved = resolveFootprintGroup(
        group({
            spec: {
                groupType: 'collection',
                memberNames: [],
                targetCount: 5
            }
        }),
        new Map()
    );
    assert.equal(resolved.members.length, 0);
    assert.equal(resolved.targetCount, 5);
    assert.equal(resolved.distanceKm, 0);
    assert.deepEqual(resolved.segments, []);
});

test('收藏可保留手动顺序，并支持指定封面成员', () => {
    const resolved = resolveFootprintGroup(
        group({
            spec: {
                groupType: 'collection',
                memberOrderMode: 'manual',
                memberNames: ['sh', 'bj'],
                coverMemberName: 'sh'
            }
        }),
        new Map([['bj', bj()], ['sh', sh]]),
        { imageUrlOf: member => '/' + member.key + '.jpg' }
    );
    assert.deepEqual(resolved.members.map(item => item.key), ['sh', 'bj']);
    assert.equal(resolved.collectionGroupMode, 'none');
    assert.equal(resolved.range.days, 2);
    assert.equal(resolved.cover, '/sh.jpg');
});

test('置顶优先，其次按作者排序值排列', () => {
    const list = resolveFootprintGroups(
        [
            group({ metadata: { name: 'normal' }, spec: { memberNames: ['bj'], sortOrder: 1 } }),
            group({ metadata: { name: 'pinned' }, spec: { memberNames: ['sh'], pinned: true, sortOrder: 9 } }),
            group({ metadata: { name: 'second' }, spec: { memberNames: ['bj'], sortOrder: 2 } })
        ],
        [bj(), sh],
        { imageUrlOf: () => '' }
    );
    assert.deepEqual(list.map(item => item.key), ['pinned', 'normal', 'second']);
});

test('置顶和排序值兼容 metadata.annotations', () => {
    const annotated = group({
        metadata: {
            name: 'annotated',
            annotations: {
                'footprint.lik.cc/pinned': 'true',
                'footprint.lik.cc/sort-order': '8'
            }
        },
        spec: { memberNames: ['bj'] }
    });
    const normal = group({
        metadata: { name: 'normal' },
        spec: { memberNames: ['sh'], sortOrder: 1 }
    });
    const list = resolveFootprintGroups([normal, annotated], [bj(), sh], { imageUrlOf: () => '' });
    assert.deepEqual(list.map(item => item.key), ['annotated', 'normal']);
});

test('列表按最近访问时间倒序，空收藏回退创建时间', () => {
    const list = resolveFootprintGroups(
        [
            group({ metadata: { name: 'older' }, spec: { memberNames: ['bj'] } }),
            group({
                metadata: { name: 'newer', creationTimestamp: '2025-01-01T00:00:00Z' },
                spec: { groupType: 'collection', memberNames: [], targetCount: 2 }
            })
        ],
        [bj()],
        { imageUrlOf: () => '' }
    );
    assert.deepEqual(list.map(item => item.key), ['newer', 'older']);
});

test('收藏按省份、城市、类型和年月分组，未知值回退为不分组', () => {
    const anhui = bj({
        key: 'huangshan',
        name: '黄山',
        province: '安徽',
        provinceAdcode: '340000',
        city: '黄山',
        cityAdcode: '341000',
        footprintType: '旅游',
        createTime: '2025-04-05T08:00:00Z'
    });
    const shandong = bj({
        key: 'taishan',
        name: '泰山',
        province: '山东',
        provinceAdcode: '370000',
        city: '泰安',
        cityAdcode: '370900',
        footprintType: '徒步',
        createTime: '2024-10-03T08:00:00Z'
    });
    assert.deepEqual(
        groupCollectionMembers([anhui, shandong], 'province').map(group => group.label),
        ['安徽', '山东']
    );
    assert.deepEqual(
        groupCollectionMembers([anhui, shandong], 'city').map(group => group.label),
        ['黄山', '泰安']
    );
    assert.deepEqual(
        groupCollectionMembers([anhui, shandong], 'provinceCity')
            .map(group => `${group.description} / ${group.label}`),
        ['安徽 / 黄山', '山东 / 泰安']
    );
    assert.deepEqual(
        groupCollectionMembers([anhui, shandong], 'footprintType').map(group => group.label),
        ['旅游', '徒步']
    );
    assert.deepEqual(
        groupCollectionMembers([anhui, shandong], 'month').map(group => group.label),
        ['2025 年 04 月', '2024 年 10 月']
    );
    assert.deepEqual(
        groupCollectionMembers([anhui, shandong], 'year').map(group => group.label),
        ['2025 年', '2024 年']
    );
    assert.equal(normalizeCollectionGroupMode('unsupported'), 'none');
    assert.deepEqual(
        groupCollectionMembers([anhui, shandong], 'unsupported')[0].entries.map(item => item.index),
        [0, 1]
    );
});

test('按访问年份分组时，同一年不同月份合并在同一章节', () => {
    const spring = bj({ key: 'spring', createTime: '2024-04-01T08:00:00Z' });
    const autumn = bj({ key: 'autumn', createTime: '2024-10-01T08:00:00Z' });
    const yearGroups = groupCollectionMembers([spring, autumn], 'year');
    assert.deepEqual(yearGroups.map(group => group.label), ['2024 年']);
    assert.equal(yearGroups[0].entries.length, 2);
});
