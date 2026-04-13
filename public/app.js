const API_BASE = 'https://encr-gold.vercel.app';
let currentChannels = [];
let currentHeaders = {};
let player = null;
let shakaUi = null;

// UI Elements
const grid = document.getElementById('channels-grid');
const loader = document.getElementById('loader');
const filterBtns = document.querySelectorAll('.filter-btn');
const modal = document.getElementById('player-modal');
const closeModal = document.getElementById('close-modal');
const video = document.getElementById('video-element');
const modalTitle = document.getElementById('modal-title');

// Base64URL to Hex converter for ClearKey
function base64UrlToHex(base64url) {
    const padding = '='.repeat((4 - base64url.length % 4) % 4);
    const base64 = (base64url + padding).replace(/\-/g, '+').replace(/_/g, '/');
    const rawData = atob(base64);
    let hex = '';
    for (let i = 0; i < rawData.length; i++) {
        hex += rawData.charCodeAt(i).toString(16).padStart(2, '0');
    }
    return hex;
}

// Build proxy URL helper
function buildProxyUrl(originalUrl, headers) {
    const proxyUrl = location.origin + '/proxy';
    const encodedUrl = encodeURIComponent(originalUrl);
    const encodedHeaders = btoa(unescape(encodeURIComponent(JSON.stringify(headers))));
    return `${proxyUrl}?url=${encodedUrl}&h=${encodedHeaders}`;
}

// Initialize Shaka Player
async function initPlayer() {
    shaka.polyfill.installAll();
    if (!shaka.Player.isBrowserSupported()) {
        console.error('Browser not supported for Shaka Player');
        alert('Your browser does not support Shaka Player!');
        return;
    }

    // Create player and attach to video
    player = new shaka.Player();
    await player.attach(video);

    // Setup Shaka UI overlay manually
    const uiContainer = document.getElementById('video-container');
    shakaUi = new shaka.ui.Overlay(player, uiContainer, video);

    // Configure UI — no seek bar, no time display (live only)
    shakaUi.configure({
        addSeekBar: false,
        controlPanelElements: ['play_pause', 'spacer', 'mute', 'volume', 'fullscreen', 'overflow_menu'],
        overflowMenuButtons: ['quality'],
        addBigPlayButton: true,
    });

    // Optimize for LIVE streaming
    player.configure({
        streaming: {
            bufferingGoal: 15,
            rebufferingGoal: 2,
            bufferBehind: 10,
            retryParameters: {
                maxAttempts: 5,
                baseDelay: 500,
                backoffFactor: 1.5,
                fuzzFactor: 0.5,
                timeout: 20000,
            },
            lowLatencyMode: true,
            autoLowLatencyMode: true,
        },
        manifest: {
            retryParameters: {
                maxAttempts: 5,
                baseDelay: 500,
                backoffFactor: 1.5,
                fuzzFactor: 0.5,
                timeout: 20000,
            },
            dash: {
                autoCorrectDrift: true,
            },
        },
        abr: {
            enabled: true,
            defaultBandwidthEstimate: 1500000,
            switchInterval: 4,
            bandwidthUpgradeTarget: 0.85,
            bandwidthDowngradeTarget: 0.95,
        }
    });

    // Request Filter — proxy all requests
    player.getNetworkingEngine().registerRequestFilter((type, request) => {
        const proxyBase = location.origin + '/proxy';
        for (let i = 0; i < request.uris.length; i++) {
            const uri = request.uris[i];
            if (uri.startsWith(proxyBase) || uri.startsWith('data:')) continue;
            request.uris[i] = buildProxyUrl(uri, currentHeaders);
        }
    });

    // Response Filter — restore original URI for base URL resolution
    player.getNetworkingEngine().registerResponseFilter((type, response) => {
        try {
            if (response.uri) {
                const urlObj = new URL(response.uri);
                if (urlObj.pathname.includes('/proxy') && urlObj.searchParams.has('url')) {
                    response.uri = decodeURIComponent(urlObj.searchParams.get('url'));
                }
            }
        } catch (e) {}
    });

    player.addEventListener('error', (event) => {
        console.error('Shaka Error Code:', event.detail.code, 'Data:', event.detail.data);
    });
}

