    const canvas = document.getElementById('canvas');
    const ctx = canvas.getContext('2d', { alpha: false, desynchronized: true });

    let dpr = window.devicePixelRatio || 1;
    const themeFx = {
        dustHueShift: 0,
        dustLightShift: 0,
        centerHueShift: 0,
        centerLightShift: 0,
        hyperHue: 210,
        hyperSat: 62,
        hyperLight: 56
    };
    const perf = {
        quality: 1,
        lastFrameMs: 0
    };
    const interaction = {
        focused: false,
        typing: 0,
        typingTarget: 0,
        lastTypeMs: 0,
        query: '',
        queryHashTarget: 0,
        queryHashSmooth: 0,
        pointerX: 0,
        pointerY: 0,
        pointerActive: false,
        lastPointerMs: 0,
        signalX: 0,
        signalY: 0
    };
    interaction.signalX = window.innerWidth * 0.5;
    interaction.signalY = window.innerHeight * 0.5;
    const creature = {
        x: 0,
        y: 0,
        vx: 0,
        vy: 0,
        targetX: 0,
        targetY: 0,
        interest: 0,
        state: 'idle',
        lastStimulusMs: 0,
        seedA: Math.random() * Math.PI * 2,
        seedB: Math.random() * Math.PI * 2
    };
    const DEFAULT_SETTINGS = {
        showShortcuts: true,
        showBookmarks: false,
        backgroundColor: '#1a355b'
    };
    let userSettings = { ...DEFAULT_SETTINGS };
    let backgroundColorRgba = 'rgba(26, 53, 91, 1)';

    function normalizeHexColor(color) {
        const value = typeof color === 'string' ? color.trim() : '';
        return /^#[0-9a-fA-F]{6}$/.test(value) ? value.toLowerCase() : DEFAULT_SETTINGS.backgroundColor;
    }

    function hexToRgba(hex) {
        const value = normalizeHexColor(hex).replace('#', '');
        const r = parseInt(value.slice(0, 2), 16);
        const g = parseInt(value.slice(2, 4), 16);
        const b = parseInt(value.slice(4, 6), 16);
        return `rgba(${r}, ${g}, ${b}, 1)`;
    }

    function setBackgroundColor(colorHex) {
        const normalized = normalizeHexColor(colorHex);
        userSettings.backgroundColor = normalized;
        backgroundColorRgba = hexToRgba(normalized);
        const root = document.documentElement.style;
        root.setProperty('--page-bg', backgroundColorRgba);
        document.documentElement.style.backgroundColor = backgroundColorRgba;
        document.body.style.backgroundColor = backgroundColorRgba;
    }

    function getStorageArea() {
        if (globalThis.chrome && chrome.storage) {
            return chrome.storage.sync || chrome.storage.local || null;
        }
        return null;
    }

    function loadSettings() {
        const storage = getStorageArea();
        return new Promise((resolve) => {
            if (!storage) {
                resolve({ ...DEFAULT_SETTINGS });
                return;
            }
            storage.get(DEFAULT_SETTINGS, (result) => {
                resolve({ ...DEFAULT_SETTINGS, ...result });
            });
        });
    }

    function saveSettings(partial) {
        userSettings = { ...userSettings, ...partial };
        const storage = getStorageArea();
        if (!storage) return;
        storage.set({
            showShortcuts: !!userSettings.showShortcuts,
            showBookmarks: !!userSettings.showBookmarks,
            backgroundColor: normalizeHexColor(userSettings.backgroundColor)
        });
    }

    function createLinkCard({ title, subtitle, url }) {
        const a = document.createElement('a');
        a.href = url;
        a.title = title;
        const label = document.createElement('span');
        label.className = 'label';
        label.textContent = title;
        const sub = document.createElement('span');
        sub.className = 'sub';
        sub.textContent = subtitle;
        a.appendChild(label);
        a.appendChild(sub);
        return a;
    }

    function createBookmarkChip({ title, url }) {
        const a = document.createElement('a');
        a.href = url;
        a.title = title;
        a.textContent = title;
        return a;
    }

    function formatHost(url) {
        try {
            return new URL(url).hostname.replace(/^www\./, '');
        } catch (_) {
            return url;
        }
    }

    function hashString(str) {
        let h = 2166136261;
        for (let i = 0; i < str.length; i++) {
            h ^= str.charCodeAt(i);
            h = Math.imul(h, 16777619);
        }
        return (h >>> 0) % 10007;
    }

    function lerp(a, b, t) {
        return a + (b - a) * t;
    }

    function screenToField(px, py, width, height, scale) {
        return {
            x: (px - width * 0.5) / scale,
            y: (py - height * 0.5) / scale
        };
    }

    function updateCreature(dt, t, width, height, scale, nowMs) {
        const pointerFresh = interaction.pointerActive ? clamp(1 - (nowMs - interaction.lastPointerMs) / 1400, 0, 1) : 0;
        const typeFresh = clamp(1 - (nowMs - interaction.lastTypeMs) / 1800, 0, 1);
        const pointerStimulus = pointerFresh;
        const typingStimulus = interaction.typing * 0.72 + typeFresh * 0.55 + (interaction.focused ? 0.18 : 0);
        const stimulus = clamp(Math.max(pointerStimulus, typingStimulus), 0, 1);

        const pointerField = screenToField(interaction.pointerX, interaction.pointerY, width, height, scale);
        const signalField = screenToField(interaction.signalX || width * 0.5, interaction.signalY || height * 0.5, width, height, scale);
        const stimulusPoint = pointerStimulus > 0.09 ? pointerField : signalField;

        if (stimulus > 0.16) {
            creature.lastStimulusMs = nowMs;
            if (pointerStimulus > 0.09) creature.state = 'follow';
            else if (creature.state === 'idle' || creature.state === 'disengage') creature.state = 'approach';
        }

        const quietSec = (nowMs - creature.lastStimulusMs) / 1000;
        if (quietSec > 2.9 && creature.state !== 'idle') creature.state = 'disengage';
        if (quietSec > 6.2 && creature.state === 'disengage') creature.state = 'idle';

        const wanderX = Math.sin(t * 0.13 + creature.seedA) * 24 + Math.sin(t * 0.41 + creature.seedB) * 7;
        const wanderY = Math.cos(t * 0.11 + creature.seedB) * 19 + Math.sin(t * 0.33 + creature.seedA) * 8;

        let desiredX = wanderX;
        let desiredY = wanderY;
        let responsiveness = 0.85;
        let drag = 2.3;

        if (creature.state === 'approach') {
            desiredX = lerp(wanderX, stimulusPoint.x, 0.74);
            desiredY = lerp(wanderY, stimulusPoint.y, 0.74);
            responsiveness = 1.35;
            drag = 2.45;
        } else if (creature.state === 'follow') {
            desiredX = lerp(wanderX, stimulusPoint.x, 0.9);
            desiredY = lerp(wanderY, stimulusPoint.y, 0.9);
            responsiveness = 1.85;
            drag = 2.75;
        } else if (creature.state === 'disengage') {
            const fade = clamp((quietSec - 2.9) / 2.6, 0, 1);
            desiredX = lerp(stimulusPoint.x, wanderX, fade);
            desiredY = lerp(stimulusPoint.y, wanderY, fade);
            responsiveness = 1.0;
            drag = 2.35;
        }

        creature.targetX += (desiredX - creature.targetX) * clamp(dt * 3.2, 0, 1);
        creature.targetY += (desiredY - creature.targetY) * clamp(dt * 3.2, 0, 1);

        const ax = (creature.targetX - creature.x) * responsiveness - creature.vx * drag;
        const ay = (creature.targetY - creature.y) * responsiveness - creature.vy * drag;
        creature.vx += ax * dt;
        creature.vy += ay * dt;
        creature.x += creature.vx * dt;
        creature.y += creature.vy * dt;

        const edge = 58;
        if (Math.abs(creature.x) > edge) {
            creature.x = clamp(creature.x, -edge, edge);
            creature.vx *= -0.42;
        }
        if (Math.abs(creature.y) > edge) {
            creature.y = clamp(creature.y, -edge, edge);
            creature.vy *= -0.42;
        }

        const targetInterest = clamp(
            stimulus * (creature.state === 'follow' ? 1 : 0.78) + (creature.state === 'disengage' ? 0.08 : 0),
            0,
            1
        );
        creature.interest += (targetInterest - creature.interest) * clamp(dt * 1.45, 0, 1);
    }

    function forceBlackTheme() {
        const root = document.documentElement.style;
        root.setProperty('--text', '#e7eef8');
        root.setProperty('--muted', '#b4c1d0');
        root.setProperty('--placeholder', '#9cb0c7');
        root.setProperty('--panel', 'rgba(7, 12, 20, 0.46)');
        root.setProperty('--panel-border', 'rgba(255, 255, 255, 0.16)');
        root.setProperty('--input-bg', 'rgba(12, 20, 33, 0.75)');
        root.setProperty('--search-bg', 'transparent');
        root.setProperty('--search-border', 'rgba(255, 255, 255, 0.2)');
        root.setProperty('--link-bg', 'rgba(13, 23, 37, 0.62)');
        root.setProperty('--link-hover', 'rgba(22, 38, 58, 0.82)');
        root.setProperty('--btn-bg', 'rgba(18, 35, 54, 0.8)');
        root.setProperty('--btn-bg-hover', 'rgba(29, 54, 79, 0.9)');
        setBackgroundColor(userSettings.backgroundColor);

        themeFx.dustHueShift = 0;
        themeFx.dustLightShift = 0;
        themeFx.centerHueShift = 0;
        themeFx.centerLightShift = 0;
        themeFx.hyperHue = 210;
        themeFx.hyperSat = 62;
        themeFx.hyperLight = 56;
    }

    function enforceDocumentDarkSurface() {
        const apply = () => {
            document.documentElement.style.colorScheme = 'dark';
            document.documentElement.style.backgroundColor = backgroundColorRgba;
            document.body.style.colorScheme = 'dark';
            document.body.style.backgroundColor = backgroundColorRgba;
        };

        apply();

        // Re-apply if Chrome injects page-level UI nodes after load.
        const observer = new MutationObserver(() => apply());
        observer.observe(document.documentElement, {
            childList: true,
            subtree: true,
            attributes: true,
            attributeFilter: ['style', 'class']
        });
    }

    function clamp(v, min, max) {
        return Math.max(min, Math.min(max, v));
    }

    function parseThemeColor(value) {
        if (Array.isArray(value) && value.length >= 3) {
            return {
                r: clamp(Number(value[0]) || 0, 0, 255),
                g: clamp(Number(value[1]) || 0, 0, 255),
                b: clamp(Number(value[2]) || 0, 0, 255)
            };
        }

        if (typeof value === 'string') {
            const hex = value.trim().replace('#', '');
            if (/^[0-9a-fA-F]{6}$/.test(hex)) {
                return {
                    r: parseInt(hex.slice(0, 2), 16),
                    g: parseInt(hex.slice(2, 4), 16),
                    b: parseInt(hex.slice(4, 6), 16)
                };
            }
        }

        return null;
    }

    function rgbToHsl(r, g, b) {
        const nr = r / 255;
        const ng = g / 255;
        const nb = b / 255;
        const max = Math.max(nr, ng, nb);
        const min = Math.min(nr, ng, nb);
        const delta = max - min;
        const l = (max + min) / 2;
        let h = 0;
        let s = 0;

        if (delta !== 0) {
            s = delta / (1 - Math.abs(2 * l - 1));
            if (max === nr) h = 60 * (((ng - nb) / delta) % 6);
            else if (max === ng) h = 60 * (((nb - nr) / delta) + 2);
            else h = 60 * (((nr - ng) / delta) + 4);
            if (h < 0) h += 360;
        }

        return { h, s: s * 100, l: l * 100 };
    }

    function rgba(c, a) {
        return `rgba(${c.r}, ${c.g}, ${c.b}, ${a})`;
    }

    function pickThemeColor(colors, keys) {
        for (const key of keys) {
            if (Object.prototype.hasOwnProperty.call(colors, key)) {
                const parsed = parseThemeColor(colors[key]);
                if (parsed) return parsed;
            }
        }
        return null;
    }

    function applyAdaptiveTheme(isDark) {
        const root = document.documentElement.style;

        if (isDark) {
            root.setProperty('--text', '#e7eef8');
            root.setProperty('--muted', '#b4c1d0');
            root.setProperty('--placeholder', '#9cb0c7');
            root.setProperty('--panel', 'rgba(7, 12, 20, 0.46)');
            root.setProperty('--panel-border', 'rgba(255, 255, 255, 0.16)');
            root.setProperty('--input-bg', 'rgba(12, 20, 33, 0.75)');
            root.setProperty('--search-bg', 'transparent');
            root.setProperty('--search-border', 'rgba(255, 255, 255, 0.2)');
            root.setProperty('--link-bg', 'rgba(13, 23, 37, 0.62)');
            root.setProperty('--link-hover', 'rgba(22, 38, 58, 0.82)');
            root.setProperty('--btn-bg', 'rgba(18, 35, 54, 0.8)');
            root.setProperty('--btn-bg-hover', 'rgba(29, 54, 79, 0.9)');
            root.setProperty('--page-bg', 'radial-gradient(120% 120% at 50% 20%, rgba(14, 28, 44, 0.34), rgba(6, 12, 20, 0.58)), rgba(8, 14, 24, 0.42)');

            themeFx.dustHueShift = 0;
            themeFx.dustLightShift = 0;
            themeFx.centerHueShift = 0;
            themeFx.centerLightShift = 0;
        } else {
            root.setProperty('--text', '#102033');
            root.setProperty('--muted', '#42566f');
            root.setProperty('--placeholder', '#5f7690');
            root.setProperty('--panel', 'rgba(243, 248, 255, 0.62)');
            root.setProperty('--panel-border', 'rgba(17, 34, 52, 0.2)');
            root.setProperty('--input-bg', 'rgba(248, 252, 255, 0.78)');
            root.setProperty('--search-bg', 'transparent');
            root.setProperty('--search-border', 'rgba(65, 90, 118, 0.42)');
            root.setProperty('--link-bg', 'rgba(230, 240, 251, 0.72)');
            root.setProperty('--link-hover', 'rgba(217, 233, 247, 0.9)');
            root.setProperty('--btn-bg', 'rgba(214, 228, 244, 0.92)');
            root.setProperty('--btn-bg-hover', 'rgba(201, 219, 239, 0.98)');
            // Keep light-mode themes readable but never washed-out white.
            root.setProperty('--page-bg', 'radial-gradient(130% 120% at 50% 12%, rgba(42, 64, 88, 0.45), rgba(16, 28, 42, 0.72)), rgba(9, 16, 27, 0.52)');

            themeFx.dustHueShift = -4;
            themeFx.dustLightShift = 7;
            themeFx.centerHueShift = -6;
            themeFx.centerLightShift = 6;
        }
    }

    function initAdaptiveTheme() {
        const mq = window.matchMedia('(prefers-color-scheme: dark)');
        const apply = () => applyAdaptiveTheme(mq.matches);
        apply();

        if (typeof mq.addEventListener === 'function') {
            mq.addEventListener('change', apply);
        } else if (typeof mq.addListener === 'function') {
            mq.addListener(apply);
        }
    }

    function applyChromeTheme(theme) {
        const colors = theme && theme.colors ? theme.colors : {};
        const root = document.documentElement.style;

        const bg = pickThemeColor(colors, ['ntp_background', 'toolbar', 'frame']);
        const tab = pickThemeColor(colors, ['frame', 'toolbar', 'ntp_header']);
        const text = pickThemeColor(colors, ['ntp_text', 'tab_background_text', 'toolbar_text']);

        if (bg) {
            const bgHsl = rgbToHsl(bg.r, bg.g, bg.b);
            // Dark-reader style remap: preserve hue, clamp to dark luminance.
            const topL = clamp(28 + bgHsl.l * 0.08, 20, 36);
            const bottomL = clamp(12 + bgHsl.l * 0.05, 8, 22);
            const baseL = clamp(10 + bgHsl.l * 0.04, 6, 18);
            const sat = clamp(bgHsl.s * 0.45 + 18, 14, 48);
            const uiSat = clamp(sat + 8, 18, 54);

            root.setProperty(
                '--page-bg',
                `radial-gradient(125% 120% at 50% 16%, hsla(${bgHsl.h}, ${sat}%, ${topL}%, 0.46), hsla(${bgHsl.h}, ${sat}%, ${bottomL}%, 0.78)), hsla(${bgHsl.h}, ${sat * 0.8}%, ${baseL}%, 0.6)`
            );
            // Force a controlled dark UI palette that still follows theme hue.
            root.setProperty('--panel', `hsla(${bgHsl.h}, ${uiSat}%, 10%, 0.72)`);
            root.setProperty('--panel-border', `hsla(${bgHsl.h}, ${clamp(uiSat * 0.65, 14, 40)}%, 72%, 0.2)`);
            root.setProperty('--input-bg', `hsla(${bgHsl.h}, ${clamp(uiSat * 0.8, 14, 46)}%, 14%, 0.68)`);
            root.setProperty('--search-bg', 'transparent');
            root.setProperty('--search-border', `hsla(${bgHsl.h}, ${clamp(uiSat * 0.9, 14, 48)}%, 76%, 0.28)`);
            root.setProperty('--link-bg', `hsla(${bgHsl.h}, ${clamp(uiSat * 0.9, 14, 50)}%, 14%, 0.76)`);
            root.setProperty('--link-hover', `hsla(${bgHsl.h}, ${clamp(uiSat, 16, 54)}%, 20%, 0.88)`);
            root.setProperty('--btn-bg', `hsla(${bgHsl.h}, ${clamp(uiSat, 16, 54)}%, 20%, 0.92)`);
            root.setProperty('--btn-bg-hover', `hsla(${bgHsl.h}, ${clamp(uiSat + 6, 18, 58)}%, 25%, 0.96)`);

            themeFx.centerHueShift = bgHsl.h - 206;
            themeFx.centerLightShift = (bgHsl.l - 48) * 0.2;
            themeFx.dustHueShift = bgHsl.h - 8;
            themeFx.dustLightShift = (bgHsl.l - 45) * 0.15;
        }

        const lineSource = tab || bg || text;
        if (lineSource) {
            const hsl = rgbToHsl(lineSource.r, lineSource.g, lineSource.b);
            themeFx.hyperHue = hsl.h;
            themeFx.hyperSat = clamp(hsl.s, 24, 88);
            themeFx.hyperLight = clamp(hsl.l, 34, 78);
        }

        if (text) {
            const textHsl = rgbToHsl(text.r, text.g, text.b);
            // Keep text readable in a dark forced surface regardless of theme brightness.
            root.setProperty('--text', `hsl(${textHsl.h} ${clamp(textHsl.s * 0.7, 8, 48)}% 92%)`);
            root.setProperty('--muted', `hsl(${textHsl.h} ${clamp(textHsl.s * 0.45, 6, 34)}% 74%)`);
            root.setProperty('--placeholder', `hsl(${textHsl.h} ${clamp(textHsl.s * 0.4, 5, 30)}% 68%)`);
        }
    }

    function initChromeThemeSync() {
        if (!globalThis.chrome || !chrome.theme || typeof chrome.theme.getCurrent !== 'function') {
            return;
        }

        const refresh = () => {
            chrome.theme.getCurrent((theme) => {
                if (chrome.runtime && chrome.runtime.lastError) return;
                applyChromeTheme(theme || {});
            });
        };

        refresh();

        if (chrome.theme.onUpdated && typeof chrome.theme.onUpdated.addListener === 'function') {
            chrome.theme.onUpdated.addListener((updateInfo) => {
                if (updateInfo && updateInfo.theme) applyChromeTheme(updateInfo.theme);
                else refresh();
            });
        }
    }

    function resize() {
        dpr = window.devicePixelRatio || 1;
        canvas.width = Math.floor(window.innerWidth * dpr);
        canvas.height = Math.floor(window.innerHeight * dpr);
        canvas.style.width = window.innerWidth + 'px';
        canvas.style.height = window.innerHeight + 'px';
    }

    window.addEventListener('resize', resize);
    resize();
    forceBlackTheme();
    enforceDocumentDarkSurface();

    const baseMoons = [
        { x: 31, y: -20, r: 2.5 },
        { x: -23, y: 22, r: 2.5 },
        { x: -40, y: 23, r: 2.0 },
        { x: 18, y: 30, r: 2.2 },
        { x: -10, y: -28, r: 2.1 },
        { x: 42, y: 8, r: 1.9 },
        { x: -34, y: -14, r: 2.3 }
    ];

    // Build subtle satellite params once so each has unique random speed/phase.
    const moons = baseMoons.map((m, i) => ({
        ...m,
        moveSpeedX: 0.16 + Math.random() * 0.45,
        moveSpeedY: 0.14 + Math.random() * 0.42,
        moveAmpX: 1.2 + Math.random() * 3.4,
        moveAmpY: 1.2 + Math.random() * 3.0,
        pulseSpeed: 0.3 + Math.random() * 0.9,
        pulseAmp: 0.35 + Math.random() * 1.3,
        // Independent blue families per satellite.
        hueCenter: 198 + Math.random() * 30,
        satCenter: 14 + Math.random() * 16,
        lightCenter: 30 + Math.random() * 12,
        colorPulseSpeed: 0.25 + Math.random() * 0.8,
        colorPhase: Math.random() * Math.PI * 2,
        seed: i * 1.3 + Math.random() * 12,
        depth: Math.random() < 0.45 ? 'back' : 'front',
        visSpeed: 0.15 + Math.random() * 0.55,
        visPhase: Math.random() * Math.PI * 2,
        visThreshold: 0.32 + Math.random() * 0.38,
        glowBase: 0.7 + Math.random() * 0.45,
        glowPulseAmp: 0.08 + Math.random() * 0.24,
        glowPulseSpeed: 0.2 + Math.random() * 0.9,
        glowPulsePhase: Math.random() * Math.PI * 2,
        orbitRadius: 4 + Math.random() * 16,
        orbitSpeed: 0.08 + Math.random() * 0.4,
        orbitPhase: Math.random() * Math.PI * 2,
        orbitTilt: Math.random() * Math.PI * 2
    }));

    const dust = Array.from({ length: 120 }, () => ({
        x: Math.random(),
        y: Math.random(),
        size: 0.45 + Math.random() * 1.8,
        speed: 0.3 + Math.random() * 1.2,
        phase: Math.random() * Math.PI * 2,
        twinkleSpeed: 0.2 + Math.random() * 1.1,
        twinklePhase: Math.random() * Math.PI * 2,
        alpha: 0.04 + Math.random() * 0.16,
        depth: 0.35 + Math.random() * 0.9,
        orbitRadius: 2 + Math.random() * 15,
        orbitSpeed: 0.04 + Math.random() * 0.32,
        orbitPhase: Math.random() * Math.PI * 2
    }));

    function hsl(h, s, l, a = 1) {
        return `hsla(${h}, ${s}%, ${l}%, ${a})`;
    }

    function drawHyperbolaBranch(a, b, scale, sign = 1, xLimit = 60, xStep = 1, wiggle = 0, t = 0, rotIndex = 0) {
        let started = false;
        ctx.beginPath();
        for (let x = -xLimit; x <= xLimit; x += xStep) {
            const baseY = sign * b * Math.sqrt(1 + (x * x) / (a * a));
            const wobble = wiggle * (
                Math.sin(t * 0.5 + x * 0.045 + rotIndex * 1.1) * 0.65 +
                Math.cos(t * 0.83 + x * 0.03 + rotIndex * 0.7) * 0.35
            );
            const y = baseY + wobble;
            const px = x * scale;
            const py = y * scale;
            if (!started) {
                ctx.moveTo(px, py);
                started = true;
            } else {
                ctx.lineTo(px, py);
            }
        }
        ctx.stroke();
    }

    function drawHyperbolaSet(t, a, b, scale, centerPulse, quality) {
        const lineBreath = 1 + 0.14 * Math.sin(t * 0.8 + centerPulse * Math.PI);
        const sweep = (
            Math.sin(t * 0.33) * 0.55 +
            Math.sin(t * 0.71 + 1.8) * 0.3 +
            Math.sin(t * 0.14 + 4.1) * 0.15 +
            1
        ) / 2;
        const sweepX = -54 + sweep * 108;
        const coarseStep = quality > 0.88 ? 1 : quality > 0.72 ? 1.2 : 1.6;
        const glowStep = quality > 0.84 ? 1.2 : 1.8;
        const hiStep = quality > 0.82 ? 0.8 : 1.2;
        const drawMovingHighlight = quality > 0.64;

        for (let i = 0; i < 4; i++) {
            ctx.rotate(Math.PI / 2);

            // Soft glow pass.
            ctx.strokeStyle = 'rgba(30, 82, 138, 0.17)';
            ctx.lineWidth = 4.2 * lineBreath;
            drawHyperbolaBranch(a, b, scale, 1, 60, glowStep, 0.22, t, i);
            drawHyperbolaBranch(a, b, scale, -1, 60, glowStep, 0.22, t, i);

            // Crisp core line pass.
            ctx.strokeStyle = 'rgba(68, 133, 196, 0.48)';
            ctx.lineWidth = 1.15 * lineBreath;
            drawHyperbolaBranch(a, b, scale, 1, 60, coarseStep, 0.12, t, i);
            drawHyperbolaBranch(a, b, scale, -1, 60, coarseStep, 0.12, t, i);

            // Traveling highlight pass (small segment along each branch).
            ctx.strokeStyle = 'rgba(130, 190, 242, 0.26)';
            ctx.lineWidth = 2.1 * lineBreath;
            drawHyperbolaBranch(a, b, scale, 1, 9, hiStep, 0.08, t, i);
            drawHyperbolaBranch(a, b, scale, -1, 9, hiStep, 0.08, t, i);

            // Move short highlight segment across x by temporarily translating.
            if (drawMovingHighlight) {
                ctx.save();
                ctx.translate(sweepX * scale, 0);
                drawHyperbolaBranch(a, b, scale, 1, 9, hiStep, 0.08, t, i);
                drawHyperbolaBranch(a, b, scale, -1, 9, hiStep, 0.08, t, i);
                ctx.restore();
            }
        }
    }

    function organismState(t) {
        const curiosity = creature.interest;
        const baseBeat = Math.pow((Math.sin(t * 0.34) + 1) / 2, 2.2);
        const beat = clamp(baseBeat + curiosity * 0.16, 0, 1.22);

        // The lead nucleus behaves like a curious creature: approaches, follows, then drifts off.
        const probeX = creature.x;
        const probeY = creature.y;
        const tailX = creature.x - creature.vx * 1.9;
        const tailY = creature.y - creature.vy * 1.9;

        return {
            beat,
            nuclei: [
                { x: Math.cos(t * 0.19) * 22 + Math.sin(t * 0.07) * 8, y: Math.sin(t * 0.17) * 18 },
                { x: Math.sin(t * 0.13 + 1.8) * 28, y: Math.cos(t * 0.16 + 0.6) * 22 },
                { x: Math.cos(t * 0.11 + 3.2) * 16, y: Math.sin(t * 0.15 + 2.4) * 30 },
                { x: tailX, y: tailY },
                { x: probeX, y: probeY }
            ],
            curiosity
        };
    }

    function flowVector(x, y, t, organism) {
        const r = Math.sqrt(x * x + y * y) + 0.001;
        const ang = Math.atan2(y, x);
        const swirl = 1 + 0.22 * Math.sin(r * 0.12 - t * 0.24);
        const spiralX = (-y / r) * swirl;
        const spiralY = (x / r) * swirl;
        const waveX = 0.42 * Math.cos(ang * 2.4 + t * 0.28) + 0.22 * Math.sin((x + y) * 0.035 - t * 0.31);
        const waveY = 0.42 * Math.sin(ang * 2.1 - t * 0.23) + 0.22 * Math.cos((x - y) * 0.032 + t * 0.29);

        let bioX = 0;
        let bioY = 0;
        organism.nuclei.forEach((n, i) => {
            const dx = n.x - x;
            const dy = n.y - y;
            const d2 = dx * dx + dy * dy + 24;
            const pull = (i === 1 ? -1 : 1) * (42 / d2);
            bioX += dx * pull;
            bioY += dy * pull;
        });

        const beatGain = 0.65 + organism.beat * 0.9 + organism.curiosity * 0.16;
        return {
            x: spiralX + waveX + bioX * beatGain,
            y: spiralY + waveY + bioY * beatGain
        };
    }

    function organismInfluenceAt(x, y, organism) {
        let fx = 0;
        let fy = 0;
        organism.nuclei.forEach((n, i) => {
            const dx = n.x - x;
            const dy = n.y - y;
            const d2 = dx * dx + dy * dy + 30;
            const sign = (i === 1) ? -1 : 1;
            const pull = sign * (55 / d2);
            fx += dx * pull;
            fy += dy * pull;
        });

        const gain = 0.8 + organism.beat * 1.25 + organism.curiosity * 0.14;
        return { x: fx * gain, y: fy * gain };
    }

    function drawDeepFilaments(t, scale, centerPulse, organism, quality) {
        const strands = Math.max(24, Math.floor((64 + organism.beat * 18 + organism.curiosity * 4) * quality));
        const steps = Math.max(42, Math.floor((108 + organism.beat * 24 + organism.curiosity * 8) * quality));
        const stepSize = 0.86 + organism.beat * 0.28 + organism.curiosity * 0.07 + (1 - quality) * 0.24;

        ctx.save();
        ctx.globalCompositeOperation = 'lighter';

        for (let i = 0; i < strands; i++) {
            const ringBias = (i % 2 === 0) ? 1 : 0.62;
            const baseRadius = 12 + (i / strands) * 52 * ringBias;
            const theta = (i / strands) * Math.PI * 2 + t * (0.02 + 0.015 * Math.sin(i * 1.9));
            let x = Math.cos(theta) * baseRadius;
            let y = Math.sin(theta) * baseRadius;

            const hue = 188 + 22 * Math.sin(i * 0.9 + t * 0.1);
            const alpha = 0.05 + 0.07 * ((Math.sin(i * 1.3 + t * 0.2) + 1) / 2);
            const lineW = 0.45 + 0.95 * ((Math.cos(i * 0.7 + t * 0.3) + 1) / 2);
            const glowBoost = 0.72 + centerPulse * 0.42 + organism.beat * 0.25 + organism.curiosity * 0.08;

            ctx.beginPath();
            ctx.moveTo(x * scale, y * scale);

            for (let s = 0; s < steps; s++) {
                const v = flowVector(x, y, t + i * 0.04, organism);
                const mag = Math.hypot(v.x, v.y) + 0.0001;
                x += (v.x / mag) * stepSize;
                y += (v.y / mag) * stepSize;
                ctx.lineTo(x * scale, y * scale);
            }

            ctx.strokeStyle = `hsla(${hue}, 58%, 60%, ${alpha * glowBoost})`;
            ctx.lineWidth = lineW;
            ctx.stroke();
        }

        ctx.globalCompositeOperation = 'source-over';
        ctx.restore();
    }

    function smoothstep(edge0, edge1, x) {
        const t = Math.max(0, Math.min(1, (x - edge0) / (edge1 - edge0)));
        return t * t * (3 - 2 * t);
    }

    function drawDust(t, width, height, cameraX, cameraY, swirl, quality) {
        const stride = quality > 0.86 ? 1 : quality > 0.72 ? 2 : 3;
        for (let i = 0; i < dust.length; i += stride) {
            const p = dust[i];
            const driftX = (t * p.speed * 6 + Math.sin(t * 0.6 + p.phase) * 12) * p.depth;
            const driftY = (Math.cos(t * 0.45 + p.phase * 0.8) * 7) * p.depth;
            const orbitX = Math.cos(t * p.orbitSpeed + p.orbitPhase) * p.orbitRadius;
            const orbitY = Math.sin(t * p.orbitSpeed * 1.25 + p.orbitPhase) * p.orbitRadius * 0.7;

            let x = (p.x * width + driftX + orbitX - cameraX * p.depth * 0.9 + swirl.x * p.depth * 0.35) % width;
            let y = (p.y * height + driftY + orbitY - cameraY * p.depth * 0.9 + swirl.y * p.depth * 0.35) % height;
            if (x < 0) x += width;
            if (y < 0) y += height;

            const twinkle = 0.4 + 0.6 * ((Math.sin(t * p.twinkleSpeed + p.twinklePhase) + 1) / 2);
            const a = p.alpha * twinkle;
            const hue = 8 + Math.sin(t * 0.15 + p.phase) * 8 + themeFx.dustHueShift;
            const sat = 14 + p.depth * 10;
            const light = 41 + p.depth * 12 + themeFx.dustLightShift;
            const radius = p.size * (0.85 + 0.35 * twinkle);

            ctx.fillStyle = hsl(hue, sat, light, a);
            ctx.beginPath();
            ctx.arc(x, y, radius, 0, Math.PI * 2);
            ctx.fill();
        }
    }

    function drawMoon(m, t, cx, cy, scale, alphaScale, swirl, organism) {
        const driftX = Math.sin(t * m.moveSpeedX + m.seed) * m.moveAmpX;
        const driftY = Math.cos(t * m.moveSpeedY + m.seed * 0.9) * m.moveAmpY;

        // A second tiny jitter keeps movement less uniform.
        const jitterX = Math.sin(t * (m.moveSpeedX * 2.3) + m.seed * 3.1) * 0.8;
        const jitterY = Math.cos(t * (m.moveSpeedY * 2.0) + m.seed * 2.4) * 0.8;

        const growth = Math.sin(t * m.pulseSpeed + m.seed) * m.pulseAmp;
        const radius = (m.r + growth) * scale;

        const colorPulse = Math.sin(t * m.colorPulseSpeed + m.colorPhase);
        const hue = m.hueCenter + colorPulse * 8;
        const sat = m.satCenter + colorPulse * 4;
        const light = m.lightCenter + colorPulse * 5;

        // Layered wave makes appear/disappear feel irregular instead of robotic.
        const visWaveA = Math.sin(t * m.visSpeed + m.visPhase);
        const visWaveB = Math.sin(t * (m.visSpeed * 2.1) + m.visPhase * 1.7);
        const visMix = (visWaveA + visWaveB * 0.65 + 1.65) / 3.3;
        const visibility = smoothstep(m.visThreshold - 0.12, m.visThreshold + 0.12, visMix);
        const alpha = (0.14 + visibility * 0.86) * alphaScale;
        const glowPulse = Math.sin(t * m.glowPulseSpeed + m.glowPulsePhase) * m.glowPulseAmp;
        const glowIntensity = Math.max(0.35, m.glowBase + glowPulse);
        const orbitTheta = t * m.orbitSpeed + m.orbitPhase;
        const orbitX = Math.cos(orbitTheta) * m.orbitRadius;
        const orbitY = Math.sin(orbitTheta + m.orbitTilt) * m.orbitRadius * 0.66;
        const logicalX = m.x + driftX + jitterX + orbitX;
        const logicalY = m.y + driftY + jitterY + orbitY;
        const bio = organismInfluenceAt(logicalX, logicalY, organism);

        const px = cx + (logicalX + swirl.x * 0.15 + bio.x) * scale;
        const py = cy + (logicalY + swirl.y * 0.15 + bio.y) * scale;

        const innerRadius = Math.max(1.5, radius);
        const glowRadius = innerRadius + 7;

        // Satellite glow/fade treatment, matching the center orb style.
        const liveGlow = glowIntensity * (0.82 + organism.beat * 0.35);
        const glow = ctx.createRadialGradient(px, py, 0, px, py, glowRadius);
        glow.addColorStop(0, hsl(hue, sat + 4, Math.min(60, light + 6), 0.2 * alpha * liveGlow));
        glow.addColorStop(0.45, hsl(hue, sat, light, 0.1 * alpha * liveGlow));
        glow.addColorStop(1, hsl(hue, sat, light, 0));
        ctx.fillStyle = glow;
        ctx.fillRect(px - glowRadius, py - glowRadius, glowRadius * 2, glowRadius * 2);

        const core = ctx.createRadialGradient(px, py, 0, px, py, innerRadius);
        core.addColorStop(0, hsl(hue, sat + 5, Math.min(62, light + 8), 0.72 * alpha * liveGlow));
        core.addColorStop(0.6, hsl(hue, sat, light, 0.52 * alpha * liveGlow));
        core.addColorStop(1, hsl(hue, Math.max(8, sat - 8), Math.max(16, light - 10), 0.06 * alpha * liveGlow));
        ctx.fillStyle = core;
        ctx.beginPath();
        ctx.arc(px, py, innerRadius, 0, Math.PI * 2);
        ctx.fill();
    }

    function draw(nowMs = 0) {
        const frameNow = nowMs || performance.now();
        let dt = 1 / 60;
        if (perf.lastFrameMs > 0) {
            const frameDtMs = frameNow - perf.lastFrameMs;
            if (frameDtMs > 0) {
                dt = clamp(frameDtMs / 1000, 1 / 120, 0.06);
                const fps = 1000 / frameDtMs;
                if (fps < 49) perf.quality = clamp(perf.quality - 0.03, 0.52, 1);
                else if (fps > 57) perf.quality = clamp(perf.quality + 0.015, 0.52, 1);
            }
        }
        perf.lastFrameMs = frameNow;
        interaction.typingTarget = Math.max(0, interaction.typingTarget * 0.92 - 0.002);
        interaction.typing += (interaction.typingTarget - interaction.typing) * 0.18;
        interaction.queryHashSmooth += (interaction.queryHashTarget - interaction.queryHashSmooth) * 0.08;

        const t = frameNow * 0.001;
        const quality = perf.quality;
        const width = canvas.width / dpr;
        const height = canvas.height / dpr;
        const cx = width / 2;
        const cy = height / 2;
        const scale = Math.min(width, height) / 80;
        updateCreature(dt, t, width, height, scale, frameNow);
        const cameraX = (
            Math.sin(t * 0.09) * 2.1 +
            Math.cos(t * 0.18 + 0.7) * 1.6 +
            Math.sin(t * 0.041 + 2.2) * 1.7
        );
        const cameraY = (
            Math.cos(t * 0.075) * 1.8 +
            Math.sin(t * 0.16 + 1.1) * 1.3 +
            Math.cos(t * 0.052 + 0.5) * 1.5
        );
        const swirl = {
            x: Math.cos(t * 0.23) * 5 + Math.sin(t * 0.11 + 2.8) * 4,
            y: Math.sin(t * 0.21 + 0.9) * 5 + Math.cos(t * 0.12) * 4
        };
        const sceneCx = cx + cameraX;
        const sceneCy = cy + cameraY;
        const organism = organismState(t);
        const pulse = (Math.sin(t * 0.45) + 1) / 2;

        ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
        ctx.fillStyle = backgroundColorRgba;
        ctx.fillRect(0, 0, width, height);
        drawDust(t, width, height, cameraX, cameraY, swirl, quality);

        ctx.save();
        ctx.translate(sceneCx, sceneCy);
        drawDeepFilaments(t, scale, pulse, organism, quality);
        ctx.restore();

        moons.forEach(m => {
            if (m.depth === 'back') {
                drawMoon(m, t, sceneCx, sceneCy, scale, 0.55, swirl, organism);
            }
        });

        const a = 15 + Math.sin(t * 0.5) * 10;
        const b = 10 + Math.cos(t * 0.7) * 5;

        ctx.save();
        ctx.translate(sceneCx, sceneCy);
        drawHyperbolaSet(t, a, b, scale, pulse, quality);
        ctx.restore();

        moons.forEach(m => {
            if (m.depth === 'front') {
                drawMoon(m, t, sceneCx, sceneCy, scale, 0.95, swirl, organism);
            }
        });

        const centerBio = organismInfluenceAt(0, 0, organism);
        const orbX = sceneCx + centerBio.x * scale * 0.55;
        const orbY = sceneCy + centerBio.y * scale * 0.55;
        const glowRadius = (13 + pulse * 5 + organism.beat * 3.5) * scale;
        const centerHue = 206 + Math.sin(t * 0.22) * 7 + organism.beat * 4 + themeFx.centerHueShift;
        const gradient = ctx.createRadialGradient(orbX, orbY, 0, orbX, orbY, glowRadius);
        gradient.addColorStop(0, hsl(centerHue, 55, 41 + pulse * 8 + organism.beat * 4 + themeFx.centerLightShift, 0.8));
        gradient.addColorStop(0.5, hsl(centerHue + 4, 48, 28 + pulse * 6 + organism.beat * 3 + themeFx.centerLightShift, 0.32));
        gradient.addColorStop(1, 'transparent');
        ctx.fillStyle = gradient;
        ctx.fillRect(0, 0, width, height);

        requestAnimationFrame(draw);
    }

    draw();

    // New Tab UI behavior + settings/bookmarks/shortcuts controls.
    (function initDashboardUI() {
        const clockEl = document.getElementById('clock');
        const inputEl = document.getElementById('q');
        const settingsToggleEl = document.getElementById('settingsToggle');
        const settingsPanelEl = document.getElementById('settingsPanel');
        const showShortcutsEl = document.getElementById('showShortcuts');
        const showBookmarksEl = document.getElementById('showBookmarks');
        const bgColorEl = document.getElementById('bgColor');
        const shortcutsSectionEl = document.getElementById('shortcutsSection');
        const bookmarksBarEl = document.getElementById('bookmarksBar');
        const bookmarksBarInnerEl = document.getElementById('bookmarksBarInner');
        const shortcutsGridEl = document.getElementById('shortcutsGrid');

        const markPointer = (x, y) => {
            interaction.pointerX = x;
            interaction.pointerY = y;
            interaction.pointerActive = true;
            interaction.lastPointerMs = performance.now();
            interaction.signalX = x;
            interaction.signalY = y;
        };

        const setVisibility = (el, visible) => {
            if (!el) return;
            el.classList.toggle('hidden', !visible);
        };

        const clearGrid = (el) => {
            if (el) el.textContent = '';
        };

        const renderShortcuts = () => {
            clearGrid(shortcutsGridEl);
            if (!shortcutsGridEl || !userSettings.showShortcuts) return;
            if (!globalThis.chrome || !chrome.topSites || typeof chrome.topSites.get !== 'function') return;

            chrome.topSites.get((sites) => {
                if (chrome.runtime && chrome.runtime.lastError) return;
                const items = (sites || [])
                    .filter((s) => s && typeof s.url === 'string' && /^https?:/i.test(s.url))
                    .slice(0, 8);

                items.forEach((site) => {
                    const title = (site.title || formatHost(site.url) || 'Shortcut').trim();
                    shortcutsGridEl.appendChild(createLinkCard({
                        title,
                        subtitle: formatHost(site.url),
                        url: site.url
                    }));
                });
            });
        };

        const renderBookmarks = () => {
            clearGrid(bookmarksBarInnerEl);
            if (!bookmarksBarInnerEl || !userSettings.showBookmarks) return;
            if (!globalThis.chrome || !chrome.bookmarks || typeof chrome.bookmarks.getTree !== 'function') return;

            chrome.bookmarks.getTree((tree) => {
                if (chrome.runtime && chrome.runtime.lastError) return;

                const root = Array.isArray(tree) ? tree[0] : null;
                const top = root && Array.isArray(root.children) ? root.children : [];
                const barNode = top.find((n) =>
                    typeof n.title === 'string' &&
                    (n.title.toLowerCase().includes('bookmark') && n.title.toLowerCase().includes('bar'))
                ) || top[0] || root;

                const found = [];
                const walk = (node) => {
                    if (!node || found.length >= 12) return;
                    if (node.url && /^https?:/i.test(node.url)) {
                        found.push({
                            title: (node.title || formatHost(node.url) || 'Bookmark').trim(),
                            subtitle: formatHost(node.url),
                            url: node.url
                        });
                        return;
                    }
                    if (Array.isArray(node.children)) {
                        node.children.forEach((child) => walk(child));
                    }
                };

                walk(barNode);
                found.forEach((b) => bookmarksBarInnerEl.appendChild(createBookmarkChip(b)));
            });
        };

        const applySettingsToUI = () => {
            if (showShortcutsEl) showShortcutsEl.checked = !!userSettings.showShortcuts;
            if (showBookmarksEl) showBookmarksEl.checked = !!userSettings.showBookmarks;
            if (bgColorEl) bgColorEl.value = normalizeHexColor(userSettings.backgroundColor);
            setVisibility(shortcutsSectionEl, !!userSettings.showShortcuts);
            setVisibility(bookmarksBarEl, !!userSettings.showBookmarks);
        };

        const refreshLinks = () => {
            applySettingsToUI();
            renderShortcuts();
            renderBookmarks();
        };

        window.addEventListener('pointermove', (e) => {
            markPointer(e.clientX, e.clientY);
        }, { passive: true });

        window.addEventListener('pointerdown', (e) => {
            markPointer(e.clientX, e.clientY);
            interaction.typingTarget = clamp(interaction.typingTarget + 0.04, 0, 0.9);
        }, { passive: true });

        document.addEventListener('mouseleave', () => {
            interaction.pointerActive = false;
        });

        window.addEventListener('blur', () => {
            interaction.pointerActive = false;
            if (settingsPanelEl) {
                settingsPanelEl.classList.remove('open');
                settingsPanelEl.setAttribute('aria-hidden', 'true');
            }
        });

        if (settingsToggleEl && settingsPanelEl) {
            settingsToggleEl.addEventListener('click', () => {
                const next = !settingsPanelEl.classList.contains('open');
                settingsPanelEl.classList.toggle('open', next);
                settingsPanelEl.setAttribute('aria-hidden', String(!next));
            });
        }

        if (showShortcutsEl) {
            showShortcutsEl.addEventListener('change', () => {
                userSettings.showShortcuts = !!showShortcutsEl.checked;
                saveSettings({ showShortcuts: userSettings.showShortcuts });
                refreshLinks();
            });
        }

        if (showBookmarksEl) {
            showBookmarksEl.addEventListener('change', () => {
                userSettings.showBookmarks = !!showBookmarksEl.checked;
                saveSettings({ showBookmarks: userSettings.showBookmarks });
                refreshLinks();
            });
        }

        if (bgColorEl) {
            bgColorEl.addEventListener('input', () => {
                const color = normalizeHexColor(bgColorEl.value);
                setBackgroundColor(color);
            });
            bgColorEl.addEventListener('change', () => {
                const color = normalizeHexColor(bgColorEl.value);
                setBackgroundColor(color);
                saveSettings({ backgroundColor: color });
            });
        }

        if (clockEl) {
            const updateClock = () => {
                const now = new Date();
                clockEl.textContent = now.toLocaleTimeString([], {
                    hour: 'numeric',
                    minute: '2-digit'
                });
            };
            updateClock();
            setInterval(updateClock, 1000);
        }

        if (inputEl) {
            const updateInputAnchor = () => {
                const rect = inputEl.getBoundingClientRect();
                if (!rect.width || !rect.height) return;
                interaction.signalX = rect.left + rect.width * 0.5;
                interaction.signalY = rect.top + rect.height * 0.5;
            };

            updateInputAnchor();
            window.addEventListener('resize', updateInputAnchor);

            window.setTimeout(() => {
                inputEl.focus();
                updateInputAnchor();
            }, 120);

            const onInputChange = () => {
                interaction.query = inputEl.value || '';
                interaction.queryHashTarget = hashString(interaction.query);
                interaction.typingTarget = clamp(interaction.typingTarget + 0.09, 0, 0.9);
                interaction.lastTypeMs = performance.now();
                updateInputAnchor();
            };

            inputEl.addEventListener('focus', () => {
                interaction.focused = true;
                interaction.typingTarget = clamp(interaction.typingTarget + 0.06, 0, 0.9);
                interaction.lastTypeMs = performance.now();
            });

            inputEl.addEventListener('blur', () => {
                interaction.focused = false;
            });

            inputEl.addEventListener('input', onInputChange);
            inputEl.addEventListener('keydown', (e) => {
                if (e.repeat) return;
                interaction.typingTarget = clamp(interaction.typingTarget + 0.045, 0, 0.9);
                interaction.lastTypeMs = performance.now();
            });
            onInputChange();
        }

        loadSettings().then((loaded) => {
            userSettings = {
                showShortcuts: !!loaded.showShortcuts,
                showBookmarks: !!loaded.showBookmarks,
                backgroundColor: normalizeHexColor(loaded.backgroundColor)
            };
            setBackgroundColor(userSettings.backgroundColor);
            refreshLinks();
        });
    })();
