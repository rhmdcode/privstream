const axios = require('axios');
const urls = ['https://encr-gold.vercel.app/id', 'https://encr-gold.vercel.app/ev'];

Promise.all(urls.map(u => axios.get(u))).then(responses => {
    let allChannels = [];
    responses.forEach(res => {
        let d = res.data;
        allChannels = allChannels.concat(Array.isArray(d) ? d : (d.info || []));
    });
    const gtv = allChannels.find(c => c.name === 'G.T.V');
    console.log(JSON.stringify(gtv, null, 2));
}).catch(console.error);
