'use strict';

(() => {
  const firstMs = Date.parse('0000-01-01T00:00:00Z');
  const lastMs = Date.parse('9999-12-31T23:59:59.999Z');

  function unitScale(unit) {
    if (unit === 's') return 1000;
    if (unit === 'ms') return 1;
    throw new Error('请选择秒或毫秒。');
  }

  function offsetMs(zone) {
    if (zone === 'Z') return 0;
    const parts = /^([+-])(\d{2}):(\d{2})$/.exec(zone);
    if (!parts || Number(parts[2]) > 23 || Number(parts[3]) > 59) throw new Error('时区应为 Z 或有效的 ±HH:mm 偏移。');
    const minutes = Number(parts[2]) * 60 + Number(parts[3]);
    return minutes * 60_000 * (parts[1] === '-' ? -1 : 1);
  }

  function toDateTime(input, unit, zone) {
    const text = input.trim();
    if (!/^[+-]?\d+$/.test(text)) throw new Error('请输入十进制整数时间戳，不要使用小数或科学计数法。');
    const ms = Number(text) * unitScale(unit);
    const wallMs = ms + offsetMs(zone);
    if (!Number.isSafeInteger(ms) || wallMs < firstMs || wallMs > lastMs) throw new Error('日期超出可显示范围（0000–9999 年），请检查时间戳单位。');
    return new Date(wallMs).toISOString().slice(0, unit === 's' ? 19 : 23) + zone;
  }

  function timestampResult(input, unit, defaultZone) {
    const scale = unitScale(unit);
    const pattern = /^(\d{4}-\d{2}-\d{2})[T ](\d{2}:\d{2}:\d{2})(?:\.(\d{1,3}))?\s*(Z|[+-]\d{2}:\d{2})?$/i;
    const parts = pattern.exec(input.trim());
    if (!parts) throw new Error('日期格式应为 YYYY-MM-DD HH:mm:ss，可带 1–3 位小数及 Z 或 ±HH:mm。');
    const iso = `${parts[1]}T${parts[2]}.${(parts[3] ?? '').padEnd(3, '0')}Z`;
    const wallMs = Date.parse(iso);
    if (!Number.isFinite(wallMs) || new Date(wallMs).toISOString() !== iso) throw new Error('日期或时间无效，请检查年月日和时分秒。');
    const ms = wallMs - offsetMs(parts[4]?.toUpperCase() ?? defaultZone);
    return { value: String(Math.floor(ms / scale)), rounded: ms % scale !== 0 };
  }

  function toTimestamp(input, unit, defaultZone) {
    const result = timestampResult(input, unit, defaultZone);
    if (result.rounded) throw new Error('所选单位无法完整表示该时间，请选择毫秒或移除小数位。');
    return result.value;
  }

  globalThis.BADevTools ??= {};
  globalThis.BADevTools.time = { toDateTime, toTimestamp, timestampResult };
})();
