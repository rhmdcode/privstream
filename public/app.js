const API_BASE = 'https://encr-gold.vercel.app';
let currentChannels = [];
let currentHeaders = {};
let player = null;
let shakaUi = null;
let isNativeHlsMode = false;

// UI Elements
const grid = document.getElementById('channels-grid');
const loader = document.getElementById('loader');
const filterBtns = document.querySelectorAll('.filter-btn');
const modal = document.getElementById('player-modal');
const closeModal = document.getElementById('close-modal');
const video = document.getElementById('video-element');
const modalTitle = document.getElementById('modal-title');

// Detect Safari/iOS
function isSafari() {
    const ua = navigator.userAgent;
    return /Safari/.test(ua) && !/Chrome/.test(ua) && !/CriOS/.test(ua);
}

function isIOS() {
    return /iPad|iPhone|iPod/.test(navigator.userAgent) ||
        (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
}

function supportsMediaSource() {
    return typeof MediaSource !== 'undefined' || typeof ManagedMediaSource !== 'undefined';
}

function supportsNativeHls() {
    const testVideo = document.createElement('video');
    return testVideo.canPlayType('application/vnd.apple.mpegurl') !== '' ||
           testVideo.canPlayType('application/x-mpegURL') !== '';
}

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

    const hasMSE = supportsMediaSource();
    const hasNativeHls = supportsNativeHls();
    const safari = isSafari();
    const ios = isIOS();

    console.log('Browser detection:', { safari, ios, hasMSE, hasNativeHls });

    // If no MSE and no native HLS — nothing we can do
    if (!hasMSE && !hasNativeHls) {
        alert('Your browser does not support video playback!');
        return;
    }

    // iOS without MSE (< iOS 17) — use native HLS mode
    if (!hasMSE && hasNativeHls) {
        console.log('Using native HLS mode (no MSE support)');
        isNativeHlsMode = true;
        return;
    }

    // MSE available — use Shaka Player
    if (!shaka.Player.isBrowserSupported()) {
        // Fallback to native HLS if Shaka doesn't support this browser
        if (hasNativeHls) {
            console.log('Shaka not supported, falling back to native HLS');
            isNativeHlsMode = true;
            return;
        }
        alert('Your browser does not support Shaka Player!');
        return;
    }

    // Create player and attach to video
    player = new shaka.Player();
    await player.attach(video);

    // Setup Shaka UI overlay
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
            // Safari: prefer native HLS when available for better compatibility
            preferNativeHls: safari || ios,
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

// ============ Native HLS Playback (Safari/iOS fallback) ============

function playNativeHls(streamUrl, headers) {
    // For native HLS, we proxy the m3u8 URL through our server
    // The browser handles HLS natively
    const proxiedUrl = buildProxyUrl(streamUrl, headers);
    
    video.src = proxiedUrl;
    video.load();
    
    // Auto-play with user gesture handling for iOS
    const playPromise = video.play();
    if (playPromise !== undefined) {
        playPromise.catch(err => {
            console.warn('Autoplay blocked, user interaction needed:', err.message);
            // Show play button overlay for user to tap
            video.controls = true;
        });
    }

    // Error handling for native playback
    video.onerror = () => {
        const err = video.error;
        console.error('Native video error:', err ? err.code + ' - ' + err.message : 'unknown');
        alert('Failed to play stream natively. Error: ' + (err ? err.message : 'unknown'));
    };
}

// Convert DASH URL to HLS URL (some CDNs support both)
function dashToHls(url) {
    if (url.includes('.mpd')) {
        return url.replace('.mpd', '.m3u8').replace('/dash/', '/hls/');
    }
    return url;
}

// ============ Channel Logic ============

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

    // Get stream URL — prefer HLS for Safari/iOS compatibility
    let streamUrl = channel.hls || channel.url;
    if (!streamUrl) {
        alert('No stream URL found for this channel.');
        return;
    }

    // ========= Native HLS mode (Safari/iOS without MSE) =========
    if (isNativeHlsMode) {
        console.log('Playing via native HLS:', streamUrl);
        
        // If URL is DASH, try converting to HLS
        if (streamUrl.includes('.mpd')) {
            streamUrl = dashToHls(streamUrl);
            console.log('Converted DASH to HLS:', streamUrl);
        }

        // Add native video controls on iOS (since we don't have Shaka UI)
        video.controls = true;
        
        playNativeHls(streamUrl, currentHeaders);
        return;
    }

    // ========= Shaka Player mode (Chrome, Firefox, Safari 17+, etc.) =========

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

    // On Safari with Shaka, prefer HLS URL if available
    if ((isSafari() || isIOS()) && streamUrl.includes('.mpd')) {
        const hlsUrl = dashToHls(streamUrl);
        // Test if HLS version exists by trying it first
        console.log('Safari detected, trying HLS first:', hlsUrl);
        try {
            await player.load(hlsUrl);
            console.log('HLS stream loaded on Safari');
            if (player.isLive()) {
                video.currentTime = player.seekRange().end;
            }
            return;
        } catch (e) {
            console.log('HLS not available, falling back to DASH');
        }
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

    if (isNativeHlsMode) {
        video.removeAttribute('src');
        video.load();
    } else if (player) {
        await player.unload();
    }
});

// Start
document.addEventListener('DOMContentLoaded', () => {
    initPlayer().then(() => {
        fetchChannels('ev');
    });
});
