const cloud = document.querySelector(".tag-cloud");
const tags = [...document.querySelectorAll(".tag")];
const prefersReducedMotion = window.matchMedia("(prefers-reduced-motion: reduce)").matches;

let audioContext;
let hissGain;
let hissFilter;
let hissSource;
let lastPointerTime = 0;
let animationFrame;
let pointer = { x: 0, y: 0 };
let active = false;

const tagState = tags.map((tag, index) => ({
  tag,
  x: 0,
  y: 0,
  centerX: 0,
  centerY: 0,
  phase: index * 0.78,
  delay: 0.06 + index * 0.012,
  offset: 10 + index * 3.5,
}));

function readTagPositions() {
  if (!cloud) return;

  const cloudRect = cloud.getBoundingClientRect();
  tagState.forEach((item) => {
    const rect = item.tag.getBoundingClientRect();
    item.centerX = rect.left - cloudRect.left + rect.width / 2 - item.x;
    item.centerY = rect.top - cloudRect.top + rect.height / 2 - item.y;
  });
}

function getAudioContext() {
  if (!audioContext) {
    const AudioCtor = window.AudioContext || window.webkitAudioContext;
    if (!AudioCtor) return null;

    audioContext = new AudioCtor();
    hissGain = audioContext.createGain();
    hissFilter = audioContext.createBiquadFilter();
    hissFilter.type = "bandpass";
    hissFilter.frequency.value = 4200;
    hissFilter.Q.value = 3.2;
    hissGain.gain.value = 0.001;

    const buffer = audioContext.createBuffer(1, audioContext.sampleRate * 2, audioContext.sampleRate);
    const data = buffer.getChannelData(0);
    for (let i = 0; i < data.length; i += 1) {
      data[i] = Math.random() * 2 - 1;
    }

    hissSource = audioContext.createBufferSource();
    hissSource.buffer = buffer;
    hissSource.loop = true;
    hissSource.connect(hissFilter);
    hissFilter.connect(hissGain);
    hissGain.connect(audioContext.destination);
    hissSource.start();
  }

  return audioContext;
}

function setHiss(isAudible, speed = 0) {
  const ctx = getAudioContext();
  if (!ctx || !hissGain || !hissFilter) return;

  if (ctx.state === "suspended") {
    ctx.resume().catch(() => {});
  }

  const now = ctx.currentTime;
  const volume = isAudible ? Math.min(0.07, 0.026 + speed * 0.00022) : 0.001;
  const cutoff = Math.min(7200, 3300 + speed * 18);
  hissGain.gain.cancelScheduledValues(now);
  hissGain.gain.setTargetAtTime(volume, now, isAudible ? 0.035 : 0.09);
  hissFilter.frequency.setTargetAtTime(cutoff, now, 0.045);
}

function animate() {
  if (!cloud || prefersReducedMotion) return;

  const now = performance.now();
  const stillMoving = now - lastPointerTime < 180;
  const rect = cloud.getBoundingClientRect();
  const localPointer = {
    x: pointer.x - rect.left,
    y: pointer.y - rect.top,
  };

  tagState.forEach((item, index) => {
    const wave = now * 0.007 - item.phase;
    const dx = localPointer.x - item.centerX;
    const dy = localPointer.y - item.centerY;
    const distance = Math.hypot(dx, dy) || 1;
    const influence = Math.max(0, 1 - distance / 390) ** 1.8;
    const unitX = dx / distance;
    const unitY = dy / distance;
    const bendX = -unitY * Math.sin(wave) * item.offset;
    const bendY = unitX * Math.cos(wave) * item.offset * 0.72;
    const targetX = dx * 0.22 * influence + bendX * influence;
    const targetY = dy * 0.22 * influence + bendY * influence;
    const drift = active ? 1 : 0;
    item.x += (targetX * drift - item.x) * item.delay;
    item.y += (targetY * drift - item.y) * item.delay;

    const scale = active && stillMoving ? 1.012 + Math.sin(wave + index) * 0.006 : 1;
    item.tag.style.transform = `translate3d(${item.x.toFixed(2)}px, ${item.y.toFixed(2)}px, 0) scale(${scale.toFixed(3)})`;
  });

  if (active || tagState.some((item) => Math.abs(item.x) > 0.1 || Math.abs(item.y) > 0.1)) {
    animationFrame = requestAnimationFrame(animate);
  } else {
    animationFrame = undefined;
  }
}

function startAnimation() {
  if (!animationFrame && !prefersReducedMotion) {
    animationFrame = requestAnimationFrame(animate);
  }
}

if (cloud && tags.length) {
  readTagPositions();
  window.addEventListener("resize", readTagPositions);
  window.addEventListener(
    "pointerdown",
    () => {
      const ctx = getAudioContext();
      if (ctx?.state === "suspended") {
        ctx.resume().catch(() => {});
      }
    },
    { once: true }
  );

  cloud.addEventListener("pointerenter", (event) => {
    active = true;
    readTagPositions();
    pointer = { x: event.clientX, y: event.clientY };
    lastPointerTime = performance.now();
    setHiss(true, 40);
    startAnimation();
  });

  cloud.addEventListener("pointermove", (event) => {
    const dx = event.clientX - pointer.x;
    const dy = event.clientY - pointer.y;
    const speed = Math.hypot(dx, dy);
    pointer = { x: event.clientX, y: event.clientY };
    lastPointerTime = performance.now();
    setHiss(true, speed);
    startAnimation();
  });

  cloud.addEventListener("pointerleave", () => {
    active = false;
    setHiss(false);
    startAnimation();
  });

  window.addEventListener("blur", () => {
    active = false;
    setHiss(false);
  });
}
