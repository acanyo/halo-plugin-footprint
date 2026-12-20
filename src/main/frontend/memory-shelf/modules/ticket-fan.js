/**
 * 世界这本书 · 车票阅览台。
 *
 * 书页上的车票仍保留纸片叠放的外观；点击后打开独立阅览台。
 * 主票区继续用扇形叠放，但不再要求逐张翻找：旁边（窄屏在下方）的票据托盘
 * 会列出全部车票，可直达任意一张，也可以用方向键、滚轮、拖动或按钮切换。
 */

import { els } from './state.js';
import { $ } from './utils.js';

let fan = null;
let stage = null;
let tray = null;
let tickets = [];
let current = 0;
let previousFocus = null;
let wheelAt = 0;
let closeTimer = 0;
let gesture = null;
let suppressStageClickUntil = 0;

function prefersReducedMotion() {
    return !!(window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches);
}

function padNumber(value, total) {
    var width = Math.max(2, String(total || 0).length);
    return String(value).padStart(width, '0');
}

function ensureFan() {
    if (fan) return fan;
    fan = document.createElement('div');
    fan.id = 'msTicketFan';
    fan.className = 'ms-ticket-fan';
    fan.hidden = true;
    fan.setAttribute('aria-hidden', 'true');
    fan.setAttribute('role', 'dialog');
    fan.setAttribute('aria-modal', 'true');
    fan.setAttribute('aria-label', '查看全部车票');
    fan.innerHTML =
        '<button class="ms-ticket-fan-backdrop" type="button" tabindex="-1" aria-hidden="true"></button>' +
        '<section class="ms-ticket-fan-panel">' +
          '<header class="ms-ticket-fan-head">' +
            '<div class="ms-ticket-fan-heading">' +
              '<span id="msTicketFanKicker">旅行车票</span>' +
              '<h2 id="msTicketFanTitle"></h2>' +
            '</div>' +
            '<button id="msTicketFanClose" type="button" aria-label="关闭车票">×</button>' +
          '</header>' +
          '<div class="ms-ticket-fan-body">' +
            '<div class="ms-ticket-fan-viewer">' +
              '<div class="ms-ticket-fan-stage" id="msTicketFanStage" tabindex="0"' +
                   ' role="group" aria-roledescription="车票浏览区" aria-label="当前车票"></div>' +
              '<div class="ms-ticket-fan-transport" role="group" aria-label="切换车票">' +
                '<button id="msTicketFanPrev" type="button" aria-label="上一张车票" aria-controls="msTicketFanStage">‹</button>' +
                '<span id="msTicketFanCount" aria-live="polite" aria-atomic="true"></span>' +
                '<button id="msTicketFanNext" type="button" aria-label="下一张车票" aria-controls="msTicketFanStage">›</button>' +
              '</div>' +
            '</div>' +
            '<aside class="ms-ticket-fan-tray" aria-label="全部车票">' +
              '<div class="ms-ticket-fan-tray-head">' +
                '<span>全部车票</span>' +
                '<span id="msTicketFanTotal"></span>' +
              '</div>' +
              '<div class="ms-ticket-fan-tray-list" id="msTicketFanTray"></div>' +
            '</aside>' +
          '</div>' +
        '</section>';
    els.root.appendChild(fan);

    stage = $('msTicketFanStage');
    tray = $('msTicketFanTray');

    fan.querySelector('.ms-ticket-fan-backdrop').addEventListener('click', function () {
        closeTicketFan();
    });
    $('msTicketFanClose').addEventListener('click', function () {
        closeTicketFan();
    });
    $('msTicketFanPrev').addEventListener('click', function () {
        stepTicketFan(-1);
    });
    $('msTicketFanNext').addEventListener('click', function () {
        stepTicketFan(1);
    });

    stage.addEventListener('wheel', function (event) {
        var delta = Math.abs(event.deltaX) > Math.abs(event.deltaY) ? event.deltaX : event.deltaY;
        if (!delta) return;
        event.preventDefault();
        var now = performance.now();
        if (now < wheelAt) return;
        wheelAt = now + 240;
        stepTicketFan(delta > 0 ? 1 : -1);
    }, { passive: false });

    stage.addEventListener('pointerdown', beginGesture);
    stage.addEventListener('pointermove', moveGesture);
    stage.addEventListener('pointerup', endGesture);
    stage.addEventListener('pointercancel', cancelGesture);

    fan.addEventListener('keydown', trapFocus);

    window.addEventListener('resize', function () {
        if (isTicketFanOpen()) updateFanView(false);
    });
    return fan;
}

