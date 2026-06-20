const menuButton = document.querySelector(".mobile-menu-button");
const mobileMenu = document.querySelector(".mobile-menu");
const svgObjects = [...document.querySelectorAll(".figma-frame, .mobile-frame__image")];
const pillFills = new Set([
  "#E0DB96",
  "#96C6E0",
  "#ADFFC6",
  "#B4C754",
  "#7584EE",
  "#EEC275",
  "#C2781D",
  "#AC4F9C",
  "#1D1EC2",
  "#2736DD",
  "black",
].map((fill) => fill.toUpperCase()));
const animatedSvgs = [];
let pointer = { x: 0, y: 0 };
let pointerTrail = [pointer];
let lastPointerTime = 0;
let lastPointer = pointer;
let snakeHasMoved = false;
let animationFrame;
let audioContext;
let audioUnlocked = false;
let hissSource;
let hissGain;
let hissFilter;
let hissStopTimer;
let lastSnakeInputTime = 0;
const smash = {
  active: false,
  start: 0,
  duration: 980,
};

function closeMobileMenu() {
  menuButton?.setAttribute("aria-expanded", "false");
  if (menuButton) {
    menuButton.textContent = "MENU";
    menuButton.setAttribute("aria-label", "Open navigation menu");
  }
  mobileMenu?.classList.remove("is-open");
}

if (menuButton && mobileMenu) {
  menuButton.addEventListener("click", () => {
    const isOpen = menuButton.getAttribute("aria-expanded") === "true";
    const nextOpen = !isOpen;
    menuButton.setAttribute("aria-expanded", String(nextOpen));
    menuButton.textContent = nextOpen ? "CLOSE" : "MENU";
    menuButton.setAttribute("aria-label", nextOpen ? "Close navigation menu" : "Open navigation menu");
    mobileMenu.classList.toggle("is-open", nextOpen);
  });

  mobileMenu.addEventListener("click", (event) => {
    if (event.target.closest("a")) closeMobileMenu();
  });

  document.addEventListener("keydown", (event) => {
    if (event.key === "Escape") closeMobileMenu();
  });

  document.addEventListener("click", (event) => {
    if (!mobileMenu.classList.contains("is-open")) return;
    if (mobileMenu.contains(event.target) || menuButton.contains(event.target)) return;
    closeMobileMenu();
  });
}

function normalizeFill(fill) {
  return fill?.trim().toUpperCase();
}

function createSvgElement(doc, name) {
  return doc.createElementNS("http://www.w3.org/2000/svg", name);
}

function createFracturePieces(doc, svg, rect, label, box, index) {
  let defs = svg.querySelector("defs");
  if (!defs) {
    defs = createSvgElement(doc, "defs");
    svg.prepend(defs);
  }

  const seamX = box.x + box.width * 0.5;
  const steps = 8;
  const points = [];
  for (let i = 0; i <= steps; i += 1) {
    const y = box.y + (box.height / steps) * i;
    const jag = Math.sin(index * 1.91 + i * 1.37) * box.width * 0.032;
    const notch = (i % 2 === 0 ? -1 : 1) * box.width * 0.018;
    points.push([seamX + jag + notch, y]);
  }

  const leftClip = createSvgElement(doc, "clipPath");
  const rightClip = createSvgElement(doc, "clipPath");
  const leftId = `fracture-left-${Date.now()}-${index}`;
  const rightId = `fracture-right-${Date.now()}-${index}`;
  leftClip.id = leftId;
  rightClip.id = rightId;

  const leftPolygon = createSvgElement(doc, "polygon");
  const rightPolygon = createSvgElement(doc, "polygon");
  leftPolygon.setAttribute(
    "points",
    [[box.x - 4, box.y - 4], ...points, [box.x - 4, box.y + box.height + 4]].map((point) => point.join(",")).join(" ")
  );
  rightPolygon.setAttribute(
    "points",
    [[box.x + box.width + 4, box.y - 4], ...points.slice().reverse(), [box.x + box.width + 4, box.y + box.height + 4]]
      .map((point) => point.join(","))
      .join(" ")
  );
  leftClip.append(leftPolygon);
  rightClip.append(rightPolygon);
  defs.append(leftClip, rightClip);

  const seamPath = `M ${points.map((point) => `${point[0].toFixed(2)} ${point[1].toFixed(2)}`).join(" L ")}`;
  const originalElements = [rect, label].filter(Boolean);

  return [
    { side: -1, clipId: leftId },
    { side: 1, clipId: rightId },
  ].map(({ side, clipId }) => {
    const group = createSvgElement(doc, "g");
    group.setAttribute("clip-path", `url(#${clipId})`);
    group.setAttribute("display", "none");
    group.style.willChange = "transform";

    originalElements.forEach((element) => {
      const clone = element.cloneNode(true);
      clone.removeAttribute("transform");
      clone.removeAttribute("opacity");
      group.append(clone);
    });

    const edge = createSvgElement(doc, "path");
    edge.setAttribute("d", seamPath);
    edge.setAttribute("fill", "none");
    edge.setAttribute("stroke", rect.getAttribute("fill") === "black" ? "#ffffff" : "#191919");
    edge.setAttribute("stroke-opacity", rect.getAttribute("fill") === "black" ? "0.42" : "0.3");
    edge.setAttribute("stroke-width", "2");
    edge.setAttribute("stroke-linecap", "round");
    edge.setAttribute("stroke-linejoin", "round");
    group.append(edge);

    rect.parentNode.insertBefore(group, label?.nextSibling || rect.nextSibling);
    return { group, side };
  });
}