// Fetch channels
async function fetchChannels(source) {
    try {
        grid.innerHTML = '';
        grid.classList.add('hidden');
        loader.classList.remove('hidden');

        const response = await fetch(`${API_BASE}/${source}`);
        const data = await response.json();

        currentChannels = Array.isArray(data) ? data : (data.info || []);
        renderChannels();
    } catch (e) {
        console.error('Failed to fetch channels:', e);
        loader.innerHTML = '<p>Failed to load channels. Try again later.</p>';
    }
}

function renderChannels() {
    loader.classList.add('hidden');
    grid.classList.remove('hidden');

    currentChannels.forEach(channel => {
        const card = document.createElement('div');
        card.className = 'card';
        card.innerHTML = `
            <div class="card-img-container">
                <img class="card-img" src="${channel.image || 'https://via.placeholder.com/300x160?text=No+Image'}" alt="${channel.name}" onerror="this.src='https://via.placeholder.com/300x160?text=StreamHub'">
                ${channel.is_live === 't' ? '<span class="live-badge">LIVE</span>' : ''}
            </div>
            <div class="card-content">
                <h3 class="card-title">${channel.name}</h3>
                <p class="card-tagline">${channel.tagline || channel.namespace || ''}</p>
            </div>
        `;

        card.addEventListener('click', () => playChannel(channel));
        grid.appendChild(card);
    });
}

async function playChannel(channel) {
    modalTitle.textContent = channel.name;
    modal.classList.remove('hidden');

    // Parse custom headers
    currentHeaders = {};
    if (channel.header_iptv) {
        try {
            currentHeaders = JSON.parse(channel.header_iptv);
        } catch (e) { console.warn('Failed to parse header_iptv'); }
    }

    // Configure DRM
    const drmConfig = {};

    const normalizeB64 = (str) => {
        let b = str.trim().replace(/\-/g, '+').replace(/_/g, '/');
        return b + '='.repeat((4 - b.length % 4) % 4);
    };

    if (channel.url_license && channel.url_license !== '') {
        try {
            if (channel.url_license.startsWith('ey')) {
                const decoded = atob(normalizeB64(channel.url_license));
                const json = JSON.parse(decoded);
                if (json.keys) {
                    const clearKeys = {};
                    json.keys.forEach(k => {
                        clearKeys[base64UrlToHex(k.kid)] = base64UrlToHex(k.k);
                    });
                    drmConfig.clearKeys = clearKeys;
                    console.log('ClearKey DRM configured:', clearKeys);
                }
            } else if (channel.url_license.startsWith('http')) {
                const proxiedLicenseUrl = buildProxyUrl(channel.url_license, currentHeaders);
                drmConfig.servers = {
                    'com.widevine.alpha': proxiedLicenseUrl,
                    'com.microsoft.playready': proxiedLicenseUrl
                };
                if (channel.header_license) {
                    try {
                        const licHeaders = JSON.parse(channel.header_license);
                        drmConfig.advanced = {
                            'com.widevine.alpha': { serverHeaders: licHeaders }
                        };
                    } catch (e) {}
                }
            }
        } catch (e) {
            console.warn('DRM parsing error:', e);
        }
    }

    // Reset DRM, then set new
    player.configure({ drm: { clearKeys: {}, servers: {}, advanced: {} } });
    player.configure({ drm: drmConfig });

    const streamUrl = channel.hls || channel.url;
    if (!streamUrl) {
        alert('No stream URL found for this channel.');
        return;
    }

    try {
        console.log('Loading stream:', streamUrl);
        await player.load(streamUrl);
        console.log('Stream loaded successfully');

        // Jump to live edge after loading
        if (player.isLive()) {
            video.currentTime = player.seekRange().end;
        }
    } catch (e) {
        console.error('Stream error code:', e.code, 'data:', e.data);
        alert('Failed to load stream. Error: ' + (e.code || e.message));
    }
}

// Event Listeners
filterBtns.forEach(btn => {
    btn.addEventListener('click', (e) => {
        filterBtns.forEach(b => b.classList.remove('active'));
        e.target.classList.add('active');
        fetchChannels(e.target.dataset.source);
    });
});

closeModal.addEventListener('click', async () => {
    modal.classList.add('hidden');
    video.pause();
    if (player) {
        await player.unload();
    }
});

// Start
document.addEventListener('DOMContentLoaded', () => {
    initPlayer().then(() => {
        fetchChannels('ev');
    });
});
