/**
 * 我的旅途集的纯数据口径。
 *
 * 页面元素、Cesium、AMap 都不在这里出现。前台详情、后台快照和地图路线
 * 只消费这里生成的归一化结果，避免三处各排一次时间、各算一次距离。
 */

import { haversineKm } from './footprints-insight.js';

export const MAX_GROUP_MEMBERS = 500;
const COLLECTION_GROUP_MODES = new Set([
    'none',
    'province',
    'city',
    'provinceCity',
    'footprintType',
    'year',
    'month'
]);
const GROUP_PINNED_ANNOTATION = 'footprint.lik.cc/pinned';
const GROUP_SORT_ORDER_ANNOTATION = 'footprint.lik.cc/sort-order';
const GROUP_UPDATED_AT_ANNOTATION = 'footprint.lik.cc/updated-at';

const WISH_STATUS_PRIORITY = {
    booked: 0,
    planning: 1,
    wish: 2,
    visited: 3
};

export function wishStatusRank(status) {
    return WISH_STATUS_PRIORITY[status] ?? WISH_STATUS_PRIORITY.wish;
}

export function normalizeCollectionGroupMode(value) {
    const mode = String(value || '').trim();
    return COLLECTION_GROUP_MODES.has(mode) ? mode : 'none';
}

function groupDateParts(value) {
    const raw = String(value || '');
    const matched = raw.match(/^(\d{4})-(\d{2})-(\d{2})/);
    if (matched) {
        return { year: Number(matched[1]), month: Number(matched[2]) };
    }
    const date = new Date(value);
    return Number.isFinite(date.getTime())
        ? { year: date.getFullYear(), month: date.getMonth() + 1 }
        : null;
}

export function groupCollectionMembers(members, modeValue) {
    const mode = normalizeCollectionGroupMode(modeValue);
    const entries = members.map((member, index) => ({ member, index }));
    if (mode === 'none') {
        return [{ key: 'all', label: '', description: '', entries }];
    }
    const groups = [];
    const byKey = new Map();
    entries.forEach(entry => {
        const member = entry.member;
        let key;
        let label;
        let description = '';
        if (mode === 'province') {
            key = member.provinceAdcode || member.province || '__unknown__';
            label = member.province || '未填写省份';
        } else if (mode === 'city') {
            key = member.cityAdcode || member.city || '__unknown__';
            label = member.city || '未填写城市';
            description = member.province || '';
        } else if (mode === 'provinceCity') {
            key = [
                member.provinceAdcode || member.province || '__unknown__',
                member.cityAdcode || member.city || '__unknown__'
            ].join(':');
            label = member.city || '未填写城市';
            description = member.province || '未填写省份';
        } else if (mode === 'footprintType') {
            key = member.footprintType || '__unknown__';
            label = member.footprintType || '未分类';
        } else {
            const parts = groupDateParts(member.createTime);
            key = parts
                ? mode === 'year'
                    ? String(parts.year)
                    : `${parts.year}-${parts.month}`
                : '__unknown__';
            label = parts
                ? mode === 'year'
                    ? `${parts.year} 年`
                    : `${parts.year} 年 ${String(parts.month).padStart(2, '0')} 月`
                : '时间未知';
        }
        if (!byKey.has(key)) {
            const group = { key: String(key), label, description, entries: [] };
            byKey.set(key, group);
            groups.push(group);
        }
        byKey.get(key).entries.push(entry);
    });
    return groups;
}

export function uniqueGroupMemberNames(names) {
    if (!Array.isArray(names)) return [];
    return [...new Set(names.map(name => String(name || '').trim()).filter(Boolean))];
}

export function compareFootprintsByCreateTime(a, b) {
    const timeA = String((a && a.createTime) || '');
    const timeB = String((b && b.createTime) || '');
    if (!timeA && timeB) return 1;
    if (timeA && !timeB) return -1;
    const parsedA = Date.parse(timeA);
    const parsedB = Date.parse(timeB);
    if (Number.isFinite(parsedA) && Number.isFinite(parsedB) && parsedA !== parsedB) {
        return parsedA - parsedB;
    }
    const byTime = timeA.localeCompare(timeB);
    if (byTime) return byTime;
    return String((a && (a.key || a.name)) || '').localeCompare(
        String((b && (b.key || b.name)) || ''),
        'zh-Hans-CN'
    );
}

