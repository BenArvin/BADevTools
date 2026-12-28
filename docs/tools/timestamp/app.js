'use strict';

(() => {
  const { toDateTime, timestampResult } = globalThis.BADevTools.time;
  const el = id => document.getElementById(id);
  const clock = el('clock-value'), manualCopy = el('manual-copy');
  const currentStamp = (ms, unit) => String(unit === 's' ? Math.floor(ms / 1000) : ms);
  let clockUnit = 's', tick;
  function refreshClock() {
    clearTimeout(tick);
    const now = Date.now();
    clock.textContent = currentStamp(now, clockUnit);
    const interval = clockUnit === 'ms' ? 100 : 1000;
    if (!document.hidden) tick = setTimeout(refreshClock, interval - now % interval);
  }
  document.querySelector('.unit-switch').addEventListener('change', event => {
    clockUnit = event.target.value;
    manualCopy.hidden = true;
    el('copy-feedback').textContent = '';
    refreshClock();
  });
  refreshClock();
  document.addEventListener('visibilitychange', refreshClock);
  window.addEventListener('pageshow', refreshClock);
  window.addEventListener('pagehide', () => clearTimeout(tick));
  el('clock').addEventListener('click', async () => {
    const frozen = clock.textContent;
    manualCopy.hidden = true;
    try {
      await navigator.clipboard.writeText(frozen);
      el('copy-feedback').textContent = `已复制 ${frozen}`;
    } catch {
      manualCopy.value = frozen;
      manualCopy.hidden = false;
      manualCopy.focus();
      manualCopy.select();
      if (document.execCommand?.('copy')) {
        manualCopy.hidden = true;
        el('clock').focus();
        el('copy-feedback').textContent = `已复制 ${frozen}`;
      } else {
        el('copy-feedback').textContent = '已选中点击时的值，请手动复制。';
      }
    }
  });

  const zone = el('zone'), inputUnit = el('input-unit'), outputUnit = el('output-unit');
  function bindConverter(form, source, result, unit, convert) {
    const feedback = form.querySelector('.feedback');
    function clear() {
      source.removeAttribute('aria-invalid');
      result.value = feedback.textContent = '';
      delete feedback.dataset.error;
    }
    function render() {
      clear();
      try {
        const { value, rounded } = convert(source.value, unit.value, zone.value);
        result.value = value;
        feedback.textContent = rounded ? '已向下取整至所选单位。' : '转换完成。';
      } catch (error) {
        feedback.textContent = error.message;
        feedback.dataset.error = 'true';
        source.setAttribute('aria-invalid', 'true');
      }
    }
    const refresh = () => { if (source.value.trim()) render(); else clear(); };
    form.addEventListener('submit', event => { event.preventDefault(); render(); });
    source.addEventListener('input', clear);
    unit.addEventListener('change', refresh);
    zone.addEventListener('change', refresh);
    return render;
  }
  const stamp = el('stamp');
  const convertStamp = bindConverter(el('from-stamp'), stamp, el('time-result'), inputUnit,
    (value, unit, tz) => ({ value: toDateTime(value, unit, tz) }));
  bindConverter(el('from-date'), el('datetime'), el('stamp-result'), outputUnit, timestampResult);
  function updateExample() { stamp.placeholder = currentStamp(1704067200000, inputUnit.value); }
  inputUnit.addEventListener('change', updateExample);
  updateExample();
  el('fill-now').addEventListener('click', () => {
    stamp.value = currentStamp(Date.now(), inputUnit.value);
    convertStamp();
  });
})();