function normalizedTickets(items) {
    return (Array.isArray(items) ? items : []).filter(function (ticket) {
        return ticket && ticket.url;
    });
}

function settleImage(card, image) {
    var ready = function () {
        card.classList.remove('is-loading', 'is-error');
        card.classList.add('is-ready');
    };
    var failed = function () {
        card.classList.remove('is-loading', 'is-ready');
        card.classList.add('is-error');
    };
    image.addEventListener('load', ready);
    image.addEventListener('error', failed);
    if (image.complete) {
        if (image.naturalWidth) ready();
        else failed();
    }
}

function makeImage(ticket, index, lazy) {
    var image = document.createElement('img');
    image.alt = ticket.caption || ('第 ' + (index + 1) + ' 张车票');
    image.loading = lazy ? 'lazy' : 'eager';
    image.decoding = 'async';
    image.draggable = false;
    return image;
}

function makeStageCard(ticket, index) {
    var card = document.createElement('button');
    card.type = 'button';
    card.className = 'ms-ticket-fan-card is-loading';
    card.dataset.index = String(index);
    card.tabIndex = -1;
    card.setAttribute('aria-label',
        (index + 1) + ' / ' + tickets.length + '，' + (ticket.caption || '车票'));

    // 当前票立即加载；相邻票接近视口后再取图，避免“查看全部”一打开就拉取整批大图。
    var image = makeImage(ticket, index, index !== current);
    var fallback = document.createElement('span');
    fallback.className = 'ms-ticket-fan-card-fallback';
    fallback.textContent = '暂时无法显示';
    fallback.setAttribute('aria-hidden', 'true');
    settleImage(card, image);
    image.src = ticket.url;
    card.append(image, fallback);

    card.addEventListener('click', function (event) {
        event.stopPropagation();
        if (performance.now() < suppressStageClickUntil) return;
        goToTicket(index, true);
    });
    return card;
}

function makeTrayButton(ticket, index) {
    var button = document.createElement('button');
    button.type = 'button';
    button.className = 'ms-ticket-fan-thumb is-loading';
    button.dataset.index = String(index);
    button.title = ticket.caption || ('第 ' + (index + 1) + ' 张车票');
    button.setAttribute('aria-label',
        '第 ' + (index + 1) + ' 张，共 ' + tickets.length + ' 张，' + (ticket.caption || '车票'));

    var number = document.createElement('span');
    number.className = 'ms-ticket-fan-thumb-index';
    number.textContent = padNumber(index + 1, tickets.length);
    number.setAttribute('aria-hidden', 'true');

    var frame = document.createElement('span');
    frame.className = 'ms-ticket-fan-thumb-frame';
    var image = makeImage(ticket, index, true);
    var fallback = document.createElement('span');
    fallback.className = 'ms-ticket-fan-thumb-fallback';
    fallback.textContent = '无法显示';
    fallback.setAttribute('aria-hidden', 'true');
    settleImage(button, image);
    image.src = ticket.url;
    frame.append(image, fallback);
    button.append(number, frame);

    button.addEventListener('click', function () {
        goToTicket(index, true);
    });
    return button;
}

function renderFanContents() {
    stage.replaceChildren();
    tray.replaceChildren();
    $('msTicketFanTotal').textContent = tickets.length + ' 张';

    tickets.forEach(function (ticket, index) {
        stage.appendChild(makeStageCard(ticket, index));
        tray.appendChild(makeTrayButton(ticket, index));
    });
}

function updateHeading() {
    var ticket = tickets[current] || {};
    var caption = ticket.caption || '车票';
    $('msTicketFanTitle').textContent = caption;
    stage.setAttribute('aria-label',
        '第 ' + (current + 1) + ' 张，共 ' + tickets.length + ' 张车票。' + caption +
        '。可左右拖动，或使用方向键切换');
}