export function sortGroupMembers(members) {
    return members.slice().sort(compareFootprintsByCreateTime);
}

export function groupRange(members) {
    const dated = members
        .filter(member => member && member.createTime)
        .slice()
        .sort(compareFootprintsByCreateTime);
    if (!dated.length) return { start: '', end: '', days: 0 };
    const start = String(dated[0].createTime);
    const end = String(dated[dated.length - 1].createTime);
    const startTime = new Date(start).getTime();
    const endTime = new Date(end).getTime();
    const startDate = new Date(startTime);
    const endDate = new Date(endTime);
    const localDay = date => new Date(
        date.getFullYear(),
        date.getMonth(),
        date.getDate()
    ).getTime();
    const days = Number.isFinite(startTime) && Number.isFinite(endTime)
        ? Math.max(1, Math.floor((localDay(endDate) - localDay(startDate)) / 86400000) + 1)
        : 0;
    return { start, end, days };
}

export function validCoordinate(fp) {
    const lng = Number(fp && fp.lng);
    const lat = Number(fp && fp.lat);
    return Number.isFinite(lng) && Number.isFinite(lat) &&
        lng >= -180 && lng <= 180 && lat >= -90 && lat <= 90 &&
        !(lng === 0 && lat === 0);
}

export function sameGroupCity(a, b) {
    const cityA = String((a && (a.cityAdcode || a.city)) || '').trim();
    const cityB = String((b && (b.cityAdcode || b.city)) || '').trim();
    return !!cityA && cityA === cityB;
}

export function groupTripSegments(members) {
    const segments = [];
    for (let i = 1; i < members.length; i += 1) {
        const from = members[i - 1];
        const to = members[i];
        if (!validCoordinate(from) || !validCoordinate(to)) {
            segments.push({ from, to, km: null, sameCity: sameGroupCity(from, to), reason: 'missing-coordinate' });
            continue;
        }
        const km = haversineKm(from, to);
        segments.push({
            from,
            to,
            km: Number.isFinite(km) ? km : null,
            sameCity: sameGroupCity(from, to),
            reason: Number.isFinite(km) ? '' : 'invalid-distance'
        });
    }
    return segments;
}

export function groupTripDistance(members) {
    return groupTripSegments(members).reduce((sum, segment) => sum + (segment.km || 0), 0);
}

function groupCover(group, members, imageUrlOf) {
    const custom = String((group && group.spec && group.spec.cover) || '').trim();
    if (custom) return custom;
    const preferred = String((group && group.spec && group.spec.coverMemberName) || '').trim();
    if (preferred) {
        const member = members.find(item => item.key === preferred);
        const url = member && typeof imageUrlOf === 'function' ? imageUrlOf(member) : '';
        if (url) return url;
    }
    for (const member of members) {
        const url = typeof imageUrlOf === 'function' ? imageUrlOf(member) : '';
        if (url) return url;
    }
    return '';
}