function getVisibleAnimatedSvg() {
  return animatedSvgs.find((entry) => {
    const rect = entry.host.getBoundingClientRect();
    return rect.width > 0 && rect.height > 0;
  });
}

function isIntroRunning() {
  return animatedSvgs.some((entry) => entry.intro.active);
}

function collectPills(host) {
  if (animatedSvgs.some((entry) => entry.host === host)) return;

  const doc = host.contentDocument;
  const svg = doc?.querySelector("svg");
  if (!doc || !svg) return;

  const rects = [...doc.querySelectorAll("rect")];
  const pills = rects
    .filter((rect) => {
      const fill = normalizeFill(rect.getAttribute("fill"));
      const width = Number(rect.getAttribute("width"));
      const height = Number(rect.getAttribute("height"));
      return pillFills.has(fill) && width >= 80 && height >= 40;
    })
    .map((rect, index) => {
      const label = rect.nextElementSibling?.tagName.toLowerCase() === "path" ? rect.nextElementSibling : null;
      const box = rect.getBBox();
      const elements = [rect, label].filter(Boolean);
      elements.forEach((element) => {
        element.style.willChange = "transform";
      });
      const fragments = createFracturePieces(doc, svg, rect, label, box, index);
      return {
        elements,
        fragments,
        centerX: box.x + box.width / 2,
        centerY: box.y + box.height / 2,
        chainX: box.x + box.width / 2,
        chainY: box.y + box.height / 2,
        x: 0,
        y: 0,
        smashX: 0,
        smashY: 0,
        smashAngle: 0,
        introDistance: box.y + 150 + (index % 3) * 92,
        introBatch: Math.floor(index / 3),
        phase: index * 0.72,
        delay: Math.max(0.14, 0.34 - index * 0.012),
        reach: 18 + index * 1.2,
      };
    })
    .filter((pill) => pill.centerY > 120);

  const entry = {
    host,
    svg,
    pills,
    intro: {
      active: false,
      start: 0,
      duration: 2600,
    },
    dropTimers: [],
  };
  animatedSvgs.push(entry);
  requestAnimationFrame(() => runDropIntro(entry));
}

function startAnimation() {
  if (!animationFrame) {
    animationFrame = requestAnimationFrame(animatePills);
  }
}

function getAudioContext() {
  if (!audioContext) {
    const AudioCtor = window.AudioContext || window.webkitAudioContext;
    if (!AudioCtor) return null;
    audioContext = new AudioCtor();
  }

  return audioContext;
}

function setAudioDebug() {
  window.__snakeAudioDebug = {
    audioUnlocked,
    audioContextState: audioContext?.state ?? null,
    hissReady: Boolean(hissSource && hissGain && hissFilter),
  };
}

