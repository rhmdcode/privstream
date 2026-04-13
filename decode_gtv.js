const b64 = "eyJrZXlzIjpbeyJrdHkiOiJvY3QiLCJrIjoiVEcrYkZkK3JLaGFiSzNpa21NVFhmUSIsImtpZCI6IkEyNkYzZ3UwU082eUhUbXJNQTJramcifV0sInR5cGUiOiJ0ZW1wb3JhcnkifQ==";
const json = JSON.parse(Buffer.from(b64, 'base64').toString());
console.log(json.keys[0]);
console.log("kid hex:", Buffer.from(json.keys[0].kid, 'base64').toString('hex'));
console.log("k hex:", Buffer.from(json.keys[0].k, 'base64').toString('hex'));
