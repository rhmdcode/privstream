const axios = require('axios');
axios.get('https://encr-gold.vercel.app/id').then(res => {
    const data = res.data;
    let channels = Array.isArray(data) ? data : (data.info || []);
    const gtv = channels.find(c => c.name === 'G.T.V');
    console.log(gtv.url_license);
}).catch(console.error);
