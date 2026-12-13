/**
 * 前台“我的旅途集”全屏覆盖层。
 *
 * 负责列表、详情、深链、分享和成员入口；地图高亮与路线由宿主注入。
 */

import {
    groupCollectionMembers,
    groupDistanceText,
    resolveFootprintGroups,
    wishStatusRank
} from './footprint-group-model.js';
import { formatLatitude, formatLongitude } from './survey-format.js';
import {
    WISH_MAP_STATUS_ORDER,
    WISH_STATUS_ORDER,
    wishStatusKey,
    wishStatusLabel
} from '../../shared/wish-status.js';
import { featureEntryEnabled } from '../../shared/feature-flags.js';

const view = document.getElementById('footprintGroupsView');
const mapDock = document.getElementById('footprintGroupMapDock');
const returnButton = document.getElementById('footprintGroupReturn');
const mapDockType = document.getElementById('footprintGroupMapType');
const mapDockTitle = document.getElementById('footprintGroupMapTitle');
const mapDockStation = document.getElementById('footprintGroupMapStation');
const mapDockProgress = document.getElementById('footprintGroupMapProgress');
const mapDockMeta = document.getElementById('footprintGroupMapMeta');
const mapDockMeter = document.getElementById('footprintGroupMapMeter');
const mapDockPrev = document.getElementById('footprintGroupMapPrev');
const mapDockNext = document.getElementById('footprintGroupMapNext');
const mapDockExit = document.getElementById('footprintGroupMapExit');
const mapWishFilters = document.getElementById('footprintGroupMapWishFilters');
const mapSceneModeButton = document.getElementById('footprintGroupMapSceneMode');
const liveRegion = document.getElementById('footprintGroupsLive');
const globeButton = document.getElementById('footprintGroupsBtn');
const mapButton = document.getElementById('groupGalleryBtn2d');
const pageIntro = document.getElementById('pageIntro');

const MEMBER_PAGE_SIZE = 24;
const LIST_PAGE_SIZE = 40;
const BACKGROUND_INERT_IDS = ['topNav', 'view-3d', 'view-2d', 'backGlobeBtn', 'cityFillFloatBtn'];
const BACKGROUND_CLICK_SLOP = 6;
const UPDATED_AT_ANNOTATION = 'footprint.lik.cc/updated-at';
const GROUP_FILTER_ORDER = ['all', 'trip', 'collection', 'wish'];
const WISH_FILTER_ORDER = ['all', ...WISH_STATUS_ORDER];
const LIST_SWAP_ANIMATION_MS = 540;
const ROUTE_TARGET_FLASH_MS = 2700;
const GROUP_SECTION_COPY = Object.freeze({
    trip: '从启程到归途，走过的路都在这里续成章节。',
    collection: '把散落各地的心动风景，收进同一本主题旅行册。',
    wish: '把尚未抵达的地方留给下一章，等出发把心愿写成足迹。'
});

let deps = null;
let groups = [];
let wishes = [];
let activeFilter = 'all';
let wishStatusFilter = 'all';
let listSort = 'ordered';
let searchQuery = '';
let activeGroup = null;
let activeWish = null;
let relatedWishReturn = null;
let activeFromMap = false;
let triggerElement = null;
let copied = false;
let listScrollTop = 0;
let listFocusKey = '';
let detailScrollTop = 0;
let detailFocusKey = '';
let visibleMemberCount = MEMBER_PAGE_SIZE;
let visibleListCount = LIST_PAGE_SIZE;
let mapMemberIndex = 0;
let mapMemberActivated = false;
let mapFocusTimer = 0;
let deepLinkError = '';
let announceTimer = 0;
let inertSnapshot = [];
let backgroundPointerStart = null;
let wishLayerVisible = false;
let wishLayerMapMode = false;
let mapWishStatusFilter = 'all';
let introContentSnapshot = null;
let listLayoutObserver = null;
let listLayoutFrame = 0;
let memberLoadObserver = null;
let searchTimer = 0;
let searchComposing = false;
const groupSearchCache = new WeakMap();
const wishSearchCache = new WeakMap();
const routeTargetFlashTimers = new WeakMap();

function announce(message) {
    if (!liveRegion) return;
    clearTimeout(announceTimer);
    announceTimer = setTimeout(() => {
        liveRegion.textContent = '';
        requestAnimationFrame(() => {
            liveRegion.textContent = message;
        });
    }, 40);
}

function clearRouteTargetSelection() {
    view?.querySelectorAll('.group-trip-detail-route .is-route-target').forEach(button => {
        button.classList.remove('is-route-target');
    });
    view?.querySelectorAll('.group-member-row.is-route-target').forEach(target => {
        clearTimeout(routeTargetFlashTimers.get(target));
        routeTargetFlashTimers.delete(target);
        target.classList.remove('is-route-target', 'is-route-target-flash');
    });
}

function activateRouteTarget(button, target) {
    if (!target) return;
    clearRouteTargetSelection();
    button.classList.add('is-route-target');
    target.classList.add('is-route-target');
    void target.offsetWidth;
    target.classList.add('is-route-target-flash');
    const timer = window.setTimeout(() => {
        target.classList.remove('is-route-target-flash');
        routeTargetFlashTimers.delete(target);
    }, ROUTE_TARGET_FLASH_MS);
    routeTargetFlashTimers.set(target, timer);
}

function setBackgroundInert(inert) {
    if (inert) {
        if (inertSnapshot.length) return;
        inertSnapshot = BACKGROUND_INERT_IDS.map(id => {
            const element = document.getElementById(id);
            return element ? { element, inert: element.inert } : null;
        }).filter(Boolean);
        inertSnapshot.forEach(item => { item.element.inert = true; });
    } else {
        if (!inertSnapshot.length) return;
        inertSnapshot.forEach(item => { item.element.inert = item.inert; });
        inertSnapshot = [];
    }
}

function focusableElements(root) {
    if (!root) return [];
    return [...root.querySelectorAll(
        'a[href], button:not([disabled]), input:not([disabled]), select:not([disabled]), ' +
        'textarea:not([disabled]), [tabindex]:not([tabindex="-1"])'
    )].filter(element => !element.hidden && element.getClientRects().length > 0);
}

function hasTextSelection() {
    const selection = window.getSelection();
    return !!selection && selection.rangeCount > 0 &&
        !selection.isCollapsed && selection.toString().trim().length > 0;
}

function escapeHtml(value) {
    return String(value || '').replace(/[&<>"']/g, char => ({
        '&': '&amp;',
        '<': '&lt;',
        '>': '&gt;',
        '"': '&quot;',
        "'": '&#39;'
    }[char]));
}

