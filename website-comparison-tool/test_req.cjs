const V = require('node-vibrant/node');
console.log('Require Type:', typeof V);
console.log('Keys:', Object.keys(V));
if (typeof V === 'function') console.log('It is the class constructor');