function setupHiss() {
  const ctx = getAudioContext();
  if (!ctx || hissSource) return;

  const buffer = ctx.createBuffer(1, ctx.sampleRate * 2, ctx.sampleRate);
  const data = buffer.getChannelData(0);
  for (let i = 0; i < data.length; i += 1) {
    data[i] = Math.random() * 2 - 1;
  }

  hissSource = ctx.createBufferSource();
  hissSource.buffer = buffer;
  hissSource.loop = true;
  hissFilter = ctx.createBiquadFilter();
  hissFilter.type = "bandpass";
  hissFilter.frequency.value = 5200;
  hissFilter.Q.value = 5.4;
  hissGain = ctx.createGain();
  hissGain.gain.value = 0.001;
  hissSource.connect(hissFilter);
  hissFilter.connect(hissGain);
  hissGain.connect(ctx.destination);
  hissSource.start();
  setAudioDebug();
}

function updateHiss(speed = 0, audible = true) {
  const ctx = getAudioContext();
  if (!ctx) return;
  setupHiss();
  if (!hissGain || !hissFilter) return;
  audioUnlocked = ctx.state === "running";
  if (!audioUnlocked) return;

  const now = ctx.currentTime;
  const gain = audible ? Math.min(0.5, 0.24 + speed * 0.0034) : 0.001;
  const frequency = Math.min(8200, 3900 + speed * 36);
  hissGain.gain.cancelScheduledValues(now);
  hissGain.gain.setTargetAtTime(gain, now, audible ? 0.002 : 0.08);
  hissFilter.frequency.setTargetAtTime(frequency, now, audible ? 0.006 : 0.05);
  setAudioDebug();
}

function scheduleHissStop() {
  clearTimeout(hissStopTimer);
  hissStopTimer = setTimeout(() => updateHiss(0, false), 130);
}

function startHissNow(speed) {
  const ctx = getAudioContext();
  if (!ctx) return;

  const makeAudible = () => {
    setupHiss();
    audioUnlocked = ctx.state === "running";
    updateHiss(speed, true);
    setAudioDebug();
  };

  if (ctx.state === "running") {
    makeAudible();
  } else {
    ctx.resume()
    .then(() => {
        makeAudible();
    })
    .catch(() => {});
  }
}

function unlockAudio({ replayIntro = false } = {}) {
  const ctx = getAudioContext();
  if (!ctx) return Promise.resolve(false);

  const finishUnlock = () => {
    audioUnlocked = true;
    setupHiss();
    if (replayIntro) {
      const visible = getVisibleAnimatedSvg();
      if (visible) runDropIntro(visible, { withSound: true, force: true });
    }
    return true;
  };

  if (ctx.state === "suspended") {
    return ctx.resume().then(finishUnlock).catch(() => false);
  } else {
    return Promise.resolve(finishUnlock());
  }
}

