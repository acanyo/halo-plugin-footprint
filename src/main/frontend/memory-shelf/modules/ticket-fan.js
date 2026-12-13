/**
 * 世界这本书 · 扇形票夹。
 *
 * 车票页仍保持实体票夹的叠放外观；点击后在当前书页上方展开一个轻量浮层。
 * 当前票居中，完整显示，左右票据按距离向外旋转、缩小并叠放。这里不调用
 * 通用图片灯箱，因此关闭票夹后会继续停留在原来的书页。
 */

import { els } from './state.js';
import { $ } from './utils.js';

let fan = null;
let tickets = [];
let current = 0;
let previousFocus = null;
let wheelAt = 0;
let touchStart = null;

function ensureFan() {
    if (fan) return fan;
    fan = document.createElement('div');
    fan.id = 'msTicketFan';
    fan.className = 'ms-ticket-fan';
    fan.hidden = true;
    fan.setAttribute('role', 'dialog');
    fan.setAttribute('aria-modal', 'true');
    fan.setAttribute('aria-label', '查看全部车票');
    fan.innerHTML =
        '<button class="ms-ticket-fan-backdrop" type="button" aria-label="关闭车票"></button>' +
        '<section class="ms-ticket-fan-panel">' +
          '<header class="ms-ticket-fan-head">' +
            '<div><span id="msTicketFanKicker"></span><h2 id="msTicketFanTitle"></h2></div>' +
            '<button id="msTicketFanClose" type="button" aria-label="关闭车票">×</button>' +
          '</header>' +
          '<div class="ms-ticket-fan-stage" id="msTicketFanStage" tabindex="0"></div>' +
          '<footer class="ms-ticket-fan-foot">' +
            '<button id="msTicketFanPrev" type="button" aria-label="上一张车票">‹</button>' +
            '<span id="msTicketFanCount"></span>' +
            '<button id="msTicketFanNext" type="button" aria-label="下一张车票">›</button>' +
          '</footer>' +
        '</section>';
    els.root.appendChild(fan);
    fan.querySelector('.ms-ticket-fan-backdrop').addEventListener('click', closeTicketFan);
    $('msTicketFanClose').addEventListener('click', closeTicketFan);
    $('msTicketFanPrev').addEventListener('click', function () { stepTicketFan(-1); });
    $('msTicketFanNext').addEventListener('click', function () { stepTicketFan(1); });
    var stage = $('msTicketFanStage');
    stage.addEventListener('wheel', function (event) {
        event.preventDefault();
        var now = performance.now();
        if (now < wheelAt) return;
        wheelAt = now + 260;
        stepTicketFan(event.deltaY > 0 || event.deltaX > 0 ? 1 : -1);
    }, { passive: false });
    stage.addEventListener('pointerdown', function (event) {
        if (event.button !== undefined && event.button !== 0) return;
        touchStart = { x: event.clientX, y: event.clientY };
    });
    stage.addEventListener('pointerup', function (event) {
        if (!touchStart) return;
        var dx = event.clientX - touchStart.x;
        var dy = event.clientY - touchStart.y;
        touchStart = null;
        if (Math.abs(dx) < 36 || Math.abs(dx) < Math.abs(dy)) return;
        stepTicketFan(dx < 0 ? 1 : -1);
    });
    stage.addEventListener('pointercancel', function () {
        touchStart = null;
    });
    return fan;
}

function normalizedTickets(items) {
    return (Array.isArray(items) ? items : []).filter(function (ticket) {
        return ticket && ticket.url;
    });
}

function updateHeading() {
    var caption = tickets[current] && tickets[current].caption || '车票';
    $('msTicketFanKicker').textContent = '旅行车票';
    $('msTicketFanTitle').textContent = caption;
}

function renderFan() {
    var stage = $('msTicketFanStage');
    if (!stage || !tickets.length) return;
    var center = Math.max(0, Math.min(tickets.length - 1, current));
    var stepX = Math.min(window.innerWidth * 0.12, 150);
    stage.replaceChildren();
    for (var index = 0; index < tickets.length; index += 1) {
        var offset = index - center;
        var distance = Math.abs(offset);
        if (distance > 3) continue;
        var ticket = tickets[index];
        var card = document.createElement('button');
        card.type = 'button';
        card.className = 'ms-ticket-fan-card';
        card.dataset.index = String(index);
        card.setAttribute('aria-label',
            (index + 1) + ' / ' + tickets.length + '，' + (ticket.caption || '车票'));
        card.setAttribute('aria-current', String(index === center));
        card.style.zIndex = String(20 - distance);
        card.style.opacity = String(Math.max(0.35, 1 - distance * 0.16));
        card.style.transform =
            'translateX(' + (offset * stepX) + 'px) ' +
            'translateY(' + (distance * 14) + 'px) ' +
            'rotate(' + (offset * 4.5) + 'deg) ' +
            'scale(' + Math.max(0.78, 1 - distance * 0.06) + ')';
        var image = document.createElement('img');
        image.src = ticket.url;
        image.alt = ticket.caption || ('第 ' + (index + 1) + ' 张车票');
        image.loading = 'eager';
        image.decoding = 'async';
        image.draggable = false;
        card.appendChild(image);
        card.addEventListener('click', function (event) {
            event.stopPropagation();
            var next = Number(event.currentTarget.dataset.index);
            if (next === center) return;
            current = next;
            updateHeading();
            renderFan();
        });
        stage.appendChild(card);
    }
    $('msTicketFanCount').textContent = (center + 1) + ' / ' + tickets.length;
    $('msTicketFanPrev').disabled = center <= 0;
    $('msTicketFanNext').disabled = center >= tickets.length - 1;
}

export function openTicketFan(items, index) {
    tickets = normalizedTickets(items);
    if (!tickets.length) return;
    current = Math.max(0, Math.min(tickets.length - 1, Number(index) || 0));
    var root = ensureFan();
    previousFocus = document.activeElement;
    updateHeading();
    renderFan();
    root.hidden = false;
    root.classList.remove('is-closing');
    els.root.classList.add('ticket-fan-open');
    window.requestAnimationFrame(function () {
        root.classList.add('show');
        $('msTicketFanStage').focus({ preventScroll: true });
    });
}

export function stepTicketFan(delta) {
    if (!fan || fan.hidden || tickets.length < 2) return;
    current = Math.max(0, Math.min(tickets.length - 1, current + delta));
    updateHeading();
    renderFan();
}

export function closeTicketFan(restoreFocus) {
    if (!fan || fan.hidden) return;
    fan.classList.remove('show');
    fan.classList.add('is-closing');
    els.root.classList.remove('ticket-fan-open');
    window.setTimeout(function () {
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
    }, 220);
}

export function isTicketFanOpen() {
    return !!(fan && !fan.hidden);
}
