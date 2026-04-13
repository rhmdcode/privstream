const kid = 'QDUyOn/mR2erjzNF7ZuTvg';
const k = 'Zzd7jUKWA/i/MMFhvaJp5Q';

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

console.log(base64UrlToHex(kid));
console.log(base64UrlToHex(k));