function playSmashSound() {
  if (!audioUnlocked) {
    unlockAudio().then((unlocked) => {
      if (unlocked) playSmashSound();
    });
    return;
  }

  const ctx = getAudioContext();
  if (!ctx) return;

  const now = ctx.currentTime;
  const master = ctx.createGain();
  master.gain.setValueAtTime(0.58, now);
  master.gain.exponentialRampToValueAtTime(0.001, now + 0.34);
  master.connect(ctx.destination);

  const noiseBuffer = ctx.createBuffer(1, Math.floor(ctx.sampleRate * 0.34), ctx.sampleRate);
  const noiseData = noiseBuffer.getChannelData(0);
  for (let i = 0; i < noiseData.length; i += 1) {
    const decay = 1 - i / noiseData.length;
    noiseData[i] = (Math.random() * 2 - 1) * decay * decay;
  }

  const noise = ctx.createBufferSource();
  noise.buffer = noiseBuffer;
  const crackFilter = ctx.createBiquadFilter();
  crackFilter.type = "bandpass";
  crackFilter.frequency.setValueAtTime(2200, now);
  crackFilter.frequency.exponentialRampToValueAtTime(680, now + 0.18);
  crackFilter.Q.value = 2.2;
  const crackGain = ctx.createGain();
  crackGain.gain.setValueAtTime(0.001, now);
  crackGain.gain.exponentialRampToValueAtTime(0.36, now + 0.012);
  crackGain.gain.exponentialRampToValueAtTime(0.001, now + 0.22);
  noise.connect(crackFilter);
  crackFilter.connect(crackGain);
  crackGain.connect(master);
  noise.start(now);
  noise.stop(now + 0.34);

  const thump = ctx.createOscillator();
  thump.type = "sine";
  thump.frequency.setValueAtTime(96, now);
  thump.frequency.exponentialRampToValueAtTime(36, now + 0.22);
  const thumpGain = ctx.createGain();
  thumpGain.gain.setValueAtTime(0.001, now);
  thumpGain.gain.exponentialRampToValueAtTime(0.42, now + 0.018);
  thumpGain.gain.exponentialRampToValueAtTime(0.001, now + 0.28);
  thump.connect(thumpGain);
  thumpGain.connect(master);
  thump.start(now);
  thump.stop(now + 0.34);

  [0, 0.035, 0.07].forEach((offset, index) => {
    const shard = ctx.createOscillator();
    shard.type = "triangle";
    shard.frequency.setValueAtTime(1100 + index * 420, now + offset);
    shard.frequency.exponentialRampToValueAtTime(260 + index * 80, now + offset + 0.13);
    const shardGain = ctx.createGain();
    shardGain.gain.setValueAtTime(0.001, now + offset);
    shardGain.gain.exponentialRampToValueAtTime(0.13, now + offset + 0.01);
    shardGain.gain.exponentialRampToValueAtTime(0.001, now + offset + 0.16);
    shard.connect(shardGain);
    shardGain.connect(master);
    shard.start(now + offset);
    shard.stop(now + offset + 0.17);
  });
}

function playDropSound(batchIndex = 0) {
  if (!audioUnlocked) return;

  const ctx = getAudioContext();
  if (!ctx) return;

  const now = ctx.currentTime;
  const pitchDrop = Math.max(0, batchIndex) * 5;
  const master = ctx.createGain();
  const compressor = ctx.createDynamicsCompressor();
  compressor.threshold.setValueAtTime(-12, now);
  compressor.knee.setValueAtTime(16, now);
  compressor.ratio.setValueAtTime(6, now);
  compressor.attack.setValueAtTime(0.003, now);
  compressor.release.setValueAtTime(0.18, now);
  master.gain.setValueAtTime(0.78, now);
  master.gain.exponentialRampToValueAtTime(0.001, now + 0.46);
  master.connect(compressor);
  compressor.connect(ctx.destination);

  const osc = ctx.createOscillator();
  osc.type = "sine";
  osc.frequency.setValueAtTime(152 - pitchDrop, now);
  osc.frequency.exponentialRampToValueAtTime(44, now + 0.22);
  const thud = ctx.createGain();
  thud.gain.setValueAtTime(0.001, now);
  thud.gain.exponentialRampToValueAtTime(0.74, now + 0.008);
  thud.gain.exponentialRampToValueAtTime(0.001, now + 0.36);
  osc.connect(thud);
  thud.connect(master);
  osc.start(now);
  osc.stop(now + 0.42);

  const sub = ctx.createOscillator();
  sub.type = "triangle";
  sub.frequency.setValueAtTime(62 - batchIndex * 1.5, now);
  sub.frequency.exponentialRampToValueAtTime(31, now + 0.28);
  const subGain = ctx.createGain();
  subGain.gain.setValueAtTime(0.001, now);
  subGain.gain.exponentialRampToValueAtTime(0.48, now + 0.018);
  subGain.gain.exponentialRampToValueAtTime(0.001, now + 0.44);
  sub.connect(subGain);
  subGain.connect(master);
  sub.start(now);
  sub.stop(now + 0.46);

  const clickBuffer = ctx.createBuffer(1, Math.floor(ctx.sampleRate * 0.12), ctx.sampleRate);
  const data = clickBuffer.getChannelData(0);
  for (let i = 0; i < data.length; i += 1) {
    const decay = 1 - i / data.length;
    data[i] = (Math.random() * 2 - 1) * decay * decay;
  }
  const click = ctx.createBufferSource();
  click.buffer = clickBuffer;
  const filter = ctx.createBiquadFilter();
  filter.type = "bandpass";
  filter.frequency.setValueAtTime(980, now);
  filter.frequency.exponentialRampToValueAtTime(260, now + 0.16);
  filter.Q.value = 1.8;
  const clickGain = ctx.createGain();
  clickGain.gain.setValueAtTime(0.001, now);
  clickGain.gain.exponentialRampToValueAtTime(0.62, now + 0.006);
  clickGain.gain.exponentialRampToValueAtTime(0.001, now + 0.16);
  click.connect(filter);
  filter.connect(clickGain);
  clickGain.connect(master);
  click.start(now);
  click.stop(now + 0.15);

  const slapBuffer = ctx.createBuffer(1, Math.floor(ctx.sampleRate * 0.035), ctx.sampleRate);
  const slapData = slapBuffer.getChannelData(0);
  for (let i = 0; i < slapData.length; i += 1) {
    slapData[i] = (Math.random() * 2 - 1) * (1 - i / slapData.length);
  }
  const slap = ctx.createBufferSource();
  slap.buffer = slapBuffer;
  const slapFilter = ctx.createBiquadFilter();
  slapFilter.type = "highpass";
  slapFilter.frequency.value = 1600;
  const slapGain = ctx.createGain();
  slapGain.gain.setValueAtTime(0.001, now);
  slapGain.gain.exponentialRampToValueAtTime(0.34, now + 0.004);
  slapGain.gain.exponentialRampToValueAtTime(0.001, now + 0.055);
  slap.connect(slapFilter);
  slapFilter.connect(slapGain);
  slapGain.connect(master);
  slap.start(now);
  slap.stop(now + 0.055);
}

