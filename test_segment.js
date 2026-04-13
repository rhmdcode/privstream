const axios = require('axios');

const gtvHeaders = {
  "Referer": "https://visionplus.id/",
  "Origin": "https://visionplus.id",
  "User-Agent": "Mozilla/5.0 (Windows NT 10.0; Win64; x64; rv:138.0) Gecko/20100101 Firefox/138.0"
};

// Assuming segment_1.m4s exists or just a generic segment from the proxy
const segmentUrl = 'https://d2tjypxxy769fn.cloudfront.net/out/v1/b8b9b1d5f80f45649b4a3619291551ab/index.mpd';
const encodedUrl = encodeURIComponent(segmentUrl);
const encodedHeaders = Buffer.from(JSON.stringify(gtvHeaders)).toString('base64');
const proxyUrl = `http://localhost:3000/proxy?url=${encodedUrl}&h=${encodedHeaders}`;

axios.get(proxyUrl)
  .then(res => {
    console.log('Proxy Status:', res.status);
    console.log('Proxy Data Length:', res.data.length);
  })
  .catch(err => {
    console.error('Proxy Error:', err.message);
    if(err.response) {
      console.log('Err Status:', err.response.status);
    }
  });
