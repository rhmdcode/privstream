const axios = require('axios');

const url = 'https://d2tjypxxy769fn.cloudfront.net/out/v1/b8b9b1d5f80f45649b4a3619291551ab/index.mpd';
const headers = {
  "Referer": "https://visionplus.id/",
  "Origin": "https://visionplus.id",
  "User-Agent": "Mozilla/5.0 (Windows NT 10.0; Win64; x64; rv:138.0) Gecko/20100101 Firefox/138.0"
};

axios.get(url, { headers })
  .then(res => {
    const data = res.data;
    const codecs = data.match(/codecs="[^"]+"/g);
    console.log([...new Set(codecs)]);
  })
  .catch(err => {
    console.error('Error fetching MPD:', err.message);
  });