export function resolveFootprintGroup(group, footprintMap, options = {}) {
    if (!group || !group.metadata || !group.spec) return null;
    if (group.metadata.deletionTimestamp) return null;
    if (options.publicOnly !== false && group.spec.visibility && group.spec.visibility !== 'public') return null;
    const names = uniqueGroupMemberNames(group.spec.memberNames).slice(0, MAX_GROUP_MEMBERS);
    const resolved = names.map(name => footprintMap.get(name)).filter(Boolean);
    const groupType = group.spec.groupType === 'collection' ? 'collection' : 'trip';
    const memberOrderMode = groupType === 'collection' && group.spec.memberOrderMode === 'manual'
        ? 'manual'
        : 'time';
    const collectionGroupMode = groupType === 'collection'
        ? normalizeCollectionGroupMode(group.spec.collectionGroupMode)
        : 'none';
    const members = memberOrderMode === 'manual' ? resolved : sortGroupMembers(resolved);
    const range = groupRange(members);
    const segments = groupType === 'trip' ? groupTripSegments(members) : [];
    const distanceKm = segments.reduce((sum, segment) => sum + (segment.km || 0), 0);
    return {
        key: group.metadata.name,
        metadata: group.metadata,
        groupType,
        memberOrderMode,
        collectionGroupMode,
        title: String(group.spec.title || '').trim() || '未命名',
        description: String(group.spec.description || '').trim(),
        visibility: group.spec.visibility === 'private' ? 'private' : 'public',
        article: String(group.spec.article || '').trim(),
        footprintTypes: Array.isArray(group.spec.footprintTypes)
            ? group.spec.footprintTypes.map(type => String(type || '').trim()).filter(Boolean)
            : [],
        targetCount: Number.isInteger(Number(group.spec.targetCount)) && Number(group.spec.targetCount) > 0
            ? Number(group.spec.targetCount)
            : 0,
        sortOrder: Number.isInteger(Number(
            group.metadata.annotations?.[GROUP_SORT_ORDER_ANNOTATION] ?? group.spec.sortOrder
        ))
            ? Number(group.metadata.annotations?.[GROUP_SORT_ORDER_ANNOTATION] ?? group.spec.sortOrder)
            : null,
        pinned: group.metadata.annotations?.[GROUP_PINNED_ANNOTATION] !== undefined
            ? String(group.metadata.annotations[GROUP_PINNED_ANNOTATION]) === 'true'
            : group.spec.pinned === true,
        names,
        members,
        missingCount: Math.max(0, names.length - resolved.length),
        range,
        cityCount: new Set(members.map(fp => fp.cityAdcode || fp.city).filter(Boolean)).size,
        provinceCount: new Set(members.map(fp => fp.provinceAdcode || fp.province).filter(Boolean)).size,
        photoCount: members.reduce((sum, fp) => sum + (options.imagesOf ? options.imagesOf(fp).length : 0), 0),
        unlocatableCount: members.filter(member => !validCoordinate(member)).length,
        segments,
        distanceKm,
        cover: groupCover(group, members, options.imageUrlOf),
        coverFocus: ['top', 'bottom', 'left', 'right'].includes(group.spec.coverFocus)
            ? group.spec.coverFocus
            : 'center'
    };
}

export function resolveFootprintGroups(groups, footprints, options = {}) {
    const footprintMap = new Map(footprints.map(fp => [fp.key, fp]));
    return (Array.isArray(groups) ? groups : [])
        .map(group => resolveFootprintGroup(group, footprintMap, options))
        .filter(Boolean)
        .sort((a, b) => {
            if (a.pinned !== b.pinned) return a.pinned ? -1 : 1;
            const orderA = a.sortOrder == null ? Number.MAX_SAFE_INTEGER : a.sortOrder;
            const orderB = b.sortOrder == null ? Number.MAX_SAFE_INTEGER : b.sortOrder;
            if (orderA !== orderB) return orderA - orderB;
            const aUpdated = a.metadata.annotations?.[GROUP_UPDATED_AT_ANNOTATION] ||
                a.range.end || a.metadata.creationTimestamp || '';
            const bUpdated = b.metadata.annotations?.[GROUP_UPDATED_AT_ANNOTATION] ||
                b.range.end || b.metadata.creationTimestamp || '';
            const byEnd = String(bUpdated).localeCompare(String(aUpdated));
            return byEnd || a.key.localeCompare(b.key);
        });
}

export function groupDistanceText(segment) {
    if (!segment || segment.km == null) return '缺少坐标，未计入距离';
    if (segment.km < 1) return '< 1 公里';
    const km = Math.round(segment.km).toLocaleString('zh-CN');
    return segment.sameCity ? '市内直线约 ' + km + ' 公里' : '直线约 ' + km + ' 公里';
}
