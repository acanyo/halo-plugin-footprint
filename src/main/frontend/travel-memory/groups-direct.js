/**
 * 「我的旅途集」轻量直达入口。
 *
 * 只初始化档案册需要的 DOM 与数据；地图、Cesium、高德、书架和记忆墙
 * 都不在这里执行。用户主动点「在地图中查看」时才跳回完整地图运行时。
 */

import { applyAccentToDocument } from '../shared/accent.js';
import {
    FOOTPRINTS,
    FOOTPRINT_GROUPS,
    FOOTPRINT_WISHES,
    applyFootprints,
    applyFootprintGroups,
    applyFootprintWishes,
    mapFootprintEntries,
    markFootprintDataReady
} from './modules/footprint-data.js';
import { groupCoverImageUrl, cityCardImageUrlFromConfig } from './modules/image-url.js';
import {
    setupFootprintGroups,
    initFootprintGroups
} from './modules/footprint-groups.js';

const config = window.FOOTPRINT_CONFIG || {};
const fallbackCityWall = document.createElement('div');
const noop = () => {};

function cityWallImages(fp) {
    let gallery = fp && fp.galleryImages;
    if (typeof gallery === 'string') {
        try {
            gallery = JSON.parse(gallery);
        } catch {
            gallery = [];
        }
    }
    const normalized = Array.isArray(gallery)
        ? gallery
            .map(item => typeof item === 'string' ? { url: item, caption: '' } : item)
            .filter(item => item && item.url)
        : [];
    return normalized.length
        ? normalized
        : (fp?.image ? [{ url: fp.image, caption: '' }] : []);
}

function imageUrl(url) {
    return cityCardImageUrlFromConfig(url, config);
}

function mapUrl(options = {}) {
    const params = new URLSearchParams();
    params.set('view', 'groups');
    params.set('map', '1');
    if (options.groupKey) params.set('group', options.groupKey);
    if (options.wishKey) params.set('wish', options.wishKey);
    if (options.memberKey) params.set('member', options.memberKey);
    if (options.wishLayer) params.set('wishLayer', '1');
    return `${window.location.pathname}?${params.toString()}`;
}

function openMapView(options = {}) {
    window.location.assign(mapUrl(options));
    return true;
}

function openMemberOnMap(member) {
    if (!member) return;
    const current = new URLSearchParams(window.location.search);
    openMapView({
        groupKey: current.get('group') || '',
        wishKey: current.get('wish') || '',
        memberKey: member.key || ''
    });
}

applyAccentToDocument();
applyFootprintGroups(config.footprintGroups);
applyFootprintWishes(config.footprintWishes);
applyFootprints(mapFootprintEntries(config.footprints));
markFootprintDataReady();

setupFootprintGroups({
    groups: () => FOOTPRINT_GROUPS,
    wishes: () => FOOTPRINT_WISHES,
    footprints: () => FOOTPRINTS,
    dataReady: () => true,
    cityWallImages,
    cityCardImageUrl: imageUrl,
    groupCoverImageUrl: url => groupCoverImageUrl(url, config),
    cityWall: () => fallbackCityWall,
    closeCityWall: noop,
    hideMarkerCard: noop,
    hideCityCard: noop,
    hideMarkerTip: noop,
    setOverlayHidden: noop,
    setGlobeRenderLoop: noop,
    pauseAutoRotate: noop,
    resumeAutoRotate: noop,
    openMember: openMemberOnMap,
    openMapView,
    exitGroups: () => window.location.assign(window.location.pathname),
    applyGroupOnMap: noop,
    focusGroupMember: noop,
    toggleViewMode: noop,
    isAmapMode: () => false,
    activateGroupMember: noop,
    clearGroupOnMap: noop,
    resetGroupMapView: noop,
    setWishLayerVisible: () => 0,
    showWishOnMap: noop,
    clearWishOnMap: noop
});

initFootprintGroups();