function playDropSequence() {
  if (!audioUnlocked) return;
  const visible = getVisibleAnimatedSvg();
  if (!visible?.intro.active) return;

  const batches = Math.ceil(visible.pills.length / 3);
  const elapsed = performance.now() - visible.intro.start;
  for (let batch = 0; batch < batches; batch += 1) {
    const hitAt = 1480 + batch * 430;
    const delay = Math.max(0, hitAt - elapsed);
    setTimeout(() => playDropSound(batch), delay);
  }
}

function runDropIntro(entry, options = {}) {
  const { withSound = false, force = false } = options;
  const hostRect = entry.host.getBoundingClientRect();
  if (hostRect.width === 0 || hostRect.height === 0 || (entry.intro.active && !force)) return;

  entry.dropTimers.forEach((timer) => clearTimeout(timer));
  entry.dropTimers = [];
  entry.intro.active = true;
  entry.intro.start = performance.now();

  const batches = Math.ceil(entry.pills.length / 3);
  if (withSound && audioUnlocked) {
    for (let batch = 0; batch < batches; batch += 1) {
      const timer = setTimeout(() => playDropSound(batch), 1480 + batch * 430);
      entry.dropTimers.push(timer);
    }
  }

  startAnimation();
}

function triggerSmash(event) {
  event.preventDefault();
  unlockAudio();
  if (isIntroRunning()) return;
  const activeSvg = getVisibleAnimatedSvg();
  if (!activeSvg) return;

  const hostRect = activeSvg.host.getBoundingClientRect();
  const scaleX = hostRect.width / activeSvg.svg.viewBox.baseVal.width;
  const scaleY = hostRect.height / activeSvg.svg.viewBox.baseVal.height;
  const localX = (event.clientX - hostRect.left) / scaleX;
  const localY = (event.clientY - hostRect.top) / scaleY;
  const blast = activeSvg.svg.viewBox.baseVal.width < 500 ? 86 : 160;

  activeSvg.pills.forEach((pill, index) => {
    const dx = pill.chainX - localX;
    const dy = pill.chainY - localY;
    const distance = Math.hypot(dx, dy) || 1;
    const unitX = dx / distance;
    const unitY = dy / distance;
    const spin = index % 2 === 0 ? 1 : -1;
    const force = blast * (0.58 + (index % 5) * 0.08);
    pill.smashX = unitX * force + Math.sin(index * 2.1) * force * 0.16;
    pill.smashY = unitY * force + Math.cos(index * 1.7) * force * 0.12;
    pill.smashAngle = spin * (8 + index * 1.8);
  });

  smash.active = true;
  smash.start = performance.now();
  lastPointerTime = performance.now();
  pointer = { x: event.clientX, y: event.clientY };
  pointerTrail.unshift(pointer);
  pointerTrail = pointerTrail.slice(0, 100);
  playSmashSound();
  startAnimation();
}

