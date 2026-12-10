// 人体图渲染：坐标沿用原始素材像素，ID 沿用 Core 的稳定区域 ID。
const { maps, zones } = require('./core/anatomy');

function color(n) {
    if (n === null || n === undefined) return '#86868b';
    if (n === 0) return '#737780';
    if (n <= 3) return '#A47700';
    if (n <= 6) return '#C45B00';
    return '#C51D36';
}

function deltaColor(r) {
    if (r.before === null) return '#007aff';
    if (r.after === null || r.after === r.before) return '#737780';
    return r.after < r.before ? '#087b52' : '#c51d36';
}

// 首页使用 WXML 标记，使热区和弹层由同一渲染层合成。
function figureMarkers(view, records, selected, stage, baselineRecords) {
    const map = maps[view];
    const active = new Map(records.filter(r => r.view === view).map(r => [r.zoneId, r]));
    const baseline = new Set(baselineRecords.filter(r => r.view === view).map(r => r.zoneId));
    return zones(view).flatMap(zone => {
        const record = active.get(zone.id);
        const pending = stage === 'after' && baseline.has(zone.id) && !record;
        const focused = zone.id === selected;
        if (!record && !pending && !focused) return [];
        return [{
            id: zone.id,
            position: 'left:' + zone.x / map.w * 100 + '%;top:' + zone.y / map.h * 100 + '%',
            width: zone.rx / map.w * 200,
            height: zone.ry / map.h * 200,
            value: record ? record.level : null,
            color: record ? color(record.level) : '',
            heat: record && record.level > 0,
            opacity: record ? 0.75 + record.level * 0.025 : 0,
            pending,
            focused,
        }];
    });
}

// 报告人体：两侧标签与引导线；mode 为 before / change / after。
function drawReportFigure(ctx, view, rows, mode) {
    const m = maps[view];
    const zs = zones(view);
    ctx.clearRect(-75, 0, m.w + 150, m.h);
    const points = rows.filter(function (r) { return r.view === view; })
        .map(function (r) { return { r: r, z: zs.find(function (z) { return z.id === r.zoneId; }) }; })
        .filter(function (x) { return !!x.z; });
    for (const side of [0, 1]) {
        const group = points.filter(function (x) { return (x.z.x < m.w / 2 ? 0 : 1) === side; })
            .sort(function (a, b) { return a.z.y - b.z.y; });
        if (!group.length) continue;
        const spacing = Math.min(28, (m.h - 24) / Math.max(1, group.length));
        const ys = [];
        group.forEach(function (x, i) {
            ys.push(Math.max(12, x.z.y, i ? ys[i - 1] + spacing : 12));
        });
        if (ys.length && ys[ys.length - 1] > m.h - 12) {
            ys[ys.length - 1] = m.h - 12;
            for (let i = ys.length - 2; i >= 0; i--) ys[i] = Math.min(ys[i], ys[i + 1] - spacing);
        }
        group.forEach(function (x, i) {
            const y = ys[i];
            const labelX = side ? m.w + 36 : -36;
            const c = mode === 'change' ? deltaColor(x.r) : color(x.r[mode]);
            ctx.strokeStyle = c;
            ctx.globalAlpha = 0.65;
            ctx.lineWidth = 0.8;
            ctx.beginPath();
            ctx.moveTo(x.z.x, x.z.y);
            ctx.lineTo(side ? m.w + 2 : -2, y);
            ctx.lineTo(labelX, y);
            ctx.stroke();
            ctx.globalAlpha = 1;
            ctx.fillStyle = c;
            ctx.beginPath();
            ctx.arc(x.z.x, x.z.y, 4, 0, Math.PI * 2);
            ctx.fill();
            if (mode === 'change' && x.r.after !== null) {
                ctx.strokeStyle = c;
                ctx.lineWidth = 1.2;
                ctx.beginPath();
                ctx.arc(x.z.x, x.z.y, 7, 0, Math.PI * 2);
                ctx.stroke();
            }
            ctx.fillStyle = c;
            ctx.font = '9px sans-serif';
            ctx.textAlign = side ? 'left' : 'right';
            ctx.textBaseline = 'middle';
            const text = mode === 'change'
                ? (x.r.before === null ? '—' : x.r.before) + ' → ' + (x.r.after === null ? '—' : x.r.after)
                : String(x.r[mode] === null ? '—' : x.r[mode]);
            ctx.fillText(x.r.name + ' ' + text, labelX + (side ? 3 : -3), y);
        });
    }
}

// Tap on a regular view provides viewport or page coordinates, independent of DPR.
function sourcePoint(view, event, rect, scroll) {
    if (!rect || !rect.width || !rect.height) return null;
    const touch = event.changedTouches && event.changedTouches[0];
    const detail = event.detail || {};
    const pageX = touch && Number.isFinite(touch.pageX) ? touch.pageX : detail.x;
    const pageY = touch && Number.isFinite(touch.pageY) ? touch.pageY : detail.y;
    const x = (touch && Number.isFinite(touch.clientX) ? touch.clientX : pageX - (scroll?.scrollLeft || 0)) - rect.left;
    const y = (touch && Number.isFinite(touch.clientY) ? touch.clientY : pageY - (scroll?.scrollTop || 0)) - rect.top;
    if (!Number.isFinite(x) || !Number.isFinite(y) || x < 0 || y < 0 || x > rect.width || y > rect.height) return null;
    const map = maps[view];
    return { x: x * map.w / rect.width, y: y * map.h / rect.height };
}

function zoomMap(view, region) {
    const map = maps[view];
    const left = Math.max(0, Math.min(...region.map(z => z.x - z.rx)) - 6);
    const right = Math.min(map.w, Math.max(...region.map(z => z.x + z.rx)) + 6);
    const top = Math.max(0, Math.min(...region.map(z => z.y - z.ry)) - 7);
    const bottom = Math.min(map.h, Math.max(...region.map(z => z.y + z.ry)) + 7);
    const width = right - left;
    const height = bottom - top;
    const xPercent = value => (value / width * 100) + '%';
    const yPercent = value => (value / height * 100) + '%';
    return {
        view,
        ratio: xPercent(height),
        imageStyle: 'left:' + xPercent(-left) + ';top:' + yPercent(-top) +
            ';width:' + xPercent(map.w) + ';height:' + yPercent(map.h),
        targets: region.map(z => ({
            id: z.id,
            label: z.label,
            style: 'left:' + xPercent(z.x - left) + ';top:' + yPercent(z.y - top) +
                ';width:' + xPercent(z.rx * 2) + ';height:' + yPercent(z.ry * 2),
        })),
    };
}

module.exports = { color, deltaColor, figureMarkers, drawReportFigure, sourcePoint, zoomMap };
