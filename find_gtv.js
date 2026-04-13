const fs = require('fs');
let content = fs.readFileSync('C:/Users/RMD/.gemini/antigravity/brain/40c017ce-bafd-426f-b164-5068da1bed9f/.system_generated/steps/125/content.md', 'utf8');
if(content.includes('---')) {
    content = content.split('---').slice(2).join('---').trim();
}
if(content.startsWith('Source:')) {
    content = content.substring(content.indexOf('\n') + 1).trim();
}
// check if it starts with {
let start = content.indexOf('{');
let end = content.lastIndexOf('}');
if(start !== -1 && end !== -1) {
    content = content.substring(start, end + 1);
}
try {
    const data = JSON.parse(content);
    let channels = Array.isArray(data) ? data : (data.info || []);
    const gtv = channels.find(c => c.name.toLowerCase().includes('gtv'));
    console.log(JSON.stringify(gtv, null, 2));
} catch(e) {
    console.error('JSON parse error:', e.message);
    console.log(content.substring(0, 100) + '...');
}