function animatePills() {
  const activeSvg = getVisibleAnimatedSvg();
  const introRunningAtStart = isIntroRunning();
  const moving = !introRunningAtStart && snakeHasMoved && performance.now() - lastPointerTime < 700;

  animatedSvgs.forEach((entry) => {
    const hostRect = entry.host.getBoundingClientRect();
    const scaleX = hostRect.width / entry.svg.viewBox.baseVal.width;
    const scaleY = hostRect.height / entry.svg.viewBox.baseVal.height;
    const isActive = entry === activeSvg && moving;
    const now = performance.now();
    const spacing = entry.svg.viewBox.baseVal.width < 500 ? 54 : 82;
    const zigzag = entry.svg.viewBox.baseVal.width < 500 ? 18 : 30;
    const smashElapsed = now - smash.start;
    const smashProgress = smash.active ? Math.min(1, smashElapsed / smash.duration) : 1;
    const blastOut = smashProgress < 0.28 ? smashProgress / 0.28 : 1;
    const returnHome = smashProgress < 0.28 ? 0 : (smashProgress - 0.28) / 0.72;
    const smashAmount = smash.active ? Math.sin(blastOut * Math.PI * 0.5) * (1 - returnHome) : 0;
    const opacity = smash.active ? Math.max(0.82, 1 - smashAmount * 0.16) : 1;
    const introElapsed = now - entry.intro.start;
    let introActive = false;

    entry.pills.forEach((pill, index) => {
      const headPoint = pointerTrail[Math.min(pointerTrail.length - 1, index * 3)] || pointer;
      const headX = (headPoint.x - hostRect.left) / scaleX;
      const headY = (headPoint.y - hostRect.top) / scaleY;
      const wave = now * 0.007 - pill.phase;

      let targetX = pill.chainX;
      let targetY = pill.chainY;

      if (isActive && index === 0) {
        targetX = headX + Math.sin(wave) * zigzag;
        targetY = headY + Math.cos(wave * 0.8) * zigzag * 0.55;
      } else if (isActive) {
        const leader = entry.pills[index - 1];
        const dx = leader.chainX - pill.chainX;
        const dy = leader.chainY - pill.chainY;
        const distance = Math.hypot(dx, dy) || 1;
        const unitX = dx / distance;
        const unitY = dy / distance;
        const sideX = -unitY;
        const sideY = unitX;
        targetX = leader.chainX - unitX * spacing + sideX * Math.sin(wave) * zigzag;
        targetY = leader.chainY - unitY * spacing + sideY * Math.sin(wave) * zigzag;
      }

      pill.chainX += (targetX - pill.chainX) * pill.delay;
      pill.chainY += (targetY - pill.chainY) * pill.delay;
      pill.x = pill.chainX - pill.centerX;
      pill.y = pill.chainY - pill.centerY;
      let introY = 0;
      if (entry.intro.active) {
        const start = pill.introBatch * 430;
        const duration = 1480;
        const progress = Math.max(0, Math.min(1, (introElapsed - start) / duration));
        const ease = progress < 0.5 ? 4 * progress * progress * progress : 1 - (-2 * progress + 2) ** 3 / 2;
        introY = -pill.introDistance * (1 - ease);
        if (progress < 1) introActive = true;
      }

      const shake = smash.active ? Math.sin(now * 0.075 + index) * 1.8 * smashAmount : 0;
      if (smash.active) {
        pill.elements.forEach((element) => {
          element.setAttribute("display", "none");
        });

        pill.fragments.forEach((fragment) => {
          const sideBurst = (entry.svg.viewBox.baseVal.width < 500 ? 24 : 46) * fragment.side * smashAmount;
          const lift = Math.sin(index * 1.6) * (entry.svg.viewBox.baseVal.width < 500 ? 8 : 16) * smashAmount;
          const smashX = pill.smashX * smashAmount + sideBurst + shake;
          const smashY = pill.smashY * smashAmount + lift - shake * 0.65;
          const angle = (pill.smashAngle + fragment.side * (10 + index * 0.8)) * smashAmount;
          const transform = `translate(${(pill.x + smashX).toFixed(2)} ${(pill.y + introY + smashY).toFixed(
            2
          )}) rotate(${angle.toFixed(2)} ${pill.centerX.toFixed(2)} ${pill.centerY.toFixed(2)})`;
          fragment.group.setAttribute("display", "inline");
          fragment.group.setAttribute("transform", transform);
          fragment.group.setAttribute("opacity", opacity.toFixed(3));
        });
      } else {
        const transform = `translate(${pill.x.toFixed(2)} ${(pill.y + introY).toFixed(2)})`;
        pill.fragments.forEach((fragment) => {
          fragment.group.setAttribute("display", "none");
          fragment.group.setAttribute("opacity", "1");
        });
        pill.elements.forEach((element) => {
          element.removeAttribute("display");
          element.setAttribute("transform", transform);
          element.setAttribute("opacity", "1");
        });
      }
    });

    if (entry.intro.active && !introActive) {
      entry.intro.active = false;
    }
  });

  if (smash.active && performance.now() - smash.start > smash.duration) {
    smash.active = false;
    animatedSvgs.forEach((entry) => {
      entry.pills.forEach((pill) => {
        pill.fragments.forEach((fragment) => {
          fragment.group.setAttribute("display", "none");
          fragment.group.setAttribute("opacity", "1");
        });
        pill.elements.forEach((element) => {
          element.removeAttribute("display");
          element.setAttribute("opacity", "1");
        });
      });
    });
  }

  const introRunning = animatedSvgs.some((entry) => entry.intro.active);

  if (!moving) updateHiss(0, false);

  if (moving || smash.active || introRunning) {
    animationFrame = requestAnimationFrame(animatePills);
  } else {
    animationFrame = undefined;
  }
}

