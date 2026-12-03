'use strict';

const DrawBoard = (() => {
  const sizes = [3, 7, 15];
  const colors = [
    ['墨黑', '#242637'], ['红色', '#e43c54'], ['橙色', '#e97430'], ['黄色', '#e9b822'],
    ['绿色', '#209c68'], ['蓝色', '#2687da'], ['紫色', '#8a53c9'], ['橡皮', '#ffffff'],
  ];

  function paintGameDrawing(canvas, lines) {
    const brush = canvas.getContext('2d');
    for (const [colorIndex, sizeIndex, ax, ay, bx, by] of lines) {
      const x1 = ax * canvas.width / 1000;
      const y1 = ay * canvas.height / 1000;
      const x2 = bx * canvas.width / 1000;
      const y2 = by * canvas.height / 1000;
      const width = sizes[sizeIndex] * (colorIndex === 7 ? 2.2 : 1);
      brush.beginPath();
      if (ax === bx && ay === by) {
        brush.fillStyle = colors[colorIndex][1];
        brush.arc(x1, y1, width / 2, 0, Math.PI * 2);
        brush.fill();
      } else {
        brush.strokeStyle = colors[colorIndex][1];
        brush.lineWidth = width;
        brush.lineCap = 'round';
        brush.moveTo(x1, y1);
        brush.lineTo(x2, y2);
        brush.stroke();
      }
    }
  }

  function clearGameDrawing(canvas) {
    canvas.getContext('2d').clearRect(0, 0, canvas.width, canvas.height);
  }

  function mount({ canvas, palette, eraser, size, clearButton, canDraw, sendInk, clearInk }) {
    let color = 0;
    let stroke = null;
    let pending = [];
    let frame = 0;

    function cancelStroke() {
      stroke = null;
      pending = [];
      cancelAnimationFrame(frame);
      frame = 0;
    }

    function flush() {
      cancelAnimationFrame(frame);
      frame = 0;
      const outgoing = pending;
      pending = [];
      if (!canDraw()) return;
      for (let i = 0; i < outgoing.length; i += 64) {
        sendInk(outgoing.slice(i, i + 64));
      }
    }

    function point(event) {
      const rect = canvas.getBoundingClientRect();
      const clamp = proportion => Math.max(0, Math.min(1000, Math.round(proportion * 1000)));
      return [clamp((event.clientX - rect.left) / rect.width), clamp((event.clientY - rect.top) / rect.height)];
    }

    function extendStroke(next) {
      const segment = [stroke.color, stroke.size, ...stroke.point, ...next];
      stroke.point = next;
      pending.push(segment);
      paintGameDrawing(canvas, [segment]);
      if (!frame) frame = requestAnimationFrame(flush);
    }

    canvas.addEventListener('pointerdown', event => {
      if (!canDraw() || stroke || event.button !== 0) return;
      event.preventDefault();
      canvas.setPointerCapture(event.pointerId);
      const at = point(event);
      stroke = {
        pointer: event.pointerId, point: at, color: eraser.getAttribute('aria-pressed') === 'true' ? 7 : color,
        size: Number(size.value),
      };
      extendStroke(at);
    });
    canvas.addEventListener('pointermove', event => {
      if (!stroke || stroke.pointer !== event.pointerId || !canDraw()) return;
      const coalesced = event.getCoalescedEvents ? event.getCoalescedEvents() : [];
      for (const sample of coalesced.length ? coalesced : [event]) {
        const next = point(sample);
        if (next[0] !== stroke.point[0] || next[1] !== stroke.point[1]) extendStroke(next);
      }
    });
    for (const eventName of ['pointerup', 'pointercancel', 'lostpointercapture']) {
      canvas.addEventListener(eventName, event => {
        if (!stroke || stroke.pointer !== event.pointerId) return;
        if (eventName === 'pointerup' && canDraw()) {
          const next = point(event);
          if (next[0] !== stroke.point[0] || next[1] !== stroke.point[1]) extendStroke(next);
        }
        stroke = null;
        flush();
      });
    }

    const swatches = colors.slice(0, 7).map(([name, hex], index) => {
      const button = document.createElement('button');
      button.type = 'button';
      button.className = 'draw-swatch';
      button.style.setProperty('--swatch', hex);
      button.title = name;
      button.setAttribute('aria-label', name);
      button.addEventListener('click', () => {
        color = index;
        eraser.setAttribute('aria-pressed', 'false');
        refreshSwatches();
      });
      palette.append(button);
      return button;
    });

    function refreshSwatches() {
      const erasing = eraser.getAttribute('aria-pressed') === 'true';
      swatches.forEach((button, index) => button.setAttribute('aria-pressed', String(!erasing && index === color)));
    }

    refreshSwatches();
    eraser.addEventListener('click', () => {
      eraser.setAttribute('aria-pressed', String(eraser.getAttribute('aria-pressed') !== 'true'));
      refreshSwatches();
    });
    clearButton.addEventListener('click', () => {
      if (!canDraw()) return;
      cancelStroke();
      if (clearInk()) clearGameDrawing(canvas);
    });
    return { flush, cancel: cancelStroke };
  }

  return { mount, paint: paintGameDrawing, clear: clearGameDrawing };
})();
