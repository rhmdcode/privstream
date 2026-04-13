const express = require('express');
const cors = require('cors');
const axios = require('axios');
const path = require('path');

const app = express();
const PORT = process.env.PORT || 3000;

app.use(cors());
app.use(express.static(path.join(__dirname, 'public'), {
    setHeaders: (res, path) => {
        res.setHeader('Cache-Control', 'no-store, no-cache, must-revalidate, proxy-revalidate');
    }
}));

app.all('/proxy', async (req, res) => {
    try {
        const targetUrl = req.query.url;
        if (!targetUrl) {
            return res.status(400).send('Missing "url" parameter');
        }

        // Parse custom headers from base64 'h' param
        let customHeaders = {};
        if (req.query.h) {
            try {
                const decodedText = Buffer.from(req.query.h, 'base64').toString('utf-8');
                customHeaders = JSON.parse(decodedText);
            } catch (e) {
                console.error('Failed to parse custom headers:', e.message);
            }
        }

        // Build upstream headers from ONLY custom headers — don't leak browser request headers
        // (forwarding client 'origin', 'referer', 'sec-*' headers causes upstream CDN to reject)
        const headers = { ...customHeaders };

        // Forward Range header from client if present (needed for segment seeking)
        if (req.headers.range) {
            headers['Range'] = req.headers.range;
        }

        // Forward Accept header
        if (req.headers.accept) {
            headers['Accept'] = req.headers.accept;
        }

        // Set a default User-Agent if none was provided in custom headers
        if (!headers['User-Agent'] && !headers['user-agent']) {
            headers['User-Agent'] = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64; rv:138.0) Gecko/20100101 Firefox/138.0';
        }

        const axiosConfig = {
            method: req.method,
            url: targetUrl,
            headers: headers,
            responseType: 'stream',
            decompress: false,          // CRITICAL: Don't decompress — pass raw bytes through
            validateStatus: () => true,  // Accept any status code
            maxRedirects: 10,            // Follow redirects automatically (CDN streams redirect often)
            timeout: 30000,
        };

        if (req.method !== 'GET' && req.method !== 'HEAD') {
            axiosConfig.data = req;
        }

        const response = await axios(axiosConfig);

        // Headers to skip (hop-by-hop only — preserve content-encoding/content-length for binary)
        const hopByHop = new Set([
            'transfer-encoding', 'connection', 'keep-alive',
            'proxy-authenticate', 'proxy-authorization', 'te',
            'trailer', 'upgrade'
        ]);

        // Forward all response headers except hop-by-hop
        Object.entries(response.headers).forEach(([key, value]) => {
            const lowerKey = key.toLowerCase();
            if (hopByHop.has(lowerKey)) return;

            // Force permissive CORS
            if (lowerKey === 'access-control-allow-origin') {
                res.setHeader(key, '*');
            } else {
                res.setHeader(key, value);
            }
        });

        // Add extra CORS headers for streaming
        res.setHeader('Access-Control-Allow-Origin', '*');
        res.setHeader('Access-Control-Allow-Headers', '*');
        res.setHeader('Access-Control-Allow-Methods', 'GET, POST, OPTIONS, HEAD');
        res.setHeader('Access-Control-Expose-Headers', '*');

        res.status(response.status);
        response.data.pipe(res);

    } catch (error) {
        console.error('Proxy Error:', error.message);
        res.status(502).send(`Proxy Error: ${error.message}`);
    }
});

// Handle CORS preflight
app.options('/proxy', (req, res) => {
    res.setHeader('Access-Control-Allow-Origin', '*');
    res.setHeader('Access-Control-Allow-Headers', '*');
    res.setHeader('Access-Control-Allow-Methods', 'GET, POST, OPTIONS, HEAD');
    res.setHeader('Access-Control-Max-Age', '86400');
    res.status(204).end();
});

app.listen(PORT, () => {
    console.log(`Server is running on http://localhost:${PORT}`);
});