function safeLink(value) {
    const link = String(value || '').trim();
    if (/^https?:\/\//i.test(link) || /^\//.test(link)) return link;
    return '';
}

async function copyText(text) {
    if (navigator.clipboard?.writeText) {
        await navigator.clipboard.writeText(text);
        return;
    }
    const input = document.createElement('textarea');
    input.value = text;
    input.setAttribute('readonly', '');
    input.style.position = 'fixed';
    input.style.opacity = '0';
    document.body.appendChild(input);
    input.select();
    const copied = document.execCommand('copy');
    input.remove();
    if (!copied) throw new Error('复制失败');
}

function formatDate(value, withTime = false) {
    const dateOnly = String(value || '').match(/^(\d{4})-(\d{2})-(\d{2})$/);
    if (dateOnly) return `${dateOnly[1]}.${dateOnly[2]}.${dateOnly[3]}`;
    const date = new Date(value);
    if (!value || !Number.isFinite(date.getTime())) return '时间未知';
    const parts = new Intl.DateTimeFormat('zh-CN', {
        year: 'numeric',
        month: '2-digit',
        day: '2-digit',
        ...(withTime ? { hour: '2-digit', minute: '2-digit', hourCycle: 'h23' } : {})
    }).formatToParts(date);
    const pick = type => parts.find(part => part.type === type)?.value || '';
    const dateText = [pick('year'), pick('month'), pick('day')].join('.');
    return withTime ? `${dateText} ${pick('hour')}:${pick('minute')}` : dateText;
}

function rangeText(group) {
    if (!group.range.start) return '尚无访问时间';
    const start = formatDate(group.range.start);
    const end = formatDate(group.range.end);
    return start === end ? `${start}，共 1 天` : `${start} - ${end}，共 ${group.range.days} 天`;
}

function cardRangeText(group) {
    if (!group.range.start) return '尚无访问时间';
    const start = formatDate(group.range.start);
    const end = formatDate(group.range.end);
    if (start === end) return `${start}，1 天`;
    if (start.slice(0, 4) === end.slice(0, 4)) {
        return `${start.slice(5)} - ${end.slice(5)}，${group.range.days} 天`;
    }
    return `${start} - ${end}，${group.range.days} 天`;
}

function collectionRecentText(group) {
    return group.range.end ? `最近收录 ${formatDate(group.range.end)}` : '尚无收录时间';
}

function typeText(group) {
    return group.groupType === 'trip' ? '旅程' : '收藏';
}

function progressText(group) {
    if (group.groupType !== 'collection' || !group.targetCount) return `${group.members.length} 条足迹`;
    return `已收录 ${group.members.length} / 目标 ${group.targetCount}`;
}

function rawMemberImage(member) {
    const first = deps.cityWallImages(member)[0];
    return first ? first.url : '';
}

function memberThumbnail(member) {
    const first = deps.cityWallImages(member)[0];
    return first ? deps.cityCardImageUrl(first.url) : '';
}

function groupCoverImage(group) {
    if (!group?.cover) return '';
    return deps.groupCoverImageUrl?.(group.cover) || deps.cityCardImageUrl(group.cover);
}

function refreshResolvedGroups() {
    groups = resolveFootprintGroups(
        deps.groups(),
        deps.footprints(),
        {
            publicOnly: true,
            imageUrlOf: rawMemberImage,
            imagesOf: member => deps.cityWallImages(member)
        }
    );
    wishes = (deps.wishes?.() || []).filter(wish =>
        wish && wish.metadata && wish.spec &&
        !wish.metadata.deletionTimestamp &&
        (!wish.spec.visibility || wish.spec.visibility === 'public')
    );
}

function wishStatusText(wish) {
    return wishStatusLabel(wish?.spec?.status);
}

function wishPlanText(wish) {
    const year = Number(wish?.spec?.plannedYear);
    const month = Number(wish?.spec?.plannedMonth);
    const note = String(wish?.spec?.plannedTimeNote || '').trim();
    const date = Number.isFinite(year) && year > 0
        ? `${year} 年${Number.isFinite(month) && month > 0 ? ` ${month} 月` : ''}`
        : '';
    return [date, note].filter(Boolean).join('，') || '计划时间待定';
}

function mapWishes() {
    return wishes.filter(wish =>
        WISH_MAP_STATUS_ORDER.includes(wishStatusKey(wish?.spec?.status))
    );
}

function filteredMapWishes() {
    return mapWishes().filter(wish =>
        mapWishStatusFilter === 'all' ||
        wishStatusKey(wish.spec.status) === mapWishStatusFilter
    );
}

function captureIntroContent() {
    if (!pageIntro || introContentSnapshot) return;
    const value = id => document.getElementById(id);
    introContentSnapshot = {
        title: pageIntro.querySelector('.intro-title')?.textContent || '',
        description: pageIntro.querySelector('.intro-desc')?.textContent || '',
        total: value('introTotal')?.textContent || '',
        totalLabel: value('introTotalLabel')?.textContent || '',
        cities: value('introCities')?.textContent || '',
        citiesLabel: value('introCitiesLabel')?.textContent || '',
        span: value('introSpan')?.textContent || '',
        spanHidden: value('introSpanRow')?.hidden ?? true,
        extentPrefix: value('introExtentPrefix')?.textContent || '',
        extent: value('introExtent')?.textContent || '',
        extentHidden: value('introExtentRow')?.hidden ?? true,
        hint: value('introHint')?.textContent || ''
    };
}

function setIntroText(id, text) {
    const element = document.getElementById(id);
    if (element) element.textContent = text;
}

function renderWishMapIntro() {
    if (!pageIntro) return;
    captureIntroContent();
    const visible = filteredMapWishes();
    const counts = Object.fromEntries(
        WISH_MAP_STATUS_ORDER.map(status => [status, 0])
    );
    const regions = new Set();
    visible.forEach(wish => {
        counts[wishStatusKey(wish.spec.status)] += 1;
        const region = [wish.spec.province, wish.spec.city]
            .filter(Boolean)
            .join(' / ');
        if (region) regions.add(region);
    });
    const nextPlan = visible
        .filter(wish => Number(wish.spec.plannedYear) > 0)
        .sort((a, b) => {
            const planA = Number(a.spec.plannedYear) * 100 +
                (Number(a.spec.plannedMonth) || 0);
            const planB = Number(b.spec.plannedYear) * 100 +
                (Number(b.spec.plannedMonth) || 0);
            return planA - planB;
        })[0];
    const statusText = WISH_MAP_STATUS_ORDER
        .map(status => `${wishStatusLabel(status)} ${counts[status]}`)
        .join('，');
    const isAll = mapWishStatusFilter === 'all';
    const activeLabel = wishStatusLabel(mapWishStatusFilter);
    pageIntro.classList.add('is-wish-intro');
    const title = pageIntro.querySelector('.intro-title');
    const description = pageIntro.querySelector('.intro-desc');
    if (title) title.textContent = '未来足迹';
    if (description) {
        description.textContent = isAll
            ? '把还没抵达的心愿铺在地球上：' + statusText + '。'
            : `正在地球上看${activeLabel}地点：共 ${visible.length} 个。`;
    }
    setIntroText('introTotal', String(visible.length));
    setIntroText('introTotalLabel', isAll ? '个待出发' : `个${activeLabel}`);
    setIntroText('introCities', String(isAll ? counts.booked : regions.size));
    setIntroText('introCitiesLabel', isAll ? '个已订票' : '个地区');
    setIntroText('introSpan', nextPlan
        ? '最近计划 ' + wishPlanText(nextPlan)
        : '计划时间待定');
    setIntroText('introExtentPrefix', '覆盖');
    setIntroText('introExtent', regions.size + ' 个地区');
    setIntroText('introHint', '拖动地球查看，点一个未来足迹地点');
    const spanRow = document.getElementById('introSpanRow');
    const extentRow = document.getElementById('introExtentRow');
    if (spanRow) spanRow.hidden = false;
    if (extentRow) extentRow.hidden = regions.size === 0;
}

function syncMapWishFilters() {
    if (!mapWishFilters) return;
    const all = mapWishes();
    const counts = Object.fromEntries(
        WISH_MAP_STATUS_ORDER.map(status => [
            status,
            all.filter(wish =>
                wishStatusKey(wish.spec.status) === status
            ).length
        ])
    );
    mapWishFilters.querySelectorAll('[data-wish-map-status]').forEach(button => {
        const status = button.dataset.wishMapStatus || 'all';
        const count = status === 'all' ? all.length : (counts[status] || 0);
        const badge = button.querySelector('b');
        if (badge) badge.textContent = String(count);
        button.setAttribute(
            'aria-pressed',
            String(status === mapWishStatusFilter)
        );
    });
}

function refreshWishLayerMap() {
    const visible = filteredMapWishes();
    syncMapWishFilters();
    deps.setWishLayerVisible?.(true, visible);
    renderWishMapIntro();
    const label = mapWishStatusFilter === 'all'
        ? '全部'
        : wishStatusLabel(mapWishStatusFilter);
    if (mapDockStation) {
        mapDockStation.textContent = `${label}，共 ${visible.length} 个地点`;
    }
    if (mapDockProgress) {
        mapDockProgress.textContent = mapWishStatusFilter === 'all'
            ? '只显示未实现的心愿地点'
            : `当前只看${label}地点`;
    }
    if (mapDockMeta) {
        mapDockMeta.textContent = mapWishStatusFilter === 'all'
            ? '心愿、计划中与已订票地点，不包含已实现地点'
            : `${label}地点，不包含已实现地点`;
    }
    return visible;
}

function restoreIntroContent() {
    if (!pageIntro || !introContentSnapshot) return;
    const snapshot = introContentSnapshot;
    const title = pageIntro.querySelector('.intro-title');
    const description = pageIntro.querySelector('.intro-desc');
    if (title) title.textContent = snapshot.title;
    if (description) description.textContent = snapshot.description;
    setIntroText('introTotal', snapshot.total);
    setIntroText('introTotalLabel', snapshot.totalLabel);
    setIntroText('introCities', snapshot.cities);
    setIntroText('introCitiesLabel', snapshot.citiesLabel);
    setIntroText('introSpan', snapshot.span);
    setIntroText('introExtentPrefix', snapshot.extentPrefix);
    setIntroText('introExtent', snapshot.extent);
    setIntroText('introHint', snapshot.hint);
    const spanRow = document.getElementById('introSpanRow');
    const extentRow = document.getElementById('introExtentRow');
    if (spanRow) spanRow.hidden = snapshot.spanHidden;
    if (extentRow) extentRow.hidden = snapshot.extentHidden;
    pageIntro.classList.remove('is-wish-intro');
    introContentSnapshot = null;
}

function wishRegionText(wish) {
    return [wish?.spec?.province, wish?.spec?.city].filter(Boolean).join(' / ') ||
        wish?.spec?.address || '位置已记录';
}

function wishCoordinateText(wish) {
    const lng = Number(wish?.spec?.longitude);
    const lat = Number(wish?.spec?.latitude);
    return Number.isFinite(lng) && Number.isFinite(lat)
        ? `${formatLatitude(lat)}，${formatLongitude(lng)}`
        : '坐标未知';
}

function wishUpdatedAt(wish) {
    return String(
        wish?.metadata?.annotations?.[UPDATED_AT_ANNOTATION] ||
        wish?.metadata?.updateTimestamp ||
        wish?.metadata?.creationTimestamp ||
        ''
    );
}

function groupUpdatedAt(group) {
    return String(
        group.metadata?.annotations?.[UPDATED_AT_ANNOTATION] ||
        group.metadata?.updateTimestamp ||
        group.range.end ||
        group.metadata.creationTimestamp || '');
}

function wishSearchText(wish) {
    if (wishSearchCache.has(wish)) return wishSearchCache.get(wish);
    const text = [
        wish.spec.title,
        wish.spec.description,
        wish.spec.address,
        wish.spec.province,
        wish.spec.city,
        ...(Array.isArray(wish.spec.tags) ? wish.spec.tags : [])
    ]
        .filter(Boolean)
        .join('\n')
        .toLowerCase();
    wishSearchCache.set(wish, text);
    return text;
}

function wishMatchesSearch(wish, keyword) {
    return !keyword || wishSearchText(wish).includes(keyword);
}

function groupSearchText(group) {
    if (groupSearchCache.has(group)) return groupSearchCache.get(group);
    const text = [
        group.title,
        group.description,
        ...group.footprintTypes,
        ...group.members.flatMap(member => [member.name, member.city, member.province])
    ]
        .filter(Boolean)
        .join('\n')
        .toLowerCase();
    groupSearchCache.set(group, text);
    return text;
}

function groupMatchesSearch(group, keyword) {
    return !keyword || groupSearchText(group).includes(keyword);
}

function filteredGroups() {
    const keyword = searchQuery.trim().toLowerCase();
    const filtered = groups.filter(group => {
        if (activeFilter !== 'all' && group.groupType !== activeFilter) return false;
        return groupMatchesSearch(group, keyword);
    });
    if (listSort === 'title') {
        return filtered.slice().sort((a, b) => {
            if (a.pinned !== b.pinned) return a.pinned ? -1 : 1;
            return a.title.localeCompare(b.title, 'zh-Hans-CN');
        });
    }
    if (listSort === 'recent') {
        return filtered.slice().sort((a, b) => {
            if (a.pinned !== b.pinned) return a.pinned ? -1 : 1;
            return String(b.range.end || b.metadata.creationTimestamp || '').localeCompare(
                String(a.range.end || a.metadata.creationTimestamp || '')
            );
        });
    }
    return filtered;
}

function filterCounts() {
    return {
        all: groups.length + wishes.length,
        trip: groups.filter(group => group.groupType === 'trip').length,
        collection: groups.filter(group => group.groupType === 'collection').length,
        wish: wishes.length
    };
}

function filteredWishes() {
    const keyword = searchQuery.trim().toLowerCase();
    const filtered = wishes.filter(wish =>
        (wishStatusFilter === 'all' || wish.spec.status === wishStatusFilter) &&
        wishMatchesSearch(wish, keyword)
    );
    return filtered.slice().sort((a, b) => {
        const statusA = wishStatusRank(a.spec.status);
        const statusB = wishStatusRank(b.spec.status);
        if (statusA !== statusB) return statusA - statusB;
        if (!!a.spec.pinned !== !!b.spec.pinned) return a.spec.pinned ? -1 : 1;
        if (listSort === 'title') {
            return a.spec.title.localeCompare(b.spec.title, 'zh-Hans-CN');
        }
        if (listSort === 'recent') {
            return wishUpdatedAt(b).localeCompare(wishUpdatedAt(a));
        }
        const orderA = a.spec.sortOrder == null ? Number.MAX_SAFE_INTEGER : Number(a.spec.sortOrder);
        const orderB = b.spec.sortOrder == null ? Number.MAX_SAFE_INTEGER : Number(b.spec.sortOrder);
        if (orderA !== orderB) return orderA - orderB;
        const planA = a.spec.plannedYear
            ? Number(a.spec.plannedYear) * 100 + (Number(a.spec.plannedMonth) || 0)
            : Number.MAX_SAFE_INTEGER;
        const planB = b.spec.plannedYear
            ? Number(b.spec.plannedYear) * 100 + (Number(b.spec.plannedMonth) || 0)
            : Number.MAX_SAFE_INTEGER;
        return planA - planB || wishUpdatedAt(b).localeCompare(wishUpdatedAt(a));
    });
}

function allListEntries() {
    const keyword = searchQuery.trim().toLowerCase();
    const entries = [
        ...groups
            .filter(group => groupMatchesSearch(group, keyword))
            .map(group => ({
                kind: 'group',
                key: group.key,
                title: group.title,
                pinned: group.pinned,
                sortOrder: group.sortOrder,
                updatedAt: groupUpdatedAt(group),
                data: group
            })),
        ...wishes
            .filter(wish => wishMatchesSearch(wish, keyword))
            .map(wish => ({
                kind: 'wish',
                key: wish.metadata.name,
                title: wish.spec.title,
                pinned: wish.spec.pinned === true,
                sortOrder: wish.spec.sortOrder,
                statusRank: wishStatusRank(wish.spec.status),
                updatedAt: wishUpdatedAt(wish),
                data: wish
            }))
    ];
    return entries.sort((a, b) => {
        if (a.kind !== b.kind) return a.kind === 'group' ? -1 : 1;
        if (a.kind === 'wish' && a.statusRank !== b.statusRank) {
            return a.statusRank - b.statusRank;
        }
        if (a.pinned !== b.pinned) return a.pinned ? -1 : 1;
        if (listSort === 'title') {
            return a.title.localeCompare(b.title, 'zh-Hans-CN');
        }
        if (listSort !== 'recent') {
            const orderA = a.sortOrder == null ? Number.MAX_SAFE_INTEGER : Number(a.sortOrder);
            const orderB = b.sortOrder == null ? Number.MAX_SAFE_INTEGER : Number(b.sortOrder);
            if (orderA !== orderB) return orderA - orderB;
        }
        return b.updatedAt.localeCompare(a.updatedAt) ||
            a.title.localeCompare(b.title, 'zh-Hans-CN');
    });
}

function cardHtml(group, index = 0) {
    return group.groupType === 'trip'
        ? tripCardHtml(group, index < 2)
        : collectionCardHtml(group, index < 3);
}

function groupChipsHtml(group) {
    const types = group.footprintTypes
        .map(type => `<span class="group-chip">${escapeHtml(type)}</span>`)
        .join('');
    return types ? `<div class="group-library-types">${types}</div>` : '';
}

function groupInitial(group, member) {
    return (member?.city || member?.name || group.title || '旅').slice(0, 1);
}

function imageLoadingAttrs(priority = false) {
    return priority
        ? 'loading="eager" decoding="async" fetchpriority="high"'
        : 'loading="lazy" decoding="async"';
}

function syncMediaFrame(image) {
    const frame = image?.closest?.('.group-media-frame');
    if (!frame) return;
    const ready = image.complete && image.naturalWidth > 0;
    const failed = image.complete && image.naturalWidth === 0;
    frame.classList.toggle('is-media-ready', ready);
    frame.classList.toggle('is-media-error', failed);
}

function syncMediaFrames(root = view) {
    root?.querySelectorAll?.('img.group-media-image').forEach(syncMediaFrame);
}

function groupPreviewImageUrls(group, limit = 3) {
    const urls = [];
    const seen = new Set();
    for (const member of group.members) {
        for (const image of deps.cityWallImages(member)) {
            const url = image?.url;
            if (!url || seen.has(url)) continue;
            seen.add(url);
            urls.push(url);
            if (urls.length >= limit) return urls;
        }
    }
    return urls;
}

function groupMemberPreviewImageUrls(group, limit = 4) {
    const urls = [];
    const seen = new Set();
    for (const member of group.members) {
        const image = deps.cityWallImages(member).find(item => item?.url && !seen.has(item.url));
        if (!image) continue;
        seen.add(image.url);
        urls.push(image.url);
        if (urls.length >= limit) break;
    }
    return urls;
}

function collectionPreviewHtml(group, priority = false) {
    const covers = groupPreviewImageUrls(group, 3)
        .map(url => deps.cityCardImageUrl(url));
    const fallback = escapeHtml(groupInitial(group, group.members[0]));
    if (!covers.length) {
        return `
            <div class="group-card-cover group-card-cover--collection group-media-frame is-media-empty">
                <span class="group-media-fallback" aria-hidden="true">${fallback}</span>
            </div>`;
    }
    return `
        <div class="group-card-cover group-card-cover--collection group-collection-mosaic tile-count-${covers.length}">
            ${covers.map((cover, index) => `
                <span class="group-collection-mosaic-tile group-media-frame${index === 0 ? ' is-hero' : ''}">
                    <span class="group-media-fallback" aria-hidden="true">${fallback}</span>
                    <img class="group-media-image" src="${escapeHtml(cover)}" alt=""
                        ${imageLoadingAttrs(priority && index === 0)}
                        style="--group-cover-focus: ${escapeHtml(group.coverFocus)}">
                </span>`).join('')}
        </div>`;
}

function tripCardHtml(group, priority = false) {
    const first = group.members[0];
    const last = group.members[group.members.length - 1];
    const fallback = escapeHtml(groupInitial(group, first));
    const cover = groupCoverImage(group);
    return `
        <article class="group-library-card group-library-card--trip">
            <button type="button" class="group-library-card-hit" data-group-key="${escapeHtml(group.key)}"
                aria-label="打开旅程路线：${escapeHtml(group.title)}，共 ${group.members.length} 站，起点 ${escapeHtml(first?.name || '待定')}，终点 ${escapeHtml(last?.name || '待定')}"></button>
            <div class="group-card-cover group-card-cover--trip group-media-frame${cover ? '' : ' is-media-empty'}">
                <span class="group-media-fallback" aria-hidden="true">${fallback}</span>
                ${cover
                    ? `<img class="group-media-image" src="${escapeHtml(cover)}" alt=""
                        ${imageLoadingAttrs(priority)}
                        style="--group-cover-focus: ${escapeHtml(group.coverFocus)}">`
                    : ''}
            </div>
            <div class="group-card-body">
                <div class="group-card-meta-line">
                    <span class="group-card-label">旅程</span>
                    <span>${escapeHtml(cardRangeText(group))}</span>
                </div>
                <h3>${escapeHtml(group.title)}</h3>
                ${group.description ? `<p>${escapeHtml(group.description)}</p>` : ''}
                <div class="group-trip-summary" aria-hidden="true">
                    <span><small>起点</small><b>${escapeHtml(first?.name || '待定')}</b></span>
                    <i></i>
                    <span><small>终点</small><b>${escapeHtml(last?.name || '待定')}</b></span>
                    <em>共 ${group.members.length} 站</em>
                </div>
            </div>
            <footer class="group-card-footer">
                <span>${group.cityCount} 座城市，直线约 ${Math.round(group.distanceKm).toLocaleString('zh-CN')} 公里</span>
                <span class="group-library-card-open">打开路线 <i aria-hidden="true">→</i></span>
            </footer>
        </article>`;
}

function collectionCardHtml(group, priority = false) {
    const target = Math.max(group.targetCount || group.members.length, group.members.length, 1);
    const progress = Math.min(100, Math.round(group.members.length / target * 100));
    return `
        <article class="group-library-card group-library-card--collection">
            <button type="button" class="group-library-card-hit" data-group-key="${escapeHtml(group.key)}"
                aria-label="打开主题收藏：${escapeHtml(group.title)}"></button>
            ${collectionPreviewHtml(group, priority)}
            <div class="group-card-body">
                <div class="group-collection-card-heading">
                    <span class="group-card-label">主题收藏</span>
                    <b>${group.members.length} 份</b>
                </div>
                <h3>${escapeHtml(group.title)}</h3>
                ${group.description ? `<p>${escapeHtml(group.description)}</p>` : ''}
                <div class="group-collection-progress"
                    role="progressbar" aria-label="收藏完成度"
                    aria-valuemin="0" aria-valuemax="${target}" aria-valuenow="${group.members.length}">
                    <span><b>${escapeHtml(progressText(group))}</b><i>${progress}%</i></span>
                    <em style="--group-collection-progress: ${progress}%"></em>
                </div>
            </div>
            <footer class="group-card-footer">
                <span>${group.cityCount} 座城市</span>
                <span class="group-library-card-open">翻看收藏 <i aria-hidden="true">→</i></span>
            </footer>
        </article>`;
}

function wishRowHtml(wish) {
    const realized = wish.spec.status === 'visited';
    const tags = wishTags(wish);
    return `
        <button type="button" class="group-wish-row"
            data-wish-key="${escapeHtml(wish.metadata.name)}"
            data-wish-status="${wishStatusKey(wish.spec.status)}">
            <span class="group-wish-row-state">
                <b class="group-wish-status">${escapeHtml(wishStatusText(wish))}</b>
                ${wish.spec.pinned ? '<span class="group-chip">置顶</span>' : ''}
            </span>
            <span class="group-wish-row-place">
                <strong>${escapeHtml(wish.spec.title)}</strong>
                <small>${escapeHtml(wishRegionText(wish))}</small>
            </span>
            <span class="group-wish-row-plan">
                <time>${escapeHtml(wishPlanText(wish))}</time>
                ${realized
                    ? `<small>${wish.spec.realizedFootprintName || wish.spec.realizedGroupName
                        ? '已关联实现记录'
                        : '等待关联足迹'}</small>`
                    : ''}
            </span>
            ${tags.length
                ? `<span class="group-wish-row-tags" data-single-line-tags>
                    ${tags.map(tag =>
                        `<span class="group-chip" data-single-line-tag>${escapeHtml(tag)}</span>`
                    ).join('')}
                    <span class="group-chip group-chip--more"
                        data-single-line-tag-more hidden></span>
                </span>`
                : '<span class="group-wish-row-tags"></span>'}
            <span class="group-wish-row-open">查看地点 <i aria-hidden="true">→</i></span>
        </button>`;
}

function nextWishOf(items) {
    const now = new Date();
    const currentMonth = now.getFullYear() * 100 + now.getMonth() + 1;
    return items
        .filter(wish => {
            if (wishStatusKey(wish?.spec?.status) === 'visited') return false;
            const year = Number(wish?.spec?.plannedYear);
            const month = Number(wish?.spec?.plannedMonth);
            if (!Number.isFinite(year) || year <= 0) return false;
            if (!Number.isFinite(month) || month <= 0) {
                return year >= now.getFullYear();
            }
            return year * 100 + month >= currentMonth;
        })
        .slice()
        .sort((a, b) => {
            const yearA = Number(a.spec.plannedYear) || Number.MAX_SAFE_INTEGER;
            const yearB = Number(b.spec.plannedYear) || Number.MAX_SAFE_INTEGER;
            if (yearA !== yearB) return yearA - yearB;
            const monthA = Number(a.spec.plannedMonth) || 13;
            const monthB = Number(b.spec.plannedMonth) || 13;
            return monthA - monthB;
        })[0] || null;
}

function wishTags(wish) {
    return [...new Set(
        (Array.isArray(wish?.spec?.tags) ? wish.spec.tags : [])
            .map(tag => String(tag || '').trim())
            .filter(Boolean)
    )];
}

function nextWishDetail(wish) {
    const description = String(wish?.spec?.description || '').trim();
    const address = String(wish?.spec?.address || '').trim();
    const region = wishRegionText(wish);
    const tags = wishTags(wish);
    if (description) {
        return { kind: 'description', label: '为什么想去', text: description, tags };
    }
    if (address && address !== region) {
        return { kind: 'address', label: '地点备忘', text: address, tags };
    }
    const note = String(wish?.spec?.plannedTimeNote || '').trim();
    if (note) {
        return { kind: 'note', label: '出行备忘', text: note, tags };
    }
    if (tags.length) {
        return { kind: 'tags', label: '此行关键词', text: '', tags };
    }
    return null;
}

function nextWishHtml(wish) {
    if (!wish) return '';
    const detail = nextWishDetail(wish);
    const detailHtml = detail
        ? `<div class="group-next-wish-detail">
            <span>${escapeHtml(detail.label)}</span>
            ${detail.text ? `<p>${escapeHtml(detail.text)}</p>` : ''}
            ${detail.tags.length
                ? `<div class="group-next-wish-tags" data-single-line-tags>
                    ${detail.tags.map(tag =>
                        `<span class="group-chip" data-single-line-tag>${escapeHtml(tag)}</span>`
                    ).join('')}
                    <span class="group-chip group-chip--more"
                        data-single-line-tag-more hidden></span>
                </div>`
                : ''}
        </div>`
        : '';
    return `<div class="group-next-wish-sticky">
        <section class="group-next-wish group-next-wish--${detail ? 'editorial' : 'compact'}"
            aria-labelledby="groupNextWishTitle">
            <div class="group-next-wish-copy">
                <span>下一站</span>
                <h4 id="groupNextWishTitle">${escapeHtml(wish.spec.title)}</h4>
                <p>${escapeHtml(wishRegionText(wish))}</p>
            </div>
            ${detailHtml}
            <div class="group-next-wish-side">
                <div class="group-next-wish-plan">
                    <b class="group-wish-status">${escapeHtml(wishStatusText(wish))}</b>
                    <span>${escapeHtml(wishPlanText(wish))}</span>
                </div>
                <button type="button" class="group-next-wish-hit" data-wish-key="${escapeHtml(wish.metadata.name)}"
                    aria-label="查看下一站：${escapeHtml(wish.spec.title)}">
                    查看地点 <i aria-hidden="true">→</i>
                </button>
            </div>
        </section>
    </div>`;
}

function layoutSingleLineTags(tagsRoot) {
    const tags = [...tagsRoot.querySelectorAll('[data-single-line-tag]')];
    const more = tagsRoot.querySelector('[data-single-line-tag-more]');
    if (!tags.length || !more || tagsRoot.clientWidth <= 0) return;

    tags.forEach(tag => { tag.hidden = false; });
    more.hidden = true;
    const gap = Number.parseFloat(getComputedStyle(tagsRoot).columnGap) || 0;
    const available = tagsRoot.clientWidth;
    const widths = tags.map(tag => tag.getBoundingClientRect().width);
    const rowWidth = count => widths
        .slice(0, count)
        .reduce((sum, width, index) => sum + width + (index ? gap : 0), 0);

    let visibleCount = tags.length;
    if (rowWidth(visibleCount) > available + 1) {
        visibleCount = 0;
        for (let count = tags.length - 1; count >= 0; count -= 1) {
            more.hidden = false;
            more.textContent = `+${tags.length - count}`;
            const needed = rowWidth(count) +
                (count ? gap : 0) +
                more.getBoundingClientRect().width;
            if (needed <= available + 1) {
                visibleCount = count;
                break;
            }
        }
    }

    tags.forEach((tag, index) => {
        tag.hidden = index >= visibleCount;
    });
    const hiddenCount = tags.length - visibleCount;
    more.hidden = hiddenCount === 0;
    if (hiddenCount) {
        more.textContent = `+${hiddenCount}`;
        more.setAttribute('aria-label', `还有 ${hiddenCount} 个标签`);
        more.title = `还有 ${hiddenCount} 个标签`;
    } else {
        more.removeAttribute('aria-label');
        more.removeAttribute('title');
    }
}

function layoutSingleLineTagGroups() {
    view?.querySelectorAll('[data-single-line-tags]').forEach(layoutSingleLineTags);
}

function syncStickyOffsets(sticky = view?.querySelector('.group-next-wish-sticky')) {
    if (!view) return;
    const wishHeader = view.querySelector(
        '.group-library-section--wish .group-library-section-head'
    );
    const headerHeight = wishHeader
        ? Math.ceil(wishHeader.getBoundingClientRect().height)
        : 0;
    if (wishHeader) {
        view.style.setProperty('--group-wish-header-height', `${headerHeight}px`);
    } else {
        view.style.removeProperty('--group-wish-header-height');
    }
    if (!sticky) {
        if (wishHeader) {
            view.style.setProperty(
                '--group-next-wish-sticky-offset',
                `${headerHeight + 10}px`
            );
        } else {
            view.style.removeProperty('--group-next-wish-sticky-offset');
        }
        return;
    }
    const offset = headerHeight +
        Math.ceil(sticky.getBoundingClientRect().height);
    view.style.setProperty('--group-next-wish-sticky-offset', `${offset}px`);
}

function scheduleListLayout() {
    cancelAnimationFrame(listLayoutFrame);
    listLayoutFrame = requestAnimationFrame(() => {
        listLayoutFrame = 0;
        const sticky = view?.querySelector('.group-next-wish-sticky');
        layoutSingleLineTagGroups();
        if (!sticky) {
            syncStickyOffsets();
            return;
        }
        syncStickyOffsets(sticky);
    });
}

function bindListLayout() {
    listLayoutObserver?.disconnect();
    listLayoutObserver = null;
    const list = view?.querySelector('.group-library-list');
    const sticky = view?.querySelector('.group-next-wish-sticky');
    const wishHeader = view?.querySelector(
        '.group-library-section--wish .group-library-section-head'
    );
    if (!list) {
        cancelAnimationFrame(listLayoutFrame);
        listLayoutFrame = 0;
        syncStickyOffsets();
        return;
    }
    if ('ResizeObserver' in window) {
        listLayoutObserver = new ResizeObserver(scheduleListLayout);
        listLayoutObserver.observe(list);
        if (sticky) listLayoutObserver.observe(sticky);
        if (wishHeader) listLayoutObserver.observe(wishHeader);
    }
    scheduleListLayout();
}

function wishTimelineHtml(items) {
    if (!items.length) return '';
    const groups = WISH_STATUS_ORDER
        .map(status => ({
            status,
            items: items.filter(wish =>
                wishStatusKey(wish?.spec?.status) === status
            )
        }))
        .filter(group => group.items.length);
    return `<div class="group-wish-status-groups">
        ${groups.map(group => `
            <section class="group-wish-status-group" data-wish-group-status="${group.status}"
                aria-labelledby="groupWishStatus${group.status}">
                <header class="group-wish-status-head">
                    <h4 id="groupWishStatus${group.status}">
                        ${escapeHtml(wishStatusLabel(group.status))}
                    </h4>
                    <span>${group.items.length} 个地点</span>
                </header>
                <div class="group-wish-status-list">
                    ${group.items.map(wishRowHtml).join('')}
                </div>
            </section>`).join('')}
    </div>`;
}

function listMoreHtml(total, rendered) {
    if (rendered >= total) return '';
    return `<button id="groupListMore" class="fp-btn group-list-more" type="button">
        显示更多，还剩 ${total - rendered} 条
    </button>`;
}

function listItemsHtml() {
    if (deepLinkError === 'unavailable') {
        return `<div class="group-library-empty" role="alert">
            <h3>记录不存在或尚未公开</h3>
            <p>这个链接可能已被删除、改为私密，或者地址不完整。</p>
            <button type="button" class="fp-btn" data-clear-deep-link>查看全部旅途集</button>
        </div>`;
    }
    const items = activeFilter === 'all' ? allListEntries() : filteredGroups();
    const wishItems = filteredWishes();
    const total = activeFilter === 'wish' ? wishItems.length : items.length;
    if (!total) {
        return `<div class="group-library-empty">
            <h3>${groups.length || wishes.length ? '没有符合筛选的记录' : '还没有旅程、收藏或未来足迹'}</h3>
            <p>${groups.length || wishes.length
                ? '切换到其他类型看看。'
                : '在后台创建第一段旅程、主题收藏或未来足迹。'}</p>
        </div>`;
    }
    const groupSection = (type, title, description, allSectionItems, renderedItems = allSectionItems) => {
        if (!allSectionItems.length) return '';
        const id = type === 'trip' ? 'groupTripSectionTitle' : 'groupCollectionSectionTitle';
        const countText = type === 'trip'
            ? `${allSectionItems.length} 段旅程`
            : `${allSectionItems.length} 个收藏`;
        return `<section class="group-library-section group-library-section--${type}" aria-labelledby="${id}">
            <header class="group-library-section-head">
                <div>
                    <h3 id="${id}">${title}</h3>
                    <p>${description}</p>
                </div>
                <span>${countText}</span>
            </header>
            <div class="group-card-grid group-card-grid--${type}">
                ${renderedItems.map((group, index) => cardHtml(group, index)).join('')}
            </div>
        </section>`;
    };
    const wishSection = (allSectionItems, description, renderedItems = allSectionItems) => {
        if (!allSectionItems.length) return '';
        return `<section class="group-library-section group-library-section--wish"
            aria-labelledby="groupWishSectionTitle">
            <header class="group-library-section-head">
                <div>
                    <h3 id="groupWishSectionTitle">未来足迹</h3>
                    <p>${description}</p>
                </div>
                <span>${allSectionItems.length} 个地点</span>
            </header>
            ${nextWishHtml(nextWishOf(allSectionItems))}
            ${wishTimelineHtml(renderedItems)}
        </section>`;
    };
    if (activeFilter === 'trip') {
        const rendered = items.slice(0, visibleListCount);
        const content = groupSection(
            'trip',
            '旅程',
            GROUP_SECTION_COPY.trip,
            items,
            rendered
        );
        return content + listMoreHtml(items.length, rendered.length);
    }
    if (activeFilter === 'collection') {
        const rendered = items.slice(0, visibleListCount);
        const content = groupSection(
            'collection',
            '收藏',
            GROUP_SECTION_COPY.collection,
            items,
            rendered
        );
        return content + listMoreHtml(items.length, rendered.length);
    }
    if (activeFilter === 'wish') {
        const rendered = wishItems.slice(0, visibleListCount);
        const content = wishSection(
            wishItems,
            GROUP_SECTION_COPY.wish,
            rendered
        );
        return content + listMoreHtml(wishItems.length, rendered.length);
    }
    const groupItems = items.filter(item => item.kind === 'group');
    const wishEntries = items
        .filter(item => item.kind === 'wish')
        .map(item => item.data);
    const renderedGroups = groupItems.slice(0, visibleListCount);
    const wishSlots = Math.max(0, visibleListCount - renderedGroups.length);
    const renderedWishes = wishEntries.slice(0, wishSlots);
    const content = [
        groupSection(
            'trip',
            '旅程',
            GROUP_SECTION_COPY.trip,
            groupItems.filter(item => item.data.groupType === 'trip')
                .map(item => item.data),
            renderedGroups.filter(item => item.data.groupType === 'trip')
                .map(item => item.data)
        ),
        groupSection(
            'collection',
            '收藏',
            GROUP_SECTION_COPY.collection,
            groupItems.filter(item => item.data.groupType === 'collection')
                .map(item => item.data),
            renderedGroups.filter(item => item.data.groupType === 'collection')
                .map(item => item.data)
        ),
        wishSection(
            wishEntries,
            GROUP_SECTION_COPY.wish,
            renderedWishes
        )
    ].filter(Boolean).join('');
    return content + listMoreHtml(
        items.length,
        renderedGroups.length + renderedWishes.length
    );
}

function bindGroupCards() {
    view.querySelectorAll('[data-group-key]').forEach(button => {
        button.addEventListener('click', () => openDetail(button.dataset.groupKey, true));
    });
    view.querySelectorAll('[data-wish-key]').forEach(button => {
        button.addEventListener('click', () => openWishDetail(button.dataset.wishKey, true));
    });
    view.querySelector('[data-clear-deep-link]')?.addEventListener('click', () => {
        deepLinkError = '';
        setUrl(false, true);
        renderList();
        view.querySelector('#footprintGroupsBack')?.focus({ preventScroll: true });
        announce('已显示全部旅途集');
    });
}

function bindListMore() {
    const button = view?.querySelector('#groupListMore');
    if (!button || button.dataset.bound === 'true') return;
    button.dataset.bound = 'true';
    button.addEventListener('click', () => {
        const list = view.querySelector('.group-library-list');
        const scrollTop = list?.scrollTop || 0;
        visibleListCount += LIST_PAGE_SIZE;
        renderListItems();
        requestAnimationFrame(() => {
            if (list) list.scrollTop = scrollTop;
            const focusTarget = view.querySelector('#groupListMore') ||
                [...view.querySelectorAll('[data-group-key], [data-wish-key]')].at(-1);
            focusTarget?.focus({ preventScroll: true });
        });
        announce('已显示更多旅途集');
    });
}

function bindSectionLanding(list, initialScrollTop = list?.scrollTop || 0) {
    if (!list || list.dataset.sectionLandingBound === 'true') return;
    list.dataset.sectionLandingBound = 'true';
    const landed = new WeakSet();
    let previousScrollTop = initialScrollTop;
    let frame = 0;
    let landingHold = null;
    let wheelGestureActive = false;
    let wheelIdleTimer = 0;

    const update = () => {
        frame = 0;
        const currentScrollTop = list.scrollTop;
        if (landingHold) {
            if (!landingHold.section.isConnected ||
                currentScrollTop < landingHold.start - 0.5) {
                landingHold = null;
            } else if (currentScrollTop > landingHold.start + 0.5) {
                list.scrollTop = landingHold.start;
                previousScrollTop = landingHold.start;
                return;
            }
        }
        const listRect = list.getBoundingClientRect();
        const scrollingDown = currentScrollTop > previousScrollTop + 0.5;
        for (const section of list.querySelectorAll('.group-library-section')) {
            const sectionStart = section.getBoundingClientRect().top -
                listRect.top +
                currentScrollTop;
            if (currentScrollTop < sectionStart - 24) {
                landed.delete(section);
                continue;
            }
            if (
                scrollingDown &&
                previousScrollTop < sectionStart - 0.5 &&
                currentScrollTop > sectionStart + 0.5 &&
                !landed.has(section)
            ) {
                landingHold = {
                    section,
                    start: Math.max(0, Math.round(sectionStart))
                };
                list.scrollTop = landingHold.start;
                landed.add(section);
                previousScrollTop = list.scrollTop;
                return;
            }
            if (scrollingDown && currentScrollTop >= sectionStart - 1) {
                landed.add(section);
            }
        }
        previousScrollTop = currentScrollTop;
    };

    list.addEventListener('wheel', () => {
        if (!wheelGestureActive) landingHold = null;
        wheelGestureActive = true;
        clearTimeout(wheelIdleTimer);
        wheelIdleTimer = window.setTimeout(() => {
            wheelGestureActive = false;
        }, 160);
    }, { passive: true });
    list.addEventListener('touchstart', () => {
        landingHold = null;
    }, { passive: true });
    list.addEventListener('keydown', event => {
        if (['ArrowDown', 'PageDown', ' ', 'Home', 'End'].includes(event.key)) {
            landingHold = null;
        }
    });
    list.addEventListener('scroll', () => {
        if (frame) return;
        frame = requestAnimationFrame(update);
    }, { passive: true });
}

function filterMotionDirection(previous, next, order) {
    const previousIndex = order.indexOf(previous);
    const nextIndex = order.indexOf(next);
    return nextIndex >= 0 && nextIndex < previousIndex
        ? 'backward'
        : 'forward';
}

function animateListItems(list, direction) {
    if (!list) return;
    window.clearTimeout(list.filterSwapTimer);
    list.classList.remove('is-filter-swapping');
    list.dataset.filterDirection = direction;
    [...list.querySelectorAll('.group-library-card, .group-wish-row')].forEach((card, index) => {
        card.style.setProperty(
            '--group-card-delay',
            Math.min(index, 8) * 24 + 'ms'
        );
    });
    void list.offsetWidth;
    list.classList.add('is-filter-swapping');
    list.filterSwapTimer = window.setTimeout(() => {
        list.classList.remove('is-filter-swapping');
        list.filterSwapTimer = 0;
    }, LIST_SWAP_ANIMATION_MS);
}

function renderListItems(options = {}) {
    const list = view?.querySelector('.group-library-list');
    if (!list) return;
    list.innerHTML = listItemsHtml();
    bindGroupCards();
    bindListMore();
    bindListLayout();
    requestAnimationFrame(() => syncMediaFrames(list));
    if (options.animate) {
        animateListItems(list, options.direction || 'forward');
    }
}

function bindMobileListTools(list) {
    const shell = list?.closest('.group-library-shell');
    if (!shell) return;
    const top = shell.querySelector('.group-library-rail .group-library-top');
    const filterbar = shell.querySelector('.group-library-filterbar');
    const filters = shell.querySelector('.group-library-filters');
    const main = shell.querySelector('.group-library-main');
    const reduceMotion = window.matchMedia('(prefers-reduced-motion: reduce)');
    const easing = 'cubic-bezier(0.22, 1, 0.36, 1)';
    let compact = false;
    let scrollFrame = 0;
    let phaseTimer = 0;
    let phaseVersion = 0;
    let animations = [];

    const cancelMotion = () => {
        clearTimeout(phaseTimer);
        phaseTimer = 0;
        animations.forEach(animation => animation.cancel());
        animations = [];
    };

    const stopTools = () => {
        shell.classList.remove(
            'is-mobile-tools-open',
            'is-mobile-search-open',
            'is-mobile-filter-open'
        );
        shell.querySelectorAll('[data-mobile-tool]').forEach(button => {
            button.setAttribute('aria-expanded', 'false');
        });
    };

    const animate = (element, keyframes, duration) => {
        if (!element?.animate) return null;
        const animation = element.animate(keyframes, {
            duration,
            easing,
            fill: 'none'
        });
        animations.push(animation);
        return animation;
    };

    const animateLayoutShift = (previous, next) => {
        for (const key of ['main', 'filterbar']) {
            const from = previous[key];
            const to = next[key];
            if (!from || !to) continue;
            const delta = from.top - to.top;
            if (Math.abs(delta) < 0.5) continue;
            animate(
                key === 'main' ? main : filterbar,
                [
                    { transform: `translate3d(0, ${delta}px, 0)` },
                    { transform: 'translate3d(0, 0, 0)' }
                ],
                190
            );
        }
        if (previous.filters && next.filters) {
            const deltaX = previous.filters.left - next.filters.left;
            if (Math.abs(deltaX) >= 0.5) {
                animate(filters, [
                    { transform: `translate3d(${deltaX}px, 0, 0)` },
                    { transform: 'translate3d(0, 0, 0)' }
                ], 190);
            }
        }
    };

    const collapse = () => {
        const version = ++phaseVersion;
        compact = true;
        stopTools();
        if (reduceMotion.matches || !top?.animate) {
            shell.classList.add('is-compact');
            return;
        }
        const previous = {
            main: main?.getBoundingClientRect(),
            filterbar: filterbar?.getBoundingClientRect(),
            filters: filters?.getBoundingClientRect()
        };
        const topAnimation = top.animate([
            { opacity: 1, transform: 'translate3d(0, 0, 0)' },
            { opacity: 0, transform: 'translate3d(0, -8px, 0)' }
        ], {
            duration: 80,
            easing: 'ease-out',
            fill: 'forwards'
        });
        animations.push(topAnimation);
        phaseTimer = window.setTimeout(() => {
            phaseTimer = 0;
            if (version !== phaseVersion) return;
            topAnimation.cancel();
            shell.classList.add('is-compact');
            requestAnimationFrame(() => {
                if (version !== phaseVersion) return;
                const next = {
                    main: main?.getBoundingClientRect(),
                    filterbar: filterbar?.getBoundingClientRect(),
                    filters: filters?.getBoundingClientRect()
                };
                animateLayoutShift(previous, next);
            });
        }, 80);
    };

    const expand = () => {
        ++phaseVersion;
        cancelMotion();
        compact = false;
        stopTools();
        if (reduceMotion.matches || !top?.animate) {
            top?.style.removeProperty('opacity');
            top?.style.removeProperty('transform');
            shell.classList.remove('is-compact');
            return;
        }
        const previous = {
            main: main?.getBoundingClientRect(),
            filterbar: filterbar?.getBoundingClientRect(),
            filters: filters?.getBoundingClientRect()
        };
        if (top) {
            top.style.opacity = '0';
            top.style.transform = 'translate3d(0, -8px, 0)';
        }
        shell.classList.remove('is-compact');
        requestAnimationFrame(() => {
            const next = {
                main: main?.getBoundingClientRect(),
                filterbar: filterbar?.getBoundingClientRect(),
                filters: filters?.getBoundingClientRect()
            };
            animateLayoutShift(previous, next);
            if (top) {
                const reveal = top.animate([
                    { opacity: 0, transform: 'translate3d(0, -8px, 0)' },
                    { opacity: 1, transform: 'translate3d(0, 0, 0)' }
                ], {
                    duration: 160,
                    easing,
                    fill: 'forwards'
                });
                animations.push(reveal);
                reveal.finished.then(() => {
                    top.style.removeProperty('opacity');
                    top.style.removeProperty('transform');
                }).catch(() => {
                    top.style.removeProperty('opacity');
                    top.style.removeProperty('transform');
                });
            }
        });
    };

    const updateCompactState = () => {
        scrollFrame = 0;
        const next = list.scrollTop > 18;
        if (next === compact) return;
        if (next) collapse();
        else expand();
    };

    list.addEventListener('scroll', () => {
        if (scrollFrame) return;
        scrollFrame = requestAnimationFrame(updateCompactState);
    }, { passive: true });
    updateCompactState();
}

function syncWishStatusButtons() {
    view?.querySelectorAll('[data-wish-status-filter]').forEach(button => {
        button.setAttribute(
            'aria-pressed',
            String((button.dataset.wishStatusFilter || 'all') === wishStatusFilter)
        );
    });
}

function renderList(options = {}) {
    if (!view) return;
    if (!options.restore) visibleListCount = LIST_PAGE_SIZE;
    view.classList.toggle('no-top-entry-animation', options.animateTop === false);
    const counts = filterCounts();
    const summary = [
        counts.trip ? `${counts.trip} 段旅程` : '',
        counts.collection ? `${counts.collection} 个收藏` : '',
        counts.wish ? `${counts.wish} 个未来足迹` : ''
    ].filter(Boolean).join('，') || '等待第一段旅行记录';
    const backLabel = deps.exitGroups ? '返回足迹地图' : '返回地图';
    view.innerHTML = `
        <div class="group-library-shell">
            <aside class="group-library-rail">
                <header class="group-library-top">
                    <button id="footprintGroupsBack" class="fp-btn" type="button" aria-label="${backLabel}">
                        <span aria-hidden="true">←</span><span>${backLabel}</span>
                    </button>
                    <div class="group-library-title">
                        <p>旅行组合</p>
                        <h2>我的旅途集</h2>
                        <span>${escapeHtml(summary)}</span>
                    </div>
                </header>
                <div class="group-library-filterbar">
                    <div class="group-library-filter-row">
                        <button class="group-mobile-back" type="button" data-mobile-back
                            aria-label="${backLabel}">←</button>
                        <nav class="group-library-filters" aria-label="筛选旅途集">
                            ${[
                                ['all', '全部'],
                                ['trip', '旅程'],
                                ['collection', '收藏'],
                                ['wish', '未来足迹']
                            ].map(([key, label]) => `
                                <button type="button" data-group-filter="${key}"
                                    aria-pressed="${activeFilter === key}">
                                    <span>${label}</span><b>${counts[key]}</b>
                                </button>
                            `).join('')}
                        </nav>
                        <div class="group-mobile-actions" aria-label="旅途集工具">
                            <button type="button" data-mobile-tool="search"
                                aria-expanded="false" aria-controls="groupLibraryTools">搜索</button>
                            <button type="button" data-mobile-tool="filter"
                                aria-expanded="false"
                                aria-controls="groupLibraryTools${activeFilter === 'wish'
                                    ? ' groupWishStatusFilters'
                                    : ''}">筛选</button>
                        </div>
                    </div>
                    <div class="group-library-tools" id="groupLibraryTools">
                        ${activeFilter === 'wish' &&
                        wishes.some(wish => wish.spec.status !== 'visited') ? `
                            <button type="button" class="group-wish-layer-toggle"
                                aria-pressed="${wishLayerVisible}">
                                地图显示
                            </button>` : ''}
                        <label class="group-library-sort">
                            <span class="sr-only">排序旅途集</span>
                            <select aria-label="排序旅途集">
                                <option value="ordered"${listSort === 'ordered' ? ' selected' : ''}>推荐顺序</option>
                                <option value="recent"${listSort === 'recent' ? ' selected' : ''}>最近更新</option>
                                <option value="title"${listSort === 'title' ? ' selected' : ''}>名称</option>
                            </select>
                            <svg class="group-library-sort-chevron" viewBox="0 0 12 12"
                                aria-hidden="true">
                                <path d="m3 4.5 3 3 3-3"></path>
                            </svg>
                        </label>
                        <label class="group-library-search">
                            <span class="sr-only">搜索旅途集</span>
                            <input type="search" value="${escapeHtml(searchQuery)}"
                                placeholder="搜索标题、成员或地点" autocomplete="off">
                        </label>
                    </div>
                    ${activeFilter === 'wish' ? `
                        <div class="group-wish-status-filters" id="groupWishStatusFilters"
                            role="group" aria-label="筛选未来足迹状态">
                            ${[
                                ['all', '全部状态'],
                                ...WISH_STATUS_ORDER.map(key => [key, wishStatusLabel(key)])
                            ].map(([key, label]) => `
                                <button type="button" data-wish-status-filter="${key}"
                                    aria-pressed="${wishStatusFilter === key}">
                                    ${key === 'all' ? '' : `<i class="wish-status-swatch"
                                        data-status="${key}" aria-hidden="true"></i>`}
                                    <span>${label}</span>
                                </button>
                            `).join('')}
                        </div>` : ''}
                </div>
            </aside>
            <main class="group-library-main">
                <div class="group-library-list"></div>
            </main>
        </div>`;
    renderListItems();
    const list = view.querySelector('.group-library-list');
    if (options.restore && list) list.scrollTop = listScrollTop;
    bindMobileListTools(list);
    bindSectionLanding(list, options.restore ? listScrollTop : list?.scrollTop || 0);
    view.querySelector('#footprintGroupsBack')?.addEventListener('click', () => closeFootprintGroups());
    view.querySelectorAll('[data-group-filter]').forEach(button => {
        button.addEventListener('click', () => {
            const nextFilter = button.dataset.groupFilter || 'all';
            const direction = filterMotionDirection(
                activeFilter,
                nextFilter,
                GROUP_FILTER_ORDER
            );
            activeFilter = nextFilter;
            const list = view.querySelector('.group-library-list');
            if (list) listScrollTop = 0;
            renderList({
                animateTop: false,
                animateList: true,
                direction
            });
            const nextButton = view.querySelector(
                `[data-group-filter="${CSS.escape(nextFilter)}"]`
            );
            nextButton?.focus({ preventScroll: true });
            announce(`已切换到${button.querySelector('span')?.textContent || '全部'}，共 ${filterCounts()[nextFilter]} 条`);
        });
    });
    const search = view.querySelector('.group-library-search input');
    const applySearch = () => {
        if (!search) return;
        searchQuery = search.value;
        visibleListCount = LIST_PAGE_SIZE;
        renderListItems();
        const list = view.querySelector('.group-library-list');
        if (list) list.scrollTop = 0;
        const resultCount = activeFilter === 'wish'
            ? filteredWishes().length
            : (activeFilter === 'all' ? allListEntries().length : filteredGroups().length);
        announce(`筛选结果 ${resultCount} 条`);
    };
    const scheduleSearch = () => {
        clearTimeout(searchTimer);
        searchTimer = window.setTimeout(applySearch, 150);
    };
    search?.addEventListener('compositionstart', () => {
        searchComposing = true;
    });
    search?.addEventListener('compositionend', () => {
        searchComposing = false;
        scheduleSearch();
    });
    search?.addEventListener('input', () => {
        if (searchComposing || search?.matches(':disabled')) return;
        scheduleSearch();
    });
    const sort = view.querySelector('.group-library-sort select');
    sort?.addEventListener('change', () => {
        listSort = sort.value;
        visibleListCount = LIST_PAGE_SIZE;
        renderListItems();
        const list = view.querySelector('.group-library-list');
        if (list) list.scrollTop = 0;
        announce(`已按${sort.options[sort.selectedIndex]?.text || '推荐顺序'}排序`);
    });
    const wishLayerToggle = view.querySelector('.group-wish-layer-toggle');
    wishLayerToggle?.addEventListener('click', () => {
        wishLayerVisible = !wishLayerVisible;
        wishLayerToggle.setAttribute('aria-pressed', String(wishLayerVisible));
        if (wishLayerVisible && deps.openMapView?.({ wishLayer: true })) return;
        const count = deps.setWishLayerVisible?.(wishLayerVisible, wishes) || 0;
        announce(wishLayerVisible
            ? `已在地图中显示 ${count} 个未来足迹`
            : '已关闭未来足迹图层');
        if (wishLayerVisible) closeFootprintGroups(false);
        if (wishLayerVisible) requestAnimationFrame(applyWishLayerMapMode);
    });
    view.querySelectorAll('[data-wish-status-filter]').forEach(button => {
        button.addEventListener('click', () => {
            const nextStatus = button.dataset.wishStatusFilter || 'all';
            const direction = filterMotionDirection(
                wishStatusFilter,
                nextStatus,
                WISH_FILTER_ORDER
            );
            wishStatusFilter = nextStatus;
            syncWishStatusButtons();
            visibleListCount = LIST_PAGE_SIZE;
            renderListItems({ animate: true, direction });
            announce(`未来足迹已切换到${button.textContent.trim() || '全部状态'}，共 ${filteredWishes().length} 条`);
        });
    });
    if (options.animateList) {
        animateListItems(
            view.querySelector('.group-library-list'),
            options.direction || 'forward'
        );
    }
    if (options.restore) {
        requestAnimationFrame(() => {
            if (list) list.scrollTop = listScrollTop;
            const target = listFocusKey
                ? view.querySelector(
                    `[data-group-key="${CSS.escape(listFocusKey)}"], ` +
                    `[data-wish-key="${CSS.escape(listFocusKey)}"]`
                )
                : view.querySelector(`[data-group-filter="${activeFilter}"]`);
            target?.focus({ preventScroll: true });
        });
    }
}

function memberCardHtml(member, index, segment) {
    const image = memberThumbnail(member);
    const distanceLabel = index ? '从上一站' : '路线';
    const distanceValue = index
        ? groupDistanceText(segment)
        : '旅程起点';
    const distanceState = !index || segment?.km != null ? 'ready' : 'missing';
    return `
        <li class="group-member-row">
            <button type="button" class="group-member-main" data-member-key="${escapeHtml(member.key)}"
                aria-label="查看第 ${index + 1} 站：${escapeHtml(member.name)}">
                <span class="group-member-photo group-media-frame${image ? '' : ' is-media-empty'}">
                    <span class="group-member-index" aria-hidden="true">${index + 1}</span>
                    <span class="group-media-fallback" aria-hidden="true">${escapeHtml((member.city || member.name).slice(0, 1))}</span>
                    ${image
                        ? `<img class="group-media-image" src="${escapeHtml(image)}" alt=""
                            ${imageLoadingAttrs(false)}>`
                        : ''}
                </span>
                <span class="group-member-copy">
                    <strong>${escapeHtml(member.name)}</strong>
                    <span>${escapeHtml([member.city, member.province].filter(Boolean).join(' / ') || '未解析地区')}</span>
                    ${member.address
                        ? `<span class="group-member-address" title="${escapeHtml(member.address)}">${escapeHtml(member.address)}</span>`
                        : ''}
                </span>
                <time class="group-member-date" datetime="${escapeHtml(member.createTime)}">
                    <small>访问日期</small>
                    <b>${escapeHtml(formatDate(member.createTime, true))}</b>
                </time>
                <span class="group-member-meta">
                    <span class="group-member-distance is-${distanceState}">
                        <small>${distanceLabel}</small>
                        <b>${escapeHtml(distanceValue)}</b>
                    </span>
                    <span class="group-member-open" aria-hidden="true">
                        查看足迹 <i>→</i>
                    </span>
                </span>
            </button>
            <span class="group-member-locate-badge" aria-hidden="true">已定位 · 第 ${index + 1} 站</span>
        </li>`;
}

function memberDayParts(value) {
    const raw = String(value || '');
    const matched = raw.match(/^(\d{4})-(\d{2})-(\d{2})/);
    const date = matched
        ? new Date(Number(matched[1]), Number(matched[2]) - 1, Number(matched[3]))
        : new Date(value);
    if (!Number.isFinite(date.getTime())) {
        return {
            key: 'unknown',
            dateText: '日期未记录',
            weekday: '',
            datetime: ''
        };
    }
    const month = String(date.getMonth() + 1).padStart(2, '0');
    const day = String(date.getDate()).padStart(2, '0');
    return {
        key: `${date.getFullYear()}-${month}-${day}`,
        dateText: `${month}.${day}`,
        weekday: new Intl.DateTimeFormat('zh-CN', { weekday: 'short' }).format(date),
        datetime: `${date.getFullYear()}-${month}-${day}`
    };
}

function tripDayGroupsHtml(group, start, end) {
    const days = [];
    const byDay = new Map();
    group.members.slice(start, end).forEach((member, offset) => {
        const index = start + offset;
        const parts = memberDayParts(member.createTime);
        if (!byDay.has(parts.key)) {
            const bucket = { parts, members: [] };
            byDay.set(parts.key, bucket);
            days.push(bucket);
        }
        byDay.get(parts.key).members.push({ member, index });
    });
    return days.map((day, dayIndex) => {
        const distanceKm = day.members.reduce((sum, item) =>
            sum + (item.index > 0 ? (group.segments[item.index - 1]?.km || 0) : 0), 0
        );
        const firstTime = formatDate(day.members[0]?.member.createTime, true).slice(-5);
        const lastTime = formatDate(day.members[day.members.length - 1]?.member.createTime, true).slice(-5);
        const timeText = firstTime === lastTime ? firstTime : `${firstTime} 至 ${lastTime}`;
        const id = `groupTripDay${dayIndex}`;
        return `
            <li class="group-trip-day" aria-labelledby="${id}"
                data-group-batch-key="day:${escapeHtml(day.key)}">
                <header class="group-trip-day-head" id="${id}">
                    <div class="group-trip-day-date">
                        <time datetime="${escapeHtml(day.parts.datetime)}">
                            <b>${escapeHtml(day.parts.dateText)}</b>
                            <small>${escapeHtml(day.parts.weekday)}</small>
                        </time>
                        <span>第 ${dayIndex + 1} 天</span>
                    </div>
                    <div class="group-trip-day-summary">
                        <span>${day.members.length} 站</span>
                        <span>${escapeHtml(timeText)}</span>
                        ${distanceKm > 0
                            ? `<span>移动 ${Math.round(distanceKm).toLocaleString('zh-CN')} 公里</span>`
                            : ''}
                    </div>
                </header>
                <ol class="group-trip-day-list${day.members.length === 1 ? ' is-single' : ''}">
                    ${day.members.map(({ member, index }) =>
                        memberCardHtml(
                            member,
                            index,
                            index ? group.segments[index - 1] : null
                        )
                    ).join('')}
                </ol>
            </li>`;
    }).join('');
}

function collectionMemberHtml(member, index) {
    const image = memberThumbnail(member);
    return `
        <button type="button" class="group-collection-item" data-member-key="${escapeHtml(member.key)}"
            aria-label="查看第 ${index + 1} 个收藏：${escapeHtml(member.name)}">
            <span class="group-collection-photo group-media-frame${image ? '' : ' is-media-empty'}">
                <span class="group-media-fallback" aria-hidden="true">${escapeHtml((member.city || member.name).slice(0, 1))}</span>
                ${image
                    ? `<img class="group-media-image" src="${escapeHtml(image)}" alt=""
                        ${imageLoadingAttrs(false)}>`
                    : ''}
            </span>
            <span class="group-collection-item-copy">
                <b>${escapeHtml(member.name)}</b>
                <small>${escapeHtml([member.city, member.province].filter(Boolean).join(' / ') || '未解析地区')}</small>
                <time datetime="${escapeHtml(member.createTime)}">${escapeHtml(formatDate(member.createTime, true))}</time>
            </span>
            <i aria-hidden="true">${index + 1}</i>
        </button>`;
}

function collectionMemberListHtml(group, end) {
    const groups = groupCollectionMembers(
        group.members.slice(0, end),
        group.collectionGroupMode
    );
    if (group.collectionGroupMode === 'none') {
        return `<div class="group-collection-grid count-${groups[0].entries.length}"
            data-group-batch-key="all">
            ${groups[0].entries.map(({ member, index }) =>
                collectionMemberHtml(member, index)
            ).join('')}
        </div>`;
    }
    return groups.map((section, sectionIndex) => `
            <section class="group-collection-chapter"
                aria-labelledby="groupCollectionChapter${sectionIndex}"
                data-group-batch-key="chapter:${escapeHtml(section.key)}">
                <header class="group-collection-chapter-head">
                    <div>
                        <h3 id="groupCollectionChapter${sectionIndex}">
                            ${escapeHtml(section.label)}
                        </h3>
                        ${section.description
                            ? `<p>${escapeHtml(section.description)}</p>`
                            : ''}
                    </div>
                    <span>${section.entries.length} 个地点</span>
                </header>
                <div class="group-collection-grid count-${section.entries.length}">
                    ${section.entries.map(({ member, index }) =>
                        collectionMemberHtml(member, index)
                    ).join('')}
                </div>
            </section>`).join('');
}

function memberBatchHtml(group, start, end) {
    if (group.groupType === 'trip') {
        return tripDayGroupsHtml(group, start, end);
    }
    return collectionMemberListHtml(group, end);
}

function mergeMemberBatch(memberList, group) {
    if (!memberList) return;
    const template = document.createElement('template');
    template.innerHTML = memberBatchHtml(group, 0, visibleMemberCount);
    const incoming = [...template.content.children];
    const existing = [...memberList.children];
    const lastExisting = existing.at(-1);
    const lastKey = lastExisting?.dataset?.groupBatchKey || '';
    const replaceFrom = lastKey
        ? incoming.findIndex(node => node.dataset.groupBatchKey === lastKey)
        : -1;
    incoming.forEach((node, index) => {
        if (index === replaceFrom && lastExisting) {
            lastExisting.replaceWith(node);
        } else if (index > replaceFrom || replaceFrom < 0) {
            memberList.append(node);
        }
    });
}

function memberMoreHtml(group) {
    const remaining = Math.max(0, group.members.length - visibleMemberCount);
    if (!remaining) return '';
    return `<button id="groupLoadMore" class="fp-btn group-load-more" type="button">
        继续加载剩余 ${remaining} 条
    </button>`;
}

function updateMapDock() {
    if (!mapDock || !activeGroup) return;
    if (returnButton) returnButton.textContent = '返回旅程';
    const member = activeGroup.members[mapMemberIndex] || activeGroup.members[0];
    const total = activeGroup.members.length;
    const activeMember = mapMemberActivated ? member : null;
    if (mapDockType) mapDockType.textContent = typeText(activeGroup);
    if (mapDockTitle) mapDockTitle.textContent = activeGroup.title;
    if (mapDockStation) {
        mapDockStation.textContent = activeGroup.groupType === 'trip' && activeMember
            ? activeMember.name
            : '收录进度';
        if (activeGroup.groupType === 'trip' && !activeMember) {
            mapDockStation.textContent = '尚未开始';
        }
    }
    if (mapDockProgress) {
        mapDockProgress.textContent = activeGroup.groupType === 'trip' && activeMember
            ? `第 ${mapMemberIndex + 1} 站 / 共 ${total} 站`
            : (activeGroup.groupType === 'trip'
                ? `共 ${total} 站，等待开始`
                : progressText(activeGroup));
    }
    if (mapDockMeta) {
        const dateText = cardRangeText(activeGroup);
        const placeText = activeMember
            ? [activeMember.city, activeMember.province].filter(Boolean).join(' / ')
            : '';
        const distanceText = activeGroup.groupType === 'trip'
            ? `直线约 ${Math.round(activeGroup.distanceKm).toLocaleString('zh-CN')} 公里`
            : `${activeGroup.cityCount} 座城市，${activeGroup.provinceCount} 个省份`;
        mapDockMeta.textContent = [dateText, placeText, distanceText].filter(Boolean).join('，');
    }
    if (mapDockMeter) {
        const current = activeGroup.groupType === 'trip'
            ? (mapMemberActivated ? mapMemberIndex + 1 : 0)
            : activeGroup.members.length;
        const maximum = activeGroup.groupType === 'trip'
            ? total
            : Math.max(activeGroup.targetCount || total, total);
        const progress = maximum > 0 ? Math.min(100, Math.round(current / maximum * 100)) : 0;
        mapDockMeter.style.setProperty('--group-map-progress', `${progress}%`);
        mapDockMeter.setAttribute('aria-valuemax', String(maximum));
        mapDockMeter.setAttribute('aria-valuenow', String(current));
        mapDockMeter.setAttribute(
            'aria-valuetext',
            activeGroup.groupType === 'trip'
                ? (mapMemberActivated
                    ? `第 ${current} 站，共 ${maximum} 站`
                    : `尚未开始，共 ${maximum} 站`)
                : `已收录 ${current} 条，目标 ${maximum} 条`
        );
    }
    if (mapDockPrev) mapDockPrev.hidden = activeGroup.groupType !== 'trip';
    if (mapDockNext) mapDockNext.hidden = activeGroup.groupType !== 'trip';
    if (mapDockNext) {
        mapDockNext.textContent = !mapMemberActivated ? '开始第 1 站' : '下一站';
    }
    if (mapDockPrev) {
        mapDockPrev.disabled = !mapMemberActivated || mapMemberIndex <= 0;
    }
    if (mapDockNext) {
        mapDockNext.disabled = total === 0 ||
            (mapMemberActivated && mapMemberIndex >= total - 1);
    }
}

function syncWishSceneModeControl() {
    if (!mapSceneModeButton) return;
    const visible = wishLayerMapMode || !!(activeWish && activeFromMap);
    mapSceneModeButton.hidden = !visible;
    const to3D = !!deps.isAmapMode?.();
    mapSceneModeButton.textContent = to3D ? '3D 地球' : '2D 地图';
    mapSceneModeButton.title = to3D ? '切换到 3D 地球' : '切换到 2D 平面地图';
}

function focusMapMember(index) {
    if (!activeGroup || index < 0 || index >= activeGroup.members.length) return;
    const group = activeGroup;
    mapMemberIndex = index;
    mapMemberActivated = true;
    updateMapDock();
    deps.activateGroupMember?.(activeGroup, index);
    clearTimeout(mapFocusTimer);
    mapFocusTimer = setTimeout(() => {
        deps.focusGroupMember?.(group, index);
    }, 260);
    announce(`正在地图查看第 ${index + 1} 站，${activeGroup.members[index].name}`);
}

function stepMapMember(delta) {
    if (!activeGroup || activeGroup.groupType !== 'trip') return;
    const next = mapMemberActivated
        ? mapMemberIndex + delta
        : (delta > 0 ? mapMemberIndex : -1);
    if (next < 0 || next >= activeGroup.members.length) return;
    focusMapMember(next);
}

function trackMapMember(key) {
    if (!activeGroup || !activeFromMap) return false;
    const index = activeGroup.members.findIndex(member => member.key === key);
    if (index < 0) return false;
    mapMemberIndex = index;
    mapMemberActivated = true;
    updateMapDock();
    announce(`第 ${index + 1} 站，共 ${activeGroup.members.length} 站`);
    return true;
}

function openMemberFromDetail(member) {
    if (!member || !activeGroup) return;
    const group = activeGroup;
    detailScrollTop = view.querySelector('.group-detail')?.scrollTop || detailScrollTop;
    detailFocusKey = member.key;
    closeOverlay(false);
    deps.openMember(member, {
        backLabel: group.groupType === 'trip' ? '返回旅程' : '返回收藏',
        onClose: () => {
            activeGroup = group;
            activeFromMap = false;
            showOverlay();
            renderDetail();
            announce(`已返回${typeText(group)}：${group.title}`);
        }
    });
}

function openWishRealizedMember(member) {
    if (!member || !activeWish) return;
    const wish = activeWish;
    detailScrollTop = view.querySelector('.group-detail')?.scrollTop || detailScrollTop;
    closeOverlay(false);
    deps.openMember(member, {
        backLabel: '返回未来足迹',
        onClose: () => {
            activeWish = wish;
            activeGroup = null;
            activeFromMap = false;
            showOverlay();
            renderWishDetail();
            announce(`已返回未来足迹：${wish.spec.title}`);
        }
    });
}

function detailStatsHtml(group) {
    return `
        <dl class="group-detail-stats">
            <div><dt>${group.groupType === 'trip' ? '日期' : '完成度'}</dt>
                <dd>${escapeHtml(group.groupType === 'trip' ? rangeText(group) : progressText(group))}</dd></div>
            <div><dt>${group.groupType === 'trip' ? '站点' : '收录'}</dt>
                <dd>${group.members.length} 条足迹</dd></div>
            <div><dt>覆盖</dt><dd>${group.cityCount} 座城市，${group.provinceCount} 个省份</dd></div>
            <div><dt>${group.groupType === 'trip' ? '直线距离' : '照片'}</dt>
                <dd>${group.groupType === 'trip'
                    ? `${Math.round(group.distanceKm).toLocaleString('zh-CN')} 公里`
                    : `${group.photoCount} 张`}</dd></div>
        </dl>`;
}

function detailWarningsHtml(group) {
    return [
        group.missingCount
            ? `<p class="group-detail-warning">${group.missingCount} 个成员足迹已失效，统计中已跳过。</p>`
            : '',
        group.unlocatableCount
            ? `<p class="group-detail-warning">${group.unlocatableCount} 个成员缺少有效坐标，地图和距离统计中已跳过。</p>`
            : ''
    ].join('');
}

function tripDetailHeroHtml(group) {
    const routeMembers = group.members.slice(0, 7);
    const cover = group.cover || '';
    const routePreview = routeMembers.map((member, index) => `
        <li class="${index === 0 ? 'is-start' : ''}${index === routeMembers.length - 1 ? ' is-end' : ''}">
            <button type="button" data-route-member-key="${escapeHtml(member.key)}"
                aria-label="跳到第 ${index + 1} 站：${escapeHtml(member.name)}">
                <i aria-hidden="true"></i>
                <span>${escapeHtml(member.name)}</span>
            </button>
        </li>`).join('');
    return `
        <section class="group-detail-panel group-detail-panel--trip" aria-labelledby="groupDetailTitle">
            <div class="group-trip-detail-visual">
                <div class="group-detail-cover group-trip-detail-cover group-media-frame${cover ? '' : ' is-media-empty'}">
                    <span class="group-media-fallback" aria-hidden="true">${escapeHtml(groupInitial(group, group.members[0]))}</span>
                    ${cover
                        ? `<img class="group-media-image" src="${escapeHtml(cover)}" alt=""
                            ${imageLoadingAttrs(true)}
                            style="--group-cover-focus: ${escapeHtml(group.coverFocus)}">`
                        : ''}
                </div>
            </div>
            <div class="group-detail-heading group-trip-detail-copy">
                <div class="group-detail-kicker">
                    <span>旅程路线</span>
                    ${group.visibility === 'private' ? '<b>私密</b>' : ''}
                </div>
                <h2 id="groupDetailTitle">${escapeHtml(group.title)}</h2>
                <p class="group-detail-description">${escapeHtml(group.description || '这段旅行还没有补上说明。')}</p>
                <div class="group-trip-detail-route">
                    <ol>${routePreview}</ol>
                    ${group.members.length > routeMembers.length
                        ? `<span>还有 ${group.members.length - routeMembers.length} 站</span>`
                        : ''}
                </div>
                ${groupChipsHtml(group)}
                ${detailStatsHtml(group)}
                ${detailWarningsHtml(group)}
            </div>
        </section>`;
}

function collectionDetailHeroHtml(group) {
    const urls = groupMemberPreviewImageUrls(group, 4);
    const tiles = urls.length
        ? urls.map((url, index) => `
            <span class="group-collection-detail-tile group-media-frame${index === 0 ? ' is-hero' : ''}">
                <span class="group-media-fallback" aria-hidden="true">${escapeHtml(groupInitial(group, group.members[index] || group.members[0]))}</span>
                <img class="group-media-image" src="${escapeHtml(url)}" alt=""
                    ${imageLoadingAttrs(index < 2)}>
            </span>`).join('')
        : `<span class="group-collection-detail-tile is-hero group-media-frame is-media-empty">
            <span class="group-media-fallback" aria-hidden="true">${escapeHtml(groupInitial(group, group.members[0]))}</span>
        </span>`;
    const target = Math.max(group.targetCount || group.members.length, group.members.length, 1);
    const progress = Math.min(100, Math.round(group.members.length / target * 100));
    const tileCount = urls.length || 1;
    return `
        <section class="group-detail-panel group-detail-panel--collection" aria-labelledby="groupDetailTitle">
            <div class="group-collection-detail-mosaic tile-count-${tileCount}" aria-hidden="true">${tiles}</div>
            <div class="group-detail-heading group-collection-detail-copy">
                <div class="group-detail-kicker">
                    <span>主题收藏</span>
                    ${group.visibility === 'private' ? '<b>私密</b>' : ''}
                </div>
                <h2 id="groupDetailTitle">${escapeHtml(group.title)}</h2>
                <p class="group-detail-description">${escapeHtml(group.description || '把同一主题的足迹收在一起，慢慢翻看。')}</p>
                ${groupChipsHtml(group)}
                <div class="group-collection-detail-progress"
                    role="progressbar" aria-label="收藏完成度"
                    aria-valuemin="0" aria-valuemax="${target}" aria-valuenow="${group.members.length}">
                    <span><b>${escapeHtml(progressText(group))}</b><i>${progress}%</i></span>
                    <em style="--group-collection-progress: ${progress}%"></em>
                </div>
                ${detailStatsHtml(group)}
                ${detailWarningsHtml(group)}
            </div>
        </section>`;
}

function renderDetail() {
    if (!view || !activeGroup) return;
    const group = activeGroup;
    visibleMemberCount = Math.min(
        Math.max(visibleMemberCount, MEMBER_PAGE_SIZE),
        group.members.length
    );
    const article = safeLink(group.article);
    const isTrip = group.groupType === 'trip';
    const allMembersMissing = group.names.length > 0 && group.members.length === 0;
    const body = group.members.length
        ? `<${isTrip ? 'ol' : 'div'}
                id="groupMemberList"
                class="${isTrip ? 'group-trip-list' : 'group-collection-list'}">
                ${memberBatchHtml(group, 0, visibleMemberCount)}
            </${isTrip ? 'ol' : 'div'}>
            ${memberMoreHtml(group)}`
        : `<div class="group-library-empty">
            <h3>${allMembersMissing
                ? '成员足迹已全部失效'
                : (isTrip ? '这段旅程还没有站点' : '这个收藏还没有内容')}</h3>
            <p>${allMembersMissing
                ? `请在后台编辑这个${typeText(group)}，移除失效引用或补充新的足迹。`
                : (isTrip
                    ? '在后台编辑旅程，从已有足迹中安排第一站。'
                    : '在后台编辑收藏，从已有足迹中挑选地点。')}</p>
        </div>`;

    view.innerHTML = `
        <header class="group-library-top group-detail-top">
            <button id="footprintGroupsBack" class="fp-btn" type="button" aria-label="返回旅途集列表">
                <span aria-hidden="true">←</span><span>${relatedWishReturn
                    ? '返回未来足迹'
                    : (activeFromMap ? '返回地图' : '全部旅途集')}</span>
            </button>
            <div id="groupDetailCompactTitle" class="group-detail-compact-title" hidden>
                <span>${escapeHtml(typeText(group))}</span>
                <strong>${escapeHtml(group.title)}</strong>
            </div>
            <div class="group-library-actions">
                ${activeFromMap
                    ? '<button id="footprintGroupsAll" class="fp-btn" type="button">全部旅途集</button>'
                    : ''}
                <button id="groupCopyLink" class="fp-btn" type="button">${copied ? '已复制' : '复制链接'}</button>
                ${article ? `<a class="fp-btn" href="${escapeHtml(article)}" target="_blank" rel="noopener noreferrer">阅读游记</a>` : ''}
                ${group.members.length
                    ? `<button id="groupViewMap" class="fp-btn group-map-action" type="button">
                        在地图中查看
                    </button>`
                    : ''}
            </div>
        </header>
        <article class="group-detail ${isTrip ? 'is-trip-detail' : 'is-collection-detail'}" tabindex="-1">
            ${isTrip ? tripDetailHeroHtml(group) : collectionDetailHeroHtml(group)}
            <section class="group-detail-body" aria-label="${escapeHtml(isTrip ? '旅程站点' : '收藏内容')}">
                ${body}
            </section>
        </article>`;

    view.querySelector('#footprintGroupsBack')?.addEventListener('click', () => {
        if (relatedWishReturn) {
            const wish = relatedWishReturn;
            relatedWishReturn = null;
            activeGroup = null;
            activeWish = wish;
            setUrl(true);
            renderWishDetail();
            return;
        }
        if (activeFromMap && activeGroup) applyMapView(activeGroup);
        else returnToList();
    });
    view.querySelector('#groupViewMap')?.addEventListener('click', viewOnMap);
    view.querySelector('#footprintGroupsAll')?.addEventListener('click', returnToList);
    view.querySelector('#groupCopyLink')?.addEventListener('click', async () => {
        try {
            await copyText(window.location.href);
            copied = true;
            const button = view.querySelector('#groupCopyLink');
            if (button) button.textContent = '已复制';
            announce('记录链接已复制');
        } catch {
            copied = false;
            announce('复制链接失败，请从地址栏复制');
        }
    });
    const loadMore = (moveFocus = false) => {
        if (!activeGroup || visibleMemberCount >= activeGroup.members.length) return;
        const start = visibleMemberCount;
        visibleMemberCount = Math.min(activeGroup.members.length, start + MEMBER_PAGE_SIZE);
        const memberList = view.querySelector('#groupMemberList');
        if (memberList) {
            mergeMemberBatch(memberList, activeGroup);
            syncMediaFrames(memberList);
        }
        const more = view.querySelector('#groupLoadMore');
        if (more) {
            const remaining = activeGroup.members.length - visibleMemberCount;
            if (remaining > 0) more.textContent = `继续加载剩余 ${remaining} 条`;
            else more.remove();
        }
        announce(`已显示 ${visibleMemberCount} / ${activeGroup.members.length} 个成员`);
        if (moveFocus) {
            requestAnimationFrame(() => {
                const focusKey = activeGroup.members[start]?.key;
                memberList?.querySelector(
                    `[data-member-key="${CSS.escape(focusKey || '')}"]`
                )?.focus({ preventScroll: true });
            });
        }
    };
    view.querySelector('#groupLoadMore')?.addEventListener('click', () => loadMore(true));
    view.querySelectorAll('[data-route-member-key]').forEach(button => {
        button.addEventListener('click', () => {
            if (!activeGroup) return;
            const key = button.dataset.routeMemberKey;
            const index = activeGroup.members.findIndex(member => member.key === key);
            if (index < 0) return;
            while (visibleMemberCount <= index && visibleMemberCount < activeGroup.members.length) {
                loadMore(false);
            }
            const target = view.querySelector(
                `[data-member-key="${CSS.escape(key)}"]`
            )?.closest('.group-member-row');
            if (target) {
                target.scrollIntoView({
                    block: 'center',
                    behavior: window.matchMedia('(prefers-reduced-motion: reduce)').matches
                        ? 'auto'
                        : 'smooth'
                });
                target.querySelector('.group-member-main')?.focus({ preventScroll: true });
                activateRouteTarget(button, target);
            }
            if (activeFromMap) deps.focusGroupMember?.(activeGroup, index);
            announce(`已定位到第 ${index + 1} 站，${activeGroup.members[index].name}`);
        });
    });
    const detail = view.querySelector('.group-detail');
    const updateCompactTitle = () => {
        const compact = view.querySelector('#groupDetailCompactTitle');
        if (compact) compact.hidden = detail.scrollTop < 100;
    };
    detail?.addEventListener('scroll', () => {
        detailScrollTop = detail.scrollTop;
        updateCompactTitle();
    });
    memberLoadObserver?.disconnect();
    memberLoadObserver = null;
    const loadMoreButton = view.querySelector('#groupLoadMore');
    if (detail && loadMoreButton && 'IntersectionObserver' in window) {
        memberLoadObserver = new IntersectionObserver(entries => {
            if (entries.some(entry => entry.isIntersecting)) loadMore(false);
        }, {
            root: detail,
            rootMargin: '0px 0px 260px 0px',
            threshold: 0.01
        });
        memberLoadObserver.observe(loadMoreButton);
    } else if (detail) {
        detail.addEventListener('scroll', () => {
            if (detail.scrollHeight - detail.scrollTop - detail.clientHeight < 220) {
                loadMore(false);
            }
        }, { passive: true });
    }
    requestAnimationFrame(() => {
        syncMediaFrames(view);
        if (detail) {
            detail.scrollTop = detailScrollTop;
            updateCompactTitle();
        }
        const focusTarget = detailFocusKey
            ? view.querySelector(`[data-member-key="${CSS.escape(detailFocusKey)}"]`)
            : null;
        detailFocusKey = '';
        (focusTarget || view.querySelector('#footprintGroupsBack'))
            ?.focus({ preventScroll: true });
    });
}

function renderWishDetail() {
    if (!view || !activeWish) return;
    const wish = activeWish;
    const article = safeLink(wish.spec.article);
    const realizedFootprint = deps.footprints().find(
        item => item.key === wish.spec.realizedFootprintName
    );
    const realizedGroup = groups.find(
        item => item.key === wish.spec.realizedGroupName
    );
    const tags = Array.isArray(wish.spec.tags) ? wish.spec.tags : [];
    const watermarkInitial = Array.from(wish.spec.title || '').find(char => char.trim()) || '愿';
    view.innerHTML = `
        <header class="group-library-top group-wish-detail-top">
            <button id="footprintGroupsBack" class="fp-btn" type="button" aria-label="返回未来足迹列表">
                <span aria-hidden="true">←</span><span>${activeFromMap ? '返回地图' : '全部旅途集'}</span>
            </button>
            <div class="group-wish-detail-actions">
                ${activeFromMap
                    ? '<button id="wishAllGroups" class="fp-btn" type="button">全部旅途集</button>'
                    : ''}
                <button id="wishCopyLink" class="fp-btn" type="button">复制链接</button>
                ${article
                    ? `<a class="fp-btn" href="${escapeHtml(article)}" target="_blank" rel="noopener noreferrer">参考资料</a>`
                    : ''}
                <button id="wishViewMap" class="fp-btn" type="button">在地图中查看</button>
            </div>
        </header>
        <article class="group-detail is-wish-detail" tabindex="-1">
            <section class="group-wish-detail-panel"
                data-wish-status="${wishStatusKey(wish.spec.status)}"
                data-wish-watermark="${escapeHtml(watermarkInitial)}">
                <div class="group-wish-detail-kicker">
                    <span>未来足迹</span>
                    <b>${escapeHtml(wishStatusText(wish))}</b>
                </div>
                <h1>${escapeHtml(wish.spec.title)}</h1>
                <p class="group-wish-detail-region">${escapeHtml(wishRegionText(wish))}</p>
                <dl class="group-wish-detail-meta">
                    <div><dt>计划时间</dt><dd>${escapeHtml(wishPlanText(wish))}</dd></div>
                    <div><dt>坐标</dt><dd>${escapeHtml(wishCoordinateText(wish))}</dd></div>
                    <div><dt>地址</dt><dd>${escapeHtml(wish.spec.address || '未补充详细地址')}</dd></div>
                </dl>
                ${tags.length
                    ? `<div class="group-library-types">${tags
                        .map(tag => `<span class="group-chip">${escapeHtml(tag)}</span>`)
                        .join('')}</div>`
                    : ''}
                <section class="group-wish-story">
                    <h2>为什么想去</h2>
                    <p>${escapeHtml(wish.spec.description || '还没有写下想去这里的理由。')}</p>
                </section>
                ${wish.spec.status === 'visited'
                    ? `<section class="group-wish-realized">
                        <h2>已实现</h2>
                        <p>${realizedFootprint || realizedGroup
                            ? '这条心愿已经关联到真实旅行记录。'
                            : '这条心愿已标记为实现，但还没有关联足迹或旅程。'}</p>
                        <div>
                            ${realizedFootprint
                                ? `<button id="wishOpenFootprint" class="fp-btn" type="button">打开关联足迹</button>`
                                : ''}
                            ${realizedGroup
                                ? `<button id="wishOpenGroup" class="fp-btn" type="button">打开关联旅程</button>`
                                : ''}
                        </div>
                    </section>`
                    : ''}
            </section>
        </article>`;

    view.querySelector('#footprintGroupsBack')?.addEventListener('click', () => {
        if (activeFromMap && activeWish) applyWishMapView(activeWish);
        else returnToList();
    });
    view.querySelector('#wishViewMap')?.addEventListener('click', () => {
        if (activeWish) applyWishMapView(activeWish);
    });
    view.querySelector('#wishAllGroups')?.addEventListener('click', returnToList);
    view.querySelector('#wishCopyLink')?.addEventListener('click', async () => {
        try {
            await copyText(window.location.href);
            const node = view.querySelector('#wishCopyLink');
            if (node) node.textContent = '已复制';
            announce('未来足迹链接已复制');
        } catch {
            announce('复制链接失败，请从地址栏复制');
        }
    });
    view.querySelector('#wishOpenFootprint')?.addEventListener('click', () => {
        if (realizedFootprint) openWishRealizedMember(realizedFootprint);
    });
    view.querySelector('#wishOpenGroup')?.addEventListener('click', () => {
        if (realizedGroup && activeWish) {
            openDetail(realizedGroup.key, false, false, false, activeWish);
        }
    });
    requestAnimationFrame(() => {
        const detail = view.querySelector('.group-detail');
        if (detail) detail.scrollTop = detailScrollTop;
        view.querySelector('#footprintGroupsBack')?.focus({ preventScroll: true });
    });
}

function setUrl(detail, replace = false) {
    if (!window.location.pathname.endsWith('/footprints')) return;
    const params = new URLSearchParams();
    params.set('view', 'groups');
    if (detail && activeGroup) params.set('group', activeGroup.key);
    if (detail && activeWish) params.set('wish', activeWish.metadata.name);
    const method = replace ? 'replaceState' : 'pushState';
    history[method]({ footprintGroups: true }, '', window.location.pathname + '?' + params.toString());
}

function applyMapView(group) {
    activeWish = null;
    activeGroup = group;
    activeFromMap = true;
    closeOverlay(false);
    deps.pauseAutoRotate('group-map');
    document.body.classList.add('footprint-group-map-mode');
    globeButton?.setAttribute('aria-pressed', 'true');
    mapButton?.setAttribute('aria-pressed', 'true');
    mapMemberIndex = 0;
    mapMemberActivated = false;
    updateMapDock();
    syncWishSceneModeControl();
    if (mapDock) mapDock.hidden = false;
    // 先让信息坞进入布局，2D setFitView 才能量到真实高度并为底部留白。
    deps.applyGroupOnMap(group);
    announce(`正在查看${group.title}的${typeText(group)}地图`);
}

function applyWishMapView(wish) {
    activeGroup = null;
    activeWish = wish;
    activeFromMap = true;
    closeOverlay(false);
    deps.pauseAutoRotate('wish-map');
    document.body.classList.add('footprint-group-map-mode');
    globeButton?.setAttribute('aria-pressed', 'true');
    mapButton?.setAttribute('aria-pressed', 'true');
    if (mapDockType) mapDockType.textContent = '未来足迹';
    if (mapDockTitle) mapDockTitle.textContent = wish.spec.title;
    if (mapDockStation) mapDockStation.textContent = wishStatusText(wish);
    if (mapDockProgress) mapDockProgress.textContent = wishPlanText(wish);
    if (mapDockMeta) {
        mapDockMeta.textContent = [...new Set(
            [wishRegionText(wish), wish.spec.address].filter(Boolean)
        )].join('，');
    }
    if (mapDockMeter) mapDockMeter.hidden = true;
    if (mapDockPrev) mapDockPrev.hidden = true;
    if (mapDockNext) mapDockNext.hidden = true;
    if (mapDockExit) mapDockExit.textContent = '退出查看';
    if (returnButton) returnButton.textContent = '返回未来足迹';
    mapDock?.classList.remove('is-wish-layer');
    if (mapWishFilters) mapWishFilters.hidden = true;
    if (mapDock) mapDock.hidden = false;
    syncWishSceneModeControl();
    deps.showWishOnMap?.(wish);
    announce(`正在地图中查看未来足迹：${wish.spec.title}`);
}

function applyWishLayerMapMode() {
    if (!wishLayerVisible || !wishes.some(wish => wish.spec.status !== 'visited')) return;
    wishLayerMapMode = true;
    mapWishStatusFilter = 'all';
    activeGroup = null;
    activeWish = null;
    activeFromMap = false;
    deps.pauseAutoRotate('wish-layer-map');
    document.body.classList.add('footprint-group-map-mode');
    globeButton?.setAttribute('aria-pressed', 'true');
    mapButton?.setAttribute('aria-pressed', 'true');
    if (mapDockType) mapDockType.textContent = '未来足迹';
    if (mapDockTitle) mapDockTitle.textContent = '未来足迹';
    if (mapDockMeter) mapDockMeter.hidden = true;
    if (mapDockPrev) mapDockPrev.hidden = true;
    if (mapDockNext) mapDockNext.hidden = true;
    if (mapDockExit) mapDockExit.textContent = '退出地图显示';
    if (returnButton) returnButton.textContent = '返回未来足迹';
    mapDock?.classList.add('is-wish-layer');
    if (mapWishFilters) mapWishFilters.hidden = false;
    if (mapDock) mapDock.hidden = false;
    syncWishSceneModeControl();
    const visible = refreshWishLayerMap();
    announce(`已进入未来足迹地图显示，共 ${visible.length} 个地点`);
}

function exitWishLayerMap() {
    wishLayerMapMode = false;
    wishLayerVisible = false;
    mapWishStatusFilter = 'all';
    restoreIntroContent();
    deps.setWishLayerVisible?.(false, wishes);
    deps.resumeAutoRotate('wish-layer-map');
    document.body.classList.remove('footprint-group-map-mode');
    mapDock?.classList.remove('is-wish-layer');
    if (mapDock) mapDock.hidden = true;
    if (mapWishFilters) mapWishFilters.hidden = true;
    syncWishSceneModeControl();
    globeButton?.setAttribute('aria-pressed', 'false');
    mapButton?.setAttribute('aria-pressed', 'false');
    if (mapDockMeter) mapDockMeter.hidden = false;
    announce('已退出未来足迹地图显示');
}

function viewOnMap() {
    if (activeWish) {
        detailScrollTop = view.querySelector('.group-detail')?.scrollTop || detailScrollTop;
        if (deps.openMapView?.({ wishKey: activeWish.metadata.name })) return;
        applyWishMapView(activeWish);
        return;
    }
    if (!activeGroup) return;
    detailScrollTop = view.querySelector('.group-detail')?.scrollTop || detailScrollTop;
    if (deps.openMapView?.({ groupKey: activeGroup.key })) return;
    applyMapView(activeGroup);
}

function returnToList() {
    activeGroup = null;
    activeWish = null;
    relatedWishReturn = null;
    activeFromMap = false;
    detailScrollTop = 0;
    syncWishSceneModeControl();
    setUrl(false, true);
    renderList({ restore: true });
    announce('已返回旅途集列表');
}

function clearMapGroup() {
    clearTimeout(mapFocusTimer);
    deps.resumeAutoRotate('group-map');
    deps.clearGroupOnMap();
    activeFromMap = false;
    mapMemberActivated = false;
    document.body.classList.remove('footprint-group-map-mode');
    if (mapDock) mapDock.hidden = true;
    syncWishSceneModeControl();
    globeButton?.setAttribute('aria-pressed', 'false');
    mapButton?.setAttribute('aria-pressed', 'false');
    if (!view.classList.contains('show')) activeGroup = null;
}

function clearWishMap() {
    wishLayerMapMode = false;
    mapWishStatusFilter = 'all';
    deps.clearWishOnMap?.();
    deps.resumeAutoRotate('wish-map');
    activeFromMap = false;
    document.body.classList.remove('footprint-group-map-mode');
    mapDock?.classList.remove('is-wish-layer');
    if (mapDock) mapDock.hidden = true;
    if (mapWishFilters) mapWishFilters.hidden = true;
    syncWishSceneModeControl();
    globeButton?.setAttribute('aria-pressed', 'false');
    mapButton?.setAttribute('aria-pressed', 'false');
    if (mapDockMeter) mapDockMeter.hidden = false;
    if (wishLayerVisible) deps.setWishLayerVisible?.(true, wishes);
}

function exitGroupMap() {
    if (!activeGroup || !activeFromMap) return;
    clearMapGroup();
    deps.resetGroupMapView?.();
    activeGroup = null;
    const params = new URLSearchParams(window.location.search);
    if (params.get('view') === 'groups' && window.location.pathname.endsWith('/footprints')) {
        history.replaceState({}, '', window.location.pathname);
    }
    announce('已退出旅程地图查看');
}

function exitWishMap() {
    if (!activeWish || !activeFromMap) return;
    clearWishMap();
    activeWish = null;
    const params = new URLSearchParams(window.location.search);
    if (params.get('view') === 'groups' && window.location.pathname.endsWith('/footprints')) {
        history.replaceState({}, '', window.location.pathname);
    }
    announce('已退出未来足迹地图查看');
}

function showOverlay() {
    if (!view) return;
    document.body.classList.remove('footprint-group-map-mode');
    if (deps.cityWall().classList.contains('show')) deps.closeCityWall(false, false);
    deps.hideMarkerCard();
    deps.hideCityCard(false);
    deps.hideMarkerTip();
    deps.pauseAutoRotate('groups');
    deps.setGlobeRenderLoop(false);
    deps.setOverlayHidden(view, false);
    view.classList.add('show');
    view.setAttribute('aria-hidden', 'false');
    view.inert = false;
    document.body.classList.add('footprint-groups-open');
    if (mapDock) mapDock.hidden = true;
    setBackgroundInert(true);
}

function closeOverlay(restoreFocus = true) {
    if (!view) return;
    document.body.classList.remove('footprint-group-map-mode');
    view.classList.remove('show');
    view.setAttribute('aria-hidden', 'true');
    view.innerHTML = '';
    document.body.classList.remove('footprint-groups-open');
    deps.setOverlayHidden(view, true);
    deps.setGlobeRenderLoop(true);
    deps.resumeAutoRotate('groups');
    globeButton?.setAttribute('aria-pressed', 'false');
    mapButton?.setAttribute('aria-pressed', 'false');
    view.inert = false;
    setBackgroundInert(false);
    if (restoreFocus && triggerElement && triggerElement.isConnected) triggerElement.focus();
}

export function openFootprintGroups(trigger, options = {}) {
    if (!featureEntryEnabled('enableFootprintGroups')) return;
    if (!view) return;
    triggerElement = trigger || document.activeElement;
    deps.clearGroupOnMap();
    refreshResolvedGroups();
    activeFromMap = false;
    activeGroup = null;
    activeWish = null;
    copied = false;
    deepLinkError = '';
    showOverlay();
    if (options.wishKey) {
        const wish = wishes.find(item => item.metadata.name === options.wishKey);
        if (wish) {
            openWishDetail(wish.metadata.name, false, false, false);
            if (options.openMap) applyWishMapView(wish);
        } else {
            deepLinkError = 'unavailable';
            renderList();
            announce('记录不存在或尚未公开');
        }
    } else if (options.groupKey) {
        const group = groups.find(item => item.key === options.groupKey);
        if (group) {
            openDetail(group.key, false, false, false);
            if (options.openMap) {
                applyMapView(group);
                const memberIndex = group.members.findIndex(
                    member => member.key === options.memberKey
                );
                if (memberIndex >= 0) requestAnimationFrame(() => focusMapMember(memberIndex));
            }
        } else {
            deepLinkError = 'unavailable';
            renderList();
            announce('记录不存在或尚未公开');
        }
    } else {
        activeGroup = null;
        if (options.syncUrl !== false) setUrl(false);
        renderList();
        if (options.wishLayer) {
            wishLayerVisible = true;
            closeOverlay(false);
            applyWishLayerMapMode();
        }
    }
    if (!options.openMap && !options.wishLayer) {
        requestAnimationFrame(() => view.querySelector('button, a')?.focus({ preventScroll: true }));
    }
}

function openDetail(
    key,
    updateUrl = true,
    fromRoute = false,
    restoreDetail = false,
    returnWish = null
) {
    const group = groups.find(item => item.key === key);
    if (!group) {
        deepLinkError = 'unavailable';
        activeGroup = null;
        renderList();
        announce('记录不存在或尚未公开');
        return;
    }
    if (!fromRoute) {
        const list = view.querySelector('.group-library-list');
        if (list) listScrollTop = list.scrollTop;
        listFocusKey = document.activeElement?.closest?.('[data-group-key]')?.dataset?.groupKey || '';
        if (!restoreDetail) {
            detailScrollTop = 0;
            visibleMemberCount = MEMBER_PAGE_SIZE;
        }
    }
    activeGroup = group;
    activeWish = null;
    relatedWishReturn = returnWish;
    activeFromMap = fromRoute;
    copied = false;
    deepLinkError = '';
    if (updateUrl) setUrl(true);
    if (mapDock) mapDock.hidden = true;
    renderDetail();
    announce(`已打开${typeText(group)}：${group.title}`);
}

function openWishDetail(key, updateUrl = true, fromRoute = false, restoreDetail = false) {
    const wish = wishes.find(item => item.metadata.name === key);
    if (!wish) {
        deepLinkError = 'unavailable';
        activeWish = null;
        renderList();
        announce('记录不存在或尚未公开');
        return;
    }
    if (!restoreDetail) {
        const list = view.querySelector('.group-library-list');
        if (list) listScrollTop = list.scrollTop;
        listFocusKey = document.activeElement?.closest?.('[data-wish-key]')?.dataset?.wishKey || '';
        detailScrollTop = 0;
    }
    activeGroup = null;
    activeWish = wish;
    relatedWishReturn = null;
    activeFromMap = fromRoute;
    copied = false;
    deepLinkError = '';
    if (updateUrl) setUrl(true);
    if (mapDock) mapDock.hidden = true;
    renderWishDetail();
    announce(`已打开未来足迹：${wish.spec.title}`);
}

export function closeFootprintGroups(restoreFocus = true) {
    if ((!view || !view.classList.contains('show')) && !activeFromMap) return false;
    if (deps.exitGroups?.()) return true;
    clearMapGroup();
    clearWishMap();
    activeGroup = null;
    activeWish = null;
    relatedWishReturn = null;
    activeFromMap = false;
    if (view?.classList.contains('show')) closeOverlay(restoreFocus);
    const params = new URLSearchParams(window.location.search);
    if (params.get('view') === 'groups' && window.location.pathname.endsWith('/footprints')) {
        history.replaceState({}, '', window.location.pathname);
    }
    return true;
}

export function backFootprintGroups() {
    if (!view || !view.classList.contains('show')) return false;
    if (activeWish) {
        if (activeFromMap) applyWishMapView(activeWish);
        else returnToList();
        return true;
    }
    if (activeGroup) {
        if (activeFromMap) applyMapView(activeGroup);
        else returnToList();
        return true;
    }
    return closeFootprintGroups();
}

export function setupFootprintGroups(d) {
    deps = d;
    if (returnButton) {
        returnButton.addEventListener('click', () => {
            if (wishLayerMapMode) {
                exitWishLayerMap();
                activeFilter = 'wish';
                showOverlay();
                renderList();
                return;
            }
            if (activeWish) {
                deps.clearWishOnMap?.();
                showOverlay();
                openWishDetail(activeWish.metadata.name, false, true, true);
                return;
            }
            if (!activeGroup) return;
            deps.clearGroupOnMap();
            showOverlay();
            openDetail(activeGroup.key, false, true, true);
        });
    }
    mapDockPrev?.addEventListener('click', () => stepMapMember(-1));
    mapDockNext?.addEventListener('click', () => stepMapMember(1));
    mapWishFilters?.querySelectorAll('[data-wish-map-status]').forEach(button => {
        button.addEventListener('click', () => {
            mapWishStatusFilter = button.dataset.wishMapStatus || 'all';
            const visible = refreshWishLayerMap();
            const label = mapWishStatusFilter === 'all'
                ? '全部'
                : wishStatusLabel(mapWishStatusFilter);
            announce(`地图已切换到${label}，共 ${visible.length} 个地点`);
        });
    });
    mapSceneModeButton?.addEventListener('click', () => deps.toggleViewMode?.());
    mapDockExit?.addEventListener('click', () => {
        if (wishLayerMapMode) exitWishLayerMap();
        else if (activeWish) exitWishMap();
        else exitGroupMap();
    });
    if (view) {
        view.addEventListener('load', event => {
            if (event.target instanceof HTMLImageElement &&
                event.target.classList.contains('group-media-image')) {
                syncMediaFrame(event.target);
            }
        }, true);
        view.addEventListener('error', event => {
            if (event.target instanceof HTMLImageElement &&
                event.target.classList.contains('group-media-image')) {
                syncMediaFrame(event.target);
            }
        }, true);
        view.addEventListener('pointerdown', event => {
            // 详情页的左右留白不属于返回操作，避免误触退出当前记录。
            if (activeGroup || activeWish) return;
            if (event.button !== 0 || event.target !== view) return;
            backgroundPointerStart = {
                pointerId: event.pointerId,
                x: event.clientX,
                y: event.clientY
            };
        });
        view.addEventListener('pointerup', event => {
            const start = backgroundPointerStart;
            backgroundPointerStart = null;
            if (activeGroup || activeWish) return;
            if (!start || start.pointerId !== event.pointerId || event.target !== view) return;
            const moved = Math.hypot(event.clientX - start.x, event.clientY - start.y);
            if (moved > BACKGROUND_CLICK_SLOP || hasTextSelection()) return;
            closeFootprintGroups();
        });
        view.addEventListener('pointercancel', () => {
            backgroundPointerStart = null;
        });
        view.addEventListener('click', event => {
            if (event.target.closest?.('[data-mobile-back]')) {
                closeFootprintGroups();
                return;
            }
            const mobileTool = event.target.closest?.('[data-mobile-tool]');
            if (mobileTool) {
                const shell = mobileTool.closest('.group-library-shell');
                const mode = mobileTool.dataset.mobileTool;
                const searchOpen = mode === 'search' &&
                    !shell?.classList.contains('is-mobile-search-open');
                const filterOpen = mode === 'filter' &&
                    !shell?.classList.contains('is-mobile-filter-open');
                shell?.classList.toggle('is-mobile-search-open', searchOpen);
                shell?.classList.toggle('is-mobile-filter-open', filterOpen);
                shell?.classList.toggle('is-mobile-tools-open', searchOpen || filterOpen);
                shell?.querySelectorAll('[data-mobile-tool]').forEach(button => {
                    const buttonMode = button.dataset.mobileTool;
                    button.setAttribute(
                        'aria-expanded',
                        String(
                            (buttonMode === 'search' && searchOpen) ||
                            (buttonMode === 'filter' && filterOpen)
                        )
                    );
                });
                if (searchOpen) {
                    requestAnimationFrame(() => {
                        shell?.querySelector('.group-library-search input')
                            ?.focus({ preventScroll: true });
                    });
                }
                return;
            }
            const memberButton = event.target.closest?.('[data-member-key]');
            if (!memberButton || !activeGroup) return;
            const index = activeGroup.members.findIndex(
                member => member.key === memberButton.dataset.memberKey
            );
            if (index >= 0) {
                clearRouteTargetSelection();
                openMemberFromDetail(activeGroup.members[index]);
            }
        });
    }
    document.addEventListener('keydown', event => {
        if (event.key !== 'Tab') return;
        const root = view && view.classList.contains('show') ? view : null;
        if (!root) return;
        const focusables = focusableElements(root);
        if (!focusables.length) return;
        const first = focusables[0];
        const last = focusables[focusables.length - 1];
        if (event.shiftKey && document.activeElement === first) {
            event.preventDefault();
            last.focus();
        } else if (!event.shiftKey && document.activeElement === last) {
            event.preventDefault();
            first.focus();
        }
    });
    document.addEventListener('footprint:group-member-click', event => {
        trackMapMember(event.detail?.key);
    });
    window.FootprintGroupBridge = {
        trackMapMember(fp) {
            return trackMapMember(fp?.key);
        }
    };
}

export function initFootprintGroups() {
    if (!featureEntryEnabled('enableFootprintGroups')) return;
    globeButton?.addEventListener('click', () => openFootprintGroups(globeButton));
    mapButton?.addEventListener('click', () => openFootprintGroups(mapButton));

    document.addEventListener('footprints:loaded', () => {
        refreshResolvedGroups();
        if (wishLayerMapMode) refreshWishLayerMap();
        else if (wishLayerVisible) deps.setWishLayerVisible?.(true, wishes);
        if (view && view.classList.contains('show')) {
            if (activeWish) renderWishDetail();
            else if (activeGroup) renderDetail();
            else renderList();
        }
    });
    document.addEventListener('footprint:view-mode-changed', () => {
        syncWishSceneModeControl();
        if (activeWish && activeFromMap && !view.classList.contains('show')) {
            deps.showWishOnMap?.(activeWish);
        } else if (activeGroup && activeFromMap && !view.classList.contains('show')) {
            deps.applyGroupOnMap(activeGroup);
        } else if (wishLayerVisible) {
            deps.setWishLayerVisible?.(true,
                wishLayerMapMode ? filteredMapWishes() : wishes);
        }
    });
    document.addEventListener('footprint:view-mode-changing', event => {
        if (event.detail?.mode !== '3d') return;
        if (activeWish && activeFromMap && !view.classList.contains('show')) {
            deps.showWishOnMap?.(activeWish, '3d');
        } else if (wishLayerVisible) {
            deps.setWishLayerVisible?.(true,
                wishLayerMapMode ? filteredMapWishes() : wishes, '3d');
        }
    });

    const params = new URLSearchParams(window.location.search);
    if (params.get('view') === 'groups') {
        const wait = () => {
            if (!deps.dataReady()) {
                setTimeout(wait, 80);
                return;
            }
            openFootprintGroups(null, {
                groupKey: params.get('group') || '',
                wishKey: params.get('wish') || '',
                memberKey: params.get('member') || '',
                openMap: params.get('map') === '1',
                wishLayer: params.get('wishLayer') === '1',
                syncUrl: false
            });
        };
        wait();
    }

    window.addEventListener('popstate', () => {
        const current = new URLSearchParams(window.location.search);
        if (current.get('view') === 'groups') {
            const key = current.get('group') || '';
            const wishKey = current.get('wish') || '';
            if (!view.classList.contains('show')) {
                openFootprintGroups(null, { groupKey: key, wishKey, syncUrl: false });
            }
            else if (wishKey) openWishDetail(wishKey, false, false, false);
            else if (key) openDetail(key, false);
            else {
                activeGroup = null;
                activeWish = null;
                renderList({ restore: true });
                announce('已返回旅途集列表');
            }
        } else if (view.classList.contains('show')) {
            closeFootprintGroups(false);
        } else if (activeGroup && activeFromMap) {
            clearMapGroup();
        }
    });
}

export function footprintGroupsVisible() {
    return !!(view && view.classList.contains('show'));
}