svgObjects.forEach((host) => {
  host.addEventListener("load", () => collectPills(host));
  if (host.contentDocument?.readyState === "complete") {
    collectPills(host);
  }
});

function moveSnakeTo(clientX, clientY, speed = 0) {
  lastPointer = { x: clientX, y: clientY };
  pointer = { x: clientX, y: clientY };
  pointerTrail.unshift(pointer);
  pointerTrail = pointerTrail.slice(0, 100);
  if (isIntroRunning()) {
    clearTimeout(hissStopTimer);
    updateHiss(0, false);
    startAnimation();
    return;
  }
  snakeHasMoved = true;
  lastPointerTime = performance.now();
  clearTimeout(hissStopTimer);
  startHissNow(speed);
  scheduleHissStop();
  startAnimation();
}

function handleSnakePointerMove(event) {
  const now = performance.now();
  if (now - lastSnakeInputTime < 8) return;
  lastSnakeInputTime = now;
  const speed = Math.hypot(event.clientX - lastPointer.x, event.clientY - lastPointer.y);
  moveSnakeTo(event.clientX, event.clientY, speed);
}

window.addEventListener("pointermove", (event) => {
  if (event.pointerType === "touch") event.preventDefault();
  handleSnakePointerMove(event);
}, { passive: false });

window.addEventListener("pointerrawupdate", handleSnakePointerMove, { passive: true });
window.addEventListener("mousemove", handleSnakePointerMove, { passive: true });

window.addEventListener("touchmove", (event) => {
  const touch = event.touches[0];
  if (!touch) return;
  event.preventDefault();
  const speed = Math.hypot(touch.clientX - lastPointer.x, touch.clientY - lastPointer.y);
  moveSnakeTo(touch.clientX, touch.clientY, speed);
}, { passive: false });

window.addEventListener("touchend", () => {
  scheduleHissStop();
});

window.addEventListener("dblclick", triggerSmash);
window.addEventListener(
  "pointerdown",
  () => {
    unlockAudio({ replayIntro: false });
  },
  { once: true }
);
window.addEventListener(
  "keydown",
  () => {
    unlockAudio({ replayIntro: false });
  },
  { once: true }
);