function updateFanView(shouldScroll) {
    if (!stage || !tray || !tickets.length) return;
    current = Math.max(0, Math.min(tickets.length - 1, current));
    updateHeading();

    var stepX = Math.min(118, Math.max(44, stage.clientWidth * 0.14));
    var cards = stage.children;
    for (var index = 0; index < cards.length; index += 1) {
        var card = cards[index];
        var offset = index - current;
        var distance = Math.abs(offset);
        var visible = distance <= 2;
        card.style.setProperty('--fan-x', (offset * stepX) + 'px');
        card.style.setProperty('--fan-y', (distance * 10) + 'px');
        card.style.setProperty('--fan-rot', (offset * 3.4) + 'deg');
        card.style.setProperty('--fan-scale', String(Math.max(0.84, 1 - distance * 0.07)));
        card.style.setProperty('--fan-opacity',
            String(distance === 0 ? 1 : distance === 1 ? 0.78 : distance === 2 ? 0.38 : 0));
        card.style.zIndex = String(20 - distance);
        card.style.pointerEvents = visible ? 'auto' : 'none';
        card.classList.toggle('is-visible', visible);
        card.setAttribute('aria-current', String(index === current));
    }

    var thumbs = tray.children;
    for (var thumbIndex = 0; thumbIndex < thumbs.length; thumbIndex += 1) {
        thumbs[thumbIndex].setAttribute('aria-current', String(thumbIndex === current));
    }

    var digits = Math.max(2, String(tickets.length).length);
    $('msTicketFanCount').textContent =
        String(current + 1).padStart(digits, '0') + ' / ' + String(tickets.length).padStart(digits, '0');
    $('msTicketFanPrev').disabled = current <= 0;
    $('msTicketFanNext').disabled = current >= tickets.length - 1;

    if (shouldScroll) scrollActiveThumbIntoView();
}

function scrollActiveThumbIntoView() {
    window.requestAnimationFrame(function () {
        var active = tray && tray.querySelector('[aria-current="true"]');
        if (!active) return;
        var behavior = prefersReducedMotion() ? 'auto' : 'smooth';
        if (tray.scrollWidth > tray.clientWidth + 1) {
            var left = active.offsetLeft - (tray.clientWidth - active.offsetWidth) / 2;
            tray.scrollTo({ left: Math.max(0, left), behavior: behavior });
        } else if (tray.scrollHeight > tray.clientHeight + 1) {
            var top = active.offsetTop - (tray.clientHeight - active.offsetHeight) / 2;
            tray.scrollTo({ top: Math.max(0, top), behavior: behavior });
        }
    });
}

function goToTicket(index, shouldScroll) {
    if (!tickets.length) return;
    var next = Math.max(0, Math.min(tickets.length - 1, Number(index)));
    if (!Number.isFinite(next) || next === current) {
        if (shouldScroll) scrollActiveThumbIntoView();
        return;
    }
    current = next;
    updateFanView(shouldScroll);
}

function beginGesture(event) {
    if (event.pointerType === 'mouse' && event.button !== 0) return;
    gesture = {
        id: event.pointerId,
        x: event.clientX,
        y: event.clientY,
        dx: 0,
        dy: 0,
        mode: ''
    };
}

function moveGesture(event) {
    if (!gesture || event.pointerId !== gesture.id) return;
    gesture.dx = event.clientX - gesture.x;
    gesture.dy = event.clientY - gesture.y;
    if (!gesture.mode) {
        if (Math.hypot(gesture.dx, gesture.dy) < 8) return;
        gesture.mode = Math.abs(gesture.dx) > Math.abs(gesture.dy) ? 'x' : 'y';
        if (gesture.mode === 'x') {
            stage.classList.add('is-dragging');
            if (stage.setPointerCapture) {
                try { stage.setPointerCapture(event.pointerId); } catch (error) { /* 指针已结束 */ }
            }
        }
    }
    if (gesture.mode !== 'x') return;
    event.preventDefault();
    var atEdge = (gesture.dx > 0 && current <= 0) ||
        (gesture.dx < 0 && current >= tickets.length - 1);
    stage.style.setProperty('--fan-drag-x', (gesture.dx * (atEdge ? 0.22 : 0.55)) + 'px');
}

function resetGestureVisual() {
    if (!stage) return;
    stage.classList.remove('is-dragging');
    stage.style.setProperty('--fan-drag-x', '0px');
}

function finishGesture(cancel) {
    if (!gesture) return;
    var finished = gesture;
    gesture = null;
    if (stage && stage.hasPointerCapture) {
        try { stage.releasePointerCapture(finished.id); } catch (error) { /* 指针已结束 */ }
    }
    if (!cancel && finished.mode === 'x' &&
        Math.abs(finished.dx) >= 40 && Math.abs(finished.dx) > Math.abs(finished.dy)) {
        suppressStageClickUntil = performance.now() + 260;
        stepTicketFan(finished.dx < 0 ? 1 : -1);
    }
    resetGestureVisual();
}

function endGesture(event) {
    if (!gesture || event.pointerId !== gesture.id) return;
    finishGesture(false);
}

function cancelGesture(event) {
    if (!gesture || (event.pointerId !== undefined && event.pointerId !== gesture.id)) return;
    finishGesture(true);
}

function trapFocus(event) {
    if (event.key !== 'Tab' || !fan) return;
    var focusable = Array.prototype.slice.call(
        fan.querySelectorAll('button:not([disabled]):not([tabindex="-1"]), [tabindex="0"]')
    ).filter(function (node) {
        return !node.hidden && node.getClientRects().length > 0;
    });
    if (!focusable.length) return;
    var first = focusable[0];
    var last = focusable[focusable.length - 1];
    if (event.shiftKey && (document.activeElement === first || !fan.contains(document.activeElement))) {
        event.preventDefault();
        last.focus({ preventScroll: true });
    } else if (!event.shiftKey && document.activeElement === last) {
        event.preventDefault();
        first.focus({ preventScroll: true });
    }
}

export function openTicketFan(items, index) {
    tickets = normalizedTickets(items);
    if (!tickets.length) return;
    current = Math.max(0, Math.min(tickets.length - 1, Number(index) || 0));

    var root = ensureFan();
    if (closeTimer) {
        window.clearTimeout(closeTimer);
        closeTimer = 0;
    }
    previousFocus = root.hidden ? document.activeElement : previousFocus;
    gesture = null;
    resetGestureVisual();
    renderFanContents();

    root.hidden = false;
    root.setAttribute('aria-hidden', 'false');
    root.classList.remove('is-closing', 'show');
    els.root.classList.add('ticket-fan-open');
    updateFanView(false);

    window.requestAnimationFrame(function () {
        root.classList.add('show');
        stage.focus({ preventScroll: true });
        scrollActiveThumbIntoView();
    });
}

export function stepTicketFan(delta) {
    if (!fan || fan.hidden || tickets.length < 2) return;
    goToTicket(current + delta, true);
}

export function jumpTicketFan(index) {
    if (!fan || fan.hidden || !tickets.length) return;
    goToTicket(index, true);
}

export function closeTicketFan(restoreFocus) {
    if (!fan || fan.hidden) return;
    gesture = null;
    resetGestureVisual();
    fan.classList.remove('show');
    fan.classList.add('is-closing');
    fan.setAttribute('aria-hidden', 'true');
    els.root.classList.remove('ticket-fan-open');
    if (closeTimer) window.clearTimeout(closeTimer);
    closeTimer = window.setTimeout(function () {
        closeTimer = 0;
        fan.hidden = true;
        fan.classList.remove('is-closing');
        if (restoreFocus !== false) {
            if (previousFocus && previousFocus.focus) {
                previousFocus.focus({ preventScroll: true });
            } else {
                $('msTicketFanStage')?.focus({ preventScroll: true });
            }
        }
        previousFocus = null;
    }, prefersReducedMotion() ? 0 : 240);
}

export function isTicketFanOpen() {
    return !!(fan && !fan.hidden);
}
